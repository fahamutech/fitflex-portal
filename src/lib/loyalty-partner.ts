// FitFlex Rewards · M6e partner portal redemption (flag NEXT_PUBLIC_LOYALTY_PARTNER_REDEMPTION). The same partner API the
// mobile app uses (M6a validate/confirm, M6b cases, M6d cancel/unavailable/history): the portal adds no rule of its own.
// The server decides who may redeem, at which gym, and whether Rewards is on; this file only shapes calls and answers.
//
// Privacy: a reward QR token or 6-digit code is sent once in a request body and never stored (no localStorage, no
// sessionStorage, no URL, no log, no analytics). The only thing kept across a refresh is the pending-confirmation context
// below (gym, validation id, idempotency key, when): it cannot redeem anything by itself and is dropped on any answer.
import { ApiError, request } from './api';
import { isEventTicketPayload } from './events-ops';

export const LOYALTY_REDEEM_SCOPE = 'loyalty_redeem';

/** Owner, or staff with `loyalty_redeem` (the server checks again, per gym, on every call). */
export function canRedeemRewards(user: { userType?: string; aclPermissions?: string[] } | null | undefined): boolean {
  if (user?.userType === 'gym_operator') return true;
  return user?.userType === 'gym_staff' && Array.isArray(user.aclPermissions) && user.aclPermissions.includes(LOYALTY_REDEEM_SCOPE);
}

export type ScanKind = 'reward' | 'code' | 'membership' | 'event_ticket' | 'other';
/**
 * What a scanned or typed text is, before anything is sent (D-R65). Reward QR tokens start `ffr1.`; a reward code is
 * exactly six digits. Membership QRs (`<user>.<time>.<sig>`) and event tickets are never sent as reward credentials.
 */
export function classifyInput(raw: string): ScanKind {
  const v = raw.trim();
  if (v.startsWith('ffr1.')) return 'reward';
  if (/^\d{6}$/.test(v)) return 'code';
  if (isEventTicketPayload(v)) return 'event_ticket';
  if (/^[A-Za-z0-9_-]+\.\d+\.[A-Za-z0-9_-]+$/.test(v)) return 'membership';
  return 'other';
}

export type Bi = { en?: string; sw?: string } | string | null | undefined;
export const pick = (t: Bi, locale: string): string => (typeof t === 'string' ? t : (t?.[locale as 'en' | 'sw'] || t?.en || t?.sw || ''));

export type Validation = {
  id: string;
  ttlSeconds?: number;
  reward: { id?: string; name?: Bi; description?: Bi; imageUrl?: string | null; validUntil?: string | null; issuingGym?: string | null; issuingGymId?: string | null; conditions?: Bi; campaignName?: Bi };
  member: { displayName?: string | null };
};
export type Redemption = {
  reference: string; confirmedAt?: string | null; status?: 'effective' | 'corrected' | string; correctedAt?: string | null;
  rewardName?: Bi; reward?: { name?: Bi }; member?: { displayName?: string | null } | string | null; confirmedBy?: { displayName?: string | null } | string | null;
  correctionWindowEndsAt?: string | null; gym?: { id?: string; name?: string } | null;
};
export type CaseSubmission = { kind: string; reason: string | null; explanation: string; at: string; submittedRole?: string };
export type PartnerCase = {
  id: string; gymId: string; reference: string; kind: 'standard' | 'appeal' | string; appealOf?: string | null;
  status: 'received' | 'in_review' | 'information_needed' | 'resolved' | string; outcome: 'reward_restored' | 'redemption_stands' | null;
  openedAt: string; decidedAt: string | null; reward: { name: Bi; redeemedAt: string | null }; member: { displayName: string | null };
  submissions: CaseSubmission[]; informationRequest: { at: string; message: string | null } | null; message: string | null;
  appeal: { allowed: boolean; deadline: string | null; reason: string | null; appealCaseIds: string[] };
};

export const UNAVAILABLE_REASONS = ['out_of_stock', 'item_damaged', 'service_unavailable', 'staff_unavailable', 'other'] as const;
export const CORRECTION_REASONS = ['confirmed_by_mistake', 'wrong_member', 'reward_not_handed_over', 'duplicate_confirmation', 'technical_problem', 'other'] as const;

const g = (gymId: string) => `/owner/loyalty/gyms/${encodeURIComponent(gymId)}`;
const post = <T,>(path: string, token: string, body: object = {}) => request<T>(path, { method: 'POST', body: JSON.stringify(body) }, token);

export const partnerApi = {
  validate: (token: string, gymId: string, input: { token?: string; code?: string }) =>
    post<{ validation: Validation }>(`${g(gymId)}/redemptions/validate`, token, input).then(r => r.validation),
  confirm: (token: string, gymId: string, body: { validationId: string; idempotencyKey: string }) =>
    post<{ redemption: Redemption; idempotent?: boolean }>(`${g(gymId)}/redemptions/confirm`, token, body),
  cancel: (token: string, gymId: string, validationId: string) => post<{ ok?: boolean }>(`${g(gymId)}/redemptions/validations/${encodeURIComponent(validationId)}/cancel`, token),
  unavailable: (token: string, gymId: string, validationId: string, body: { reason: string; note?: string }) =>
    post<{ exception?: unknown; alreadyReported?: boolean; protectedExpiry?: { expiresAt?: string | null } | null }>(`${g(gymId)}/redemptions/validations/${encodeURIComponent(validationId)}/unavailable`, token, body),
  history: (token: string, gymId: string, q: { limit?: number; before?: string | null; status?: string | null }) => {
    const p = new URLSearchParams({ limit: String(q.limit ?? 25) });
    if (q.before) p.set('before', q.before);
    if (q.status) p.set('status', q.status);
    return request<{ redemptions: Redemption[]; nextBefore: string | null }>(`${g(gymId)}/redemptions?${p}`, {}, token);
  },
  correction: (token: string, gymId: string, reference: string, body: { reason: string; explanation: string; idempotencyKey: string }) =>
    post<{ case: PartnerCase }>(`${g(gymId)}/redemptions/${encodeURIComponent(reference)}/correction-request`, token, body).then(r => r.case),
  cases: (token: string, gymId: string) => request<{ cases: PartnerCase[] }>(`${g(gymId)}/redemption-cases?limit=100`, {}, token).then(r => r.cases),
  caseOne: (token: string, gymId: string, id: string) => request<{ case: PartnerCase }>(`${g(gymId)}/redemption-cases/${encodeURIComponent(id)}`, {}, token).then(r => r.case),
  answer: (token: string, gymId: string, id: string, body: { explanation: string; idempotencyKey: string }) =>
    post<{ case: PartnerCase }>(`${g(gymId)}/redemption-cases/${encodeURIComponent(id)}/information`, token, body).then(r => r.case),
  appeal: (token: string, gymId: string, id: string, body: { explanation: string; idempotencyKey: string }) =>
    post<{ case: PartnerCase }>(`${g(gymId)}/redemption-cases/${encodeURIComponent(id)}/appeal`, token, body).then(r => r.case),
};

export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? null) : null);
const OWN = new Set(['not_a_reward_code', 'invalid_code', 'code_expired', 'code_locked', 'already_redeemed', 'reward_held', 'redemption_paused', 'reward_expired', 'rate_limited',
  'not_allowed', 'validation_expired', 'validation_ended', 'validation_not_found', 'wrong_gym', 'case_open', 'already_corrected', 'duplicate_submission', 'appeal_exists',
  'appeal_not_allowed', 'outside_window', 'correction_window_closed', 'validation_failed']);
/** One sentence per refusal (pr.err.<code>), mirroring the mobile app's partnerErrorKey. */
export function errorKey(e: unknown): string {
  if (!(e instanceof ApiError)) return 'pr.err.offline';
  if (e.status === 401) return 'pr.err.session';
  const c = errorCode(e) ?? '';
  if (c === 'reward_not_available' || c === 'redemption_unavailable') return 'pr.err.redemption_paused';
  if (OWN.has(c)) return `pr.err.${c}`;
  if (c === 'feature_disabled' || c === 'redemption_not_configured' || e.status === 503 || (e.status === 404 && !c)) return 'pr.err.unavailable';
  if (e.status === 403) return 'pr.err.not_allowed';
  if (e.status >= 500) return 'pr.err.interrupted';
  return 'pr.err.generic';
}
/** A confirm whose answer was lost (network, timeout, 5xx): the outcome is unknown, so retry with the SAME key. */
export const outcomeUnknown = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 408;
export const isOff = (e: unknown) => errorCode(e) === 'feature_disabled';

export const newKey = (what = 'prd') => `${what}_${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}${Math.random().toString(36).slice(2)}`}`;

// D-R70: transactional times as 24-hour East Africa Time in both languages, e.g. "22 Dec 2026, 00:28 EAT" / "22 Des 2026, 00:28 EAT".
const MONTHS = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], sw: ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'] };
export function eatStamp(iso: string | null | undefined, locale: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const e = new Date(+d + 3 * 3_600_000);
  const two = (n: number) => String(n).padStart(2, '0');
  const m = (locale === 'sw' ? MONTHS.sw : MONTHS.en)[e.getUTCMonth()];
  return `${e.getUTCDate()} ${m} ${e.getUTCFullYear()}, ${two(e.getUTCHours())}:${two(e.getUTCMinutes())} EAT`;
}
/** The EAT calendar day (YYYY-MM-DD) of an instant, for the history date filter. */
export const eatDay = (iso: string | null | undefined) => (iso ? new Date(+new Date(iso) + 3 * 3_600_000).toISOString().slice(0, 10) : '');

// Refresh recovery (M6E.4): only what is needed to ask the server again with the same key, per gym, for 10 minutes.
const PENDING = 'ff.rewards.pendingConfirm';
export type Pending = { gymId: string; validationId: string; idempotencyKey: string; at: number };
export const pendingStore = {
  /** The unanswered confirmation of this browser tab, whichever gym it was for (it is retried at that gym). */
  read(): Pending | null {
    try {
      const p = JSON.parse(sessionStorage.getItem(PENDING) || 'null') as Pending | null;
      return p && typeof p.gymId === 'string' && Date.now() - p.at < 10 * 60_000 ? p : null;
    } catch { return null; }
  },
  write(p: Pending) { try { sessionStorage.setItem(PENDING, JSON.stringify(p)); } catch { /* private mode: no recovery */ } },
  clear() { try { sessionStorage.removeItem(PENDING); } catch { /* nothing kept */ } },
};
