'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Plus, X } from 'lucide-react';
import { sameSpecialty, specialtyNames } from '@/lib/admin-utils';
import { API_BASE, ApiError } from '@/lib/api';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey, messages } from '@/lib/i18n';
import { fileToPhoto, PHOTO_SHARED_MAX_BYTES } from '@/lib/photo-data-uri';
import { trainerApi, type TrainerMe } from '@/lib/trainer';
import { errorCode, fmt } from '@/lib/vendor';
import { Alert, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, PageHeader, Select, Spinner, Textarea } from '@/components/shared';
import { useApp } from '../../providers';

const MAX_PHOTOS = 8;
// One request body is limited to 2 MB by default (BFAST_BODY_LIMIT): new photos sent inline must fit with room to spare.
const BODY_PHOTO_CHARS = 2_000_000;
const WHOLE = /^[0-9]+$/;
type Draft = { name: string; nickname: string; phone: string; bio: string; rate: string; currency: 'TZS' | 'USD'; specialties: string[]; images: string[]; instagram: string; facebook: string; twitter: string };
const photoSrc = (v: string) => (v.startsWith('/') ? `${API_BASE}${v}` : v);
const str = (v: unknown) => (v == null ? '' : String(v));

function draftOf(me: TrainerMe): Draft {
  const social = (me.socialLinks ?? {}) as Record<string, unknown>;
  const images = (me.images?.length ? me.images : me.photoUrl ? [me.photoUrl] : []).filter((i): i is string => typeof i === 'string' && !!i);
  return {
    // The trainer's own name; `displayName` is what clients see (the nickname when there is one).
    name: str(me.fullName || me.displayName), nickname: str(me.nickname), phone: str(me.phone), bio: str(me.bio), rate: str(me.hourlyRateTzs ?? ''),
    currency: me.sessionRateCurrency === 'USD' ? 'USD' : 'TZS', specialties: [...(me.specialties ?? [])], images,
    instagram: str(social.instagram), facebook: str(social.facebook), twitter: str(social.twitter),
  };
}

/**
 * A trainer's professional profile (the app's "Edit profile"): name, nickname, number, about, session rate,
 * specialties, photos and social media. Weekly hours have their own page and are not sent from here.
 * Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerProfilePage() {
  const { token, t } = useApp();
  const [me, setMe] = useState<TrainerMe | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { const next = await trainerApi.me(token); setMe(next); setDraft(draftOf(next)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (TRAINER_PORTAL) trainerApi.specialties().then(r => setOptions(Array.isArray(r) ? r.filter(s => typeof s === 'string') : [])).catch(() => setOptions([])); }, []);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!draft || !me) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const set = (patch: Partial<Draft>, clear?: string) => {
    setDraft(d => (d ? { ...d, ...patch } : d)); setFormError(null); setNotice(null);
    if (clear) setErrors(e => { const n = { ...e }; delete n[clear]; return n; });
  };
  // The trainer's own specialties stay offered even when they are no longer on the list. The app stores codes
  // ("weight_training"), the list has names ("Weight Training"): the same specialty is offered once.
  const allSpecialties = [...options, ...draft.specialties].filter((s, i, all) => all.findIndex(x => sameSpecialty(x, s)) === i);

  async function addPhoto(f: File | undefined) {
    if (!f || !draft) return;
    setPhotoError(null);
    const out = await fileToPhoto(f, PHOTO_SHARED_MAX_BYTES);
    if ('problem' in out) { setPhotoError(t(out.problem === 'tooBig' ? 'vw.profile.photoTooBig' : 'vw.profile.photoBad')); return; }
    set({ images: [...draft.images, out.src] }, 'photos');
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token || !draft || busy) return;
    const errs: Record<string, string> = {};
    if (!draft.name.trim()) errs.name = t('tr.profile.err.name');
    const nick = draft.nickname.trim();
    if (nick && (nick.length < 2 || nick.length > 30)) errs.nickname = t('tr.profile.err.nickname');
    if (draft.rate.trim() !== '' && !WHOLE.test(draft.rate.trim())) errs.rate = t('tr.profile.err.rate');
    // A trainer's own profile always keeps at least one photo (as in the app).
    if (draft.images.length === 0) errs.photos = t('tr.profile.photoRequired');
    setErrors(errs);
    if (Object.keys(errs).length) { setFormError(t('tr.profile.fix')); return; }
    if (draft.images.filter(i => i.startsWith('data:')).reduce((n, i) => n + i.length, 0) > BODY_PHOTO_CHARS) { setFormError(t('tr.profile.err.tooLarge')); return; }

    const body = {
      displayName: draft.name.trim(), nickname: nick, phone: draft.phone.trim(), specialties: draft.specialties,
      hourlyRateTzs: draft.rate.trim() === '' ? 0 : Number(draft.rate.trim()), sessionRateCurrency: draft.currency, bio: draft.bio.trim(),
      images: draft.images, photoUrl: draft.images[0] ?? '',
      socialLinks: { instagram: draft.instagram.trim(), facebook: draft.facebook.trim(), twitter: draft.twitter.trim() },
    };
    setBusy(true); setFormError(null); setNotice(null);
    try {
      const res = await trainerApi.update(token, body);
      const saved = ('trainer' in res ? res.trainer : res) as TrainerMe;
      setMe(saved); setDraft(draftOf(saved));
      setNotice({ tone: 'success', text: t('tr.profile.saved') });
      // The sign-in account keeps the same name and number; the profile is already saved, so a failure here is not shown.
      trainerApi.syncAccount(token, { displayName: body.displayName, ...(body.phone ? { phone: body.phone } : {}) }).catch(() => {});
    } catch (err) {
      if (err instanceof ApiError) {
        const key = `tr.profile.err.${errorCode(err)}`;
        setFormError(err.status === 413 ? t('tr.profile.err.tooLarge') : key in messages.en ? t(key as MessageKey) : t('tr.err.generic'));
      } else { setNotice({ tone: 'warning', text: t('tr.profile.unsure') }); await load(); }
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-6" data-testid="tr-profile">
      <PageHeader title={t('tr.profile.title')} description={t('tr.profile.subtitle')} />
      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label={t('tr.profile.name')} required error={errors.name}><Input value={draft.name} onChange={e => set({ name: e.target.value }, 'name')} data-testid="tr-name" /></Field>
          <Field label={t('tr.profile.nickname')} hint={t('tr.profile.nicknameHint')} error={errors.nickname}><Input value={draft.nickname} maxLength={30} onChange={e => set({ nickname: e.target.value }, 'nickname')} data-testid="tr-nickname" /></Field>
          <Field label={t('tr.profile.phone')}><Input type="tel" value={draft.phone} onChange={e => set({ phone: e.target.value })} data-testid="tr-phone" /></Field>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <Field label={t('tr.profile.rate')} error={errors.rate}><Input inputMode="numeric" autoComplete="off" value={draft.rate} onChange={e => set({ rate: e.target.value }, 'rate')} data-testid="tr-rate-input" /></Field>
            <Field label={t('tr.profile.currency')}><Select value={draft.currency} onChange={e => set({ currency: e.target.value as 'TZS' | 'USD' })} data-testid="tr-currency"><option value="TZS">TSh</option><option value="USD">USD</option></Select></Field>
          </div>
          <div className="sm:col-span-2"><Field label={t('tr.profile.bio')}><Textarea value={draft.bio} onChange={e => set({ bio: e.target.value })} data-testid="tr-bio" /></Field></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('tr.profile.specialties')}</h2></CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="tr-specialties">
            {allSpecialties.map(s => (
              <label key={s} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={draft.specialties.some(x => sameSpecialty(x, s))} data-testid={`tr-specialty-${s}`}
                onChange={e => set({ specialties: e.target.checked ? [...draft.specialties, s] : draft.specialties.filter(x => !sameSpecialty(x, s)) })} />{specialtyNames([s])[0]}</label>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><h2 className="font-semibold">{t('tr.profile.photos')}</h2><p className="text-sm text-[var(--color-fg-quaternary)]">{fmt(t('tr.profile.photosHint'), { n: MAX_PHOTOS })}</p></div></CardHeader>
        <CardContent className="space-y-3">
          <ul className="flex flex-wrap gap-3" data-testid="tr-photos">
            {draft.images.map((src, i) => (
              <li key={`${i}:${src.slice(-24)}`} className="relative h-28 w-28 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-secondary)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoSrc(src)} alt={fmt(t('tr.profile.photoAlt'), { n: i + 1 })} className="h-full w-full object-cover" data-testid={`tr-photo-${i}`} />
                <button type="button" className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow" aria-label={fmt(t('tr.profile.photoRemove'), { n: i + 1 })} onClick={() => set({ images: draft.images.filter((_, j) => j !== i) })} data-testid={`tr-photo-remove-${i}`}><X className="h-4 w-4" aria-hidden="true" /></button>
                {i > 0 && <button type="button" className="absolute left-1 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow" aria-label={fmt(t('tr.profile.photoFirst'), { n: i + 1 })} onClick={() => set({ images: [src, ...draft.images.filter((_, j) => j !== i)] })} data-testid={`tr-photo-first-${i}`}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="tr-photo-file" onChange={e => { void addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          {draft.images.length < MAX_PHOTOS && <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => file.current?.click()} data-testid="tr-photo-add"><Plus className="h-4 w-4" aria-hidden="true" />{t('tr.profile.photoAdd')}</Button>}
          {(photoError || errors.photos) && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-photo-error">{photoError || errors.photos}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('tr.profile.social')}</h2></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field label={t('tr.profile.instagram')}><Input value={draft.instagram} onChange={e => set({ instagram: e.target.value })} data-testid="tr-instagram" /></Field>
          <Field label={t('tr.profile.facebook')}><Input value={draft.facebook} onChange={e => set({ facebook: e.target.value })} data-testid="tr-facebook" /></Field>
          <Field label={t('tr.profile.twitter')}><Input value={draft.twitter} onChange={e => set({ twitter: e.target.value })} data-testid="tr-twitter" /></Field>
        </CardContent>
      </Card>

      {formError && <div data-testid="tr-error"><Alert tone="error">{formError}</Alert></div>}
      {notice && <div role="status" data-testid="tr-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <Button type="submit" size="lg" loading={busy} data-testid="tr-profile-save">{t('tr.profile.save')}</Button>
    </form>
  );
}
