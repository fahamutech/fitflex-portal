'use client';
// Commercial Management Centre → Revenue: charges, invoices, payment notices, reconciliation, subscription
// lifecycle, credits and adjustments, receivables, financial approvals, history and reports.
// EVERYTHING HERE IS TEST DATA in this phase. No real partner is charged or invoiced, no notification is sent,
// nothing is paid out and no feature is restricted. Finance changes are prepared by one person and approved
// by another; a payment notice is verified by one person and approved by another.
import { ReactNode, useState } from 'react';
import { Download, FileText, Plus, RefreshCw } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { ApiError } from '@/lib/api';
import { commercialApi, PartnerRow } from '@/lib/partner-commercial';
import { billingApi, BilledSubscription, Configuration, FinancialRequest, Filters, Invoice, Notice } from '@/lib/partner-billing';
import { Alert, Badge, Button, Card, CardContent, EmptyState, Field, Input, Select, Stat, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { PARTNER_ADDONS_ADMIN, PARTNER_BILLING_LOOKUP_ADMIN, PARTNER_COMMERCIAL_CENTRE, PARTNER_COSTS_ADMIN, PARTNER_INTELLIGENCE_ADMIN, PARTNER_PROVIDER_PAYMENTS_ADMIN, PARTNER_USAGE_ADMIN } from '@/lib/flags';
import { AddOnsView } from './sections-addons';
import { unappliedApi, UnappliedCase } from '@/lib/partner-usage';
import { UsageView } from './sections-usage';
import { CostsView } from './sections-costs';
import { ProviderPaymentsView } from './sections-provider';
import { IntelligenceView, LookupView } from './sections-intelligence';
import { AdminEnquiriesView } from '../partner-centre/admin-enquiries';
import { AdminSetupsView } from '../partner-centre/admin-setups';
import { day, dayTime, Loadable, PartnerPicker, row, tableHead, td, th, tzs, useCom, versionChoices, Tc } from './common';

const VIEWS = ['overview', 'charges', 'invoices', 'payments', 'provider', 'reconciliation', 'subscriptions', 'addons', 'usage', 'costs', 'intelligence', 'lookup', 'enquiries', 'setups', 'credits', 'receivables', 'approvals', 'history', 'reports'] as const;
type View = typeof VIEWS[number];
type Tone = 'success' | 'warning' | 'gray' | 'danger' | 'info' | 'brand';
const TONE: Record<string, Tone> = {
  paid: 'success', active: 'success', approved: 'success', applied: 'success', done: 'success', invoiced: 'info', issued: 'info', verified: 'info', trialing: 'info',
  scheduled_change: 'info', partially_paid: 'warning', pending: 'warning', submitted: 'warning', payment_pending: 'warning', past_due: 'warning', grace: 'warning',
  held: 'warning', approved_not_disbursed: 'warning', draft: 'gray', waived: 'gray', withdrawn: 'gray', expired: 'gray', cancelled: 'gray', not_applicable: 'gray',
  void: 'danger', rejected: 'danger', reversed: 'danger', failed: 'danger',
};
export const title = 'text-base font-semibold text-[var(--color-fg-primary)]';
export const muted = 'text-xs text-[var(--color-fg-tertiary)]';

export function useRev() {
  const com = useCom();
  const { hasPermission } = useApp();
  return {
    ...com,
    can: {
      operate: hasPermission('partner_billing'), verify: hasPermission('partner_billing_verify'), approvePayment: hasPermission('partner_billing_approve'),
      adjust: hasPermission('partner_finance_adjust'), approveFinance: hasPermission('partner_finance_approve'),
      configure: hasPermission('partner_commercial'), approveConfig: hasPermission('partner_commercial_approve'),
    },
  };
}

export const State = ({ value, tc }: { value: string; tc: Tc }) => <Badge tone={TONE[value] ?? 'gray'} dot>{tc(`rev.state.${value}`)}</Badge>;
/** Why an action was refused: words we have for the code, or the code itself. */
export function why(tc: Tc, err: unknown): string {
  if (!(err instanceof ApiError)) return tc('rev.err.generic');
  const b = err.body as { error?: string; field?: string } | null;
  if (b?.error && tc(`rev.refused.${b.error}`) !== `rev.refused.${b.error}`) return tc(`rev.refused.${b.error}`);
  if (err.status === 403) return tc('com.forbidden');
  return b?.error ? tc('rev.err.code', { code: b.field ? `${b.error} (${b.field})` : b.error }) : tc('rev.err.generic');
}
interface Column<T> { key: string; cell: (r: T) => ReactNode; right?: boolean }
export function Table<T extends { id?: string }>({ rows, columns, tc, testId, empty }: { rows: T[]; columns: Column<T>[]; tc: Tc; testId: string; empty: string }) {
  if (!rows.length) return <EmptyState title={empty} />;
  return (
    <Card><CardContent className="overflow-x-auto p-0">
      <table className="w-full text-sm" data-testid={testId}>
        <thead className={tableHead}><tr>{columns.map(c => <th key={c.key} scope="col" className={`${th} ${c.right ? 'text-right' : ''}`} aria-label={c.key.startsWith('_') ? tc('rev.col.actions') : undefined}>{c.key.startsWith('_') ? null : tc(`rev.col.${c.key}`)}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id ?? i} className={row} data-testid={r.id ? `${testId}-${r.id}` : undefined}>{columns.map(c => <td key={c.key} className={`${td} ${c.right ? 'text-right tabular-nums' : ''}`}>{c.cell(r)}</td>)}</tr>)}</tbody>
      </table>
    </CardContent></Card>
  );
}
export const partnerCell = (p: { name: string; partnerType: string } | null | undefined, tc: Tc) => (p ? <><span className="font-medium">{p.name}</span><div className={muted}>{tc(`com.pt.${p.partnerType}`)}</div></> : '—');

/** Filters every list shares: partner category, status and a date range. */
function FilterBar({ value, onChange, statuses, tc }: { value: Filters; onChange: (f: Filters) => void; statuses?: string[]; tc: Tc }) {
  const set = (k: string, v: string) => onChange({ ...value, [k]: v || undefined });
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="rev-filters">
      <Field label={tc('rev.filter.partnerType')}>
        <Select value={value.partnerType ?? ''} onChange={e => set('partnerType', e.target.value)} data-testid="rev-filter-type"><option value="">{tc('rev.filter.all')}</option>{(['gym', 'trainer', 'vendor'] as const).map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}</Select>
      </Field>
      {statuses && (
        <Field label={tc('rev.filter.status')}>
          <Select value={value.status ?? ''} onChange={e => set('status', e.target.value)} data-testid="rev-filter-status"><option value="">{tc('rev.filter.all')}</option>{statuses.map(s => <option key={s} value={s}>{tc(`rev.state.${s}`)}</option>)}</Select>
        </Field>
      )}
      <Field label={tc('rev.filter.from')}><Input type="date" value={value.from ?? ''} onChange={e => set('from', e.target.value)} data-testid="rev-filter-from" /></Field>
      <Field label={tc('rev.filter.to')}><Input type="date" value={value.to ?? ''} onChange={e => set('to', e.target.value)} data-testid="rev-filter-to" /></Field>
    </div>
  );
}

/** Finance scopes other than the lookup: someone with partner_billing_lookup alone sees the lookup and nothing else (BL-50). */
const FINANCE_VIEW_SCOPES = ['partner_finance_view', 'partner_billing', 'partner_billing_verify', 'partner_billing_approve', 'partner_finance_adjust', 'partner_finance_approve', 'partner_commercial', 'partner_commercial_approve', ...(PARTNER_PROVIDER_PAYMENTS_ADMIN ? ['partner_billing_reconcile'] : [])];
export function RevenueSection() {
  const { token, tc } = useRev();
  const { hasPermission } = useApp();
  const lookup = PARTNER_BILLING_LOOKUP_ADMIN && hasPermission('partner_billing_lookup');
  const lookupOnly = lookup && !FINANCE_VIEW_SCOPES.some(s => hasPermission(s));
  const [view, setView] = useState<View>(lookupOnly ? 'lookup' : 'overview');
  if (!token) return null;
  const shown = (k: View) => (lookupOnly ? k === 'lookup' : (k !== 'addons' || PARTNER_ADDONS_ADMIN) && (k !== 'usage' || PARTNER_USAGE_ADMIN) && (k !== 'costs' || PARTNER_COSTS_ADMIN) && (k !== 'provider' || PARTNER_PROVIDER_PAYMENTS_ADMIN) && (k !== 'intelligence' || PARTNER_INTELLIGENCE_ADMIN) && (k !== 'lookup' || lookup) && (k !== 'enquiries' || PARTNER_COMMERCIAL_CENTRE) && (k !== 'setups' || PARTNER_COMMERCIAL_CENTRE));
  return (
    <div className="space-y-4">
      <Alert tone="warning"><span data-testid="rev-test-banner"><strong>{tc('rev.banner.title')}</strong> {tc('rev.banner.body')}</span></Alert>
      <Tabs idBase="rev" label={tc('rev.tabs.label')} value={view} onChange={v => setView(v as View)} items={VIEWS.filter(shown).map(k => ({ key: k, label: tc(`rev.tab.${k}`) }))} />
      <div key={view} data-testid={`rev-view-${view}`}>
        {view === 'overview' && !lookupOnly && <OverviewView go={setView} />}
        {view === 'charges' && <ChargesView />}
        {view === 'invoices' && <InvoicesView />}
        {view === 'payments' && <PaymentsView />}
        {view === 'reconciliation' && <ReconciliationView />}
        {view === 'subscriptions' && <SubscriptionsView />}
        {view === 'credits' && <CreditsView />}
        {view === 'receivables' && <ReceivablesView />}
        {view === 'approvals' && <ApprovalsView />}
        {view === 'history' && <HistoryView />}
        {view === 'reports' && <ReportsView />}
        {view === 'addons' && PARTNER_ADDONS_ADMIN && <AddOnsView />}
        {view === 'usage' && PARTNER_USAGE_ADMIN && <UsageView />}
        {view === 'costs' && PARTNER_COSTS_ADMIN && <CostsView />}
        {view === 'provider' && PARTNER_PROVIDER_PAYMENTS_ADMIN && <ProviderPaymentsView />}
        {view === 'intelligence' && PARTNER_INTELLIGENCE_ADMIN && <IntelligenceView />}
        {view === 'lookup' && lookup && <LookupView />}
        {view === 'enquiries' && PARTNER_COMMERCIAL_CENTRE && <AdminEnquiriesView />}
        {view === 'setups' && PARTNER_COMMERCIAL_CENTRE && <AdminSetupsView />}
      </div>
    </div>
  );
}

// ── 1. Overview ──────────────────────────────────────────────────────────────
function OverviewView({ go }: { go: (v: View) => void }) {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState<Filters>({});
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} tc={tc} />
      <Loadable tc={tc} testId="rev-overview" deps={[token, JSON.stringify(f)]} load={() => billingApi.overview(token!, f)}>
        {o => (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="rev-overview-figures">
              <Stat label={tc('rev.ov.invoiced')} value={<span data-testid="rev-ov-invoiced">{tzs(o.invoiced.totalTzs, locale)}</span>} sub={tc('rev.ov.invoicedSub', { count: o.invoiced.count })} />
              <Stat label={tc('rev.ov.collected')} value={<span data-testid="rev-ov-collected">{tzs(o.verifiedCollectionsTzs, locale)}</span>} sub={tc('rev.ov.collectedSub')} />
              <Stat label={tc('rev.ov.outstanding')} value={<span data-testid="rev-ov-outstanding">{tzs(o.outstandingTzs, locale)}</span>} sub={tc('rev.ov.outstandingSub')} />
              <Stat label={tc('rev.ov.actual')} value={<span data-testid="rev-ov-actual">{tzs(o.actualRevenueTzs, locale)}</span>} sub={tc('rev.ov.actualSub')} />
              <Stat label={tc('rev.ov.mrr')} value={<span data-testid="rev-ov-mrr">{tzs(o.monthlyRecurringRevenueTzs, locale)}</span>} sub={tc('rev.ov.mrrSub', { count: o.payingSubscriptions })} />
              <Stat label={tc('rev.ov.arr')} value={tzs(o.annualisedRecurringRevenueTzs, locale)} sub={tc('rev.ov.arrSub')} />
              <Stat label={tc('rev.ov.credits')} value={tzs(o.accountCreditTzs, locale)} sub={tc('rev.ov.creditsSub', { notes: tzs(o.creditNotesTzs, locale) })} />
              <Stat label={tc('rev.ov.refunds')} value={tzs(o.refundRequestsTzs, locale)} sub={tc('rev.ov.refundsSub', { paid: tzs(o.refundsDisbursedTzs, locale) })} />
            </div>
            <p className={muted}>{tc('rev.ov.simulatedNote')}</p>
            <Card><CardContent className="space-y-3">
              <h3 className={title}>{tc('rev.ov.queues')}</h3>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => go('payments')} data-testid="rev-queue-notices">{tc('rev.ov.queueNotices', { count: o.queues.paymentNotices })}</Button>
                <Button size="sm" variant="secondary" onClick={() => go('approvals')} data-testid="rev-queue-requests">{tc('rev.ov.queueRequests', { count: o.queues.financialRequests })}</Button>
                <Button size="sm" variant="secondary" onClick={() => go('reconciliation')} data-testid="rev-queue-failed">{tc('rev.ov.queueFailed', { count: o.queues.failedActivations })}</Button>
              </div>
            </CardContent></Card>
            <Card><CardContent className="space-y-3">
              <h3 className={title}>{tc('rev.ov.switches')}</h3>
              <ul className="grid gap-2 text-sm sm:grid-cols-2" data-testid="rev-switches">
                {([['billingEngine', o.switches.billingEngine], ['invoiceIssuance', o.switches.invoiceIssuance], ['manualPaymentVerification', o.switches.manualPaymentVerification], ['lifecycleJobs', o.switches.lifecycleJobs],
                  ['notifications', o.switches.notifications], ['paymentProvider', o.switches.paymentProvider], ['featureEnforcement', o.switches.featureEnforcement], ['liveCharging', o.switches.liveCharging]] as [string, boolean][]).map(([k, on]) => (
                  <li key={k} className="flex items-center justify-between gap-3"><span>{tc(`rev.switch.${k}`)}</span><Badge tone={on ? 'info' : 'gray'}>{tc(on ? 'rev.on' : 'rev.off')}</Badge></li>
                ))}
              </ul>
              <p className={muted}>{o.currentPolicy ? tc('rev.ov.policy', { version: o.currentPolicy.version, trial: o.currentPolicy.rules.trialDays, grace: o.currentPolicy.rules.graceDays, due: o.currentPolicy.rules.invoiceDueDays }) : tc('rev.ov.noPolicy')}</p>
            </CardContent></Card>
          </div>
        )}
      </Loadable>
    </div>
  );
}

// ── 2. Charges ───────────────────────────────────────────────────────────────
function ChargesView() {
  const { token, tc, locale, can } = useRev();
  const [f, setF] = useState<Filters>({});
  const [dialog, setDialog] = useState<null | 'one_time' | { release: string } | { cancel: string }>(null);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} statuses={['pending', 'held', 'invoiced', 'waived', 'cancelled']} tc={tc} />
      {notice && <Alert tone="success"><span data-testid="rev-notice">{notice}</span></Alert>}
      <Loadable tc={tc} testId="rev-charges" deps={[token, JSON.stringify(f), notice]} load={() => billingApi.charges(token!, f)}>
        {(d) => (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3"><p className={muted}>{tc('rev.charges.note')}</p>{can.adjust && <Button size="sm" onClick={() => setDialog('one_time')} data-testid="rev-charge-new"><Plus className="h-4 w-4" />{tc('rev.charges.oneTime')}</Button>}</div>
            <Table tc={tc} testId="rev-charges-table" empty={tc('rev.charges.empty')} rows={d.rows} columns={[
              { key: 'partner', cell: r => partnerCell(r.partner, tc) },
              { key: 'description', cell: r => <>{r.description}<div className={muted}>{tc(`rev.source.${r.sourceType}`)}{r.periodStart && r.periodEnd ? ` · ${day(r.periodStart, locale)} – ${day(r.periodEnd, locale)}` : ''}</div></> },
              { key: 'net', right: true, cell: r => <>{tzs(r.netTzs, locale)}{r.discountTzs > 0 && <div className={muted}>{tc('rev.charges.discount', { amount: tzs(r.discountTzs, locale) })}</div>}</> },
              { key: 'tax', right: true, cell: r => tzs(r.taxTzs, locale) },
              { key: 'gross', right: true, cell: r => tzs(r.grossTzs, locale) },
              { key: 'status', cell: r => <><State value={r.status} tc={tc} />{r.statusReason && <div className={muted}>{tc(`rev.reason.${r.statusReason}`)}</div>}</> },
              { key: '_a', right: true, cell: r => can.adjust && (r.status === 'held' || r.status === 'pending') && (
                <span className="flex justify-end gap-1">
                  {r.status === 'held' && <Button size="sm" variant="ghost" onClick={() => setDialog({ release: r.id })}>{tc('rev.charges.release')}</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ cancel: r.id })}>{tc('rev.charges.cancel')}</Button>
                </span>
              ) },
            ]} />
          </div>
        )}
      </Loadable>
      {dialog === 'one_time' && <OneTimeChargeDialog onClose={() => setDialog(null)} onSent={() => { setDialog(null); setNotice(tc('rev.sent')); }} />}
      {dialog && typeof dialog === 'object' && 'release' in dialog && <FinanceDialog title={tc('rev.kind.charge_release')} kind="charge_release" payload={() => ({ chargeId: dialog.release })} onClose={() => setDialog(null)} onSent={() => { setDialog(null); setNotice(tc('rev.sent')); }} />}
      {dialog && typeof dialog === 'object' && 'cancel' in dialog && <FinanceDialog title={tc('rev.kind.charge_cancel')} kind="charge_cancel" payload={() => ({ chargeId: dialog.cancel })} onClose={() => setDialog(null)} onSent={() => { setDialog(null); setNotice(tc('rev.sent')); }} />}
    </div>
  );
}

/** Every finance change goes through this: its fields, a reason, "Send for approval". Nothing changes until someone else approves. */
export function FinanceDialog({ title: heading, kind, payload, children, valid = true, onClose, onSent, note }: { title: string; kind: string; payload: () => Record<string, unknown>; children?: ReactNode; valid?: boolean; onClose: () => void; onSent: () => void; note?: string }) {
  const { token, tc } = useRev();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (reason.trim().length < 5) { setError(tc('rev.reasonRequired')); return; }
    setBusy(true); setError(null);
    try { await billingApi.createRequest(token, { kind, payload: payload(), reason: reason.trim() }); onSent(); } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={heading} size="lg" testId={`rev-request-${kind}`}>
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="rev-request-error">{error}</span></Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{note ?? tc('rev.request.note')}</p>
        {children}
        <Field label={tc('com.reason')} hint={tc('rev.reasonHint')} required><Textarea rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} data-testid="rev-request-reason" /></Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={!valid} data-testid="rev-request-send">{tc('com.send')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
export const amountOf = (v: string) => (/^\d{1,10}$/.test(v) ? Number(v) : 0);
export function PickedPartner({ partner, onPick, onClear, tc }: { partner: PartnerRow | null; onPick: (p: PartnerRow) => void; onClear: () => void; tc: Tc }) {
  return partner
    ? <p className="flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="rev-picked-partner"><span><span className="font-medium">{partner.name}</span> <span className={muted}>{tc(`com.pt.${partner.partnerType}`)}</span></span><Button type="button" size="sm" variant="ghost" onClick={onClear}>{tc('rev.change')}</Button></p>
    : <PartnerPicker onPick={onPick} autoSearch />;
}
function OneTimeChargeDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { tc } = useRev();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <FinanceDialog title={tc('rev.charges.oneTime')} kind="one_time_charge" valid={Boolean(partner && description.trim() && amountOf(amount) > 0)} onClose={onClose} onSent={onSent}
      payload={() => ({ subjectType: partner!.subjectType, subjectId: partner!.subjectId, description: description.trim(), unitPriceTzs: amountOf(amount), quantity: 1 })}>
      <PickedPartner partner={partner} onPick={setPartner} onClear={() => setPartner(null)} tc={tc} />
      <Field label={tc('rev.col.description')} required><Input value={description} maxLength={200} onChange={e => setDescription(e.target.value)} data-testid="rev-onetime-description" /></Field>
      <Field label={tc('rev.amount')} hint={tc('rev.amountHint')} required><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} data-testid="rev-onetime-amount" /></Field>
    </FinanceDialog>
  );
}

// ── 3. Invoices ──────────────────────────────────────────────────────────────
function InvoicesView() {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState<Filters>({});
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} statuses={['draft', 'issued', 'partially_paid', 'paid', 'void']} tc={tc} />
      <Loadable tc={tc} testId="rev-invoices" deps={[token, JSON.stringify(f), tick]} load={() => billingApi.invoices(token!, f)}>
        {d => (
          <Table tc={tc} testId="rev-invoices-table" empty={tc('rev.invoices.empty')} rows={d.rows} columns={[
            { key: 'number', cell: r => <button className="font-medium underline" onClick={() => setOpen(r.id)} data-testid={`rev-invoice-open-${r.id}`}>{r.number ?? tc('rev.invoices.draftNoNumber')}</button> },
            { key: 'partner', cell: r => partnerCell(r.partner, tc) },
            { key: 'issued', cell: r => <>{r.issuedAt ? day(r.issuedAt, locale) : '—'}<div className={muted}>{r.dueAt ? tc('rev.invoices.due', { date: day(r.dueAt, locale) }) : ''}</div></> },
            { key: 'total', right: true, cell: r => tzs(r.totalTzs, locale) },
            { key: 'paid', right: true, cell: r => tzs(r.paidTzs + r.creditedTzs, locale) },
            { key: 'balance', right: true, cell: r => tzs(r.balanceTzs, locale) },
            { key: 'status', cell: r => <><State value={r.status} tc={tc} />{r.overdue && <div className="text-xs text-[var(--color-fg-error-primary)]">{tc('rev.invoices.overdue')}</div>}{r.lapsedAt && <div className={muted}>{tc('rev.invoices.lapsed')}</div>}</> },
          ]} />
        )}
      </Loadable>
      {open && <InvoiceDialog id={open} onClose={() => { setOpen(null); setTick(n => n + 1); }} />}
    </div>
  );
}

function InvoiceDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { token, tc, locale, can } = useRev();
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<null | 'notice' | 'void' | 'credit_note' | 'credit'>(null);
  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(null); setNotice(null);
    try { await work(); setNotice(done); setTick(n => n + 1); } catch (err) { setError(why(tc, err)); } finally { setBusy(false); }
  };
  const openPdf = async () => {
    setError(null);
    try { const { blob } = await billingApi.file(token!, billingApi.pdfPath(id), 'invoice.pdf'); window.open(URL.createObjectURL(blob), '_blank', 'noopener'); } catch (err) { setError(why(tc, err)); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('rev.invoice.title')} size="xl" testId="rev-invoice-dialog">
      <Loadable tc={tc} testId="rev-invoice" deps={[token, id, tick]} load={() => billingApi.invoice(token!, id)}>
        {({ invoice: i, lines, notices, creditNotes, partner }) => (
          <div className="space-y-4">
            <Alert tone="warning"><span data-testid="rev-invoice-test-notice">{i.documentNotice}</span></Alert>
            {error && <Alert tone="error"><span data-testid="rev-invoice-error">{error}</span></Alert>}
            {notice && <Alert tone="success"><span data-testid="rev-invoice-notice">{notice}</span></Alert>}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-lg font-semibold" data-testid="rev-invoice-number">{i.number ?? tc('rev.invoices.draftNoNumber')}</p><p className="text-sm">{partner?.name ?? i.billTo.name}</p><p className={muted}>{i.issuedAt ? tc('rev.invoice.issuedDue', { issued: day(i.issuedAt, locale), due: day(i.dueAt, locale) }) : tc('rev.invoice.preview')}</p></div>
              <span data-testid="rev-invoice-status"><State value={i.status} tc={tc} /></span>
            </div>
            <table className="w-full text-sm" data-testid="rev-invoice-lines">
              <thead className={tableHead}><tr><th scope="col" className={th}>{tc('rev.col.description')}</th><th scope="col" className={`${th} text-right`}>{tc('rev.col.net')}</th><th scope="col" className={`${th} text-right`}>{tc('rev.col.tax')}</th><th scope="col" className={`${th} text-right`}>{tc('rev.col.gross')}</th></tr></thead>
              <tbody>{lines.map(l => <tr key={l.id} className={row}><td className={td}>{l.description}{l.discountTzs > 0 && <div className={muted}>{tc('rev.charges.discount', { amount: tzs(l.discountTzs, locale) })}</div>}</td><td className={`${td} text-right tabular-nums`}>{tzs(l.netTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(l.taxTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(l.grossTzs, locale)}</td></tr>)}</tbody>
            </table>
            <dl className="ml-auto grid max-w-xs grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums">
              <dt>{tc('rev.col.net')}</dt><dd className="text-right">{tzs(i.netTzs, locale)}</dd>
              <dt>{tc('rev.invoice.tax', { treatment: i.taxSnapshot ? tc(`rev.tax.${i.taxSnapshot.treatment}`) : '—' })}</dt><dd className="text-right">{tzs(i.taxTzs, locale)}</dd>
              <dt className="font-semibold">{tc('rev.col.total')}</dt><dd className="text-right font-semibold" data-testid="rev-invoice-total">{tzs(i.totalTzs, locale)}</dd>
              <dt>{tc('rev.col.paid')}</dt><dd className="text-right">{tzs(i.paidTzs, locale)}</dd>
              {i.creditedTzs > 0 && <><dt>{tc('rev.invoice.credited')}</dt><dd className="text-right">{tzs(i.creditedTzs, locale)}</dd></>}
              <dt className="font-semibold">{tc('rev.col.balance')}</dt><dd className="text-right font-semibold" data-testid="rev-invoice-balance">{tzs(i.balanceTzs, locale)}</dd>
            </dl>
            {notices.length > 0 && (
              <div><h3 className={title}>{tc('rev.tab.payments')}</h3>
                <ul className="mt-2 space-y-1 text-sm">{notices.map(n => <li key={n.id} className="flex flex-wrap items-center justify-between gap-2"><span>{tzs(n.amountTzs, locale)} · {tc(`rev.method.${n.method}`)} · {n.reference} · {n.paidOn}</span><State value={n.status} tc={tc} /></li>)}</ul>
              </div>
            )}
            {creditNotes.length > 0 && <ul className="space-y-1 text-sm">{creditNotes.map(c => <li key={c.id}>{tc('rev.invoice.creditNote', { number: c.number, amount: tzs(c.totalTzs, locale) })}</li>)}</ul>}
            <div className="flex flex-wrap gap-2 border-t border-[var(--color-border-secondary)] pt-4">
              <Button size="sm" variant="secondary" onClick={() => void openPdf()} data-testid="rev-invoice-pdf"><FileText className="h-4 w-4" />{tc('rev.invoice.pdf')}</Button>
              {can.operate && i.status === 'draft' && <Button size="sm" loading={busy} onClick={() => void act(() => billingApi.issue(token!, id), tc('rev.invoice.issuedDone'))} data-testid="rev-invoice-issue">{tc('rev.invoice.issue')}</Button>}
              {can.operate && i.status === 'draft' && <Button size="sm" variant="ghost" loading={busy} onClick={() => void act(() => billingApi.discard(token!, id).then(onClose), '')} data-testid="rev-invoice-discard">{tc('rev.invoice.discard')}</Button>}
              {can.verify && i.status !== 'draft' && <Button size="sm" variant="secondary" onClick={() => setForm('notice')} data-testid="rev-invoice-record-payment">{tc('rev.invoice.recordPayment')}</Button>}
              {can.operate && (i.status === 'issued' || i.status === 'partially_paid') && <Button size="sm" variant="secondary" onClick={() => setForm('credit')} data-testid="rev-invoice-apply-credit">{tc('rev.invoice.applyCredit')}</Button>}
              {can.operate && i.status === 'paid' && <Button size="sm" variant="ghost" loading={busy} onClick={() => void act(() => billingApi.retryActivation(token!, id), tc('rev.invoice.retried'))} data-testid="rev-invoice-retry">{tc('rev.invoice.retry')}</Button>}
              {can.adjust && i.status === 'issued' && <Button size="sm" variant="ghost" onClick={() => setForm('void')} data-testid="rev-invoice-void">{tc('rev.kind.invoice_void')}</Button>}
              {can.adjust && ['issued', 'partially_paid', 'paid'].includes(i.status) && <Button size="sm" variant="ghost" onClick={() => setForm('credit_note')} data-testid="rev-invoice-credit-note">{tc('rev.kind.credit_note')}</Button>}
            </div>
            {form === 'notice' && <NoticeDialog invoice={i} onClose={() => setForm(null)} onDone={() => { setForm(null); setNotice(tc('rev.pay.recorded')); setTick(n => n + 1); }} />}
            {form === 'credit' && <AmountDialog title={tc('rev.invoice.applyCredit')} max={i.balanceTzs} onClose={() => setForm(null)} onSubmit={async (a) => { await billingApi.applyCredit(token!, id, a); setForm(null); setNotice(tc('rev.invoice.creditApplied')); setTick(n => n + 1); }} />}
            {form === 'void' && <FinanceDialog title={tc('rev.kind.invoice_void')} kind="invoice_void" payload={() => ({ invoiceId: id })} note={tc('rev.invoice.voidNote')} onClose={() => setForm(null)} onSent={() => { setForm(null); setNotice(tc('rev.sent')); }} />}
            {form === 'credit_note' && <CreditNoteDialog invoice={i} onClose={() => setForm(null)} onSent={() => { setForm(null); setNotice(tc('rev.sent')); }} />}
          </div>
        )}
      </Loadable>
    </Dialog>
  );
}
function AmountDialog({ title: heading, max, onClose, onSubmit }: { title: string; max: number; onClose: () => void; onSubmit: (amount: number) => Promise<void> }) {
  const { tc, locale } = useRev();
  const [amount, setAmount] = useState(String(max));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onClose={onClose} title={heading} testId="rev-amount-dialog">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await onSubmit(amountOf(amount)); } catch (err) { setError(why(tc, err)); setBusy(false); } }}>
        {error && <Alert tone="error"><span data-testid="rev-amount-error">{error}</span></Alert>}
        <Field label={tc('rev.amount')} hint={tc('rev.amountMax', { max: tzs(max, locale) })} required><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} data-testid="rev-amount" /></Field>
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={amountOf(amount) < 1} data-testid="rev-amount-save">{tc('rev.confirm')}</Button></DialogFooter>
      </form>
    </Dialog>
  );
}
function CreditNoteDialog({ invoice, onClose, onSent }: { invoice: Invoice; onClose: () => void; onSent: () => void }) {
  const { tc } = useRev();
  const [amount, setAmount] = useState('');
  const [disposition, setDisposition] = useState(invoice.balanceTzs > 0 ? 'reduce_balance' : 'account_credit');
  return (
    <FinanceDialog title={tc('rev.kind.credit_note')} kind="credit_note" valid={amountOf(amount) > 0} payload={() => ({ invoiceId: invoice.id, amountTzs: amountOf(amount), disposition })} onClose={onClose} onSent={onSent}>
      <Field label={tc('rev.amount')} required><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} data-testid="rev-credit-note-amount" /></Field>
      <Field label={tc('rev.creditNote.disposition')} required>
        <Select value={disposition} onChange={e => setDisposition(e.target.value)} data-testid="rev-credit-note-disposition"><option value="reduce_balance">{tc('rev.creditNote.reduce_balance')}</option><option value="account_credit">{tc('rev.creditNote.account_credit')}</option></Select>
      </Field>
    </FinanceDialog>
  );
}
function NoticeDialog({ invoice, onClose, onDone }: { invoice: Invoice; onClose: () => void; onDone: () => void }) {
  const { token, tc, locale } = useRev();
  const [amount, setAmount] = useState(String(invoice.balanceTzs || ''));
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10));
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await billingApi.submitNotice(token!, invoice.id, { amountTzs: amountOf(amount), method, reference: reference.trim(), paidOn, evidenceRef: evidence.trim() || undefined }); onDone(); } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('rev.invoice.recordPayment')} size="lg" testId="rev-notice-dialog">
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="rev-notice-error">{error}</span></Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('rev.pay.note', { balance: tzs(invoice.balanceTzs, locale) })}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('rev.amount')} required><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} data-testid="rev-notice-amount" /></Field>
          <Field label={tc('rev.pay.method')} required><Select value={method} onChange={e => setMethod(e.target.value)} data-testid="rev-notice-method">{['bank_transfer', 'mobile_money', 'cash_deposit', 'cheque', 'other'].map(m => <option key={m} value={m}>{tc(`rev.method.${m}`)}</option>)}</Select></Field>
          <Field label={tc('rev.pay.reference')} required><Input value={reference} maxLength={120} onChange={e => setReference(e.target.value)} data-testid="rev-notice-reference" /></Field>
          <Field label={tc('rev.pay.paidOn')} required><Input type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} data-testid="rev-notice-date" /></Field>
        </div>
        <Field label={tc('rev.pay.evidence')} hint={tc('rev.pay.evidenceHint')}><Input value={evidence} maxLength={300} onChange={e => setEvidence(e.target.value)} data-testid="rev-notice-evidence" /></Field>
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={amountOf(amount) < 1 || reference.trim().length < 4} data-testid="rev-notice-save">{tc('rev.pay.save')}</Button></DialogFooter>
      </form>
    </Dialog>
  );
}

// ── 4. Payment notices ───────────────────────────────────────────────────────
function PaymentsView() {
  const { token, tc, locale, can, userId } = useRev();
  const [f, setF] = useState<Filters>({ status: 'submitted,verified' });
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reject, setReject] = useState<Notice | null>(null);
  const [reverse, setReverse] = useState<Notice | null>(null);
  const act = async (work: () => Promise<unknown>, done: string) => { setError(null); setNotice(null); try { await work(); setNotice(done); setTick(n => n + 1); } catch (err) { setError(why(tc, err)); } };
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={tc('rev.filter.status')}>
          <Select value={f.status ?? ''} onChange={e => setF({ ...f, status: e.target.value || undefined })} data-testid="rev-pay-filter"><option value="submitted,verified">{tc('rev.pay.open')}</option><option value="">{tc('rev.filter.all')}</option>{['approved', 'rejected', 'withdrawn', 'reversed'].map(s => <option key={s} value={s}>{tc(`rev.state.${s}`)}</option>)}</Select>
        </Field>
      </div>
      <p className={muted}>{tc('rev.pay.rule')}</p>
      {error && <Alert tone="error"><span data-testid="rev-pay-error">{error}</span></Alert>}
      {notice && <Alert tone="success"><span data-testid="rev-pay-notice">{notice}</span></Alert>}
      <Loadable tc={tc} testId="rev-payments" deps={[token, JSON.stringify(f), tick]} load={() => billingApi.notices(token!, f)}>
        {d => (
          <Table tc={tc} testId="rev-payments-table" empty={tc('rev.pay.empty')} rows={d.rows} columns={[
            { key: 'partner', cell: r => partnerCell(r.partner, tc) },
            { key: 'amount', right: true, cell: r => tzs(r.amountTzs, locale) },
            { key: 'reference', cell: r => <>{r.reference}<div className={muted}>{tc(`rev.method.${r.method}`)} · {r.paidOn}</div></> },
            { key: 'submitted', cell: r => <>{dayTime(r.submittedAt, locale)}<div className={muted}>{tc(`rev.pay.by.${r.submittedRole}`)}</div></> },
            { key: 'status', cell: r => <><State value={r.status} tc={tc} />{r.activationStatus === 'failed' && <div className="text-xs text-[var(--color-fg-error-primary)]">{tc('rev.pay.activationFailed')}</div>}{r.rejectionReason && <div className={muted}>{r.rejectionReason}</div>}</> },
            { key: '_a', right: true, cell: r => (
              <span className="flex flex-wrap justify-end gap-1">
                {can.verify && r.status === 'submitted' && r.submittedBy !== userId && <Button size="sm" onClick={() => void act(() => billingApi.verifyNotice(token!, r.id), tc('rev.pay.verified'))} data-testid={`rev-pay-verify-${r.id}`}>{tc('rev.pay.verify')}</Button>}
                {can.verify && r.status === 'submitted' && r.submittedBy === userId && <span className={muted} data-testid={`rev-pay-own-${r.id}`}>{tc('rev.pay.ownNotice')}</span>}
                {can.approvePayment && r.status === 'verified' && r.verifiedBy !== userId && r.submittedBy !== userId && <Button size="sm" onClick={() => void act(() => billingApi.decideNotice(token!, r.id, 'approve'), tc('rev.pay.approved'))} data-testid={`rev-pay-approve-${r.id}`}>{tc('rev.pay.approve')}</Button>}
                {can.approvePayment && r.status === 'verified' && (r.verifiedBy === userId || r.submittedBy === userId) && <span className={muted} data-testid={`rev-pay-own-${r.id}`}>{tc('rev.pay.ownVerification')}</span>}
                {can.approvePayment && (r.status === 'submitted' || r.status === 'verified') && <Button size="sm" variant="ghost" onClick={() => setReject(r)} data-testid={`rev-pay-reject-${r.id}`}>{tc('rev.pay.reject')}</Button>}
                {can.adjust && r.status === 'approved' && <Button size="sm" variant="ghost" onClick={() => setReverse(r)} data-testid={`rev-pay-reverse-${r.id}`}>{tc('rev.kind.payment_reversal')}</Button>}
              </span>
            ) },
          ]} />
        )}
      </Loadable>
      {reject && <ReasonDialog title={tc('rev.pay.reject')} onClose={() => setReject(null)} onSubmit={async (reason) => { await billingApi.decideNotice(token!, reject.id, 'reject', reason); setReject(null); setNotice(tc('rev.pay.rejected')); setTick(n => n + 1); }} />}
      {reverse && <FinanceDialog title={tc('rev.kind.payment_reversal')} kind="payment_reversal" payload={() => ({ noticeId: reverse.id })} note={tc('rev.pay.reversalNote')} onClose={() => setReverse(null)} onSent={() => { setReverse(null); setNotice(tc('rev.sent')); }} />}
    </div>
  );
}
export function ReasonDialog({ title: heading, onClose, onSubmit }: { title: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const { tc } = useRev();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onClose={onClose} title={heading} testId="rev-reason-dialog">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await onSubmit(reason.trim()); } catch (err) { setError(why(tc, err)); setBusy(false); } }}>
        {error && <Alert tone="error"><span data-testid="rev-reason-error">{error}</span></Alert>}
        <Field label={tc('com.reason')} hint={tc('rev.reasonHint')} required><Textarea rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} data-testid="rev-reason" /></Field>
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={reason.trim().length < 5} data-testid="rev-reason-save">{tc('rev.confirm')}</Button></DialogFooter>
      </form>
    </Dialog>
  );
}

// ── 5. Allocations and reconciliation ────────────────────────────────────────
/** BL-38: money received whose benefit could not be applied. Money is kept; nothing is refunded automatically.
 *  Each resolution is prepared by one person and approved by another (Financial approvals); a credit is given once. */
function UnappliedSection({ tick, onChanged }: { tick: number; onChanged: () => void }) {
  const { token, tc, locale, can } = useRev();
  const [status, setStatus] = useState('open');
  const [resolve, setResolve] = useState<null | { c: UnappliedCase; resolution: string; reference: string; amount: string; check: string | null }>(null);
  const open = async (c: UnappliedCase) => {
    const d = await unappliedApi.detail(token!, c.noticeId).catch(() => null);
    setResolve({ c, resolution: d?.revalidation?.wouldApply ? 'retry_activation' : 'alternative_fulfilment', reference: '', amount: String(c.paidTzs), check: d?.revalidation ? (d.revalidation.wouldApply ? null : d.revalidation.reason) : null });
  };
  return (
    <section className="space-y-2" id="rev-recon-unapplied"><h3 className={title}>{tc('rev.unapplied.title')}</h3><p className={muted}>{tc('rev.unapplied.note')}</p>
      <Field label={tc('rev.col.status')}><Select value={status} onChange={e => setStatus(e.target.value)} data-testid="rev-unapplied-status">{['open', 'resolved', 'all'].map(k => <option key={k} value={k}>{tc(`rev.unapplied.filter.${k}`)}</option>)}</Select></Field>
      <Loadable tc={tc} testId="rev-unapplied" deps={[token, tick, status]} load={() => unappliedApi.list(token!, status)}>
        {data => <Table tc={tc} testId="rev-unapplied-table" empty={tc('rev.recon.none')} rows={data.rows} columns={[
          { key: 'partner', cell: r => partnerCell(r.partner, tc) },
          { key: 'amount', right: true, cell: r => tzs(r.paidTzs, locale) },
          { key: 'problem', cell: r => <>{tc(`rev.unapplied.reason.${r.reason}`) === `rev.unapplied.reason.${r.reason}` ? r.reason : tc(`rev.unapplied.reason.${r.reason}`)}<div className={muted}>{tc('rev.unapplied.failures', { count: r.failures, date: dayTime(r.detectedAt, locale) })}</div></> },
          { key: 'status', cell: r => <><Badge tone="success">{tc('rev.unapplied.fin.paid')}</Badge> <Badge tone={r.fulfilmentStatus === 'not_applied' ? 'warning' : 'info'}>{tc(`rev.unapplied.ful.${r.fulfilmentStatus}`)}</Badge></> },
          { key: '_a', right: true, cell: r => can.operate && r.status === 'open' && <Button size="sm" onClick={() => void open(r)} data-testid={`rev-unapplied-resolve-${r.noticeId}`}>{tc('rev.unapplied.resolve')}</Button> },
        ]} />}
      </Loadable>
      {resolve && (
        <FinanceDialog title={tc('rev.unapplied.resolve')} kind="unapplied_resolve" onClose={() => setResolve(null)} onSent={() => { setResolve(null); onChanged(); }}
          valid={resolve.resolution === 'retry_activation' ? !resolve.check : resolve.resolution === 'alternative_fulfilment' ? resolve.reference.trim().length >= 5 : amountOf(resolve.amount) > 0 && amountOf(resolve.amount) <= resolve.c.paidTzs}
          payload={() => ({ noticeId: resolve.c.noticeId, resolution: resolve.resolution, ...(resolve.resolution === 'alternative_fulfilment' ? { reference: resolve.reference.trim() } : {}), ...(resolve.resolution === 'account_credit' ? { amountTzs: amountOf(resolve.amount) } : {}) })}
          note={tc('rev.unapplied.dialogNote')}>
          <Field label={tc('rev.unapplied.how')}><Select value={resolve.resolution} onChange={e => setResolve({ ...resolve, resolution: e.target.value })} data-testid="rev-unapplied-resolution">{['retry_activation', 'alternative_fulfilment', 'account_credit'].map(k => <option key={k} value={k}>{tc(`rev.unapplied.res.${k}`)}</option>)}</Select></Field>
          {resolve.resolution === 'retry_activation' && resolve.check && <Alert tone="warning"><span data-testid="rev-unapplied-check">{tc('rev.unapplied.stillFails', { reason: resolve.check })}</span></Alert>}
          {resolve.resolution === 'alternative_fulfilment' && <Field label={tc('rev.unapplied.reference')} hint={tc('rev.unapplied.referenceHint')} required><Input value={resolve.reference} maxLength={300} onChange={e => setResolve({ ...resolve, reference: e.target.value })} data-testid="rev-unapplied-reference" /></Field>}
          {resolve.resolution === 'account_credit' && <Field label={tc('rev.amount')} hint={tc('rev.unapplied.creditHint', { max: tzs(resolve.c.paidTzs, locale) })} required><Input inputMode="numeric" value={resolve.amount} onChange={e => setResolve({ ...resolve, amount: e.target.value })} data-testid="rev-unapplied-amount" /></Field>}
        </FinanceDialog>
      )}
    </section>
  );
}

function ReconciliationView() {
  const { token, tc, locale } = useRev();
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <Loadable tc={tc} testId="rev-recon" deps={[token, tick]} load={async () => ({ rec: await billingApi.reconciliation(token!), alloc: await billingApi.allocations(token!, { limit: '100' }), reversals: await billingApi.reversals(token!, 'all') })}>
      {({ rec, alloc, reversals }) => (
        <div className="space-y-5">
          <Alert tone={rec.balanced ? 'success' : 'error'}><span data-testid="rev-recon-balanced">{tc(rec.balanced ? 'rev.recon.balanced' : 'rev.recon.unbalanced', { count: rec.invoicesNotMatchingAllocations.length })}</span></Alert>
          {/* What needs a person, at a glance; each count jumps to its list. */}
          <nav aria-label={tc('rev.recon.attention')} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="rev-recon-summary">
            {([['reversals', reversals.rows.filter(r => r.state === 'open').length], ['failed', rec.failedActivations.length], ['review', rec.paymentsNeedingReview.length], ['unused', rec.unusedPrepaidReviews.length], ['credits', rec.accountCredits.length]] as const).map(([k, count]) => (
              <a key={k} href={`#rev-recon-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`rev-recon-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3 text-sm hover:bg-[var(--color-bg-secondary)]" data-testid={`rev-recon-count-${k}`}>
                <span className="block text-xl font-semibold tabular-nums">{count}</span><span className={muted}>{tc(`rev.recon.short.${k}`)}</span>
              </a>
            ))}
          </nav>
          <section className="space-y-2" id="rev-recon-reversals"><h3 className={title}>{tc('rev.recon.reversals')}</h3><p className={muted}>{tc('rev.recon.reversalsNote')}</p>
            <Table tc={tc} testId="rev-recon-reversals" empty={tc('rev.recon.none')} rows={reversals.rows.map(r => ({ ...r, id: r.noticeId }))} columns={[
              { key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'amount', right: true, cell: r => tzs(r.amountTzs, locale) }, { key: 'reference', cell: r => r.reference },
              { key: 'reversed', cell: r => dayTime(r.reversedAt, locale) }, { key: 'status', cell: r => <State value={r.state === 'open' ? 'pending' : 'done'} tc={tc} /> },
              { key: '_a', right: true, cell: r => <Button size="sm" variant={r.state === 'open' ? 'primary' : 'ghost'} onClick={() => setOpenCase(r.noticeId)} data-testid={`rev-reversal-open-${r.noticeId}`}>{tc('rev.recon.open')}</Button> },
            ]} />
          </section>
          {openCase && <ReversalDialog noticeId={openCase} onClose={() => { setOpenCase(null); setTick(n => n + 1); }} />}
          <UnappliedSection tick={tick} onChanged={() => setTick(n => n + 1)} />
          <section className="space-y-2" id="rev-recon-failed"><h3 className={title}>{tc('rev.recon.failed')}</h3>
            <Table tc={tc} testId="rev-recon-failed" empty={tc('rev.recon.none')} rows={rec.failedActivations} columns={[{ key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'amount', right: true, cell: r => tzs(r.amountTzs, locale) }, { key: 'reference', cell: r => r.reference }, { key: 'problem', cell: r => r.activationError ?? '' }]} />
          </section>
          <section className="space-y-2" id="rev-recon-review"><h3 className={title}>{tc('rev.recon.review')}</h3>
            <Table tc={tc} testId="rev-recon-review" empty={tc('rev.recon.none')} rows={rec.paymentsNeedingReview.map(r => ({ ...r, id: `${r.noticeId}-${r.reason}` }))} columns={[{ key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'amount', right: true, cell: r => tzs(r.amountTzs, locale) }, { key: 'problem', cell: r => tc(`rev.review.${r.reason}`) }, { key: 'date', cell: r => dayTime(r.at, locale) }]} />
          </section>
          <section className="space-y-2" id="rev-recon-unused"><h3 className={title}>{tc('rev.recon.unused')}</h3><p className={muted}>{tc('rev.recon.unusedNote')}</p>
            <Table tc={tc} testId="rev-recon-unused" empty={tc('rev.recon.none')} rows={rec.unusedPrepaidReviews.map(r => ({ ...r, id: `${r.subscriptionId}-${r.reason ?? ''}` }))} columns={[{ key: 'partner', cell: r => <>{partnerCell(r.partner, tc)}<div className={muted}>{tc(r.addOn ? 'rev.recon.forAddOn' : 'rev.recon.forSubscription')}{r.reason ? ` · ${tc(`rev.recon.why.${r.reason}`) === `rev.recon.why.${r.reason}` ? r.reason : tc(`rev.recon.why.${r.reason}`)}` : ''}</div></> }, { key: 'days', cell: r => tc('rev.recon.days', { left: r.daysLeft, total: r.daysInPeriod }) }, { key: 'paid', right: true, cell: r => tzs(r.paidTzs, locale) }, { key: 'suggested', right: true, cell: r => tzs(r.suggestedCreditTzs, locale) }]} />
          </section>
          <section className="space-y-2" id="rev-recon-credits"><h3 className={title}>{tc('rev.recon.credits')}</h3>
            <Table tc={tc} testId="rev-recon-credits" empty={tc('rev.recon.none')} rows={rec.accountCredits.map(r => ({ ...r, id: r.billingAccountId }))} columns={[{ key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'credit', right: true, cell: r => <span className={r.negative ? 'text-[var(--color-fg-error-primary)]' : ''}>{tzs(r.creditTzs, locale)}</span> }]} />
          </section>
          <section className="space-y-2"><h3 className={title}>{tc('rev.recon.allocations')}</h3><p className={muted}>{tc('rev.recon.allocationsNote')}</p>
            <Table tc={tc} testId="rev-allocations-table" empty={tc('rev.recon.none')} rows={alloc.rows} columns={[{ key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'target', cell: r => tc(`rev.target.${r.target}`) }, { key: 'amount', right: true, cell: r => tzs(r.amountTzs, locale) }, { key: 'problem', cell: r => (r.reason ? tc(`rev.alloc.${r.reason}`) : '') }, { key: 'date', cell: r => dayTime(r.createdAt, locale) }]} />
          </section>
        </div>
      )}
    </Loadable>
  );
}

/** Everything a person needs to reconcile one reversed payment, and a place to record what they decided. */
function ReversalDialog({ noticeId, onClose }: { noticeId: string; onClose: () => void }) {
  const { token, tc, locale, can } = useRev();
  const [tick, setTick] = useState(0);
  const [decision, setDecision] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const line = 'flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--color-border-secondary)] py-2 text-sm last:border-0';
  return (
    <Dialog open onClose={onClose} title={tc('rev.rvs.title')} size="xl" testId="rev-reversal-dialog">
      <Loadable tc={tc} testId="rev-reversal" deps={[token, noticeId, tick]} load={() => billingApi.reversalCase(token!, noticeId)}>
        {c => (
          <div className="space-y-4">
            {error && <Alert tone="error"><span data-testid="rev-reversal-error">{error}</span></Alert>}
            {saved && <Alert tone="success"><span data-testid="rev-reversal-saved">{tc('rev.rvs.saved')}</span></Alert>}
            <p className="text-sm font-medium">{c.partner?.name}</p>
            <dl>
              <div className={line}><dt>{tc('rev.rvs.payment')}</dt><dd className="text-right tabular-nums" data-testid="rev-reversal-payment">{tzs(c.reversedPayment.amountTzs, locale)} · {c.reversedPayment.reference}<div className={muted}>{c.reversedPayment.reason}</div></dd></div>
              <div className={line}><dt>{tc('rev.rvs.invoice')}</dt><dd className="text-right">{c.invoice.number} · <State value={c.invoice.status} tc={tc} /></dd></div>
              <div className={line}><dt className="font-semibold">{tc('rev.rvs.outstanding')}</dt><dd className="text-right font-semibold tabular-nums" data-testid="rev-reversal-outstanding">{tzs(c.outstandingTzs, locale)}</dd></div>
              <div className={line}><dt>{tc('rev.rvs.credit')}</dt><dd className="text-right tabular-nums">{tzs(c.accountCreditTzs, locale)}</dd></div>
              <div className={line}><dt>{tc('rev.rvs.subscription')}</dt><dd className="text-right" data-testid="rev-reversal-subscription">{c.subscription ? <>{c.subscription.plan ? `${c.subscription.plan.name} v${c.subscription.plan.version}` : ''} · <State value={c.subscription.displayState} tc={tc} /><div className={muted}>{tc('rev.rvs.accessKept')}</div></> : tc('rev.rvs.noSubscription')}</dd></div>
              <div className={line}><dt>{tc('rev.rvs.addOns')}</dt><dd className="text-right">{c.addOns.length ? c.addOns.map(a => `${a.quantity} × ${a.status}`).join(', ') : tc('rev.rvs.noAddOns')}</dd></div>
              <div className={line}><dt>{tc('rev.rvs.commitments')}</dt><dd className="text-right">{c.commitments.length || c.planSource?.source === 'arrangement' ? [...(c.planSource?.source === 'arrangement' ? [tc('rev.arr.plan_grant')] : []), ...c.commitments.map(k => `${tc(`rev.arr.${k.kind}`)}${k.protected ? ` (${tc('rev.rvs.protected')})` : ''}`)].join(', ') : tc('rev.rvs.noCommitments')}</dd></div>
            </dl>
            <div><h3 className={title}>{tc('rev.rvs.actions')}</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" data-testid="rev-reversal-actions">{c.requiredActions.map(a => <li key={a.action}><span className="font-medium">{tc(`rev.rvs.act.${a.action}`)}</span>{a.amountTzs ? ` (${tzs(a.amountTzs, locale)})` : ''}</li>)}</ul>
              <p className={`${muted} mt-2`}>{tc('rev.rvs.how')}</p>
            </div>
            {c.decision ? (
              <Alert tone="info"><span data-testid="rev-reversal-decision">{tc('rev.rvs.decided', { decision: tc(`rev.rvs.act.${c.decision.decision}`) })} · {c.decision.note} · {dayTime(c.decision.at, locale)}</span></Alert>
            ) : can.operate && (
              <form className="space-y-3 border-t border-[var(--color-border-secondary)] pt-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await billingApi.resolveReversal(token!, noticeId, decision, note.trim()); setSaved(true); setTick(n => n + 1); } catch (err) { setError(why(tc, err)); } finally { setBusy(false); } }}>
                <h3 className={title}>{tc('rev.rvs.decide')}</h3>
                <Field label={tc('rev.rvs.decision')} required><Select value={decision} onChange={e => setDecision(e.target.value)} data-testid="rev-reversal-decision-select"><option value="">{tc('rev.choose')}</option>{c.allowedDecisions.map(d => <option key={d} value={d}>{tc(`rev.rvs.act.${d}`)}</option>)}</Select></Field>
                <Field label={tc('rev.rvs.note')} hint={tc('rev.reasonHint')} required><Textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} data-testid="rev-reversal-note" /></Field>
                <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={!decision || note.trim().length < 5} data-testid="rev-reversal-save">{tc('rev.rvs.save')}</Button></DialogFooter>
              </form>
            )}
          </div>
        )}
      </Loadable>
    </Dialog>
  );
}

// ── 6. Subscription lifecycle ────────────────────────────────────────────────
function SubscriptionsView() {
  const { token, tc, locale, can } = useRev();
  const [f, setF] = useState<Filters>({});
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'new' | { cancel: BilledSubscription } | { extend: BilledSubscription }>(null);
  const act = async (work: () => Promise<unknown>, done: string) => { setError(null); setNotice(null); try { await work(); setNotice(done); setTick(n => n + 1); } catch (err) { setError(why(tc, err)); } };
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} statuses={['trialing', 'payment_pending', 'active', 'past_due', 'grace', 'cancelled', 'expired']} tc={tc} />
      {error && <Alert tone="error"><span data-testid="rev-subs-error">{error}</span></Alert>}
      {notice && <Alert tone="success"><span data-testid="rev-subs-notice">{notice}</span></Alert>}
      {can.operate && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => void act(async () => { const r = await billingApi.runLifecycle(token!); if (!r.ran) throw new ApiError(409, { error: r.reason ?? 'lifecycle_disabled' }); }, tc('rev.subs.ran'))} data-testid="rev-subs-run"><RefreshCw className="h-4 w-4" />{tc('rev.subs.run')}</Button>
          <Button size="sm" onClick={() => setDialog('new')} data-testid="rev-subs-new"><Plus className="h-4 w-4" />{tc('rev.subs.new')}</Button>
        </div>
      )}
      <Loadable tc={tc} testId="rev-subs" deps={[token, JSON.stringify(f), tick]} load={() => billingApi.subscriptions(token!, f)}>
        {d => (
          <div className="space-y-4">
            <Table tc={tc} testId="rev-subs-table" empty={tc('rev.subs.empty')} rows={d.rows} columns={[
              { key: 'partner', cell: r => partnerCell(r.partner, tc) },
              { key: 'plan', cell: r => <>{r.plan ? `${r.plan.planName} v${r.plan.version}` : r.planVersionId}<div className={muted}>{r.billingPeriod ? tc(`rev.period.${r.billingPeriod}`) : ''}{r.pendingPlan ? ` · ${tc('rev.subs.then', { plan: r.pendingPlan.planName })}` : ''}</div></> },
              { key: 'period', cell: r => <>{r.currentPeriodStart ? `${day(r.currentPeriodStart, locale)} – ${day(r.currentPeriodEnd, locale)}` : '—'}{r.graceEndsAt && <div className={muted}>{tc('rev.subs.graceUntil', { date: day(r.graceEndsAt, locale) })}</div>}{r.cancelAtPeriodEnd && <div className={muted}>{tc('rev.subs.endsAtPeriodEnd')}</div>}</> },
              { key: 'status', cell: r => <><State value={r.displayState} tc={tc} />{r.endReason && <div className={muted}>{tc(`rev.end.${r.endReason}`)}</div>}</> },
              { key: '_a', right: true, cell: r => can.operate && (
                <span className="flex flex-wrap justify-end gap-1">
                  {(r.status === 'active' || r.status === 'trialing' || r.status === 'payment_pending') && !r.cancelAtPeriodEnd && <Button size="sm" variant="ghost" onClick={() => setDialog({ cancel: r })} data-testid={`rev-subs-cancel-${r.id}`}>{tc('rev.subs.cancel')}</Button>}
                  {r.cancelAtPeriodEnd && <Button size="sm" variant="ghost" onClick={() => void act(() => billingApi.resume(token!, r.id), tc('rev.subs.resumed'))} data-testid={`rev-subs-resume-${r.id}`}>{tc('rev.subs.resume')}</Button>}
                  {r.status === 'trialing' && can.configure && <Button size="sm" variant="ghost" onClick={() => setDialog({ extend: r })}>{tc('rev.kind.trial_extension')}</Button>}
                </span>
              ) },
            ]} />
            <details className="text-sm"><summary className="cursor-pointer font-medium" data-testid="rev-subs-transitions">{tc('rev.subs.transitions')}</summary>
              <table className="mt-2 w-full text-sm"><tbody>{Object.entries(d.transitions).flatMap(([from, tos]) => Object.entries(tos).map(([to, cause]) => <tr key={`${from}-${to}`} className={row}><td className={td}>{tc(`rev.state.${from}`)} → {tc(`rev.state.${to}`)}</td><td className={`${td} ${muted}`}>{cause}</td></tr>))}</tbody></table>
            </details>
          </div>
        )}
      </Loadable>
      {dialog === 'new' && <SubscribeDialog onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); setNotice(m); setTick(n => n + 1); }} />}
      {dialog && typeof dialog === 'object' && 'cancel' in dialog && <ReasonDialog title={tc('rev.subs.cancel')} onClose={() => setDialog(null)} onSubmit={async (reason) => { await billingApi.cancel(token!, dialog.cancel.id, reason); setDialog(null); setNotice(tc('rev.subs.cancelled')); setTick(n => n + 1); }} />}
      {dialog && typeof dialog === 'object' && 'extend' in dialog && <ExtendDialog sub={dialog.extend} onClose={() => setDialog(null)} onSent={() => { setDialog(null); setNotice(tc('rev.sent')); }} />}
    </div>
  );
}
function ExtendDialog({ sub, onClose, onSent }: { sub: BilledSubscription; onClose: () => void; onSent: () => void }) {
  const { tc } = useRev();
  const [days, setDays] = useState('14');
  return (
    <FinanceDialog title={tc('rev.kind.trial_extension')} kind="trial_extension" valid={amountOf(days) >= 1 && amountOf(days) <= 180} payload={() => ({ subscriptionId: sub.id, days: amountOf(days) })} onClose={onClose} onSent={onSent}>
      <Field label={tc('rev.subs.extendDays')} required><Input inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} data-testid="rev-extend-days" /></Field>
    </FinanceDialog>
  );
}
function SubscribeDialog({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const { token, tc, locale } = useRev();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [versionId, setVersionId] = useState('');
  const [period, setPeriod] = useState('monthly');
  const [jurisdiction, setJurisdiction] = useState('');
  const [mode, setMode] = useState<'paid' | 'trial'>('paid');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (cfg: Configuration) => {
    if (!partner) return;
    setBusy(true); setError(null);
    try {
      const subject = { subjectType: partner.subjectType, subjectId: partner.subjectId };
      if (jurisdiction) await billingApi.setTaxJurisdiction(token!, { ...subject, jurisdiction });
      const body = { ...subject, planVersionId: versionId, billingPeriod: period };
      if (mode === 'trial') { await billingApi.startTrial(token!, body); onDone(tc('rev.subs.trialStarted', { days: cfg.currentPolicy?.rules.trialDays ?? 0 })); return; }
      const out = await billingApi.subscribe(token!, body);
      onDone(out.invoice ? tc('rev.subs.requested', { total: tzs(out.invoice.totalTzs, locale) }) : tc(out.held ? 'rev.subs.held' : 'rev.subs.activatedFree'));
    } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('rev.subs.new')} size="lg" testId="rev-subscribe-dialog">
      <Loadable tc={tc} testId="rev-subscribe" deps={[token]} load={async () => ({ cfg: await billingApi.configuration(token!), plans: (await commercialApi.plans(token!)).plans })}>
        {({ cfg, plans }) => {
          const priced = new Set(cfg.prices.filter(p => p.inForce).map(p => `${p.planVersionId}:${p.billingPeriod}`));
          const choices = partner ? versionChoices(plans, partner.partnerType).filter(c => cfg.prices.some(p => p.inForce && p.planVersionId === c.id)) : [];
          const price = cfg.prices.find(p => p.inForce && p.planVersionId === versionId && p.billingPeriod === period);
          const zones = [...new Set(cfg.taxPolicies.filter(t => t.inForce).map(t => t.jurisdiction))];
          return (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send(cfg); }}>
              {error && <Alert tone="error"><span data-testid="rev-subscribe-error">{error}</span></Alert>}
              <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('rev.subs.newNote')}</p>
              <PickedPartner partner={partner} onPick={(p) => { setPartner(p); setVersionId(''); }} onClear={() => setPartner(null)} tc={tc} />
              {partner && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={tc('rev.col.plan')} hint={choices.length ? undefined : tc('rev.subs.noPricedPlans')} required>
                      <Select value={versionId} onChange={e => setVersionId(e.target.value)} data-testid="rev-subscribe-plan"><option value="">{tc('rev.choose')}</option>{choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
                    </Field>
                    <Field label={tc('rev.subs.period')} required>
                      <Select value={period} onChange={e => setPeriod(e.target.value)} data-testid="rev-subscribe-period">{cfg.allowed.billingPeriods.map(p => <option key={p} value={p} disabled={Boolean(versionId) && !priced.has(`${versionId}:${p}`)}>{tc(`rev.period.${p}`)}</option>)}</Select>
                    </Field>
                    <Field label={tc('rev.subs.tax')} hint={tc('rev.subs.taxHint')}>
                      <Select value={jurisdiction} onChange={e => setJurisdiction(e.target.value)} data-testid="rev-subscribe-tax"><option value="">{tc('rev.subs.taxKeep')}</option>{zones.map(z => <option key={z} value={z}>{z}</option>)}</Select>
                    </Field>
                    <Field label={tc('rev.subs.mode')} required>
                      <Select value={mode} onChange={e => setMode(e.target.value as 'paid' | 'trial')} data-testid="rev-subscribe-mode"><option value="paid">{tc('rev.subs.modePaid')}</option><option value="trial">{tc('rev.subs.modeTrial', { days: cfg.currentPolicy?.rules.trialDays ?? 0 })}</option></Select>
                    </Field>
                  </div>
                  {price && <p className="text-sm" data-testid="rev-subscribe-price">{tc('rev.subs.price', { price: tzs(price.priceTzs, locale), period: tc(`rev.period.${period}`) })}</p>}
                </>
              )}
              <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={!partner || !versionId || !price} data-testid="rev-subscribe-save">{tc(mode === 'trial' ? 'rev.subs.startTrial' : 'rev.subs.create')}</Button></DialogFooter>
            </form>
          );
        }}
      </Loadable>
    </Dialog>
  );
}

// ── 7. Credit notes and adjustments ──────────────────────────────────────────
function CreditsView() {
  const { token, tc, locale, can } = useRev();
  const [dialog, setDialog] = useState<null | 'account_credit' | 'refund_request'>(null);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {notice && <Alert tone="success"><span data-testid="rev-notice">{notice}</span></Alert>}
      {can.adjust && <div className="flex flex-wrap justify-end gap-2"><Button size="sm" variant="secondary" onClick={() => setDialog('refund_request')} data-testid="rev-credit-refund">{tc('rev.kind.refund_request')}</Button><Button size="sm" onClick={() => setDialog('account_credit')} data-testid="rev-credit-new"><Plus className="h-4 w-4" />{tc('rev.kind.account_credit')}</Button></div>}
      <Loadable tc={tc} testId="rev-credits" deps={[token, notice]} load={() => billingApi.credits(token!)}>
        {d => (
          <div className="space-y-5">
            <section className="space-y-2"><h3 className={title}>{tc('rev.credits.notes')}</h3>
              <Table tc={tc} testId="rev-credit-notes-table" empty={tc('rev.credits.noNotes')} rows={d.creditNotes} columns={[{ key: 'number', cell: r => r.number }, { key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'amount', right: true, cell: r => tzs(r.totalTzs, locale) }, { key: 'effect', cell: r => tc(`rev.creditNote.${r.disposition}`) }, { key: 'reason', cell: r => r.reason }, { key: 'date', cell: r => day(r.issuedAt, locale) }]} />
            </section>
            <section className="space-y-2"><h3 className={title}>{tc('rev.credits.adjustments')}</h3><p className={muted}>{tc('rev.credits.refundNote')}</p>
              <Table tc={tc} testId="rev-adjustments-table" empty={tc('rev.credits.noAdjustments')} rows={d.adjustments} columns={[{ key: 'kind', cell: r => tc(`rev.kind.${r.kind}`) }, { key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'amount', right: true, cell: r => tzs(r.amountTzs, locale) }, { key: 'status', cell: r => <State value={r.status} tc={tc} /> }, { key: 'reason', cell: r => r.reason }, { key: 'date', cell: r => day(r.createdAt, locale) }]} />
            </section>
          </div>
        )}
      </Loadable>
      {dialog && <AccountAmountDialog kind={dialog} onClose={() => setDialog(null)} onSent={() => { setDialog(null); setNotice(tc('rev.sent')); }} />}
    </div>
  );
}
function AccountAmountDialog({ kind, onClose, onSent }: { kind: 'account_credit' | 'refund_request'; onClose: () => void; onSent: () => void }) {
  const { tc } = useRev();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [amount, setAmount] = useState('');
  return (
    <FinanceDialog title={tc(`rev.kind.${kind}`)} kind={kind} valid={Boolean(partner) && amountOf(amount) > 0} note={kind === 'refund_request' ? tc('rev.credits.refundNote') : undefined}
      payload={() => ({ subjectType: partner!.subjectType, subjectId: partner!.subjectId, amountTzs: amountOf(amount) })} onClose={onClose} onSent={onSent}>
      <PickedPartner partner={partner} onPick={setPartner} onClear={() => setPartner(null)} tc={tc} />
      <Field label={tc('rev.amount')} required><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} data-testid="rev-account-amount" /></Field>
    </FinanceDialog>
  );
}

// ── 8. Receivables and ageing ────────────────────────────────────────────────
function ReceivablesView() {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState<Filters>({});
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} tc={tc} />
      <Loadable tc={tc} testId="rev-receivables" deps={[token, JSON.stringify(f)]} load={() => billingApi.receivables(token!, f)}>
        {d => (
          <div className="space-y-3">
            <p className={muted}>{tc('rev.recv.asAt', { date: dayTime(d.asAt, locale) })}</p>
            <Table tc={tc} testId="rev-receivables-table" empty={tc('rev.recv.empty')} rows={d.accounts.map(a => ({ ...a, id: a.billingAccountId }))} columns={[
              { key: 'partner', cell: r => partnerCell(r.partner, tc) },
              { key: 'not_due', right: true, cell: r => tzs(r.not_due, locale) }, { key: 'd1_30', right: true, cell: r => tzs(r.d1_30, locale) }, { key: 'd31_60', right: true, cell: r => tzs(r.d31_60, locale) },
              { key: 'd61_90', right: true, cell: r => tzs(r.d61_90, locale) }, { key: 'd90_plus', right: true, cell: r => tzs(r.d90_plus, locale) }, { key: 'total', right: true, cell: r => <span className="font-semibold">{tzs(r.totalTzs, locale)}</span> },
            ]} />
          </div>
        )}
      </Loadable>
    </div>
  );
}

// ── 9. Financial approvals ───────────────────────────────────────────────────
function ApprovalsView() {
  const { token, tc, locale, can, userId } = useRev();
  const [status, setStatus] = useState('pending');
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reject, setReject] = useState<FinancialRequest | null>(null);
  const [config, setConfig] = useState<null | 'billing_policy_publish' | 'tax_policy_publish' | 'plan_price_set'>(null);
  const act = async (work: () => Promise<unknown>, done: string) => { setError(null); setNotice(null); try { await work(); setNotice(done); setTick(n => n + 1); } catch (err) { setError(why(tc, err)); } };
  const mayDecide = (r: FinancialRequest) => (r.area === 'configuration' ? can.approveConfig : can.approveFinance);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label={tc('rev.filter.status')}><Select value={status} onChange={e => setStatus(e.target.value)} data-testid="rev-appr-filter">{['pending', 'approved', 'rejected', 'withdrawn'].map(s => <option key={s} value={s}>{tc(`rev.state.${s}`)}</option>)}</Select></Field>
        {can.configure && <div className="flex flex-wrap gap-2">{(['billing_policy_publish', 'tax_policy_publish', 'plan_price_set'] as const).map(k => <Button key={k} size="sm" variant="secondary" onClick={() => setConfig(k)} data-testid={`rev-config-${k}`}>{tc(`rev.kind.${k}`)}</Button>)}</div>}
      </div>
      <p className={muted}>{tc('rev.appr.rule')}</p>
      {error && <Alert tone="error"><span data-testid="rev-appr-error">{error}</span></Alert>}
      {notice && <Alert tone="success"><span data-testid="rev-appr-notice">{notice}</span></Alert>}
      <Loadable tc={tc} testId="rev-approvals" deps={[token, status, tick]} load={() => billingApi.requests(token!, { status })}>
        {d => (!d.rows.length ? <EmptyState title={tc('rev.appr.empty')} /> : (
          <ul className="space-y-3" data-testid="rev-approvals-list">
            {d.rows.map(r => (
              <li key={r.id}><Card><CardContent className="space-y-2" data-testid={`rev-request-${r.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-semibold">{tc(`rev.kind.${r.kind}`)}</p><p className={muted}>{r.partner ? `${r.partner.name} · ` : ''}{dayTime(r.requestedAt, locale)} · {tc(`rev.area.${r.area}`)}</p></div>
                  <State value={r.status} tc={tc} />
                </div>
                <SummaryList summary={r.summary} tc={tc} locale={locale} />
                {r.status === 'pending' && duplicateOf(r) && <Alert tone="warning"><span data-testid={`rev-appr-duplicate-${r.id}`}>{tc('rev.appr.duplicate', { ids: duplicateOf(r)!.join(', ') })}</span></Alert>}
                <p className="text-sm"><span className="font-medium">{tc('com.reason')}:</span> {r.reason}</p>
                {r.decisionNote && <p className={muted}>{r.decisionNote}</p>}
                {r.status === 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    {mayDecide(r) && r.requestedBy !== userId && (duplicateOf(r)
                      ? <Button size="sm" onClick={() => void act(() => billingApi.decideRequest(token!, r.id, 'approve', undefined, true), tc('rev.appr.approved'))} data-testid={`rev-appr-approve-duplicate-${r.id}`}>{tc('rev.appr.approveDuplicate')}</Button>
                      : <Button size="sm" onClick={() => void act(() => billingApi.decideRequest(token!, r.id, 'approve'), tc('rev.appr.approved'))} data-testid={`rev-appr-approve-${r.id}`}>{tc('rev.pay.approve')}</Button>)}
                    {mayDecide(r) && r.requestedBy !== userId && <Button size="sm" variant="ghost" onClick={() => setReject(r)} data-testid={`rev-appr-reject-${r.id}`}>{tc('rev.pay.reject')}</Button>}
                    {r.requestedBy === userId && <><span className={muted} data-testid={`rev-appr-own-${r.id}`}>{tc('rev.appr.own')}</span><Button size="sm" variant="ghost" onClick={() => void act(() => billingApi.withdrawRequest(token!, r.id), tc('rev.appr.withdrawn'))} data-testid={`rev-appr-withdraw-${r.id}`}>{tc('rev.appr.withdraw')}</Button></>}
                  </div>
                )}
              </CardContent></Card></li>
            ))}
          </ul>
        ))}
      </Loadable>
      {reject && <ReasonDialog title={tc('rev.pay.reject')} onClose={() => setReject(null)} onSubmit={async (reason) => { await billingApi.decideRequest(token!, reject.id, 'reject', reason); setReject(null); setNotice(tc('rev.appr.rejected')); setTick(n => n + 1); }} />}
      {config && <ConfigDialog kind={config} onClose={() => setConfig(null)} onSent={() => { setConfig(null); setNotice(tc('rev.sent')); setTick(n => n + 1); }} />}
    </div>
  );
}
/** What is being asked, in words: amounts as money, dates as dates, the rest as given. */
/** R-14: the earlier requests this one may repeat (from the request summary), or null. */
function duplicateOf(r: { summary: Record<string, unknown> | null }): string[] | null {
  const w = (r.summary?.warnings as { code?: string; requestIds?: string[] }[] | undefined)?.find(x => x?.code === 'possible_duplicate');
  return w?.requestIds?.length ? w.requestIds : null;
}
function SummaryList({ summary, tc, locale }: { summary: Record<string, unknown> | null; tc: Tc; locale: string }) {
  if (!summary) return null;
  const show = (k: string, v: unknown): string => {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'number' && /Tzs$/.test(k)) return tzs(v, locale);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return day(v, locale);
    if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([a, b]) => `${tc(`rev.field.${a}`) === `rev.field.${a}` ? a : tc(`rev.field.${a}`)}: ${show(a, b)}`).join(' · ');
    return String(v);
  };
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
      {Object.entries(summary).filter(([k]) => k !== 'title').map(([k, v]) => <div key={k} className="contents"><dt className={muted}>{tc(`rev.field.${k}`) === `rev.field.${k}` ? k : tc(`rev.field.${k}`)}</dt><dd>{show(k, v)}</dd></div>)}
    </dl>
  );
}
function ConfigDialog({ kind, onClose, onSent }: { kind: 'billing_policy_publish' | 'tax_policy_publish' | 'plan_price_set'; onClose: () => void; onSent: () => void }) {
  const { token, tc } = useRev();
  const [v, setV] = useState<Record<string, string>>({ jurisdiction: 'TZ-TEST', treatment: 'not_registered', rate: '0', inclusive: 'no', period: 'monthly', price: '', versionId: '', trialDays: '', graceDays: '', dueDays: '', leadDays: '' });
  const set = (k: string) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));
  return (
    <Loadable tc={tc} testId="rev-config" deps={[token]} load={async () => ({ cfg: await billingApi.configuration(token!), plans: (await commercialApi.plans(token!)).plans })}>
      {({ cfg, plans }) => {
        const p = cfg.proposedTestPolicy;
        const num = (k: string, fallback: number) => (v[k] === '' ? fallback : amountOf(v[k]));
        const payload = (): Record<string, unknown> => {
          if (kind === 'billing_policy_publish') return { rules: { ...p, trialDays: num('trialDays', p.trialDays), graceDays: num('graceDays', p.graceDays), invoiceDueDays: num('dueDays', p.invoiceDueDays), renewalLeadDays: num('leadDays', p.renewalLeadDays) } };
          if (kind === 'tax_policy_publish') return { jurisdiction: v.jurisdiction.trim().toUpperCase(), treatment: v.treatment, rateBps: v.treatment === 'standard' ? Math.round(Number(v.rate) * 100) : 0, pricesIncludeTax: v.inclusive === 'yes', level: 'line', rounding: 'half_up' };
          return { planVersionId: v.versionId, billingPeriod: v.period, priceTzs: amountOf(v.price) };
        };
        const valid = kind === 'billing_policy_publish' ? true : kind === 'tax_policy_publish' ? /^[A-Za-z]{2}(-[A-Za-z0-9]{2,12})?$/.test(v.jurisdiction.trim()) && (v.treatment !== 'standard' || Number(v.rate) > 0) : Boolean(v.versionId) && /^\d+$/.test(v.price);
        const versions = (['gym', 'trainer', 'vendor'] as const).flatMap(t => versionChoices(plans, t));
        return (
          <FinanceDialog title={tc(`rev.kind.${kind}`)} kind={kind} valid={valid} payload={payload} note={tc('rev.config.note')} onClose={onClose} onSent={onSent}>
            {kind === 'billing_policy_publish' && (
              <div className="grid gap-4 sm:grid-cols-2">
                {([['trialDays', p.trialDays], ['graceDays', p.graceDays], ['dueDays', p.invoiceDueDays], ['leadDays', p.renewalLeadDays]] as [string, number][]).map(([k, d]) => (
                  <Field key={k} label={tc(`rev.config.${k}`)}><Input inputMode="numeric" placeholder={String(d)} value={v[k]} onChange={e => setV(s => ({ ...s, [k]: e.target.value.replace(/\D/g, '') }))} data-testid={`rev-config-${k}`} /></Field>
                ))}
                <p className={`${muted} sm:col-span-2`}>{tc('rev.config.policyFixed')}</p>
              </div>
            )}
            {kind === 'tax_policy_publish' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tc('rev.config.jurisdiction')} hint={tc('rev.config.jurisdictionHint')} required><Input value={v.jurisdiction} onChange={set('jurisdiction')} data-testid="rev-config-jurisdiction" /></Field>
                <Field label={tc('rev.config.treatment')} required><Select value={v.treatment} onChange={set('treatment')} data-testid="rev-config-treatment">{cfg.allowed.taxTreatments.map(t => <option key={t} value={t}>{tc(`rev.tax.${t}`)}</option>)}</Select></Field>
                {v.treatment === 'standard' && <Field label={tc('rev.config.rate')} hint={tc('rev.config.rateHint')} required><Input inputMode="decimal" value={v.rate} onChange={set('rate')} data-testid="rev-config-rate" /></Field>}
                {v.treatment === 'standard' && <Field label={tc('rev.config.inclusive')} required><Select value={v.inclusive} onChange={set('inclusive')}><option value="no">{tc('rev.config.exclusive')}</option><option value="yes">{tc('rev.config.inclusiveYes')}</option></Select></Field>}
              </div>
            )}
            {kind === 'plan_price_set' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tc('rev.col.plan')} hint={tc('rev.config.planHint')} required><Select value={v.versionId} onChange={set('versionId')} data-testid="rev-config-plan"><option value="">{tc('rev.choose')}</option>{versions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
                <Field label={tc('rev.subs.period')} required><Select value={v.period} onChange={set('period')} data-testid="rev-config-period">{cfg.allowed.billingPeriods.map(b => <option key={b} value={b}>{tc(`rev.period.${b}`)}</option>)}</Select></Field>
                <Field label={tc('rev.amount')} hint={tc('rev.config.priceHint')} required><Input inputMode="numeric" value={v.price} onChange={e => setV(s => ({ ...s, price: e.target.value.replace(/\D/g, '') }))} data-testid="rev-config-price" /></Field>
              </div>
            )}
          </FinanceDialog>
        );
      }}
    </Loadable>
  );
}

// ── 10. Financial history ────────────────────────────────────────────────────
function HistoryView() {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState<Filters>({});
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} tc={tc} />
      <Loadable tc={tc} testId="rev-history" deps={[token, JSON.stringify(f)]} load={() => billingApi.events(token!, { ...f, limit: '200' })}>
        {d => <Table tc={tc} testId="rev-history-table" empty={tc('rev.history.empty')} rows={d.rows} columns={[{ key: 'date', cell: r => dayTime(r.at, locale) }, { key: 'event', cell: r => <span className="font-medium">{r.kind.replace(/_/g, ' ')}</span> }, { key: 'record', cell: r => <span className={muted}>{r.refType ?? ''} {r.refId ?? ''}</span> }, { key: 'by', cell: r => <span className={muted}>{r.actorId ?? ''}</span> }]} />}
      </Loadable>
      <p className={muted}>{tc('rev.history.note')}</p>
    </div>
  );
}

// ── 11. Reports and exports ──────────────────────────────────────────────────
function ReportsView() {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState<Filters>({});
  const [error, setError] = useState<string | null>(null);
  const download = async (report: string) => {
    setError(null);
    try {
      const { name, blob } = await billingApi.file(token!, billingApi.exportPath(report, f), `partner-billing-${report}-TEST.csv`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError(why(tc, err)); }
  };
  return (
    <div className="space-y-4">
      <FilterBar value={f} onChange={setF} tc={tc} />
      {error && <Alert tone="error"><span data-testid="rev-reports-error">{error}</span></Alert>}
      <Card><CardContent className="space-y-3">
        <h3 className={title}>{tc('rev.reports.exports')}</h3>
        <p className={muted}>{tc('rev.reports.note')}</p>
        <div className="flex flex-wrap gap-2">{(['invoices', 'collections', 'charges', 'receivables'] as const).map(r => <Button key={r} size="sm" variant="secondary" onClick={() => void download(r)} data-testid={`rev-export-${r}`}><Download className="h-4 w-4" />{tc(`rev.reports.${r}`)}</Button>)}</div>
      </CardContent></Card>
      <Loadable tc={tc} testId="rev-reports-config" deps={[token]} load={() => billingApi.configuration(token!)}>
        {cfg => (
          <div className="space-y-5">
            <section className="space-y-2"><h3 className={title}>{tc('rev.reports.prices')}</h3>
              <Table tc={tc} testId="rev-prices-table" empty={tc('rev.reports.noPrices')} rows={cfg.prices.filter(p => p.inForce)} columns={[{ key: 'plan', cell: r => <>{r.planName} v{r.planVersion}<div className={muted}>{tc(`com.pt.${r.partnerType}`)}</div></> }, { key: 'period', cell: r => tc(`rev.period.${r.billingPeriod}`) }, { key: 'price', right: true, cell: r => tzs(r.priceTzs, locale) }, { key: 'from', cell: r => day(r.effectiveFrom, locale) }]} />
            </section>
            <section className="space-y-2"><h3 className={title}>{tc('rev.reports.tax')}</h3><p className={muted}>{tc('rev.reports.taxNote')}</p>
              <Table tc={tc} testId="rev-tax-table" empty={tc('rev.reports.noTax')} rows={cfg.taxPolicies.filter(t => t.inForce)} columns={[{ key: 'jurisdiction', cell: r => `${r.jurisdiction} v${r.version}` }, { key: 'treatment', cell: r => tc(`rev.tax.${r.treatment}`) }, { key: 'rate', right: true, cell: r => `${(r.rateBps / 100).toFixed(2)}%` }, { key: 'prices', cell: r => tc(r.pricesIncludeTax ? 'rev.config.inclusiveYes' : 'rev.config.exclusive') }]} />
            </section>
          </div>
        )}
      </Loadable>
    </div>
  );
}
