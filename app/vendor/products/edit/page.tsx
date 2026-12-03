'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { api, API_BASE, ApiError, type VendorProduct } from '@/lib/api';
import { VENDOR_WORKSPACE } from '@/lib/flags';
import { MessageKey, messages } from '@/lib/i18n';
import { fileToPhoto, PHOTO_SHARED_MAX_BYTES } from '@/lib/photo-data-uri';
import { categoryLabel, errorBody, errorCode, fmt, variantsOf, type Category } from '@/lib/vendor';
import { Alert, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../../providers';

// The app's form keeps two photos. A product that already has more keeps them all; none can be added past two.
const PHOTOS = 2;
// One request body is limited to 2 MB by default (BFAST_BODY_LIMIT): the photos sent inline must fit with room to spare.
const BODY_PHOTO_BUDGET = 1_500_000;
const GENDERS = ['women', 'men'] as const;
const AGE_BANDS = ['18_29', '30_44', '45_59', '60_plus'] as const;
const WHOLE = /^[0-9]+$/;

type Row = { key: number; original: string | null; storedStock: number | null; name: string; stock: string; cost: string; reorder: string };
type Draft = {
  name: string; description: string; category: string; brand: string; sku: string; weight: string; price: string; discount: string;
  stock: string; cost: string; reorder: string; variantNames: string; rows: Row[]; images: string[]; visible: boolean;
  gender: string; ages: string[]; vatCode: string;
};
type Extra = VendorProduct & {
  description?: string | null; brand?: string | null; weightKg?: number | null; discountPriceTzs?: number | null; visibility?: string | null;
  targetGender?: string | null; targetAgeBands?: string[] | null; vatCode?: string | null; costTzs?: number | null; reorderLevel?: number | null; category?: string | null;
};
type VatCode = { code: string; nameEn?: string; nameSw?: string; exempt?: boolean; ratePct?: number | null };

const str = (v: unknown) => (v == null ? '' : String(v));
const vatChoice = (code: string, codes: VatCode[]) => (codes.some(c => c.code === code) ? code : codes.some(c => c.code === 'A') ? 'A' : codes[0].code);
const photoSrc = (value: string) => (value.startsWith('/') ? `${API_BASE}${value}` : value);
let rowKey = 0;

function draftOf(p: Extra | null, categoryKeys: Set<string>): Draft {
  const vs = p ? variantsOf(p) : [];
  return {
    name: str(p?.name), description: str(p?.description), category: p?.category && categoryKeys.has(p.category) ? p.category : '', brand: str(p?.brand), sku: str(p?.sku),
    weight: str(p?.weightKg), price: str(p?.priceTzs), discount: str(p?.discountPriceTzs), stock: str(p?.stock ?? ''), cost: str(p?.costTzs), reorder: str(p?.reorderLevel),
    variantNames: vs.map(v => v.name).join(', '),
    rows: vs.map(v => { const x = v as { name: string; stock?: number | null; costTzs?: number | null; reorderLevel?: number | null }; return { key: ++rowKey, original: x.name, storedStock: typeof x.stock === 'number' ? x.stock : null, name: x.name, stock: '', cost: str(x.costTzs), reorder: str(x.reorderLevel) }; }),
    images: Array.isArray(p?.images) ? (p!.images as unknown[]).filter((i): i is string => typeof i === 'string' && !!i) : [],
    visible: p?.visibility !== 'hidden',
    gender: p?.targetGender && (GENDERS as readonly string[]).includes(p.targetGender) ? p.targetGender : '',
    // All four bands is "all ages": the server stores and returns none.
    ages: (() => { const a = (p?.targetAgeBands ?? []).filter(b => (AGE_BANDS as readonly string[]).includes(b)); return a.length === AGE_BANDS.length ? [] : a; })(),
    vatCode: str(p?.vatCode),
  };
}

/**
 * Vendor, or staff with `products`: add a product or edit one (the app's product form). With the stock ledger on,
 * stock is typed in only for a new product and changes afterwards through "Adjust stock"; with it off, an edit sends
 * the stock only when it was changed, together with the count the form loaded. Flag NEXT_PUBLIC_VENDOR_WORKSPACE.
 */
export default function VendorProductEditPage() {
  const { token, locale, t } = useApp();
  const vendor = useVendor();
  const ready = VENDOR_WORKSPACE && !!token && vendor.status === 'ready' && vendor.can('products');
  const tools = vendor.me?.tools;
  const ledger = tools?.stockLedger === true;
  const canSeeCost = ledger && tools?.canSeeCost === true;
  const targetsOn = (tools?.merch as { productTargets?: unknown } | undefined)?.productTargets === true;
  const vatOn = tools?.vat === true;

  const [id, setId] = useState<string | null | undefined>(undefined); // undefined = URL not read yet
  const [product, setProduct] = useState<Extra | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const [categories, setCategories] = useState<Category[]>([]);
  const [vatCodes, setVatCodes] = useState<VatCode[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const creating = !id;

  useEffect(() => { setId(new URLSearchParams(window.location.search).get('id') || null); }, []);

  const load = useCallback(async (productId: string | null) => {
    if (!ready || !token) return;
    setState('loading');
    try {
      const [cats, list] = await Promise.all([
        api.shopCategories().then(r => (Array.isArray(r?.categories) ? r.categories : [])).catch(() => [] as Category[]),
        productId ? api.vendorProducts(token) : Promise.resolve([] as VendorProduct[]),
      ]);
      setCategories(cats);
      const keys = new Set(cats.map(c => c.key));
      if (!productId) { setProduct(null); setDraft(draftOf(null, keys)); setState('ready'); return; }
      const found = (list.find(p => p.id === productId) as Extra | undefined) ?? null;
      if (!found) { setState('missing'); return; }
      setProduct(found); setDraft(draftOf(found, keys)); setState('ready');
    } catch (err) { if (!vendor.handleError(err)) setState('failed'); }
  }, [ready, token]); // eslint-disable-line react-hooks/exhaustive-deps
  // A product this form has just created is already on screen: turning into its edit form must not reload the page
  // (the answer sits beside the Save button, which a reload would scroll away from).
  const justCreated = useRef<string | undefined>(undefined); // never equal to "no id" (null), so a new form still loads
  useEffect(() => { if (id !== undefined && id !== justCreated.current) load(id); }, [id, load]);
  useEffect(() => {
    if (!ready || !token || !vatOn) return;
    api.vendorTaxRates(token).then(r => setVatCodes(Array.isArray(r?.codes) ? r.codes : [])).catch(() => setVatCodes(null));
  }, [ready, token, vatOn]);

  const set = (patch: Partial<Draft>, clear?: string) => {
    setDraft(d => (d ? { ...d, ...patch } : d)); setFormError(null);
    if (clear) setErrors(e => { if (!(clear in e)) return e; const n = { ...e }; delete n[clear]; return n; });
  };
  const setRow = (key: number, patch: Partial<Row>) => { setDraft(d => (d ? { ...d, rows: d.rows.map(r => (r.key === key ? { ...r, ...patch } : r)) } : d)); setFormError(null); setErrors(e => { const n = { ...e }; delete n[`row:${key}`]; return n; }); };

  async function addPhoto(file: File | undefined) {
    if (!file || !draft) return;
    setPhotoError(null);
    const out = await fileToPhoto(file, PHOTO_SHARED_MAX_BYTES);
    if ('problem' in out) { setPhotoError(t(out.problem === 'tooBig' ? 'vw.profile.photoTooBig' : 'vw.profile.photoBad')); return; }
    set({ images: [...draft.images, out.src] });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!token || !draft || busy) return;
    const locked = !!product?.priceLock;
    const errs: Record<string, string> = {};
    const whole = (text: string) => (text.trim() === '' ? null : Number(text.trim()));
    const badWhole = (text: string) => text.trim() !== '' && !WHOLE.test(text.trim());
    if (!draft.name.trim()) errs.name = t('vw.pf.err.nameRequired');
    const price = WHOLE.test(draft.price.trim()) ? Number(draft.price.trim()) : NaN;
    if (!locked && !(price > 0)) errs.price = t('vw.pf.err.priceRequired');
    if (!locked && draft.discount.trim() !== '') {
      const d = WHOLE.test(draft.discount.trim()) ? Number(draft.discount.trim()) : NaN;
      if (!(d >= 0) || !(d < price)) errs.discount = t('vw.pf.err.discount');
    }
    if (draft.weight.trim() !== '' && !(Number(draft.weight.trim()) >= 0)) errs.weight = t('vw.pf.err.weight');
    if (badWhole(draft.stock)) errs.stock = t('vw.pf.err.whole');
    if (badWhole(draft.cost)) errs.cost = t('vw.pf.err.whole');
    if (badWhole(draft.reorder)) errs.reorder = t('vw.pf.err.whole');
    if (ledger) {
      const seen = new Map<string, number>();
      for (const r of draft.rows) {
        const name = r.name.trim();
        if (!name) { errs[`row:${r.key}`] = t('vw.pf.err.variantName'); continue; }
        const first = seen.get(name.toLowerCase());
        if (first !== undefined) { errs[`row:${r.key}`] = t('vw.pf.err.variantDuplicate'); errs[`row:${first}`] ??= t('vw.pf.err.variantDuplicate'); }
        else seen.set(name.toLowerCase(), r.key);
        // The server reads a new name as "remove the old one": refused while it holds stock.
        if (r.original !== null && (r.storedStock ?? 0) > 0 && name !== r.original) errs[`row:${r.key}`] = t('vw.pf.err.variantRenameStock');
        if (badWhole(r.stock) || badWhole(r.cost) || badWhole(r.reorder)) errs[`row:${r.key}`] ??= t('vw.pf.err.whole');
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length) { setFormError(t('vw.pf.fix')); return; }
    const inline = draft.images.filter(i => i.startsWith('data:')).reduce((sum, i) => sum + i.length, 0);
    if (inline > BODY_PHOTO_BUDGET * 4 / 3) { setFormError(t('vw.pf.err.tooLarge')); return; }

    const body: Record<string, unknown> = {
      name: draft.name.trim(), description: draft.description.trim(), brand: draft.brand.trim(), sku: draft.sku.trim(),
      // An older free-text category is left alone unless a listed one is picked.
      ...(draft.category ? { category: draft.category } : {}),
      // A locked price is the flash sale's: it is not sent, so the save can still change everything else.
      ...(locked ? {} : { priceTzs: price, discountPriceTzs: draft.discount.trim() === '' ? null : Number(draft.discount.trim()) }),
      weightKg: draft.weight.trim() === '' ? null : Number(draft.weight.trim()),
      visibility: draft.visible ? 'visible' : 'hidden',
      images: draft.images,
      ...(targetsOn ? { targetGender: draft.gender || null, targetAgeBands: AGE_BANDS.filter(b => draft.ages.includes(b)) } : {}),
      // As the app: the product's own code when it is still offered, else A, else the first offered.
      ...(vatCodes && vatCodes.length ? { vatCode: vatChoice(draft.vatCode, vatCodes) } : {}),
    };
    if (ledger) {
      // Stock is typed in only for a new product; afterwards it moves through "Adjust stock" and is never sent.
      if (creating) body.stock = draft.rows.length ? draft.rows.reduce((sum, r) => sum + (whole(r.stock) ?? 0), 0) : (whole(draft.stock) ?? 0);
      if (canSeeCost) body.costTzs = whole(draft.cost);
      body.reorderLevel = whole(draft.reorder);
      body.variants = draft.rows.map(r => ({ name: r.name.trim(), ...(creating ? { stock: whole(r.stock) ?? 0 } : {}), ...(canSeeCost ? { costTzs: whole(r.cost) } : {}), reorderLevel: whole(r.reorder) }));
    } else {
      const loaded = Number(product?.stock ?? 0);
      const typed = whole(draft.stock) ?? 0;
      if (creating) body.stock = typed;
      // An edit sends the stock only when it was changed, with the count this form loaded, so a form left open
      // while customers bought does not overwrite the real count.
      else if (typed !== loaded) { body.stock = typed; body.stockSeen = loaded; }
      body.variants = draft.variantNames.split(',').map(v => v.trim()).filter(Boolean).map(name => ({ name }));
    }

    setBusy(true); setFormError(null); setNotice(null);
    try {
      const saved = (await api.vendorSaveProduct(token, body, id || undefined)) as Extra;
      const keys = new Set(categories.map(c => c.key));
      setProduct(saved); setDraft(draftOf(saved, keys));
      if (creating && saved?.id) {
        // From here on the form edits the product it just made: saving again can never add a second one.
        history.replaceState(null, '', `?id=${encodeURIComponent(saved.id)}`);
        justCreated.current = saved.id;
        setId(saved.id);
      }
      setNotice({ tone: 'success', text: fmt(t(creating ? 'vw.pf.created' : 'vw.pf.saved'), { name: saved?.name ?? draft.name.trim() }) });
      vendor.refreshCounts();
    } catch (err) {
      if (err instanceof ApiError) {
        const code = errorCode(err);
        const info = errorBody<{ field?: string; variant?: string }>(err);
        const key = `vw.pf.err.${code}`;
        if (err.status === 413) setFormError(t('vw.pf.err.tooLarge'));
        else if (key in messages.en) {
          const text = fmt(t(key as MessageKey), { name: info?.variant ?? '', field: info?.field ?? '' });
          const row = info?.variant ? draft.rows.find(r => (r.original ?? r.name.trim()) === info.variant || r.name.trim().toLowerCase() === info.variant!.toLowerCase()) : undefined;
          if (row) { setErrors({ [`row:${row.key}`]: text }); setFormError(t('vw.pf.fix')); } else setFormError(text);
          // The count moved under the form: show the real one before another try.
          if (code === 'stock_changed' && id) { const list = await api.vendorProducts(token).catch(() => null); const fresh = list?.find(p => p.id === id) as Extra | undefined; if (fresh) { setProduct(fresh); set({ stock: str(fresh.stock ?? '') }); setFormError(text); } }
        } else if (!vendor.handleError(err)) setFormError(t('vw.err.generic'));
      } else {
        // No answer: the product may have been saved. Never resend blind (a new product would be added twice).
        setNotice({ tone: 'warning', text: t('vw.pf.unsure') });
      }
    } finally { setBusy(false); }
  }

  if (!VENDOR_WORKSPACE) return <EmptyState title={t('vw.off.title')} body={t('vw.off.body')} />;
  const back = <Link href="/vendor/products/" className="flex min-h-11 items-center gap-1.5 text-sm text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]" data-testid="pf-back"><ArrowLeft className="h-4 w-4" />{t('vw.pf.back')}</Link>;
  if (!ready || id === undefined || state === 'loading') return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (state === 'missing') return <div className="space-y-4">{back}<div data-testid="pf-missing"><Alert tone="error">{t('vw.pf.notFound')}</Alert></div></div>;
  if (state === 'failed' || !draft) return <div className="space-y-4">{back}<div data-testid="pf-failed"><Alert tone="error">{t('vw.pf.loadFailed')} <button className="underline" onClick={() => load(id)}>{t('vw.retry')}</button></Alert></div></div>;

  const locked = !!product?.priceLock;
  const legacyCategory = product?.category && !categories.some(c => c.key === product.category) ? product.category : null;
  const canAddPhoto = draft.images.length < PHOTOS;
  const vatLabel = (c: VatCode) => fmt(t(c.exempt || c.ratePct == null ? 'vw.pf.vatExempt' : 'vw.pf.vatRate'), { code: c.code, name: (locale === 'sw' ? c.nameSw || c.nameEn : c.nameEn) ?? '', rate: c.ratePct ?? '' });
  const numeric = { inputMode: 'numeric' as const, autoComplete: 'off' };

  return (
    <form onSubmit={save} noValidate className="space-y-6" data-testid="pf-form">
      {back}
      <div>
        <h1 className="text-xl font-semibold text-[var(--color-fg-primary)]" data-testid="pf-title">{t(creating ? 'vw.pf.titleNew' : 'vw.pf.titleEdit')}</h1>
        <p className="mt-1 text-sm text-[var(--color-fg-quaternary)]">{t('vw.pf.reviewNote')}</p>
      </div>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('vw.pf.basics')}</h2></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label={t('vw.pf.name')} required error={errors.name}><Input value={draft.name} maxLength={200} onChange={e => set({ name: e.target.value }, 'name')} data-testid="pf-name" /></Field></div>
          <div className="sm:col-span-2"><Field label={t('vw.pf.description')}><Textarea value={draft.description} maxLength={5000} onChange={e => set({ description: e.target.value })} data-testid="pf-description" /></Field></div>
          <Field label={t('vw.pf.category')}>
            <Select value={draft.category} onChange={e => set({ category: e.target.value })} data-testid="pf-category">
              <option value="">{legacyCategory ? fmt(t('vw.pf.categoryKeep'), { name: legacyCategory }) : t('vw.pf.categoryNone')}</option>
              {categories.map(c => <option key={c.key} value={c.key}>{categoryLabel(c.key, categories, locale)}</option>)}
            </Select>
          </Field>
          <Field label={t('vw.pf.brand')}><Input value={draft.brand} maxLength={100} onChange={e => set({ brand: e.target.value })} data-testid="pf-brand" /></Field>
          <Field label={t('vw.pf.sku')}><Input value={draft.sku} maxLength={100} onChange={e => set({ sku: e.target.value })} data-testid="pf-sku" /></Field>
          <Field label={t('vw.pf.weight')} error={errors.weight}><Input inputMode="decimal" autoComplete="off" value={draft.weight} onChange={e => set({ weight: e.target.value }, 'weight')} data-testid="pf-weight" /></Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><h2 className="font-semibold">{t('vw.pf.photos')}</h2><p className="text-sm text-[var(--color-fg-quaternary)]">{fmt(t('vw.pf.photosHint'), { n: PHOTOS })}</p></div></CardHeader>
        <CardContent className="space-y-3">
          <ul className="flex flex-wrap gap-3" data-testid="pf-photos">
            {draft.images.map((src, i) => (
              <li key={`${i}:${src.slice(-24)}`} className="relative h-28 w-28 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-secondary)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoSrc(src)} alt={fmt(t('vw.pf.photoAlt'), { n: i + 1 })} className="h-full w-full object-cover" data-testid={`pf-photo-${i}`} />
                <button type="button" className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[var(--color-fg-primary)] shadow" aria-label={fmt(t('vw.pf.photoRemove'), { n: i + 1 })}
                  onClick={() => set({ images: draft.images.filter((_, j) => j !== i) })} data-testid={`pf-photo-remove-${i}`}><X className="h-4 w-4" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="pf-photo-file" onChange={e => { void addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          {canAddPhoto && <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => fileInput.current?.click()} data-testid="pf-photo-add"><Plus className="h-4 w-4" aria-hidden="true" />{t('vw.pf.photoAdd')}</Button>}
          {photoError && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="pf-photo-error">{photoError}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('vw.pf.pricing')}</h2></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {locked && <div className="sm:col-span-2" data-testid="pf-locked"><Alert tone="info">{t('vw.pf.locked')}</Alert></div>}
          <Field label={t('vw.pf.price')} required error={errors.price}><Input {...numeric} value={draft.price} readOnly={locked} onChange={e => set({ price: e.target.value }, 'price')} data-testid="pf-price" /></Field>
          <Field label={t('vw.pf.discount')} hint={t('vw.pf.discountHint')} error={errors.discount}><Input {...numeric} value={draft.discount} readOnly={locked} onChange={e => set({ discount: e.target.value }, 'discount')} data-testid="pf-discount" /></Field>
          {canSeeCost && <Field label={t('vw.pf.cost')} error={errors.cost}><Input {...numeric} value={draft.cost} onChange={e => set({ cost: e.target.value }, 'cost')} data-testid="pf-cost" /></Field>}
          {vatCodes && vatCodes.length > 0 && (
            <Field label={t('vw.pf.vat')}>
              <Select value={vatChoice(draft.vatCode, vatCodes)} onChange={e => set({ vatCode: e.target.value })} data-testid="pf-vat">{vatCodes.map(c => <option key={c.code} value={c.code}>{vatLabel(c)}</option>)}</Select>
            </Field>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('vw.pf.stock')}</h2></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {ledger && !creating ? (
              <div data-testid="pf-stock-readonly"><p className="text-sm text-[var(--color-fg-tertiary)]">{t('vw.pf.stockNow')}</p><p className="text-lg font-semibold tabular-nums">{str(product?.stock ?? 0)}</p><p className="text-xs text-[var(--color-fg-quaternary)]">{t('vw.pf.stockAdjustHint')}</p></div>
            ) : ledger && draft.rows.length > 0 ? (
              <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="pf-stock-by-variant">{t('vw.pf.stockVariantsHint')}</p>
            ) : (
              <Field label={t(creating ? 'vw.pf.stockStart' : 'vw.pf.stockNow')} error={errors.stock}><Input {...numeric} value={draft.stock} onChange={e => set({ stock: e.target.value }, 'stock')} data-testid="pf-stock" /></Field>
            )}
            {ledger && <Field label={t('vw.pf.reorder')} error={errors.reorder}><Input {...numeric} value={draft.reorder} onChange={e => set({ reorder: e.target.value }, 'reorder')} data-testid="pf-reorder" /></Field>}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('vw.pf.variants')}</h3>
            {!ledger ? (
              <Field label={t('vw.pf.variants')} hint={t('vw.pf.variantsHintPlain')}><Input value={draft.variantNames} onChange={e => set({ variantNames: e.target.value })} data-testid="pf-variant-names" /></Field>
            ) : (
              <>
                <ul className="space-y-3" data-testid="pf-variants">
                  {draft.rows.map((r, i) => (
                    <li key={r.key} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3" data-testid={`pf-variant-${i}`}>
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto] sm:items-end">
                        <Field label={t('vw.pf.variantName')} required><Input value={r.name} maxLength={60} onChange={e => setRow(r.key, { name: e.target.value })} data-testid={`pf-variant-name-${i}`} /></Field>
                        {creating
                          ? <Field label={t('vw.pf.stockStart')}><Input {...numeric} value={r.stock} onChange={e => setRow(r.key, { stock: e.target.value })} data-testid={`pf-variant-stock-${i}`} /></Field>
                          : <p className="pb-2.5 text-sm tabular-nums text-[var(--color-fg-secondary)]">{r.storedStock == null ? '—' : fmt(t('vw.pf.variantStock'), { n: r.storedStock })}</p>}
                        {canSeeCost ? <Field label={t('vw.pf.cost')}><Input {...numeric} value={r.cost} onChange={e => setRow(r.key, { cost: e.target.value })} data-testid={`pf-variant-cost-${i}`} /></Field> : <span />}
                        <Field label={t('vw.pf.reorder')}><Input {...numeric} value={r.reorder} onChange={e => setRow(r.key, { reorder: e.target.value })} data-testid={`pf-variant-reorder-${i}`} /></Field>
                        <Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={r.name.trim() ? fmt(t('vw.pf.variantRemove'), { name: r.name.trim() }) : t('vw.pf.variantRemoveNew')}
                          onClick={() => { if (r.original !== null && (r.storedStock ?? 0) > 0) { setErrors(e => ({ ...e, [`row:${r.key}`]: t('vw.pf.err.variant_has_stock') })); return; } set({ rows: draft.rows.filter(x => x.key !== r.key) }); }}
                          data-testid={`pf-variant-remove-${i}`}><X className="h-4 w-4" aria-hidden="true" /></Button>
                      </div>
                      {errors[`row:${r.key}`] && <p className="mt-2 text-sm text-[var(--color-error-700)]" role="alert" data-testid={`pf-variant-error-${i}`}>{errors[`row:${r.key}`]}</p>}
                    </li>
                  ))}
                </ul>
                {draft.rows.length < 30 && <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => set({ rows: [...draft.rows, { key: ++rowKey, original: null, storedStock: null, name: '', stock: '', cost: '', reorder: '' }] })} data-testid="pf-variant-add"><Plus className="h-4 w-4" aria-hidden="true" />{t('vw.pf.variantAdd')}</Button>}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {targetsOn && (
        <Card>
          <CardHeader><div><h2 className="font-semibold">{t('vw.pf.who')}</h2><p className="text-sm text-[var(--color-fg-quaternary)]">{t('vw.pf.whoHint')}</p></div></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label={t('vw.pf.gender')}>
              <Select value={draft.gender} onChange={e => set({ gender: e.target.value })} data-testid="pf-gender"><option value="">{t('vw.pf.gender.all')}</option>{GENDERS.map(g => <option key={g} value={g}>{t(`vw.pf.gender.${g}`)}</option>)}</Select>
            </Field>
            <fieldset className="space-y-2"><legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('vw.pf.ages')}</legend>
              {AGE_BANDS.map(b => <label key={b} className="flex min-h-8 items-center gap-2 text-sm"><input type="checkbox" checked={draft.ages.includes(b)} data-testid={`pf-age-${b}`} onChange={e => set({ ages: e.target.checked ? [...draft.ages, b] : draft.ages.filter(x => x !== b) })} />{t(`vw.pf.age.${b}`)}</label>)}
              <p className="text-xs text-[var(--color-fg-quaternary)]">{t('vw.pf.agesAll')}</p>
            </fieldset>
          </CardContent>
        </Card>
      )}

      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.visible} onChange={e => set({ visible: e.target.checked })} data-testid="pf-visible" />{t('vw.pf.visible')}</label>

      {formError && <div data-testid="pf-error"><Alert tone="error">{formError}</Alert></div>}
      {notice && <div role="status" data-testid="pf-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <Button type="submit" size="lg" loading={busy} data-testid="pf-save">{t('vw.pf.save')}</Button>
    </form>
  );
}
