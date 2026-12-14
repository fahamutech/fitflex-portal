'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Button, Card, EmptyState, ErrorState, FilterChip, ListSearch, PageHeader, Pager, Select, SkeletonTable, Table, TBody, Td, Th, THead, Tr, Field } from '@/components/shared';
import { Dialog } from '@/components/dialog';
import { Area, ListPage, Pair, View, areaText, directoryApi, errorKey, isOff } from '@/lib/gym-directory';
import { Checked, ListingBadges, MergeDialog, Operates, reasonsText, useText } from './parts';
import { ListingEditor } from './editor';

const VIEWS: View[] = ['all', 'draft', 'published', 'unpublished', 'due', 'no_pin', 'duplicate', 'merged'];
const OPERATING = ['open', 'temporarily_closed', 'permanently_closed'];
type Where = { kind: 'list' } | { kind: 'new' } | { kind: 'one'; id: string };
/** ?listing=<id> | new. A query, not a path: the portal is a static export. */
const whereNow = (): Where => { const id = new URLSearchParams(window.location.search).get('listing'); return id === 'new' ? { kind: 'new' } : id ? { kind: 'one', id } : { kind: 'list' }; };

function PairsDialog({ token, onClose, onOpen, onChanged }: { token: string; onClose: () => void; onOpen: (id: string) => void; onChanged: () => void }) {
  const tx = useText(); const { t } = useApp();
  const [pairs, setPairs] = useState<Pair[] | null>(null); const [failed, setFailed] = useState<string | null>(null); const [compare, setCompare] = useState<Pair | null>(null);
  const load = useCallback(() => { setFailed(null); directoryApi.duplicates(token).then(setPairs).catch(e => setFailed(tx(errorKey(e)))); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  if (compare) return <MergeDialog gyms={compare.gyms} why={compare} token={token} onClose={() => setCompare(null)} onDifferent={() => { load(); onChanged(); }} onMerged={() => { load(); onChanged(); }} />;
  return (
    <Dialog open onClose={onClose} title={tx('gd.dup.list.title')} size="lg" testId="gd-pairs" sheetOnMobile>
      {failed ? <ErrorState title={failed} onRetry={load} retryLabel={t('common.tryAgain')} /> : !pairs ? <SkeletonTable rows={3} columns={2} /> : !pairs.length ? <p className="text-sm">{tx('gd.dup.list.none')}</p> : (
        <ul className="divide-y divide-[var(--color-border-secondary)]">
          {pairs.map(p => (
            <li key={p.gyms.map(g => g.id).join()} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                {p.gyms.map(g => <div key={g.id} className="[overflow-wrap:anywhere]">{g.kind === 'listing' ? <button type="button" className="font-semibold text-[var(--color-brand-700)] underline" onClick={() => onOpen(g.id)}>{g.name}</button> : <span className="font-semibold">{g.name}</span>} <span className="text-[var(--color-fg-tertiary)]">{[tx(`gd.kind.${g.kind}`), areaText(g.area)].filter(Boolean).join(', ')}</span></div>)}
                <div className="text-[var(--color-fg-tertiary)]">{reasonsText(tx, p)}</div>
              </div>
              <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.dup.compareNamed', { name: p.gyms.map(g => g.name).join(', ') })} onClick={() => setCompare(p)}>{tx('gd.dup.compare')}</Button>
            </li>))}
        </ul>)}
    </Dialog>
  );
}

export function GymDirectory() {
  const { token, t } = useApp(); const tx = useText();
  const [where, setWhere] = useState<Where>({ kind: 'list' });
  const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [view, setView] = useState<View>('all'); const [area, setArea] = useState(''); const [operating, setOperating] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<ListPage | null>(null); const [areas, setAreas] = useState<Area[]>([]); const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'off'>('loading'); const [pairs, setPairs] = useState(false);
  const asked = useRef(0);

  useEffect(() => { const sync = () => setWhere(whereNow()); sync(); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync); }, []);
  const go = (to: string | null) => { window.history.pushState(null, '', `${window.location.pathname}${to ? `?listing=${encodeURIComponent(to)}` : ''}`); setWhere(whereNow()); setPairs(false); window.scrollTo(0, 0); };
  useEffect(() => { const id = setTimeout(() => { setTerm(q.trim()); }, 300); return () => clearTimeout(id); }, [q]);
  useEffect(() => { setPage(1); }, [term, view, area, operating]);
  const load = useCallback(async () => {
    if (!token) return;
    const n = ++asked.current;
    setState(s => (s === 'ok' ? s : 'loading'));
    try {
      const r = await directoryApi.list(token, { q: term, view, area, operating, page });
      if (n !== asked.current) return; // a slower answer to an older search
      setData(r); setAreas(r.areas); setState('ok');
    } catch (e) { if (n === asked.current) setState(isOff(e) ? 'off' : 'failed'); }
  }, [token, term, view, area, operating, page]);
  useEffect(() => { load(); }, [load]);

  if (state === 'off') return <EmptyState title={tx('gd.off.title')} body={tx('gd.off.body')} pageHeading />;
  if (where.kind !== 'list') return <ListingEditor id={where.kind === 'one' ? where.id : null} areas={areas} onOpen={go} onBack={() => go(null)} onChanged={load} />;

  const filtered = !!term || view !== 'all' || !!area || !!operating;
  const clear = () => { setQ(''); setTerm(''); setView('all'); setArea(''); setOperating(''); };
  const add = <Button type="button" onClick={() => go('new')} data-testid="gd-add">{tx('gd.add')}</Button>;
  const where2 = (r: ListPage['items'][number]) => <><div>{areaText(r.area) || tx('gd.area.none')}</div>{!r.hasPin && <div className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.noPin')}</div>}</>;
  const view2 = (r: ListPage['items'][number]) => <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.openNamed', { name: r.name })} onClick={() => go(r.id)}>{tx('gd.open')}</Button>;
  return (
    <div className="relative space-y-5">
      <PageHeader title={tx('gd.title')} description={tx('gd.subtitle')} actions={<div className="flex flex-wrap gap-2">{!!data?.counts.duplicatePairs && <Button type="button" variant="secondary" onClick={() => setPairs(true)} data-testid="gd-pairs-open">{tx('gd.duplicates', { n: data.counts.duplicatePairs })}</Button>}{add}</div>} />
      {state === 'failed' && <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={() => { setState('loading'); load(); }} retryLabel={t('common.tryAgain')} />}
      {state !== 'failed' && <>
        <div role="group" aria-label={tx('gd.views')} className="flex flex-wrap gap-2">
          {VIEWS.filter(v => !['merged', 'duplicate'].includes(v) || view === v || !!data?.counts[v]).map(v => <FilterChip key={v} selected={view === v} count={data?.counts[v]} onClick={() => setView(v)} data-testid={`gd-view-${v}`}>{tx(`gd.view.${v}`)}</FilterChip>)}
        </div>
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <ListSearch label={tx('gd.search')} value={q} onChange={setQ} testId="gd-search" className="sm:max-w-sm" />
            <div className="w-full sm:w-52"><Field label={tx('gd.area')}><Select value={area} onChange={e => setArea(e.target.value)} data-testid="gd-area"><option value="">{tx('gd.area.all')}</option>{areas.filter(a => a.level !== 'region').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field></div>
            <div className="w-full sm:w-52"><Field label={tx('gd.business')}><Select value={operating} onChange={e => setOperating(e.target.value)}><option value="">{tx('gd.business.all')}</option>{OPERATING.map(o => <option key={o} value={o}>{tx(`gd.op.${o}`)}</option>)}</Select></Field></div>
          </div>
          <div aria-busy={state === 'loading'}>
            {!data ? <SkeletonTable rows={6} columns={5} /> : !data.items.length ? (filtered
              ? <EmptyState title={tx('gd.none.title')} action={<Button type="button" variant="secondary" onClick={clear}>{tx('gd.clear')}</Button>} />
              : <EmptyState title={tx('gd.empty.title')} body={tx('gd.empty.body')} action={add} />) : <>
              <div className="hidden md:block"><Table aria-label={tx('gd.table')}>
                <THead><Tr><Th>{tx('gd.col.gym')}</Th><Th>{tx('gd.area')}</Th><Th>{tx('gd.col.listing')}</Th><Th>{tx('gd.business')}</Th><Th>{tx('gd.col.checked')}</Th><Th><span className="sr-only">{tx('gd.col.actions')}</span></Th></Tr></THead>
                <TBody>{data.items.map(r => <Tr key={r.id} data-testid="gd-row"><Td><div className="font-semibold [overflow-wrap:anywhere]">{r.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{tx(r.ownershipStatus === 'unclaimed' ? 'gd.unclaimed' : 'gd.owned')}</div></Td><Td>{where2(r)}</Td><Td><ListingBadges row={r} /></Td><Td><Operates status={r.operatingStatus} /></Td><Td><Checked row={r} /></Td><Td>{view2(r)}</Td></Tr>)}</TBody>
              </Table></div>
              <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.items.map(r => (
                <li key={r.id} className="space-y-1.5 py-4" data-testid="gd-card"><div className="font-semibold [overflow-wrap:anywhere]">{r.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{where2(r)}</div>
                  <div className="flex flex-wrap items-center gap-2 text-sm"><ListingBadges row={r} />{r.operatingStatus !== 'open' && <Operates status={r.operatingStatus} />}</div><div className="text-sm">{tx('gd.col.checked')}: <Checked row={r} /></div>{view2(r)}</li>))}</ul>
              <Pager className="mt-4" from={(data.page - 1) * data.limit + 1} to={Math.min(data.page * data.limit, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.limit)} onPage={setPage} testId="gd-pager" />
            </>}
          </div>
        </Card>
      </>}
      {pairs && token && <PairsDialog token={token} onClose={() => setPairs(false)} onOpen={go} onChanged={load} />}
    </div>
  );
}
