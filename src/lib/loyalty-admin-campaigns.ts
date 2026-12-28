// FitFlex Rewards · M7-4 FitFlex admin campaign governance (flag NEXT_PUBLIC_LOYALTY_CAMPAIGNS; server LOYALTY +
// LOYALTY_CAMPAIGNS; FitFlex staff with the existing `loyalty` permission). Thin client over the M7-1 admin routes: the
// server decides every rule (self-approval, second administrator, freshness, Pass exposure ceiling) and computes every
// figure. Nothing here calculates money.
import { qs, request } from './api';
import type { Campaign, ClosureCards, Inventory, Terms } from './loyalty-campaigns';

/** The admin campaign view adds what partners never see (internal note, exposure review, closure reason, raw actor ids). */
export type AdminTerms = Terms & {
  qualifyingSources?: string[]; maxStampsPerDay?: number; rewardsPerMember?: number; createdBy?: string | null; submittedBy?: string | null;
  decidedBy?: string | null; decisionReason?: string | null; rejectionCategory?: string | null; decisionReasonPartnerFacing?: boolean; internalNote?: string | null; passExposureAckBy?: string | null; passExposureAckAt?: string | null;
  passExposureNote?: string | null;
};
export type AdminCampaign = Omit<Campaign, 'currentTerms' | 'openTerms' | 'termsVersions'> & {
  gymName?: string | null; currentTerms: AdminTerms | null; openTerms: AdminTerms | null; termsVersions?: AdminTerms[];
  enrolmentCloseReason?: string | null; enrolmentClosedBy?: string | null; terminationId?: string | null; createdBy?: string | null; endReason?: string | null;
};
export type AdminPage = { campaigns: AdminCampaign[]; page: number; pageSize: number; total: number };
export type Impact = { asOf: string; campaignVersion: number; status: string; holdKind: string | null; enrolmentClosed: boolean; committed: number; endsAt: string | null;
  cards: ClosureCards; estimatedPartnerCostOutstandingTzs: number | null; outcome: { unfinishedCards: number; keptRewards: number; outcomes: string[] } };
export type TerminationView = { id: string; campaignId: string; status: 'proposed' | 'approved' | 'rejected' | 'withdrawn' | string; reasonCategory: string; reason: string;
  explanation: string; impact: Impact; impactFingerprint: string; impactAt: string; campaignVersion: number; refreshCount: number; initiatedBy: string; initiatedAt: string;
  decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; stale?: boolean; currentImpact?: Impact; currentFingerprint?: string };
export type Termination = { campaignId: string; campaignVersion: number; terminable: boolean; current: TerminationView | null; impactNow: Impact | null;
  impactNowFingerprint: string | null; history: TerminationView[] };
export type Commitment = { campaignId: string; gymId: string; status: string; holdKind: string | null; inventoryTotal: number; committed: number; reserved: number;
  issued: number; underReview: number; redeemed: number; estimatedPartnerCostOutstandingTzs: number | null };
export type AdminHistoryEntry = { at: string; entityType: string; from: string | null; to: string | null; actorId: string | null; actorRole: string | null;
  reason: string | null; action?: string | null; data?: Record<string, unknown> | null };
export type RequiredChange = { field?: string; message: string };
export const HOLD_KINDS = ['admin_suspension', 'commercial_restriction', 'suspected_fraud', 'safety_compliance', 'permanent_closure'] as const;
export const TERMINATION_CATEGORIES = ['suspected_fraud', 'safety_compliance', 'partner_breach', 'gym_permanent_closure', 'legal_or_regulatory', 'other'] as const;
export type { Inventory };

const C = '/admin/loyalty/campaigns';
const one = (id: string) => `${C}/${encodeURIComponent(id)}`;
const send = <T,>(method: string, path: string, token: string, body: object = {}) => request<T>(path, { method, body: JSON.stringify(body) }, token);

export const adminCampaignApi = {
  list: (token: string, p: { queue?: boolean; status?: string; gymId?: string; q?: string; page?: number; pageSize?: number }) =>
    request<AdminPage>(`${C}${qs({ ...p, queue: p.queue ? 'true' : undefined })}`, {}, token),
  detail: (token: string, id: string) => request<{ campaign: AdminCampaign }>(one(id), {}, token).then(r => r.campaign),
  history: (token: string, id: string) => request<{ history: AdminHistoryEntry[] }>(`${one(id)}/history`, {}, token).then(r => r.history),
  approve: (token: string, id: string, body: { version: number; reason?: string; internalNote?: string; passExposureAcknowledged?: boolean; passExposureNote?: string }) =>
    send<{ campaign: AdminCampaign }>('POST', `${one(id)}/approve`, token, body).then(r => r.campaign),
  reject: (token: string, id: string, body: { version: number; reasonCategory: string; reason: string; requiredChanges: RequiredChange[]; internalNote?: string }) =>
    send<{ campaign: AdminCampaign }>('POST', `${one(id)}/reject`, token, body).then(r => r.campaign),
  suspend: (token: string, id: string, body: { version: number; reason: string; holdKind: string }) => send<{ campaign: AdminCampaign }>('POST', `${one(id)}/suspend`, token, body).then(r => r.campaign),
  lift: (token: string, id: string, body: { version: number; reason: string }) => send<{ campaign: AdminCampaign }>('POST', `${one(id)}/lift-suspension`, token, body).then(r => r.campaign),
  passExposureReview: (token: string, id: string, body: { version: number; inventoryCeiling: number; passExposureAcknowledged: true; passExposureNote: string }) =>
    send<{ campaign: AdminCampaign }>('POST', `${one(id)}/pass-exposure-review`, token, body).then(r => r.campaign),
  termination: (token: string, id: string) => request<{ termination: Termination }>(`${one(id)}/termination`, {}, token).then(r => r.termination),
  proposeTermination: (token: string, id: string, body: { version: number; reasonCategory: string; reason: string; explanation: string }) =>
    send<{ termination: Termination }>('POST', `${one(id)}/termination`, token, body).then(r => r.termination),
  refreshTermination: (token: string, id: string, terminationId: string) => send<{ termination: Termination }>('POST', `${one(id)}/termination/refresh`, token, { terminationId }).then(r => r.termination),
  approveTermination: (token: string, id: string, body: { version: number; terminationId: string; impactFingerprint: string; note?: string }) =>
    send<{ campaign: AdminCampaign; termination: Termination }>('POST', `${one(id)}/termination/approve`, token, body),
  rejectTermination: (token: string, id: string, body: { terminationId: string; reason: string }) => send<{ termination: Termination }>('POST', `${one(id)}/termination/reject`, token, body).then(r => r.termination),
  withdrawTermination: (token: string, id: string, body: { terminationId: string; reason: string }) => send<{ termination: Termination }>('POST', `${one(id)}/termination/withdraw`, token, body).then(r => r.termination),
  commitments: (token: string, gymId?: string) => request<{ commitments: Commitment[] }>(`/admin/loyalty/commitments${qs({ gymId })}`, {}, token).then(r => r.commitments),
};
