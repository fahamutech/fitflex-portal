// Gym directory Phase 4: owner claims (backend functions/gym-claims.mjs, GYM_CLAIMS; docs/gym-claims.md there).
// Someone who runs a gym says a public listing is theirs; a directory supervisor checks it and decides. Nothing here has a
// price, a tier or payment details: an approved claim links an account to a gym and does not make the gym a partner.
import { errorBody, errorCode, isOffline } from './gym-directory';
import { qs, request, requestBlob, requestForm } from './api';

export const CLAIM_STATUSES = ['submitted', 'info_requested', 'approved', 'rejected', 'withdrawn'] as const;
export type ClaimStatus = typeof CLAIM_STATUSES[number];
export const CLAIM_ROLES = ['owner', 'authorised'] as const;
export type ClaimRole = typeof CLAIM_ROLES[number];
export const EVIDENCE_KINDS = ['business_licence', 'tax_certificate', 'lease_or_bill', 'letter_of_authority', 'other'] as const;
export type EvidenceKind = typeof EVIDENCE_KINDS[number];
export const CLAIM_CHECKS = ['site_visit', 'document', 'called_listed_phone'] as const;
export type ClaimCheck = typeof CLAIM_CHECKS[number];
export const REJECT_REASONS = ['not_the_owner', 'evidence_not_enough', 'wrong_gym', 'not_reachable', 'other'] as const;
export const INFO_REASONS = ['document_missing', 'document_unreadable', 'document_does_not_match', 'contact_needed', 'other'] as const;

export type ClaimPlace = { id: string; name: string | null; address: string | null; area: { region?: string | null; district?: string | null; neighbourhood?: string | null } };
export type ClaimableGym = ClaimPlace & { name: string; claimedByMe: boolean };
export type Evidence = { id: string; kind: EvidenceKind; fileName: string; mimeType: string; sizeBytes: number; status: 'pending' | 'accepted' | 'rejected'; createdAt: string; reviewNote?: string | null; reviewedAt?: string | null };
type ClaimBase = {
  id: string; status: ClaimStatus; role: ClaimRole; contactPhone: string | null; contactEmail: string | null; message: string | null; reasonCode: string | null;
  /** What FitFlex wrote to the claimant. */ note: string | null;
  createdAt: string; updatedAt: string; decidedAt: string | null; evidence: Evidence[];
};
export type OwnClaim = ClaimBase & { gym: ClaimPlace; /** Once approved, how far the gym is (Phase 5). */ stage?: 'linked' | 'setup' | 'live' | 'paused' | null; can: { addEvidence: boolean; withdraw: boolean; reply: boolean } };
export type StaffClaim = ClaimBase & {
  gym: ClaimPlace & { publicPhone: string | null; publicEmail: string | null; ownershipStatus: string; listingVisibility: string };
  claimant: { id: string; name: string | null; phone: string | null; email: string | null; accountStatus: string | null; since: string | null } | null;
  internalNote: string | null; checks: ClaimCheck[]; can: { decide: boolean };
  otherClaims: { id: string; status: ClaimStatus; role: ClaimRole; claimant: string | null; createdAt: string }[];
  history: { at: string; action: string; by: string | null; reason: string | null }[];
};
export type QueueRow = { id: string; status: ClaimStatus; role: ClaimRole; reasonCode: string | null; createdAt: string; updatedAt: string; documents: number; gym: { id: string; name: string }; claimant: string | null; contested: boolean };
export type ClaimQueue = { claims: QueueRow[]; total: number; page: number; limit: number; counts: Record<ClaimStatus, number> };
export type ClaimForm = { gymId: string; role: ClaimRole; contactPhone: string; contactEmail?: string; message?: string };
export type Decision =
  | { decision: 'approve'; checks: ClaimCheck[]; internalNote?: string }
  | { decision: 'reject' | 'request_info'; reasonCode: string; note?: string; internalNote?: string };

const own = (id: string) => `/owner/gym-claims/${encodeURIComponent(id)}`;
const staff = (id: string) => `/admin/gym-claims/${encodeURIComponent(id)}`;
const post = <T>(token: string, path: string, body: object = {}) => request<{ claim: T }>(path, { method: 'POST', body: JSON.stringify(body) }, token).then(r => r.claim);

export const claimsApi = {
  /** A gym owner role with no gym, for someone signed in with another role. Then switch to it. */
  start: (token: string) => request<{ personaId: string; created: boolean }>('/me/gym-owner', { method: 'POST', body: JSON.stringify({}) }, token),
  search: (token: string, q: string) => request<{ gyms: ClaimableGym[] }>(`/owner/claimable-gyms${qs({ q })}`, {}, token).then(r => r.gyms),
  mine: (token: string) => request<{ claims: OwnClaim[] }>('/owner/gym-claims', {}, token).then(r => r.claims),
  submit: (token: string, body: ClaimForm) => post<OwnClaim>(token, '/owner/gym-claims', body),
  withdraw: (token: string, id: string) => post<OwnClaim>(token, `${own(id)}/withdraw`),
  reply: (token: string, id: string, message: string) => post<OwnClaim>(token, `${own(id)}/reply`, message.trim() ? { message } : {}),
  addEvidence: async (token: string, id: string, kind: EvidenceKind, file: File) => {
    const form = new FormData();
    form.append('kind', kind); form.append('file', file, file.name);
    return (await requestForm<{ claim: OwnClaim }>(`${own(id)}/evidence`, form, token)).claim;
  },
  queue: (token: string, status: ClaimStatus | 'open', page: number) => request<ClaimQueue>(`/admin/gym-claims${qs({ status, page })}`, {}, token),
  get: (token: string, id: string) => request<{ claim: StaffClaim }>(staff(id), {}, token).then(r => r.claim),
  evidenceFile: (token: string, id: string, evidenceId: string) => requestBlob(`${staff(id)}/evidence/${encodeURIComponent(evidenceId)}/file`, token).then(r => r.blob),
  reviewEvidence: (token: string, id: string, evidenceId: string, decision: 'accept' | 'reject', note?: string) => post<StaffClaim>(token, `${staff(id)}/evidence/${encodeURIComponent(evidenceId)}/review`, { decision, ...(note?.trim() ? { note } : {}) }),
  decide: (token: string, id: string, body: Decision) => post<StaffClaim>(token, `${staff(id)}/decision`, body),
};

/** Codes with their own sentence (gc.err.<code>). Anything else says "That did not work. Try again." */
const TOLD = new Set(['contact_not_verified', 'account_not_allowed', 'gym_not_claimable', 'claim_already_open', 'too_many_claims', 'claim_cool_off', 'claim_closed', 'claim_not_found', 'nothing_asked',
  'too_many_documents', 'unsupported_file_type', 'encrypted_pdf', 'pdf_with_active_content', 'unreadable_image', 'file_too_large', 'storage_service_unavailable', 'rate_limited', 'acl_forbidden',
  'own_claim', 'gym_has_owner', 'claimant_not_allowed', 'persona_not_allowed', 'persona_identifier_in_use', 'partner_under_18', 'checks_required', 'checks_not_enough', 'no_accepted_document', 'listing_has_no_phone', 'document_not_found']);
export const claimError = (e: unknown): { key: string; until?: string; field?: string } => {
  if (isOffline(e)) return { key: 'gc.err.offline' };
  const code = errorCode(e); const body = errorBody(e);
  if (code === 'invalid_field') return { key: 'gc.err.field', field: String(body.field ?? '') };
  return { key: `gc.err.${code && TOLD.has(code) ? code : 'generic'}`, until: typeof body.until === 'string' ? body.until : undefined };
};
export const placeText = (g: ClaimPlace) => [g.address, g.area.neighbourhood, g.area.district, g.area.region].filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
