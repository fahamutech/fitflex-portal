'use client';
// Flexi · AI Assistant Management (AI-2C): the module's frame. It first asks the server what this person may do
// (GET /me). A refusal there shows "no access" and nothing else is requested, so typing the address does not get
// around a missing permission; the server refuses every other call as well. Administrators and super-admins get no
// access from their role: only a knowledge permission granted to them by name counts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, EmptyState, ErrorState, PageHeader, SkeletonCard, TabPanel, Tabs } from '@/components/shared';
import { knowledgeApi, Options, Perm, PlanItem, refusal } from '@/lib/assistant-knowledge';
import { errorText, useAk, useQueryState } from './common';
import { Overview } from './overview';
import { Library, ReviewQueues, TranslationCentre } from './lists';
import { ArticleView, NewArticle } from './article';
import { ProductRegister } from './products';
import { Playground } from './playground';
import { Readiness } from './readiness';
import { Decisions, LanguageResource, TranslationStatusPanel } from './workspace';
import { KiswahiliDrafts } from './queue';
import { KiswahiliEngineeringReview, TranslationDashboard } from './ai3b';
import { UsageAndCost } from './usage';

const VIEWS = ['overview', 'decisions', 'library', 'review', 'translations', 'language', 'products', 'playground', 'usage', 'readiness'] as const;
type View = typeof VIEWS[number];
type Gate = { state: 'loading' } | { state: 'denied' } | { state: 'off' } | { state: 'error'; text: string } | { state: 'ready'; permissions: Perm[]; options: Options; owners: Record<string, PlanItem> };

export function AssistantKnowledge() {
  const ak = useAk();
  const { k } = ak;
  const q = useQueryState();
  const [gate, setGate] = useState<Gate>({ state: 'loading' });
  const load = useCallback(async () => {
    if (!ak.token) return;
    setGate({ state: 'loading' });
    try {
      const me = await knowledgeApi.me(ak.token);
      const [options, readiness] = await Promise.all([knowledgeApi.options(ak.token), knowledgeApi.readiness(ak.token)]);
      setGate({ state: 'ready', permissions: me.permissions, options, owners: Object.fromEntries(readiness.items.map(i => [i.articleKey, i])) });
    } catch (e) {
      const r = refusal(e);
      if (r.status === 403 || r.status === 401) setGate({ state: 'denied' });
      else if (r.status === 404) setGate({ state: 'off' });
      else setGate({ state: 'error', text: errorText(ak, e) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => { void load(); }, [load]);

  const view: View = (VIEWS as readonly string[]).includes(q.get('view')) ? q.get('view') as View : 'overview';
  const article = q.get('article');
  const openArticle = useCallback((id: string) => q.set({ article: id, v: null, tab: null }), [q]);
  const closeArticle = useCallback(() => q.set({ article: null, v: null, tab: null }), [q]);
  const lookup = useMemo(() => (gate.state === 'ready' ? { options: gate.options, owners: gate.owners } : null), [gate]);

  if (gate.state === 'loading') return <div className="space-y-3" data-testid="ak-loading" aria-busy="true"><span className="sr-only" role="status">{k('ak.loading')}</span><SkeletonCard lines={2} /><SkeletonCard lines={5} /></div>;
  if (gate.state === 'denied') return (
    <div data-testid="ak-denied">
      <EmptyState pageHeading title={k('ak.denied.title')} body={k('ak.denied.body')} action={<Link href="/admin/users" className="text-sm font-semibold text-[var(--color-brand-700)] underline underline-offset-4">{k('ak.denied.users')}</Link>} />
    </div>
  );
  if (gate.state === 'off') return <div data-testid="ak-unavailable"><EmptyState pageHeading title={k('ak.unavailable.title')} body={k('ak.unavailable.body')} /></div>;
  if (gate.state === 'error') return <ErrorState pageHeading title={k('ak.error.title')} message={gate.text} onRetry={load} retryLabel={k('ak.retry')} />;

  const { permissions, options } = gate;
  return (
    <div className="space-y-5" data-testid="ak-root">
      <PageHeader title={k('ak.title')} description={k('ak.subtitle')} />
      <Alert tone="info"><span data-testid="ak-customer-off">{k('ak.banner.off')}</span></Alert>
      {article === 'new' ? <NewArticle options={options} permissions={permissions} onCreated={openArticle} onBack={closeArticle} />
        : article ? <ArticleView key={article} id={article} q={q} options={options} permissions={permissions} onBack={closeArticle} />
        : (
          <>
            <Tabs idBase="ak" label={k('ak.tabs.label')} value={view} onChange={v => q.set({ view: v === 'overview' ? null : v }, { reset: true })}
              items={VIEWS.map(v => ({ key: v, label: k(`ak.tab.${v}`) }))} />
            {VIEWS.map(v => (
              <TabPanel key={v} idBase="ak" tabKey={v} active={view === v}>
                {view === v && lookup && (
                  v === 'overview' ? <Overview permissions={permissions} q={q} onOpenArticle={openArticle} onNew={() => q.set({ article: 'new' })} onGo={(to, extra) => q.set({ view: to, ...(extra ?? {}) }, { reset: true })} />
                  : v === 'library' ? <Library q={q} lookup={lookup} permissions={permissions} onOpen={row => openArticle(row.id)} onNew={() => q.set({ article: 'new' })} />
                  : v === 'review' ? <ReviewQueues q={q} lookup={lookup} onOpen={row => openArticle(row.id)} />
                  : v === 'decisions' ? <Decisions q={q} permissions={permissions} />
                  : v === 'language' ? <LanguageResource q={q} permissions={permissions} />
                  : v === 'translations' ? <div className="space-y-5"><TranslationDashboard /><TranslationStatusPanel /><KiswahiliEngineeringReview /><KiswahiliDrafts permissions={permissions} /><TranslationCentre q={q} lookup={lookup} onOpen={row => q.set({ article: row.id, tab: 'translation', v: null })} /></div>
                  : v === 'products' ? <ProductRegister q={q} />
                  : v === 'playground' ? <Playground options={options} permissions={permissions} />
                  : v === 'usage' ? <UsageAndCost permissions={permissions} />
                  : <Readiness q={q} onOpenArticle={openArticle} />
                )}
              </TabPanel>
            ))}
          </>
        )}
    </div>
  );
}
