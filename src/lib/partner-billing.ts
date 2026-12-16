// Revenue Management (inside /admin/commercial). Backend: fitflex-functions docs/partner-billing-api.md.
// Admin only. EVERY DOCUMENT IS A TEST DOCUMENT in this phase: nothing here charges a real partner, issues a
// real invoice, sends a notification or pays anything out. Finance changes need a second person's approval.
import { API_BASE, ApiError, request } from './api';
import type { PartnerType, SubjectType } from './partner-commercial';

const B = '/admin/partner-billing';
const seg = encodeURIComponent;
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};
const post = <T>(path: string, body: unknown, token: string) => request<T>(`${B}${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) }, token);

export type Filters = Record<string, string | undefined>;
export interface BillingPartner { billingAccountId: string; subjectType: SubjectType; subjectId: string; partnerType: PartnerType; name: string; taxJurisdiction: string | null }
export interface Switches {
  billingEngine: boolean; invoiceIssuance: boolean; manualPaymentVerification: boolean; lifecycleJobs: boolean; notifications: boolean; shadowObservation: boolean;
  paymentProvider: boolean; featureEnforcement: boolean; enforcementCeiling: string; documentClass: string; liveCharging: boolean; notificationsSent: boolean;
}
export interface PolicyRules {
  trialDays: number; graceDays: number; pastDueDays: number; trialsPerAccount: number; renewalLeadDays: number; invoiceDueDays: number; reminderDaysBefore: number[];
  earlyRenewal: string; downgrade: string; cancellation: string; upgrade: string; proration: string; timezone: string; initialBillingPeriod: string;
}
export interface BillingOverview {
  isTestData: true; notice: string; actualRevenueTzs: number; switches: Switches; currentPolicy: { id: string; version: number; rules: PolicyRules } | null;
  invoiced: { count: number; totalTzs: number; taxTzs: number }; verifiedCollectionsTzs: number; outstandingTzs: number; creditNotesTzs: number; accountCreditTzs: number;
  refundRequestsTzs: number; refundsDisbursedTzs: number; monthlyRecurringRevenueTzs: number; annualisedRecurringRevenueTzs: number; payingSubscriptions: number;
  ageing: Record<'not_due' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus', number>; queues: { paymentNotices: number; financialRequests: number; failedActivations: number };
}
export interface TaxPolicy { id: string; jurisdiction: string; version: number; treatment: string; rateBps: number; pricesIncludeTax: boolean; level: string; rounding: string; inForce: boolean; effectiveFrom: string; effectiveTo: string | null }
export interface PlanPrice { id: string; planVersionId: string; planKey: string; planName: string; planVersion: number; partnerType: PartnerType; billingPeriod: string; priceTzs: number; inForce: boolean; effectiveFrom: string; effectiveTo: string | null }
export interface Configuration {
  switches: Switches; currentPolicy: { id: string; version: number; rules: PolicyRules } | null;
  policies: { id: string; version: number; rules: PolicyRules; effectiveFrom: string; effectiveTo: string | null }[]; taxPolicies: TaxPolicy[]; prices: PlanPrice[];
  proposedTestPolicy: PolicyRules; allowed: { billingPeriods: string[]; taxTreatments: string[]; paymentMethods: string[]; requestKinds: string[]; configurationKinds: string[] };
  transitions: Record<string, Record<string, string>>;
}
export interface Charge {
  id: string; billingAccountId: string; sourceType: string; description: string; status: string; statusReason: string | null; quantity: number; unitPriceTzs: number;
  discountTzs: number; netTzs: number; taxTzs: number; grossTzs: number; taxRateBps: number; periodStart: string | null; periodEnd: string | null; invoiceId: string | null;
  createdAt: string; partner: BillingPartner | null; commercialSource: { outcome: string; reason: string; discountPercent: number; decidedBy: string | null } | null;
}
export interface Invoice {
  id: string; number: string | null; billingAccountId: string; subscriptionId: string | null; status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'void';
  subtotalTzs: number; discountTzs: number; netTzs: number; taxTzs: number; totalTzs: number; paidTzs: number; creditedTzs: number; balanceTzs: number;
  issuedAt: string | null; dueAt: string | null; lapsedAt: string | null; overdue: boolean; voidReason: string | null; createdAt: string; isTest: boolean;
  documentNotice: string; isFiscalReceipt: false; billTo: { name: string; partnerType: PartnerType }; taxSnapshot: { jurisdiction: string; treatment: string; rateBps: number; pricesIncludeTax: boolean } | null;
  partner?: BillingPartner | null; bucket?: string;
}
export interface InvoiceLine { id: string; position: number; description: string; periodStart: string | null; periodEnd: string | null; quantity: number; unitPriceTzs: number; discountTzs: number; netTzs: number; taxTzs: number; grossTzs: number }
export interface Notice {
  id: string; invoiceId: string; billingAccountId: string; amountTzs: number; method: string; reference: string; paidOn: string; evidenceRef: string | null;
  status: 'submitted' | 'verified' | 'approved' | 'rejected' | 'withdrawn' | 'reversed'; submittedBy: string; submittedRole: string; submittedAt: string;
  verifiedBy: string | null; decidedBy: string | null; rejectionReason: string | null; activationStatus: string; activationError: string | null; partner?: BillingPartner | null;
}
export interface InvoiceDetail {
  invoice: Invoice; partner: BillingPartner | null; lines: InvoiceLine[]; notices: Notice[];
  allocations: { id: string; noticeId: string; amountTzs: number; reason: string | null; createdAt: string }[];
  creditNotes: { id: string; number: string; totalTzs: number; disposition: string; reason: string; issuedAt: string }[];
}
export interface BilledSubscription {
  id: string; billingAccountId: string; planVersionId: string; status: string; displayState: string; billingPeriod: string | null; currentPeriodStart: string | null;
  currentPeriodEnd: string | null; trialEndsAt: string | null; graceEndsAt: string | null; cancelAtPeriodEnd: boolean; pendingPlanVersionId: string | null; endReason: string | null;
  partner: BillingPartner | null; plan: { planName: string; planKey: string; version: number } | null; pendingPlan: { planName: string; version: number } | null;
}
export interface Allocation { id: string; noticeId: string; billingAccountId: string; target: string; invoiceId: string | null; amountTzs: number; reason: string | null; createdAt: string; partner: BillingPartner | null }
export interface FinancialRequest {
  id: string; kind: string; area: 'configuration' | 'finance'; billingAccountId: string | null; payload: Record<string, unknown>; summary: Record<string, unknown> | null; reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn'; requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null;
  result: Record<string, unknown> | null; partner: BillingPartner | null;
}
export interface Credits {
  creditNotes: { id: string; number: string; invoiceId: string; totalTzs: number; taxTzs: number; disposition: string; reason: string; issuedAt: string; partner: BillingPartner | null }[];
  adjustments: { id: string; kind: string; amountTzs: number; reason: string; status: string; createdAt: string; disbursed: false; partner: BillingPartner | null }[];
  creditEntries: { id: string; amountTzs: number; sourceType: string; createdAt: string; partner: BillingPartner | null }[];
}
export interface Receivables {
  asAt: string;
  accounts: { partner: BillingPartner | null; billingAccountId: string; invoices: number; not_due: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number; totalTzs: number }[];
  invoices: Invoice[];
}
export interface Reconciliation {
  balanced: boolean; failedActivations: Notice[];
  paymentsNeedingReview: { at: string; noticeId: string; reason: string; amountTzs: number; invoiceId?: string; partner: BillingPartner | null }[];
  unusedPrepaidReviews: { at: string; subscriptionId: string; addOn?: boolean; reason?: string; daysLeft: number; daysInPeriod: number; paidTzs: number; suggestedCreditTzs: number; partner: BillingPartner | null }[];
  invoicesNotMatchingAllocations: { id: string; number: string | null; paidTzs: number; allocatedTzs: number }[];
  accountCredits: { partner: BillingPartner | null; billingAccountId: string; creditTzs: number; negative: boolean }[];
}
export interface ReversalRow { noticeId: string; invoiceId: string; amountTzs: number; reference: string; reversedAt: string | null; state: 'open' | 'resolved'; partner: BillingPartner | null }
export interface ReversalCase {
  state: 'open' | 'resolved'; partner: BillingPartner | null; outstandingTzs: number; accountCreditTzs: number;
  reversedPayment: { noticeId: string; amountTzs: number; reference: string; method: string; paidOn: string; reversedAt: string | null; reason: string | null };
  invoice: { id: string; number: string | null; status: string; totalTzs: number; paidTzs: number };
  subscription: (BilledSubscription & { plan: { name: string; version: number } | null; accessRemoved: false }) | null;
  addOns: { id: string; status: string; quantity: number; paidByThisInvoice: boolean }[];
  commitments: { arrangementId: string; kind: string; protected: boolean }[]; planSource: { source: string; id: string | null } | null;
  requiredActions: { action: string; why: string; amountTzs?: number }[]; allowedDecisions: string[];
  decision: { at: string; by: string; decision: string; note: string } | null;
}
export interface BillingEvent { id: string; at: string; billingAccountId: string | null; kind: string; refType: string | null; refId: string | null; actorId: string | null; data: Record<string, unknown> | null }
type Rows<T> = { isTestData: true; rows: T[] };

export const billingApi = {
  overview: (token: string, f: Filters = {}) => request<BillingOverview>(`${B}/overview${qs(f)}`, {}, token),
  configuration: (token: string) => request<Configuration>(`${B}/configuration`, {}, token),
  charges: (token: string, f: Filters = {}) => request<Rows<Charge>>(`${B}/charges${qs(f)}`, {}, token),
  invoices: (token: string, f: Filters = {}) => request<Rows<Invoice>>(`${B}/invoices${qs(f)}`, {}, token),
  invoice: (token: string, id: string) => request<InvoiceDetail>(`${B}/invoices/${seg(id)}`, {}, token),
  notices: (token: string, f: Filters = {}) => request<Rows<Notice>>(`${B}/payment-notices${qs(f)}`, {}, token),
  allocations: (token: string, f: Filters = {}) => request<Rows<Allocation>>(`${B}/allocations${qs(f)}`, {}, token),
  subscriptions: (token: string, f: Filters = {}) => request<Rows<BilledSubscription> & { transitions: Record<string, Record<string, string>> }>(`${B}/subscriptions${qs(f)}`, {}, token),
  credits: (token: string, f: Filters = {}) => request<Credits>(`${B}/credits${qs(f)}`, {}, token),
  requests: (token: string, f: Filters = {}) => request<Rows<FinancialRequest>>(`${B}/requests${qs(f)}`, {}, token),
  receivables: (token: string, f: Filters = {}) => request<Receivables>(`${B}/receivables${qs(f)}`, {}, token),
  reconciliation: (token: string) => request<Reconciliation>(`${B}/reconciliation`, {}, token),
  reversals: (token: string, state = 'open') => request<Rows<ReversalRow>>(`${B}/reconciliation/reversals${qs({ state })}`, {}, token),
  reversalCase: (token: string, noticeId: string) => request<ReversalCase>(`${B}/reconciliation/reversals/${seg(noticeId)}`, {}, token),
  resolveReversal: (token: string, noticeId: string, decision: string, note: string) => post<{ state: string }>(`/reconciliation/reversals/${seg(noticeId)}/resolve`, { decision, note }, token),
  events: (token: string, f: Filters = {}) => request<Rows<BillingEvent>>(`${B}/events${qs(f)}`, {}, token),

  setTaxJurisdiction: (token: string, body: { subjectType: string; subjectId: string; jurisdiction: string | null }) => post<{ billingAccountId: string }>('/accounts/tax-jurisdiction', body, token),
  startTrial: (token: string, body: Record<string, unknown>) => post<{ subscription: BilledSubscription }>('/subscriptions/trial', body, token),
  subscribe: (token: string, body: Record<string, unknown>) => post<{ subscription: BilledSubscription; invoice: Invoice | null; held?: boolean }>('/subscriptions', body, token),
  cancel: (token: string, id: string, reason: string) => post<{ subscription: BilledSubscription }>(`/subscriptions/${seg(id)}/cancel`, { reason }, token),
  resume: (token: string, id: string) => post<{ subscription: BilledSubscription }>(`/subscriptions/${seg(id)}/resume`, {}, token),
  scheduleChange: (token: string, id: string, planVersionId: string | null) => post<{ subscription: BilledSubscription }>(`/subscriptions/${seg(id)}/scheduled-change`, { planVersionId }, token),
  draftInvoice: (token: string, billingAccountId: string) => post<{ invoice: Invoice }>('/invoices', { billingAccountId }, token),
  issue: (token: string, id: string) => post<{ invoice: Invoice }>(`/invoices/${seg(id)}/issue`, {}, token),
  discard: (token: string, id: string) => post<{ discarded: true }>(`/invoices/${seg(id)}/discard`, {}, token),
  applyCredit: (token: string, id: string, amountTzs: number) => post<{ invoice: Invoice }>(`/invoices/${seg(id)}/apply-credit`, { amountTzs }, token),
  retryActivation: (token: string, id: string) => post<{ activation: string }>(`/invoices/${seg(id)}/retry-activation`, {}, token),
  runLifecycle: (token: string) => post<{ ran: boolean; reason?: string; subscriptions?: number; renewalCharges?: number; expired?: number }>('/lifecycle/run', {}, token),
  submitNotice: (token: string, invoiceId: string, body: Record<string, unknown>) => post<{ notice: Notice }>(`/invoices/${seg(invoiceId)}/payment-notices`, body, token),
  verifyNotice: (token: string, id: string, note?: string) => post<{ notice: Notice }>(`/payment-notices/${seg(id)}/verify`, { note }, token),
  decideNotice: (token: string, id: string, decision: 'approve' | 'reject', reason?: string) => post<{ notice: Notice; invoice: Invoice }>(`/payment-notices/${seg(id)}/decide`, { decision, reason }, token),
  createRequest: (token: string, body: { kind: string; payload: Record<string, unknown>; reason: string; documentRef?: string }) => post<{ request: FinancialRequest }>('/requests', body, token),
  // R-14: acknowledgeDuplicate approves a request flagged possible_duplicate (the approver checked it is meant to repeat).
  decideRequest: (token: string, id: string, decision: 'approve' | 'reject', note?: string, acknowledgeDuplicate?: boolean) => post<{ request: FinancialRequest }>(`/requests/${seg(id)}/decide`, { decision, note, ...(acknowledgeDuplicate ? { acknowledgeDuplicate: true } : {}) }, token),
  withdrawRequest: (token: string, id: string) => post<{ request: FinancialRequest }>(`/requests/${seg(id)}/withdraw`, {}, token),

  /** A file that needs the session (the invoice PDF, a CSV export): fetched here, then handed to the browser. */
  file: async (token: string, path: string, fallback: string) => {
    const res = await fetch(`${API_BASE}${B}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || fallback;
    return { name, blob: await res.blob() };
  },
  pdfPath: (id: string) => `/invoices/${seg(id)}/pdf`,
  exportPath: (report: string, f: Filters = {}) => `/export${qs({ report, ...f })}`,
};
