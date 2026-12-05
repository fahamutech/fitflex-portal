'use client';
import { useEffect, useState } from 'react';
import { api, type Gym } from '@/lib/api';
import { PARTNER_OWN_MEDIA } from '@/lib/flags';
import { EmptyState, PageHeader, Spinner } from '@/components/shared';
import { PartnerOwnMedia } from '@/components/partner-own-media';
import { useApp } from '../../providers';

/** Gym owner and gym staff: the gym's home photo and logo (the app's page). Who may change them is the server's call. Flag NEXT_PUBLIC_PARTNER_OWN_MEDIA. */
export default function OwnerBrandMediaPage() {
  const { token, t } = useApp();
  const [gyms, setGyms] = useState<Gym[] | null>(null);
  const [gymId, setGymId] = useState('');
  useEffect(() => {
    if (!PARTNER_OWN_MEDIA || !token) return;
    // A link from a notification may name the gym; anything that is not one of this person's gyms is ignored.
    const asked = new URLSearchParams(window.location.search).get('gymId');
    api.ownerGyms(token).then(list => { setGyms(list); setGymId(current => current || (list.some(g => g.id === asked) ? asked! : list[0]?.id) || ''); }).catch(() => setGyms([]));
  }, [token]);
  if (!PARTNER_OWN_MEDIA) return <EmptyState title={t('pom.off.title')} body={t('pom.off.body')} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pom.title')} description={t('pom.subtitle')}
        actions={gyms && gyms.length > 1 ? (
          <label className="flex items-center gap-2 text-sm">{t('pom.gym')}
            <select className="ui-input" value={gymId} onChange={e => setGymId(e.target.value)} data-testid="pom-gym-select">{gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          </label>
        ) : undefined} />
      {gyms == null ? <Spinner className="h-6 w-6" /> : !gymId ? <EmptyState title={t('ownerManage.empty')} /> : <PartnerOwnMedia gymId={gymId} />}
    </div>
  );
}
