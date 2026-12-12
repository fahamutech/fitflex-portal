// Usage Management Centre (inside /admin/commercial → Revenue → Usage). Backend: fitflex-functions docs/partner-usage-api.md.
// Admin only. EVERYTHING IS TEST DATA: nothing here charges a real partner, issues a real invoice, tops anything up,
// refunds money or restricts an operation. Commercial and financial changes are requests a second person approves.
import { request } from './api';
import type { BillingPartner } from './partner-billing';

const U = '/admin/partner-usage';
const seg = encodeURIComponent;
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};
const post = <T>(path: string, body: unknown, token: string) => request<T>(`${U}${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) }, token);
type Rows<T> = { isTestData: true; rows: T[] };
export type UsageFilters = Record<string, string | undefined>;

export interface MeterVersion {
  id: string; meterId: string; version: number; status: 'draft' | 'approved' | 'retired'; implementationStatus: 'implemented' | 'synthetic' | 'unreliable' | 'planned';
  completionRule: 'accepted' | 'delivered' | 'completed'; quantityPrecision: number; aggregation: string; reconciliationPolicy: string; billable: boolean;
  requiresFeature: string | null; operationalCapKey: string | null; operationalCap: number | null; reservationMinutes: number; effectiveFrom: string | null; effectiveTo: string | null;
  decisionRef: string | null; createdBy: string; approvedBy: string | null; approvedAt: string | null; inForce?: boolean;
}
export interface RateVersion { id: string; version: number; model: string; unitPriceTzs: number; effectiveFrom: string; effectiveTo: string | null; inForce: boolean }
export interface Allowance { id: string; meterId: string; sourceType: string; sourceId: string; quantity: number; unlimited: boolean; period: string; priority: number; effectiveFrom: string; effectiveTo: string | null; status: string }
export interface Meter {
  id: string; key: string; name: string; nameSw: string | null; partnerTypes: string[]; unit: string; sourceSystem: string; sourceEventType: string; description: string | null; status: string;
  currentVersion: MeterVersion | null; versions: MeterVersion[]; billable: boolean; rates: RateVersion[]; allowances: Allowance[];
}
export interface Registry { isTestData: true; meters: Meter[]; ratingModels: { built: string[]; designed: string[] }; essentialSources: string[]; allowanceSources: string[]; allowancePeriods: string[] }
export interface UsageOverview { isTestData: true; enforcement: false; adapters: boolean; synthetic: boolean; meters: number; billableMeters: number; events: number; openExceptions: number; activePacks: number; openPeriods: number; openDisputes: number }
export interface Allocation { id: string; eventId: string; funding: 'unlimited' | 'allowance' | 'pack' | 'overage' | 'exception'; fundingId: string | null; quantity: number; reason: string | null }
export interface Rating { id: string; status: string; billableQty: number; unitPriceTzs: number; amountTzs: number; discountPercent: number; chargeId: string | null; holdReason: string | null }
export interface UsageEvent {
  id: string; billingAccountId: string; partnerType: string; meterId: string; meterVersionId: string; sourceSystem: string; sourceEventId: string; quantity: number; unit: string;
  occurredAt: string; confirmedAt: string | null; status: string; stage: string; nonBillableReason: string | null; late: boolean; belongsToMonth: string | null; correctsEventId: string | null;
  providerCostTzs: number | null; periodId: string | null; allocations: Allocation[]; ratings: Rating[]; partner: BillingPartner | null;
}
export interface Pack {
  id: string; billingAccountId: string; addOnInstanceId: string; meterIds: string[]; source: string; purchasedQty: number; complimentaryQty: number; consumedQty: number; reservedQty: number;
  correctedQty: number; expiredQty: number; remainingQty: number; activatesAt: string; expiresAt: string | null; carryForward: string; status: string; partner?: BillingPartner | null;
}
export interface Period { id: string; billingAccountId: string; startsAt: string; endsAt: string; closesAt: string; month: string; status: 'open' | 'review' | 'closed'; closedAt: string | null; closeSummary: { charges: { id: string; grossTzs: number }[]; invoiceId: string | null; heldRatings: number } | null; partner?: BillingPartner | null }
export interface UsageException { id: string; kind: string; billingAccountId: string | null; meterId: string | null; eventId: string | null; periodId: string | null; sourceRef: string | null; detail: Record<string, unknown> | null; status: string; resolution: string | null; detectedAt: string; partner?: BillingPartner | null }
export interface Dispute { id: string; billingAccountId: string; eventId: string; disputedQty: number; reason: string; note: string | null; raisedRole: string; status: string; createdAt: string; resolvedAt: string | null; correctionEventId: string | null }
export interface MeterBalance {
  meter: { id: string; key: string; name: string; unit: string }; billable: boolean; unlimited: boolean; unlimitedBecause: string | null;
  allowances: { id: string; sourceType: string; period: string; total: number; used: number; remaining: number }[]; packs: { id: string; remaining: number; reserved: number; expiresAt: string | null }[];
  overage: { authorizationId: string; capTzs: number; remainingTzs: number; expiresAt: string } | null; rate: { unitPriceTzs: number; version: number } | null;
}
export interface Preview {
  simulated: true; createsObligation: false; billable: boolean; quantity: number; unlimited: boolean; unlimitedBecause: string | null; verdict: string;
  allocation: { funding: string; fundingId: string | null; quantity: number; reason?: string }[]; rate: { version: number; unitPriceTzs: number } | null;
  charge: { overageQty: number; grossTzs: number; discountTzs: number; netTzs: number; outcome: string };
  budgets: { budgetId: string; includesTax: boolean; before: { percent: number | null }; after: { percent: number | null; exhausted: boolean }; newWarnings: number[]; exposure: { maxTzs: number; afterTzs: number; over: boolean } | null }[];
}
export interface UsageReport {
  isTestData: true; actualRevenueTzs: 0;
  consumption: Record<'attempted' | 'verified' | 'nonBillable' | 'late' | 'corrected' | 'disputed', number>;
  funding: Record<'includedAllowance' | 'prepaidPack' | 'authorisedOverage' | 'unfundedExceptions', number>;
  packs: Record<'remaining' | 'reserved' | 'expired', number>;
  money: Record<'ratedUninvoicedTzs' | 'heldTzs' | 'invoicedTzs' | 'collectedTzs', number>;
  providerCostTzs: number | null; estimatedMarginTzs: number | null; definitions: Record<string, string>;
}

export const usageApi = {
  overview: (token: string) => request<UsageOverview>(`${U}/overview`, {}, token),
  registry: (token: string) => request<Registry>(`${U}/meters`, {}, token),
  ledger: (token: string, f: UsageFilters = {}) => request<Rows<UsageEvent> & { lifecycle: string[] }>(`${U}/events${qs(f)}`, {}, token),
  packs: (token: string, f: UsageFilters = {}) => request<Rows<Pack>>(`${U}/packs${qs(f)}`, {}, token),
  periods: (token: string, f: UsageFilters = {}) => request<Rows<Period>>(`${U}/periods${qs(f)}`, {}, token),
  exceptions: (token: string, f: UsageFilters = {}) => request<Rows<UsageException> & { open: Record<string, number> }>(`${U}/exceptions${qs(f)}`, {}, token),
  report: (token: string, f: UsageFilters = {}) => request<UsageReport>(`${U}/report${qs(f)}`, {}, token),
  preview: (token: string, f: UsageFilters) => request<Preview>(`${U}/preview${qs(f)}`, {}, token),
  balances: (token: string, billingAccountId: string) => request<{ meters: MeterBalance[] }>(`${U}/accounts/${seg(billingAccountId)}/balances`, {}, token),
  createMeter: (token: string, body: Record<string, unknown>) => post<{ meter: Meter }>('/meters', body, token),
  saveDraft: (token: string, meterId: string, body: Record<string, unknown>) => post<{ version: MeterVersion }>(`/meters/${seg(meterId)}/versions`, body, token),
  reviewPeriod: (token: string, id: string) => post<{ period: Period }>(`/periods/${seg(id)}/review`, {}, token),
  closePeriod: (token: string, id: string) => post<{ period: Period }>(`/periods/${seg(id)}/close`, {}, token),
  reconcile: (token: string, body: Record<string, unknown> = {}) => post<{ found: Record<string, number> }>('/reconciliation/run', body, token),
  resolveException: (token: string, id: string, resolution: string) => post<{ exception: UsageException }>(`/exceptions/${seg(id)}/resolve`, { resolution }, token),
  disputes: (token: string, f: UsageFilters = {}) => request<Rows<Dispute & { partner: BillingPartner | null }>>(`${U}/disputes${qs(f)}`, {}, token),
  raiseDispute: (token: string, body: Record<string, unknown>) => post<{ dispute: Dispute }>('/disputes', body, token),
  reviewDispute: (token: string, id: string, note: string) => post<{ dispute: Dispute }>(`/disputes/${seg(id)}/review`, { note }, token),
};

/** BL-38: payments received whose benefit could not be applied (Revenue → Reconciliation). */
export interface UnappliedCase {
  id: string; noticeId: string; invoiceId: string; billingAccountId: string; paidTzs: number; reason: string; failures: number; detectedAt: string; status: 'open' | 'resolved';
  resolution: string | null; financialStatus: 'paid'; fulfilmentStatus: 'not_applied' | 'applied' | 'fulfilled_otherwise' | 'credited'; partner: BillingPartner | null;
}
export const unappliedApi = {
  list: (token: string, status = 'open') => request<Rows<UnappliedCase> & { resolutions: string[] }>(`/admin/partner-billing/reconciliation/unapplied${qs({ status })}`, {}, token),
  detail: (token: string, noticeId: string) => request<{ case: UnappliedCase; revalidation: { wouldApply: boolean; reason: string | null } | null; creditEntry: { amountTzs: number } | null }>(`/admin/partner-billing/reconciliation/unapplied/${seg(noticeId)}`, {}, token),
};
