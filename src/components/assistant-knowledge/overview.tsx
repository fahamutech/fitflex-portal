'use client';
// Flexi · AI Assistant Management (AI-2C): the dashboard. Every number is read from the server now; a figure that
// does not exist is said to be unavailable. The six primary indicators, the progress bars and "Requires your
// attention" count REAL records only: synthetic demonstration records sit in their own collapsed block and are never
// added to a readiness figure.
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, ErrorState, MetricCard, SkeletonCard, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { Activity, knowledgeApi, Overview as OverviewData, Perm, StateCounts } from '@/lib/assistant-knowledge';
import { errorText, has, HistoryTable, muted, Query, sectionTitle, SyntheticBadge, useAk } from './common';

const STATES = ['draft', 'pending_review', 'changes_requested', 'approved', 'published', 'scheduled', 'suspended', 'expired', 'withdrawn'];
const LATEST = 8;
const PAGE = 50;
type Go = (view: string, extra?: Record<string, string>) => void;

/** A statistic that opens the list it counts. One button, so it is one stop for the keyboard and reads as one thing. */
function StatLink({ id, label, value, sub, hint, onOpen }: { id: string; label: string; value: number; sub?: string; hint: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} data-testid={`ak-ov-${id}`} data-value={value} aria-label={`${label}: ${value}. ${hint}`}
      className="min-w-0 rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] p-5 text-left shadow-[var(--shadow-sm)] transition-shadow hover:shadow-[var(--shadow-md)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-600)]">
      <span className="block text-sm font-medium text-[var(--color-fg-tertiary)]">{label}</span>
      <span className="mt-2 block text-3xl font-semibold text-[var(--color-fg-primary)]">{value}</span>
      {sub && <span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]">{sub}</span>}
      <span className="mt-2 block text-xs font-semibold text-[var(--color-brand-700)]" aria-hidden="true">{hint} →</span>
    </button>
  );
}


/** Every recorded step, newest first, a page at a time. */
function AllActivity({ onBack }: { onBack: () => void }) {
  const ak = useAk();
  const { k } = ak;
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (offset: number) => {
    setError(null); setBusy(true);
    try {
      const page = await knowledgeApi.activity(ak.token, { limit: PAGE, offset });
      setData(prev => (offset === 0 || !prev ? page : { ...page, events: [...prev.events, ...page.events], actors: { ...prev.actors, ...page.actors } }));
    } catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => { void load(0); }, [load]);
  return (
    <div className="space-y-4" data-testid="ak-activity-all">
      <Button variant="secondary" size="sm" onClick={onBack} data-testid="ak-activity-back">{k('ak.ov.activity.back')}</Button>
      <h2 className={sectionTitle}>{k('ak.ov.activity.title')}</h2>
      {error ? <ErrorState title={k('ak.error.title')} message={error} onRetry={() => load(0)} retryLabel={k('ak.retry')} /> : !data ? <SkeletonCard lines={6} /> : (
        <>
          <HistoryTable events={[...data.events].reverse()} actors={data.actors} label={k('ak.ov.activity.title')} empty={k('ak.ov.activity.empty')} />
          <p className={muted} data-testid="ak-activity-count" data-shown={data.events.length} data-total={data.total}>{data.events.length} {k('ak.ov.of')} {data.total} {k('ak.ov.activity.shown')}</p>
          {data.events.length < data.total && <Button variant="secondary" loading={busy} onClick={() => load(data.events.length)} data-testid="ak-activity-more">{k('ak.ov.activity.more')}</Button>}
        </>
      )}
      <p className={muted}>{k('ak.times')}</p>
    </div>
  );
}

export function Overview({ permissions, q, onOpenArticle, onNew, onGo }: { permissions: Perm[]; q: Query; onOpenArticle: (id: string) => void; onNew: () => void; onGo: Go }) {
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
  if (q.get('activity') === 'all') return <AllActivity onBack={() => q.set({ activity: null })} />;
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <div className="grid grid-cols-2 gap-3 lg:grid-cols-3"><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>;
  const real = data.knowledge;
  const tiles = (c: StateCounts, id: string) => (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-testid={`ak-ov-${id}`}>
      <div data-testid={`ak-ov-${id}-total`} data-value={c.articles}><MetricCard wrapLabel label={k('ak.ov.total')} value={c.articles} /></div>
      {STATES.map(s => <div key={s} data-testid={`ak-ov-${id}-${s}`} data-value={c.byState[s] ?? 0}><MetricCard wrapLabel label={kx('ak.state.', s)} value={c.byState[s] ?? 0} /></div>)}
      <div data-value={c.awaitingTranslation} data-testid={`ak-ov-${id}-translation`}><MetricCard wrapLabel label={k('ak.ov.awaitingTranslation')} value={c.awaitingTranslation} /></div>
      <div data-value={c.awaitingNativeReview} data-testid={`ak-ov-${id}-native`}><MetricCard wrapLabel label={k('ak.ov.awaitingNative')} value={c.awaitingNativeReview} /></div>
    </div>
  );
  const open = k('ak.ov.card.open');
  const realExpiring = data.upcomingExpirations.filter(e => !e.synthetic).length;
  // What a person should look at, real records only; a line appears only when its count is above zero.
  const attention: { id: string; label: string; count: number; go: () => void }[] = [
    { id: 'pending', label: k('ak.ov.att.pending'), count: real.byState.pending_review ?? 0, go: () => onGo('review', { queue: 'pending' }) },
    { id: 'changes', label: k('ak.ov.att.changes'), count: real.byState.changes_requested ?? 0, go: () => onGo('review', { queue: 'changes' }) },
    { id: 'approved', label: k('ak.ov.att.approved'), count: real.byState.approved ?? 0, go: () => onGo('review', { queue: 'approved' }) },
    { id: 'native', label: k('ak.ov.att.native'), count: real.awaitingNativeReview, go: () => onGo('translations', { status: 'pending_native_review' }) },
    { id: 'translation', label: k('ak.ov.att.translation'), count: real.awaitingTranslation, go: () => onGo('translations', { status: 'missing' }) },
    { id: 'english', label: k('ak.ov.att.english'), count: real.englishAwaitingApproval, go: () => onGo('library', { records: 'real', language: 'en_draft' }) },
    { id: 'expiring', label: k('ak.ov.att.expiring'), count: realExpiring, go: () => onGo('library', { records: 'real', dates: 'expiring60' }) },
    { id: 'products', label: k('ak.ov.att.products'), count: data.products.awaitingConfirmation, go: () => onGo('products', { filter: 'awaiting' }) },
    { id: 'blocked', label: k('ak.ov.att.blocked'), count: data.planning.blocked, go: () => onGo('readiness', { readiness: 'blocked' }) },
  ].filter(item => item.count > 0);
  const canWrite = has(permissions, 'knowledge_author');
  const quick: { id: string; label: string; go: () => void; why?: string }[] = [
    { id: 'new', label: k('ak.ov.quick.new'), go: onNew, why: canWrite ? undefined : k('ak.ov.quick.new.why') },
    { id: 'review', label: k('ak.ov.quick.review'), go: () => onGo('review') },
    { id: 'translate', label: k('ak.ov.quick.translate'), go: () => onGo('translations') },
    { id: 'playground', label: k('ak.ov.quick.playground'), go: () => onGo('playground') },
    { id: 'readiness', label: k('ak.ov.quick.readiness'), go: () => onGo('readiness', { readiness: 'ready_to_draft' }) },
    { id: 'products', label: k('ak.ov.quick.products'), go: () => onGo('products') },
  ];
  const block = (id: string, title: string, sub: string | null, children: ReactNode) => (
    <section aria-labelledby={id} className="space-y-3">
      <div><h2 id={id} className={sectionTitle}>{title}</h2>{sub && <p className={muted}>{sub}</p>}</div>
      {children}
    </section>
  );
  return (
    <div className="space-y-8" data-testid="ak-overview">
      {block('ak-ov-k', k('ak.ov.primary'), k('ak.ov.primary.sub'), (
        <>
          {real.articles === 0 && <Alert tone="info">{k('ak.ov.empty')}</Alert>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="ak-ov-primary">
            <StatLink id="planned" label={k('ak.ov.card.planned')} value={data.planning.planned} hint={open} onOpen={() => onGo('readiness')} />
            <StatLink id="written" label={k('ak.ov.card.written')} value={real.articles} hint={open} onOpen={() => onGo('library', { records: 'real' })} />
            <StatLink id="ready" label={k('ak.ov.card.awaitingDrafting')} value={data.planning.awaitingDrafting} hint={open} onOpen={() => onGo('readiness', { readiness: 'ready_to_draft' })} />
            <StatLink id="blocked" label={k('ak.ov.card.blocked')} value={data.planning.blocked} sub={k('ak.ov.card.blockedSub')} hint={open} onOpen={() => onGo('readiness', { readiness: 'blocked' })} />
            <StatLink id="published" label={k('ak.ov.card.published')} value={real.inForce} sub={k('ak.ov.inForce')} hint={open} onOpen={() => onGo('library', { records: 'real', state: 'published' })} />
            <StatLink id="products" label={k('ak.ov.card.products')} value={data.products.awaitingConfirmation} sub={`${k('ak.ov.productsOf')} ${data.products.total}`} hint={open} onOpen={() => onGo('products', { filter: 'awaiting' })} />
          </div>
        </>
      ))}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        {block('ak-ov-pl', k('ak.ov.pipeline'), k('ak.ov.pipeline.sub'), (
          <Card><CardContent>
            {/* Counts only (AI-2D2): a percentage here read as "readiness" when nothing was approved or published. */}
            <dl className="divide-y divide-[var(--color-border-secondary)]" data-testid="ak-ov-pipeline">
              {([
                ['written', data.pipeline.written], ['awaitingReview', data.pipeline.awaitingReview], ['changesRequested', data.pipeline.changesRequested],
                ['awaitingBusinessDecisions', data.pipeline.awaitingBusinessDecisions], ['approved', data.pipeline.approved], ['publicationReady', data.pipeline.publicationReady],
                ['published', data.pipeline.published], ['customerEligible', data.pipeline.customerEligible],
              ] as const).map(([id, value]) => (
                <div key={id} className="flex items-baseline justify-between gap-3 py-2" data-testid={`ak-ov-pl-${id}`} data-value={value}>
                  <dt className="text-sm text-[var(--color-fg-secondary)]">{kx('ak.ov.pl.', id)}</dt>
                  <dd className="text-sm font-semibold tabular-nums text-[var(--color-fg-primary)]">{value}</dd>
                </div>
              ))}
              {([['english', data.pipeline.translation.english], ['kiswahili', data.pipeline.translation.kiswahili]] as const).map(([id, value]) => (
                <div key={id} className="flex items-baseline justify-between gap-3 py-2" data-testid={`ak-ov-pl-${id}`} data-value={value} data-of={data.pipeline.translation.of}>
                  <dt className="text-sm text-[var(--color-fg-secondary)]">{kx('ak.ov.pl.', id)}</dt>
                  <dd className="text-sm font-semibold tabular-nums text-[var(--color-fg-primary)]">{value} {k('ak.ov.of')} {data.pipeline.translation.of} <span className="font-normal text-[var(--color-fg-tertiary)]">{k('ak.ov.pl.ofWritten')}</span></dd>
                </div>
              ))}
            </dl>
            {!data.customerChannel.available && <p className={`${muted} mt-3`} data-testid="ak-ov-channel-off">{k('ak.class.channelOff')}</p>}
          </CardContent></Card>
        ))}
        {block('ak-ov-at', k('ak.ov.attention'), null, attention.length === 0 ? <p className={muted} data-testid="ak-ov-attention-none">{k('ak.ov.attention.none')}</p> : (
          <ul className="divide-y divide-[var(--color-border-secondary)] rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] shadow-[var(--shadow-sm)]" data-testid="ak-ov-attention">
            {attention.map(item => (
              <li key={item.id}>
                <button type="button" onClick={item.go} data-testid={`ak-ov-att-${item.id}`} data-value={item.count}
                  className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-[var(--color-bg-secondary)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-brand-600)]">
                  <span className="text-[var(--color-fg-primary)]">{item.label}</span>
                  <Badge tone="warning">{item.count}</Badge>
                </button>
              </li>
            ))}
          </ul>
        ))}
      </div>

      {block('ak-ov-q', k('ak.ov.quick'), null, (
        <div className="flex flex-wrap gap-3" data-testid="ak-ov-quick">
          {quick.map(a => (
            <div key={a.id}>
              <Button variant={a.id === 'new' ? 'primary' : 'secondary'} onClick={a.go} disabled={Boolean(a.why)} data-testid={`ak-ov-quick-${a.id}`}>{a.label}</Button>
              {a.why && <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]" data-testid={`ak-ov-quick-${a.id}-why`}>{a.why}</p>}
            </div>
          ))}
        </div>
      ))}

      {block('ak-ov-l', k('ak.ov.lifecycle'), k('ak.ov.knowledge.sub'), (
        <>
          {tiles(real, 'real')}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MetricCard wrapLabel label={k('ak.ov.englishPending')} value={real.englishAwaitingApproval} />
            <MetricCard wrapLabel label={k('ak.policy.enhanced')} value={real.sensitive} />
          </div>
        </>
      ))}

      {block('ak-ov-c', k('ak.ov.coverage'), null, (
        <Table aria-label={k('ak.ov.coverage')} data-testid="ak-ov-coverage">
          <THead><Tr><Th>{k('ak.ov.col.category')}</Th><Th>{k('ak.ov.col.written')}</Th><Th>{k('ak.ov.col.inForce')}</Th><Th>{k('ak.ov.col.planned')}</Th></Tr></THead>
          <TBody>{data.byCategory.map(c => (
            <Tr key={c.key}><Td>{c.key} {c.name} {c.sensitive && <Badge tone="warning">{k('ak.policy.enhanced')}</Badge>}</Td><Td>{c.articles}</Td><Td>{c.inForce}</Td><Td>{c.planned}</Td></Tr>
          ))}</TBody>
        </Table>
      ))}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        <section aria-labelledby="ak-ov-a" className="space-y-3">
          <h2 id="ak-ov-a" className={sectionTitle}>{k('ak.ov.activity')}</h2>
          <div data-testid="ak-ov-activity"><HistoryTable events={[...data.recentActivity.slice(0, LATEST)].reverse()} actors={data.actors} label={k('ak.ov.activity')} empty={k('ak.ov.activity.empty')} /></div>
          {data.recentActivity.length > 0 && <Button variant="secondary" size="sm" onClick={() => q.set({ activity: 'all' })} data-testid="ak-ov-activity-all">{k('ak.ov.activity.all')}</Button>}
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

      <details className="rounded-[var(--radius-xl)] border border-dashed border-[var(--color-border-primary)] p-4" data-testid="ak-ov-synthetic-block">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--color-fg-primary)]" data-testid="ak-ov-synthetic-toggle">
          {k('ak.ov.synthetic.show')} <span className="font-normal text-[var(--color-fg-tertiary)]">({data.synthetic.articles})</span>
        </summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2"><h2 className={sectionTitle}>{k('ak.ov.syntheticTitle')}</h2><SyntheticBadge /></div>
          <p className={muted}>{k('ak.ov.syntheticSub')}</p>
          {tiles(data.synthetic, 'synthetic')}
        </div>
      </details>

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
