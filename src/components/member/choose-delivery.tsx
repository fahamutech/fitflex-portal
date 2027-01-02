'use client';
// Where a paid order goes, chosen again (GYM_PARCELS; POST /me/shop-orders/:id/delivery): the gym has not agreed to hold it,
// or said no. Another gym, or a home address. The price and the payment stay as they are.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useApp } from '../../../app/providers';
import { MemberApiError, memberApi, type PickupGym } from '@/lib/member-api';
import type { MessageKey } from '@/lib/i18n';
import { ghostBtn, input, muted, primaryBtn } from './member-frame';

const KNOWN = ['gym_no_parcels', 'order_cancelled', 'delivery_settled'];
const SHOWN = 30;

export function ChooseDelivery({ orderId, currentGymId, onDone, onCancel }: { orderId: string; currentGymId: string | null; onDone: () => void; onCancel: () => void }) {
  const { t } = useApp();
  const [home, setHome] = useState(false); const [gyms, setGyms] = useState<PickupGym[] | null>(null); const [find, setFind] = useState('');
  const [gymId, setGymId] = useState(''); const [address, setAddress] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => { memberApi.pickupGyms().then(setGyms).catch(() => { setGyms([]); setError('parcel.err.offline'); }); }, []);
  const list = useMemo(() => {
    const q = find.trim().toLowerCase();
    return (gyms ?? []).filter(g => g.id !== currentGymId && `${g.name} ${g.location ?? ''}`.toLowerCase().includes(q)).slice(0, SHOWN);
  }, [gyms, find, currentGymId]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (home ? !address.trim() : !gymId) { setError(home ? 'parcel.choose.needAddress' : 'parcel.choose.needGym'); return; }
    setBusy(true); setError(null);
    try {
      await memberApi.changeDelivery(orderId, home ? { deliveryMethod: 'home_delivery', deliveryAddress: address.trim() } : { deliveryMethod: 'gym_pickup', pickupGymId: gymId });
      onDone();
    } catch (err) {
      const code = err instanceof MemberApiError ? String(err.body?.error ?? '') : '';
      setError(KNOWN.includes(code) ? `parcel.choose.err.${code}` as MessageKey : 'parcel.err.failed'); setBusy(false);
    }
  }
  const radio = 'h-5 w-5 accent-[#c8f04a]';
  return (
    <form onSubmit={send} className="mt-3 flex flex-col gap-4" data-testid="choose-delivery">
      <fieldset className="flex flex-wrap gap-x-6">
        <legend className="mb-1 font-semibold">{t('parcel.choose.title')}</legend>
        {[false, true].map(h => (
          <label key={String(h)} className="flex min-h-11 items-center gap-2"><input type="radio" name="choose-where" className={radio} checked={home === h} onChange={() => { setHome(h); setError(null); }} data-testid={h ? 'choose-home' : 'choose-gym'} />{t(h ? 'parcel.choose.home' : 'parcel.choose.gym')}</label>
        ))}
      </fieldset>
      {home ? (
        <label className="flex flex-col gap-1.5 text-sm">{t('parcel.choose.address')}<input className={input} value={address} maxLength={300} autoComplete="street-address" onChange={e => setAddress(e.target.value)} data-testid="choose-address" /></label>
      ) : <>
        <label className="flex flex-col gap-1.5 text-sm">{t('parcel.choose.find')}<input className={input} value={find} type="search" onChange={e => setFind(e.target.value)} data-testid="choose-find" /></label>
        <div role="radiogroup" aria-label={t('parcel.choose.gym')} className="flex max-h-80 flex-col overflow-y-auto">
          {gyms && list.length === 0 && <p className={`text-sm ${muted}`}>{t('parcel.choose.none')}</p>}
          {list.map(g => (
            <label key={g.id} className={`flex min-h-12 items-center gap-3 py-1.5 ${g.parcels === 'no' ? 'opacity-60' : ''}`}>
              <input type="radio" name="choose-gym-id" className={radio} disabled={g.parcels === 'no'} checked={gymId === g.id} onChange={() => { setGymId(g.id); setError(null); }} data-testid={`choose-gym-${g.id}`} />
              <span className="flex flex-col"><strong>{g.name}</strong><span className={`text-sm ${muted}`}>{g.location ? `${g.location} · ` : ''}{t(`parcel.choose.${g.parcels}`)}</span></span>
            </label>
          ))}
        </div>
      </>}
      {error && <p role="alert" className="text-sm font-semibold text-[#ffb4a2]" data-testid="choose-error">{t(error)}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={primaryBtn} disabled={busy} data-testid="choose-save">{t('parcel.choose.save')}</button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={onCancel}>{t('parcel.choose.keep')}</button>
      </div>
    </form>
  );
}
