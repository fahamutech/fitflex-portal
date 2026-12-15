'use client';
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, ApiError, type KycChecklistItem, type KycDocument, type KycItemStatus, type MyKyc, type MyKycAgreement } from '@/lib/api';
import type { BadgeTone } from '@/lib/admin-utils';
import { MessageKey, messages } from '@/lib/i18n';
import { itemLabel as kycItemLabel } from '@/lib/kyc';
import { errorBody, errorCode, fmt } from '@/lib/vendor';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { Alert, Badge, Button, Card, CardContent, CardHeader, Checkbox, Field, Input, Select, Spinner } from '@/components/shared';
import { useApp } from '../../app/providers';

// What each document needs besides its file (functions: src/shared/partner-kyc-requirements.mjs, DOCUMENT_REQUIREMENTS).
const DOCS: Record<string, { types: string[]; fields: string[]; expires?: boolean }> = {
  owner_id: { types: ['national_id', 'passport'], fields: ['documentNumber'], expires: true },
  trainer_id: { types: ['national_id', 'passport'], fields: ['documentNumber'], expires: true },
  certification: { types: ['certification'], fields: ['issuer', 'documentNumber', 'issuedOn'], expires: true },
  representative_id: { types: ['national_id', 'passport'], fields: ['documentNumber'], expires: true },
  business_registration: { types: ['business_registration'], fields: ['documentNumber'] },
  tin_certificate: { types: ['tin_certificate'], fields: ['documentNumber'] },
  business_licence: { types: ['business_licence'], fields: ['documentNumber', 'issuer'], expires: true },
  vat_certificate: { types: ['vat_certificate'], fields: [] },
  representative_authority: { types: ['letter_of_authority', 'board_resolution'], fields: [] },
  event_permit: { types: ['event_permit'], fields: [], expires: true },
};
// The one person each partner type names, and the details asked for (PERSON_REQUIREMENTS).
const PERSON: Record<string, { role: string; fields: string[] }> = {
  gym_owner: { role: 'principal', fields: ['phone', 'email', 'address', 'relationship'] },
  vendor: { role: 'authorised_representative', fields: ['nationality', 'position'] },
  // A trainer is their own principal. Tanzanians give a NIDA number, others a passport (the server checks this).
  trainer: { role: 'principal', fields: ['phone', 'email', 'address'] },
};
export const COUNTRIES: Record<string, string> = { TZ: 'Tanzania', KE: 'Kenya', UG: 'Uganda', RW: 'Rwanda', BI: 'Burundi', CD: 'DR Congo' };
const RELATIONSHIPS = ['owner', 'co_owner', 'director', 'manager', 'employee', 'other'];
const VENDOR_POSITIONS = ['owner', 'co_owner', 'employee'];
const PROVIDERS: Record<string, string> = { mpesa: 'M-Pesa', airtel_money: 'Airtel Money', mixx: 'Mixx by Yas', halopesa: 'HaloPesa' };
const ITEM_TONE: Record<KycItemStatus, BadgeTone> = { complete: 'success', submitted: 'brand', missing: 'gray', incomplete: 'warning', file_missing: 'warning', rejected: 'danger', expired: 'danger', failed: 'danger', mismatch: 'warning' };
const CASE_TONE: Record<string, BadgeTone> = { draft: 'gray', submitted: 'brand', in_review: 'brand', info_requested: 'warning', approved: 'success', rejected: 'danger', suspended: 'danger' };
const DONE = new Set<KycItemStatus>(['complete', 'submitted']);
const FILE_MAX = 10 * 1024 * 1024;
const has = (key: string): key is MessageKey => key in messages.en;

type Kind = 'gym' | 'vendor' | 'trainer';
type Editable = (item: KycChecklistItem) => boolean;
type Ctx = { kyc: MyKyc; editable: Editable; onSaved: (next: MyKyc, notice?: string) => void; fail: (err: unknown) => string };

function useLabels() {
  const { t } = useApp();
  const item = (key: string) => {
    const field = key.split('.').pop() ?? key;
    const organizerKey = `organizer.kyc.item.${field}`;
    return has(organizerKey) ? t(organizerKey) : kycItemLabel(key);
  };
  return { item };
}

/** One checklist line: what it is, where it stands, and what is still needed. */
function ItemRow({ item, kind, children }: { item: KycChecklistItem; kind: Kind; children?: ReactNode }) {
  const { t } = useApp();
  const { item: label } = useLabels();
  const name = item.gymName ? fmt(t('pv.item.forGym'), { item: label(item.key), gym: item.gymName }) : label(item.key);
  // Items that live elsewhere: the gym's own profile and rate card, the shop's contact number and categories.
  const elsewhere = item.by === 'partner' && !DONE.has(item.status)
    ? (item.key.startsWith('operational.') || item.key === 'business.gym_location' ? 'manage'
      : item.key === 'business.contact' || item.key === 'marketplace.product_categories' ? 'profile'
      : item.key === 'professional.specialisation' ? 'trainerProfile' : null)
    : null;
  return (
    <li className="space-y-2 py-3" data-testid={`pv-item-${item.key}${item.gymId ? `-${item.gymId}` : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--color-fg-primary)]">{name}{item.optional && <span className="ml-1 text-xs font-normal text-[var(--color-fg-quaternary)]">· {t('pv.item.optional')}</span>}</p>
          {item.by === 'reviewer' && <p className="text-xs text-[var(--color-fg-quaternary)]">{t('pv.item.byFitflex')}</p>}
          {item.missingFields && item.missingFields.length > 0 && <p className="text-xs text-[var(--color-fg-tertiary)]">{fmt(t('pv.item.missingFields'), { fields: item.missingFields.map(f => label(f)).join(', ') })}</p>}
          {item.note && <p className="text-xs text-[var(--color-error-700)]">{item.note}</p>}
          {elsewhere === 'manage' && kind === 'gym' && <p className="text-xs text-[var(--color-fg-tertiary)]">{t('pv.item.fixInManage')} <Link className="underline" href="/owner/manage/">{t('pv.item.openManage')}</Link></p>}
          {elsewhere === 'trainerProfile' && kind === 'trainer' && <p className="text-xs text-[var(--color-fg-tertiary)]">{t('tr.ver.fixInProfile')} <Link className="underline" href="/trainer/profile/">{t('tr.ver.openProfile')}</Link></p>}
          {kind === 'trainer' && item.key === 'identity.idNumber' && item.status !== 'complete' && <p className="text-xs text-[var(--color-fg-tertiary)]">{t('tr.ver.idHint')}</p>}
          {elsewhere === 'profile' && kind === 'vendor' && <p className="text-xs text-[var(--color-fg-tertiary)]">{t('pv.item.fixInProfile')} <Link className="underline" href="/vendor/profile/">{t('pv.item.openProfile')}</Link></p>}
        </div>
        <Badge tone={ITEM_TONE[item.status] ?? 'gray'}>{t(`pv.item.status.${item.status}` as MessageKey)}</Badge>
      </div>
      {children}
    </li>
  );
}

function BusinessForm({ kyc, editable, onSaved, fail, items }: Ctx & { items: KycChecklistItem[] }) {
  const { t, token } = useApp();
  const c = kyc.case;
  const [form, setForm] = useState({
    legalName: c?.legalName ?? '', tradingName: c?.tradingName ?? '', registrationNumber: c?.registrationNumber ?? '', tin: c?.tin ?? '',
    line1: c?.registeredAddress?.line1 ?? '', city: c?.registeredAddress?.city ?? '', region: c?.registeredAddress?.region ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = items.some(editable);
  const field = (k: keyof typeof form) => ({ value: form[k], readOnly: !canEdit, onChange: (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value })), 'data-testid': `pv-business-${k}` });
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token || busy) return;
    setBusy(true); setError(null);
    try {
      onSaved(await api.myKycBusiness(token, {
        legalName: form.legalName.trim() || null, tradingName: form.tradingName.trim() || null, registrationNumber: form.registrationNumber.trim() || null, tin: form.tin.trim() || null,
        registeredAddress: form.line1.trim() || form.city.trim() ? { line1: form.line1.trim(), city: form.city.trim(), region: form.region.trim(), country: c?.registeredAddress?.country ?? 'TZ' } : null,
      }), t('pv.saved'));
    } catch (err) { setError(fail(err)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} noValidate className="space-y-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4">
      {error && <Alert tone="error">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('pv.business.legalName')}><Input {...field('legalName')} /></Field>
        <Field label={t('pv.business.tradingName')}><Input {...field('tradingName')} /></Field>
        <Field label={t('pv.business.registrationNumber')}><Input {...field('registrationNumber')} /></Field>
        <Field label={t('pv.business.tin')}><Input {...field('tin')} /></Field>
        <Field label={t('pv.business.line1')}><Input {...field('line1')} /></Field>
        <Field label={t('pv.business.city')}><Input {...field('city')} /></Field>
        <Field label={t('pv.business.region')}><Input {...field('region')} /></Field>
      </div>
      {canEdit && <Button type="submit" variant="secondary" loading={busy} data-testid="pv-business-save">{t('pv.business.save')}</Button>}
    </form>
  );
}

function PersonForm({ kyc, editable, onSaved, fail, items }: Ctx & { items: KycChecklistItem[] }) {
  const { t, token } = useApp();
  const spec = PERSON[kyc.partnerType];
  const person = kyc.people.find(p => p.role === spec?.role) ?? null;
  const extra = person as (typeof person & { relationship?: string | null }) | null;
  const [form, setForm] = useState({
    fullName: person?.fullName ?? '', nationality: person?.nationality ?? 'TZ', idType: person?.idType ?? 'nida', idNumber: person?.idNumber ?? '',
    position: person?.position ?? '', relationship: extra?.relationship ?? '', phone: person?.phone ?? '', email: person?.email ?? '',
    line1: person?.address?.line1 ?? '', city: person?.address?.city ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!spec) return null;
  const canEdit = items.some(editable);
  const asks = (f: string) => spec.fields.includes(f);
  const bind = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value })), 'data-testid': `pv-person-${k}` });
  const text = (k: keyof typeof form) => ({ ...bind(k), readOnly: !canEdit });
  const pick = (k: keyof typeof form) => ({ ...bind(k), disabled: !canEdit });
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token || busy) return;
    if (!form.fullName.trim()) { setError(t('pv.person.nameRequired')); return; }
    setBusy(true); setError(null);
    try {
      // The same body the app sends: only the details this partner type is asked for.
      onSaved(await api.myKycPerson(token, spec.role, {
        fullName: form.fullName.trim(), nationality: form.nationality || 'TZ', idType: form.idType, idNumber: form.idNumber.trim() || null,
        ...(asks('phone') ? { phone: form.phone.trim() || null } : {}),
        ...(asks('email') ? { email: form.email.trim() || null } : {}),
        ...(asks('address') ? { address: { line1: form.line1.trim(), city: form.city.trim(), country: 'TZ' } } : {}),
        ...(asks('position') ? { position: form.position || null } : {}),
        ...(asks('relationship') ? { relationship: form.relationship || null } : {}),
      }), t('pv.saved'));
    } catch (err) { setError(fail(err)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} noValidate className="space-y-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4">
      {error && <Alert tone="error">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('pv.person.fullName')} required><Input {...text('fullName')} /></Field>
        <Field label={t('pv.person.nationality')}><Select {...pick('nationality')}>{Object.entries(COUNTRIES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</Select></Field>
        <Field label={t('pv.person.idType')}><Select {...pick('idType')}><option value="nida">{t('pv.person.idType.nida')}</option><option value="passport">{t('pv.person.idType.passport')}</option></Select></Field>
        <Field label={t('pv.person.idNumber')}><Input {...text('idNumber')} /></Field>
        {asks('position') && <Field label={t('pv.person.position')}><Select {...pick('position')}><option value="">{t('pv.person.choose')}</option>{VENDOR_POSITIONS.map(v => <option key={v} value={v}>{t(`pv.person.role.${v}` as MessageKey)}</option>)}</Select></Field>}
        {asks('relationship') && <Field label={t('pv.person.relationship')}><Select {...pick('relationship')}><option value="">{t('pv.person.choose')}</option>{RELATIONSHIPS.map(v => <option key={v} value={v}>{t(`pv.person.role.${v}` as MessageKey)}</option>)}</Select></Field>}
        {asks('phone') && <Field label={t('pv.person.phone')}><Input type="tel" {...text('phone')} /></Field>}
        {asks('email') && <Field label={t('pv.person.email')}><Input type="email" {...text('email')} /></Field>}
        {asks('address') && <><Field label={t('pv.person.address')}><Input {...text('line1')} /></Field><Field label={t('pv.person.city')}><Input {...text('city')} /></Field></>}
      </div>
      {canEdit && <Button type="submit" variant="secondary" loading={busy} data-testid="pv-person-save">{t('pv.person.save')}</Button>}
    </form>
  );
}

/** A document's details and its file. The details are saved first; the file is uploaded on its own. Also used by the organizer checklist. */
export function DocumentEditor({ kyc, editable, onSaved, fail, item, onUnsaved }: Ctx & { item: KycChecklistItem; /** Told when typed details are not saved yet (the organizer form warns about them). */ onUnsaved?: (dirty: boolean) => void }) {
  const { t, token } = useApp();
  const { item: label } = useLabels();
  const key = item.requirementKey ?? '';
  const spec = DOCS[key];
  // The current document: the newest one that has not been replaced.
  const doc: KycDocument | null = kyc.documents.filter(d => d.requirementKey === key && d.status !== 'superseded').slice(-1)[0] ?? null;
  const [form, setForm] = useState({ docType: doc?.docType ?? spec?.types[0] ?? '', documentNumber: doc?.documentNumber ?? '', issuer: doc?.issuer ?? '', issuedOn: doc?.issuedOn?.slice(0, 10) ?? '', expiresOn: doc?.expiresOn?.slice(0, 10) ?? '' });
  const [busy, setBusy] = useState<'details' | 'file' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [savedForm, setSavedForm] = useState(form);
  const unsaved = JSON.stringify(form) !== JSON.stringify(savedForm);
  useEffect(() => { onUnsaved?.(unsaved); return () => onUnsaved?.(false); }, [unsaved, onUnsaved]);
  if (!spec) return null;
  const canEdit = editable(item);
  const asks = (f: string) => spec.fields.includes(f);
  const hasDetails = spec.fields.length > 0 || spec.types.length > 1 || !!spec.expires;
  const bind = (k: keyof typeof form) => ({ value: form[k], readOnly: !canEdit, onChange: (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value })), 'data-testid': `pv-doc-${key}-${k}` });

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!token || busy) return;
    if (form.issuedOn && form.expiresOn && form.expiresOn <= form.issuedOn) { setError(t('pv.doc.datesWrong')); return; }
    setBusy('details'); setError(null);
    try {
      onSaved(await api.myKycDocumentDetails(token, key, {
        docType: form.docType,
        ...(asks('documentNumber') ? { documentNumber: form.documentNumber.trim() || null } : {}),
        ...(asks('issuer') ? { issuer: form.issuer.trim() || null } : {}),
        ...(asks('issuedOn') ? { issuedOn: form.issuedOn || null } : {}),
        ...(spec.expires ? { expiresOn: form.expiresOn || null } : {}),
      }), t('pv.saved'));
      setSavedForm(form);
    } catch (err) { setError(fail(err)); } finally { setBusy(null); }
  }
  async function upload(file: File | undefined) {
    if (!file || !token || busy) return;
    if (file.size > FILE_MAX) { setError(t('pv.doc.tooBig')); return; }
    setBusy('file'); setError(null);
    try { onSaved(await api.myKycUploadDocument(token, key, file), t('pv.doc.uploaded')); }
    catch (err) { setError(fail(err)); } finally { setBusy(null); }
  }
  return (
    <div className="space-y-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4" data-testid={`pv-doc-${key}`}>
      {error && <Alert tone="error">{error}</Alert>}
      {hasDetails && (
        <form onSubmit={saveDetails} noValidate className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {spec.types.length > 1 && <Field label={t('pv.doc.type')}><Select value={form.docType} disabled={!canEdit} onChange={e => setForm(f => ({ ...f, docType: e.target.value }))} data-testid={`pv-doc-${key}-docType`}>{spec.types.map(ty => <option key={ty} value={ty}>{has(`pv.doc.type.${ty}`) ? t(`pv.doc.type.${ty}` as MessageKey) : kycItemLabel(ty)}</option>)}</Select></Field>}
            {asks('documentNumber') && <Field label={t('pv.doc.number')}><Input {...bind('documentNumber')} /></Field>}
            {asks('issuer') && <Field label={t('pv.doc.issuer')}><Input {...bind('issuer')} /></Field>}
            {asks('issuedOn') && <Field label={t('pv.doc.issuedOn')}><Input type="date" {...bind('issuedOn')} /></Field>}
            {spec.expires && <Field label={t('pv.doc.expiresOn')}><Input type="date" {...bind('expiresOn')} /></Field>}
          </div>
          {canEdit && <Button type="submit" variant="secondary" size="sm" className="min-h-11" loading={busy === 'details'} disabled={busy === 'file'} data-testid={`pv-doc-${key}-save`}>{t('pv.doc.saveDetails')}</Button>}
        </form>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {doc?.hasFile && <span className="text-xs text-[var(--color-fg-tertiary)]" data-testid={`pv-doc-${key}-file-name`}>{doc.fileName || t('pv.doc.onFile')}</span>}
        {canEdit && (
          <>
            <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid={`pv-doc-${key}-file`}
              onChange={e => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
            <Button type="button" variant="secondary" size="sm" className="min-h-11" loading={busy === 'file'} disabled={busy === 'details'} aria-label={fmt(t('pv.doc.uploadFor'), { item: label(item.key) })} onClick={() => input.current?.click()} data-testid={`pv-doc-${key}-upload`}>{t(doc?.hasFile ? 'pv.doc.replace' : 'pv.doc.upload')}</Button>
            <span className="text-xs text-[var(--color-fg-quaternary)]">{t('pv.doc.rules')}</span>
          </>
        )}
      </div>
    </div>
  );
}

function PayoutAccounts({ kyc, editable, onSaved, fail, item, onUnsure }: Ctx & { item: KycChecklistItem; onUnsure: () => void }) {
  const { t, token } = useApp();
  const [form, setForm] = useState({ method: 'mobile_money' as 'bank' | 'mobile_money', provider: 'mpesa', accountName: '', accountNumber: '', branch: '' });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remove, setRemove] = useState<{ id: string; last: string } | null>(null);
  const canEdit = editable(item);
  const accounts = kyc.settlementAccounts.filter(a => a.status !== 'disabled');
  // Only the last digits are ever shown.
  const last = (n: string) => n.replace(/\s/g, '').slice(-3);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!token || busy) return;
    setBusy(true); setError(null);
    try {
      // The server answers the new account only: the record (and its checklist) is read again.
      await api.myKycAddSettlementAccount(token, { method: form.method, provider: form.provider.trim(), accountName: form.accountName.trim(), accountNumber: form.accountNumber.trim(), ...(form.method === 'bank' && form.branch.trim() ? { branch: form.branch.trim() } : {}) });
      onSaved(await api.myKyc(token), t('pv.saved'));
      setAdding(false); setForm(f => ({ ...f, accountName: '', accountNumber: '', branch: '' }));
    } catch (err) {
      if (err instanceof ApiError) setError(fail(err));
      // No answer: the account may have been added. Show the list rather than adding it twice.
      else { setAdding(false); onUnsure(); }
    } finally { setBusy(false); }
  }
  async function confirmRemove() {
    if (!token || !remove || busy) return;
    setBusy(true); setError(null);
    try { await api.myKycRemoveSettlementAccount(token, remove.id); onSaved(await api.myKyc(token), t('pv.saved')); setRemove(null); }
    catch (err) { setError(fail(err)); setRemove(null); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4" data-testid="pv-payout">
      {error && <Alert tone="error">{error}</Alert>}
      {accounts.length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]">{t('pv.payout.none')}</p> : (
        <ul className="space-y-2" data-testid="pv-payout-list">
          {accounts.map(a => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{fmt(t('pv.payout.ending'), { provider: PROVIDERS[a.provider] ?? a.provider, last: last(a.accountNumber), name: a.accountName })}</span>
              <span className="flex items-center gap-2">
                {a.isPrimary && <Badge tone="success">{t('pv.payout.primary')}</Badge>}
                <Badge tone={a.status === 'verified' ? 'success' : a.status === 'rejected' ? 'danger' : 'gray'}>{t(`pv.payout.status.${a.status}` as MessageKey)}</Badge>
                {canEdit && a.status !== 'verified' && <Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={fmt(t('pv.payout.removeFor'), { last: last(a.accountNumber) })} onClick={() => setRemove({ id: a.id, last: last(a.accountNumber) })} data-testid={`pv-payout-remove-${a.id}`}>{t('pv.payout.remove')}</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && !adding && <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => { setError(null); setAdding(true); }} data-testid="pv-payout-add">{t('pv.payout.add')}</Button>}
      {canEdit && adding && (
        <form onSubmit={add} noValidate className="grid gap-3 sm:grid-cols-2" data-testid="pv-payout-form">
          <Field label={t('pv.payout.method')} required>
            <Select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value as 'bank' | 'mobile_money', provider: e.target.value === 'bank' ? '' : 'mpesa' }))} data-testid="pv-payout-method"><option value="mobile_money">{t('pv.payout.mobileMoney')}</option><option value="bank">{t('pv.payout.bank')}</option></Select>
          </Field>
          <Field label={t(form.method === 'bank' ? 'pv.payout.bankName' : 'pv.payout.provider')} required>
            {form.method === 'mobile_money'
              ? <Select value={form.provider} onChange={e => setForm(f => ({ ...f, provider: e.target.value }))} data-testid="pv-payout-provider">{Object.entries(PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              : <Input value={form.provider} onChange={e => setForm(f => ({ ...f, provider: e.target.value }))} data-testid="pv-payout-provider" />}
          </Field>
          <Field label={t('pv.payout.accountName')} required><Input autoComplete="off" value={form.accountName} onChange={e => setForm(f => ({ ...f, accountName: e.target.value }))} data-testid="pv-payout-name" /></Field>
          <Field label={t('pv.payout.accountNumber')} required><Input autoComplete="off" inputMode="numeric" value={form.accountNumber} onChange={e => setForm(f => ({ ...f, accountNumber: e.target.value }))} data-testid="pv-payout-number" /></Field>
          {form.method === 'bank' && <Field label={t('pv.payout.branch')}><Input value={form.branch} onChange={e => setForm(f => ({ ...f, branch: e.target.value }))} data-testid="pv-payout-branch" /></Field>}
          <p className="text-xs text-[var(--color-fg-quaternary)] sm:col-span-2">{t('pv.payout.note')}</p>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" loading={busy} disabled={!form.accountName.trim() || !form.accountNumber.trim() || !form.provider.trim()} data-testid="pv-payout-submit">{t('pv.payout.addSubmit')}</Button>
            <Button type="button" variant="secondary" onClick={() => setAdding(false)} disabled={busy}>{t('common.cancel')}</Button>
          </div>
        </form>
      )}
      <ConfirmDialog open={!!remove} onClose={() => { if (!busy) setRemove(null); }} onConfirm={confirmRemove} busy={busy}
        title={t('pv.payout.removeTitle')} description={fmt(t('pv.payout.removeBody'), { last: remove?.last ?? '' })} confirmLabel={t('pv.payout.remove')} cancelLabel={t('common.cancel')} />
    </div>
  );
}

function Agreements({ editable, onSaved, fail, items }: Ctx & { items: KycChecklistItem[] }) {
  const { t, token, locale } = useApp();
  const [agreements, setAgreements] = useState<MyKycAgreement[] | null>(null);
  const [reading, setReading] = useState<MyKycAgreement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { if (token) api.myKycAgreements(token, locale).then(r => setAgreements(r.agreements ?? [])).catch(() => setAgreements([])); }, [token, locale]);
  useEffect(() => { load(); }, [load]);
  const canEdit = items.some(editable);
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  async function accept(a: MyKycAgreement) {
    if (!token || busy) return;
    setBusy(a.agreementType); setError(null);
    try { onSaved(await api.myKycAcceptAgreement(token, { agreementType: a.agreementType, version: a.version })); load(); }
    catch (err) { setError(fail(err)); } finally { setBusy(null); }
  }
  return (
    <div className="space-y-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4" data-testid="pv-agreements">
      {error && <Alert tone="error">{error}</Alert>}
      <p className="text-xs text-[var(--color-fg-quaternary)]">{t('pv.agree.draftNote')}</p>
      {agreements == null ? <Spinner className="h-5 w-5" /> : agreements.map(a => (
        <div key={a.agreementType} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between" data-testid={`pv-agreement-${a.agreementType}`}>
          <Checkbox label={fmt(t('pv.agree.accept'), { title: a.title })} description={a.acceptedAt ? fmt(t('pv.agree.accepted'), { date: date(a.acceptedAt) }) : a.reference}
            checked={!!a.acceptedAt} disabled={!!a.acceptedAt || !canEdit || busy === a.agreementType} onChange={e => { if (e.target.checked) void accept(a); }} />
          <Button type="button" variant="link" size="sm" onClick={() => setReading(a)} data-testid={`pv-agreement-read-${a.agreementType}`}>{t('pv.agree.read')}</Button>
        </div>
      ))}
      <Dialog open={!!reading} onClose={() => setReading(null)} title={reading?.title ?? ''} description={reading?.reference} size="lg">
        <div className="space-y-3 px-6 py-4 text-sm text-[var(--color-fg-secondary)]">
          {reading?.sections.map((s, i) => (<section key={i}><h3 className="font-semibold text-[var(--color-fg-primary)]">{s.heading}</h3><p className="mt-1 whitespace-pre-line">{s.text}</p></section>))}
        </div>
        <DialogFooter><Button variant="secondary" onClick={() => setReading(null)}>{t('common.close')}</Button></DialogFooter>
      </Dialog>
    </div>
  );
}

/**
 * A partner's own verification record (the app's Verification centre) for a gym owner or a vendor business owner:
 * every checklist section the server sends, an editor for what the partner provides, and submit / withdraw.
 * The server decides what may change: a record under review is read-only, and "more information needed" reopens
 * only the items that are not done.
 */
export function PartnerVerification({ kind }: { kind: Kind }) {
  const { t, token } = useApp();
  const { item: label } = useLabels();
  const [kyc, setKyc] = useState<MyKyc | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<'submit' | 'withdraw' | null>(null);
  const [busy, setBusy] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  const [missingHint, setMissingHint] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { setKyc(await api.myKyc(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const fail = useCallback((err: unknown): string => {
    if (!(err instanceof ApiError)) return t('pv.err.network');
    const key = `pv.err.${errorCode(err)}`;
    return has(key) ? t(key) : t('pv.err.generic');
  }, [t]);
  const onSaved = useCallback((next: MyKyc, text?: string) => { setKyc(next); setMissingHint(null); setTopError(null); if (text) setNotice({ tone: 'success', text }); }, []);

  if (failed) return <div data-testid="pv-failed"><Alert tone="error">{t('pv.loadFailed')} <button className="underline" onClick={load}>{t('pv.retry')}</button></Alert></div>;
  if (!kyc) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const status = kyc.case?.status ?? 'draft';
  const editableAll = !kyc.case || status === 'draft';
  const infoRequested = status === 'info_requested';
  const editable: Editable = item => item.by === 'partner' && (editableAll || (infoRequested && item.status !== 'complete'));
  const ctx: Ctx = { kyc, editable, onSaved, fail };
  const missing = missingHint ?? kyc.checklist.missing ?? [];
  const ready = kyc.checklist.readyToSubmit && missing.length === 0;
  const hint = status === 'draft' ? 'pv.status.draftHint' : status === 'info_requested' ? 'pv.status.infoHint' : status === 'approved' ? (kind === 'trainer' ? 'tr.ver.approvedHint' : 'pv.status.approvedHint') : status === 'submitted' || status === 'in_review' ? 'pv.status.waitingHint' : null;

  async function act(kindOf: 'submit' | 'withdraw') {
    if (!token || busy) return;
    setBusy(true); setTopError(null);
    try {
      setKyc(await (kindOf === 'submit' ? api.myKycSubmit(token) : api.myKycWithdraw(token)));
      setConfirm(null); setMissingHint(null);
      setNotice({ tone: 'success', text: t(kindOf === 'submit' ? 'pv.submitted' : 'pv.withdrawn') });
    } catch (err) {
      setConfirm(null);
      if (errorCode(err) === 'kyc_incomplete') { setMissingHint(errorBody<{ missing?: string[] }>(err)?.missing ?? []); await load(); }
      else setTopError(fail(err));
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-6" data-testid="pv-root">
      <Card>
        <CardContent className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs text-[var(--color-fg-tertiary)]">{t('pv.status')}</p>
            <p data-testid="pv-status"><Badge tone={CASE_TONE[status] ?? 'gray'}>{t(`pv.status.${status}` as MessageKey)}</Badge></p>
            {hint && <p className="text-sm text-[var(--color-fg-quaternary)]">{t(hint as MessageKey)}</p>}
          </div>
          {status === 'submitted' && <Button variant="secondary" onClick={() => setConfirm('withdraw')} data-testid="pv-withdraw">{t('pv.withdraw')}</Button>}
        </CardContent>
      </Card>
      {(kyc.case?.reasonNote) && (status === 'info_requested' || status === 'rejected' || status === 'suspended') && (
        <div data-testid="pv-review-note"><Alert tone="warning"><span className="font-semibold">{t('pv.reviewNote')}:</span> {kyc.case.reasonNote}</Alert></div>
      )}

      {kyc.checklist.sections.map(section => {
        const done = section.items.filter(i => DONE.has(i.status)).length;
        const titleKey = `pv.section.${section.key}`;
        const personItem = (section.key === 'identity' || section.key === 'representative') ? section.items.find(i => !i.requirementKey) : undefined;
        return (
          <Card key={section.key} data-testid={`pv-section-${section.key}`}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{has(titleKey) ? t(titleKey) : section.key}</h2>
                <span className="text-sm text-[var(--color-fg-quaternary)]">{fmt(t('pv.progress'), { done, total: section.items.length })}</span>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {section.key === 'business' && <BusinessForm {...ctx} items={section.items.filter(i => !i.requirementKey && i.key !== 'business.contact' && i.key !== 'business.gym_location')} />}
              {personItem && <PersonForm {...ctx} items={section.items.filter(i => !i.requirementKey)} />}
              <ul className="divide-y divide-[var(--color-border-secondary)]">
                {section.items.map(item => (
                  <ItemRow key={`${item.key}:${item.gymId ?? ''}`} item={item} kind={kind}>
                    {item.requirementKey && DOCS[item.requirementKey] ? <DocumentEditor {...ctx} item={item} />
                      : item.key.endsWith('settlement') || item.key.endsWith('payout_account') ? <PayoutAccounts {...ctx} item={item} onUnsure={() => { setNotice({ tone: 'warning', text: t('pv.payout.unsure') }); void load(); }} />
                      : null}
                  </ItemRow>
                ))}
              </ul>
              {section.key === 'agreements' && <Agreements {...ctx} items={section.items} />}
            </CardContent>
          </Card>
        );
      })}

      {topError && <div data-testid="pv-error"><Alert tone="error">{topError}</Alert></div>}
      {notice && <div role="status" data-testid="pv-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {(editableAll || infoRequested) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="pv-missing">{!ready && missing.length > 0 ? fmt(t('pv.missing'), { items: missing.map(label).join(', ') }) : null}</p>
          <Button size="lg" disabled={!ready} onClick={() => setConfirm('submit')} data-testid="pv-submit">{t('pv.submit')}</Button>
        </div>
      )}
      <ConfirmDialog open={confirm === 'submit'} onClose={() => { if (!busy) setConfirm(null); }} onConfirm={() => void act('submit')} tone="primary" busy={busy}
        title={t('pv.submitTitle')} description={t('pv.submitBody')} confirmLabel={t('pv.submit')} cancelLabel={t('common.cancel')} />
      <ConfirmDialog open={confirm === 'withdraw'} onClose={() => { if (!busy) setConfirm(null); }} onConfirm={() => void act('withdraw')} tone="primary" busy={busy}
        title={t('pv.withdrawTitle')} description={t('pv.withdrawBody')} confirmLabel={t('pv.withdraw')} cancelLabel={t('common.cancel')} />
    </div>
  );
}
