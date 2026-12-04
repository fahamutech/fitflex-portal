'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ApiError } from '@/lib/api';
import { money } from '@/lib/admin-utils';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { trainerApi, trainerGyms, type GymAccess, type TrainerGym } from '@/lib/trainer';
import { eatDay, errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, EmptyState, Input, PageHeader, Spinner } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { useApp } from '../../providers';

type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
type Filter = 'all' | 'home' | 'trainer_pass' | 'member_plan';
const FILTERS: Filter[] = ['all', 'home', 'trainer_pass', 'member_plan'];
const REFUSALS: Record<string, MessageKey> = {
  verification_required: 'tr.gy.err.verification', already_linked_to_gym: 'tr.gy.err.linked', application_already_pending: 'tr.gy.err.pending',
  no_pending_request_for_gym: 'tr.gy.err.noRequest', gym_not_found: 'tr.gy.err.gone',
};
const accessOf = (g: TrainerGym): GymAccess => g.trainerAccess?.access ?? 'unavailable';

/**
 * The gyms a trainer can train at (the app's Gyms tab): how they get in at each one (their own gym, a trainer pass,
 * a member plan), the prices, their pass there, and asking to join a gym or taking that request back. Buying a pass
 * is not on this page. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerGymsPage() {
  const { token, t, locale } = useApp();
  const [rows, setRows] = useState<TrainerGym[] | null>(null);
  const [pending, setPending] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [taking, setTaking] = useState<TrainerGym | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try {
      const [gyms, me] = await Promise.all([trainerGyms.list(token), trainerApi.me(token)]);
      setRows(gyms); setPending(me.pendingGymIds ?? []);
    } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter(g => (filter === 'all' || accessOf(g) === filter) && (!q || g.name.toLowerCase().includes(q) || (g.location ?? '').toLowerCase().includes(q)));
  }, [rows, search, filter]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.gy.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!rows) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  async function join(g: TrainerGym, apply: boolean) {
    if (!token || lock.current) return;
    lock.current = true; setBusy(true); setNotice(null);
    try {
      await (apply ? trainerGyms.apply : trainerGyms.cancelApplication)(token, g.id);
      setNotice({ tone: 'success', text: fmt(t(apply ? 'tr.gy.join.sent' : 'tr.gy.join.cancelled'), { gym: g.name }) });
    } catch (err) {
      setNotice(err instanceof ApiError ? { tone: 'error', text: t(REFUSALS[errorCode(err) ?? ''] ?? 'tr.err.generic') } : { tone: 'warning', text: t('tr.unsure') });
    } finally { setTaking(null); await load(); lock.current = false; setBusy(false); }
  }

  const badge = (g: TrainerGym) => {
    const access = accessOf(g);
    const fees = (g.trainerAccess?.options ?? []).map(o => o.feeTzs);
    const text = fmt(t(`tr.gy.badge.${access}` as MessageKey), { price: fees.length ? money(Math.min(...fees)) : '' });
    return <Badge tone={access === 'home' ? 'success' : access === 'unavailable' ? 'gray' : 'brand'}>{text}</Badge>;
  };

  return (
    <div className="space-y-5" data-testid="tr-gyms">
      <PageHeader title={t('tr.gy.title')} description={t('tr.gy.subtitle')}
        actions={<Link href="/trainer/passes/"><Button variant="secondary" className="min-h-11" data-testid="tr-gy-passes">{t('tr.nav.passes')}</Button></Link>} />
      {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" aria-label={t('tr.gy.search')} placeholder={t('tr.gy.search')} value={search} onChange={e => setSearch(e.target.value)} className="!w-full sm:!w-64" data-testid="tr-gy-search" />
        {FILTERS.map(f => (
          <Button key={f} size="sm" variant={filter === f ? 'primary' : 'secondary'} className="min-h-11" aria-pressed={filter === f} onClick={() => setFilter(f)} data-testid={`tr-gy-filter-${f}`}>{t(`tr.gy.filter.${f}` as MessageKey)}</Button>
        ))}
      </div>
      {shown.length === 0 ? <div data-testid="tr-gy-none"><EmptyState title={t('tr.gy.none')} /></div> : (
        <ul className="space-y-3" data-testid="tr-gy-list">
          {shown.map(g => {
            const access = accessOf(g);
            const open = openId === g.id;
            const waiting = pending.includes(g.id);
            const pass = g.currentPass;
            return (
              <li key={g.id}>
                <Card>
                  <CardContent className="space-y-3" data-testid={`tr-gym-${g.id}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium">{g.name}{g.verified === true && <Badge tone="success">{t('tr.gy.verified')}</Badge>}</p>
                        {g.location && <p className="text-sm text-[var(--color-fg-tertiary)]">{g.location}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {badge(g)}
                        <Button size="sm" variant="secondary" className="min-h-11" aria-expanded={open} onClick={() => setOpenId(open ? null : g.id)} data-testid={`tr-gym-toggle-${g.id}`}>{t(open ? 'tr.gy.hide' : 'tr.gy.details')}</Button>
                      </div>
                    </div>
                    {waiting && !open && <p className="text-sm text-[var(--color-fg-tertiary)]">{t('tr.gy.join.pending')}</p>}
                    {open && (
                      <div className="space-y-3 border-t border-[var(--color-border-secondary)] pt-3 text-sm" data-testid={`tr-gym-detail-${g.id}`}>
                        <p>{t(`tr.gy.explain.${access}` as MessageKey)}</p>
                        {(g.trainerAccess?.options ?? []).length > 0 && (
                          <div>
                            <p className="text-xs uppercase tracking-wide text-[var(--color-fg-quaternary)]">{t('tr.gy.prices')}</p>
                            <ul>{g.trainerAccess!.options.map(o => <li key={o.period} className="flex justify-between gap-4 py-0.5 sm:max-w-xs"><span>{t(`tr.gy.period.${o.period}` as MessageKey)}</span><span className="tabular-nums">{money(o.feeTzs)}</span></li>)}</ul>
                          </div>
                        )}
                        {pass && (
                          <p data-testid={`tr-gym-pass-${g.id}`}>
                            {pass.status === 'active' ? fmt(t('tr.gy.current.active'), { date: eatDay(pass.expiresAt ?? null, locale) }) : t('tr.gy.current.pending')}{' '}
                            <Link className="underline" href="/trainer/passes/">{t('tr.gy.seePasses')}</Link>
                          </p>
                        )}
                        {access !== 'home' && (
                          <div className="space-y-2 rounded-2xl border border-[var(--color-border-secondary)] p-3">
                            <p className="font-medium">{t('tr.gy.join.title')}</p>
                            {waiting ? (
                              <>
                                <p className="text-[var(--color-fg-tertiary)]">{t('tr.gy.join.pending')}</p>
                                <Button size="sm" variant="secondary" className="min-h-11" disabled={busy} onClick={() => setTaking(g)} data-testid={`tr-gym-unjoin-${g.id}`}>{t('tr.gy.join.cancel')}</Button>
                              </>
                            ) : (
                              <>
                                <p className="text-[var(--color-fg-tertiary)]">{t('tr.gy.join.body')}</p>
                                <Button size="sm" className="min-h-11" disabled={busy} onClick={() => join(g, true)} data-testid={`tr-gym-join-${g.id}`}>{t('tr.gy.join.apply')}</Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {taking && (
        <ConfirmDialog open onClose={() => { if (!busy) setTaking(null); }} onConfirm={() => join(taking, false)} busy={busy} tone="primary"
          title={fmt(t('tr.gy.join.cancel.title'), { gym: taking.name })} description={t('tr.gy.join.cancel.body')} confirmLabel={t('tr.gy.join.cancel')} cancelLabel={t('common.cancel')} />
      )}
    </div>
  );
}
