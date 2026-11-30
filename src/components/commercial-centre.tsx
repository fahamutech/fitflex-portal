'use client';
// Commercial Management Centre (/admin/commercial): plans, the feature registry, partner access, cohorts,
// commercial arrangements, overrides, approvals, the entitlement simulator and the commercial history.
// Backend: fitflex-functions docs/partner-commercial-api.md. CHARGING AND ENFORCEMENT ARE OFF: the banner
// below says so on every section, and nothing on these screens can charge a partner or restrict one.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { commercialApi, Overview } from '@/lib/partner-commercial';
import { Alert, Button, PageHeader, Spinner, TabPanel, Tabs } from '@/components/shared';
import { useCom } from './commercial/common';
import { FeaturesSection, OverviewSection, PlansSection } from './commercial/sections-config';
import { InsightsSection, RulesSection } from './commercial/sections-insights';
import { ApprovalsSection, ArrangementsSection, CohortsSection, HistorySection, OverridesSection, PartnersSection, SimulatorSection, Subject } from './commercial/sections-partners';

const TABS = ['overview', 'insights', 'plans', 'features', 'partners', 'cohorts', 'arrangements', 'overrides', 'rules', 'approvals', 'simulator', 'history'] as const;
type Tab = typeof TABS[number];
const isTab = (v: string): v is Tab => (TABS as readonly string[]).includes(v);

export function CommercialCentre() {
  const { token, tc } = useCom();
  const [tab, setTab] = useState<Tab>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState<Subject | null>(null);
  const [version, setVersion] = useState(0);

  // The section is kept in the address (#plans) so a link or a reload lands on the same place.
  useEffect(() => {
    const read = () => { const h = window.location.hash.replace('#', ''); if (isTab(h)) setTab(h); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const go = useCallback((next: string) => {
    if (!isTab(next)) return;
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try { setOverview(await commercialApi.overview(token)); } catch (e) {
      setError(e instanceof ApiError && e.status === 403 ? tc('com.forbidden') : e instanceof ApiError && e.status === 404 ? tc('com.notAvailable') : tc('com.loadError'));
    }
  }, [token, tc]);
  useEffect(() => { void load(); }, [load, version]);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  const openPartner = useCallback((s: Subject) => { setSubject(s); go('simulator'); }, [go]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={tc('com.title')}
        description={tc('com.description')}
        actions={<Button variant="secondary" size="sm" onClick={refresh} data-testid="com-refresh"><RefreshCw className="h-4 w-4" />{tc('com.refresh')}</Button>}
      />
      {/* Always on screen, on every section: what this module does not do. */}
      <section aria-label={tc('com.banner.title')} data-testid="com-banner"
        className="flex items-start gap-3 rounded-[var(--radius-2xl)] bg-[var(--color-lime)] p-4 text-[var(--color-on-lime)]">
        <ShieldCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold" data-testid="com-banner-title">{tc('com.banner.title')}</p>
          <p className="text-sm">{tc('com.banner.body')}</p>
          {overview && overview.enforcement !== 'off' && <p className="mt-1 text-sm font-medium" data-testid="com-banner-mode">{tc('com.banner.mode', { mode: overview.enforcement })}</p>}
        </div>
      </section>
      {error ? (
        <Alert tone="error"><span data-testid="com-error">{error}</span>{' '}<button className="underline" onClick={() => void load()}>{tc('com.retry')}</button></Alert>
      ) : !overview ? (
        <div className="flex h-40 items-center justify-center" role="status" aria-label={tc('com.loading')}><Spinner className="h-6 w-6" /></div>
      ) : (
        <>
          <Tabs idBase="com" label={tc('com.tabs.label')} value={tab} onChange={go}
            items={TABS.map(k => ({ key: k, label: tc(`com.tab.${k}`), ...(k === 'approvals' && overview.counts.pendingRequests ? { count: overview.counts.pendingRequests } : {}) }))} />
          {/* Only the open section is mounted, so each loads its own data when it is opened. */}
          <TabPanel idBase="com" tabKey={tab} active>
            <div key={`${tab}-${version}`}>
              {tab === 'overview' && <OverviewSection overview={overview} reload={refresh} go={go} />}
              {tab === 'plans' && <PlansSection />}
              {tab === 'features' && <FeaturesSection />}
              {tab === 'partners' && <PartnersSection onOpen={openPartner} />}
              {tab === 'cohorts' && <CohortsSection />}
              {tab === 'arrangements' && <ArrangementsSection />}
              {tab === 'overrides' && <OverridesSection onOpen={openPartner} />}
              {tab === 'approvals' && <ApprovalsSection onChanged={() => void load()} />}
              {tab === 'simulator' && <SimulatorSection subject={subject} onPick={setSubject} />}
              {tab === 'history' && <HistorySection />}
              {tab === 'insights' && <InsightsSection />}
              {tab === 'rules' && <RulesSection />}
            </div>
          </TabPanel>
        </>
      )}
    </div>
  );
}
