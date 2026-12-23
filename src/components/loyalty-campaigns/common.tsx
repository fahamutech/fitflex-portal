'use client';
import { useCallback } from 'react';
import { useApp } from '../../../app/providers';
import { Badge } from '@/components/shared';
import { ApiError } from '@/lib/api';
import type { FieldError } from '@/lib/loyalty-campaigns';
import type { MessageKey } from '@/lib/i18n';

/** t() with {placeholders}, for the M7-2 campaign screens. */
export function useTx() {
  const { t } = useApp();
  return useCallback((key: string, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(key as MessageKey)), [t]);
}
export type Tx = ReturnType<typeof useTx>;

const KNOWN = ['version_conflict', 'owner_required', 'role_not_allowed', 'active_campaign_exists', 'validation_failed', 'validation_blocked', 'handover_stale',
  'gym_not_enabled', 'gym_not_eligible', 'feature_disabled', 'acl_forbidden', 'not_your_gym', 'campaign_not_found', 'no_draft', 'enrolment_closed',
  // M7-3
  'nothing_pending', 'revision_open', 'invalid_transition', 'no_changes', 'campaign_ended', 'preview_stale', 'confirmation_required',
  'use_close_enrolment', 'not_an_increase', 'below_committed', 'pass_exposure_review_required', 'admin_hold'];
/** A server refusal → { code, message, fields }. Unknown codes get the generic sentence; the raw code is never shown. */
export function explain(err: unknown, tx: Tx): { code: string; message: string; fields: FieldError[] } {
  if (err instanceof ApiError) {
    const body = (err.body ?? {}) as { error?: string; fields?: FieldError[] };
    const code = body.error ?? `http_${err.status}`;
    return { code, message: tx(KNOWN.includes(code) ? `pc.e.${code}` : 'pc.e.generic'), fields: Array.isArray(body.fields) ? body.fields : [] };
  }
  return { code: 'network', message: tx('pc.e.network'), fields: [] };
}
const FE = ['required', 'too_long', 'out_of_range', 'invalid', 'not_allowed', 'not_below_target', 'before_start', 'in_past'];
/** The message for one field from a server field list (paths like "name.en", "stampsRequired"). */
export function fieldError(fields: FieldError[], path: string, tx: Tx): string | undefined {
  const f = fields.find(x => x.path === path || x.path.startsWith(`${path}.`));
  if (!f) return undefined;
  return tx(FE.includes(f.code) ? `pc.fe.${f.code}` : 'pc.fe.other');
}

const TONE: Record<string, 'default' | 'gray' | 'brand' | 'success' | 'danger' | 'warning' | 'info'> = {
  draft: 'gray', rejected: 'warning', pending_approval: 'info', scheduled: 'brand', active: 'success', paused: 'warning', closing: 'gray', completed: 'gray', cancelled: 'gray',
};
export function StatusBadge({ status, tx }: { status: string; tx: Tx }) {
  return <Badge tone={TONE[status] ?? 'default'} dot>{tx(`pc.status.${TONE[status] ? status : 'draft'}`)}</Badge>;
}

export const fmtDay = (iso: string | null | undefined, locale: string) =>
  iso ? new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' }).format(new Date(iso)) : '';
export const fmtTime = (iso: string | null | undefined, locale: string) =>
  iso ? new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' }).format(new Date(iso)) : '';
/** The last day of a campaign: endsAt is 00:00 EAT after it. */
export const fmtLastDay = (endsAt: string | null | undefined, locale: string) => (endsAt ? fmtDay(new Date(+new Date(endsAt) - 1).toISOString(), locale) : '');
/** Bilingual text in the reader's language, falling back to the other one. */
export const pickBi = (v: { en?: string; sw?: string } | null | undefined, locale: string) => (locale === 'sw' ? v?.sw || v?.en : v?.en || v?.sw) || '';
