'use client';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Card, ErrorState, MetricCard, SkeletonCard, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { Coverage, Overview, directoryApi } from '@/lib/gym-directory';
import { useText } from './parts';

/** The numbers. Listings and partner gyms are counted apart; the one figure over both says so. */
export function DirectoryOverview({ onShow }: { onShow: (to: { section: 'list' | 'check' | 'map'; view?: string; completeness?: string }) => void }) {
  const { token, t } = useApp(); const tx = useText();
  const [data, setData] = useState<Overview | null>(null); const [failed, setFailed] = useState(false);
  const load = useCallback(() => { if (!token) return; setFailed(false); directoryApi.overview(token).then(setData).catch(() => setFailed(true)); }, [token]);
  useEffect(() => { load(); }, [load]);
  if (failed) return <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} />;
  if (!data) return <div aria-busy="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <SkeletonCard key={i} lines={2} />)}</div>;
  const { listings: l, partners: p, verification: v, permission: o, coverage: c } = data;

  /** A count that opens the records behind it. */
  const Tile = ({ id, n, label, note, to }: { id: string; n: number; label: string; note?: ReactNode; to: Parameters<typeof onShow>[0] }) => (
    <button type="button" onClick={() => onShow(to)} data-testid={`gd-count-${id}`}
      className={`flex min-h-[5.75rem] min-w-0 flex-col items-start gap-1 rounded-[var(--radius-xl)] px-4 py-3.5 text-left text-[var(--color-fg-primary)] transition-shadow hover:shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2 ${n > 0 ? 'bg-[var(--color-bg-primary)]' : 'bg-white/55'}`}>
      <span className="text-[1.75rem] font-extrabold leading-[2.125rem] tracking-tight tabular-nums">{n}</span>
      <span className="text-sm font-semibold">{label}</span>{note && <span className="text-[0.8125rem] leading-[1.125rem] text-[var(--color-fg-tertiary)]">{note}</span>}
    </button>);
  const Group = ({ title, about, children }: { title: string; about?: string; children: ReactNode }) => (
    <section className="space-y-3"><div><h2 className="text-lg font-semibold">{title}</h2>{about && <p className="text-sm text-[var(--color-fg-tertiary)]">{about}</p>}</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{children}</div></section>);
  const list = (view: string) => ({ section: 'list' as const, view });
  const Areas = ({ title, rows, without, partners, note }: { title: string; rows: Coverage[]; without: number; partners: number; note?: string }) => (
    <Card className="min-w-0 p-5"><h3 className="font-semibold">{title}</h3>
      {note && <p className="mt-1 text-sm text-[var(--color-fg-tertiary)]">{note}</p>}<div className="mt-3 max-h-[28rem] overflow-auto"><Table aria-label={title}>
        <THead><Tr><Th>{tx('gd.area')}</Th><Th className="text-right">{tx('gd.ov.listings')}</Th><Th className="text-right">{tx('gd.status.published')}</Th><Th className="text-right">{tx('gd.ov.partners')}</Th><Th className="text-right">{tx('gd.cp.avg')}</Th></Tr></THead>
        <TBody>{rows.map(r => <Tr key={r.id}><Td>{r.name}</Td><Td className="text-right tabular-nums">{r.listings}</Td><Td className="text-right tabular-nums">{r.published}</Td><Td className="text-right tabular-nums">{r.activePartners}</Td><Td className="text-right tabular-nums">{r.averageCompleteness === null || r.averageCompleteness === undefined ? '—' : `${r.averageCompleteness}%`}</Td></Tr>)}</TBody>
      </Table></div>
      {without > 0 && <p className="mt-3 text-sm text-[var(--color-fg-tertiary)]">{tx('gd.ov.without', { n: without })}</p>}{partners > 0 && <p className="mt-1 text-sm text-[var(--color-fg-tertiary)]">{tx('gd.ov.partnersWithout', { n: partners })}</p>}</Card>);
  return (
    <div className="space-y-8" data-testid="gd-overview">
      <div className="max-w-sm"><MetricCard wrapLabel label={tx('gd.ov.unique')} value={data.uniqueGyms} sub={tx('gd.ov.unique.sub')} /></div>
      <Group title={tx('gd.ov.listings')} about={tx('gd.ov.listings.about')}>
        <Tile id="total" n={l.total} label={tx('gd.ov.total')} to={list('all')} />
        <Tile id="unclaimed" n={l.unclaimed} label={tx('gd.unclaimed')} note={tx('gd.ov.unclaimed.note')} to={list('unclaimed')} />
        <Tile id="claimed" n={l.claimedInactive} label={tx('gd.ov.claimed')} note={tx('gd.ov.claimed.note')} to={list('claimed')} />
        <Tile id="draft" n={l.draft} label={tx('gd.status.draft')} to={list('draft')} />
        <Tile id="published" n={l.published} label={tx('gd.status.published')} to={list('published')} />
        <Tile id="unpublished" n={l.unpublished} label={tx('gd.status.unlisted')} to={list('unpublished')} />
        <Tile id="archived" n={l.archived} label={tx('gd.status.archived')} to={list('archived')} />
        <Tile id="merged" n={l.merged} label={tx('gd.status.merged')} to={list('merged')} />
      </Group>
      <Group title={tx('gd.ov.todo')}>
        <Tile id="due" n={v.never + v.overdue} label={tx('gd.view.due')} note={tx('gd.ov.due.note', { never: v.never, overdue: v.overdue, soon: v.due_soon })} to={{ section: 'check' }} />
        <Tile id="no-pin" n={l.missingPin} label={tx('gd.view.no_pin')} to={list('no_pin')} />
        <Tile id="duplicates" n={l.duplicatePairs} label={tx('gd.dup.list.title')} to={list('duplicate')} />
        <Tile id="no-permission" n={o.none} label={tx('gd.view.permission_missing')} note={tx('gd.ov.permission.note2', { yes: o.granted, no: o.declined + o.withdrawn, conflict: o.conflict ?? 0 })} to={list('permission_missing')} />
      </Group>
      {data.completeness && <Group title={tx('gd.cp.title')} about={tx('gd.cp.about')}>
        <Tile id="completeness-avg" n={Math.round(data.completeness.average ?? 0)} label={tx('gd.cp.avg.tile')} note={tx('gd.cp.avg.note')} to={list('incomplete')} />
        {(['nearly', 'partial', 'minimal'] as const).map(c => <Tile key={c} id={`completeness-${c}`} n={data.completeness[c]} label={tx(`gd.cp.class.${c}`)} note={tx(`gd.cp.class.${c}.range`)} to={{ section: 'list', view: 'all', completeness: c }} />)}
      </Group>}
      <section className="space-y-3" data-testid="gd-partners"><div><h2 className="text-lg font-semibold">{tx('gd.ov.partnersTitle')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.ov.partners.about')}</p></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard wrapLabel label={tx('gd.ov.partners')} value={p.active} /><MetricCard wrapLabel label={tx('gd.kind.onboarding')} value={p.onboarding} />
          <MetricCard wrapLabel label={tx('gd.kind.suspended_partner')} value={p.suspended} /><MetricCard wrapLabel label={tx('gd.ov.partnersNoPin')} value={p.missingPin} />
        </div></section>
      <section className="space-y-3"><h2 className="text-lg font-semibold">{tx('gd.ov.coverage')}</h2>
        <div className="grid gap-4 lg:grid-cols-2"><Areas title={tx('gd.ov.regions')} rows={c.regions} without={c.listingsWithoutRegion} partners={c.activePartnersWithoutRegion} /><Areas title={tx('gd.ov.districts')} note={tx('gd.ov.districts.only')} rows={c.districts.filter(d => d.listings + d.activePartners > 0)} without={c.listingsWithoutDistrict} partners={c.activePartnersWithoutDistrict} /></div></section>
    </div>
  );
}
