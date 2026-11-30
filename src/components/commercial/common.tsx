'use client';
// Commercial Management Centre: pieces every section shares. Nothing here charges or restricts a partner.
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { ApiError } from '@/lib/api';
import type { MessageKey } from '@/lib/i18n';
import { commercialApi, DatedState, PartnerRow, PartnerType, Plan, Warning } from '@/lib/partner-commercial';
import { Alert, Badge, Button, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';

export type Tc = (key: string, vars?: Record<string, string | number>) => string;
const fill = (text: string, vars?: Record<string, string | number>) =>
  (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

/** What every section needs: the session, a translator with {placeholders}, and what this person may do. */
export function useCom() {
  const { token, t, locale, user, hasPermission } = useApp();
  const tc: Tc = useCallback((key, vars) => fill(t(key as MessageKey) || key, vars), [t]);
  return {
    token, tc, locale, userId: user?.id ?? null,
    canPrepare: hasPermission('partner_commercial'),
    canApprove: hasPermission('partner_commercial_approve'),
  };
}

const TZ = 'Africa/Dar_es_Salaam';
export const day = (iso: string | null | undefined, locale: string) =>
  (iso ? new Date(iso).toLocaleDateString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '');
export const dayTime = (iso: string | null | undefined, locale: string) =>
  (iso ? new Date(iso).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '');
export const tzs = (n: number, locale: string) => `TZS ${n.toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB')}`;
/** A date typed into a date field → the start of that day in Dar es Salaam, as ISO (empty → null). */
export const fromDateField = (v: string) => (v ? new Date(`${v}T00:00:00+03:00`).toISOString() : null);

/** The text for an API refusal: a known code if we have words for it, the code itself otherwise. */
export function refusal(tc: Tc, err: unknown): string {
  if (!(err instanceof ApiError)) return tc('com.err.generic');
  if (err.status === 403) {
    const code = (err.body as { error?: string } | null)?.error;
    return code === 'own_request' ? tc('com.appr.ownRefused') : tc('com.forbidden');
  }
  const b = err.body as { error?: string; field?: string; stillPending?: boolean } | null;
  if (b?.error === 'reason_required') return tc('com.reasonRequired');
  // Refusals we have words for (a protected commitment, a missing document, a registry change that needs approval).
  if (b?.error && tc(`com.refused.${b.error}`) !== `com.refused.${b.error}`) return tc(`com.refused.${b.error}`, { title: String((b as { arrangementTitle?: string }).arrangementTitle ?? ''), committed: String((b as { committed?: unknown }).committed ?? '') });
  if (b?.stillPending) return tc('com.appr.stillPending', { code: b.error ?? '' });
  if (b?.error) return tc('com.err.code', { code: b.field ? `${b.error} (${b.field})` : b.error });
  return tc('com.err.generic');
}

const STATE_TONE: Record<string, 'success' | 'warning' | 'gray' | 'danger' | 'info' | 'brand'> = {
  in_force: 'success', approved: 'success', active: 'success', scheduled: 'info', waiting: 'warning', pending: 'warning', draft: 'gray',
  ended: 'gray', expired: 'gray', retired: 'gray', withdrawn: 'gray', revoked: 'danger', cancelled: 'danger', rejected: 'danger', not_approved: 'gray',
};
export function StateBadge({ state, tc }: { state: DatedState | string; tc: Tc }) {
  return <Badge tone={STATE_TONE[state] ?? 'gray'} dot>{tc(`com.state.${state}`)}</Badge>;
}

/** Loading, a failure with a retry, or the content. */
export function Loadable<T>({ load, deps, children, tc, testId }: { load: () => Promise<T>; deps: unknown[]; children: (data: T, reload: () => void) => ReactNode; tc: Tc; testId?: string }) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    load().then(d => { if (live) setData(d); }).catch((e) => {
      if (!live) return;
      setError(e instanceof ApiError && e.status === 403 ? tc('com.forbidden') : e instanceof ApiError && e.status === 404 ? tc('com.notAvailable') : tc('com.loadError'));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick(n => n + 1), []);
  if (error) {
    return (
      <Alert tone="error">
        <span data-testid={testId ? `${testId}-error` : undefined}>{error}</span>{' '}
        <button className="underline" onClick={reload}>{tc('com.retry')}</button>
      </Alert>
    );
  }
  if (data === null) return <div className="flex h-32 items-center justify-center" role="status" aria-label={tc('com.loading')}><Spinner className="h-6 w-6" /></div>;
  return <>{children(data, reload)}</>;
}

export function WarningList({ warnings, tc }: { warnings: Warning[]; tc: Tc }) {
  // How many partners it reaches is shown with the request itself, not as a warning.
  const shown = (warnings ?? []).filter(w => w.code !== 'affected_partners');
  if (!shown.length) return null;
  return (
    <Alert tone="warning">
      <p className="font-semibold">{tc('com.appr.warnings')}</p>
      <ul className="mt-1 list-disc pl-5 font-normal">
        {shown.map((w, i) => <li key={`${w.code}-${i}`} data-testid={`com-warning-${w.code}`}>{tc(`com.warn.${w.code}`)}</li>)}
      </ul>
    </Alert>
  );
}

/**
 * The form every commercial change goes through: its own fields, a reason, and "Send for approval".
 * It only ever creates a request. Nothing changes until someone else approves it.
 */
export function RequestDialog({
  title, kind, payload, children, onClose, onSent, valid = true, effectiveField = false, effectiveRequired = false, note, testId,
}: {
  title: string; kind: string; payload: () => Record<string, unknown>; children?: ReactNode; onClose: () => void; onSent: () => void;
  valid?: boolean; effectiveField?: boolean; effectiveRequired?: boolean; note?: ReactNode; testId?: string;
}) {
  const { token, tc } = useCom();
  const [reason, setReason] = useState('');
  const [effective, setEffective] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (reason.trim().length < 3) { setError(tc('com.reasonRequired')); return; }
    setBusy(true);
    setError(null);
    try {
      await commercialApi.createRequest(token, { kind, payload: payload(), reason: reason.trim(), effectiveFrom: effectiveField ? fromDateField(effective) : undefined });
      onSent();
    } catch (err) {
      setError(refusal(tc, err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={title} size="lg" testId={testId ?? `com-request-${kind}`}>
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="com-request-error">{error}</span></Alert>}
        {note && <p className="text-sm text-[var(--color-fg-tertiary)]">{note}</p>}
        {children}
        {effectiveField && (
          <Field label={tc('com.plans.submit.effective')} hint={tc(effectiveRequired ? 'com.effectiveRequiredHint' : 'com.plans.submit.effectiveHint')} required={effectiveRequired}>
            <Input type="date" value={effective} onChange={e => setEffective(e.target.value)} data-testid="com-request-effective" />
          </Field>
        )}
        <Field label={tc('com.reason')} hint={tc('com.reasonHint')} required>
          <Textarea rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} data-testid="com-request-reason" />
        </Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={!valid || (effectiveRequired && !effective)} data-testid="com-request-send">{tc('com.send')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/** Search for a partner by name, email or phone and pick one. */
export function PartnerPicker({ onPick, partnerType, autoSearch = false }: { onPick: (p: PartnerRow) => void; partnerType?: PartnerType; autoSearch?: boolean }) {
  const { token, tc } = useCom();
  const [q, setQ] = useState('');
  const [type, setType] = useState<string>(partnerType ?? '');
  const [rows, setRows] = useState<PartnerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const search = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try { setRows((await commercialApi.partners(token, q.trim(), type || undefined)).items); } catch (e) { setError(refusal(tc, e)); } finally { setBusy(false); }
  }, [token, q, type, tc]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoSearch) void search(); }, [autoSearch]);
  return (
    <div className="space-y-3">
      {/* Not a <form>: the picker also sits inside request forms, and forms cannot be nested. Enter searches. */}
      <div className="flex flex-wrap items-end gap-3" role="search" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); void search(); } }}>
        <div className="min-w-0 flex-1 basis-56">
          <Field label={tc('com.partners.search')} hint={tc('com.partners.searchHint')}>
            <Input value={q} onChange={e => setQ(e.target.value)} data-testid="com-partner-q" />
          </Field>
        </div>
        {!partnerType && (
          <div className="basis-40">
            <Field label={tc('com.plans.field.partnerType')}>
              <Select value={type} onChange={e => setType(e.target.value)} data-testid="com-partner-type">
                <option value="">{tc('com.partners.all')}</option>
                {(['gym', 'trainer', 'vendor'] as const).map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <Button type="button" variant="secondary" loading={busy} onClick={() => void search()} data-testid="com-partner-search" className="mb-[1.375rem]">{tc('com.partners.find')}</Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {rows && !rows.length && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="com-partner-empty">{tc('com.partners.empty')}</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)]">
          <table className="w-full text-sm" data-testid="com-partner-results">
            <thead className="border-b border-[var(--color-border-secondary)] text-left text-xs text-[var(--color-fg-tertiary)]">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">{tc('com.partners.col.partner')}</th>
                <th scope="col" className="px-4 py-3 font-medium">{tc('com.partners.col.plan')}</th>
                <th scope="col" className="px-4 py-3 font-medium">{tc('com.partners.col.cohorts')}</th>
                <th scope="col" className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={`${r.subjectType}:${r.subjectId}`} className="border-b border-[var(--color-border-secondary)] last:border-0" data-testid={`com-partner-row-${r.subjectId}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-[var(--color-fg-primary)]">{r.name}</div>
                    <div className="text-xs text-[var(--color-fg-tertiary)]">{tc(`com.subject.${r.subjectType}`)}{r.email ? ` · ${r.email}` : ''}</div>
                  </td>
                  <td className="px-4 py-3">
                    {r.plan ? <>{r.plan.name} <span className="text-xs text-[var(--color-fg-tertiary)]">v{r.plan.version} · {tc(`com.source.${r.plan.source}`)}</span></> : '—'}
                    {r.conflicts > 0 && <div className="mt-1"><Badge tone="warning">{tc('com.partners.conflicts', { n: r.conflicts })}</Badge></div>}
                  </td>
                  <td className="px-4 py-3 text-xs">{r.cohorts.length ? r.cohorts.join(', ') : '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="secondary" onClick={() => onPick(r)} data-testid={`com-partner-open-${r.subjectId}`} aria-label={`${tc('com.partners.open')}: ${r.name}`}>{tc('com.partners.open')}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Every approved (or, when asked, retired) version of the plans for one partner type, for a select. */
export const versionChoices = (plans: Plan[], partnerType: PartnerType | null, { retired = false, drafts = false } = {}) =>
  plans.filter(p => !partnerType || p.partnerType === partnerType).flatMap(p => p.versions
    .filter(v => v.status === 'approved' || (retired && v.status === 'retired') || (drafts && v.status === 'draft'))
    .map(v => ({ id: v.id, label: `${p.name} · v${v.version}${v.status !== 'approved' ? ` (${v.status})` : ''}`, partnerType: p.partnerType })));

export const th = 'px-4 py-3 font-medium';
export const td = 'px-4 py-3 align-top';
export const tableHead = 'border-b border-[var(--color-border-secondary)] text-left text-xs text-[var(--color-fg-tertiary)]';
export const row = 'border-b border-[var(--color-border-secondary)] last:border-0';
export const windowText = (from: string | null | undefined, to: string | null | undefined, locale: string, tc: Tc) =>
  `${from ? day(from, locale) : tc('com.now')} → ${to ? day(to, locale) : tc('com.noEnd')}`;
