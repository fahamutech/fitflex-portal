'use client';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  api, ApiError, Gym, OwnerMemberCheckinSummary, OwnerMemberDetail, OwnerMemberRow, OwnerMemberStats, OwnerMemberVisit,
} from '@/lib/api';
import { BadgeTone, money } from '@/lib/admin-utils';
import { OWNER_MEMBERS } from '@/lib/flags';
import { MessageKey, messages } from '@/lib/i18n';
import { fill } from '@/components/communication-shared';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { Alert, Badge, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, MetricCard, PageHeader, Select, Spinner } from '@/components/shared';
import { useApp } from '../../providers';

const STATUS_TONE: Record<string, BadgeTone> = { active: 'success', checked_in: 'brand', expiring_soon: 'warning', expired: 'danger', suspended: 'gray', pending: 'gray' };
const STATUSES = ['active', 'checked_in', 'expiring_soon', 'expired', 'suspended'] as const;
const TIERS = ['basic', 'pro', 'premium', 'executive'] as const;
const VISITS_PAGE = 20;
const th = 'px-4 py-2.5 font-medium';
const td = 'px-4 py-3';

type Unit = 'D' | 'W' | 'M';
type Open = null | 'checkin' | 'renew' | 'edit' | 'pause';

const pad = (n: number) => String(n).padStart(2, '0');
const dateOnly = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Same lengths as the app's renew sheet: one day, seven days, or the same day next month. */
function renewalEnd(start: Date, unit: Unit) {
  if (unit === 'M') return new Date(start.getFullYear(), start.getMonth() + 1, start.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + (unit === 'D' ? 1 : 7));
  return end;
}
const newRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Owner, or gym staff with the `members` permission: the gym's members and one member's record, with the desk actions
 * the app has (check in without a QR code, renew, edit, pause). Flag NEXT_PUBLIC_OWNER_MEMBERS; the server decides
 * who may do what, this page only hides what it already knows will be refused.
 */
export default function OwnerMembersPage() {
  const { token, user, locale, t, hasPermission } = useApp();
  const dateLocale = locale === 'sw' ? 'sw-TZ' : 'en-GB';
  const text = (key: string, fallback: string) => (key in messages.en ? t(key as MessageKey) : fallback);
  const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const dayTime = (iso: string) => new Date(iso).toLocaleString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const tierLabel = (tier: string | null | undefined) => (tier ? text(`om.tier.${tier}`, tier) : '—');
  const statusBadge = (status: string) => <Badge tone={STATUS_TONE[status] ?? 'gray'}>{text(`om.status.${status}`, status)}</Badge>;
  const isOwner = user?.userType === 'gym_operator';
  const canCheckIn = isOwner || hasPermission('checkins');

  // What the server said, in the reader's language. `null` = nothing to show.
  const errorText = useCallback((err: unknown): string => {
    if (!(err instanceof ApiError)) return t('om.err.network');
    const code = (err.body as { error?: string } | null)?.error;
    if (code && `om.err.${code}` in messages.en) return t(`om.err.${code}` as MessageKey);
    if (err.status === 403) return t('om.err.forbidden');
    return t('om.err.generic');
  }, [t]);

  // ── List ────────────────────────────────────────────────────
  const [gyms, setGyms] = useState<Gym[]>([]);
  const [gymId, setGymId] = useState('');
  const [memberType, setMemberType] = useState('');
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<OwnerMemberRow[] | null>(null);
  const [stats, setStats] = useState<OwnerMemberStats | null>(null);
  const [listError, setListError] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    if (!OWNER_MEMBERS || !token) return;
    api.ownerGyms(token).then(setGyms).catch(() => setGyms([]));
  }, [token]);

  // Only the newest answer is shown: a slow earlier search must not overwrite a later one.
  const listSeq = useRef(0);
  const loadList = useCallback(async () => {
    if (!OWNER_MEMBERS || !token) return;
    const seq = ++listSeq.current;
    setListError(false);
    try {
      const res = await api.ownerMemberList(token, { gymId: gymId || undefined, memberType: memberType || undefined, status: status || undefined, search: search || undefined });
      if (seq !== listSeq.current) return;
      setRows(res.members ?? []);
      setStats(res.stats ?? null);
    } catch {
      if (seq !== listSeq.current) return;
      setRows([]);
      setListError(true);
    }
  }, [token, gymId, memberType, status, search]);
  useEffect(() => { loadList(); }, [loadList]);

  // ── One member (kept in the URL so it survives a refresh) ───
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OwnerMemberDetail | null>(null);
  const [detailError, setDetailError] = useState<'om.notYours' | 'om.memberFailed' | null>(null);
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');
  const [summary, setSummary] = useState<OwnerMemberCheckinSummary | null>(null);
  const [visits, setVisits] = useState<OwnerMemberVisit[] | null>(null);
  const [visitsTotal, setVisitsTotal] = useState(0);
  const [visitsNext, setVisitsNext] = useState<number | null>(null);
  const [visitsBusy, setVisitsBusy] = useState(false);

  useEffect(() => {
    const sync = () => setOpenId(new URLSearchParams(window.location.search).get('member'));
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const openMember = (id: string | null) => {
    history.pushState(null, '', id ? `?member=${encodeURIComponent(id)}` : window.location.pathname);
    setOpenId(id);
  };

  const loadDetail = useCallback(async (id: string) => {
    if (!token) return;
    setDetailError(null);
    try {
      const [d, v] = await Promise.all([api.ownerMember(token, id), api.ownerMemberCheckins(token, id, { limit: VISITS_PAGE })]);
      setDetail(d);
      setVisits(v.items ?? []);
      setVisitsTotal(v.total ?? 0);
      setVisitsNext(v.nextCursor ?? null);
    } catch (err) {
      setDetail(null);
      setDetailError(err instanceof ApiError && err.status === 403 ? 'om.notYours' : 'om.memberFailed');
    }
  }, [token]);

  useEffect(() => {
    setDetail(null); setVisits(null); setSummary(null); setPeriod('month'); setNotice(null); setOpen(null);
    if (!OWNER_MEMBERS || !token || !openId) return;
    loadDetail(openId);
  }, [token, openId, loadDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  // The record carries this month's summary; another period is fetched on request.
  useEffect(() => {
    if (!token || !openId || !detail) return;
    if (period === 'month') { setSummary(detail.checkInSummary); return; }
    let live = true;
    api.ownerMemberCheckinSummary(token, openId, period).then(s => { if (live) setSummary(s); }).catch(() => { if (live) setSummary(null); });
    return () => { live = false; };
  }, [token, openId, detail, period]);

  async function moreVisits() {
    if (!token || !openId || visitsNext == null || visitsBusy) return;
    setVisitsBusy(true);
    try {
      const v = await api.ownerMemberCheckins(token, openId, { cursor: visitsNext, limit: VISITS_PAGE });
      setVisits(list => [...(list ?? []), ...(v.items ?? [])]);
      setVisitsNext(v.nextCursor ?? null);
    } catch { /* the button stays: the person can press it again */ } finally { setVisitsBusy(false); }
  }

  // ── Actions ─────────────────────────────────────────────────
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'info' | 'warning'; text: string } | null>(null);
  const [checkinGym, setCheckinGym] = useState('');
  const [renewTier, setRenewTier] = useState('premium');
  const [renewUnit, setRenewUnit] = useState<Unit>('M');
  const [renewAmount, setRenewAmount] = useState('');
  const [renewRef, setRenewRef] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editTier, setEditTier] = useState('');

  const name = detail?.displayName || detail?.publicId || '';
  const paused = detail?.plan?.status === 'suspended' || detail?.status === 'suspended';
  const renewStart = useMemo(() => new Date(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const renewEnd = renewalEnd(renewStart, renewUnit);

  function start(kind: Exclude<Open, null>) {
    setActionError(null); setNotice(null);
    if (kind === 'checkin') setCheckinGym(gymId || gyms[0]?.id || '');
    if (kind === 'renew') { setRenewTier(detail?.plan?.tier || 'premium'); setRenewUnit('M'); setRenewAmount(''); setRenewRef(newRef()); }
    if (kind === 'edit') { setEditName(detail?.displayName ?? ''); setEditPhone(detail?.phone ?? ''); setEditTier(detail?.plan?.tier ?? ''); }
    setOpen(kind);
  }
  const close = () => { if (!busy) setOpen(null); };

  // Every action: one request at a time, then the record and the list are read again from the server.
  async function run(action: () => Promise<{ tone: 'success' | 'info'; text: string }>) {
    if (!token || !openId || busy) return;
    setBusy(true); setActionError(null);
    try {
      const done = await action();
      setOpen(null);
      setNotice(done);
      await Promise.all([loadDetail(openId), loadList()]);
    } catch (err) {
      setActionError(errorText(err));
    } finally { setBusy(false); }
  }

  const submitCheckin = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await api.ownerCheckInMember(token!, openId!, checkinGym || undefined);
      return r.idempotent ? { tone: 'info', text: fill(t('om.checkin.already'), { name }) } : { tone: 'success', text: fill(t('om.checkin.done'), { name }) };
    });
  };

  async function submitRenew(e: FormEvent) {
    e.preventDefault();
    if (!token || !openId || busy) return;
    const raw = renewAmount.trim();
    if (raw && !/^[0-9]+$/.test(raw)) { setActionError(t('om.renew.amountInvalid')); return; }
    setBusy(true); setActionError(null);
    try {
      await api.ownerRenewMember(token, openId, {
        tier: renewTier, durationUnit: renewUnit, startDate: dateOnly(renewStart), endDate: dateOnly(renewEnd),
        ...(raw && Number(raw) > 0 ? { paidAmount: Number(raw) } : {}), clientRef: renewRef,
      });
      setOpen(null);
      setNotice({ tone: 'success', text: fill(t('om.renew.done'), { end: day(renewEnd.toISOString()) }) });
    } catch (err) {
      if (err instanceof ApiError) { setActionError(errorText(err)); setBusy(false); return; }
      // No answer at all: the renewal may or may not have been saved. Never resend blind; show the record instead.
      setOpen(null);
      setNotice({ tone: 'warning', text: t('om.renew.unsure') });
    }
    await Promise.all([loadDetail(openId), loadList()]);
    setBusy(false);
  }

  const submitEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) { setActionError(t('om.edit.nameRequired')); return; }
    run(async () => {
      await api.ownerUpdateMember(token!, openId!, { displayName: editName.trim(), phone: editPhone.trim() || undefined, tier: editTier || undefined });
      return { tone: 'success', text: t('om.edit.done') };
    });
  };

  const submitPause = () => run(async () => {
    await api.ownerSuspendMember(token!, openId!, !paused);
    return { tone: 'success', text: t(paused ? 'om.resume.done' : 'om.pause.done') };
  });

  if (!OWNER_MEMBERS) return <EmptyState title={t('om.off.title')} body={t('om.off.body')} />;

  // ── Member record ───────────────────────────────────────────
  if (openId) {
    const d = detail;
    const direct = !!d?.plan;
    return (
      <div className="space-y-6" data-testid="om-record">
        <button onClick={() => openMember(null)} className="flex items-center gap-1.5 text-sm text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]" data-testid="om-back"><ArrowLeft className="h-4 w-4" />{t('om.back')}</button>
        {detailError && <div data-testid="om-record-error"><Alert tone="error">{t(detailError)}</Alert></div>}
        {notice && <div role="status" data-testid="om-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
        {!d ? (!detailError && <Spinner className="h-6 w-6" />) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="truncate text-xl font-semibold text-[var(--color-fg-primary)]" data-testid="om-name">{d.displayName || d.publicId || '—'}</h1>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--color-fg-quaternary)]">
                  {d.publicId && <span>{d.publicId}</span>}
                  <Badge tone="gray">{t(d.memberType === 'direct' ? 'om.type.direct' : 'om.type.fitflex')}</Badge>
                  <span data-testid="om-status">{statusBadge(d.status)}</span>
                  {d.joinedAt && <span>{fill(t('om.joined'), { date: day(d.joinedAt) })}</span>}
                </p>
              </div>
              {direct && (
                <div className="flex flex-wrap gap-2">
                  {canCheckIn && <Button onClick={() => start('checkin')} data-testid="om-checkin">{t('om.act.checkin')}</Button>}
                  <Button variant="secondary" onClick={() => start('renew')} data-testid="om-renew">{t('om.act.renew')}</Button>
                  <Button variant="secondary" onClick={() => start('edit')} data-testid="om-edit">{t('om.act.edit')}</Button>
                  <Button variant={paused ? 'secondary' : 'destructive'} onClick={() => start('pause')} data-testid="om-pause">{t(paused ? 'om.act.resume' : 'om.act.pause')}</Button>
                </div>
              )}
            </div>

            {!direct && <div data-testid="om-pass-note"><Alert tone="info">{t('om.plan.none')}</Alert></div>}

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader><h2 className="font-semibold">{t('om.contact')}</h2></CardHeader>
                <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
                  <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('om.phone')}</p><p className="font-medium break-words">{d.phone || '—'}</p></div>
                  <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('om.email')}</p><p className="font-medium break-words">{d.email || '—'}</p></div>
                </CardContent>
              </Card>
              {d.plan && (
                <Card>
                  <CardHeader><h2 className="font-semibold">{t('om.plan')}</h2></CardHeader>
                  <CardContent className="grid gap-4 text-sm sm:grid-cols-3" data-testid="om-plan">
                    <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('om.plan.tier')}</p><p className="font-medium">{tierLabel(d.plan.tier)}</p></div>
                    <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('om.plan.start')}</p><p className="font-medium">{day(d.plan.startDate)}</p></div>
                    <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('om.plan.end')}</p><p className="font-medium">{day(d.plan.expiresAt)}</p>{d.plan.daysLeft != null && d.plan.daysLeft >= 0 && <p className="text-xs text-[var(--color-fg-quaternary)]">{d.plan.daysLeft === 0 ? t('om.endsToday') : d.plan.daysLeft === 1 ? t('om.dayLeft') : fill(t('om.daysLeft'), { n: d.plan.daysLeft })}</p>}</div>
                  </CardContent>
                </Card>
              )}
            </div>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-semibold">{t('om.visits')}</h2>
                  <label className="flex items-center gap-2 text-sm">
                    {t('om.visits.period')}
                    <select className="ui-input" value={period} onChange={e => setPeriod(e.target.value as 'week' | 'month' | 'year')} data-testid="om-period">
                      <option value="week">{t('om.visits.week')}</option><option value="month">{t('om.visits.month')}</option><option value="year">{t('om.visits.year')}</option>
                    </select>
                  </label>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <MetricCard label={t('om.visits.count')} value={<span data-testid="om-visit-count">{summary ? summary.visits : '—'}</span>} />
                  <MetricCard label={t('om.visits.last')} value={summary?.lastCheckinAt ? day(summary.lastCheckinAt) : t('om.never')} />
                  <MetricCard label={t('om.visits.streak')} value={summary ? summary.streakDays : '—'} />
                </div>
                <h3 className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('om.visits.history')}</h3>
                {visits == null ? <Spinner className="h-5 w-5" /> : visits.length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]">{t('om.visits.none')}</p> : (
                  <>
                    <ul className="divide-y divide-[var(--color-border-secondary)] text-sm" data-testid="om-visits">
                      {visits.map(v => <li key={v.id} className="flex items-center justify-between gap-4 py-2"><span>{dayTime(v.timestamp)}</span><span className="text-[var(--color-fg-quaternary)]">{v.gymName || '—'}</span></li>)}
                    </ul>
                    <div className="flex items-center gap-3 text-sm text-[var(--color-fg-quaternary)]">
                      <span>{fill(t('om.visits.of'), { shown: visits.length, total: Math.max(visitsTotal, visits.length) })}</span>
                      {visitsNext != null && <Button variant="secondary" size="sm" onClick={moreVisits} loading={visitsBusy} data-testid="om-visits-more">{t('om.visits.more')}</Button>}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><h2 className="font-semibold">{t('om.payments')}</h2></CardHeader>
              <CardContent className="p-0">
                {d.paymentHistory.length === 0 ? <p className="px-4 py-4 text-sm text-[var(--color-fg-quaternary)]">{t('om.payments.none')}</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] text-sm" data-testid="om-payments">
                      <thead className="text-left text-xs text-[var(--color-fg-tertiary)]"><tr className="border-b border-[var(--color-border-secondary)]"><th className={th}>{t('om.payments.date')}</th><th className={th}>{t('om.payments.plan')}</th><th className={`${th} text-right`}>{t('om.payments.amount')}</th><th className={th}>{t('om.payments.status')}</th></tr></thead>
                      <tbody className="divide-y divide-[var(--color-border-secondary)]">
                        {d.paymentHistory.map(p => (
                          <tr key={p.id}><td className={`${td} whitespace-nowrap`}>{day(p.requestedAt)}</td><td className={td}>{tierLabel(p.tier)}</td><td className={`${td} whitespace-nowrap text-right tabular-nums`}>{money(p.amountTzs)}</td><td className={td}>{text(`ownerManage.status.${p.status}`, p.status)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}

        <Dialog open={open === 'checkin'} onClose={close} title={fill(t('om.checkin.title'), { name })} description={t('om.checkin.body')} testId="om-checkin-dialog">
          <form id="om-checkin-form" onSubmit={submitCheckin} className="space-y-4 px-6 py-4">
            {actionError && <Alert tone="error">{actionError}</Alert>}
            {gyms.length > 1 && (
              <Field label={t('om.checkin.gym')} required>
                <Select value={checkinGym} onChange={e => setCheckinGym(e.target.value)} data-testid="om-checkin-gym">{gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
              </Field>
            )}
          </form>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close} disabled={busy}>{t('common.cancel')}</Button>
            <Button type="submit" form="om-checkin-form" loading={busy} data-testid="om-checkin-submit">{t('om.act.checkin')}</Button>
          </DialogFooter>
        </Dialog>

        <Dialog open={open === 'renew'} onClose={close} title={fill(t('om.renew.title'), { name })} testId="om-renew-dialog">
          <form id="om-renew-form" onSubmit={submitRenew} className="space-y-4 px-6 py-4" noValidate>
            {actionError && <Alert tone="error">{actionError}</Alert>}
            <Field label={t('om.renew.plan')} required>
              <Select value={renewTier} onChange={e => setRenewTier(e.target.value)} data-testid="om-renew-tier">{TIERS.map(k => <option key={k} value={k}>{tierLabel(k)}</option>)}</Select>
            </Field>
            <Field label={t('om.renew.length')} required hint={fill(t('om.renew.dates'), { start: day(renewStart.toISOString()), end: day(renewEnd.toISOString()) })}>
              <Select value={renewUnit} onChange={e => setRenewUnit(e.target.value as Unit)} data-testid="om-renew-unit">
                <option value="D">{t('om.renew.day')}</option><option value="W">{t('om.renew.week')}</option><option value="M">{t('om.renew.month')}</option>
              </Select>
            </Field>
            <Field label={t('om.renew.amount')} hint={t('om.renew.amountHint')}>
              <Input inputMode="numeric" value={renewAmount} onChange={e => setRenewAmount(e.target.value)} data-testid="om-renew-amount" />
            </Field>
          </form>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close} disabled={busy}>{t('common.cancel')}</Button>
            <Button type="submit" form="om-renew-form" loading={busy} data-testid="om-renew-submit">{t('om.renew.submit')}</Button>
          </DialogFooter>
        </Dialog>

        <Dialog open={open === 'edit'} onClose={close} title={fill(t('om.edit.title'), { name })} testId="om-edit-dialog">
          <form id="om-edit-form" onSubmit={submitEdit} className="space-y-4 px-6 py-4" noValidate>
            {actionError && <Alert tone="error">{actionError}</Alert>}
            <Field label={t('om.edit.name')} required><Input value={editName} onChange={e => setEditName(e.target.value)} data-testid="om-edit-name" /></Field>
            <Field label={t('om.edit.phone')}><Input type="tel" value={editPhone} onChange={e => setEditPhone(e.target.value)} data-testid="om-edit-phone" /></Field>
            <Field label={t('om.edit.plan')}>
              <Select value={editTier} onChange={e => setEditTier(e.target.value)} data-testid="om-edit-tier">{TIERS.map(k => <option key={k} value={k}>{tierLabel(k)}</option>)}{editTier && !(TIERS as readonly string[]).includes(editTier) && <option value={editTier}>{editTier}</option>}</Select>
            </Field>
          </form>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close} disabled={busy}>{t('common.cancel')}</Button>
            <Button type="submit" form="om-edit-form" loading={busy} data-testid="om-edit-submit">{t('om.edit.submit')}</Button>
          </DialogFooter>
        </Dialog>

        <ConfirmDialog
          open={open === 'pause'} onClose={close} onConfirm={submitPause} busy={busy} tone={paused ? 'primary' : 'danger'}
          title={fill(t(paused ? 'om.resume.title' : 'om.pause.title'), { name })}
          description={<>{t(paused ? 'om.resume.body' : 'om.pause.body')}{actionError && <span className="mt-2 block text-[var(--color-error-700)]" role="alert">{actionError}</span>}</>}
          confirmLabel={t(paused ? 'om.resume.confirm' : 'om.pause.confirm')} cancelLabel={t('common.cancel')}
        />
      </div>
    );
  }

  // ── List ────────────────────────────────────────────────────
  const filtered = !!(search || status || memberType);
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('om.title')}
        description={t('om.subtitle')}
        actions={gyms.length > 1 ? (
          <label className="flex items-center gap-2 text-sm">
            {t('dash.gym')}
            <select className="ui-input" value={gymId} onChange={e => { setRows(null); setGymId(e.target.value); }} data-testid="om-gym-select">
              <option value="">{t('dash.allGyms')}</option>
              {gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        ) : undefined}
      />

      {stats && (
        <div className="grid gap-4 sm:grid-cols-3" data-testid="om-stats">
          <MetricCard label={t('om.stat.total')} value={stats.totalMembers} />
          <MetricCard label={t('om.stat.today')} value={stats.activeToday} />
          <MetricCard label={t('om.stat.expiring')} value={stats.expiringSoon} />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <Input type="search" aria-label={t('om.search')} placeholder={t('om.search')} value={searchInput} onChange={e => setSearchInput(e.target.value)} data-testid="om-search" />
        <select className="ui-input" aria-label={t('om.filter.type')} value={memberType} onChange={e => setMemberType(e.target.value)} data-testid="om-type">
          <option value="">{t('om.filter.type.all')}</option><option value="direct">{t('om.filter.type.direct')}</option><option value="fitflex">{t('om.filter.type.fitflex')}</option>
        </select>
        <select className="ui-input" aria-label={t('om.filter.status')} value={status} onChange={e => setStatus(e.target.value)} data-testid="om-status-filter">
          <option value="">{t('om.filter.status.all')}</option>
          {STATUSES.map(s => <option key={s} value={s}>{t(`om.status.${s}`)}</option>)}
        </select>
      </div>

      {listError && <div data-testid="om-list-error"><Alert tone="error">{t('om.loadFailed')} <button className="underline" onClick={loadList}>{t('om.retry')}</button></Alert></div>}
      {rows == null ? <Spinner className="h-6 w-6" /> : rows.length === 0 ? (!listError && <EmptyState title={t(filtered ? 'om.none' : 'om.empty')} body={t(filtered ? 'om.noneHint' : 'om.emptyHint')} />) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm" data-testid="om-table">
                <thead className="text-left text-xs text-[var(--color-fg-tertiary)]">
                  <tr className="border-b border-[var(--color-border-secondary)]">
                    <th className={th}>{t('om.col.member')}</th><th className={th}>{t('om.col.type')}</th><th className={th}>{t('om.col.plan')}</th>
                    <th className={th}>{t('om.col.status')}</th><th className={th}>{t('om.col.lastVisit')}</th><th className={th}>{t('om.col.expires')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border-secondary)]">
                  {rows.map(m => (
                    <tr key={m.id} className="hover:bg-[var(--color-bg-secondary)]" data-testid={`om-row-${m.id}`}>
                      <td className={td}>
                        <button className="text-left font-medium text-[var(--color-fg-primary)] hover:underline" onClick={() => openMember(m.id)} data-testid={`om-open-${m.id}`}>{m.displayName || m.publicId || '—'}</button>
                        <p className="text-xs text-[var(--color-fg-quaternary)]">{[m.publicId, m.phone].filter(Boolean).join(' · ')}</p>
                      </td>
                      <td className={td}>{t(m.memberType === 'direct' ? 'om.type.direct' : 'om.type.fitflex')}</td>
                      <td className={td}>{tierLabel(m.tier)}</td>
                      <td className={td}>{statusBadge(m.status)}</td>
                      <td className={`${td} whitespace-nowrap`}>{m.lastCheckinAt ? day(m.lastCheckinAt) : t('om.never')}</td>
                      <td className={`${td} whitespace-nowrap`}>{m.expiresAt ? day(m.expiresAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
