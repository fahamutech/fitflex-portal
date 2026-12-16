'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { CircleCheck, LocateFixed } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, Checkbox, Field, Input, PageHeader, Select, SkeletonCard, Textarea } from '@/components/shared';
import { Area, Listing, Match, directoryApi, errorBody, errorCode, errorKey } from '@/lib/gym-directory';
import { FoundDialog, OwnerWords, OwnerWordsFields, noOwnerWords, ownerBody, ownerWordsReady, useText } from './parts';
import { AreaFields, NO_PLACE, Place } from './area-fields';
import { NO_WORDS, PhotoPicker, PhotoWords, PhotoWordsFields, wordsReady } from './photos';
import { clearDraft, readDraft, writeDraft } from '@/lib/gym-directory-draft';

const LocationPicker = dynamic(() => import('@/components/location-picker').then(m => ({ default: m.LocationPicker })), { ssr: false, loading: () => <SkeletonCard /> });
/** Kept in English on the record: it is staff information, the same for everyone who reads it. */
const SOURCES = { visit: 'Visited the gym', phone: 'Phone call with the gym', own_page: "The gym's own website or page", sign: 'Sign or advert', other: '' } as const;
type Source = keyof typeof SOURCES;
type Where = { lat: number; lng: number; metres: number | null };
const EMPTY = { name: '', place: NO_PLACE as Place, neighbourhood: '', source: '' as Source | '', sourceOther: '', location: '', phone: '', notes: '', checked: false };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

/**
 * A basic listing from a phone, standing at the gym: four facts, then whatever is at hand. Always a draft, never shown and
 * with nothing to sell. The listing is saved first and the photo after it, so a weak signal costs the photo at most.
 */
export function QuickAdd({ areas, onOpen, onBack, onChanged }: { areas: Area[]; onOpen: (id: string) => void; onBack: () => void; onChanged: () => void }) {
  const { token, user } = useApp(); const tx = useText(); const userId = user?.id ?? null;
  const [f, setF] = useState(EMPTY); const [at, setAt] = useState<Where | null>(null); const [map, setMap] = useState(false); const [finding, setFinding] = useState(false); const [gps, setGps] = useState<string | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null); const [words, setWords] = useState<PhotoWords>(NO_WORDS); const [asked, setAsked] = useState(false); const [owner, setOwner] = useState<OwnerWords>(noOwnerWords);
  const [errors, setErrors] = useState<Record<string, string>>({}); const [error, setError] = useState<string | null>(null); const [tried, setTried] = useState(false); const [busy, setBusy] = useState<'save' | 'photo' | null>(null); const [found, setFound] = useState<Match[] | null>(null);
  const [saved, setSaved] = useState<Listing | null>(null); const [photoError, setPhotoError] = useState<string | null>(null); const [photoDone, setPhotoDone] = useState(false);
  // One id for this gym: sending it again after a lost connection, or tapping twice, gives back the same listing.
  const requestId = useRef(newId()); const sending = useRef(false); const photoTries = useRef(0); const form = useRef<HTMLFormElement>(null); const done = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<typeof EMPTY>) => setF(x => ({ ...x, ...patch }));
  // Draft recovery (gym-directory-draft.ts): an unsent form comes back after a refresh or a closed tab. Photos, the owner's
  // answer, notes and the phone number are never kept on the device. The request id comes back with it, so saving again can
  // only ever give the same listing.
  const [restored, setRestored] = useState<string | null>(null); const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current || !userId) return;
    loaded.current = true;
    const d = readDraft(userId); if (!d) return;
    setF(x => ({ ...x, name: d.name, place: d.place, neighbourhood: d.neighbourhood, source: (d.source in SOURCES ? d.source : '') as Source | '', sourceOther: d.sourceOther, location: d.location, checked: d.checked }));
    setAt(d.at); requestId.current = d.requestId; setRestored(d.savedAt);
  }, [userId]);
  useEffect(() => {
    if (!userId || !loaded.current || saved) return undefined;
    const kept = { name: f.name, place: f.place, neighbourhood: f.neighbourhood, source: f.source, sourceOther: f.sourceOther, location: f.location, checked: f.checked };
    const empty = JSON.stringify(kept) === JSON.stringify({ name: '', place: NO_PLACE, neighbourhood: '', source: '', sourceOther: '', location: '', checked: false }) && !at;
    const id = setTimeout(() => { if (empty) clearDraft(userId); else writeDraft({ userId, requestId: requestId.current, ...kept, at }); }, 400);
    return () => clearTimeout(id);
  }, [userId, f, at, saved]);
  function discard() {
    clearDraft(userId); setRestored(null);
    setF(EMPTY); setAt(null); setMap(false); setGps(null); setErrors({}); setError(null); setTried(false); requestId.current = newId();
  }
  const dirty = !saved && (JSON.stringify(f) !== JSON.stringify(EMPTY) || !!photo || !!at);
  useEffect(() => {
    if (!dirty && !(saved && photo && !photoDone)) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saved, photo, photoDone]);
  useEffect(() => { if (saved) { window.scrollTo(0, 0); done.current?.focus(); } }, [saved]);
  const leave = (go: () => void) => { if (!dirty || window.confirm(tx('gd.unsaved'))) go(); };
  const showFirstError = () => setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);

  function locate() {
    setGps(null);
    if (!('geolocation' in navigator)) { setGps('gd.gps.unavailable'); setMap(true); return; }
    setFinding(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setFinding(false); setAt({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)), metres: Math.round(p.coords.accuracy) }); },
      // Refused, no signal or too slow: the map and the address do the same job.
      (e) => { setFinding(false); setGps(e.code === 1 ? 'gd.gps.denied' : e.code === 3 ? 'gd.gps.slow' : 'gd.gps.unavailable'); setMap(true); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 },
    );
  }
  async function sendPhoto(l: Listing) {
    setBusy('photo'); setPhotoError(null);
    try {
      await directoryApi.addPhoto(token!, l.id, { file: photo!, description: words.description, permission: words.permission, permissionNote: words.note }, l.photos.map(p => p.id), photoTries.current++ > 0);
      setPhotoDone(true); onChanged();
    } catch (e) { setPhotoError(tx(errorKey(e))); } finally { setBusy(null); }
  }
  async function save(notDuplicateOf: string[] = []) {
    if (!token || sending.current) return;
    sending.current = true; setBusy('save'); setError(null); setErrors({});
    const text = { name: f.name, ...f.place, neighbourhood: f.neighbourhood, location: f.location, publicPhone: f.phone, internalNotes: f.notes, infoSource: f.source === 'other' ? f.sourceOther : SOURCES[f.source as Source] };
    try {
      const l = await directoryApi.create(token, {
        quick: true, requestId: requestId.current, ...Object.fromEntries(Object.entries(text).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)), ...(at ? { coordinates: { lat: at.lat, lng: at.lng } } : {}),
        ...(f.checked ? { checkedToday: true } : {}), ...(asked ? { permission: ownerBody(owner) } : {}), ...(notDuplicateOf.length ? { notDuplicateOf } : {}),
      });
      clearDraft(userId); setRestored(null); setFound(null); setSaved(l); onChanged();
      if (photo) await sendPhoto(l);
    } catch (e) {
      const body = errorBody(e) as { field?: string; reason?: string; matches?: Match[] };
      if (errorCode(e) === 'possible_duplicate') { setFound(body.matches ?? []); return; }
      setFound(null);
      if (errorCode(e) === 'invalid_field' && body.field) {
        setErrors({ [body.field]: tx(['required', 'too_long', 'retired_area'].includes(body.reason ?? '') ? `gd.err.field.${body.reason}` : ['publicPhone', 'coordinates'].includes(body.field) ? `gd.err.field.${body.field}` : 'gd.err.field') }); setError(tx('gd.err.form')); showFirstError();
      } else setError(tx(errorKey(e)));
    } finally { sending.current = false; setBusy(b => (b === 'save' ? null : b)); }
  }
  function submit(e: FormEvent) {
    e.preventDefault(); setTried(true);
    const missing: Record<string, string> = {}; const need = tx('gd.err.field.required');
    if (!f.name.trim()) missing.name = need;
    if (!f.place.adminRegionId) missing.adminRegionId = need;
    if (!f.neighbourhood.trim()) missing.neighbourhood = need;
    if (!f.source) missing.infoSource = need;
    if (f.source === 'other' && !f.sourceOther.trim()) missing.sourceOther = need;
    setErrors(missing);
    if (Object.keys(missing).length || (photo && !wordsReady(words)) || (asked && !ownerWordsReady(owner))) { setError(tx('gd.err.form')); showFirstError(); return; }
    save();
  }
  function another() {
    // The same area and source are likely for the next gym on the street. Nothing else is carried over.
    setF({ ...EMPTY, place: f.place, neighbourhood: f.neighbourhood, source: f.source, sourceOther: f.sourceOther }); setAt(null); setMap(false); setGps(null); setPhoto(null); setWords(NO_WORDS); setAsked(false); setOwner(noOwnerWords());
    setErrors({}); setError(null); setTried(false); setSaved(null); setPhotoError(null); setPhotoDone(false); requestId.current = newId(); photoTries.current = 0; window.scrollTo(0, 0);
  }

  const back = <button type="button" className="text-sm font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => leave(onBack)}>{tx('gd.back')}</button>;
  if (saved) {
    return (
      <div className="relative mx-auto max-w-xl space-y-4" data-testid="gd-quick-done">
        <Card className="space-y-4 p-5">
          <div ref={done} tabIndex={-1} className="flex items-start gap-3 outline-none"><CircleCheck className="mt-1 h-6 w-6 shrink-0 text-[var(--color-success-700)]" aria-hidden="true" /><div className="min-w-0"><h1 className="text-xl font-semibold [overflow-wrap:anywhere]">{tx('gd.quick.done', { name: saved.name })}</h1><p className="text-sm">{tx('gd.quick.done.body')}</p></div></div>
          {photo && <div role="status" className="text-sm">{busy === 'photo' ? tx('gd.quick.photo.sending') : photoDone ? tx('gd.quick.photo.done') : ''}</div>}
          {photoError && <Alert tone="warning"><div className="font-semibold">{tx('gd.quick.photo.failed')}</div><div className="font-normal">{photoError}</div><Button type="button" size="sm" variant="secondary" className="mt-2" loading={busy === 'photo'} onClick={() => sendPhoto(saved)} data-testid="gd-quick-photo-retry">{tx('gd.quick.photo.retry')}</Button></Alert>}
          <div className="flex flex-col gap-2 sm:flex-row"><Button type="button" onClick={another} disabled={busy === 'photo'} data-testid="gd-quick-another">{tx('gd.quick.another')}</Button><Button type="button" variant="secondary" disabled={busy === 'photo'} onClick={() => onOpen(saved.id)} data-testid="gd-quick-complete">{tx('gd.quick.complete')}</Button><Button type="button" variant="secondary" disabled={busy === 'photo'} onClick={onBack}>{tx('gd.quick.list')}</Button></div>
        </Card>
      </div>);
  }
  return (
    <div className="relative mx-auto max-w-xl space-y-4" data-testid="gd-quick">
      {back}
      <PageHeader title={tx('gd.quick')} description={tx('gd.quick.subtitle')} />
      {error && <Alert tone="error">{error}</Alert>}
      {restored && <div data-testid="gd-q-restored"><Alert tone="info"><div>{tx('gd.quick.draft.restored', { when: new Date(restored).toLocaleString(undefined, { timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'short' }) })}</div>
        <div className="mt-1 font-normal">{tx('gd.quick.draft.notKept')}</div>
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => { if (window.confirm(tx('gd.quick.draft.discard.confirm'))) discard(); }} data-testid="gd-q-discard">{tx('gd.quick.draft.discard')}</Button></Alert></div>}
      <form ref={form} onSubmit={submit} noValidate className="space-y-4">
        <Card className="space-y-4 p-5">
          <Field label={tx('gd.f.name')} required error={errors.name}><Input value={f.name} maxLength={160} autoComplete="off" onChange={e => set({ name: e.target.value })} data-testid="gd-q-name" /></Field>
          <AreaFields areas={areas} value={f.place} regionRequired errors={errors} onChange={place => set({ place })} testId="gd-q" />
          <Field label={tx('gd.quick.area')} required error={errors.neighbourhood}><Input value={f.neighbourhood} maxLength={120} autoComplete="off" onChange={e => set({ neighbourhood: e.target.value })} data-testid="gd-q-area" /></Field>
          <Field label={tx('gd.source')} required error={errors.infoSource}><Select value={f.source} onChange={e => set({ source: e.target.value as Source | '' })} data-testid="gd-q-source"><option value="">{tx('gd.choose')}</option>{(Object.keys(SOURCES) as Source[]).map(s => <option key={s} value={s}>{tx(`gd.quick.source.${s}`)}</option>)}</Select></Field>
          {f.source === 'other' && <Field label={tx('gd.quick.source.say')} required error={errors.sourceOther}><Input value={f.sourceOther} maxLength={300} onChange={e => set({ sourceOther: e.target.value })} data-testid="gd-q-source-other" /></Field>}
        </Card>
        <Card className="space-y-3 p-5">
          <div><h2 className="text-lg font-semibold">{tx('gd.quick.where')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.quick.where.hint')}</p></div>
          <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" loading={finding} onClick={locate} data-testid="gd-q-gps"><LocateFixed className="h-4 w-4" aria-hidden="true" />{tx('gd.gps.use')}</Button>
            <Button type="button" variant="secondary" aria-expanded={map} onClick={() => setMap(m => !m)} data-testid="gd-q-map">{tx(map ? 'gd.pin.hide' : 'gd.pin.place')}</Button>
            {at && <Button type="button" variant="secondary" onClick={() => setAt(null)}>{tx('gd.pin.clear')}</Button>}</div>
          <div role="status" data-testid="gd-q-where" className="text-sm empty:hidden">{at ? `${at.metres === null ? tx('gd.gps.placed') : tx('gd.gps.found', { m: at.metres })}${at.metres !== null && at.metres > 100 ? ` ${tx('gd.gps.rough')}` : ''}` : ''}</div>
          {gps && !at && <Alert tone="warning">{tx(gps)}</Alert>}
          {map && <LocationPicker startEmpty lat={at?.lat ?? null} lng={at?.lng ?? null} onChange={(lat, lng) => setAt({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), metres: null })} />}
          <Field label={tx('gd.f.location')} error={errors.location}><Input value={f.location} maxLength={240} autoComplete="off" onChange={e => set({ location: e.target.value })} data-testid="gd-q-location" /></Field>
        </Card>
        <Card className="space-y-4 p-5">
          <h2 className="text-lg font-semibold">{tx('gd.quick.more')}</h2>
          <Field label={tx('gd.quick.phone')} hint={tx('gd.contact.hint')} error={errors.publicPhone}><Input type="tel" inputMode="tel" autoComplete="off" value={f.phone} onChange={e => set({ phone: e.target.value })} data-testid="gd-q-phone" /></Field>
          <PhotoPicker optional photo={photo} onPhoto={setPhoto} />
          {photo && <PhotoWordsFields value={words} onChange={setWords} tried={tried} />}
          <Field label={tx('gd.notes')} hint={tx('gd.notes.hint')}><Textarea rows={2} maxLength={2000} value={f.notes} onChange={e => set({ notes: e.target.value })} data-testid="gd-q-notes" /></Field>
          <Checkbox label={tx('gd.quick.asked')} checked={asked} onChange={e => setAsked(e.target.checked)} data-testid="gd-q-asked" />
          {asked && <div className="space-y-4 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4"><p className="text-sm">{tx('gd.own.about')}</p><OwnerWordsFields value={owner} onChange={setOwner} tried={tried} choices={['granted', 'declined']} /></div>}
          <Checkbox label={tx('gd.new.checked')} checked={f.checked} onChange={e => set({ checked: e.target.checked })} data-testid="gd-q-checked" />
        </Card>
        <Button type="submit" className="w-full" size="lg" loading={busy === 'save'} data-testid="gd-q-save">{tx('gd.quick.save')}</Button>
      </form>
      {found && <FoundDialog matches={found} busy={busy === 'save'} onClose={() => setFound(null)} onSave={() => save(found.map(m => m.id))} onOpen={m => leave(() => { setFound(null); onOpen(m.id); })} />}
    </div>
  );
}
