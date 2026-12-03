'use client';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, API_BASE, ApiError, type GeoArea, type VendorShopProfile } from '@/lib/api';
import { VENDOR_WORKSPACE } from '@/lib/flags';
import { MessageKey, messages } from '@/lib/i18n';
import { categoryLabel, errorBody, errorCode, fmt, type Category } from '@/lib/vendor';
import { indexAreas, localiseAreas, regionOf, usableAreas } from '@/lib/vendor-areas';
import { Alert, Badge, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, PageHeader, Spinner, Textarea } from '@/components/shared';
import { VendorAreaPicker } from '@/components/vendor-area-picker';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

// The server stores a photo as a data URI of at most 1.4 MB decoded and 2048 px a side (media-src.mjs); the apps
// and the portal send at most 1280 px.
const PHOTO_MAX_SIDE = 1280;
const PHOTO_MAX_BYTES = 1_400_000;
const TEXT_FIELDS = ['businessName', 'description', 'contactNumber', 'email', 'address'] as const;
type TextField = (typeof TEXT_FIELDS)[number];
type Draft = Record<TextField, string> & { hours: string; payout: string; categories: string[]; logo: string | null; banner: string | null; cityId: string | null; deliveryAreaIds: string[] };

/** A stored value as the app's form shows it: lists and objects joined with ", ". */
function asText(raw: unknown): string {
  if (Array.isArray(raw)) return raw.join(', ');
  if (raw && typeof raw === 'object') return Object.values(raw as Record<string, unknown>).filter(v => v != null).join(', ');
  return raw == null ? '' : String(raw);
}
/** A stored photo as the browser can show it: a data URI as is, our storage path under the API host. */
const photoSrc = (value: string | null) => (value && value.startsWith('/') ? `${API_BASE}${value}` : value);

function draftOf(p: VendorShopProfile): Draft {
  return {
    businessName: asText(p.businessName), description: asText(p.description), contactNumber: asText(p.contactNumber), email: asText(p.email), address: asText(p.address),
    hours: asText(p.businessHours), payout: asText(p.settlementAccount), categories: Array.isArray(p.productCategories) ? p.productCategories.filter(k => typeof k === 'string') : [],
    logo: typeof p.logo === 'string' && p.logo ? p.logo : null, banner: typeof p.banner === 'string' && p.banner ? p.banner : null,
    cityId: typeof p.cityId === 'string' ? p.cityId : null, deliveryAreaIds: Array.isArray(p.deliveryAreaIds) ? p.deliveryAreaIds : [],
  };
}

/** A picked file as a JPEG data URI no larger than the server accepts, or a reason it cannot be used. */
async function fileToPhoto(file: File): Promise<{ src: string } | { problem: 'bad' | 'tooBig' }> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return { problem: 'bad' };
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el); el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    for (const side of [PHOTO_MAX_SIDE, 960, 640]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return { problem: 'bad' };
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); // a transparent PNG gets a white ground
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL('image/jpeg', 0.85);
      const bytes = Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4);
      if (src.startsWith('data:image/jpeg;base64,') && bytes <= PHOTO_MAX_BYTES) return { src };
    }
    return { problem: 'tooBig' };
  } catch {
    return { problem: 'bad' };
  } finally { URL.revokeObjectURL(url); }
}

/**
 * The shop's public profile (the app's "Edit profile" form): details, logo and banner, what and where it sells, the
 * payout account text, and publish. Every active staff member may read it; only the business owner saves.
 * Flag NEXT_PUBLIC_VENDOR_WORKSPACE.
 */
export default function VendorProfilePage() {
  const { token, user, locale, t } = useApp();
  const vendor = useVendor();
  const ready = VENDOR_WORKSPACE && !!token && vendor.status === 'ready';
  const isOwner = user?.userType === 'vendor';
  // "Where you sell" only while the server has shop areas on (as the app: tools.merch.shopAreas).
  const areasOn = (vendor.me?.tools?.merch as { shopAreas?: unknown } | undefined)?.shopAreas === true;

  const [stored, setStored] = useState<VendorShopProfile | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [rawAreas, setRawAreas] = useState<GeoArea[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [photoError, setPhotoError] = useState<{ logo?: string; banner?: string }>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);

  const areas = useMemo(() => usableAreas(localiseAreas(rawAreas ?? [], locale)), [rawAreas, locale]);
  const areasById = useMemo(() => indexAreas(areas), [areas]);
  // "Based in" is a city or a district; "Delivers to" may be any level (the country = everywhere).
  const basedInAreas = useMemo(() => areas, [areas]);

  const load = useCallback(async () => {
    if (!ready || !token) return;
    setFailed(false);
    try {
      const p = (await api.vendorShopProfile(token)) ?? {};
      setStored(p); setDraft(draftOf(p));
    } catch (err) { if (!vendor.handleError(err)) setFailed(true); }
  }, [ready, token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (ready) api.shopCategories().then(r => setCategories(Array.isArray(r?.categories) ? r.categories : [])).catch(() => setCategories([])); }, [ready]);
  useEffect(() => {
    if (!ready || !token || !areasOn) return;
    api.shopAreas(token).then(r => setRawAreas(r.areas ?? [])).catch(() => setRawAreas(null));
  }, [ready, token, areasOn]);

  const set = (patch: Partial<Draft>) => { setDraft(d => (d ? { ...d, ...patch } : d)); setError(null); };

  async function pick(kind: 'logo' | 'banner', file: File | undefined) {
    if (!file) return;
    setPhotoError(e => ({ ...e, [kind]: undefined }));
    const out = await fileToPhoto(file);
    if ('problem' in out) { setPhotoError(e => ({ ...e, [kind]: t(out.problem === 'tooBig' ? 'vw.profile.photoTooBig' : 'vw.profile.photoBad') })); return; }
    set({ [kind]: out.src } as Partial<Draft>);
    setMissing(m => { const n = new Set(m); n.delete(kind); return n; });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!token || !draft || !stored || busy || !isOwner) return;
    const was = draftOf(stored);
    // What the app's form insists on before publishing (the email is optional).
    const lacks = new Set<string>();
    for (const key of ['businessName', 'description', 'contactNumber', 'address'] as const) if (!draft[key].trim()) lacks.add(key);
    if (!draft.hours.trim()) lacks.add('businessHours');
    // The payout account is hidden from nobody who can save (owner only), so an empty one is really empty.
    if (!draft.payout.trim()) lacks.add('settlementAccount');
    if (!draft.logo) lacks.add('logo');
    if (!draft.banner) lacks.add('banner');
    const legacyCategory = asText(stored.businessCategory).trim();
    if (draft.categories.length === 0 && !legacyCategory) lacks.add('productCategories');
    const areasReady = areasOn && rawAreas !== null;
    if (areasReady && !draft.cityId) lacks.add('cityId');
    setMissing(lacks);
    if (lacks.size) { setError(t('vw.profile.fixFirst')); return; }

    // The server keeps whatever is left out, so photos and the payout account travel only when they changed here.
    const first = categories.find(c => c.key === draft.categories[0]);
    const body: Record<string, unknown> = {
      businessName: draft.businessName.trim(), description: draft.description.trim(), contactNumber: draft.contactNumber.trim(),
      email: draft.email.trim(), address: draft.address.trim(), businessHours: { summary: draft.hours.trim() },
      // The server still asks for one business category: the first one picked, by its English name (as the app sends).
      businessCategory: draft.categories.length ? (first?.en ?? draft.categories[0]) : legacyCategory,
      ...(draft.categories.length ? { productCategories: draft.categories } : {}),
      ...(draft.logo !== was.logo ? { logo: draft.logo } : {}),
      ...(draft.banner !== was.banner ? { banner: draft.banner } : {}),
      ...(draft.payout.trim() !== was.payout.trim() ? { settlementAccount: { account: draft.payout.trim() } } : {}),
      ...(areasReady ? { cityId: draft.cityId, ...(regionOf(draft.cityId!, areasById) ? { regionId: regionOf(draft.cityId!, areasById) } : {}), deliveryAreaIds: areas.filter(a => draft.deliveryAreaIds.includes(a.id)).map(a => a.id) } : {}),
      publish: true,
    };
    setBusy(true); setError(null); setNotice(null);
    try {
      const saved = await api.vendorSaveShopProfile(token, body);
      setStored(saved); setDraft(draftOf(saved));
      setNotice({ tone: 'success', text: t('vw.profile.saved') });
      void vendor.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        const code = errorCode(err);
        const info = errorBody<{ missing?: string[]; field?: string }>(err);
        if (code === 'mandatory_profile_fields_missing') { setMissing(new Set(info?.missing ?? [])); setError(fmt(t('vw.profile.err.mandatory_profile_fields_missing'), { fields: (info?.missing ?? []).join(', ') })); }
        else if (code === 'invalid_media_src') setError(fmt(t('vw.profile.err.invalid_media_src'), { field: t(info?.field === 'banner' ? 'vw.profile.banner' : 'vw.profile.logo').toLowerCase() }));
        else if (code === 'invalid_area') { setMissing(new Set([info?.field === 'cityId' ? 'cityId' : 'deliveryAreaIds'])); setError(t('vw.profile.err.invalid_area')); }
        else if (err.status === 429) setError(t('vw.profile.err.rate_limited'));
        else if (code && `vw.profile.err.${code}` in messages.en) setError(t(`vw.profile.err.${code}` as MessageKey));
        else if (!vendor.handleError(err)) setError(t('vw.err.generic'));
      } else {
        // No answer: it may have been saved. Show what is stored rather than sending the photos again blind.
        setNotice({ tone: 'warning', text: t('vw.profile.unsure') });
        await load();
      }
    } finally { setBusy(false); }
  }

  if (!VENDOR_WORKSPACE) return <EmptyState title={t('vw.off.title')} body={t('vw.off.body')} />;
  if (!ready || (!draft && !failed)) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (failed || !draft || !stored) return <div data-testid="profile-error"><Alert tone="error">{t('vw.profile.loadFailed')} <button className="underline" onClick={load}>{t('vw.retry')}</button></Alert></div>;

  const need = (key: string) => (missing.has(key) ? t('vw.profile.required') : undefined);
  const published = stored.status === 'published';
  const payoutVisible = isOwner || 'settlementAccount' in stored;
  const photo = (kind: 'logo' | 'banner', input: React.RefObject<HTMLInputElement | null>) => (
    <div className="space-y-2" data-testid={`profile-${kind}`}>
      <p className="text-sm font-medium text-[var(--color-fg-secondary)]">{t(kind === 'logo' ? 'vw.profile.logo' : 'vw.profile.banner')}{isOwner && <span aria-hidden="true"> *</span>}</p>
      <div className={`flex items-center justify-center overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-secondary)] ${kind === 'logo' ? 'h-28 w-28' : 'h-28 w-full max-w-md'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {draft[kind] ? <img src={photoSrc(draft[kind]) ?? undefined} alt={t(kind === 'logo' ? 'vw.profile.logo' : 'vw.profile.banner')} className="h-full w-full object-cover" data-testid={`profile-${kind}-img`} /> : <span className="text-xs text-[var(--color-fg-quaternary)]">—</span>}
      </div>
      {isOwner && (
        <>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid={`profile-${kind}-file`}
            onChange={e => { void pick(kind, e.target.files?.[0]); e.target.value = ''; }} />
          <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => input.current?.click()} data-testid={`profile-${kind}-pick`}>{t(draft[kind] ? 'vw.profile.change' : 'vw.profile.choose')}</Button>
        </>
      )}
      {(photoError[kind] || need(kind)) && <p className="text-sm text-[var(--color-error-700)]" role="alert">{photoError[kind] || need(kind)}</p>}
    </div>
  );
  const text = (key: TextField, labelKey: MessageKey, required = true, type = 'text') => (
    <Field label={t(labelKey)} required={required && isOwner} error={need(key)}>
      {key === 'description'
        ? <Textarea value={draft.description} readOnly={!isOwner} onChange={e => set({ description: e.target.value })} data-testid="profile-description" />
        : <Input type={type} value={draft[key]} readOnly={!isOwner} onChange={e => set({ [key]: e.target.value } as Partial<Draft>)} data-testid={`profile-${key}`} />}
    </Field>
  );

  return (
    <form onSubmit={save} noValidate className="space-y-6" data-testid="profile-form">
      <PageHeader title={t('vw.profile.title')} description={t('vw.profile.subtitle')}
        actions={<span data-testid="profile-status"><Badge tone={published ? 'success' : 'gray'}>{t(published ? 'vw.profile.status.published' : 'vw.profile.status.draft')}</Badge></span>} />
      {!isOwner && <div data-testid="profile-read-only"><Alert tone="info">{t('vw.profile.readOnly')}</Alert></div>}

      <Card>
        <CardHeader><div><h2 className="font-semibold">{t('vw.profile.photos')}</h2>{isOwner && <p className="text-sm text-[var(--color-fg-quaternary)]">{t('vw.profile.photoHint')}</p>}</div></CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">{photo('logo', logoInput)}{photo('banner', bannerInput)}</CardContent>
      </Card>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('vw.profile.details')}</h2></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {text('businessName', 'vw.profile.businessName')}
          {text('contactNumber', 'vw.profile.contactNumber', true, 'tel')}
          <div className="sm:col-span-2">{text('description', 'vw.profile.description')}</div>
          {text('email', 'vw.profile.email', false, 'email')}
          {text('address', 'vw.profile.address')}
          <div className="sm:col-span-2">
            <Field label={t('vw.profile.hours')} required={isOwner} hint={isOwner ? t('vw.profile.hoursHint') : undefined} error={need('businessHours')}>
              <Input value={draft.hours} readOnly={!isOwner} onChange={e => set({ hours: e.target.value })} data-testid="profile-hours" />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><h2 className="font-semibold">{t('vw.profile.categories')}</h2>{isOwner && <p className="text-sm text-[var(--color-fg-quaternary)]">{t('vw.profile.categoriesHint')}</p>}</div></CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="profile-categories">
            {categories.map(c => (
              <label key={c.key} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" disabled={!isOwner} checked={draft.categories.includes(c.key)} data-testid={`profile-category-${c.key}`}
                  onChange={e => { set({ categories: e.target.checked ? [...draft.categories, c.key] : draft.categories.filter(k => k !== c.key) }); setMissing(m => { const n = new Set(m); n.delete('productCategories'); return n; }); }} />
                {categoryLabel(c.key, categories, locale)}
              </label>
            ))}
          </div>
          {need('productCategories') && <p className="mt-2 text-sm text-[var(--color-error-700)]" role="alert">{need('productCategories')}</p>}
        </CardContent>
      </Card>

      {areasOn && rawAreas !== null && isOwner && (
        <Card>
          <CardHeader><h2 className="font-semibold">{t('vw.profile.where')}</h2></CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <div>
              <VendorAreaPicker mode="single" areas={basedInAreas} value={draft.cityId} onChange={id => { set({ cityId: id }); setMissing(m => { const n = new Set(m); n.delete('cityId'); return n; }); }} label={t('vendors.areas.basedIn')} testId="profile-based-in" />
              {need('cityId') && <p className="mt-2 text-sm text-[var(--color-error-700)]" role="alert">{need('cityId')}</p>}
            </div>
            <VendorAreaPicker mode="multi" areas={areas} value={draft.deliveryAreaIds} onChange={ids => set({ deliveryAreaIds: ids })} label={t('vendors.areas.deliversTo')} testId="profile-delivers-to" />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><h2 className="font-semibold">{t('vw.profile.payout')}</h2></CardHeader>
        <CardContent>
          {payoutVisible ? (
            <Field label={t('vw.profile.payout')} required={isOwner} hint={isOwner ? t('vw.profile.payoutHint') : undefined} error={need('settlementAccount')}>
              <Input value={draft.payout} readOnly={!isOwner} autoComplete="off" onChange={e => set({ payout: e.target.value })} data-testid="profile-payout" />
            </Field>
          ) : <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="profile-payout-hidden">{t('vw.profile.payoutHidden')}</p>}
        </CardContent>
      </Card>

      {error && <div data-testid="profile-save-error"><Alert tone="error">{error}</Alert></div>}
      {/* Beside the button it answers: the page is long and the top is out of sight after a save. */}
      {notice && <div role="status" data-testid="profile-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {isOwner && <Button type="submit" size="lg" loading={busy} data-testid="profile-save">{t('vw.profile.save')}</Button>}
    </form>
  );
}
