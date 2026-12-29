'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Button, Card, EmptyState, ErrorState, FilterChip, Input, ListSearch, PageHeader, Pager, Select, SkeletonTable, TabPanel, Tabs, Table, TBody, Td, Th, THead, Tr, Field } from '@/components/shared';
import { Dialog } from '@/components/dialog';
import { Area, COMPLETENESS_CLASSES, COMPLETENESS_PARTS, CompletenessClass, CompletenessPart, ListPage, ListingRow, Pair, Resolved, View, areaText, directoryApi, errorKey, isOff } from '@/lib/gym-directory';
import { Checked, ListingBadges, MergeDialog, Operates, reasonsText, useText } from './parts';
import { ListingEditor } from './editor';
import { DirectoryOverview } from './overview';
import { MapView } from './map-view';
import { CheckQueue } from './queue';
import { QuickAdd } from './quick-add';
import { ExportButton, TeamReportView } from './reports';
import { FromMembers } from './from-members';
import { FromFile } from './from-file';
import { GYM_DEMAND, GYM_IMPORT } from '@/lib/flags';

const VIEWS: View[] = ['all', 'mine', 'draft', 'published', 'unpublished', 'unclaimed', 'claimed', 'due', 'no_pin', 'duplicate', 'permission_missing', 'permission_granted', 'permission_refused', 'permission_conflict', 'incomplete', 'merged', 'archived'];
/** Offered even at zero; the others appear when there is something in them. */
const ALWAYS: View[] = ['all', 'mine', 'draft', 'published', 'due'];
type Section = 'overview' | 'list' | 'map' | 'check' | 'members' | 'import' | 'reports';
const SECTIONS: Section[] = ['overview', 'list', 'map', 'check', ...(GYM_DEMAND ? ['members' as const] : []), ...(GYM_IMPORT ? ['import' as const] : []), 'reports'];
/** For supervisors only. */
const MANAGE_ONLY: Section[] = ['import', 'reports'];
const OPERATING = ['open', 'temporarily_closed', 'permanently_closed'];
type Where = { kind: 'list'; section: Section } | { kind: 'new' } | { kind: 'quick' } | { kind: 'one'; id: string };
/** ?listing=<id> | new | quick, else ?section=. A query, not a path: the portal is a static export. */
const whereNow = (): Where => {
  const q = new URLSearchParams(window.location.search); const id = q.get('listing'); const s = q.get('section') as Section;
  return id === 'new' ? { kind: 'new' } : id === 'quick' ? { kind: 'quick' } : id ? { kind: 'one', id } : { kind: 'list', section: SECTIONS.includes(s) ? s : 'overview' };
};

function PairsDialog({ token, onClose, onOpen, onChanged }: { token: string; onClose: () => void; onOpen: (id: string) => void; onChanged: () => void }) {
  const tx = useText(); const { t } = useApp();
  const [pairs, setPairs] = useState<Pair[] | null>(null); const [failed, setFailed] = useState<string | null>(null); const [compare, setCompare] = useState<Pair | null>(null);
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const load = useCallback(() => { setFailed(null); directoryApi.duplicates(token).then(setPairs).catch(e => setFailed(tx(errorKey(e)))); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  if (compare) return <MergeDialog gyms={compare.gyms} why={compare} token={token} onClose={() => setCompare(null)} onDifferent={() => { load(); onChanged(); }} onMerged={() => { load(); onChanged(); }} />;
  return (
    <Dialog open onClose={onClose} title={tx('gd.dup.list.title')} size="lg" testId="gd-pairs" sheetOnMobile>
      <Tabs idBase="gd-pairs-tab" label={tx('gd.dup.list.title')} value={tab} onChange={setTab} items={[{ key: 'open', label: tx('gd.dup.tab.open') }, { key: 'resolved', label: tx('gd.dup.tab.resolved') }]} />
      <TabPanel idBase="gd-pairs-tab" tabKey="resolved" active={tab === 'resolved'} className="pt-3">{tab === 'resolved' && <ResolvedList token={token} onOpen={onOpen} />}</TabPanel>
      <TabPanel idBase="gd-pairs-tab" tabKey="open" active={tab === 'open'} className="pt-3">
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
      </TabPanel>
    </Dialog>
  );
}

/** Duplicates already settled: merges, undone merges and "not the same gym" answers, with who, when and why. */
function ResolvedList({ token, onOpen }: { token: string; onOpen: (id: string) => void }) {
  const tx = useText(); const { t, locale } = useApp();
  const [items, setItems] = useState<Resolved[] | null>(null); const [page, setPage] = useState(1); const [more, setMore] = useState(false); const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => { setFailed(null); directoryApi.resolved(token, page).then((r) => { setItems(r.items); setMore(r.more); }).catch(e => setFailed(tx(errorKey(e)))); }, [token, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const when = (at: string) => new Date(at).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'short' });
  const name = (g: { id: string; name: string | null }) => <button type="button" className="font-semibold text-[var(--color-brand-700)] underline [overflow-wrap:anywhere]" onClick={() => onOpen(g.id)}>{g.name ?? g.id}</button>;
  if (failed) return <ErrorState title={failed} onRetry={load} retryLabel={t('common.tryAgain')} />;
  if (!items) return <SkeletonTable rows={3} columns={2} />;
  if (!items.length) return <p className="text-sm">{tx('gd.dup.resolved.none')}</p>;
  return (
    <div data-testid="gd-resolved">
      <ul className="divide-y divide-[var(--color-border-secondary)]">
        {items.map(r => (
          <li key={r.id} className="space-y-1 py-3 text-sm" data-testid="gd-resolved-row">
            <div className="font-semibold">{tx(`gd.dup.resolved.${r.kind}`)}</div>
            <div>{name(r.gym)}{r.other && <> · {name(r.other)}</>}</div>
            <div className="text-[var(--color-fg-tertiary)]">{tx('gd.dup.resolved.by', { who: r.by ?? tx('gd.team.unknown'), when: when(r.at) })}{r.reason && <> · {r.reason}</>}</div>
          </li>))}
      </ul>
      {(page > 1 || more) && <div className="mt-3 flex gap-2"><Button type="button" size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(p => p - 1)}>{tx('gd.prev')}</Button><Button type="button" size="sm" variant="secondary" disabled={!more} onClick={() => setPage(p => p + 1)}>{tx('gd.next')}</Button></div>}
    </div>
  );
}

/** "82% · Nearly complete", with what is missing. */
function CompletenessCell({ row }: { row: Pick<ListingRow, 'completeness'> }) {
  const tx = useText(); const c = row.completeness;
  if (!c) return null;
  return <div className="text-sm" data-testid="gd-completeness"><span className="font-semibold tabular-nums">{c.score}%</span> <span className="text-[var(--color-fg-tertiary)]">{tx(`gd.cp.class.${c.class}`)}</span>
    {!!c.missing.length && <div className="text-[var(--color-fg-tertiary)]">{tx('gd.cp.missing', { list: c.missing.slice(0, 3).map(k => tx(`gd.cp.part.${k}`)).join(', ') })}{c.missing.length > 3 && ` +${c.missing.length - 3}`}</div>}</div>;
}

export function GymDirectory() {
  const { token, t, hasPermission } = useApp(); const tx = useText(); const manage = hasPermission('directory_manage');
  const [where, setWhere] = useState<Where>({ kind: 'list', section: 'overview' }); 
  // Where "Back to the directory" goes. A listing opened from a link goes back to the list.
  const [lastSection, setLastSection] = useState<Section>('list');
  const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [view, setView] = useState<View>('all'); const [area, setArea] = useState(''); const [operating, setOperating] = useState(''); const [page, setPage] = useState(1);
  const [completeness, setCompleteness] = useState<CompletenessClass | ''>(''); const [missing, setMissing] = useState<CompletenessPart | ''>(''); const [addedBy, setAddedBy] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<ListPage | null>(null); const [areas, setAreas] = useState<Area[]>([]); const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'off'>('loading'); const [pairs, setPairs] = useState(false);
  const asked = useRef(0);

  const follow = useCallback(() => { const w = whereNow(); setWhere(w); if (w.kind === 'list') setLastSection(w.section); }, []);
  useEffect(() => { const sync = follow; sync(); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync); }, [follow]);
  const move = (query: string) => { window.history.pushState(null, '', `${window.location.pathname}${query}`); follow(); setPairs(false); window.scrollTo(0, 0); };
  const goSection = (s: Section) => move(`?section=${s}`);
  const go = (to: string | null) => move(to ? `?listing=${encodeURIComponent(to)}` : `?section=${lastSection}`);
  useEffect(() => { const id = setTimeout(() => { setTerm(q.trim()); }, 300); return () => clearTimeout(id); }, [q]);
  useEffect(() => { setPage(1); }, [term, view, area, operating, completeness, missing, addedBy, from, to]);
  // Supervisors can narrow to anyone who added records in the last year (the team report lists them).
  useEffect(() => {
    if (!token || !manage) return;
    const day = (d: Date) => new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 10);
    directoryApi.team(token, { from: day(new Date(Date.now() - 365 * 86400e3)), to: day(new Date()) })
      .then(r => setPeople(r.people.filter(p => p.personId && p.added).map(p => ({ id: p.personId as string, name: p.name ?? p.personId as string })).sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setPeople([]));
  }, [token, manage]);
  const params = { q: term, view, area, operating, completeness, missing, addedBy, from, to };
  const load = useCallback(async () => {
    if (!token) return;
    const n = ++asked.current;
    setState(s => (s === 'ok' ? s : 'loading'));
    try {
      const r = await directoryApi.list(token, { ...params, page });
      if (n !== asked.current) return; // a slower answer to an older search
      setData(r); setAreas(r.areas); setState('ok');
    } catch (e) { if (n === asked.current) setState(isOff(e) ? 'off' : 'failed'); }
  }, [token, term, view, area, operating, completeness, missing, addedBy, from, to, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  if (state === 'off') return <EmptyState title={tx('gd.off.title')} body={tx('gd.off.body')} pageHeading />;
  if (where.kind === 'quick') return <QuickAdd areas={areas} onOpen={go} onBack={() => go(null)} onChanged={load} />;
  if (where.kind !== 'list') return <ListingEditor id={where.kind === 'one' ? where.id : null} areas={areas} onOpen={go} onBack={() => go(null)} onChanged={load} />;

  const filtered = !!term || view !== 'all' || !!area || !!operating || !!completeness || !!missing || !!addedBy || !!from || !!to;
  const clear = () => { setQ(''); setTerm(''); setView('all'); setArea(''); setOperating(''); setCompleteness(''); setMissing(''); setAddedBy(''); setFrom(''); setTo(''); };
  const add = <><Button type="button" variant="secondary" onClick={() => go('new')} data-testid="gd-add">{tx('gd.add')}</Button><Button type="button" onClick={() => go('quick')} data-testid="gd-quick-open">{tx('gd.quick')}</Button></>;
  const where2 = (r: ListPage['items'][number]) => <><div>{areaText(r.area) || tx('gd.area.none')}</div>{!r.hasPin && <div className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.noPin')}</div>}</>;
  const view2 = (r: ListPage['items'][number]) => <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.openNamed', { name: r.name })} onClick={() => go(r.id)}>{tx('gd.open')}</Button>;
  return (
    <div className="relative space-y-5">
      <PageHeader title={tx('gd.title')} description={tx('gd.subtitle')} actions={<div className="flex flex-wrap gap-2">{manage && data && <Button type="button" variant="secondary" onClick={() => setPairs(true)} data-testid="gd-pairs-open">{tx('gd.duplicates', { n: data.counts.duplicatePairs })}</Button>}{add}</div>} />
      <Tabs idBase="gd-section" label={tx('gd.sections')} value={where.section} onChange={goSection} items={SECTIONS.filter(s => manage || !MANAGE_ONLY.includes(s)).map(s => ({ key: s, label: tx(`gd.section.${s}`) }))} />
      <TabPanel idBase="gd-section" tabKey="overview" active={where.section === 'overview'}><DirectoryOverview onShow={({ section, view: v, completeness: c }) => { if (section === 'list') { clear(); setView((v ?? 'all') as View); setCompleteness((c ?? '') as CompletenessClass | ''); } goSection(section); }} /></TabPanel>
      <TabPanel idBase="gd-section" tabKey="map" active={where.section === 'map'}><MapView onOpen={go} /></TabPanel>
      <TabPanel idBase="gd-section" tabKey="check" active={where.section === 'check'}><CheckQueue onOpen={go} /></TabPanel>
      {GYM_DEMAND && <TabPanel idBase="gd-section" tabKey="members" active={where.section === 'members'}>{where.section === 'members' && <FromMembers onOpen={go} />}</TabPanel>}
      {GYM_IMPORT && manage && <TabPanel idBase="gd-section" tabKey="import" active={where.section === 'import'}>{where.section === 'import' && <FromFile onOpen={go} onChanged={load} />}</TabPanel>}
      {manage && <TabPanel idBase="gd-section" tabKey="reports" active={where.section === 'reports'}>{where.section === 'reports' && <TeamReportView />}</TabPanel>}
      <TabPanel idBase="gd-section" tabKey="list" active={where.section === 'list'} className="space-y-5">
      {state === 'failed' && <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={() => { setState('loading'); load(); }} retryLabel={t('common.tryAgain')} />}
      {state !== 'failed' && <>
        <div role="group" aria-label={tx('gd.views')} className="flex flex-wrap gap-2">
          {VIEWS.filter(v => ALWAYS.includes(v) || view === v || !!data?.counts[v]).map(v => <FilterChip key={v} selected={view === v} count={data?.counts[v]} onClick={() => setView(v)} data-testid={`gd-view-${v}`}>{tx(`gd.view.${v}`)}</FilterChip>)}
        </div>
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <ListSearch label={tx('gd.search')} value={q} onChange={setQ} testId="gd-search" className="sm:max-w-sm" />
            <div className="w-full sm:w-52"><Field label={tx('gd.area')}><Select value={area} onChange={e => setArea(e.target.value)} data-testid="gd-area"><option value="">{tx('gd.area.all')}</option>{areas.filter(a => a.level === 'region').sort((a, b) => a.name.localeCompare(b.name)).map(r => <optgroup key={r.id} label={r.name}><option value={r.id}>{tx('gd.area.region', { name: r.name })}</option>{areas.filter(d => d.parentId === r.id).sort((a, b) => a.name.localeCompare(b.name)).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>)}</Select></Field></div>
            <div className="w-full sm:w-52"><Field label={tx('gd.business')}><Select value={operating} onChange={e => setOperating(e.target.value)}><option value="">{tx('gd.business.all')}</option>{OPERATING.map(o => <option key={o} value={o}>{tx(`gd.op.${o}`)}</option>)}</Select></Field></div>
            <div className="w-full sm:w-44"><Field label={tx('gd.cp.filter')}><Select value={completeness} onChange={e => setCompleteness(e.target.value as CompletenessClass | '')} data-testid="gd-completeness-filter"><option value="">{tx('gd.cp.filter.all')}</option>{COMPLETENESS_CLASSES.map(c => <option key={c} value={c}>{tx(`gd.cp.class.${c}`)}</option>)}</Select></Field></div>
            <div className="w-full sm:w-52"><Field label={tx('gd.cp.missingFilter')}><Select value={missing} onChange={e => setMissing(e.target.value as CompletenessPart | '')} data-testid="gd-missing-filter"><option value="">{tx('gd.cp.filter.all')}</option>{COMPLETENESS_PARTS.filter(k => k !== 'name').map(k => <option key={k} value={k}>{tx(`gd.cp.part.${k}`)}</option>)}</Select></Field></div>
            <div className="w-full sm:w-52"><Field label={tx('gd.addedBy')}><Select value={addedBy} onChange={e => setAddedBy(e.target.value)} data-testid="gd-addedby-filter"><option value="">{tx('gd.addedBy.anyone')}</option><option value="me">{tx('gd.addedBy.me')}</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field></div>
            <div className="w-full sm:w-40"><Field label={tx('gd.addedFrom')}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} data-testid="gd-added-from" /></Field></div>
            <div className="w-full sm:w-40"><Field label={tx('gd.addedTo')}><Input type="date" value={to} onChange={e => setTo(e.target.value)} data-testid="gd-added-to" /></Field></div>
            {manage && <div className="sm:ml-auto"><ExportButton kind="directory" params={params} label={tx('gd.export.list')} testId="gd-export-list" /></div>}
          </div>
          <div aria-busy={state === 'loading'}>
            {!data ? <SkeletonTable rows={6} columns={5} /> : !data.items.length ? (filtered
              ? <EmptyState title={tx('gd.none.title')} action={<Button type="button" variant="secondary" onClick={clear}>{tx('gd.clear')}</Button>} />
              : <EmptyState title={tx('gd.empty.title')} body={tx('gd.empty.body')} action={<div className="flex flex-wrap justify-center gap-2">{add}</div>} />) : <>
              <div className="hidden md:block"><Table aria-label={tx('gd.table')}>
                <THead><Tr><Th>{tx('gd.col.gym')}</Th><Th>{tx('gd.area')}</Th><Th>{tx('gd.col.listing')}</Th><Th>{tx('gd.business')}</Th><Th>{tx('gd.col.checked')}</Th><Th>{tx('gd.cp.col')}</Th><Th><span className="sr-only">{tx('gd.col.actions')}</span></Th></Tr></THead>
                <TBody>{data.items.map(r => <Tr key={r.id} data-testid="gd-row"><Td><div className="font-semibold [overflow-wrap:anywhere]">{r.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{tx(r.ownershipStatus === 'unclaimed' ? 'gd.unclaimed' : 'gd.owned')}</div></Td><Td>{where2(r)}</Td><Td><ListingBadges row={r} />{r.permission && r.permission !== 'none' && <div className="mt-1 text-sm text-[var(--color-fg-tertiary)]">{tx(`gd.own.status.${r.permission}`)}</div>}</Td><Td><Operates status={r.operatingStatus} /></Td><Td><Checked row={r} /></Td><Td><CompletenessCell row={r} /></Td><Td>{view2(r)}</Td></Tr>)}</TBody>
              </Table></div>
              <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.items.map(r => (
                <li key={r.id} className="space-y-1.5 py-4" data-testid="gd-card"><div className="font-semibold [overflow-wrap:anywhere]">{r.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{where2(r)}</div>
                  <div className="flex flex-wrap items-center gap-2 text-sm"><ListingBadges row={r} />{r.operatingStatus !== 'open' && <Operates status={r.operatingStatus} />}</div><div className="text-sm">{tx('gd.col.checked')}: <Checked row={r} /></div><CompletenessCell row={r} />{view2(r)}</li>))}</ul>
              <Pager className="mt-4" from={(data.page - 1) * data.limit + 1} to={Math.min(data.page * data.limit, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.limit)} onPage={setPage} testId="gd-pager" />
            </>}
          </div>
        </Card>
      </>}
      </TabPanel>
      {pairs && token && <PairsDialog token={token} onClose={() => setPairs(false)} onOpen={go} onChanged={load} />}
    </div>
  );
}
