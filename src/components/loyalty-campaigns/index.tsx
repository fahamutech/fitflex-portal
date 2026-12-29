'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, EmptyState, Field, PageHeader, Select, Spinner } from '@/components/shared';
import { api, type Gym } from '@/lib/api';
import { campaignApi, canManageCampaigns, type Settings } from '@/lib/loyalty-campaigns';
import { pickGymId, rememberGymId } from '@/lib/selected-gym';
import { explain, useTx } from './common';
import { Dashboard } from './dashboard';
import { Builder } from './builder';
import { Detail } from './detail';

type View = { kind: 'dashboard' } | { kind: 'new' } | { kind: 'edit'; id: string; field?: string | null } | { kind: 'detail'; id: string };
/** ?g=<gym>&c=<campaign>&edit=1 or ?g=<gym>&new=1 — queries, not paths: the portal is a static export. The gym travels in
 * the link so a notice or a bookmark opens the campaign under its own gym. */
const fromUrl = (): View => {
  const p = new URLSearchParams(window.location.search);
  const c = p.get('c');
  if (p.get('new') === '1') return { kind: 'new' };
  // &f=<field>: opened from a required change (D-R129); the builder opens the step holding that field.
  if (c && p.get('edit') === '1') return { kind: 'edit', id: c, field: p.get('f') };
  if (c) return { kind: 'detail', id: c };
  return { kind: 'dashboard' };
};
const urlOf = (v: View, g: string) => {
  const q = v.kind === 'new' ? 'new=1' : v.kind === 'edit' ? `c=${encodeURIComponent(v.id)}&edit=1${v.field ? `&f=${encodeURIComponent(v.field)}` : ''}` : v.kind === 'detail' ? `c=${encodeURIComponent(v.id)}` : '';
  return g ? `?g=${encodeURIComponent(g)}${q ? `&${q}` : ''}` : q ? `?${q}` : '';
};
/** Why campaigns are not open here, as far as the server says. */
const closedKey = (s: Settings) => s.enablement.state === 'opens_on_approval' ? 'pc.notEnabled.approval' : s.enablement.state === 'turned_off' ? 'pc.notEnabled.off' : 'pc.notEnabled';
const gymInUrl = () => new URLSearchParams(window.location.search).get('g') || '';

/**
 * FitFlex Rewards · M7-2: the partner campaign area. Owners and staff with `loyalty_manage` only (direct URLs included:
 * everyone else gets the no-access state before any campaign request). What each person may do comes from the server's
 * settings answer (`you.capabilities`), never from a guess here.
 */
export function PartnerCampaigns() {
  const { token, user } = useApp(); const tx = useTx();
  const [gyms, setGyms] = useState<Gym[] | null>(null); const [gymId, setGymId] = useState('');
  const [settings, setSettings] = useState<Settings | null>(null); const [failure, setFailure] = useState<{ code: string; message: string } | null>(null);
  const [view, setView] = useState<View>({ kind: 'dashboard' }); const [reload, setReload] = useState(0);
  const allowed = canManageCampaigns(user);

  const follow = useCallback(() => setView(fromUrl()), []);
  useEffect(() => { follow(); window.addEventListener('popstate', follow); return () => window.removeEventListener('popstate', follow); }, [follow]);
  const go = useCallback((v: View, g?: string) => { window.history.pushState(null, '', `${window.location.pathname}${urlOf(v, g ?? gymInUrl())}`); setView(v); window.scrollTo({ top: 0 }); }, []);

  useEffect(() => {
    if (!token || !allowed) return;
    let gone = false;
    api.ownerGyms(token).then(list => {
      if (gone) return;
      const linked = gymInUrl();
      setGyms(list); setGymId(list.some(g => g.id === linked) ? linked : pickGymId(list));
    })
      .catch(e => { if (!gone) setFailure(explain(e, tx)); });
    return () => { gone = true; };
  }, [token, allowed, tx]);
  useEffect(() => {
    if (!token || !gymId) return;
    let gone = false;
    setSettings(null); setFailure(null);
    campaignApi.settings(token, gymId).then(s => { if (!gone) setSettings(s); }).catch(e => { if (!gone) setFailure(explain(e, tx)); });
    return () => { gone = true; };
  }, [token, gymId, reload, tx]);

  if (!allowed) return <EmptyState title={tx('pc.noAccess.title')} body={tx('pc.noAccess.body')} pageHeading />;
  if (failure?.code === 'acl_forbidden') return <EmptyState title={tx('pc.noAccess.title')} body={tx('pc.noAccess.body')} pageHeading />;
  if (failure && !gyms) return <EmptyState title={tx('pc.err.load')} pageHeading action={<Button onClick={() => window.location.reload()}>{tx('pc.retry')}</Button>} />;
  if (!gyms) return <div className="p-8"><Spinner /></div>;
  if (!gyms.length) return <EmptyState title={tx('pc.noGyms')} pageHeading />;
  const gym = gyms.find(g => g.id === gymId) ?? gyms[0];
  const pickGym = (id: string) => { setGymId(id); rememberGymId(id); go({ kind: 'dashboard' }, id); };

  return (
    <div className="space-y-5" data-testid="pc-page">
      {view.kind === 'dashboard' && <PageHeader title={tx('pc.title')} description={tx('pc.subtitle')} />}
      {gyms.length > 1 && view.kind === 'dashboard' ? <div className="w-full sm:w-72"><Field label={tx('pc.gym.pick')}>
        <Select value={gym.id} onChange={e => pickGym(e.target.value)} data-testid="pc-gym">{gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
      </Field></div> : null}
      {failure && gyms ? <Alert tone="error"><span data-testid="pc-error">{failure.message}</span> <Button size="sm" variant="secondary" className="ms-3" onClick={() => setReload(n => n + 1)}>{tx('pc.retry')}</Button></Alert> : null}
      {!settings && !failure ? <div className="p-8"><Spinner /></div> : null}
      {settings && !settings.enablement.enabled
        ? <EmptyState title={tx(`${closedKey(settings)}.title`)} body={tx(`${closedKey(settings)}.body`)} />
        : settings && <>
          {view.kind === 'dashboard' && <Dashboard key={gym.id} gymId={gym.id} settings={settings} onNew={() => go({ kind: 'new' }, gym.id)} onOpen={id => go({ kind: 'detail', id }, gym.id)} />}
          {view.kind === 'new' && <Builder key={`new-${gym.id}`} gymId={gym.id} campaignId={null} settings={settings}
            onBack={() => go({ kind: 'dashboard' })} onSaved={id => window.history.replaceState(null, '', `${window.location.pathname}${urlOf({ kind: 'edit', id }, gym.id)}`)} onDone={id => go({ kind: 'detail', id })} />}
          {view.kind === 'edit' && <Builder key={`edit-${view.id}-${view.field ?? ''}`} gymId={gym.id} campaignId={view.id} settings={settings} focusField={view.field ?? null}
            onBack={() => go({ kind: 'detail', id: view.id })} onSaved={() => undefined} onDone={id => go({ kind: 'detail', id })} />}
          {view.kind === 'detail' && <Detail key={`d-${view.id}`} gymId={gym.id} campaignId={view.id} settings={settings}
            onBack={() => go({ kind: 'dashboard' })} onEdit={field => go({ kind: 'edit', id: view.id, field: field ?? null })} />}
        </>}
    </div>
  );
}
