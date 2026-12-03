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
  renewalPolicy: string; minQuantity: number; maxQuantity: number; effectiveFrom: string | null; effectiveTo: string | null; createdBy: string; approvedBy: string | null;
  inForce?: boolean; prices?: { id: string; billingPeriod: string; priceTzs: number; inForce: boolean }[];
  eligibility?: { kind: string; refId: string | null; value: number | null; effect: string }[]; dependencies?: { kind: string; otherAddOnId: string }[];
}
export interface AddOn { id: string; key: string; name: string; description: string | null; family: string; partnerTypes: PartnerType[]; status: string; heldBy?: number; versions?: AddOnVersion[] }
export interface Catalogue { addOns: AddOn[]; allowed: { kinds: string[]; sellableKinds: string[]; families: string[]; pricePeriods: string[]; partnerTypes: PartnerType[]; transitions: Record<string, Record<string, string>> } }
export interface AddOnInstance {
  id: string; billingAccountId: string; addOnId: string; addOnVersionId: string; status: string; source: string; quantity: number; billingPeriod: string | null;
  currentPeriodStart: string | null; currentPeriodEnd: string | null; graceEndsAt: string | null; cancelAtPeriodEnd: boolean; endReason: string | null;
  partner: BillingPartner | null; addOn: { key: string; name: string; version: number; kind: string; billingModel: string } | null;
}
export interface AddOnOrder { id: string; instanceId: string; quantity: number; billingPeriod: string; unitPriceTzs: number; status: string; orderedRole: string; createdAt: string; partner: BillingPartner | null; addOn: { name: string; version: number } | null }
export interface Available {
  onPlan: { key: string; isDefault: boolean } | null; hasPaidSubscription: boolean;
  addOns: { addOn: AddOn; version: AddOnVersion; prices: { billingPeriod: string; priceTzs: number }[]; forSale: boolean; eligible: boolean; reason: string | null; heldQuantity: number }[];
}
export interface AddOnOverview { products: number; publishedVersions: number; pendingOrders: number; enforcement: false; held: { purchased: number; complimentary: number; promotional: number; awaitingPayment: number; inGrace: number } }

export const addOnApi = {
  overview: (token: string) => request<AddOnOverview>(`${B}/overview`, {}, token),
  catalogue: (token: string) => request<Catalogue>(`${B}/catalogue`, {}, token),
  instances: (token: string, f: Record<string, string | undefined> = {}) => request<{ rows: AddOnInstance[] }>(`${B}/instances${qs(f)}`, {}, token),
  orders: (token: string, f: Record<string, string | undefined> = {}) => request<{ rows: AddOnOrder[] }>(`${B}/orders${qs(f)}`, {}, token),
  available: (token: string, subjectType: string, subjectId: string) => request<Available>(`${B}/available/${seg(subjectType)}/${seg(subjectId)}`, {}, token),
  create: (token: string, body: Record<string, unknown>) => post<{ addOn: AddOn }>('/catalogue', body, token),
  draft: (token: string, addOnId: string, body: Record<string, unknown>) => post<{ version: AddOnVersion; plannedFeatures: string[] }>(`/catalogue/${seg(addOnId)}/versions`, body, token),
  order: (token: string, body: Record<string, unknown>) => post<{ addOn: AddOnInstance; invoice: Invoice | null; held: boolean; order: { status: string } }>('/orders', body, token),
  cancel: (token: string, id: string, reason: string) => post<{ addOn: AddOnInstance }>(`/instances/${seg(id)}/cancel`, { reason }, token),
  resume: (token: string, id: string) => post<{ addOn: AddOnInstance }>(`/instances/${seg(id)}/resume`, {}, token),
};
