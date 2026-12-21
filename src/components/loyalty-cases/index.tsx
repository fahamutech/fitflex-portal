'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, EmptyState, ErrorState, Field, FilterChip, ListSearch, PageHeader, Pager, Select, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { CasePage, CaseRow, casesApi, isOff } from '@/lib/loyalty-cases';
import { CaseView } from './detail';
import { LogDialog, RunButton, StatusBadges, personName, useText, useWhen } from './parts';

const VIEWS = ['active', 'open', 'in_review', 'awaiting_information', 'escalated', 'overdue', 'mine', 'resolved'] as const;
type View = typeof VIEWS[number];
/** ?case=<id>, else the queue. A query, not a path: the portal is a static export. */
const caseNow = () => new URLSearchParams(window.location.search).get('case');
const paramsFor = (view: View) => (view === 'overdue' ? { status: 'active', overdue: 'true' } : view === 'mine' ? { status: 'active', assigned: 'me' } : { status: view });

/** FitFlex Rewards · M6b: the redemption case queue. Read-only rows; every change happens on the case page. */
export function LoyaltyCases() {
  const { token, t } = useApp(); const tx = useText(); const when = useWhen();
  const [caseId, setCaseId] = useState<string | null>(null);
  const [view, setView] = useState<View>('active'); const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [kind, setKind] = useState(''); const [origin, setOrigin] = useState(''); const [sort, setSort] = useState('oldest'); const [page, setPage] = useState(1);
  const [data, setData] = useState<CasePage | null>(null); const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'off'>('loading'); const [log, setLog] = useState(false);
  const asked = useRef(0);
  const follow = useCallback(() => setCaseId(caseNow()), []);
  useEffect(() => { follow(); window.addEventListener('popstate', follow); return () => window.removeEventListener('popstate', follow); }, [follow]);
  const go = (id: string | null) => { window.history.pushState(null, '', `${window.location.pathname}${id ? `?case=${encodeURIComponent(id)}` : ''}`); follow(); window.scrollTo(0, 0); };
  useEffect(() => { const id = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(id); }, [q]);
  useEffect(() => { setPage(1); }, [term, view, kind, origin, sort]);
  const load = useCallback(async () => {
    if (!token) return;
    const n = ++asked.current;
    setState(s => (s === 'ok' ? s : 'loading'));
    try {
      const r = await casesApi.list(token, { ...paramsFor(view), q: term, kind, origin, sort, page, limit: 25 });
      if (n !== asked.current) return; // a slower answer to an older search
      setData(r); setState('ok');
    } catch (e) { if (n === asked.current) setState(isOff(e) ? 'off' : 'failed'); }
  }, [token, view, term, kind, origin, sort, page]);
  useEffect(() => { if (!caseId) load(); }, [load, caseId]);

  if (state === 'off') return <EmptyState title={tx('lc.off.title')} body={tx('lc.off.body')} pageHeading />;
  if (caseId) return <CaseView id={caseId} onBack={() => go(null)} onChanged={() => {}} onOpen={go} />;
  const filtered = !!term || !!kind || !!origin || view !== 'active';
  const clear = () => { setQ(''); setTerm(''); setKind(''); setOrigin(''); setView('active'); };
  const due = (r: CaseRow) => (r.status === 'resolved' ? when(r.decidedAt) : when(r.firstReviewDueAt && !r.overdue.firstReview ? r.resolutionDueAt : r.resolutionDueAt));
  const openBtn = (r: CaseRow) => <Button type="button" size="sm" variant="secondary" aria-label={tx('lc.openNamed', { ref: r.reference })} onClick={() => go(r.id)} data-testid="lc-open">{tx('lc.open')}</Button>;
  const count = (v: View) => (v === 'overdue' ? data?.counts.overdue : v === 'active' || v === 'mine' ? undefined : data?.counts[v]);
  return (
    <div className="space-y-5" data-testid="lc-queue">
      <PageHeader title={tx('lc.title')} description={tx('lc.subtitle')} actions={<div className="flex flex-wrap gap-2">
        {token && <RunButton testId="lc-sla-run" label={tx('lc.slaRun')} run={async () => { const r = await casesApi.slaRun(token); load(); return tx('lc.slaRun.done', { e: r.escalated.length, s: r.seniorReview.length }); }} />}
        <Button type="button" onClick={() => setLog(true)} data-testid="lc-log-open">{tx('lc.log')}</Button></div>} />
      {data?.deciders && !data.deciders.ready && <Alert tone="warning"><span data-testid="lc-deciders-warning">{tx('lc.deciders.notReady', { n: data.deciders.count, required: data.deciders.required })}</span></Alert>}
      {state === 'failed' && <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={() => { setState('loading'); load(); }} retryLabel={t('common.tryAgain')} />}
      {state !== 'failed' && <>
        <div role="group" aria-label={tx('lc.views')} className="flex flex-wrap gap-2">
          {VIEWS.map(v => <FilterChip key={v} selected={view === v} count={count(v)} onClick={() => setView(v)} data-testid={`lc-view-${v}`}>{tx(`lc.view.${v}`)}</FilterChip>)}
        </div>
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <ListSearch label={tx('lc.search')} value={q} onChange={setQ} testId="lc-search" className="sm:max-w-sm" />
            <div className="w-full sm:w-40"><Field label={tx('lc.filter.kind')}><Select value={kind} onChange={e => setKind(e.target.value)} data-testid="lc-kind"><option value="">{tx('lc.filter.kind.all')}</option>{(['standard', 'appeal'] as const).map(k => <option key={k} value={k}>{tx(`lc.kind.${k}`)}</option>)}</Select></Field></div>
            <div className="w-full sm:w-44"><Field label={tx('lc.filter.origin')}><Select value={origin} onChange={e => setOrigin(e.target.value)} data-testid="lc-origin"><option value="">{tx('lc.filter.origin.all')}</option>{(['partner', 'member', 'fitflex'] as const).map(o => <option key={o} value={o}>{tx(`lc.origin.${o}`)}</option>)}</Select></Field></div>
            <div className="w-full sm:w-44"><Field label={tx('lc.filter.sort')}><Select value={sort} onChange={e => setSort(e.target.value)} data-testid="lc-sort"><option value="oldest">{tx('lc.sort.oldest')}</option><option value="newest">{tx('lc.sort.newest')}</option></Select></Field></div>
          </div>
          <div aria-busy={state === 'loading'}>
            {!data ? <SkeletonTable rows={6} columns={5} /> : !data.items.length ? (filtered
              ? <EmptyState title={tx('lc.none.title')} action={<Button type="button" variant="secondary" onClick={clear}>{tx('lc.clear')}</Button>} />
              : <EmptyState title={tx('lc.empty.title')} body={tx('lc.empty.body')} />) : <>
              <div className="hidden md:block"><Table aria-label={tx('lc.table')}>
                <THead><Tr><Th>{tx('lc.col.reference')}</Th><Th>{tx('lc.col.gym')}</Th><Th>{tx('lc.col.status')}</Th><Th>{tx('lc.col.opened')}</Th><Th>{tx('lc.col.due')}</Th><Th>{tx('lc.col.assignee')}</Th><Th><span className="sr-only">{tx('lc.col.actions')}</span></Th></Tr></THead>
                <TBody>{data.items.map(r => <Tr key={r.id} data-testid="lc-row"><Td><div className="font-semibold tabular-nums">{r.reference}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{tx(`lc.kind.${r.kind}`)} · {tx(`lc.origin.${r.origin}`)}</div></Td>
                  <Td className="[overflow-wrap:anywhere]">{r.gym.name ?? r.gym.id}</Td><Td><StatusBadges c={r} /></Td><Td>{when(r.openedAt)}</Td><Td>{due(r)}</Td><Td>{personName(r.assignedTo, tx('lc.unassigned'))}</Td><Td>{openBtn(r)}</Td></Tr>)}</TBody>
              </Table></div>
              <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.items.map(r => (
                <li key={r.id} className="space-y-1.5 py-4" data-testid="lc-card"><div className="font-semibold tabular-nums">{r.reference}</div><div className="text-sm text-[var(--color-fg-tertiary)] [overflow-wrap:anywhere]">{r.gym.name ?? r.gym.id} · {tx(`lc.origin.${r.origin}`)}</div>
                  <StatusBadges c={r} /><div className="text-sm">{tx('lc.col.due')}: {due(r)}</div>{openBtn(r)}</li>))}</ul>
              <Pager className="mt-4" from={(data.page - 1) * data.limit + 1} to={Math.min(data.page * data.limit, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.limit)} onPage={setPage} testId="lc-pager" />
            </>}
          </div>
        </Card>
      </>}
      {log && token && <LogDialog token={token} onDone={c => go(c.id)} onClose={() => setLog(false)} />}
    </div>
  );
}
