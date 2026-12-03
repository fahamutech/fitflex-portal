'use client';
import { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, XCircle, Banknote, Undo2 } from 'lucide-react';
import { useApp } from '../../providers';
import { api, ApiError, Refund, RefundStatus, RefundClawbackAdjustment, RefundClawbackResult } from '@/lib/api';
import { Badge, Button, PageHeader, Alert, Spinner, Card, Field, ErrorState, Select, FilterChip, KeyValueList, SkeletonTable } from '@/components/shared';
import { DataTable, ColumnDef } from '@/components/data-table';
import { ConfirmDialog, Dialog, DialogFooter, SidePanel } from '@/components/dialog';
import { formatNumber, money } from '@/lib/admin-utils';
import { ADJUSTMENT_STATUS } from '@/lib/settlements';
import { REFUND_SCOPES, refundScopeKey } from '@/lib/events';
import { REFUND_STAGE_TONE, flagOnErrorKey, moneyErrorKey, refundStageKey, whenText } from '@/lib/money-approval';
import { refundMoneyErrorKey } from '@/lib/refund-money-errors';
import { fill } from '@/components/communication-shared';
import type { MessageKey } from '@/lib/i18n';

type Filter = RefundStatus | 'all';
type Action = { refund: Refund; kind: 'approve' | 'reject' | 'paid' };

const FILTERS: Filter[] = ['approved', 'requested', 'paid', 'rejected', 'all'];
const FILTER_LABEL: Record<Filter, MessageKey> = {
  approved: 'refunds.filter.approved', requested: 'refunds.filter.requested', paid: 'refunds.filter.paid',
  rejected: 'refunds.filter.rejected', all: 'refunds.filter.all',
};
// A refund's status badge says what the filter for it says.
const STATUS_TONE: Record<RefundStatus, 'warning' | 'brand' | 'success' | 'gray'> = {
  requested: 'warning', approved: 'brand', paid: 'success', rejected: 'gray',
};
const KIND: Record<string, MessageKey> = {
  subscription: 'refunds.kind.subscription', trainer_booking: 'refunds.kind.trainer_booking', shop_order: 'refunds.kind.shop_order',
  event_order: 'refunds.kind.event_order',
};
const REASON: Record<string, MessageKey> = {
  member_cancelled: 'refunds.reason.member_cancelled', trainer_cancelled: 'refunds.reason.trainer_cancelled',
  vendor_cancelled: 'refunds.reason.vendor_cancelled', cancelled_by_fitflex: 'refunds.reason.cancelled_by_fitflex',
  charged_twice: 'refunds.reason.charged_twice', not_activated: 'refunds.reason.not_activated',
  payment_error: 'refunds.reason.payment_error', sponsor_paid: 'refunds.reason.sponsor_paid', other: 'refunds.reason.other',
};
const ERRORS: Record<string, MessageKey> = {
  already_decided: 'refunds.err.already_decided',
  refund_not_approved: 'refunds.err.refund_not_approved',
  note_required: 'refunds.err.note_required',
  invalid_amount: 'refunds.err.invalid_amount',
  payment_reference_required: 'refunds.err.payment_reference_required',
};
/** A known server refusal by its code; anything else (network, unknown) the generic "did not save". */
/** What the end-access choice sends: nothing (the server decides), true or false. Untouched must not become an explicit false. */
type EndAccessChoice = 'default' | 'end' | 'keep';
const endAccessValue = (c: EndAccessChoice): boolean | undefined => (c === 'end' ? true : c === 'keep' ? false : undefined);
/** A clawback outcome worth telling the admin about right after "mark paid"; the quiet ones say nothing. */
const CLAWBACK_NOTICE: Partial<Record<RefundClawbackResult['status'], 'warning' | 'error' | 'info'>> = { raised: 'info', pending: 'warning', failed: 'error' };
const clawbackErrorKey = (e: unknown): MessageKey => {
  const code = e instanceof ApiError ? (e.body as { error?: string } | null)?.error : undefined;
  if (code === 'feature_disabled') return 'refundClawback.err.disabled';
  if (code === 'refund_not_paid') return 'refundClawback.err.not_paid';
  if (code === 'acl_forbidden') return 'refundClawback.err.scope';
  return 'refundClawback.err.generic';
};
const errorKey = (e: unknown): MessageKey => {
  const code = e instanceof ApiError ? (e.body as { error?: string } | null)?.error : undefined;
  return (code && ERRORS[code]) || 'money2.err.generic';
};

export default function RefundsPage() {
  const { token, user, t, locale } = useApp();
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  // Loading the list failing is its own state (one error with a retry), not a raw message.
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('approved');
  const [action, setAction] = useState<Action | null>(null);
  // Read-only detail panel (Phase 2B S4), by id so it follows a reload.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [fields, setFields] = useState({ amount: '', note: '', noteSw: '', endAccess: 'default' as EndAccessChoice, reference: '', paidTo: '' });
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Events S4 (spec §6.3): filter by batch / scope / order reference (also set from the URL), batch approve and payouts.
  const [batch, setBatchState] = useState('');
  const [scope, setScope] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [approveAllOpen, setApproveAllOpen] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [payoutsOpen, setPayoutsOpen] = useState(false);
  const [payoutRows, setPayoutRows] = useState<Record<string, { reference: string; paidTo: string }>>({});
  // The rows of the payouts dialog are fixed when it opens, so a saved row stays visible with its result.
  const [payoutIds, setPayoutIds] = useState<string[]>([]);
  const [payoutResult, setPayoutResult] = useState<Record<string, { saved: boolean; error?: string }> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Slice D: the gym clawback of a paid pass refund (result after "mark paid", and a dialog to look again and retry).
  const [clawbackAlert, setClawbackAlert] = useState<{ tone: 'warning' | 'error' | 'info'; text: string } | null>(null);
  const [clawbackFor, setClawbackFor] = useState<Refund | null>(null);
  const [clawbackRows, setClawbackRows] = useState<RefundClawbackAdjustment[] | null>(null);
  const [clawbackEnabled, setClawbackEnabled] = useState(true);
  const [clawbackError, setClawbackError] = useState<string | null>(null);
  const [clawbackNote, setClawbackNote] = useState<string | null>(null);
  const [clawbackBusy, setClawbackBusy] = useState(false);
  const setBatch = (v: string) => {
    setBatchState(v);
    const q = new URLSearchParams(window.location.search);
    if (v) q.set('batch', v); else q.delete('batch');
    window.history.replaceState(null, '', q.toString() ? `?${q}` : window.location.pathname);
  };
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setBatchState(q.get('batch') ?? ''); setOrderRef(q.get('order') ?? '');
    // A batch or order link means "show me everything of it": all statuses.
    if (q.get('batch') || q.get('order')) setFilter('all');
  }, []);

  const load = async () => {
    if (!token) return;
    setLoading(true);
    try {
      setRefunds((await api.refunds(token)).refunds);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [token]);

  function open(refund: Refund, kind: Action['kind']) {
    setAction({ refund, kind });
    setActionError(null);
    // An event refund goes back to the number the payer paid from; an organisation's account is typed by the admin (S4 §6.3).
    const paidTo = refund.kind === 'event_order' ? (refund.organizationName ? '' : (refund.payerPhone || refund.member?.phone || '')) : (refund.member?.phone || '');
    setFields({ amount: String(refund.amountTzs), note: '', noteSw: '', endAccess: 'default', reference: '', paidTo });
  }

  async function submit() {
    if (!token || !action) return;
    setBusy(true);
    try {
      const { refund, kind } = action;
      if (kind === 'paid') {
        const done = await api.markRefundPaid(token, refund.id, { paymentReference: fields.reference.trim(), paidTo: fields.paidTo.trim() || undefined });
        setClawbackAlert(clawbackNotice(done?.clawback));
      } else if (kind === 'approve') {
        await api.decideRefund(token, refund.id, {
          decision: 'approve', amountTzs: Number(fields.amount), note: fields.note.trim() || undefined,
          endAccess: refund.kind === 'subscription' ? endAccessValue(fields.endAccess) : undefined,
        });
      } else {
        await api.decideRefund(token, refund.id, { decision: 'reject', note: fields.note.trim(), ...(refund.kind === 'event_order' && fields.noteSw.trim() ? { noteSw: fields.noteSw.trim() } : {}) });
      }
      setAction(null);
      await load();
    } catch (e) {
      // Two-admin refusals (flag on only) have their own text; everything else keeps today's.
      const key = refundMoneyErrorKey(e) ?? flagOnErrorKey(e);
      setActionError(t(key ?? errorKey(e)));
    } finally {
      setBusy(false);
    }
  }

  /** Slice D: one line for the outcomes that need a person to know about them. Flag off the answer has no clawback at all. */
  function clawbackNotice(c: RefundClawbackResult | undefined): { tone: 'warning' | 'error' | 'info'; text: string } | null {
    const tone = c && CLAWBACK_NOTICE[c.status];
    if (!c || !tone) return null;
    const held = c.held && c.held.length > 0 ? ` ${t('refundClawback.result.held')}` : '';
    return { tone, text: `${t(`refundClawback.result.${c.status}` as MessageKey)}${held}` };
  }
  async function openClawback(refund: Refund) {
    if (!token) return;
    setClawbackFor(refund); setClawbackRows(null); setClawbackError(null); setClawbackNote(null); setClawbackEnabled(true);
    try {
      const out = await api.refundClawback(token, refund.id);
      setClawbackEnabled(out.enabled !== false);
      setClawbackRows(out.adjustments ?? []);
    } catch (e) {
      setClawbackRows([]);
      setClawbackError(t(clawbackErrorKey(e)));
    }
  }
  async function retryClawback() {
    if (!token || !clawbackFor) return;
    setClawbackBusy(true); setClawbackError(null); setClawbackNote(null);
    try {
      const out = await api.retryRefundClawback(token, clawbackFor.id);
      setClawbackNote(clawbackNotice(out)?.text ?? t(`refundClawback.result.${out.status}` as MessageKey));
      setClawbackRows((await api.refundClawback(token, clawbackFor.id)).adjustments ?? []);
    } catch (e) {
      setClawbackError(t(clawbackErrorKey(e)));
    } finally {
      setClawbackBusy(false);
    }
  }

  /** A custom policy request: nothing was cancelled yet; approving cancels the place and revokes the ticket (S4 §3.12.2). */
  const isManualReview = (r: Refund) => r.kind === 'event_order' && r.status === 'requested' && r.requestedRole === 'member' && r.policySnapshot?.preset === 'custom';

  async function approveAll() {
    if (!token || !batch) return;
    const list = refunds.filter(r => r.batchId === batch && r.status === 'requested');
    setBusy(true); setBatchError(null);
    try {
      const out = await api.approveRefundBatch(token, { batchId: batch, expectedTotalTzs: list.reduce((sum, r) => sum + r.amountTzs, 0), expectedCount: list.length });
      setApproveAllOpen(false);
      // Partial failure is shown, never full success (backend #270 answers `{ approved, failed, results }`).
      const failed = Number(out?.failed) || 0;
      if (failed > 0) {
        const why = Array.from(new Set((out.results ?? []).filter(r => !r.ok && r.error).map(r => t(refundMoneyErrorKey({ body: { error: r.error } }) ?? moneyErrorKey({ body: { error: r.error } }))))).join(' ');
        setBatchError(`${fill(t('refunds.batch.partial'), { approved: Number(out.approved) || 0, failed })} ${why}`.trim());
      } else setNotice(t('refunds.batch.approved'));
      await load();
    } catch (e) {
      setApproveAllOpen(false);
      const body = (e as { body?: { error?: string; totalTzs?: number; count?: number } } | null)?.body;
      // batch_changed carries the live totals: say what the batch is now, then reload.
      setBatchError(body?.error === 'batch_changed' && typeof body.totalTzs === 'number' && typeof body.count === 'number'
        ? fill(t('refunds.batch.changed'), { count: body.count, total: formatNumber(body.totalTzs) }) : t(refundMoneyErrorKey(e) ?? moneyErrorKey(e)));
      await load();
    }
    finally { setBusy(false); }
  }
  async function recordPayouts() {
    if (!token || !batch) return;
    const list = refunds.filter(r => payoutIds.includes(r.id) && r.status === 'approved');
    const items = list.map(r => ({ r, row: payoutRows[r.id] ?? { reference: '', paidTo: r.organizationName ? '' : (r.payerPhone || r.member?.phone || '') } }))
      .filter(({ row }) => row.reference.trim()).map(({ r, row }) => ({ refundId: r.id, paymentReference: row.reference.trim(), ...(row.paidTo.trim() ? { paidTo: row.paidTo.trim() } : {}) }));
    if (!items.length) return;
    setBusy(true); setBatchError(null);
    const errors: Record<string, string> = {};
    try {
      const res = await api.recordRefundBatchPaid(token, { batchId: batch, items });
      // Per-item results (partial success is reported, never silent): the server's rows when it sends them.
      const given = (res.results ?? res.items ?? []) as Array<{ refundId?: string; id?: string; error?: string }>;
      for (const g of Array.isArray(given) ? given : []) { const id = g.refundId ?? g.id; if (id && g.error) errors[id] = t(refundMoneyErrorKey({ body: { error: g.error } }) ?? moneyErrorKey({ body: { error: g.error } })); }
    } catch (e) { setBatchError(t(refundMoneyErrorKey(e) ?? moneyErrorKey(e))); }
    // Truth is the refreshed list: a row that is now paid was saved, anything else was not.
    try {
      const fresh = (await api.refunds(token)).refunds;
      setRefunds(fresh);
      setPayoutResult(Object.fromEntries(items.map(i => {
        const now = fresh.find(r => r.id === i.refundId);
        return [i.refundId, now?.status === 'paid' ? { saved: true } : { saved: false, error: errors[i.refundId] }];
      })));
    } catch { setLoadFailed(true); }
    finally { setBusy(false); }
  }

  if (!token || user?.userType !== 'admin') return null;

  // MONEY_SECOND_APPROVER on: the admin who raised a refund doesn't approve it; the approver doesn't pay it.
  const approveBlocked = (r: Refund) => (r.secondApproverRequired && r.approveNotBy && r.approveNotBy === user.id ? t('money2.refundApproveBlockedOwn') : null);
  // payNotBy is the approver, or (policy-approved refunds) the admin who started it.
  const payBlocked = (r: Refund) => (r.secondApproverRequired && r.payNotBy && r.payNotBy === user.id
    ? t(r.decidedBy === 'policy' ? 'money2.refundPayBlockedStarted' : 'money2.refundPayBlockedOwn') : null);

  const isMe = (id: string | null | undefined) => !!id && id === user.id;
  const otherAdmin = (name: string | null | undefined) => name?.trim() || t('money2.otherAdmin');
  /**
   * Two-admin approval on: why this admin can't act (visible, not only a tooltip), or else who
   * raised / approved it. One line, so nothing is said twice.
   */
  const auditLine = (r: Refund): string | null => {
    // A refund the event's policy approved (member cancellation) says so; paying it still follows the two-admin rule.
    if (r.kind === 'event_order' && r.status === 'approved' && r.decidedBy === 'policy' && !payBlocked(r)) return t('refunds.approvedByPolicy');
    if (!r.secondApproverRequired) return null;
    if (r.status === 'requested') {
      if (approveBlocked(r)) return approveBlocked(r);
      if (r.requestedRole === 'admin' && r.requestedBy) return isMe(r.requestedBy) ? t('refunds.raisedByYou') : t('refunds.raisedBy').replace('{who}', otherAdmin(r.requestedByName));
    }
    if (r.status === 'approved') {
      if (payBlocked(r)) return payBlocked(r);
      if (r.decidedBy && r.decidedBy !== 'policy') return isMe(r.decidedBy) ? t('refunds.approvedByYou') : t('refunds.approvedBy').replace('{who}', otherAdmin(r.decidedByName));
    }
    return null;
  };

  const shown = refunds
    .filter(r => filter === 'all' || r.status === filter)
    .filter(r => !batch || r.batchId === batch)
    .filter(r => !scope || r.scope === scope)
    .filter(r => !orderRef || r.orderReference === orderRef);
  const eventRefunds = refunds.filter(r => r.kind === 'event_order');
  const batches = Array.from(new Set(eventRefunds.map(r => r.batchId).filter((b): b is string => !!b)));
  const inBatch = batch ? refunds.filter(r => r.batchId === batch) : [];
  const batchSum = (list: Refund[]) => list.reduce((sum, r) => sum + r.amountTzs, 0);
  const batchRequested = inBatch.filter(r => r.status === 'requested');
  const batchApproved = inBatch.filter(r => r.status === 'approved');
  // Under MONEY_SECOND_APPROVER the admin who started the batch approves none of it (the server answers cannot_approve_own_request).
  const startedByMe = batchRequested.some(r => approveBlocked(r));
  const count = (s: RefundStatus) => refunds.filter(r => r.status === s).length;
  const toPay = refunds.filter(r => r.status === 'approved').reduce((sum, r) => sum + r.amountTzs, 0);

  const kindText = (kind: string) => (KIND[kind] ? t(KIND[kind]) : kind);
  const columns: ColumnDef<Refund>[] = [
    {
      key: 'memberId', header: t('refunds.col.for'), sortable: true,
      cell: (r) => (
        <div>
          {/* The name opens the read-only detail panel; every action stays on the row. */}
          <button type="button" onClick={() => setDetailId(r.id)} aria-haspopup="dialog" title={t('refunds.detail.open')} data-testid="refund-open-detail"
            className="text-left text-sm font-medium text-[var(--color-fg-primary)] underline-offset-2 hover:underline">
            {r.member?.displayName || r.member?.email || r.memberId}
          </button>
          <div className="text-xs text-[var(--color-fg-quaternary)]">{r.member?.phone || '—'}</div>
        </div>
      ),
    },
    {
      key: 'kind', header: t('refunds.col.what'), sortable: true,
      cell: (r) => (
        <div>
          <Badge tone="brand">{kindText(r.kind)}</Badge>
          {r.kind === 'event_order' && (
            <div className="mt-1 space-y-0.5 text-xs" data-testid="refund-event-detail">
              {refundScopeKey(r.scope) && <div className="font-medium text-[var(--color-fg-secondary)]" data-testid="refund-scope">{t(refundScopeKey(r.scope)!)}</div>}
              {r.event?.title && <div className="text-[var(--color-fg-tertiary)]">{r.event.title}</div>}
              {r.orderReference && <div className="font-mono text-[var(--color-fg-tertiary)]" data-testid="refund-order-ref">{r.orderReference}</div>}
              {r.organizationName && <Badge tone="brand">{t('organizer.orders.organisation')}</Badge>}
            </div>
          )}
          <div className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{REASON[r.reasonCode] ? t(REASON[r.reasonCode]) : r.reasonCode}</div>
          {r.note && <div className="mt-0.5 max-w-[240px] text-xs text-[var(--color-fg-quaternary)]">“{r.note}”</div>}
        </div>
      ),
    },
    { key: 'amountTzs', header: t('refunds.col.amount'), sortable: true, align: 'right', cell: (r) => <span className="font-medium tabular-nums">{money(r.amountTzs)}</span> },
    { key: 'createdAt', header: t('refunds.col.raised'), sortable: true, cell: (r) => <span className="whitespace-nowrap text-xs tabular-nums">{whenText(r.createdAt, locale)}</span> },
    {
      key: 'status', header: t('refunds.col.status'), sortable: true,
      cell: (r) => (
        // One badge per row: with two-admin approval on, the stage says what the status says, more precisely.
        <div className="space-y-1 max-w-[14rem]">
          {r.secondApproverRequired && r.approvalStage ? (
            <span data-testid="refund-stage"><Badge tone={REFUND_STAGE_TONE[r.approvalStage] ?? 'warning'}>{t(refundStageKey(r.approvalStage))}</Badge></span>
          ) : (
            <span data-testid="refund-status"><Badge tone={STATUS_TONE[r.status] ?? 'gray'}>{FILTER_LABEL[r.status] ? t(FILTER_LABEL[r.status]) : r.status}</Badge></span>
          )}
          {r.status === 'requested' && !(r.secondApproverRequired && r.approvalStage) && (
            <div className="text-xs text-[var(--color-fg-tertiary)]" data-testid="refund-requested-note">{t('refundMoney.requestedNote')}</div>
          )}
          {auditLine(r) && (
            <div
              id={`refund-hint-${r.id}`}
              className={`text-xs ${approveBlocked(r) || payBlocked(r) ? 'font-medium text-[var(--color-warning-700)]' : 'text-[var(--color-fg-tertiary)]'}`}
              data-testid="refund-audit"
            >
              {auditLine(r)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'paymentReference', header: t('refunds.col.reference'),
      cell: (r) => (
        <div className="text-xs">
          {r.paymentReference || '—'}
          {r.paidTo && <div className="text-[var(--color-fg-quaternary)]">{fill(t('refunds.paidTo'), { who: r.paidTo })}</div>}
          {r.status === 'rejected' && r.decisionNote && <div className="max-w-[220px] text-[var(--color-fg-quaternary)]">{r.decisionNote}</div>}
        </div>
      ),
    },
  ];

  /**
   * Read-only detail of one refund (Phase 2B S4). No action lives here: Approve, Reject, Mark paid and the
   * clawback steps stay on the row with their own dialogs. Shows nothing the table does not already show.
   */
  const detailPanel = () => {
    const r = detailId ? refunds.find(x => x.id === detailId) ?? null : null;
    if (!r) return null;
    const steps: Array<{ key: string; done: boolean; text: string; sub?: string | null }> = [
      { key: 'raised', done: true, text: `${t('refunds.detail.raised')} · ${whenText(r.createdAt, locale)}` },
    ];
    if (r.decidedAt) steps.push({ key: 'decided', done: true, text: `${t('refunds.detail.decided')} · ${whenText(r.decidedAt, locale)}`, sub: r.status === 'rejected' ? r.decisionNote : null });
    if (r.paidAt) steps.push({ key: 'paid', done: true, text: `${t('refunds.detail.paid')} · ${whenText(r.paidAt, locale)}`, sub: r.paidTo ? fill(t('refunds.paidTo'), { who: r.paidTo }) : null });
    if (r.status === 'requested' || r.status === 'approved') {
      steps.push({
        key: 'now', done: false,
        text: r.secondApproverRequired && r.approvalStage ? t(refundStageKey(r.approvalStage)) : (FILTER_LABEL[r.status] ? t(FILTER_LABEL[r.status]) : r.status),
        sub: auditLine(r),
      });
    }
    return (
      <SidePanel open onClose={() => setDetailId(null)} title={r.member?.displayName || r.member?.email || r.memberId} description={kindText(r.kind)} testId="refund-detail-panel">
        <div className="flex flex-wrap gap-1.5">
          {r.secondApproverRequired && r.approvalStage
            ? <Badge tone={REFUND_STAGE_TONE[r.approvalStage] ?? 'warning'}>{t(refundStageKey(r.approvalStage))}</Badge>
            : <Badge tone={STATUS_TONE[r.status] ?? 'gray'}>{FILTER_LABEL[r.status] ? t(FILTER_LABEL[r.status]) : r.status}</Badge>}
        </div>
        <KeyValueList items={[
          { label: t('refunds.col.amount'), value: <span className="tabular-nums">{money(r.amountTzs)}</span> },
          { label: t('refunds.col.what'), value: `${kindText(r.kind)} · ${REASON[r.reasonCode] ? t(REASON[r.reasonCode]) : r.reasonCode}` },
          ...(r.kind === 'event_order' && r.event?.title ? [{ label: t('refunds.col.for'), value: `${r.event.title}${r.orderReference ? ` · ${r.orderReference}` : ''}` }] : []),
          ...(r.note ? [{ label: t('payments.detail.note'), value: <span className="font-normal">“{r.note}”</span> }] : []),
          ...(r.paymentReference ? [{ label: t('refunds.col.reference'), value: <span className="font-mono">{r.paymentReference}</span> }] : []),
          { label: t('refunds.detail.id'), value: <span className="font-mono text-xs font-normal">{r.id}</span> },
        ]} />
        <section aria-labelledby="refund-detail-history">
          <h3 id="refund-detail-history" className="mb-3 text-base font-semibold text-[var(--color-fg-primary)]">{t('refunds.detail.history')}</h3>
          <ol className="m-0 list-none space-y-3 p-0" data-testid="refund-detail-steps">
            {steps.map(step => (
              <li key={step.key} className="flex gap-3 text-sm">
                <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${step.done ? 'bg-[var(--color-forest)]' : 'border-2 border-[var(--color-border-input)] bg-[var(--color-bg-primary)]'}`} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className={step.done ? 'text-[var(--color-fg-primary)]' : 'font-semibold text-[var(--color-fg-primary)]'}>{step.text}</span>
                  {step.sub && <span className="mt-0.5 block text-[var(--color-fg-tertiary)]">{step.sub}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
        <p className="text-sm text-[var(--color-fg-tertiary)]">{t('refunds.detail.actionsNote')}</p>
      </SidePanel>
    );
  };

  const title = t(action?.kind === 'paid' ? 'refunds.dialog.paidTitle' : action?.kind === 'approve' ? 'refunds.dialog.approveTitle' : 'refunds.dialog.rejectTitle');
  // Nothing loaded: one error with a retry instead of a zero count and an empty table.
  const nothingLoaded = loadFailed && !refunds.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('refunds.title')}
        description={nothingLoaded ? undefined : fill(t('refunds.summary'), { toPay: count('approved'), amount: money(toPay), toDecide: count('requested') })}
        actions={
          <Button variant="secondary" size="sm" onClick={load} disabled={loading}>
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> {t('refunds.refresh')}
          </Button>
        }
      />

      {/* A failed refresh keeps the rows already shown, with one message. */}
      {loadFailed && refunds.length > 0 && <Alert tone="error">{t('refunds.loadFailedTitle')}. {t('refunds.loadFailedBody')}</Alert>}

      {notice && <Alert tone="success">{notice}</Alert>}
      {clawbackAlert && <div data-testid="refund-clawback-alert"><Alert tone={clawbackAlert.tone}>{clawbackAlert.text}</Alert></div>}
      {batch && (
        <div className="space-y-2" data-testid="refund-batch-strip">
          <Alert tone="info">
            <span data-testid="refund-batch-summary">{fill(t('refunds.batch.summary'), {
              count: inBatch.length, total: formatNumber(batchSum(inBatch)), requested: batchRequested.length, approved: batchApproved.length, paid: inBatch.filter(r => r.status === 'paid').length,
            })}</span>
          </Alert>
          {batchError && <div data-testid="refund-batch-error"><Alert tone="error">{batchError}</Alert></div>}
          <div className="flex flex-wrap items-center gap-2">
            <span title={startedByMe ? t('money2.refundApproveBlockedOwn') : undefined} data-testid="refund-approve-all-wrap">
              <Button variant="secondary" size="sm" disabled={!batchRequested.length || startedByMe} onClick={() => { setBatchError(null); setApproveAllOpen(true); }} data-testid="refund-approve-all">{t('refunds.batch.approveAll')}</Button>
            </span>
            {startedByMe && <span className="text-xs font-medium text-[var(--color-warning-700)]" data-testid="refund-approve-all-hint">{t('money2.refundApproveBlockedOwn')}</span>}
            <Button variant="secondary" size="sm" disabled={!batchApproved.length} onClick={() => { setPayoutResult(null); setPayoutRows({}); setPayoutIds(batchApproved.slice(0, 50).map(r => r.id)); setPayoutsOpen(true); }} data-testid="refund-record-payouts">{t('refunds.batch.recordPayouts')}</Button>
          </div>
        </div>
      )}

      {loading && !refunds.length ? (
        <div aria-busy="true" data-testid="refunds-loading"><SkeletonTable rows={6} columns={6} /></div>
      ) : nothingLoaded ? (
        <div data-testid="refunds-load-error">
          <ErrorState title={t('refunds.loadFailedTitle')} message={t('refunds.loadFailedBody')} onRetry={load} retryLabel={t('common.tryAgain')} />
        </div>
      ) : (
        <Card>
          <div className="p-5">
            <DataTable
              columns={columns}
              data={shown}
              keyFn={(r) => r.id}
              label={t('refunds.title')}
              filterPlaceholder={t('refunds.search')}
              emptyState={t(filter === 'approved' ? 'refunds.empty.toPay' : 'refunds.empty.other')}
              extraFilters={
                <div className="flex flex-wrap gap-x-1 gap-y-5" role="group" aria-label={t('refunds.filtersLabel')}>
                  {FILTERS.map(f => (
                    <FilterChip key={f} compact selected={filter === f} onClick={() => setFilter(f)} data-testid={`refund-filter-${f}`}>
                      {t(FILTER_LABEL[f])}
                    </FilterChip>
                  ))}
                  {eventRefunds.length > 0 && (
                    <>
                      <span className="mx-1 w-px self-stretch bg-[var(--color-border-secondary)]" aria-hidden />
                      <Select size="sm" aria-label={t('refunds.batch.filter')} value={batch} onChange={e => setBatch(e.target.value)} data-testid="refund-filter-batch">
                        <option value="">{t('refunds.batch.filter')}: {t('refunds.filter.all')}</option>
                        {batches.map(b => <option key={b} value={b}>{b}</option>)}
                      </Select>
                      <Select size="sm" aria-label={t('refunds.scope.filter')} value={scope} onChange={e => setScope(e.target.value)} data-testid="refund-filter-scope">
                        <option value="">{t('refunds.scope.filter')}: {t('refunds.filter.all')}</option>
                        {REFUND_SCOPES.map(sc => <option key={sc} value={sc}>{t(refundScopeKey(sc)!)}</option>)}
                      </Select>
                    </>
                  )}
                  {orderRef && (
                    <button type="button" className="hit-target rounded-[var(--radius-full)] bg-[var(--color-brand-50)] px-3 py-1 text-xs font-medium text-[var(--color-brand-700)]" onClick={() => { setOrderRef(''); const q = new URLSearchParams(window.location.search); q.delete('order'); window.history.replaceState(null, '', q.toString() ? `?${q}` : window.location.pathname); }} data-testid="refund-filter-order">
                      {fill(t('refunds.order.filter'), { ref: orderRef })} ×
                    </button>
                  )}
                </div>
              }
              actions={(refund) => (
                <>
                  {refund.status === 'requested' && (
                    <>
                      {approveBlocked(refund) ? (
                        // A disabled button gets no hover in every browser: the wrapper carries the tooltip too.
                        <span title={approveBlocked(refund)!} data-testid="refund-approve-blocked">
                          {/* Name is the action; why it is blocked is the visible hint, read once via aria-describedby. */}
                          <Button variant="ghost" size="sm" disabled title={approveBlocked(refund)!} aria-label={t('payments.action.approve')} aria-describedby={`refund-hint-${refund.id}`} data-testid="refund-approve">
                            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--color-success-600)]" />
                          </Button>
                        </span>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => open(refund, 'approve')} title={t('payments.action.approve')} aria-label={t('payments.action.approve')} data-testid="refund-approve">
                          <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--color-success-600)]" />
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => open(refund, 'reject')} title={t('payments.action.reject')} aria-label={t('payments.action.reject')} data-testid="refund-reject">
                        <XCircle aria-hidden="true" className="h-3.5 w-3.5 text-[var(--color-error-600)]" />
                      </Button>
                    </>
                  )}
                  {refund.status === 'paid' && refund.kind === 'subscription' && (
                    <Button variant="ghost" size="sm" onClick={() => void openClawback(refund)} data-testid="refund-clawback-open">
                      <Undo2 aria-hidden="true" className="h-3.5 w-3.5" /> {t('refundClawback.action')}
                    </Button>
                  )}
                  {refund.status === 'approved' && (payBlocked(refund) ? (
                    <span title={payBlocked(refund)!} data-testid="refund-paid-blocked">
                      <Button variant="ghost" size="sm" disabled title={payBlocked(refund)!} aria-describedby={`refund-hint-${refund.id}`} data-testid="refund-paid">
                        <Banknote aria-hidden="true" className="h-3.5 w-3.5" /> {t('refunds.markPaid')}
                      </Button>
                    </span>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => open(refund, 'paid')} data-testid="refund-paid">
                      <Banknote aria-hidden="true" className="h-3.5 w-3.5" /> {t('refunds.markPaid')}
                    </Button>
                  ))}
                </>
              )}
            />
          </div>
        </Card>
      )}

      {detailPanel()}

      <ConfirmDialog
        open={approveAllOpen}
        onClose={() => setApproveAllOpen(false)}
        onConfirm={() => void approveAll()}
        busy={busy}
        tone="primary"
        title={t('refunds.batch.approveAll')}
        description={fill(t('refunds.batch.approveAll.confirm'), { count: batchRequested.length, total: formatNumber(batchSum(batchRequested)) })}
        confirmLabel={t('refunds.batch.approveAll')}
      />
      <Dialog open={payoutsOpen} onClose={() => setPayoutsOpen(false)} title={t('refunds.batch.recordPayouts')} description={t('refunds.batch.payouts.body')} size="lg">
        <div className="space-y-3" data-testid="refund-payouts-dialog">
          {batchError && <Alert tone="error">{batchError}</Alert>}
          <table className="ui-table ui-table-dense w-full">
            <thead><tr><th scope="col">{t('refunds.col.for')}</th><th scope="col" className="text-right">{t('refunds.col.amount')}</th><th scope="col">{t('refunds.dialog.reference')}</th><th scope="col">{t('refunds.dialog.paidTo')}</th><th scope="col">{t('refunds.col.status')}</th></tr></thead>
            <tbody>
              {refunds.filter(r => payoutIds.includes(r.id)).map(r => {
                const row = payoutRows[r.id] ?? { reference: '', paidTo: r.organizationName ? '' : (r.payerPhone || r.member?.phone || '') };
                const res = payoutResult?.[r.id];
                return (
                  <tr key={r.id} data-testid={`refund-payout-row-${r.id}`}>
                    <td>{r.member?.displayName || r.orderReference || r.memberId}</td>
                    <td className="text-right tabular-nums">{money(r.amountTzs)}</td>
                    <td><input className="ui-input" aria-label={`${t('refunds.dialog.reference')} ${r.orderReference ?? r.id}`} value={row.reference} onChange={e => setPayoutRows(cur => ({ ...cur, [r.id]: { ...row, reference: e.target.value } }))} data-testid={`refund-payout-ref-${r.id}`} /></td>
                    <td><input className="ui-input" aria-label={`${t('refunds.dialog.paidTo')} ${r.orderReference ?? r.id}`} value={row.paidTo} onChange={e => setPayoutRows(cur => ({ ...cur, [r.id]: { ...row, paidTo: e.target.value } }))} /></td>
                    <td data-testid={`refund-payout-result-${r.id}`}>{res ? (res.saved ? <Badge tone="success">{t('refunds.batch.result.saved')}</Badge> : <span><Badge tone="danger">{t('refunds.batch.result.failed')}</Badge>{res.error && <span className="ml-1 text-xs">{res.error}</span>}</span>) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setPayoutsOpen(false)} disabled={busy}>{t('money2.close')}</Button>
          <Button loading={busy} disabled={!payoutIds.some(id => (payoutRows[id]?.reference ?? '').trim())} onClick={() => void recordPayouts()} data-testid="refund-payouts-submit">{t('refunds.batch.recordPayouts')}</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={!!clawbackFor} onClose={() => !clawbackBusy && setClawbackFor(null)} title={t('refundClawback.title')} description={t('refundClawback.intro')} size="lg">
        <div className="space-y-3" data-testid="refund-clawback-dialog">
          {clawbackError && <Alert tone="error">{clawbackError}</Alert>}
          {clawbackNote && <Alert tone="info">{clawbackNote}</Alert>}
          {clawbackRows === null ? (
            <div className="flex h-24 items-center justify-center"><Spinner className="h-6 w-6" /></div>
          ) : !clawbackEnabled ? (
            <Alert tone="warning">{t('refundClawback.off')}</Alert>
          ) : clawbackRows.length === 0 ? (
            !clawbackError && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="refund-clawback-empty">{t('refundClawback.empty')}</p>
          ) : (
            <table className="ui-table ui-table-dense w-full">
              <thead><tr><th scope="col">{t('refundClawback.col.gym')}</th><th scope="col" className="text-right">{t('refundClawback.col.amount')}</th><th scope="col">{t('refundClawback.col.status')}</th><th scope="col">{t('refundClawback.col.raised')}</th></tr></thead>
              <tbody>
                {clawbackRows.map(a => (
                  <tr key={a.id} data-testid={`refund-clawback-row-${a.id}`}>
                    <td className="font-mono text-xs">{a.gymId}</td>
                    <td className="text-right tabular-nums">{money(a.amountTzs)}</td>
                    <td>
                      <Badge tone={ADJUSTMENT_STATUS[a.status]?.tone ?? 'gray'}>{ADJUSTMENT_STATUS[a.status]?.label ?? a.status}</Badge>
                      {a.heldSource && <div className="mt-1 text-xs text-[var(--color-warning-700)]">{t('refundClawback.held')}</div>}
                    </td>
                    <td className="whitespace-nowrap text-xs tabular-nums">{whenText(a.createdAt, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setClawbackFor(null)} disabled={clawbackBusy}>{t('money2.close')}</Button>
          {clawbackEnabled && clawbackRows !== null && <Button loading={clawbackBusy} onClick={() => void retryClawback()} data-testid="refund-clawback-retry">{t('refundClawback.retry')}</Button>}
        </DialogFooter>
      </Dialog>

      <Dialog
        open={!!action}
        onClose={() => setAction(null)}
        title={title}
        description={action ? `${action.refund.member?.displayName || action.refund.memberId} · ${kindText(action.refund.kind)} · ${money(action.refund.amountTzs)}` : ''}
        size="sm"
      >
        <div className="space-y-4">
          {actionError && <Alert tone="error">{actionError}</Alert>}
          {action?.kind === 'paid' && (
            <>
              <Field label={t('refunds.dialog.reference')} hint={t('refunds.dialog.referenceHint')}>
                <input className="ui-input" value={fields.reference} onChange={e => setFields({ ...fields, reference: e.target.value })} placeholder={t('refunds.dialog.referencePlaceholder')} />
              </Field>
              <Field label={t('refunds.dialog.paidTo')} hint={t('refunds.dialog.paidToHint')}>
                <input className="ui-input" value={fields.paidTo} onChange={e => setFields({ ...fields, paidTo: e.target.value })} />
              </Field>
            </>
          )}
          {action?.kind === 'approve' && (
            <>
              {action.refund.kind === 'event_order' && action.refund.policy?.generated?.[locale] && (
                <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="refund-policy-generated">{action.refund.policy.generated[locale]}</p>
              )}
              {action.refund.kind === 'event_order' && action.refund.policySnapshot?.preset && action.refund.policySnapshot.percent != null && (
                <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="refund-policy-line">{fill(t('refunds.policy.line'), {
                  preset: t(`events.terms.policy.${action.refund.policySnapshot.preset}` as 'events.terms.policy.custom'), percent: action.refund.policySnapshot.percent ?? 0,
                  date: action.refund.policySnapshot.evaluatedAt ? whenText(action.refund.policySnapshot.evaluatedAt, locale) : '—',
                })}</p>
              )}
              {isManualReview(action.refund) && <div data-testid="refund-review-warning"><Alert tone="warning">{t('refunds.review.warn')}</Alert></div>}
              <Field label={t('payments.refund.amount')} hint={fill(t('refunds.dialog.upTo'), { amount: money(action.refund.amountTzs) })}>
                <input className="ui-input" inputMode="numeric" value={fields.amount} onChange={e => setFields({ ...fields, amount: e.target.value.replace(/[^0-9]/g, '') })} />
              </Field>
              {action.refund.kind === 'subscription' && (
                <Field label={t('refundClawback.endAccess.label')} hint={t('refundClawback.endAccess.hint')}>
                  <Select value={fields.endAccess} onChange={e => setFields({ ...fields, endAccess: e.target.value as EndAccessChoice })} data-testid="refund-end-access">
                    <option value="default">{t('refundClawback.endAccess.default')}</option>
                    <option value="end">{t('refundClawback.endAccess.end')}</option>
                    <option value="keep">{t('refundClawback.endAccess.keep')}</option>
                  </Select>
                </Field>
              )}
              <Field label={t('money2.noteOptional')}>
                <textarea className="ui-input min-h-[70px]" value={fields.note} onChange={e => setFields({ ...fields, note: e.target.value })} />
              </Field>
            </>
          )}
          {action?.kind === 'reject' && (
            <>
              <Field label={t('money2.reason')} hint={t('refunds.dialog.reasonHint')}>
                <textarea className="ui-input min-h-[90px]" value={fields.note} onChange={e => setFields({ ...fields, note: e.target.value })} />
              </Field>
              {action.refund.kind === 'event_order' && (
                <Field label={t('refunds.dialog.reasonSw')} hint={t('refunds.dialog.reasonHint')}>
                  <textarea className="ui-input min-h-[70px]" data-testid="refund-reject-note-sw" value={fields.noteSw} onChange={e => setFields({ ...fields, noteSw: e.target.value })} />
                </Field>
              )}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" size="md" onClick={() => setAction(null)} disabled={busy}>{t('common.cancel')}</Button>
          <Button
            variant="primary" size="md" onClick={submit} data-testid="refund-submit"
            disabled={busy || (action?.kind === 'paid' && !fields.reference.trim()) || (action?.kind === 'reject' && !fields.note.trim()) || (action?.kind === 'approve' && !(Number(fields.amount) > 0))}
          >
            {busy ? t('money2.saving') : t(action?.kind === 'paid' ? 'refunds.markPaidSubmit' : action?.kind === 'approve' ? 'payments.action.approve' : 'payments.action.reject')}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
