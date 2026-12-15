'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useApp } from '../../../app/providers';
import { Button, Card, ErrorState, Field, Pager, Select, SkeletonCard } from '@/components/shared';
import { MAP_KINDS, MapData, MapGym, directoryApi } from '@/lib/gym-directory';
import { useText } from './parts';

const DirectoryMap = dynamic(() => import('./directory-map'), { ssr: false, loading: () => <SkeletonCard lines={6} /> });
const LETTER: Record<string, string> = { active_partner: 'P', unclaimed: 'U', claimed_inactive: 'C', draft: 'D', temporarily_closed: 'T', onboarding: 'O', suspended_partner: 'S' };
const PER = 20;

/** Every gym FitFlex holds, partners and listings, on one map; and the ones with no map pin. The same gyms as a list below it. */
export function MapView({ onOpen }: { onOpen: (id: string) => void }) {
  const { token, t, hasPermission } = useApp(); const tx = useText();
  const [data, setData] = useState<MapData | null>(null); const [failed, setFailed] = useState(false);
  const [f, setF] = useState({ region: '', district: '', operating: '', commercial: '', kind: '' }); const [pages, setPages] = useState({ on: 1, off: 1 });
  const load = useCallback(() => { if (!token) return; setFailed(false); directoryApi.map(token).then(setData).catch(() => setFailed(true)); }, [token]);
  useEffect(() => { load(); }, [load]);
  const set = (patch: Partial<typeof f>) => { setF(x => ({ ...x, ...patch })); setPages({ on: 1, off: 1 }); };
  const keep = useCallback((g: MapGym) => (!f.region || g.adminRegionId === f.region) && (!f.district || g.adminDistrictId === f.district) && (!f.operating || g.operatingStatus === f.operating) && (!f.commercial || g.commercialStatus === f.commercial) && (!f.kind || g.kind === f.kind), [f]);
  const shown = useMemo(() => (data?.gyms ?? []).filter(keep), [data, keep]); const missing = useMemo(() => (data?.missing ?? []).filter(keep), [data, keep]);
  if (failed) return <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} />;
  if (!data) return <SkeletonCard lines={8} />;

  const area = (id: string | null) => data.areas.find(a => a.id === id)?.name;
  const placeOf = (g: MapGym) => [g.neighbourhood, area(g.adminDistrictId), area(g.adminRegionId)].filter((v, i, all) => v && all.indexOf(v) === i).join(', ') || tx('gd.area.none');
  // A partner gym is opened on the Gyms page, which needs its own permission.
  const canOpen = (g: MapGym) => g.type === 'listing' || hasPermission('gyms');
  const open = (g: MapGym) => { if (g.type === 'listing') onOpen(g.id); else if (hasPermission('gyms')) window.location.assign(`/admin/gyms?gym=${encodeURIComponent(g.id)}`); };
  const Rows = ({ rows, page, onPage, testId }: { rows: MapGym[]; page: number; onPage: (n: number) => void; testId: string }) => (<>
    <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid={testId}>{rows.slice((page - 1) * PER, page * PER).map(g => (
      <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><div className="font-semibold [overflow-wrap:anywhere]">{g.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{tx(`gd.kind.${g.kind}`)}, {placeOf(g)}</div></div>
        {canOpen(g) && <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.openNamed', { name: g.name })} onClick={() => open(g)}>{tx('gd.open')}</Button>}</li>))}</ul>
    {rows.length > PER && <Pager className="mt-4" from={(page - 1) * PER + 1} to={Math.min(page * PER, rows.length)} total={rows.length} page={page} pages={Math.ceil(rows.length / PER)} onPage={onPage} testId={`${testId}-pager`} />}</>);
  const pick = (key: keyof typeof f, label: string, all: string, options: { value: string; label: string }[], testId: string) => (
    <div className="min-w-0"><Field label={label}><Select value={f[key]} onChange={e => set(key === 'region' ? { region: e.target.value, district: '' } : { [key]: e.target.value })} data-testid={testId}><option value="">{all}</option>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field></div>);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  const inRegion = data.areas.filter(a => a.level === 'district' && (!f.region || a.parentId === f.region)).sort(byName);
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="mb-4 grid grid-cols-2 items-end gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {pick('region', tx('gd.f.region'), tx('gd.map.allRegions'), data.areas.filter(a => a.level === 'region').sort(byName).map(a => ({ value: a.id, label: a.name })), 'gd-map-region')}
          {pick('district', tx('gd.map.district'), tx('gd.area.all'), inRegion.map(a => ({ value: a.id, label: a.name })), 'gd-map-district')}
          {pick('operating', tx('gd.business'), tx('gd.business.all'), ['open', 'temporarily_closed', 'permanently_closed'].map(o => ({ value: o, label: tx(`gd.op.${o}`) })), 'gd-map-operating')}
          {pick('commercial', tx('gd.map.commercial'), tx('gd.map.any'), ['active', 'onboarding', 'suspended', 'none'].map(o => ({ value: o, label: tx(`gd.map.commercial.${o}`) })), 'gd-map-commercial')}
          {pick('kind', tx('gd.map.kind'), tx('gd.map.any'), MAP_KINDS.map(o => ({ value: o, label: tx(`gd.kind.${o}`) })), 'gd-map-kind')}
        </div>
        <DirectoryMap dots={shown} fitKey={JSON.stringify(f)} onOpen={(id) => { const g = shown.find(x => x.id === id); if (g) open(g); }} label={d => `${d.name}, ${tx(`gd.kind.${d.kind}`)}`} groupLabel={n => tx('gd.map.group', { n })} />
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={tx('gd.map.key')}>{MAP_KINDS.map(k => <li key={k}><span className="font-bold">{LETTER[k]}</span> {tx(`gd.kind.${k}`)} <span className="tabular-nums text-[var(--color-fg-tertiary)]">{shown.filter(g => g.kind === k).length}</span></li>)}</ul>
        <p className="sr-only" role="status">{tx('gd.map.count', { n: shown.length })}</p>
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="min-w-0 p-5"><h2 className="text-lg font-semibold">{tx('gd.map.count', { n: shown.length })}</h2>{shown.length ? <Rows rows={shown} page={pages.on} onPage={on => setPages(p => ({ ...p, on }))} testId="gd-map-list" /> : <p className="mt-2 text-sm">{tx('gd.map.none')}</p>}</Card>
        <Card className="min-w-0 p-5"><h2 className="text-lg font-semibold">{tx('gd.map.missing', { n: missing.length })}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.map.missing.about')}</p>{missing.length > 0 && <Rows rows={missing} page={pages.off} onPage={off => setPages(p => ({ ...p, off }))} testId="gd-map-missing" />}</Card>
      </div>
    </div>
  );
}
