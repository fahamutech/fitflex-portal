'use client';
// Flexi · AI Assistant Management (AI-2C): the dashboard. Every number is read from the server now; a figure that
// does not exist is said to be unavailable. Synthetic records are shown apart and never added to operational totals.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Card, CardContent, ErrorState, MetricCard, SkeletonCard, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { knowledgeApi, Overview as OverviewData, Perm, StateCounts } from '@/lib/assistant-knowledge';
import { errorText, HistoryTable, muted, sectionTitle, SyntheticBadge, useAk } from './common';

const STATES = ['draft', 'pending_review', 'changes_requested', 'approved', 'published', 'scheduled', 'suspended', 'expired', 'withdrawn'];

export function Overview({ permissions, onOpenArticle, onGo }: { permissions: Perm[]; onOpenArticle: (id: string) => void; onGo: (view: string, extra?: Record<string, string>) => void }) {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.overview(ak.token)); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>;
  const tiles = (c: StateCounts, id: string) => (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-testid={`ak-ov-${id}`}>
      <div data-testid={`ak-ov-${id}-total`} data-value={c.articles}><MetricCard wrapLabel label={k('ak.ov.total')} value={c.articles} /></div>
      {STATES.map(s => <div key={s} data-testid={`ak-ov-${id}-${s}`} data-value={c.byState[s] ?? 0}><MetricCard wrapLabel label={kx('ak.state.', s)} value={c.byState[s] ?? 0} /></div>)}
      <div data-value={c.awaitingTranslation} data-testid={`ak-ov-${id}-translation`}><MetricCard wrapLabel label={k('ak.ov.awaitingTranslation')} value={c.awaitingTranslation} /></div>
      <div data-value={c.awaitingNativeReview} data-testid={`ak-ov-${id}-native`}><MetricCard wrapLabel label={k('ak.ov.awaitingNative')} value={c.awaitingNativeReview} /></div>
    </div>
  );
  return (
    <div className="space-y-8" data-testid="ak-overview">
      <section aria-labelledby="ak-ov-k" className="space-y-3">
        <div><h2 id="ak-ov-k" className={sectionTitle}>{k('ak.ov.knowledge')}</h2><p className={muted}>{k('ak.ov.knowledge.sub')}</p></div>
        {data.knowledge.articles === 0 && <Alert tone="info">{k('ak.ov.empty')}</Alert>}
        {tiles(data.knowledge, 'real')}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <MetricCard wrapLabel label={k('ak.ov.inForce')} value={data.knowledge.inForce} />
          <MetricCard wrapLabel label={k('ak.ov.englishPending')} value={data.knowledge.englishAwaitingApproval} />
          <div data-testid="ak-ov-products" data-value={data.products.awaitingConfirmation}>
            <MetricCard wrapLabel label={k('ak.ov.productsAwaiting')} value={data.products.awaitingConfirmation} sub={`${k('ak.ov.productsOf')} ${data.products.total}`} />
          </div>
        </div>
      </section>

      <section aria-labelledby="ak-ov-p" className="space-y-3">
        <div><h2 id="ak-ov-p" className={sectionTitle}>{k('ak.ov.planned')}</h2><p className={muted}>{k('ak.ov.planned.sub')}</p></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="ak-ov-planning">
          <div data-value={data.planning.planned} data-testid="ak-ov-planned"><MetricCard wrapLabel label={k('ak.ov.plannedTotal')} value={data.planning.planned} /></div>
          <div data-value={data.planning.readyToDraft} data-testid="ak-ov-ready"><MetricCard wrapLabel label={k('ak.ov.ready')} value={data.planning.readyToDraft} /></div>
          <div data-value={data.planning.blocked} data-testid="ak-ov-blocked"><MetricCard wrapLabel label={k('ak.ov.blocked')} value={data.planning.blocked} /></div>
        </div>
        <button type="button" className="text-sm font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => onGo('readiness')}>{k('ak.tab.readiness')}</button>
      </section>

      <section aria-labelledby="ak-ov-c" className="space-y-3">
        <h2 id="ak-ov-c" className={sectionTitle}>{k('ak.ov.coverage')}</h2>
        <Table aria-label={k('ak.ov.coverage')} data-testid="ak-ov-coverage">
          <THead><Tr><Th>{k('ak.ov.col.category')}</Th><Th>{k('ak.ov.col.written')}</Th><Th>{k('ak.ov.col.inForce')}</Th><Th>{k('ak.ov.col.planned')}</Th></Tr></THead>
          <TBody>{data.byCategory.map(c => (
            <Tr key={c.key}><Td>{c.key} {c.name} {c.sensitive && <Badge tone="warning">{k('ak.policy.enhanced')}</Badge>}</Td><Td>{c.articles}</Td><Td>{c.inForce}</Td><Td>{c.planned}</Td></Tr>
          ))}</TBody>
        </Table>
      </section>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        <section aria-labelledby="ak-ov-a" className="space-y-3">
          <h2 id="ak-ov-a" className={sectionTitle}>{k('ak.ov.activity')}</h2>
          <HistoryTable events={[...data.recentActivity].reverse()} actors={data.actors} label={k('ak.ov.activity')} empty={k('ak.ov.activity.empty')} />
        </section>
        <section aria-labelledby="ak-ov-e" className="space-y-3">
          <h2 id="ak-ov-e" className={sectionTitle}>{k('ak.ov.expiring')}</h2>
          {data.upcomingExpirations.length === 0 ? <p className={muted}>{k('ak.ov.expiring.empty')}</p> : (
            <ul className="divide-y divide-[var(--color-border-secondary)] rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)]" data-testid="ak-ov-expiring">
              {data.upcomingExpirations.map(e => (
                <li key={e.articleId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <button type="button" className="text-left font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => onOpenArticle(e.articleId)}>{e.title ?? e.articleKey}</button>
                  <span className="flex items-center gap-2 text-[var(--color-fg-tertiary)]">{e.synthetic && <SyntheticBadge />}{when(e.expiresAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="ak-ov-s" className="space-y-3 rounded-[var(--radius-xl)] border border-dashed border-[var(--color-border-primary)] p-4">
        <div className="flex flex-wrap items-center gap-2"><h2 id="ak-ov-s" className={sectionTitle}>{k('ak.ov.syntheticTitle')}</h2><SyntheticBadge /></div>
        <p className={muted}>{k('ak.ov.syntheticSub')}</p>
        {tiles(data.synthetic, 'synthetic')}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card><CardContent>
          <h2 className={sectionTitle}>{k('ak.ov.usage')}</h2>
          <p className={muted} data-testid="ak-ov-usage">{k('ak.ov.usage.none')}</p>
        </CardContent></Card>
        <Card><CardContent>
          <h2 className={sectionTitle}>{k('ak.perm.title')}</h2>
          <ul className="mt-2 flex flex-wrap gap-1.5" data-testid="ak-my-permissions">{permissions.map(p => <li key={p}><Badge tone="brand">{kx('ak.scope.', p)}</Badge></li>)}</ul>
          <p className={`${muted} mt-2`}>{k('ak.perm.manage')}</p>
        </CardContent></Card>
      </div>
      <p className={muted}>{k('ak.times')}</p>
    </div>
  );
}
