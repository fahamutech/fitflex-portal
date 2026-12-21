'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Checkbox, EmptyState, Field, PageHeader, Select, Spinner } from '@/components/shared';
import { Tabs, TabPanel } from '@/components/ui/kit';
import { api, type Gym } from '@/lib/api';
import { canRedeemRewards, type Redemption } from '@/lib/loyalty-partner';
import { pickGymId, rememberGymId } from '@/lib/selected-gym';
import { Redeem } from './redeem';
import { History, Mistake } from './history';
import { Cases } from './cases';
import { useTx } from './text';

const TABS = ['redeem', 'history', 'mistake', 'corrections', 'cases'] as const;
type Tab = typeof TABS[number];
const RECEPTION_KEY = 'ff.rewards.reception';
/** ?tab=…&case=… — queries, not paths: the portal is a static export. Never a credential. */
const fromUrl = () => { const p = new URLSearchParams(window.location.search); const t = p.get('tab') as Tab | null; return { tab: t && TABS.includes(t) ? t : 'redeem', caseId: p.get('case') }; };

/** FitFlex Rewards · M6e: the partner portal's Rewards area, one screen per job at the counter or in the back office. */
export function PartnerRewards() {
  const { token, user } = useApp(); const tx = useTx();
  const [gyms, setGyms] = useState<Gym[] | null>(null); const [failed, setFailed] = useState(false);
  const [gymId, setGymId] = useState(''); const [tab, setTab] = useState<Tab>('redeem'); const [caseId, setCaseId] = useState<string | null>(null);
  const [reception, setReception] = useState(false); const [outage, setOutage] = useState(false);
  const [preset, setPreset] = useState<Redemption | null>(null);

  const follow = useCallback(() => { const u = fromUrl(); setTab(u.tab); setCaseId(u.caseId); }, []);
  useEffect(() => { follow(); window.addEventListener('popstate', follow); return () => window.removeEventListener('popstate', follow); }, [follow]);
  useEffect(() => { try { setReception(localStorage.getItem(RECEPTION_KEY) === '1'); } catch { /* default off */ } }, []);
  const go = (t: Tab, c: string | null = null) => {
    const q = new URLSearchParams(); if (t !== 'redeem') q.set('tab', t); if (c) q.set('case', c);
    window.history.pushState(null, '', `${window.location.pathname}${q.size ? `?${q}` : ''}`); follow();
  };

  useEffect(() => {
    if (!token) return;
    let gone = false;
    api.ownerGyms(token).then(list => {
      if (gone) return;
      setGyms(list);
      setGymId(pickGymId(list));
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [token]);
  const pickGym = (id: string) => { setGymId(id); setOutage(false); rememberGymId(id); };

  if (!canRedeemRewards(user)) return <EmptyState title={tx('pr.noAccess.title')} body={tx('pr.noAccess.body')} pageHeading />;
  if (failed) return <EmptyState title={tx('pr.err.interrupted')} pageHeading />;
  if (!gyms) return <div className="p-8"><Spinner /></div>;
  if (!gyms.length) return <EmptyState title={tx('pr.noGyms')} pageHeading />;
  const gym = gyms.find(g => g.id === gymId) ?? gyms[0];

  return (
    <div className={`space-y-5 ${reception ? 'pr-reception' : ''}`} data-testid="pr-page">
      <PageHeader title={tx('pr.title')} description={tx('pr.subtitle')} />
      <div className="flex flex-wrap items-end gap-4">
        {gyms.length > 1 ? <div className="w-full sm:w-72"><Field label={tx('pr.gym.pick')}>
          <Select value={gym.id} onChange={e => pickGym(e.target.value)} data-testid="pr-gym">{gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
        </Field></div> : null}
        <p className="text-sm font-medium" data-testid="pr-gym-active" aria-live="polite">{tx('pr.gym.at', { gym: gym.name })}</p>
        <div className="ms-auto max-w-sm"><Checkbox checked={reception} onChange={e => { setReception(e.target.checked); try { localStorage.setItem(RECEPTION_KEY, e.target.checked ? '1' : '0'); } catch { /* not kept */ } }}
          label={tx('pr.reception')} description={tx('pr.reception.hint')} data-testid="pr-reception" /></div>
      </div>
      {outage && <Alert tone="warning"><span data-testid="pr-outage">{tx('pr.outage')}</span></Alert>}
      {!reception && <Tabs label={tx('pr.sections')} idBase="pr" value={tab} onChange={k => go(k)} items={TABS.map(k => ({ key: k, label: tx(`pr.tab.${k}`) }))} />}
      <TabPanel idBase="pr" tabKey="redeem" active={tab === 'redeem' || reception}>
        <Redeem key={`${user?.id}`} gymId={gym.id} gymName={gym.name} reception={reception} onOutage={setOutage}
          onShowHistory={() => { setReception(false); go('history'); }} onReportMistake={() => { setReception(false); setPreset(null); go('mistake'); }} />
      </TabPanel>
      {!reception && <>
        <TabPanel idBase="pr" tabKey="history" active={tab === 'history'}><History key={gym.id} gymId={gym.id} onCorrect={r => { setPreset(r); go('mistake'); }} /></TabPanel>
        <TabPanel idBase="pr" tabKey="mistake" active={tab === 'mistake'}><Mistake key={gym.id} gymId={gym.id} preset={preset} onViewCase={id => go('corrections', id)} /></TabPanel>
        <TabPanel idBase="pr" tabKey="corrections" active={tab === 'corrections'}><Cases key={gym.id} gymId={gym.id} onlyRequests caseId={caseId} onOpen={id => go('corrections', id)} /></TabPanel>
        <TabPanel idBase="pr" tabKey="cases" active={tab === 'cases'}><Cases key={gym.id} gymId={gym.id} onlyRequests={false} caseId={caseId} onOpen={id => go('cases', id)} /></TabPanel>
      </>}
    </div>
  );
}
