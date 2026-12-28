'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import {
  Button, Card, EmptyState, ErrorState, Field, FilterChip, ListSearch, MetricCard, PageHeader, Pager, Select, SkeletonTable, Table, TBody, Td, Th, THead, Tr,
} from '@/components/shared';
import { adminCampaignApi, type AdminCampaign, type AdminPage } from '@/lib/loyalty-admin-campaigns';
import { fmtTime, pickBi, useTx } from '../loyalty-campaigns/common';
import { AdminCampaignDetail } from './detail';
import { Indicators, isOff } from './parts';

const STATUSES = ['pending_approval', 'scheduled', 'active', 'paused', 'closing', 'completed', 'cancelled', 'draft'] as const;
const campaignNow = () => new URLSearchParams(window.location.search).get('c');
/** M7-4 items 1–3: dashboard, approval queue, search, filter and paging. Every change happens on the campaign page. */
export function AdminCampaigns() {
  const { token, locale, t } = useApp(); const tx = useTx();
  const [id, setId] = useState<string | null>(null);
  const [view, setView] = useState<'queue' | 'all'>('queue'); const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminPage | null>(null); const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'off'>('loading');
  const [counts, setCounts] = useState<{ queue: number; live: number; held: number; owed: number } | null>(null);
  const asked = useRef(0);
  const follow = useCallback(() => setId(campaignNow()), []);
  useEffect(() => { follow(); window.addEventListener('popstate', follow); return () => window.removeEventListener('popstate', follow); }, [follow]);
  const go = (next: string | null) => { window.history.pushState(null, '', `${window.location.pathname}${next ? `?c=${encodeURIComponent(next)}` : ''}`); follow(); window.scrollTo(0, 0); };
  useEffect(() => { const h = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(h); }, [q]);
  useEffect(() => { setPage(1); }, [term, view, status]);

  const load = useCallback(async () => {
    if (!token) return;
    const n = ++asked.current;
    setState(s => (s === 'ok' ? s : 'loading'));
    try {
      const r = await adminCampaignApi.list(token, { queue: view === 'queue', status: view === 'all' ? status : undefined, q: term, page, pageSize: 25 });
      if (n !== asked.current) return;
      setData(r); setState('ok');
    } catch (e) { if (n === asked.current) setState(isOff(e) ? 'off' : 'failed'); }
  }, [token, view, status, term, page]);
  const loadCounts = useCallback(async () => {
    if (!token) return;
    try {
      const [qu, live, held, owed] = await Promise.all([
        adminCampaignApi.list(token, { queue: true, pageSize: 1 }), adminCampaignApi.list(token, { status: 'active', pageSize: 1 }),
        adminCampaignApi.list(token, { status: 'paused', pageSize: 1 }), adminCampaignApi.commitments(token),
      ]);
      setCounts({ queue: qu.total, live: live.total, held: held.total, owed: owed.reduce((s, x) => s + x.reserved + x.issued + x.underReview, 0) });
    } catch { setCounts(null); }
  }, [token]);
  useEffect(() => { if (!id) { void load(); void loadCounts(); } }, [load, loadCounts, id]);

  if (state === 'off') return <EmptyState title={tx('ac.off.title')} body={tx('ac.off.body')} pageHeading />;
  if (id) return <AdminCampaignDetail id={id} onBack={() => go(null)} />;
  const rows = data?.campaigns ?? [];
  const name = (c: AdminCampaign) => pickBi((c.openTerms ?? c.currentTerms)?.name ?? null, locale) || c.id;
  const statusOf = (c: AdminCampaign) => tx(`ac.st.${c.displayStatus}`);
  const open = (c: AdminCampaign) => <Button size="sm" variant="secondary" aria-label={tx('ac.openNamed', { name: name(c) })} onClick={() => go(c.id)} data-testid="ac-open">{tx('ac.open')}</Button>;
  const waiting = (c: AdminCampaign) => (c.openTerms?.submittedAt ? fmtTime(c.openTerms.submittedAt, locale) : '—');
  return (
    <div className="space-y-5" data-testid="ac-list">
      <PageHeader title={tx('ac.title')} description={tx('ac.subtitle')} />
      {counts && <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={tx('ac.title')} data-testid="ac-dash">
        <MetricCard label={tx('ac.dash.queue')} value={counts.queue} />
        <MetricCard label={tx('ac.dash.live')} value={counts.live} />
        <MetricCard label={tx('ac.dash.held')} value={counts.held} />
        <MetricCard label={tx('ac.dash.owed')} value={counts.owed} />
      </section>}
      {state === 'failed' && <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={() => { setState('loading'); void load(); }} retryLabel={t('common.tryAgain')} />}
      {state !== 'failed' && <>
        <div role="group" aria-label={tx('ac.title')} className="flex flex-wrap gap-2">
          <FilterChip selected={view === 'queue'} count={counts?.queue} onClick={() => setView('queue')} data-testid="ac-view-queue">{tx('ac.view.queue')}</FilterChip>
          <FilterChip selected={view === 'all'} onClick={() => setView('all')} data-testid="ac-view-all">{tx('ac.view.all')}</FilterChip>
        </div>
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <ListSearch label={tx('ac.search')} value={q} onChange={setQ} testId="ac-search" className="sm:max-w-sm" />
            {view === 'all' && <div className="w-full sm:w-52"><Field label={tx('ac.filter.status')}>
              <Select value={status} onChange={e => setStatus(e.target.value)} data-testid="ac-status"><option value="">{tx('ac.filter.all')}</option>{STATUSES.map(s => <option key={s} value={s}>{tx(`ac.st.${s}`)}</option>)}</Select>
            </Field></div>}
          </div>
          <div aria-busy={state === 'loading'}>
            {!data ? <SkeletonTable rows={6} columns={5} /> : !rows.length ? (
              term || status ? <EmptyState title={tx('ac.none')} action={<Button variant="secondary" onClick={() => { setQ(''); setTerm(''); setStatus(''); }}>{tx('ac.clear')}</Button>} />
                : <EmptyState title={view === 'queue' ? tx('ac.queueEmpty') : tx('ac.none')} />
            ) : <>
              <div className="hidden md:block"><Table aria-label={tx('ac.title')}>
                <THead><Tr><Th>{tx('ac.col.campaign')}</Th><Th>{tx('ac.col.gym')}</Th><Th>{tx('ac.col.status')}</Th><Th>{view === 'queue' ? tx('ac.col.waiting') : tx('ac.col.changed')}</Th><Th><span className="sr-only">{tx('ac.open')}</span></Th></Tr></THead>
                <TBody>{rows.map(c => <Tr key={c.id} data-testid="ac-row" data-id={c.id}>
                  <Td><div className="font-semibold [overflow-wrap:anywhere]">{name(c)}</div><div className="mt-1"><Indicators c={c} /></div></Td>
                  <Td className="[overflow-wrap:anywhere]">{c.gymName ?? c.gymId}</Td><Td>{statusOf(c)}</Td>
                  <Td>{view === 'queue' ? waiting(c) : fmtTime(c.updatedAt, locale)}</Td><Td>{open(c)}</Td></Tr>)}</TBody>
              </Table></div>
              <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{rows.map(c => (
                <li key={c.id} className="space-y-1.5 py-4" data-testid="ac-card" data-id={c.id}>
                  <div className="font-semibold [overflow-wrap:anywhere]">{name(c)}</div>
                  <div className="text-sm text-[var(--color-fg-tertiary)] [overflow-wrap:anywhere]">{c.gymName ?? c.gymId} · {statusOf(c)}</div>
                  <Indicators c={c} />{open(c)}
                </li>))}</ul>
              <Pager className="mt-4" from={(data.page - 1) * data.pageSize + 1} to={Math.min(data.page * data.pageSize, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.pageSize)} onPage={setPage} testId="ac-pager" />
            </>}
          </div>
        </Card>
      </>}
    </div>
  );
}
