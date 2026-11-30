'use client';
// Commercial Management Centre: registry-backed pickers, readable approval details, and the dialogs for
// registry changes, cohort edits and amendments to an arrangement. Nothing here charges or restricts a partner.
import { useMemo, useState } from 'react';
import { Arrangement, Cohort, commercialApi, CommercialRequest, Feature, PartnerType } from '@/lib/partner-commercial';
import { Alert, Badge, Button, Checkbox, Field, Input, Select, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { day, fromDateField, refusal, RequestDialog, Tc, useCom } from './common';

const PARTNER_TYPES: PartnerType[] = ['gym', 'trainer', 'vendor'];
export type GrantTerms = { features: Record<string, true>; limits: Record<string, number> };

/**
 * Choose what to grant from the feature registry: tick features, type limits. Search narrows the list.
 * Only built features for the given partner types are offered, so nothing unavailable can be promised.
 */
export function FeatureGrantPicker({ features, partnerTypes, value, onChange }: { features: Feature[]; partnerTypes: PartnerType[] | null; value: GrantTerms; onChange: (v: GrantTerms) => void }) {
  const { tc } = useCom();
  const [q, setQ] = useState('');
  const offered = useMemo(() => features.filter(f => f.status === 'active' && f.availability === 'implemented' && (!partnerTypes || f.partnerTypes.some(p => partnerTypes.includes(p)))), [features, partnerTypes]);
  const needle = q.trim().toLowerCase();
  const shown = offered.filter(f => !needle || f.nameEn.toLowerCase().includes(needle) || f.key.includes(needle));
  const toggle = (key: string) => {
    const next = { ...value.features };
    if (next[key]) delete next[key]; else next[key] = true;
    onChange({ ...value, features: next });
  };
  const setLimit = (key: string, v: string) => {
    const next = { ...value.limits };
    if (v.trim() === '' || !Number.isInteger(Number(v)) || Number(v) === 0) delete next[key]; else next[key] = Number(v);
    onChange({ ...value, limits: next });
  };
  const chosen = Object.keys(value.features).length + Object.keys(value.limits).length;
  return (
    <fieldset>
      <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.pick.legend')} <span className="font-normal text-[var(--color-fg-tertiary)]" data-testid="com-pick-count">{tc('com.pick.chosen', { n: chosen })}</span></legend>
      <div className="mt-2"><Input size="sm" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tc('com.pick.search')} aria-label={tc('com.pick.search')} data-testid="com-pick-search" /></div>
      <ul className="mt-2 max-h-64 divide-y divide-[var(--color-border-secondary)] overflow-y-auto rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)]" data-testid="com-pick-list">
        {!shown.length && <li className="px-4 py-3 text-sm text-[var(--color-fg-tertiary)]">{tc('com.pick.none')}</li>}
        {shown.map(f => (
          <li key={f.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-1.5">
            {f.entitlementType === 'boolean' ? (
              <Checkbox checked={Boolean(value.features[f.key])} onChange={() => toggle(f.key)} label={f.nameEn} description={f.key} data-testid={`com-pick-${f.key}`} />
            ) : (
              <>
                <label htmlFor={`com-pick-${f.key}`} className="min-w-0 py-2 text-sm"><span className="font-medium text-[var(--color-fg-primary)]">{f.nameEn}</span> <span className="block text-xs text-[var(--color-fg-quaternary)]">{f.key}{f.unit ? ` · ${f.unit}` : ''}</span></label>
                <Input id={`com-pick-${f.key}`} size="sm" className="w-36" type="number" min={-1} step={1} placeholder="—" title={tc('com.plans.draft.limitHint')}
                  value={f.key in value.limits ? String(value.limits[f.key]) : ''} onChange={e => setLimit(f.key, e.target.value)} data-testid={`com-pick-${f.key}`} />
              </>
            )}
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/* ── Readable request details ─────────────────────────────────────────────── */

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v);
function text(tc: Tc, locale: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (v === true) return tc('com.yes');
  if (v === false) return tc('com.no');
  if (v === -1) return tc('com.unlimited');
  if (isDate(v)) return day(v, locale);
  if (Array.isArray(v)) return v.length ? v.map(x => text(tc, locale, x)).join(', ') : '—';
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${text(tc, locale, x)}`).join('; ') || '—';
  return String(v);
}
/** A label for a field name: our words when we have them, otherwise the name spelled out. */
function label(tc: Tc, key: string): string {
  const known = tc(`com.field.${key}`);
  return known !== `com.field.${key}` ? known : key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
}
/** Flatten one level so "changes.defaultAccess" and "terms.percent" read as rows of their own. */
function rows(o: unknown): [string, unknown][] {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return [];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => ((k === 'changes' || k === 'terms') && v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>) : [[k, v] as [string, unknown]]));
}
const HIDDEN = new Set(['subjectType', 'subjectId', 'requestId', 'requestedBy', 'approvedBy', 'id', 'billingAccountId', 'previousOwnerId', 'previousBasis', 'previousPlanId', 'currentEndsAt', 'cohortId', 'planVersionId', 'versionId', 'planId', 'arrangementId', 'overrideId', 'memberId', 'subscriptionId', 'gymId', 'ownerUserId', 'planId', 'createdBy', 'window']);

/** What a request asks for, and after approval what changed, in words rather than raw data. */
export function RequestSummary({ request }: { request: CommercialRequest }) {
  const { tc, locale } = useCom();
  const affected = request.warnings.find(w => w.code === 'affected_partners') as { count?: number } | undefined;
  const asked = rows(request.payload).filter(([k]) => !HIDDEN.has(k));
  const before = Object.fromEntries(rows(request.before));
  const after = rows(request.after).filter(([k]) => !HIDDEN.has(k));
  const changed = after.filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k] ?? null));
  const cell = 'px-3 py-1.5 align-top';
  return (
    <div className="space-y-2 text-sm" data-testid={`com-request-summary-${request.id}`}>
      {(request.subjectName || affected) && (
        <p className="flex flex-wrap items-center gap-2">
          {request.subjectName && <span><span className="text-[var(--color-fg-tertiary)]">{tc('com.sum.partner')}:</span> <span className="font-medium">{request.subjectName}</span></span>}
          {affected && typeof affected.count === 'number' && <Badge tone="info">{tc('com.sum.affected', { n: affected.count })}</Badge>}
        </p>
      )}
      {request.status !== 'approved' && asked.length > 0 && (
        <table className="w-full rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] text-sm" data-testid={`com-request-asked-${request.id}`}>
          <caption className="sr-only">{tc('com.sum.asked')}</caption>
          <tbody>{asked.map(([k, v]) => <tr key={k}><th scope="row" className={`${cell} w-2/5 text-left font-medium text-[var(--color-fg-secondary)]`}>{label(tc, k)}</th><td className={cell}>{text(tc, locale, v)}</td></tr>)}</tbody>
        </table>
      )}
      {request.status === 'approved' && changed.length > 0 && (
        <table className="w-full rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] text-sm" data-testid={`com-request-diff-${request.id}`}>
          <caption className="sr-only">{tc('com.sum.changed')}</caption>
          <thead><tr><th scope="col" className={`${cell} text-left text-xs font-medium text-[var(--color-fg-tertiary)]`} /><th scope="col" className={`${cell} text-left text-xs font-medium text-[var(--color-fg-tertiary)]`}>{tc('com.sum.before')}</th><th scope="col" className={`${cell} text-left text-xs font-medium text-[var(--color-fg-tertiary)]`}>{tc('com.sum.after')}</th></tr></thead>
          <tbody>{changed.map(([k, v]) => <tr key={k}><th scope="row" className={`${cell} text-left font-medium text-[var(--color-fg-secondary)]`}>{label(tc, k)}</th><td className={cell}>{text(tc, locale, before[k])}</td><td className={`${cell} font-medium`}>{text(tc, locale, v)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

/* ── Registry: ask for a commercial change to a feature ───────────────────── */

export function FeatureChangeDialog({ feature, onClose, onSent }: { feature: Feature; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const [access, setAccess] = useState(feature.defaultAccess);
  const [availability, setAvailability] = useState(feature.availability);
  const [status, setStatus] = useState(feature.status);
  const [types, setTypes] = useState<PartnerType[]>(feature.partnerTypes);
  const changes: Record<string, unknown> = {
    ...(access !== feature.defaultAccess ? { defaultAccess: access } : {}), ...(availability !== feature.availability ? { availability } : {}),
    ...(status !== feature.status ? { status } : {}), ...(JSON.stringify([...types].sort()) !== JSON.stringify([...feature.partnerTypes].sort()) ? { partnerTypes: types } : {}),
  };
  return (
    <RequestDialog title={tc('com.feat.change.title', { name: feature.nameEn })} kind="feature_change" note={tc('com.feat.change.note')} valid={Object.keys(changes).length > 0 && types.length > 0}
      payload={() => ({ key: feature.key, changes })} onClose={onClose} onSent={onSent}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={tc('com.feat.field.defaultAccess')} hint={tc('com.feat.field.defaultAccessHint')}>
          <Select value={access} onChange={e => setAccess(e.target.value as 'included' | 'excluded')} data-testid="com-featchange-access"><option value="excluded">{tc('com.no')}</option><option value="included">{tc('com.yes')}</option></Select>
        </Field>
        <Field label={tc('com.feat.field.availability')}>
          <Select value={availability} onChange={e => setAvailability(e.target.value as 'implemented' | 'planned')} data-testid="com-featchange-availability"><option value="planned">{tc('com.feat.planned')}</option><option value="implemented">{tc('com.feat.implemented')}</option></Select>
        </Field>
        <Field label={tc('com.feat.field.status')}>
          <Select value={status} onChange={e => setStatus(e.target.value as 'active' | 'retired')} data-testid="com-featchange-status"><option value="active">{tc('com.state.active')}</option><option value="retired">{tc('com.state.retired')}</option></Select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.feat.field.partnerTypes')}</legend>
        <div className="mt-1 flex flex-wrap gap-4">{PARTNER_TYPES.map(p => <Checkbox key={p} checked={types.includes(p)} onChange={() => setTypes(x => (x.includes(p) ? x.filter(y => y !== p) : [...x, p]))} label={tc(`com.pt.${p}`)} />)}</div>
      </fieldset>
    </RequestDialog>
  );
}

/* ── Cohort: edit its definition (membership is always a request) ─────────── */

export function CohortEditDialog({ cohort, onClose, onSaved }: { cohort: Cohort; onClose: () => void; onSaved: () => void }) {
  const { token, tc } = useCom();
  const [f, setF] = useState({ name: cohort.name, description: cohort.description ?? '', priority: String(cohort.priority), partnerTypes: cohort.partnerTypes, status: cohort.status, reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (cohort.protected && f.reason.trim().length < 3) { setError(tc('com.reasonRequired')); return; }
    setBusy(true); setError(null);
    try {
      await commercialApi.updateCohort(token, cohort.id, { name: f.name.trim(), description: f.description.trim() || null, priority: Number(f.priority) || 0, partnerTypes: f.partnerTypes, status: f.status, reason: f.reason.trim() || undefined });
      onSaved();
    } catch (err) { setError(refusal(tc, err)); setBusy(false); }
  };
  const toggle = (p: PartnerType) => setF(x => ({ ...x, partnerTypes: x.partnerTypes.includes(p) ? x.partnerTypes.filter(y => y !== p) : [...x.partnerTypes, p] }));
  return (
    <Dialog open onClose={onClose} title={tc('com.cohort.edit.title', { name: cohort.name })} size="lg" testId="com-cohort-edit-dialog">
      <form onSubmit={save} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="com-form-error">{error}</span></Alert>}
        {cohort.protected && <Alert tone="info">{tc('com.cohort.edit.protected')}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('com.cohort.field.name')} required><Input value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} data-testid="com-cohort-edit-name" /></Field>
          <Field label={tc('com.cohort.field.priority')} hint={tc('com.cohort.field.priorityHint')}><Input type="number" min={0} max={1000} value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })} data-testid="com-cohort-edit-priority" /></Field>
          <Field label={tc('com.feat.field.status')}>
            <Select value={f.status} onChange={e => setF({ ...f, status: e.target.value as 'active' | 'retired' })} data-testid="com-cohort-edit-status"><option value="active">{tc('com.state.active')}</option><option value="retired">{tc('com.state.retired')}</option></Select>
          </Field>
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.cohort.field.partnerTypes')}</legend>
          <div className="mt-1 flex flex-wrap gap-4">{PARTNER_TYPES.map(p => <Checkbox key={p} checked={f.partnerTypes.includes(p)} onChange={() => toggle(p)} label={tc(`com.pt.${p}`)} />)}</div>
        </fieldset>
        <Field label={tc('com.cohort.field.description')}><Textarea rows={2} maxLength={300} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
        <Field label={tc('com.reason')} hint={tc('com.reasonHint')} required={cohort.protected}><Input value={f.reason} maxLength={500} onChange={e => setF({ ...f, reason: e.target.value })} data-testid="com-cohort-edit-reason" /></Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={!f.name.trim() || !f.partnerTypes.length} data-testid="com-cohort-edit-save">{tc('com.save')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/* ── Arrangement: end it, or amend it (the only way to change a commitment) ── */

export function ArrangementEndDialog({ arrangement, onClose, onSent }: { arrangement: Pick<Arrangement, 'id' | 'title' | 'protected'>; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const [date, setDate] = useState('');
  const [doc, setDoc] = useState('');
  return (
    <RequestDialog title={`${tc('com.arr.end.title')}: ${arrangement.title}`} kind="arrangement_end" note={tc('com.arr.end.note')}
      payload={() => ({ arrangementId: arrangement.id, endsAt: fromDateField(date), documentRef: doc.trim() || undefined })} onClose={onClose} onSent={onSent}>
      {arrangement.protected && <Alert tone="warning">{tc('com.arr.protectedNote')}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('com.arr.end.date')} required={arrangement.protected}><Input type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="com-request-date" /></Field>
        <Field label={tc('com.arr.field.document')} hint={tc('com.arr.field.documentHint')} required={arrangement.protected}><Input value={doc} maxLength={120} onChange={e => setDoc(e.target.value)} data-testid="com-request-document" /></Field>
      </div>
    </RequestDialog>
  );
}

export function ArrangementAmendDialog({ arrangement, features, onClose, onSent }: { arrangement: Arrangement; features: Feature[]; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const t = arrangement.terms as { percent?: number; features?: Record<string, true>; limits?: Record<string, number> };
  const [title, setTitle] = useState(arrangement.title);
  const [ends, setEnds] = useState('');
  const [percent, setPercent] = useState(typeof t.percent === 'number' ? String(t.percent) : '');
  const [grant, setGrant] = useState<GrantTerms>({ features: { ...(t.features ?? {}) }, limits: { ...(t.limits ?? {}) } });
  const [doc, setDoc] = useState('');
  const payload = () => ({
    arrangementId: arrangement.id, documentRef: doc.trim(), ...(title.trim() !== arrangement.title ? { title: title.trim() } : {}), ...(ends ? { endsAt: fromDateField(ends) } : {}),
    ...(arrangement.kind === 'discount' ? { terms: { ...arrangement.terms, percent: Number(percent) } } : {}), ...(arrangement.kind === 'feature_grant' ? { terms: grant } : {}),
  });
  return (
    <RequestDialog title={tc('com.arr.amend.title', { title: arrangement.title })} kind="arrangement_amend" effectiveField note={tc('com.arr.amend.note')} valid={Boolean(doc.trim()) && Boolean(title.trim())}
      payload={payload} onClose={onClose} onSent={onSent} effectiveRequired>
      {arrangement.protected && <Alert tone="warning">{tc('com.arr.protectedNote')}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('com.arr.field.title')} required><Input value={title} maxLength={120} onChange={e => setTitle(e.target.value)} data-testid="com-amend-title" /></Field>
        <Field label={tc('com.arr.amend.ends')}><Input type="date" value={ends} onChange={e => setEnds(e.target.value)} data-testid="com-amend-ends" /></Field>
        {arrangement.kind === 'discount' && <Field label={tc('com.arr.field.percent')}><Input type="number" min={1} max={100} value={percent} onChange={e => setPercent(e.target.value)} data-testid="com-amend-percent" /></Field>}
        <Field label={tc('com.arr.field.document')} hint={tc('com.arr.field.documentHint')} required><Input value={doc} maxLength={120} onChange={e => setDoc(e.target.value)} data-testid="com-request-document" /></Field>
      </div>
      {arrangement.kind === 'feature_grant' && <FeatureGrantPicker features={features} partnerTypes={null} value={grant} onChange={setGrant} />}
    </RequestDialog>
  );
}
