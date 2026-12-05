// Add-ons (inside /admin/commercial → Revenue). Backend: fitflex-functions docs/partner-addons-api.md.
// Admin only. EVERY RECORD IS A TEST RECORD in this phase. An add-on can only add to what a partner is entitled
// to; nothing here charges a real partner or restricts one. Publishing, pricing, granting and ending an add-on are
// requests on the shared two-person engine (billingApi.createRequest).
import { request } from './api';
import type { PartnerType } from './partner-commercial';
import type { BillingPartner, Invoice } from './partner-billing';

const B = '/admin/partner-addons';
const seg = encodeURIComponent;
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};
const post = <T>(path: string, body: unknown, token: string) => request<T>(`${B}${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) }, token);

export type Grants = { features: Record<string, true>; limits: Record<string, number> };
export interface AddOnVersion {
  id: string; addOnId: string; version: number; status: 'draft' | 'approved' | 'retired'; implementationStatus: 'implemented' | 'planned'; kind: string; grants: Grants;
  mergeMethod: string; billingModel: 'recurring' | 'one_time' | 'complimentary' | 'promotional'; billingPeriod: string | null; expiryPolicy: string; durationDays: number | null;
  billingAlignment?: 'independent' | 'subscription'; firstPeriodPolicy?: 'full_period' | 'future_activation' | 'initial_price'; decisionRef?: string | null;
  deliverableNow?: boolean; problems?: { key: string; why: string; releaseFlag?: string }[]; caps?: { key: string; cap: number }[];
  renewalPolicy: string; minQuantity: number; maxQuantity: number; effectiveFrom: string | null; effectiveTo: string | null; createdBy: string; approvedBy: string | null;
  inForce?: boolean; prices?: { id: string; billingPeriod: string; priceTzs: number; inForce: boolean }[];
  eligibility?: { kind: string; refId: string | null; value: number | null; effect: string }[]; dependencies?: { kind: string; otherAddOnId: string }[];
}
export interface Family { key: string; name: string; nameSw: string | null; description: string | null; sortOrder: number; status: 'active' | 'retired' }
export interface AddOn { id: string; key: string; name: string; description: string | null; family: string; familyKey: string | null; partnerTypes: PartnerType[]; status: string; heldBy?: number; versions?: AddOnVersion[] }
export interface Catalogue { addOns: AddOn[]; families: Family[]; allowed: { kinds: string[]; sellableKinds: string[]; eligibilityKinds: string[]; fulfilmentStates: string[]; pricePeriods: string[]; partnerTypes: PartnerType[]; transitions: Record<string, Record<string, string>> } }
export interface AddOnInstance {
  id: string; billingAccountId: string; addOnId: string; addOnVersionId: string; status: string; source: string; quantity: number; billingPeriod: string | null;
  currentPeriodStart: string | null; currentPeriodEnd: string | null; graceEndsAt: string | null; cancelAtPeriodEnd: boolean; endReason: string | null;
  pendingQuantity: number | null; aligned: boolean; startsAt: string | null; fulfilmentStatus: string; fulfilledAt: string | null; fulfilmentNote: string | null;
  redundantSince: string | null; renewalStopped: boolean; renewalStopReason: string | null;
  partner: BillingPartner | null; addOn: { key: string; name: string; version: number; kind: string; billingModel: string; billingAlignment?: string; familyKey?: string | null } | null;
}
export interface AddOnOrder { id: string; instanceId: string; quantity: number; billingPeriod: string; unitPriceTzs: number; status: string; orderedRole: string; createdAt: string; partner: BillingPartner | null; addOn: { name: string; version: number } | null }
export interface Available {
  onPlan: { key: string; isDefault: boolean } | null; hasPaidSubscription: boolean;
  addOns: { addOn: AddOn; version: AddOnVersion; prices: { billingPeriod: string; priceTzs: number }[]; forSale: boolean; eligible: boolean; reason: string | null; detail: Record<string, unknown> | null; heldQuantity: number }[];
}
export interface AddOnOverview { products: number; publishedVersions: number; pendingOrders: number; enforcement: false; selfServiceOrdering: boolean; servicesToDeliver: number; redundantAddOns: number; held: { purchased: number; complimentary: number; promotional: number; awaitingPayment: number; scheduled: number; inGrace: number } }
export interface AddOnEvent { id: string; at: string; kind: string; addOnName: string | null; billingAccountId: string | null; refType: string | null; refId: string | null; actorId: string | null; data: Record<string, unknown> | null }
export interface SimLine { description: string; recurring: boolean; quantity: number; unitPriceTzs: number; discountTzs: number; netTzs: number; taxTzs: number; grossTzs: number }
export interface SimEntitlement {
  key: string; name: string; type: 'boolean' | 'limit'; unit: string | null; current: boolean | number | null; before: boolean | number | null; after: boolean | number; unlimited: boolean; changed: boolean; added: number | null;
  sourceBefore: { source: string } | null; sourceAfter: { source: string } | null; steps: { method: string; instanceId?: string; addOnKey?: string }[]; operationalCap: number | null;
}
export interface Simulation {
  createsObligation: false; at: string; partner: { hasBillingAccount: boolean; partnerType: PartnerType };
  plan: { current: { key: string; name: string; isDefault: boolean } | null; simulated: { key: string; name: string; isDefault: boolean } | null };
  items: { index: number; addOn?: { id: string; key: string; name: string }; quantity?: number; billingPeriod?: string; aligned?: boolean; ok: boolean; error?: string; problem?: string | null; detail?: Record<string, unknown>; pricing?: { unitPriceTzs?: number; netTzs?: number; grossTzs?: number; outcome?: string; error?: string; charged?: boolean } }[];
  entitlements: SimEntitlement[]; redundantHeld: { instanceId: string; addOnId: string; source: string; keptUntil: string | null }[];
  protectedCommitments: { arrangementId: string; kind: string }[]; commercialTerms: { arrangementId: string; kind: string; percent: number | null; protected: boolean }[];
  pricing: { tax: { jurisdiction: string; treatment: string; rateBps: number } | null; taxNote: string | null; recurringNetTzs: number; oneTimeNetTzs: number; estimatedInvoice: { lines: SimLine[]; subtotalTzs: number; discountTzs: number; netTzs: number; taxTzs: number; totalTzs: number } };
}
type Money = { invoicedNetTzs: number; invoicedTaxTzs: number; invoicedGrossTzs: number; discountTzs: number; lines: number; collectedGrossTzs: number };
export interface AddOnReport {
  asAt: string; actualRevenueTzs: 0; note: string; revenue: { subscription: Money; recurringAddOn: Money; oneTimeAddOn: Money; other: Money };
  partPaidCollectedTzs: number; outstandingReceivablesTzs: number; accountCreditTzs: number; recurring: { addOnMonthlyRecurringTzs: number; addOnAnnualisedTzs: number };
  addOns: { active: number; purchased: number; complimentary: number; promotional: number; discountedCharges: number; discountTzs: number; renewals: number; subscriptionRenewals: number; cancellations: number };
  attachment: { accountsWithPaidSubscription: number; ofThoseHoldingABoughtAddOn: number; attachmentRatePct: number | null; freePlanAccountsHoldingABoughtAddOn: number };
  adoption: { addOnId: string; key: string; name: string; familyKey: string | null; partnerTypes: PartnerType[]; activeAddOns: number; units: number; partnersHolding: number; activePartnersOfType: number; adoptionPct: number | null; bySource: { purchase: number; complimentary: number; promotional: number } }[];
  definitions: Record<string, string>;
}

export const addOnApi = {
  overview: (token: string) => request<AddOnOverview>(`${B}/overview`, {}, token),
  catalogue: (token: string) => request<Catalogue>(`${B}/catalogue`, {}, token),
  instances: (token: string, f: Record<string, string | undefined> = {}) => request<{ rows: AddOnInstance[] }>(`${B}/instances${qs(f)}`, {}, token),
  orders: (token: string, f: Record<string, string | undefined> = {}) => request<{ rows: AddOnOrder[] }>(`${B}/orders${qs(f)}`, {}, token),
  available: (token: string, subjectType: string, subjectId: string) => request<Available>(`${B}/available/${seg(subjectType)}/${seg(subjectId)}`, {}, token),
  create: (token: string, body: Record<string, unknown>) => post<{ addOn: AddOn }>('/catalogue', body, token),
  draft: (token: string, addOnId: string, body: Record<string, unknown>) => post<{ version: AddOnVersion; plannedFeatures: string[]; partialFeatures: string[] }>(`/catalogue/${seg(addOnId)}/versions`, body, token),
  order: (token: string, body: Record<string, unknown>) => post<{ addOn: AddOnInstance; invoice: Invoice | null; held: boolean; order: { status: string }; joinedExistingDraft?: boolean; startsAt?: string; firstPeriod?: string }>('/orders', body, token),
  saveFamily: (token: string, body: Record<string, unknown>) => post<{ family: Family }>('/families', body, token),
  update: (token: string, addOnId: string, body: Record<string, unknown>) => post<{ addOn: AddOn }>(`/catalogue/${seg(addOnId)}`, body, token),
  events: (token: string, f: Record<string, string | undefined> = {}) => request<{ rows: AddOnEvent[] }>(`${B}/events${qs(f)}`, {}, token),
  simulate: (token: string, body: Record<string, unknown>) => post<Simulation>('/simulate', body, token),
  report: (token: string, f: Record<string, string | undefined> = {}) => request<AddOnReport>(`${B}/report${qs(f)}`, {}, token),
  quantity: (token: string, id: string, quantity: number | null) => post<{ addOn: AddOnInstance }>(`/instances/${seg(id)}/quantity`, { quantity }, token),
  renew: (token: string, id: string) => post<{ addOn: AddOnInstance; invoice: Invoice | null; alreadyRaised: boolean }>(`/instances/${seg(id)}/renew`, {}, token),
  fulfilment: (token: string, id: string, status: string, note: string) => post<{ addOn: AddOnInstance }>(`/instances/${seg(id)}/fulfilment`, { status, note }, token),
  cancel: (token: string, id: string, reason: string) => post<{ addOn: AddOnInstance }>(`/instances/${seg(id)}/cancel`, { reason }, token),
  resume: (token: string, id: string) => post<{ addOn: AddOnInstance }>(`/instances/${seg(id)}/resume`, {}, token),
};
