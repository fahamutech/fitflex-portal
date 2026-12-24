// Partner monetisation P6: the partner's "Plans & billing" centre. Backend: fitflex-functions docs/partner-centre-api.md
// (plus the existing partner routes for add-ons, invoices, provider payments and usage). TEST data only; nothing here charges
// anyone. The server decides who sees what on every call: the billing-account owner sees everything for their own account,
// staff only what their workplace's plan allows.
import { request, requestBlob } from './api';

const seg = encodeURIComponent;
const post = (body: unknown = {}) => ({ method: 'POST', body: JSON.stringify(body) });
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};

export type FeatureStatus = 'included' | 'limited' | 'unlimited' | 'not_included' | 'planned';
export type FeatureOrigin = 'plan' | 'add_on' | 'arrangement' | 'adjusted' | 'default' | 'none';
export interface PlanRef { key: string; name: string; nameSw: string | null; rank: number; isDefault: boolean; versionId: string | null; version: number | null }
export interface FeatureRow {
  key: string; name: string; nameSw: string | null; category?: string; type: 'boolean' | 'limit' | string; unit: string | null;
  value: boolean | number | null; unlimited: boolean; status: FeatureStatus; origin?: FeatureOrigin; protected?: boolean; endsAt?: string | null;
}
export interface CentreSubscription {
  id: string; status: string; displayState: string; billingPeriod: string | null; source: string; plan: PlanRef | null;
  currentPeriodStart: string | null; currentPeriodEnd: string | null; trialEndsAt: string | null; graceEndsAt: string | null;
  cancelAtPeriodEnd: boolean; scheduledPlan: PlanRef | null; endReason: string | null;
  invoice: { id: string | null; status: string } | null;
}
export interface CentreSections {
  entitlements: boolean; plans?: boolean; subscriptionActions?: boolean; billing?: boolean; addOns?: boolean; addOnOrdering?: boolean; usagePackOrdering?: boolean;
  usage?: boolean; payments?: boolean; providerCheckout?: boolean; enquiries?: boolean; notices?: boolean;
}
export interface CentreMoney {
  currency: 'TZS'; payableNowTzs: number; openInvoices: number; overdueInvoices: number; nextDueAt: string | null; accountCreditTzs: number; creditIsCash: false;
  underReview: { count: number; tzs: number }; outcomeUnknown: number; paidNotApplied: { count: number; tzs: number }; nextRenewalAt: string | null;
}
export interface UsageScope {
  eligibleGyms: { id: string; name: string | null }[];
  excludedGyms: { id: string; name: string | null; reason: 'billing_owner_not_designated' | 'billed_to_another_owner' | string }[];
}
export interface CentreOverview {
  isTestData: true; restrictionsApplied: false; viewer: { role: 'billing_owner' | 'staff'; partnerType: 'gym' | 'trainer' | 'vendor'; gymId?: string; gymBilledToAnotherOwner?: true; billingOwnerNotDesignated?: true; billingAuthority?: string;
    /** P7.0 closure §3 (OD-1): set only for a partly designated owner; server-decided. */
    usagePurchasingOnly?: true; usageScope?: UsageScope };
  billingSetup?: { state: SetupState; taxConfigured: boolean };
  plan: PlanRef; isDefaultPlan: boolean; entitlementCounts: Partial<Record<FeatureStatus, number>>; protectedBenefits: boolean;
  sections: CentreSections; subscription?: CentreSubscription | null; money?: CentreMoney | null; recentNotices?: { id: string; template: string; createdAt: string }[];
}
/** P6.1 §6: business billing details the partner sends for finance review. */
export type SetupState = 'not_started' | 'pending_review' | 'correction_required' | 'approved';
export interface BillingSetup {
  id: string; reference: string; state: SetupState; legalName: string; tradingName: string | null; tin: string | null; vrn: string | null; addressLine: string; region: string; country: 'TZ';
  requestedJurisdiction: string | null; submittedAt: string; reviewedAt: string | null; correctionReason: string | null; isTest: true;
  partner?: { name?: string } | null; status?: string;
}
export interface BillingSetupView { state: SetupState; current: BillingSetup | null; approved: BillingSetup | null; taxConfigured: boolean; jurisdictions: string[]; operationalAccess: 'unchanged'; canSubmit: boolean }
export type BillingSetupInput = { legalName: string; tradingName?: string; tin?: string; vrn?: string; addressLine: string; region: string; requestedJurisdiction?: string | null };
export interface CatalogueEntry extends PlanRef {
  current: boolean; sellable: boolean; action: 'current' | 'subscribe' | 'schedule_downgrade' | 'cancel_to_default' | 'none';
  reason: 'not_priced' | 'not_offered' | 'request_pending' | null; trialDays: number;
  prices: { billingPeriod: string; priceTzs: number; taxTzs: number; totalTzs: number }[]; features: FeatureRow[];
}
export interface Catalogue {
  currentPlan: PlanRef; taxIncluded: boolean; testTax: { rateBps: number; pricesIncludeTax: boolean } | null; trialAvailable: boolean;
  proration: 'none'; downgradeAt: 'period_end'; cancellationAt: 'period_end'; upgradeAfter: 'verified_payment'; plans: CatalogueEntry[];
}
export type SubscriptionAction = 'subscribe' | 'trial' | 'schedule_change' | 'clear_scheduled_change' | 'cancel' | 'resume' | 'withdraw';
export interface SubscriptionPreview {
  createsObligation: false; action: SubscriptionAction; selfServiceAvailable: boolean;
  current: { plan: PlanRef; isDefaultPlan: boolean; subscription: CentreSubscription | null };
  rules: { proration: 'none'; refund: 'none'; benefitsBeforeVerifiedPayment: false; immediateCancellation: false; invoiceIssuedBy: 'fitflex_finance'; standardInvoicesIssuedAutomatically?: boolean };
  target?: { plan: PlanRef; billingPeriod: string };
  changes?: { key: string; name: string; nameSw: string | null; type: string; before: boolean | number | null; after: boolean | number | null; unlimited: boolean; keptBy: FeatureOrigin | null; status: FeatureStatus }[];
  addOnOverlap?: { addOnInstanceId: string; name: string; keptUntil: string | null }[];
  effective?: 'now' | 'period_end' | 'after_verified_payment' | 'not_possible'; effectiveAt?: string | null;
  pricing?: { billingPeriod: string; priceTzs?: number; discountTzs?: number; netTzs?: number; taxTzs?: number; totalTzs?: number; accountCreditTzs?: number; estimatedPayableTzs?: number; nextRenewalTzs?: number; testTax?: { rateBps: number } | null; discountReason?: string | null } | null;
  trial?: { days: number; endsAt: string | null; charge: 0; used: boolean };
  afterwards?: { plan: 'default'; paidPeriodKept: true; refund: 'none' };
  reviewNeeded?: boolean; allowed?: boolean; sellable?: false; reason?: string;
}
export interface CentreNotice { id: string; template: string; createdAt: string; data: Record<string, string | number> }
export interface CentreTerms {
  legalStatus: 'draft_pending_counsel'; acceptanceRequired: false;
  policy: { version: number; trialDays: number; graceDays: number; pastDueDays: number; renewalLeadDays: number; invoiceDueDays: number; downgrade: string; cancellation: string; upgrade: string; proration: string; timezone: string; usagePeriod: string } | null;
  credit: { cash: false; withdrawable: false; appliedBy: string; usableFor: string };
  verification: { manual: string; automated: string }; disputes: { usage: string; billing: string; financeRecordsChangedBy: string };
  documents: { invoices: string; notice: string; fiscalReceipts: string };
}
export const ENQUIRY_CATEGORIES = ['unrecognised_payment', 'payment_not_confirmed', 'invoice_discrepancy', 'usage_dispute', 'missing_benefit', 'account_credit', 'subscription_change', 'cancellation'] as const;
export type EnquiryCategory = typeof ENQUIRY_CATEGORIES[number];
export type EnquiryRelated = 'invoice' | 'payment_attempt' | 'payment_notice' | 'addon' | 'subscription' | 'usage_event';
export interface Enquiry {
  id: string; reference: string; category: EnquiryCategory; relatedType: EnquiryRelated | null; relatedId: string | null; status: 'open' | 'answered' | 'closed';
  createdAt: string; updatedAt: string; closedAt: string | null; messages?: { id: string; author: 'partner' | 'fitflex'; authorId?: string; body: string; createdAt: string }[];
  billingAccountId?: string; createdBy?: string; partner?: { name?: string; subjectType?: string } | null; queue?: 'finance' | 'support';
  /** P7.0 closure §6: FitFlex staff only. An internal target, not a promise to the partner. */
  internal?: EnquiryInternal;
}
export type EnquiryPriority = 'standard' | 'duplicate_charge' | 'unauthorised_charge' | 'paid_not_applied';
export interface EnquiryInternal {
  priority: EnquiryPriority; source: 'staff' | 'category' | 'default'; target: { amount: number; unit: 'working_days' | 'hours'; configured: boolean };
  dueAt: string; respondedAt: string | null; state: 'due' | 'overdue' | 'met' | 'missed' | 'closed_without_reply'; internalOnly: true;
  prioritySetBy: string | null; prioritySetAt: string | null;
}

// ── Existing partner routes the centre brings together ──────────────────────
export interface PartnerInvoice {
  id: string; number: string | null; status: string; currency: 'TZS'; subtotalTzs: number; discountTzs: number; netTzs: number; taxTzs: number; totalTzs: number;
  paidTzs: number; creditedTzs: number; balanceTzs: number; periodStart: string | null; periodEnd: string | null; issuedAt: string | null; dueAt: string | null;
  lapsedAt: string | null; overdue: boolean; documentNotice: string; isFiscalReceipt: false;
}
export interface InvoiceDetail {
  invoice: PartnerInvoice;
  lines: { id: string; description: string; quantity: number; unitPriceTzs: number; discountTzs: number; netTzs: number; taxTzs: number; grossTzs: number; periodStart: string | null; periodEnd: string | null }[];
  notices: { id: string; amountTzs: number; method: string; reference: string; paidOn: string | null; status: string }[];
  creditNotes: { id: string; number: string; totalTzs: number; disposition: string; issuedAt: string }[];
}
export type AttemptStage = 'accepted' | 'pending' | 'success_reported' | 'verified' | 'fulfilled' | 'paid_not_applied' | 'failed' | 'cancelled' | 'expired' | 'under_review' | 'reversed' | 'unknown';
export interface PaymentAttempt {
  id: string; reference: string; invoiceId: string; invoiceNumber: string; amountTzs: number; operator: string; phoneLast3: string | null; status: string; stage: AttemptStage;
  failureReason: string | null; createdAt: string; expiresAt: string | null; verifiedAt: string | null; allocatedAt: string | null; reconciliation?: 'none' | 'under_review' | 'outcome_unknown';
}
export interface PaymentMethods {
  methods: ({ method: 'mobile_money_push'; available: boolean; operators: string[]; wholeBalanceOnly: true; maxAmountTzs: number; unavailableReason: string | null; environment: string | null }
    | { method: 'manual_notice'; available: true; verifiedBy: 'two_people'; wholeBalanceOnly: false })[];
}
export interface PaymentPosition {
  outstandingTzs: number; outstanding: { invoiceId: string; invoiceNumber: string; balanceTzs: number; dueAt: string | null }[]; accountCreditTzs: number;
  paidNotApplied: { invoiceId: string; paidTzs: number; since: string }[]; attempts: PaymentAttempt[];
}
export interface PaymentReceipt {
  fiscalReceipt: false;
  receipt: { reference: string; invoiceNumber: string; operator: string; phoneLast3: string | null; paidTzs: number; appliedToInvoiceTzs: number; accountCreditTzs: number;
    benefits: 'applied' | 'not_yet_applied' | 'reversed'; verifiedAt: string | null; allocatedAt: string | null; reversed: boolean };
}
export interface AddOnOffer {
  addOn: { id: string; key: string; name: string; nameSw: string | null; description: string | null; family: string };
  version: { id: string; kind: string; billingModel: string; billingPeriod: string | null; minQuantity: number; maxQuantity: number | null; durationDays: number | null };
  prices: { billingPeriod: string; priceTzs: number }[]; forSale: boolean; eligible: boolean; reason: string | null; heldQuantity: number;
  /** P7.0 closure §3: a prepaid usage pack that grants nothing account-wide. */
  usageOnly?: boolean;
}
export interface AddOnHeld {
  id: string; addOnId: string; status: string; source: string; quantity: number; billingPeriod: string | null; currentPeriodEnd: string | null; graceEndsAt: string | null;
  cancelAtPeriodEnd: boolean; invoiceId: string | null; fulfilmentStatus: string; redundantSince: string | null; renewalStopped: boolean;
  addOn: { name: string; nameSw: string | null; kind?: string } | null;
}
export interface UsageSummary {
  meters: { meter: { id: string; key: string; name: string; nameSw: string | null; unit: string }; billable: boolean; unlimited: boolean; unlimitedBecause: string | null;
    allowances: { id: string; sourceType: string; period: string; total: number | null; used: number; remaining: number | null }[];
    packs: { id: string; remaining: number; reserved: number; expiresAt: string | null }[];
    overage: { capTzs: number; remainingTzs: number; expiresAt: string | null } | null; rate: { unitPriceTzs: number } | null }[];
  packs: { id: string; remainingQty: number; consumedQty: number; expiresAt: string | null; status: string; source: string }[];
  periods: { id: string; month: string; status: string; startsAt: string; endsAt: string }[];
  alerts: { at: string; kind: string; data: Record<string, unknown> }[];
  disputes: { id: string; eventId: string; reason: string; status: string; createdAt?: string }[];
}
export interface UsageEvent { id: string; meterId: string; quantity: number; status: string; occurredAt: string; billable?: boolean; charge?: { amountTzs?: number } | null }

export const centreApi = {
  overview: (token: string) => request<CentreOverview>('/partner/centre', {}, token),
  entitlements: (token: string) => request<{ viewer: { role: string }; plan: PlanRef; isDefaultPlan: boolean; features: FeatureRow[]; protectedTerms: { kind: string; endsAt: string | null }[] }>('/partner/centre/entitlements', {}, token),
  plans: (token: string) => request<Catalogue>('/partner/centre/plans', {}, token),
  preview: (token: string, body: { action: SubscriptionAction; planVersionId?: string; billingPeriod?: string }) =>
    request<SubscriptionPreview>('/partner/centre/subscription/preview', post(body), token),
  act: (token: string, action: SubscriptionAction, body: { planVersionId?: string; billingPeriod?: string; reason?: string } = {}) =>
    request<{ subscription?: CentreSubscription; awaiting?: string | null }>(`/partner/centre/subscription/${action.replace(/_/g, '-')}`, post(body), token),
  notifications: (token: string) => request<{ delivery: 'off'; notifications: CentreNotice[] }>('/partner/centre/notifications', {}, token),
  terms: (token: string) => request<CentreTerms>('/partner/centre/terms', {}, token),
  enquiries: (token: string) => request<{ enquiries: Enquiry[] }>('/partner/centre/enquiries', {}, token),
  enquiry: (token: string, id: string) => request<{ enquiry: Enquiry }>(`/partner/centre/enquiries/${seg(id)}`, {}, token),
  openEnquiry: (token: string, body: { category: EnquiryCategory; message: string; relatedType?: EnquiryRelated; relatedId?: string }) =>
    request<{ enquiry: Enquiry }>('/partner/centre/enquiries', post(body), token),
  replyEnquiry: (token: string, id: string, message: string) => request<{ enquiry: Enquiry }>(`/partner/centre/enquiries/${seg(id)}/messages`, post({ message }), token),
  billingSetup: (token: string) => request<BillingSetupView>('/partner/centre/billing-setup', {}, token),
  submitBillingSetup: (token: string, body: BillingSetupInput) => request<{ setup: BillingSetup }>('/partner/centre/billing-setup', post(body), token),

  // Existing partner routes (P4–P5c.1).
  invoices: (token: string) => request<{ creditTzs: number; invoices: PartnerInvoice[] }>('/partner/billing/invoices', {}, token),
  invoice: (token: string, id: string) => request<InvoiceDetail>(`/partner/billing/invoices/${seg(id)}`, {}, token),
  invoicePdf: (token: string, id: string) => requestBlob(`/partner/billing/invoices/${seg(id)}/pdf`, token, 'invoice-test.pdf'),
  submitNotice: (token: string, id: string, body: { amountTzs: number; method: string; reference: string; paidOn: string }) =>
    request<{ notice: { id: string; status: string } }>(`/partner/billing/invoices/${seg(id)}/payment-notices`, post(body), token),
  withdrawNotice: (token: string, id: string) => request<unknown>(`/partner/billing/payment-notices/${seg(id)}/withdraw`, post(), token),
  paymentMethods: (token: string) => request<PaymentMethods>('/partner/billing/payment-methods', {}, token),
  payments: (token: string) => request<PaymentPosition>('/partner/billing/payments', {}, token),
  /** Pays the WHOLE balance (the server decides the amount). The key makes a retry of the same click return the same attempt. */
  checkout: (token: string, invoiceId: string, body: { phone: string; operator?: string }, idempotencyKey: string) =>
    request<{ attempt: PaymentAttempt; replayed?: boolean }>(`/partner/billing/invoices/${seg(invoiceId)}/checkout`, { ...post(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  attempt: (token: string, id: string) => request<{ attempt: PaymentAttempt }>(`/partner/billing/payment-attempts/${seg(id)}`, {}, token),
  receipt: (token: string, id: string) => request<PaymentReceipt>(`/partner/billing/payment-attempts/${seg(id)}/receipt`, {}, token),
  addOnOffers: (token: string) => request<{ selfServiceOrdering: boolean; addOns: AddOnOffer[] }>('/partner/addons', {}, token),
  addOnPreview: (token: string, items: { addOnVersionId: string; quantity?: number; billingPeriod?: string }[]) => request<unknown>('/partner/addons/preview', post({ items }), token),
  /** Order intent for the caller's own account (PARTNER_ADDONS_SELF_SERVICE). Never active before a verified payment. */
  addOnOrder: (token: string, body: { addOnVersionId: string; quantity?: number; billingPeriod?: string }) => request<unknown>('/partner/addons/orders', post(body), token),
  addOnsMine: (token: string) => request<{ addOns: AddOnHeld[] }>('/partner/addons/mine', {}, token),
  addOnCancel: (token: string, id: string, reason: string) => request<unknown>(`/partner/addons/${seg(id)}/cancel`, post({ reason }), token),
  addOnResume: (token: string, id: string) => request<unknown>(`/partner/addons/${seg(id)}/resume`, post(), token),
  usage: (token: string) => request<UsageSummary>('/partner/usage', {}, token),
  usageEvents: (token: string, f: { meterId?: string; limit?: number } = {}) => request<{ events: UsageEvent[] }>(`/partner/usage/events${qs(f)}`, {}, token),
  disputeUsage: (token: string, body: { eventId: string; reason: string; note?: string }) => request<unknown>('/partner/usage/disputes', post(body), token),
};

/** FitFlex finance: billing enquiries (partner_billing replies and closes; partner_finance_view reads). */
export const enquiryAdminApi = {
  list: (token: string, status = 'open') => request<{ enquiries: Enquiry[] }>(`/admin/partner-billing/enquiries${qs({ status })}`, {}, token),
  get: (token: string, id: string) => request<{ enquiry: Enquiry }>(`/admin/partner-billing/enquiries/${seg(id)}`, {}, token),
  reply: (token: string, id: string, message: string) => request<{ enquiry: Enquiry }>(`/admin/partner-billing/enquiries/${seg(id)}/reply`, post({ message }), token),
  close: (token: string, id: string) => request<{ enquiry: Enquiry }>(`/admin/partner-billing/enquiries/${seg(id)}/close`, post(), token),
  setPriority: (token: string, id: string, priority: EnquiryPriority, reason: string) => request<{ enquiry: Enquiry }>(`/admin/partner-billing/enquiries/${seg(id)}/priority`, post({ priority, reason }), token),
};

/** FitFlex finance: partner billing details (partner_billing reviews; partner_finance_view reads). */
export const setupAdminApi = {
  list: (token: string, status = 'submitted') => request<{ setups: BillingSetup[] }>(`/admin/partner-billing/setups${qs({ status })}`, {}, token),
  approve: (token: string, id: string) => request<{ setup: BillingSetup; jurisdiction: { filed: boolean; reason?: string } }>(`/admin/partner-billing/setups/${seg(id)}/approve`, post(), token),
  correction: (token: string, id: string, reason: string) => request<{ setup: BillingSetup }>(`/admin/partner-billing/setups/${seg(id)}/correction`, post({ reason }), token),
  /** P7.0 L-3: file (or link) the requested tax configuration of an approved setup; repeating it never files twice. */
  fileJurisdiction: (token: string, id: string) => request<{ setup: BillingSetup; jurisdiction: { filed: boolean; reason?: string; alreadyFiled?: boolean; linked?: boolean } }>(`/admin/partner-billing/setups/${seg(id)}/file-jurisdiction`, post(), token),
};

/** A key for one checkout click: stays the same if that click is retried, so AzamPay is never asked twice. */
export function newCheckoutKey(): string {
  const c = typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined;
  if (c && 'randomUUID' in c) return `pc-${c.randomUUID()}`;
  return `pc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Bounded status refresh after a checkout (low-bandwidth friendly): 5, 10, 20, 40 seconds, then the partner refreshes by hand. */
export const STATUS_BACKOFF_MS = [5000, 10000, 20000, 40000] as const;

/** Payment stages a partner sees. An outcome we do not know is never shown as failed. */
export const STAGE_TONE: Record<AttemptStage, 'success' | 'warning' | 'danger' | 'gray' | 'info'> = {
  accepted: 'info', pending: 'info', success_reported: 'info', verified: 'success', fulfilled: 'success', paid_not_applied: 'warning',
  failed: 'danger', cancelled: 'gray', expired: 'warning', under_review: 'warning', reversed: 'gray', unknown: 'warning',
};
