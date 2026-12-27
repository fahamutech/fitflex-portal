'use client';
// Flexi · AI Assistant Management (AI-2C): the library, the review queues and the translation list. Every filter is
// applied by the server; the address keeps the filters so a view can be linked and Back returns to it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Input, Pager, Segmented, Select, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { ArticlePage, ArticleRow, knowledgeApi, ListQuery, Options, Perm, PlanItem } from '@/lib/assistant-knowledge';
import type { AkKey } from '@/lib/i18n-assistant-knowledge';
import { errorText, has, LangBadge, muted, Query, StateBadge, SyntheticBadge, useAk } from './common';

const PAGE = 20;
type Lookup = { options: Options; owners: Record<string, PlanItem> };

function useArticles(query: ListQuery, enabled = true) {
  const ak = useAk();
  const [page, setPage] = useState<ArticlePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(query);
  const turn = useRef(0);
  const load = useCallback(async () => {
    if (!enabled) return;
    const mine = ++turn.current;
    setLoading(true); setError(null);
    try { const out = await knowledgeApi.list(ak.token, JSON.parse(key) as ListQuery); if (mine === turn.current) setPage(out); }
    catch (e) { if (mine === turn.current) setError(errorText(ak, e)); }
    finally { if (mine === turn.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ak.token, enabled]);
  useEffect(() => { void load(); }, [load]);
  return { page, error, loading, reload: load };
}

/** The article table used by every list. Scrolls sideways inside its own box on a narrow screen. */
function ArticleTable({ rows, lookup, onOpen, label, wide = true }: { rows: ArticleRow[]; lookup: Lookup; onOpen: (row: ArticleRow) => void; label: string; wide?: boolean }) {
  const { k, kx, when } = useAk();
  const category = (key: string) => lookup.options.categories.find(c => c.key === key)?.name ?? key;
  const product = (key: string) => lookup.options.products.find(p => p.key === key)?.name ?? key;
  return (
    <Table aria-label={label} data-testid="ak-articles">
      <THead>
        <Tr>
          <Th>{k('ak.lib.col.article')}</Th><Th>{k('ak.lib.col.state')}</Th><Th>{k('ak.lib.col.languages')}</Th><Th>{k('ak.lib.col.category')}</Th><Th>{k('ak.lib.col.product')}</Th>
          {wide && <><Th>{k('ak.lib.col.audience')}</Th><Th>{k('ak.lib.col.version')}</Th><Th>{k('ak.lib.col.approval')}</Th><Th>{k('ak.lib.col.sensitivity')}</Th><Th title={k('ak.lib.owner.hint')}>{k('ak.lib.col.owner')}</Th>
            <Th>{k('ak.lib.col.effective')}</Th><Th>{k('ak.lib.col.expires')}</Th></>}
          <Th>{k('ak.lib.col.changed')}</Th>
        </Tr>
      </THead>
      <TBody>
        {rows.map(row => {
          const v = row.versions[0];
          return (
            <Tr key={row.id} data-testid="ak-row" data-key={row.articleKey}>
              <Td className="min-w-[16rem]">
                <button type="button" onClick={() => onOpen(row)} className="text-left font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-forest)]" data-testid="ak-row-open">
                  {row.title ?? row.articleKey}
                </button>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-fg-tertiary)]"><code>{row.articleKey}</code>{row.synthetic && <SyntheticBadge />}</span>
              </Td>
              <Td><StateBadge state={row.state} />{row.inForceVersion != null && row.inForceVersion !== v?.version && <span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]">{k('ak.lib.inForce')} {row.inForceVersion}</span>}</Td>
              <Td><span className="flex flex-col items-start gap-1">{v && lookup.options.locales.map(l => <LangBadge key={l} locale={l} view={v.languageStatus[l] ?? 'missing'} />)}</span></Td>
              <Td>{category(row.categoryKey)}</Td>
              <Td>{v ? product(v.productKey) : ''}</Td>
              {wide && <>
                <Td>{v ? kx('ak.audience.', v.audience) : ''}{v?.audience === 'roles' && v.authorisedRoles.length > 0 && <span className="block text-xs text-[var(--color-fg-tertiary)]">{v.authorisedRoles.map(r => kx('ak.role.', r)).join(', ')}</span>}</Td>
                <Td>{v?.version ?? ''}</Td>
                <Td>{v ? <Badge tone={v.approvalPolicy === 'enhanced' ? 'warning' : 'gray'}>{kx('ak.policy.', v.approvalPolicy)}</Badge> : ''}</Td>
                <Td>{v ? kx('ak.sens.', v.sensitivity) : ''}</Td>
                <Td>{lookup.owners[row.articleKey]?.businessOwner ?? <span className="text-[var(--color-fg-tertiary)]">{k('ak.lib.owner.none')}</span>}</Td>
                <Td className="whitespace-nowrap">{when(v?.effectiveAt)}</Td>
                <Td className="whitespace-nowrap">{when(v?.expiresAt)}</Td>
              </>}
              <Td className="whitespace-nowrap">{when(row.updatedAt)}</Td>
            </Tr>
          );
        })}
      </TBody>
    </Table>
  );
}

function Listing({ query, lookup, onOpen, label, empty, q, wide, onPage }: { query: ListQuery; lookup: Lookup; onOpen: (row: ArticleRow) => void; label: string; empty: { title: string; body?: string }; q: Query; wide?: boolean; onPage?: never }) {
  const { k } = useAk();
  const pageNo = Math.max(1, Number.parseInt(q.get('page'), 10) || 1);
  const { page, error, loading, reload } = useArticles({ ...query, limit: PAGE, offset: (pageNo - 1) * PAGE });
  void onPage;
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={reload} retryLabel={k('ak.retry')} />;
  if (!page || (loading && !page.articles.length)) return <SkeletonTable rows={6} columns={6} />;
  if (!page.total) return <div data-testid="ak-list-empty"><EmptyState title={empty.title} body={empty.body} /></div>;
  const pages = Math.max(1, Math.ceil(page.total / PAGE));
  return (
    <div className="space-y-3" aria-busy={loading}>
      <p className={muted} role="status" data-testid="ak-list-total">{page.total} {k('ak.lib.count')}</p>
      <ArticleTable rows={page.articles} lookup={lookup} onOpen={onOpen} label={label} wide={wide} />
      <Pager from={page.offset + 1} to={page.offset + page.articles.length} total={page.total} page={pageNo} pages={pages} onPage={n => q.set({ page: n > 1 ? String(n) : null })} testId="ak-pager" />
    </div>
  );
}

const LANGUAGE_FILTERS: Record<string, { locale: string; translation: string; label: AkKey }> = {
  sw_missing: { locale: 'sw', translation: 'missing', label: 'ak.lib.f.swMissing' }, sw_draft: { locale: 'sw', translation: 'draft', label: 'ak.lib.f.swDraft' },
  sw_pending: { locale: 'sw', translation: 'pending_native_review', label: 'ak.lib.f.swPending' }, sw_approved: { locale: 'sw', translation: 'approved', label: 'ak.lib.f.swApproved' },
  sw_outdated: { locale: 'sw', translation: 'outdated', label: 'ak.lib.f.swOutdated' }, en_draft: { locale: 'en', translation: 'draft', label: 'ak.lib.f.enDraft' },
};
const FILTER_KEYS = ['q', 'category', 'product', 'state', 'audience', 'sensitive', 'language', 'dates', 'records'] as const;

export function Library({ q, lookup, permissions, onOpen, onNew }: { q: Query; lookup: Lookup; permissions: Perm[]; onOpen: (row: ArticleRow) => void; onNew: () => void }) {
  const { k, kx } = useAk();
  const [text, setText] = useState(q.get('q'));
  useEffect(() => { setText(q.get('q')); }, [q]);
  // Typing searches after a short pause, without filling the Back history.
  useEffect(() => {
    if (text === q.get('q')) return undefined;
    const timer = setTimeout(() => q.set({ q: text.trim() || null, page: null }, { replace: true }), 350);
    return () => clearTimeout(timer);
  }, [text, q]);
  const pick = (name: string) => (value: string) => q.set({ [name]: value || null, page: null });
  // Opening an article before the pause is over still records the search, so Back returns to the list as it was typed.
  const open = (row: ArticleRow) => { if (text !== q.get('q')) q.set({ q: text.trim() || null, page: null }, { replace: true }); onOpen(row); };
  const language = LANGUAGE_FILTERS[q.get('language')];
  const dates = q.get('dates');
  const query: ListQuery = {
    q: q.get('q') || undefined, categoryKey: q.get('category') || undefined, productKey: q.get('product') || undefined,
    state: dates === 'scheduled' ? 'scheduled' : q.get('state') || undefined, audience: q.get('audience') || undefined, sensitive: q.get('sensitive') || undefined,
    ...(language ? { locale: language.locale, translation: language.translation } : {}),
    ...(dates === 'expiring' ? { expiringWithinDays: 30 } : dates === 'expiring60' ? { expiringWithinDays: 60 } : {}),
    ...(q.get('records') === 'real' ? { synthetic: 'false' } : q.get('records') === 'synthetic' ? { synthetic: 'true' } : {}),
  };
  const filtered = FILTER_KEYS.some(name => q.get(name));
  const canWrite = has(permissions, 'knowledge_author');
  const select = (name: string, label: string, options: [string, string][]) => (
    <Field label={label}>
      <Select value={q.get(name)} onChange={e => pick(name)(e.target.value)} data-testid={`ak-filter-${name}`}>
        <option value="">{k('ak.lib.f.all')}</option>
        {options.map(([value, text_]) => <option key={value} value={value}>{text_}</option>)}
      </Select>
    </Field>
  );
  return (
    <div className="space-y-4" data-testid="ak-library">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-[16rem] flex-1 sm:max-w-md">
          <Field label={k('ak.lib.search')}><Input type="search" value={text} onChange={e => setText(e.target.value)} data-testid="ak-search" /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filtered && <Button variant="ghost" onClick={() => q.set(Object.fromEntries([...FILTER_KEYS, 'page'].map(name => [name, null])))} data-testid="ak-clear">{k('ak.lib.clear')}</Button>}
          <span title={canWrite ? undefined : `${k('ak.needs')} ${k('ak.scope.knowledge_author')}`}>
            <Button onClick={onNew} disabled={!canWrite} data-testid="ak-new">{k('ak.lib.new')}</Button>
          </span>
        </div>
      </div>
      {!canWrite && <p className={muted} data-testid="ak-new-why">{k('ak.lib.new')}: {k('ak.needs')} {k('ak.scope.knowledge_author')}</p>}
      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="sr-only">{k('ak.lib.filters')}</legend>
        {select('category', k('ak.lib.f.category'), lookup.options.categories.map(c => [c.key, `${c.key} ${c.name}`]))}
        {select('product', k('ak.lib.f.product'), lookup.options.products.map(p => [p.key, p.name]))}
        {select('state', k('ak.lib.f.state'), lookup.options.displayStates.map(s => [s, kx('ak.state.', s)]))}
        {select('language', k('ak.lib.f.language'), Object.entries(LANGUAGE_FILTERS).map(([value, f]) => [value, k(f.label)]))}
        {select('audience', k('ak.lib.f.audience'), lookup.options.audiences.map(a => [a, kx('ak.audience.', a)]))}
        {select('sensitive', k('ak.lib.f.sensitive'), [['true', k('ak.lib.f.sensitiveYes')], ['false', k('ak.lib.f.sensitiveNo')]])}
        {select('dates', k('ak.lib.f.dates'), [['scheduled', k('ak.lib.f.scheduled')], ['expiring', k('ak.lib.f.expiring')]])}
        {select('records', k('ak.lib.f.records'), [['real', k('ak.lib.f.realOnly')], ['synthetic', k('ak.lib.f.syntheticOnly')]])}
      </fieldset>
      <Listing query={query} lookup={lookup} onOpen={open} label={k('ak.lib.table')} q={q}
        empty={filtered ? { title: k('ak.lib.none.title'), body: k('ak.lib.none.body') } : { title: k('ak.lib.empty.title'), body: k('ak.lib.empty.body') }} />
      <p className={muted}>{k('ak.times')}</p>
    </div>
  );
}

const QUEUES: { key: string; label: AkKey; query: ListQuery }[] = [
  { key: 'pending', label: 'ak.rev.q.pending', query: { status: 'pending_review' } },
  { key: 'changes', label: 'ak.rev.q.changes', query: { status: 'changes_requested' } },
  { key: 'translation', label: 'ak.rev.q.translation', query: { translation: 'pending_native_review' } },
  { key: 'approved', label: 'ak.rev.q.approved', query: { status: 'approved' } },
  { key: 'scheduled', label: 'ak.rev.q.scheduled', query: { status: 'scheduled' } },
  { key: 'sensitive', label: 'ak.rev.q.sensitive', query: { status: 'approved', sensitive: 'true' } },
];

/** How many articles each of several lists holds, asked of the server (one small request each). */
function useCounts(queries: { key: string; query: ListQuery }[], version: number) {
  const ak = useAk();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const key = JSON.stringify(queries);
  useEffect(() => {
    let live = true;
    void Promise.all((JSON.parse(key) as { key: string; query: ListQuery }[]).map(async item => [item.key, (await knowledgeApi.list(ak.token, { ...item.query, limit: 1 })).total] as const))
      .then(pairs => { if (live) setCounts(Object.fromEntries(pairs)); }).catch(() => { if (live) setCounts({}); });
    return () => { live = false; };
  }, [key, ak.token, version]);
  return counts;
}

export function ReviewQueues({ q, lookup, onOpen }: { q: Query; lookup: Lookup; onOpen: (row: ArticleRow) => void }) {
  const { k } = useAk();
  const active = QUEUES.find(x => x.key === q.get('queue')) ?? QUEUES[0];
  const counts = useCounts(QUEUES, 0);
  const label = (x: typeof QUEUES[number]) => `${k(x.label)}${counts[x.key] != null ? ` (${counts[x.key]})` : ''}`;
  return (
    <div className="space-y-4" data-testid="ak-review">
      <Alert tone="info">{k('ak.rev.hint')}</Alert>
      <div data-testid="ak-queues"><Segmented value={active.key} options={QUEUES.map(x => [x.key, label(x)])} onChange={v => q.set({ queue: v, page: null })} /></div>
      <h2 className="sr-only">{k(active.label)}</h2>
      <Listing key={active.key} query={active.query} lookup={lookup} onOpen={onOpen} label={`${k('ak.rev.table')}: ${k(active.label)}`} q={q} wide={false} empty={{ title: k('ak.rev.empty') }} />
      <p className={muted}>{k('ak.times')}</p>
    </div>
  );
}

export function TranslationCentre({ q, lookup, onOpen }: { q: Query; lookup: Lookup; onOpen: (row: ArticleRow) => void }) {
  const { k, kx } = useAk();
  const views = lookup.options.translationViews;
  const active = views.includes(q.get('status') as never) ? q.get('status') : 'missing';
  const counts = useCounts(views.map(v => ({ key: v, query: { locale: 'sw', translation: v } })), 0);
  return (
    <div className="space-y-4" data-testid="ak-translations">
      <Alert tone="info">{k('ak.tr.hint')}</Alert>
      {(() => {
        const total = views.reduce((n, v) => n + (counts[v] ?? 0), 0); const done = counts.approved ?? 0; const percent = total ? Math.round((done / total) * 100) : 0;
        return Object.keys(counts).length === 0 ? null : (
          <div data-testid="ak-tr-completion" data-done={done} data-total={total}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3"><span id="ak-tr-completion-l" className="text-sm font-medium text-[var(--color-fg-primary)]">{k('ak.tr.completion')}</span><span className="text-sm text-[var(--color-fg-secondary)]">{done} {k('ak.ov.of')} {total} · {percent}%</span></div>
            <div role="progressbar" aria-labelledby="ak-tr-completion-l" aria-valuemin={0} aria-valuemax={Math.max(total, 1)} aria-valuenow={done} className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]"><div className="h-full rounded-full bg-[var(--color-brand-600)]" style={{ width: `${percent}%` }} /></div>
            <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{k('ak.tr.completion.sub')}</p>
          </div>
        );
      })()}
      <div data-testid="ak-tr-status"><Segmented value={active} options={views.map(v => [v, `${kx('ak.lv.', v)}${counts[v] != null ? ` (${counts[v]})` : ''}`])} onChange={v => q.set({ status: v, page: null })} /></div>
      <h2 className="sr-only">{k('ak.tr.status')}: {kx('ak.lv.', active)}</h2>
      <Listing key={active} query={{ locale: 'sw', translation: active }} lookup={lookup} onOpen={onOpen} label={k('ak.tr.table')} q={q} wide={false} empty={{ title: k('ak.tr.empty') }} />
    </div>
  );
}
