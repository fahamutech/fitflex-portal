'use client';
import { useCallback, useEffect, useState } from 'react';
import { Stamp } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, CardContent, EmptyState, MetricCard, SkeletonCard } from '@/components/shared';
import { campaignApi, standingOf, type Notice, type Overview, type OverviewRow, type Settings } from '@/lib/loyalty-campaigns';
import { explain, fmtDay, fmtLastDay, fmtTime, pickBi, StatusBadge, useTx } from './common';
import { PrimaryBadge } from './feedback';

const NOTICE_KINDS = ['handover_ready', 'handover_returned', 'manager_pause', 'inventory_low', 'inventory_critical', 'inventory_full', 'enrolment_closed', 'termination_under_review', 'campaign_terminated'];
const WARN_ATT = new Set(['changes_requested', 'held_by_fitflex', 'inventory_critical', 'inventory_full']);

/** M7-2 items 1, 2, 23: campaign dashboard, the first-campaign guide and persistent partner notices. */
export function Dashboard({ gymId, settings, onNew, onOpen }: { gymId: string; settings: Settings; onNew: () => void; onOpen: (id: string) => void }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [ov, setOv] = useState<Overview | null>(null); const [notices, setNotices] = useState<{ unread: number; items: Notice[] } | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const canCreate = settings.you.capabilities.includes('campaign.manage');

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    try {
      const [o, n] = await Promise.all([campaignApi.overview(token, gymId), campaignApi.notices(token, gymId)]);
      setOv(o); setNotices(n);
    } catch (e) { setErr(explain(e, tx).message); }
  }, [token, gymId, tx]);
  useEffect(() => { void load(); }, [load]);

  const act = async (n: Notice, what: 'read' | 'ack') => {
    if (!token) return;
    setBusy(n.id);
    try {
      if (what === 'read') await campaignApi.readNotice(token, gymId, n.id); else await campaignApi.resolveNotice(token, gymId, n.id);
      await load();
    } catch (e) { setErr(explain(e, tx).message); } finally { setBusy(null); }
  };

  if (err && !ov) return <Alert tone="error"><span data-testid="pc-dash-error">{err}</span> <Button size="sm" variant="secondary" className="ms-3" onClick={() => void load()}>{tx('pc.retry')}</Button></Alert>;
  if (!ov) return <div className="grid gap-4 sm:grid-cols-2"><SkeletonCard /><SkeletonCard /></div>;
  const rows = ov.campaigns;
  // M7-3 item 27: ended campaigns (completed, cancelled) are kept as records, apart from the current ones.
  // D-R133: a campaign FitFlex ended is not a current campaign, whatever final checks are still running.
  const ENDED = ['completed', 'cancelled'];
  const isEnded = (r: OverviewRow) => ENDED.includes(r.status) || !!r.terminated;
  const current = rows.filter(r => !isEnded(r)); const ended = rows.filter(isEnded);
  const role = settings.you.role === 'owner' ? 'owner' : 'manager';

  // D-R131 / D-R133: the badge carries the primary status once; an attention chip never repeats it.
  const REPEATS: Record<string, string[]> = { terminated: ['closing', 'enrolment_closed', 'paused_by_gym', 'held_by_fitflex'], fitflex_restricted: ['held_by_fitflex'], gym_paused: ['paused_by_gym'], enrolment_closed: ['enrolment_closed'] };
  const attentionOf = (r: OverviewRow) => {
    const p = standingOf(r).primary;
    return r.attention.filter(a => !(p && REPEATS[p]?.includes(a)) && !(a === 'closing' && r.displayStatus === 'closing'));
  };
  const renderList = (list: typeof rows) => (
      <ul className="grid gap-3 md:grid-cols-2">
              {list.map(r => (
                <li key={r.id}><Card data-testid="pc-row" data-id={r.id}><CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold">{pickBi(r.name, locale) || '—'}</h3>
                      <p className="truncate text-sm text-[var(--color-fg-tertiary)]">{pickBi(r.rewardName, locale)}</p>
                    </div>
                    {(() => { const p = standingOf(r).primary; return p && p !== 'active' ? <PrimaryBadge status={p} tx={tx} /> : <StatusBadge status={r.displayStatus} tx={tx} />; })()}
                  </div>
                  <p className="text-sm">{tx('pc.dash.dates', { start: fmtDay(r.startsAt, locale), end: fmtLastDay(r.endsAt, locale) })}</p>
                  {r.inventory && ['scheduled', 'active', 'paused', 'closing'].includes(r.status) && <p className="text-sm text-[var(--color-fg-tertiary)]">
                    {r.activeMembers === 1 ? tx('pc.dash.members.one') : tx('pc.dash.members.count', { count: r.activeMembers })} · {tx('pc.dash.inventory', { committed: r.inventory.committed, total: r.inventory.total })}</p>}
                  {r.terminated && typeof r.outstandingCommitments === 'number' && r.outstandingCommitments > 0 && <p className="text-sm" data-testid="pc-row-owed">{tx('pc.dash.owed', { count: r.outstandingCommitments })}</p>}
                  {attentionOf(r).length > 0 && <div className="flex flex-wrap gap-1.5">{attentionOf(r).map(a => <Badge key={a} tone={WARN_ATT.has(a) ? 'warning' : 'info'}>{tx(`pc.att.${a}`)}</Badge>)}</div>}
                  <Button size="sm" variant="secondary" onClick={() => onOpen(r.id)} aria-label={`${tx('pc.dash.open')}: ${pickBi(r.name, locale)}`}>{tx('pc.dash.open')}</Button>
                </CardContent></Card></li>
              ))}
            </ul>
  );
  return (
    <div className="space-y-6" data-testid="pc-dashboard">
      <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="pc-role">{tx(`pc.you.${role}`)}</p>
      {err && <Alert tone="error">{err}</Alert>}
      {notices && <section aria-labelledby="pc-notices-h" className="space-y-2" data-testid="pc-notices">
        <div className="flex items-center gap-2">
          <h2 id="pc-notices-h" className="text-lg font-semibold">{tx('pc.notices')}</h2>
          {notices.unread > 0 && <Badge tone="brand">{tx('pc.notices.unread', { count: notices.unread })}</Badge>}
        </div>
        {notices.items.length === 0
          ? <p className="text-sm text-[var(--color-fg-quaternary)]">{tx('pc.notices.empty')}</p>
          : <ul className="divide-y divide-[var(--color-border-secondary)] rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)]">
            {notices.items.slice(0, 8).map(n => (
              <li key={n.id} className="flex flex-wrap items-center gap-3 p-3" data-testid="pc-notice" data-kind={n.kind}>
                <span className={`h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-[var(--color-brand-500)]'}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${n.read ? '' : 'font-semibold'}`}>{tx(`pc.notice.${NOTICE_KINDS.includes(n.kind) ? n.kind : 'other'}`, { name: n.by?.name || tx('pc.notice.someone') })}</p>
                  <p className="text-xs text-[var(--color-fg-quaternary)]">{fmtTime(n.createdAt, locale)}{n.resolved ? ` · ${tx('pc.notice.done')}` : ''}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => { if (!n.read) void act(n, 'read'); onOpen(n.campaignId); }}>{tx('pc.notice.open')}</Button>
                {!n.read && <Button size="sm" variant="ghost" loading={busy === n.id} onClick={() => void act(n, 'read')}>{tx('pc.notice.markRead')}</Button>}
                {n.acknowledgeable && !n.resolved && <Button size="sm" variant="ghost" loading={busy === n.id} onClick={() => void act(n, 'ack')} data-testid="pc-notice-ack">{tx('pc.notice.ack')}</Button>}
              </li>
            ))}
          </ul>}
      </section>}

      {rows.length === 0 ? (
        <Card data-testid="pc-first"><CardContent className="space-y-3 p-6">
          <div className="flex items-center gap-3"><Stamp className="h-8 w-8 text-[var(--color-brand-600)]" aria-hidden /><h2 className="text-xl font-semibold">{tx('pc.first.title')}</h2></div>
          <p>{tx('pc.first.body')}</p>
          <p className="rounded-[var(--radius-md)] bg-[var(--color-bg-secondary)] p-3 text-sm italic">{tx('pc.first.example')}</p>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('pc.first.steps')}</p>
          {canCreate && <Button onClick={onNew} data-testid="pc-new">{tx('pc.new')}</Button>}
        </CardContent></Card>
      ) : (
        <>
          <section aria-label={tx('pc.dash.totals')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard label={tx('pc.dash.live')} value={ov.totals.live} />
            <MetricCard label={tx('pc.dash.attention')} value={ov.totals.needsAttention} />
            <MetricCard label={tx('pc.dash.members')} value={ov.totals.activeMembers} />
            <MetricCard label={tx('pc.dash.available')} value={ov.totals.available} />
          </section>
          <section aria-labelledby="pc-list-h" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="pc-list-h" className="text-lg font-semibold">{tx('pc.o.current.title')}</h2>
              {canCreate && <Button onClick={onNew} data-testid="pc-new">{tx('pc.new')}</Button>}
            </div>
            {current.length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="pc-current-none">{tx('pc.o.current.none')}</p> : renderList(current)}
          </section>
          <section aria-labelledby="pc-ended-h" className="space-y-2" data-testid="pc-ended">
            <h2 id="pc-ended-h" className="text-lg font-semibold">{tx('pc.o.ended.title')}</h2>
            {ended.length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]">{tx('pc.o.ended.none')}</p>
              : <details data-testid="pc-ended-list"><summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">{tx('pc.o.ended.count', { count: ended.length })}</summary>{renderList(ended)}</details>}
          </section>
        </>
      )}
    </div>
  );
}
