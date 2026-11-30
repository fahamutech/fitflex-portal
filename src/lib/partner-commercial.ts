// Commercial Management Centre (/admin/commercial). Backend: fitflex-functions docs/partner-commercial-api.md and
// docs/partner-plans-api.md. Admin only. Nothing here charges a partner or restricts one: the module records
// commercial configuration, and every change with a commercial effect needs a second person's approval.
import { request } from './api';

export type PartnerType = 'gym' | 'trainer' | 'vendor';
export type SubjectType = 'gym_owner' | 'trainer' | 'vendor';
export const SUBJECT_OF: Record<PartnerType, SubjectType> = { gym: 'gym_owner', trainer: 'trainer', vendor: 'vendor' };
export type Entitlements = { features: Record<string, boolean>; limits: Record<string, number> };

export interface Feature {
  key: string; partnerTypes: PartnerType[]; category: string; entitlementType: 'boolean' | 'limit'; unit: string | null;
  nameEn: string; nameSw: string | null; description: string | null; defaultAccess: 'included' | 'excluded'; defaultLimit: number | null;
  dependsOn: string[]; availability: 'implemented' | 'planned'; releaseFlag: string | null; availableNow: boolean; status: 'active' | 'retired';
}
export interface Issues { errors: { code: string; key: string | null; needs?: string }[]; warnings: { code: string; key?: string | null }[] }
export interface PlanVersion {
  id: string; planId: string; version: number; priceTzs: number; currency: string; billingPeriod: string | null; trialDays: number; graceDays: number;
  entitlements: Entitlements; status: 'draft' | 'approved' | 'retired'; effectiveFrom: string | null; effectiveTo: string | null; reason: string | null;
  createdBy: string | null; approvedBy: string | null; approvedAt: string | null; retiredAt: string | null;
  issues?: Issues | null; pendingRequestId?: string | null;
}
export interface Plan {
  id: string; key: string; partnerType: PartnerType; name: string; nameSw: string | null; rank: number; isDefault: boolean; status: 'active' | 'retired';
  currentVersion: number | null; pendingRequestId: string | null; versions: PlanVersion[];
}
export interface Warning { code: string; [k: string]: unknown }
export interface CommercialRequest {
  id: string; kind: string; status: 'pending' | 'approved' | 'rejected' | 'withdrawn'; subjectType: SubjectType | null; subjectId: string | null;
  targetType: string | null; targetId: string | null; payload: Record<string, unknown>; reason: string; effectiveFrom: string | null; warnings: Warning[];
  requestedBy: string; requestedByName?: string | null; requestedAt: string; decidedBy: string | null; decidedByName?: string | null; decidedAt: string | null;
  decisionNote: string | null; before: unknown; after: unknown; subjectName?: string | null;
}
export interface Cohort {
  id: string; key: string; name: string; description: string | null; kind: string; partnerTypes: PartnerType[]; protected: boolean; priority: number;
  status: 'active' | 'retired'; members?: number; arrangements?: number;
}
export type DatedState = 'in_force' | 'scheduled' | 'ended' | 'waiting' | 'expired' | 'revoked' | 'cancelled' | 'not_approved';
export interface CohortMember { id: string; cohortId: string; billingAccountId: string; startsAt: string; endsAt: string | null; reason: string | null; state: DatedState; subjectType?: SubjectType; subjectId?: string; name?: string | null; key?: string; kind?: string; protected?: boolean; priority?: number }
export interface Arrangement {
  id: string; scope: 'account' | 'cohort'; cohortId: string | null; kind: string; title: string; terms: Record<string, unknown>; startBasis: string;
  startsAt: string | null; startOffsetDays: number; durationDays: number | null; endsAt: string | null; agreementRef: string | null; protected: boolean;
  status: 'approved' | 'ended'; reason: string; requestedBy: string; approvedBy: string; approvedAt: string;
  window?: { startsAt: string | null; endsAt: string | null; waitingFor: string | null }; state?: DatedState;
  subjectType?: SubjectType | null; subjectId?: string | null; partnerName?: string | null; cohortKey?: string | null; cohortName?: string | null;
  plan?: { key: string; name: string; version: number } | null; supersedesId?: string | null; documentRef?: string | null;
}
export interface Override {
  id: string; key: string; value: boolean | number | null; reason: string; requestedBy: string; approvedBy: string | null; approvedAt: string | null;
  startsAt: string | null; expiresAt: string | null; revokedAt: string | null; state: DatedState; subjectType?: SubjectType; subjectId?: string; partnerName?: string | null;
}
export interface Subscription {
  id: string; status: string; source: string; startsAt: string | null; endsAt: string | null; state: DatedState; cancelledAt: string | null; createdAt: string | null;
  plan: { key: string; name: string; version: number; versionStatus: string } | null;
}
export interface Source { source: string; id: string | null; via?: 'listed' | 'wildcard' }
export interface ResolvedFeature { key: string; nameEn: string; nameSw: string | null; category: string; type: 'boolean' | 'limit'; unit: string | null; value: boolean | number; unlimited: boolean; source: Source; availability: string; releaseFlag: string | null }
export interface PartnerRow {
  subjectType: SubjectType; subjectId: string; partnerType: PartnerType; name: string; email: string | null; phone: string | null; accountStatus: string | null;
  plan: { key: string; name: string; version: number; source: string } | null; cohorts: string[]; conflicts: number;
}
export interface Simulation {
  partner: { subjectType: SubjectType; subjectId: string; partnerType: PartnerType; name: string; email: string | null; accountStatus: string | null; onboardedAt: string | null };
  at: string; billingAccountId: string | null; charging: false; enforcement: string; restrictionsApplied: false;
  plan: { key: string; name: string; rank: number; isDefault: boolean; version: number; versionId: string; versionStatus: string; priceTzs: number; billingPeriod: string | null; source: Source };
  preview: { planKey: string; version: number; versionId: string } | null;
  features: ResolvedFeature[]; commercialTerms: { arrangementId: string; kind: string; terms: Record<string, unknown>; startsAt: string | null; endsAt: string | null; protected: boolean }[];
  conflicts: { code: string; [k: string]: unknown }[]; subscriptions: Subscription[]; cohorts: CohortMember[]; arrangements: Arrangement[]; overrides: Override[];
  pendingRequests: CommercialRequest[]; gyms: { gymId: string; name: string; billedToThisOwner: boolean; basis: string; coOwners: number; isPayoutOwner: boolean }[]; launchDate: string | null;
}
export interface CommercialEvent {
  id: string; at: string; kind: string; subjectType: string | null; subjectId: string | null; entityType: string; entityId: string; requestId: string | null;
  actor: string; actorName: string | null; approver: string | null; approverName: string | null; reason: string | null; effectiveAt: string | null; before: unknown; after: unknown;
}
export interface Overview {
  charging: false; enforcement: 'off' | 'shadow' | 'enforce'; restrictionsApplied: false; commercialLaunchDate: string | null;
  counts: Record<string, number>; pendingByKind: Record<string, number>; beforeEnforcement: { check: string; ok: boolean; detail: unknown }[];
}
export interface GymBillingOwner {
  gym: { id: string; name: string }; billingOwnerId: string | null; billingOwnerName: string | null; basis: string; payoutOwnerId: string | null;
  owners: { id: string; name: string | null }[]; history: { id: string; ownerUserId: string; ownerName: string | null; startsAt: string; endsAt: string | null; reason: string; requestedBy: string; approvedBy: string }[];
}

const B = '/admin/partner-commercial';
const qs = (o: Record<string, string | number | null | undefined>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};
const post = <T>(path: string, body: unknown, token: string) => request<T>(`${B}${path}`, { method: 'POST', body: JSON.stringify(body) }, token);
const put = <T>(path: string, body: unknown, token: string) => request<T>(`${B}${path}`, { method: 'PUT', body: JSON.stringify(body) }, token);
const seg = encodeURIComponent;

export const commercialApi = {
  overview: (token: string) => request<Overview>(`${B}/overview`, {}, token),
  features: (token: string) => request<{ categories: string[]; partnerTypes: PartnerType[]; features: Feature[] }>(`${B}/features`, {}, token),
  createFeature: (token: string, body: Record<string, unknown>) => post<{ feature: Feature }>('/features', body, token),
  updateFeature: (token: string, key: string, body: Record<string, unknown>) => put<{ feature: Feature }>(`/features/${seg(key)}`, body, token),
  plans: (token: string) => request<{ partnerTypes: PartnerType[]; billingPeriods: string[]; plans: Plan[] }>(`${B}/plans`, {}, token),
  createPlan: (token: string, body: Record<string, unknown>) => post<{ plan: Plan }>('/plans', body, token),
  createDraft: (token: string, planId: string, body: Record<string, unknown>) => post<{ version: PlanVersion; issues: Issues }>(`/plans/${seg(planId)}/versions`, body, token),
  updateDraft: (token: string, versionId: string, body: Record<string, unknown>) => put<{ version: PlanVersion; issues: Issues }>(`/plan-versions/${seg(versionId)}`, body, token),
  compare: (token: string, a: string, b: string) => request<{ a: PlanVersion; b: PlanVersion; fields: { field: string; a: unknown; b: unknown }[]; entitlements: { kind: string; key: string; name: string | null; a: unknown; b: unknown }[] }>(`${B}/plan-versions/compare${qs({ a, b })}`, {}, token),
  requests: (token: string, f: { status?: string; kind?: string; subjectType?: string; subjectId?: string; limit?: number } = {}) => request<{ kinds: string[]; items: CommercialRequest[]; nextCursor: string | null }>(`${B}/requests${qs(f)}`, {}, token),
  createRequest: (token: string, body: { kind: string; payload: Record<string, unknown>; reason: string; effectiveFrom?: string | null }) => post<{ request: CommercialRequest }>('/requests', body, token),
  decide: (token: string, id: string, decision: 'approve' | 'reject', note?: string) => post<{ request: CommercialRequest }>(`/requests/${seg(id)}/decision`, { decision, note }, token),
  withdraw: (token: string, id: string) => post<{ request: CommercialRequest }>(`/requests/${seg(id)}/withdraw`, {}, token),
  cohorts: (token: string) => request<{ kinds: string[]; partnerTypes: PartnerType[]; cohorts: Cohort[] }>(`${B}/cohorts`, {}, token),
  createCohort: (token: string, body: Record<string, unknown>) => post<{ cohort: Cohort }>('/cohorts', body, token),
  updateCohort: (token: string, id: string, body: Record<string, unknown>) => put<{ cohort: Cohort }>(`/cohorts/${seg(id)}`, body, token),
  cohort: (token: string, id: string) => request<{ cohort: Cohort; members: CohortMember[]; arrangements: Arrangement[] }>(`${B}/cohorts/${seg(id)}`, {}, token),
  arrangements: (token: string) => request<{ kinds: string[]; startBases: string[]; launchDate: string | null; items: Arrangement[] }>(`${B}/arrangements`, {}, token),
  overrides: (token: string, state?: string) => request<{ items: Override[] }>(`${B}/overrides${qs({ state })}`, {}, token),
  events: (token: string, f: { subjectType?: string; subjectId?: string; kind?: string; limit?: number; cursor?: string } = {}) => request<{ items: CommercialEvent[]; nextCursor: string | null }>(`${B}/events${qs(f)}`, {}, token),
  partners: (token: string, q: string, partnerType?: string) => request<{ items: PartnerRow[] }>(`${B}/partners${qs({ q, partnerType, limit: 25 })}`, {}, token),
  simulate: (token: string, subjectType: string, subjectId: string, o: { at?: string; previewVersionId?: string } = {}) => request<Simulation>(`${B}/partners/${seg(subjectType)}/${seg(subjectId)}${qs(o)}`, {}, token),
  gymBillingOwner: (token: string, gymId: string) => request<GymBillingOwner>(`${B}/gyms/${seg(gymId)}/billing-owner`, {}, token),
};
