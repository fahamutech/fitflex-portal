// FitFlex Rewards · M6b redemption cases (fitflex-functions docs/loyalty-m6b-redemption-cases.md §4). FitFlex staff only.
import { ApiError, qs, request } from './api';

export const CASE_STATUSES = ['open', 'in_review', 'awaiting_information', 'escalated', 'resolved'] as const;
export type CaseStatus = typeof CASE_STATUSES[number];
export const STANDARD_OUTCOMES = ['correction_approved', 'correction_rejected', 'redemption_upheld'] as const;
export const APPEAL_OUTCOMES = ['appeal_approved', 'appeal_rejected'] as const;
export type Outcome = typeof STANDARD_OUTCOMES[number] | typeof APPEAL_OUTCOMES[number];
export const RESTORING: Outcome[] = ['correction_approved', 'appeal_approved'];
export const FAULTS = ['partner', 'member', 'fitflex', 'none', 'undetermined'] as const;
export type Fault = typeof FAULTS[number];
export type Origin = 'partner' | 'member' | 'fitflex';
export const MEMBER_REASONS = ['reward_not_received', 'incorrect_reward', 'partial_fulfilment', 'unrecognised_redemption', 'partner_refusal_after_confirmation', 'other_fulfilment_problem'] as const;
export const PARTNER_REASONS = ['confirmed_by_mistake', 'wrong_member', 'reward_not_handed_over', 'duplicate_confirmation', 'technical_problem', 'other'] as const;

export type Person = { id: string; displayName: string | null; userType?: string } | null;
export type Overdue = { firstReview: boolean; resolution: boolean; escalation: boolean; complex: boolean; seniorReview: boolean; any: boolean };
export type CaseRow = {
  id: string; reference: string; kind: 'standard' | 'appeal'; origin: Origin; status: CaseStatus; outcome: Outcome | null; late: boolean; exceptional: boolean;
  gym: { id: string; name: string | null }; openedAt: string; decidedAt: string | null; assignedTo: Person; firstReviewDueAt: string; resolutionDueAt: string;
  escalationLevel: number; overdue: Overdue; version: number;
};
export type CasePage = { items: CaseRow[]; total: number; page: number; limit: number; counts: Partial<Record<CaseStatus | 'overdue', number>>; can: { decide: boolean };
  /** D-R59: independent decision-makers available (no names). */
  deciders?: { count: number; required: number; ready: boolean } };
export type Submission = { id: string; caseId: string; source: Origin; kind: string; submittedBy: Person; submittedRole: string; reason: string | null; explanation: string; evidenceRefs: string[]; withinWindow: boolean; at: string };
export type HistoryItem = { id: string; action: string; actor: Person; actorRole: string; from: string | null; to: string | null; outcome: Outcome | null; reason: string | null; data: Record<string, unknown>; at: string };
export type CaseDetail = Omit<CaseRow, 'firstReviewDueAt' | 'resolutionDueAt' | 'overdue'> & {
  fault: Fault | null; decidedBy: Person; correctionId: string | null; assignedAt: string | null; infoRequestedFrom: 'member' | 'partner' | null;
  /** A4: an outstanding request stays while the case is escalated. */
  infoRequestedAt?: string | null; infoRequestedBy?: Person;
  sla: { acknowledgedAt: string; firstReviewedAt: string | null; firstReviewDueAt: string; resolutionDueAt: string; escalationDueAt: string; complexDueAt: string; seniorReviewDueAt: string; escalatedAt: string | null; seniorReviewRequiredAt: string | null; overdue: Overdue };
  member: Person;
  redemption: {
    id: string; reference: string; status: 'effective' | 'corrected'; confirmedAt: string; confirmedRole: string; confirmedBy: Person; correctionWindowEndsAt: string; correctedAt: string | null;
    validation: { at: string; by: Person; role: string } | null;
    credential: { id: string; status: string; issuedAt: string; expiresAt: string; endedAt: string | null } | null;
    reward: { name: { en?: string; sw?: string } | string | null; description: unknown; termsVersion: number | null; terms: unknown; validityDays: number | null };
  };
  reward: { id: string; status: string; issuedAt: string | null; expiresAt: string | null; originalExpiresAt: string | null } | null;
  inventory: { committed: number; total: number } | null;
  submissions: Submission[];
  notes: { id: string; author: Person; note: string; at: string }[];
  history: HistoryItem[];
  corrections: { id: string; kind: string; status: string; caseId: string | null; requestedAt: string; decidedAt: string | null; appliedAt: string | null }[];
  expiryAdjustments: { previousExpiresAt: string; newExpiresAt: string; reason: string; at: string }[];
  appealOf: { id: string; outcome: Outcome; decidedAt: string; decidedBy: Person } | null;
  appeal: { id: string; status: CaseStatus; outcome: Outcome | null } | null;
  /** A5: every appeal of this decision, oldest first. */
  appeals?: { id: string; status: CaseStatus; outcome: Outcome | null; openedAt: string }[];
  canOpenExceptionalAppeal?: boolean;
  otherCases: { id: string; kind: string; status: CaseStatus; outcome: Outcome | null; openedAt: string; decidedAt: string | null }[];
  can: { decide: boolean; decideBlockedBy: string | null; outcomes: Outcome[] };
};
export type ListParams = { status?: string; kind?: string; origin?: string; gymId?: string; assigned?: string; overdue?: string; late?: string; q?: string; sort?: string; page?: number; limit?: number };

const base = '/admin/loyalty/redemption-cases';
const one = (id: string) => `${base}/${encodeURIComponent(id)}`;
const post = (path: string, token: string, body: object) => request<{ case: CaseDetail; idempotent?: boolean }>(path, { method: 'POST', body: JSON.stringify(body) }, token).then(r => r.case);

export const casesApi = {
  list: (token: string, params: ListParams) => request<CasePage>(`${base}${qs(params)}`, {}, token),
  get: (token: string, id: string) => request<{ case: CaseDetail }>(one(id), {}, token).then(r => r.case),
  open: (token: string, body: { reference: string; source: Origin; reason: string; explanation: string; evidenceRefs: string[]; idempotencyKey: string }) => post(base, token, body),
  assign: (token: string, id: string, body: { assigneeId: string | null; version: number }) => post(`${one(id)}/assign`, token, body),
  note: (token: string, id: string, note: string) => post(`${one(id)}/notes`, token, { note }),
  requestInformation: (token: string, id: string, body: { from: 'member' | 'partner'; message: string; version: number }) => post(`${one(id)}/request-information`, token, body),
  escalate: (token: string, id: string, body: { reason: string; version: number }) => post(`${one(id)}/escalate`, token, body),
  decide: (token: string, id: string, body: { outcome: Outcome; reason: string; fault: Fault; version: number; idempotencyKey: string; memberMessage?: string; partnerMessage?: string }) => post(`${one(id)}/decide`, token, body),
  appeal: (token: string, id: string, body: { explanation: string; evidenceRefs: string[]; idempotencyKey: string }) => post(`${one(id)}/appeal`, token, body),
  slaRun: (token: string) => request<{ escalated: string[]; seniorReview: string[] }>(`${base}/sla-run`, { method: 'POST', body: '{}' }, token),
};

export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? null) : null);
export const errorBody = (e: unknown): Record<string, unknown> => (e instanceof ApiError ? ((e.body as Record<string, unknown> | null) ?? {}) : {});
export const isOff = (e: unknown) => errorCode(e) === 'feature_disabled';
/** Codes with their own sentence (lc.err.<code>); separation_of_duties uses lc.sod.<rule>. Anything else is generic. */
const TOLD = new Set(['version_conflict', 'case_already_decided', 'nothing_to_restore', 'outcome_not_allowed', 'acl_forbidden', 'appeal_exists', 'appeal_not_allowed', 'case_open',
  'already_corrected', 'already_decided', 'duplicate_submission', 'redemption_not_found', 'case_not_found', 'validation_failed', 'idempotency_conflict', 'loyalty_unavailable',
  'information_request_open']);
export const errorKey = (e: unknown) => {
  if (e instanceof TypeError) return 'lc.err.offline';
  const c = errorCode(e);
  if (c === 'separation_of_duties') return `lc.sod.${String(errorBody(e).rule ?? 'generic')}`;
  return `lc.err.${c && TOLD.has(c) ? c : 'generic'}`;
};
/** A fresh key for one decision or submission: the same key on a retry after a lost answer returns the same result. */
export const newKey = (what: string) => `portal-${what}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
export const rewardName = (n: CaseDetail['redemption']['reward']['name'], locale: string) => (typeof n === 'string' ? n : (n?.[locale as 'en' | 'sw'] ?? n?.en ?? null));
