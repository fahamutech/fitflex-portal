'use client';
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useFocusAfterRender } from '@/lib/use-focus-after-render';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, Checkbox, ErrorState, FilterChip, Field, Input, PageHeader, Select, SkeletonCard, TabPanel, Tabs, Textarea, useToast } from '@/components/shared';
import { Area, DAYS, Day, HistoryItem, Hours, Listing, Match, SOCIALS, Social, areaText, directoryApi, errorBody, errorCode, errorKey } from '@/lib/gym-directory';
import { ArchiveDialog, Checked, CheckedDialog, FoundDialog, ListingBadges, MergeDialog, Operates, OperatingDialog, PermissionDialog, PublishDialog, SeparateDialog, UnpublishDialog, asPairGym, joinedDate, reasonsText, useText } from './parts';
import { Photos } from './photos';
import { PreviewDialog } from './preview';
import { AreaFields, Place } from './area-fields';

const LocationPicker = dynamic(() => import('@/components/location-picker').then(m => ({ default: m.LocationPicker })), { ssr: false, loading: () => <SkeletonCard /> });

type Draft = {
  name: string; place: Place; neighbourhood: string; location: string; description: string; amenities: string; lat: string; lng: string;
  publicPhone: string; publicEmail: string; publicWebsite: string; infoSource: string; internalNotes: string; social: Partial<Record<Social, string>>; hours: Hours; checkedToday: boolean;
};
const draftOf = (l: Listing | null): Draft => ({
  name: l?.name ?? '', place: { adminRegionId: l?.adminRegionId ?? '', adminDistrictId: l?.adminDistrictId ?? '', adminWardId: l?.adminWardId ?? '' }, neighbourhood: l?.neighbourhood ?? '', location: l?.location ?? '', description: l?.description ?? '',
  amenities: (l?.amenities ?? []).join(', '), lat: l?.coordinates ? String(l.coordinates.lat) : '', lng: l?.coordinates ? String(l.coordinates.lng) : '',
  publicPhone: l?.publicPhone ?? '', publicEmail: l?.publicEmail ?? '', publicWebsite: l?.publicWebsite ?? '', infoSource: l?.infoSource ?? '', internalNotes: l?.internalNotes ?? '', social: l?.socialLinks ?? {}, hours: l?.operatingHours ?? {}, checkedToday: false,
});
/** The server's field name → its value from the form. */
function bodyOf(d: Draft): Record<string, unknown> {
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const [lat, lng] = [num(d.lat), num(d.lng)];
  const social = Object.fromEntries(SOCIALS.map(k => [k, (d.social[k] ?? '').trim()]).filter(([, v]) => v));
  return {
    name: d.name.trim(), adminRegionId: d.place.adminRegionId || null, adminDistrictId: d.place.adminDistrictId || null, adminWardId: d.place.adminWardId || null, neighbourhood: d.neighbourhood.trim() || null, location: d.location.trim() || null, description: d.description.trim() || null,
    amenities: d.amenities.split(',').map(a => a.trim()).filter(Boolean), coordinates: lat === null && lng === null ? null : { lat, lng },
    publicPhone: d.publicPhone.trim() || null, publicEmail: d.publicEmail.trim() || null, publicWebsite: d.publicWebsite.trim() || null, infoSource: d.infoSource.trim(), internalNotes: d.internalNotes.trim() || null, socialLinks: Object.keys(social).length ? social : null, operatingHours: Object.keys(d.hours).length ? d.hours : null,
  };
}
const changesOf = (now: Draft, was: Draft) => { const a = bodyOf(now); const b = bodyOf(was); return Object.fromEntries(Object.entries(a).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(b[k]))); };
/** Older history entries name the targeting areas (regionId, cityId, districtId); newer ones the directory areas. */
const AREA_FIELDS = ['regionId', 'cityId', 'districtId', 'adminRegionId', 'adminDistrictId', 'adminWardId'];
const LABEL: Record<string, string> = { name: 'gd.f.name', regionId: 'gd.f.region', internalNotes: 'gd.notes', socialLinks: 'gd.social', archived: 'gd.status.archived', decision: 'gd.own.said', saidBy: 'gd.own.who', method: 'gd.own.how', decidedOn: 'gd.own.when', cityId: 'gd.f.city', districtId: 'gd.f.district', adminRegionId: 'gd.f.region', adminDistrictId: 'gd.f.district', adminWardId: 'gd.f.ward', neighbourhood: 'gd.f.neighbourhood', location: 'gd.f.location', description: 'gd.f.description', amenities: 'gd.f.amenities',
  coordinates: 'gd.pin', publicPhone: 'gd.f.phone', publicEmail: 'gd.f.email', publicWebsite: 'gd.f.website', infoSource: 'gd.f.source', operatingHours: 'gd.hours', infoVerifiedAt: 'gd.col.checked', listingVisibility: 'gd.col.listing', operatingStatus: 'gd.business',
  publicationBasis: 'gd.h.basis', publicationBasisNote: 'gd.pub.note', permission: 'gd.photo.who', permissionNote: 'gd.photo.note' };

function Section({ title, hint, children, className }: { title: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <Card className={`p-5 ${className ?? ''}`}><h2 className="text-lg font-semibold">{title}</h2>{hint && <p className="text-sm text-[var(--color-fg-tertiary)]">{hint}</p>}<div className="mt-4">{children}</div></Card>;
}

function HoursFields({ value, onChange, error }: { value: Hours; onChange: (h: Hours) => void; error?: string }) {
  const tx = useText();
  const first = DAYS.map(d => value[d]).find(Boolean);
  const set = (d: Day, w: { open: string; close: string } | null) => { const next = { ...value }; if (w) next[d] = w; else delete next[d]; onChange(next); };
  return (
    <div className="space-y-1">
      {DAYS.map((d) => {
        const w = value[d];
        return (
          <div key={d} className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Checkbox label={tx(`gd.day.${d}`)} labelClassName="w-36" checked={!!w} onChange={e => set(d, e.target.checked ? (first ?? { open: '06:00', close: '22:00' }) : null)} data-testid={`gd-day-${d}`} />
            {w ? <div className="flex items-center gap-2">
              <Input type="time" className="w-32" aria-label={tx('gd.hours.opens', { day: tx(`gd.day.${d}`) })} value={w.open} aria-invalid={!!error && !(w.open < w.close)} onChange={e => set(d, { ...w, open: e.target.value })} />
              <span aria-hidden="true">–</span>
              <Input type="time" className="w-32" aria-label={tx('gd.hours.closes', { day: tx(`gd.day.${d}`) })} value={w.close} aria-invalid={!!error && !(w.open < w.close)} onChange={e => set(d, { ...w, close: e.target.value })} />
            </div> : <span className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.hours.closed')}</span>}
          </div>);
      })}
      {first && <Button type="button" size="sm" variant="secondary" onClick={() => onChange(Object.fromEntries(DAYS.map(d => [d, first])))}>{tx('gd.hours.copy')}</Button>}
      {error && <p role="alert" className="text-sm text-[var(--color-error-700)]">{error}</p>}
    </div>
  );
}

const DATED = /^\d{4}-\d{2}-\d{2}T/;
function History({ id, token, version, areas }: { id: string; token: string; version: string; areas: Area[] }) {
  const tx = useText(); const { t } = useApp();
  const [items, setItems] = useState<HistoryItem[] | null>(null); const [more, setMore] = useState(false); const [page, setPage] = useState(1); const [failed, setFailed] = useState(false); const [busy, setBusy] = useState(false); const [checks, setChecks] = useState(false);
  const load = useCallback(async (n: number) => {
    setBusy(true); setFailed(false);
    try { const r = await directoryApi.history(token, id, n, checks ? 'checked' : undefined); setItems(old => (n === 1 ? r.items : [...(old ?? []), ...r.items])); setMore(r.more); setPage(n); } catch { setFailed(true); } finally { setBusy(false); }
  }, [token, id, checks]);
  useEffect(() => { load(1); }, [load, version]);
  const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Dar_es_Salaam' });
  const VALUE: Record<string, string> = { listingVisibility: 'gd.status.', operatingStatus: 'gd.op.', publicationBasis: 'gd.basis.', permission: 'gd.perm.', decision: 'gd.own.', method: 'gd.own.how.' };
  const show = (field: string, v: unknown): string => {
    if (v === null || v === '' || (Array.isArray(v) && !v.length) || v === 'none') return tx('gd.h.empty');
    if (VALUE[field]) return tx(`${VALUE[field]}${v}`);
    if (AREA_FIELDS.includes(field)) return areas.find(a => a.id === v)?.name ?? String(v);
    if (field === 'coordinates') { const c = v as { lat: number; lng: number }; return `${c.lat}, ${c.lng}`; }
    if (field === 'socialLinks') return Object.values(v as Record<string, string>).join(', ');
    if (typeof v === 'boolean') return tx(v ? 'gd.yes' : 'gd.no');
    if (field === 'operatingHours') return Object.entries(v as Hours).map(([d, w]) => `${tx(`gd.day.${d}`)} ${w!.open}–${w!.close}`).join(', ');
    if (typeof v === 'string' && DATED.test(v)) return when(v);
    return Array.isArray(v) ? v.join(', ') : String(v);
  };
  // Nothing to say when both sides read the same (no amenities before, none after).
  const worth = (i: HistoryItem) => i.changes.filter(c => LABEL[c.field] && show(c.field, c.from) !== show(c.field, c.to));
  if (failed && !items) return <ErrorState title={t('common.somethingWrong')} onRetry={() => load(1)} retryLabel={t('common.tryAgain')} />;
  if (!items) return <SkeletonCard lines={5} />;
  return (
    <Card className="p-5">
      <div role="group" aria-label={tx('gd.views')} className="mb-3 flex flex-wrap gap-2"><FilterChip selected={!checks} onClick={() => setChecks(false)}>{tx('gd.h.all')}</FilterChip><FilterChip selected={checks} onClick={() => setChecks(true)} data-testid="gd-history-checked">{tx('gd.h.checks')}</FilterChip></div>
      {!items.length && <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.h.none')}</p>}
      <ol className="divide-y divide-[var(--color-border-secondary)]" data-testid="gd-history">
        {items.map(i => (
          <li key={i.id} className="py-3">
            <div className="font-semibold">{(() => { const k = `gd.h.${i.action}`; const s = tx(k); return s && s !== 'undefined' && s !== k ? s : tx('gd.h.other'); })()}</div>
            <div className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.h.by', { who: i.by ?? tx('gd.h.someone'), when: when(i.at) })}</div>
            {i.reason && <p className="mt-1 text-sm [overflow-wrap:anywhere]">{tx(i.action === 'gym_directory_checked' ? 'gd.checked.note' : 'gd.reason')}: {['owner_declined', 'owner_withdrew', 'consent_conflict', 'owner_permission_missing'].includes(i.reason) ? tx(i.reason === 'owner_permission_missing' ? 'gd.problem.owner_permission_missing.merge' : `gd.problem.${i.reason}`) : i.reason}</p>}
            {worth(i).length > 0 && <ul className="mt-1 text-sm">{worth(i).map(c => <li key={c.field} className="[overflow-wrap:anywhere]"><span className="text-[var(--color-fg-tertiary)]">{tx(LABEL[c.field])}:</span> {show(c.field, c.from)} → {show(c.field, c.to)}</li>)}</ul>}
          </li>))}
      </ol>
      {more && <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => load(page + 1)}>{tx('gd.h.more')}</Button>}
    </Card>
  );
}

/** One listing: `id` null adds a new one. */
export function ListingEditor({ id, areas, onOpen, onBack, onChanged }: { id: string | null; areas: Area[]; onOpen: (id: string) => void; onBack: () => void; onChanged: () => void }) {
  const { token, t } = useApp(); const tx = useText(); const toast = useToast();
  const [listing, setListing] = useState<Listing | null>(null); const [saved, setSaved] = useState<Draft>(draftOf(null)); const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [failed, setFailed] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [errors, setErrors] = useState<Record<string, string>>({}); const [error, setError] = useState<string | null>(null); const focusAfterRender = useFocusAfterRender();
  const [tab, setTab] = useState<'details' | 'history'>('details'); const [map, setMap] = useState(false);
  const [dialog, setDialog] = useState<'publish' | 'unpublish' | 'operating' | 'separate' | 'permission' | 'archive' | 'checked' | 'preview' | null>(null); const [compare, setCompare] = useState<Match | null>(null); const [found, setFound] = useState<Match[] | null>(null);
  const [stale, setStale] = useState(false); const [kept, setKept] = useState<Record<string, unknown> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const changes = useMemo(() => changesOf(draft, saved), [draft, saved]);
  const dirty = Object.keys(changes).length > 0;

  /** Take the server's answer. What the person has typed and not saved stays, unless `all`. */
  const take = useCallback((l: Listing, all = false) => {
    setListing(l); const d = draftOf(l); setSaved(d); if (all) setDraft(d); setStale(false);
  }, []);
  const load = useCallback(async () => {
    if (!id || !token) return;
    setFailed(null);
    try { take(await directoryApi.get(token, id), true); } catch (e) { setFailed(tx(errorKey(e))); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token, take]);
  useEffect(() => { setListing(null); setSaved(draftOf(null)); setDraft(draftOf(null)); setTab('details'); setMap(false); setErrors({}); setError(null); setKept(null); setFound(null); setCompare(null); setDialog(null); setStale(false); load(); }, [id, load]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const acted = (l: Listing) => { take(l); onChanged(); };
  const leave = (go: () => void) => { if (!dirty || window.confirm(tx('gd.unsaved'))) go(); };
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

  async function save(notDuplicateOf: string[] = []) {
    if (!token) return;
    setBusy(true); setErrors({}); setError(null);
    try {
      const answered = notDuplicateOf.length ? { notDuplicateOf } : {};
      if (id && listing) { take(await directoryApi.edit(token, id, { ...changes, ...answered, version: listing.version }), true); setKept(null); toast.success(tx('gd.saved')); onChanged(); } else {
        const l = await directoryApi.create(token, { ...Object.fromEntries(Object.entries(bodyOf(draft)).filter(([, v]) => v !== null)), ...answered, checkedToday: draft.checkedToday });
        toast.success(tx('gd.saved')); onChanged(); onOpen(l.id);
      }
      setFound(null);
    } catch (e) {
      const code = errorCode(e); const body = errorBody(e) as { field?: string; reason?: string; platform?: Social; matches?: Match[] };
      if (code === 'possible_duplicate') { setFound(body.matches ?? []); return; }
      setFound(null);
      if (code === 'listing_changed') setStale(true);
      else if (code === 'invalid_field' && body.field) {
        const known = ['required', 'too_long', 'retired_area'].includes(body.reason ?? '') ? `gd.err.field.${body.reason}` : ['publicPhone', 'publicEmail', 'publicWebsite', 'coordinates', 'operatingHours', 'socialLinks'].includes(body.field) ? `gd.err.field.${body.field}` : 'gd.err.field';
        // Name the field (and, for social media, the site) in the message at the top too: "Some fields need attention"
        // alone left the owner guessing on 17 Dec.
        const site = body.field === 'socialLinks' && body.platform && (SOCIALS as readonly string[]).includes(body.platform) ? body.platform : null;
        const label = site ? tx(`gd.social.${site}`) : LABEL[body.field] ? tx(LABEL[body.field]) : null;
        setErrors({ [body.field]: site ? tx(site === 'whatsapp' ? 'gd.err.social.whatsapp' : 'gd.err.social.site', { site: tx(`gd.social.${site}`) }) : tx(known), ...(site ? { socialSite: site } : {}) });
        setError(label ? tx('gd.err.form.field', { field: label }) : tx('gd.err.form'));
        focusAfterRender(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]'));
      } else setError(tx(errorKey(e)));
    } finally { setBusy(false); }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const missing = (['name', 'infoSource'] as const).filter(k => !draft[k].trim());
    if (missing.length) {
      setErrors(Object.fromEntries(missing.map(k => [k, tx('gd.err.field.required')]))); setError(tx('gd.err.form'));
      focusAfterRender(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]'));
      return;
    }
    save();
  }
  async function notDuplicate(m: Match) {
    if (!token || !listing) return;
    try { acted(await directoryApi.act(token, listing.id, 'not-duplicate', { gymId: m.id })); toast.success(tx('gd.dup.remembered')); } catch (e) { setError(tx(errorKey(e))); }
  }

  const back = <button type="button" className="text-sm font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => leave(onBack)}>{tx('gd.back')}</button>;
  if (failed) return <div className="space-y-4">{back}<ErrorState title={failed} onRetry={load} retryLabel={t('common.tryAgain')} pageHeading /></div>;
  if (id && !listing) return <div className="space-y-4" aria-busy="true">{back}<SkeletonCard lines={6} /></div>;

  const merged = !!listing?.mergedIntoGymId; const archived = !!listing?.archivedAt; const manage = !!listing?.can.manage;
  // Not a draft any more, and the person is not a supervisor: they may read it, mark it checked and record the owner's answer.
  const locked = !!listing && !listing.can.edit;
  const published = listing?.listingVisibility === 'published';
  // Publishable now, or the policy accepts another reason and nothing but the missing permission stands in the way.
  const publishable = !!listing && (listing.publication.eligible || (listing.publication.acceptedBases.length > 1 && listing.publication.problems.every(x => x === 'owner_permission_missing')));
  const lat = Number(draft.lat); const lng = Number(draft.lng); const pinned = draft.lat.trim() !== '' && draft.lng.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng);
  const field = (k: 'name' | 'neighbourhood' | 'location' | 'publicPhone' | 'publicEmail' | 'publicWebsite' | 'infoSource' | 'amenities' | 'internalNotes', props: { type?: string; max?: number; hint?: string; required?: boolean } = {}) => (
    <Field label={tx(LABEL[k])} error={errors[k]} hint={props.hint} required={props.required}><Input type={props.type ?? 'text'} maxLength={props.max} value={draft[k]} disabled={locked} onChange={e => set({ [k]: e.target.value })} data-testid={`gd-${k}`} /></Field>
  );
  const details = (
    <form ref={formRef} id="gd-form" onSubmit={submit} noValidate className="space-y-4">
      <Section title={tx('gd.about')} hint={tx('gd.about.hint')}>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('name', { max: 160, required: true })}
          <AreaFields areas={areas} value={draft.place} disabled={locked} errors={errors} onChange={place => set({ place })} />
          {field('neighbourhood', { max: 120 })}{field('location', { max: 240 })}
          <div className="sm:col-span-2"><Field label={tx('gd.f.description')} error={errors.description}><Textarea rows={3} maxLength={2000} value={draft.description} disabled={locked} onChange={e => set({ description: e.target.value })} data-testid="gd-description" /></Field></div>
          <div className="sm:col-span-2">{field('amenities', { hint: tx('gd.f.amenities.hint') })}</div>
        </div>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={tx('gd.pin')} hint={tx('gd.pin.hint')}>
          <div className="grid grid-cols-2 gap-4">
            {(['lat', 'lng'] as const).map(k => <Field key={k} label={tx(`gd.f.${k}`)} error={k === 'lat' ? errors.coordinates : undefined}><Input inputMode="decimal" value={draft[k]} disabled={locked} aria-invalid={!!errors.coordinates} onChange={e => set({ [k]: e.target.value })} data-testid={`gd-${k}`} /></Field>)}
          </div>
          {!locked && <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" aria-expanded={map} onClick={() => setMap(m => !m)}>{tx(map ? 'gd.pin.hide' : 'gd.pin.place')}</Button>
            {(draft.lat || draft.lng) && <Button type="button" size="sm" variant="secondary" onClick={() => { set({ lat: '', lng: '' }); setMap(false); }}>{tx('gd.pin.clear')}</Button>}
          </div>}
          {map && <div className="mt-3"><LocationPicker startEmpty lat={pinned ? lat : null} lng={pinned ? lng : null} onChange={(a, b) => set({ lat: a.toFixed(6), lng: b.toFixed(6) })} /></div>}
        </Section>
        <Section title={tx('gd.contact')} hint={tx('gd.contact.hint')}><div className="space-y-4">{field('publicPhone', { type: 'tel' })}{field('publicEmail', { type: 'email', max: 160 })}{field('publicWebsite', { type: 'url', max: 300 })}</div></Section>
      </div>
      <Section title={tx('gd.social')} hint={tx('gd.social.hint')}>
        <div className="grid gap-4 sm:grid-cols-2">{SOCIALS.map(k => <Field key={k} label={tx(`gd.social.${k}`)}><Input value={draft.social[k] ?? ''} maxLength={300} disabled={locked} aria-invalid={!!errors.socialLinks && (errors.socialSite ? errors.socialSite === k : !!draft.social[k])} aria-describedby={errors.socialLinks && errors.socialSite === k ? 'gd-social-error' : undefined} onChange={e => set({ social: { ...draft.social, [k]: e.target.value } })} data-testid={`gd-social-${k}`} /></Field>)}</div>
        {errors.socialLinks && <p role="alert" id="gd-social-error" className="mt-2 text-sm text-[var(--color-error-700)]" data-testid="gd-social-error">{errors.socialLinks}</p>}
      </Section>
      <Section title={tx('gd.hours')} hint={tx('gd.hours.hint')}><fieldset disabled={locked}><legend className="sr-only">{tx('gd.hours')}</legend><HoursFields value={draft.hours} onChange={hours => set({ hours })} error={errors.operatingHours} /></fieldset></Section>
      <Section title={tx('gd.source')}>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('infoSource', { max: 300, required: true, hint: tx('gd.f.source.hint') })}
          {listing ? <div><div className="mb-1.5 text-sm font-medium">{tx('gd.col.checked')}</div><div className="py-2 text-sm"><Checked row={listing} />{listing.verification.nextDueAt && <div className="mt-1">{tx('gd.check.next', { date: joinedDate(listing.verification.nextDueAt) ?? '' })}</div>}{listing.checkedBy && <div>{tx('gd.check.by', { who: listing.checkedBy })}</div>}</div></div>
            : <Checkbox label={tx('gd.new.checked')} checked={draft.checkedToday} onChange={e => set({ checkedToday: e.target.checked })} data-testid="gd-new-checked" />}
        </div>
      </Section>
      <Section title={tx('gd.notes')} hint={tx('gd.notes.hint')}><Field label={tx('gd.notes')} error={errors.internalNotes}><Textarea rows={3} maxLength={2000} value={draft.internalNotes} disabled={locked} onChange={e => set({ internalNotes: e.target.value })} data-testid="gd-internalNotes" /></Field></Section>
      {!locked && <div className="flex justify-end"><Button type="submit" loading={busy} disabled={!!listing && !dirty} data-testid="gd-save-end">{tx('gd.save')}</Button></div>}
    </form>
  );
  // An action answers with the whole listing, so it waits for unsaved words to be saved first.
  const guarded = (open: () => void) => { if (dirty) { setError(tx('gd.saveFirst')); return; } setError(null); open(); };
  return (
    // relative: the hidden labels below are positioned from here, not from the page, which they would make taller than it is.
    <div className="relative space-y-4" data-testid="gd-editor">
      {back}
      <PageHeader title={listing?.name ?? tx('gd.new.title')}
        description={listing ? <span className="inline-flex flex-wrap items-center gap-2"><ListingBadges row={listing} />{merged ? tx('gd.state.merged', { name: listing.mergedInto?.name ?? '' }) : archived ? tx('gd.state.archived', { reason: listing.archiveReason ?? '' }) : tx(`gd.state.${listing.listingVisibility}`)} {listing.ownershipStatus === 'unclaimed' ? `${tx('gd.unclaimed')}.` : `${tx('gd.owned')}.`} <span className="text-[var(--color-fg-tertiary)]">{tx('gd.id')}: <span className="select-all [overflow-wrap:anywhere]">{listing.id}</span></span></span> : tx('gd.new.subtitle')}
        actions={<div className="flex flex-wrap gap-2">
          {listing && merged && <>{listing.mergedInto?.kind === 'listing' && <Button type="button" variant="secondary" onClick={() => onOpen(listing.mergedInto!.id)}>{tx('gd.state.mergedOpen', { name: listing.mergedInto.name })}</Button>}{manage && <Button type="button" variant="secondary" onClick={() => setDialog('separate')}>{tx('gd.separate')}</Button>}</>}
          {listing && archived && manage && <Button type="button" variant="secondary" onClick={() => setDialog('archive')} data-testid="gd-restore-open">{tx('gd.restore')}</Button>}
          {listing && <Button type="button" variant="secondary" onClick={() => guarded(() => setDialog('preview'))} data-testid="gd-preview-open">{tx('gd.preview')}</Button>}
          {listing && !merged && !archived && <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => guarded(() => setDialog('checked'))} data-testid="gd-checked-open">{tx('gd.checkedToday')}</Button>
            {manage && <Button type="button" variant="secondary" onClick={() => guarded(() => setDialog('archive'))} data-testid="gd-archive-open">{tx('gd.archive')}</Button>}
            {manage && <Button type="button" variant="secondary" disabled={busy || (!published && !publishable)} aria-describedby={!published && !publishable ? 'gd-why-not' : undefined} onClick={() => guarded(() => setDialog(published ? 'unpublish' : 'publish'))} data-testid="gd-visibility">{tx(published ? 'gd.unpublish' : 'gd.publish')}</Button>}
          </>}
          {!locked && tab === 'details' && <Button type="submit" form="gd-form" loading={busy} disabled={!!listing && !dirty} data-testid="gd-save">{tx('gd.save')}</Button>}
        </div>} />
      {listing && <Tabs idBase="gd" label={tx('gd.tabs')} value={tab} onChange={setTab} items={[{ key: 'details', label: tx('gd.tab.details') }, { key: 'history', label: tx('gd.tab.history') }]} />}
      {listing && locked && !merged && !archived && <Alert tone="info">{tx('gd.locked')}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {stale && <Alert tone="warning"><div className="font-semibold">{tx('gd.changed.title')}</div><div className="font-normal">{tx('gd.changed.body')}</div>
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => { setKept(dirty ? changes : null); load(); }} data-testid="gd-load-latest">{tx('gd.changed.load')}</Button></Alert>}
      {kept && <Alert tone="info"><div className="font-semibold">{tx('gd.changed.kept')}</div><ul className="font-normal" data-testid="gd-kept">{Object.entries(kept).map(([k, v]) => <li key={k} className="[overflow-wrap:anywhere]">{tx(LABEL[k] ?? 'gd.h.other')}: {AREA_FIELDS.includes(k) ? (areas.find(a => a.id === v)?.name ?? tx('gd.h.empty')) : typeof v === 'string' ? v : JSON.stringify(v)}</li>)}</ul></Alert>}
      <div aria-live="polite">{listing && !merged && !archived && listing.duplicates.length > 0 && (
        <Alert tone="warning"><div className="font-semibold">{tx('gd.dup.title')}</div>
          <ul className="mt-1 space-y-2 font-normal">{listing.duplicates.map(m => (
            <li key={m.id} className="flex flex-wrap items-center gap-2"><span className="[overflow-wrap:anywhere]">{m.name} ({[tx(`gd.kind.${m.kind}`), areaText(m.area), reasonsText(tx, m)].filter(Boolean).join(', ')})</span>
              {manage && <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.dup.compareNamed', { name: m.name })} onClick={() => guarded(() => setCompare(m))}>{tx('gd.dup.compare')}</Button>}
              <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.dup.notNamed', { name: m.name })} onClick={() => guarded(() => notDuplicate(m))}>{tx('gd.dup.not')}</Button></li>))}</ul></Alert>)}</div>
      {!listing ? <>{details}<p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.photos.new')}</p></> : <>
        <TabPanel idBase="gd" tabKey="details" active={tab === 'details'} className="space-y-4">
          {!merged && !archived && listing.missing.length > 0 && <Card className="p-5" data-testid="gd-missing"><h2 className="text-lg font-semibold">{tx('gd.missing')}</h2><p className="mt-1 text-sm">{listing.missing.map(k => tx(`gd.missing.${k}`)).join(', ')}</p></Card>}
          {!merged && !archived && listing.completeness && <Card className="p-5" data-testid="gd-profile-completeness">
            <h2 className="text-lg font-semibold">{tx('gd.cp.title')}</h2>
            <p className="mt-1"><span className="text-2xl font-extrabold tabular-nums">{listing.completeness.score}%</span> <span className="text-sm text-[var(--color-fg-tertiary)]">{tx(`gd.cp.class.${listing.completeness.class}`)}</span></p>
            {listing.completeness.missing.length > 0 && <ul className="mt-2 space-y-0.5 text-sm">{listing.completeness.missing.map(k => <li key={k}>{tx('gd.cp.item', { part: tx(`gd.cp.part.${k}`), weight: listing.completeness.weights[k] })}</li>)}</ul>}
            <p className="mt-2 text-xs text-[var(--color-fg-tertiary)]">{tx('gd.cp.about')}</p>
          </Card>}
          <Card className="p-5" data-testid="gd-owner-permission">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><h2 className="text-lg font-semibold">{tx('gd.own')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.own.about')}</p></div>
              {/* On a merged or archived record only a no can be recorded: a gym that objects never waits. */}
              <Button type="button" variant="secondary" onClick={() => guarded(() => setDialog('permission'))} data-testid="gd-permission-open">{tx(merged || archived ? 'gd.own.recordNo' : 'gd.own.record')}</Button>
            </div>
            <div className="mt-3" data-testid="gd-permission-status"><Badge tone={({ granted: 'success', declined: 'danger', withdrawn: 'danger', conflict: 'warning', none: 'gray' } as const)[listing.permission.status]}>{tx(`gd.own.status.${listing.permission.status}`)}</Badge></div>
            {listing.permission.conflict && <div className="mt-3" data-testid="gd-permission-conflict"><Alert tone="warning"><div className="font-semibold">{tx('gd.own.conflict.title')}</div>
              <p className="font-normal">{tx('gd.own.conflict.body')}</p>
              <ul className="mt-1 font-normal">{listing.permission.conflict.map(c => <li key={c.id} className="[overflow-wrap:anywhere]">{c.gym.id === listing.id ? tx('gd.own.thisRecord') : c.gym.name}: <span className="font-semibold">{tx(`gd.own.${c.decision}`)}</span>, {c.saidBy}, {joinedDate(c.decidedOn)}</li>)}</ul></Alert></div>}
            {listing.permission.history.length > 0 && <ul className="mt-3 space-y-2 text-sm" data-testid="gd-permission-history">{listing.permission.history.map(h => <li key={h.id} className="[overflow-wrap:anywhere]"><span className="font-semibold">{tx(`gd.own.${h.decision}`)}</span>: {h.saidBy}, {tx(`gd.own.how.${h.method}`).toLowerCase()}, {joinedDate(h.decidedOn)}{h.note ? `. ${h.note}` : ''} <span className="text-[var(--color-fg-tertiary)]">({tx('gd.own.recordedBy', { who: h.recordedBy ?? tx('gd.h.someone') })})</span>
              {h.from && <span className="ml-2"><Badge tone="gray">{tx('gd.own.fromMerged', { name: h.from.name })}</Badge></span>}
              {h.correctsId && <span className="ml-2"><Badge tone="info">{tx('gd.own.correction')}</Badge></span>}</li>)}</ul>}
            {!published && !merged && !archived && <p id="gd-why-not" className="mt-3 text-sm" data-testid="gd-why-not">{!publishable ? `${tx('gd.notYet')} ${listing.publication.problems.map(x => tx(`gd.problem.${x}`)).join(' ')}` : tx(manage ? 'gd.canPublish' : 'gd.canPublish.supervisor')}</p>}
          </Card>
          {listing.mergedRecords.length > 0 && <Card className="p-5" data-testid="gd-merged-records"><h2 className="text-lg font-semibold">{tx('gd.mergedRecords')}</h2>
            <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.mergedRecords.about')}</p>
            <ul className="mt-3 space-y-2 text-sm">{listing.mergedRecords.map(m => <li key={m.id} className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
              <span className="font-semibold">{m.name}</span>
              <span>{tx('gd.mergedRecords.line', { when: joinedDate(m.mergedAt) ?? '', answer: tx(`gd.own.status.${m.permission}`), checked: m.checkedAt ? (joinedDate(m.checkedAt) ?? '') : tx('gd.check.never') })}</span>
              <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.mergedRecords.openNamed', { name: m.name })} onClick={() => leave(() => onOpen(m.id))}>{tx('gd.open')}</Button></li>)}</ul></Card>}
          {!locked && <Card className="flex flex-wrap items-center justify-between gap-3 p-5"><div><h2 className="text-lg font-semibold">{tx('gd.opStatus')}</h2><div className="mt-1 text-sm"><Operates status={listing.operatingStatus} /></div></div>
            <Button type="button" variant="secondary" onClick={() => guarded(() => setDialog('operating'))} data-testid="gd-operating-open">{tx('gd.opStatus.change')}</Button></Card>}
          {details}
          <Photos listing={listing} token={token!} onChange={acted} />
        </TabPanel>
        <TabPanel idBase="gd" tabKey="history" active={tab === 'history'}><History id={listing.id} token={token!} version={listing.version} areas={areas} /></TabPanel>
      </>}
      {listing && dialog === 'publish' && <PublishDialog listing={listing} token={token!} onDone={acted} onClose={() => setDialog(null)} />}
      {listing && dialog === 'unpublish' && <UnpublishDialog listing={listing} token={token!} onDone={acted} onClose={() => setDialog(null)} />}
      {listing && dialog === 'operating' && <OperatingDialog listing={listing} token={token!} onDone={acted} onClose={() => setDialog(null)} />}
      {listing && dialog === 'separate' && <SeparateDialog listing={listing} token={token!} onDone={l => { take(l, true); onChanged(); }} onClose={() => setDialog(null)} />}
      {listing && dialog === 'permission' && <PermissionDialog listing={listing} token={token!} onDone={acted} onClose={() => setDialog(null)} />}
      {listing && dialog === 'archive' && <ArchiveDialog listing={listing} token={token!} onDone={l => { take(l, true); onChanged(); }} onClose={() => setDialog(null)} />}
      {listing && dialog === 'checked' && <CheckedDialog listing={listing} token={token!} onDone={acted} onClose={() => setDialog(null)} />}
      {listing && dialog === 'preview' && <PreviewDialog listing={listing} onClose={() => setDialog(null)} />}
      {listing && compare && <MergeDialog gyms={[{ ...compare }, asPairGym(listing)]} why={compare} token={token!} onClose={() => setCompare(null)} onDifferent={acted}
        onMerged={(from, kept2) => { onChanged(); if (from.id === listing.id) take(from, true); else if (kept2 === listing.id) load(); }} />}
      {found && <FoundDialog matches={found} busy={busy} onClose={() => setFound(null)} onSave={() => save(found.map(m => m.id))} onOpen={m => leave(() => { setFound(null); onOpen(m.id); })} />}
    </div>
  );
}
