// Revenue Centre → Provider payments (P5c). Backend: fitflex-functions docs/partner-provider-payments-api.md.
// AzamPay SANDBOX ONLY, TEST data only. Nothing here takes money or refunds it: staff read attempts, events, held cases and
// figures; a reconciliation maker proposes how a held payment is closed, and a different finance approver decides it.
import { request } from './api';
import type { FinancialRequest } from './partner-billing';

const P = '/admin/partner-billing/provider';
const seg = encodeURIComponent;
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};

export const ATTEMPT_STATUSES = ['created', 'initiating', 'pending_provider', 'verification_pending', 'verified', 'allocated', 'paid_unapplied',
  'failed', 'cancelled', 'expired', 'reconciliation_required', 'reversed'] as const;
export type AttemptStatus = typeof ATTEMPT_STATUSES[number];

export interface ProviderAttempt {
  id: string; reference: string; invoiceId: string; invoiceNumber: string; amountTzs: number; currency: 'TZS'; provider: 'azampay'; channel: 'mno';
  operator: string; phoneLast3: string | null; status: AttemptStatus; stage: string; failureReason: string | null; createdAt: string; expiresAt: string | null;
  verifiedAt: string | null; allocatedAt: string | null; isTest: true;
  billingAccountId: string; environment: 'sandbox' | 'live'; initiatedBy: string; initiationOutcome: 'accepted' | 'refused' | 'unknown' | null;
  providerRequestRef: string | null; providerTransactionId: string | null; verifiedAmountTzs: number | null; verification: Record<string, unknown> | null;
  noticeId: string | null; paymentRequestId: string | null; allocation: { parts: { target: string; amountTzs: number; reason: string }[]; invoiceStatus: string; activation: string } | null;
  allocationTries: number; lastAllocationError: string | null;
}
export interface ProviderEvent { id: string; receivedAt: string; signed: boolean; environment: string | null; providerStatus: string | null; operator: string | null; providerTransactionId: string | null; amountTzs: number | null; outcome: string; detail: string | null; reference?: string }
export interface ProviderCase {
  id: string; attemptId: string; billingAccountId: string; invoiceId: string; kind: string; providerTransactionId: string | null; reportedAmountTzs: number | null; expectedAmountTzs: number;
  status: 'open' | 'resolved'; resolution: 'allocate' | 'no_funds' | null; requestId: string | null; noticeId: string | null; resolvedBy: string | null; resolvedAt: string | null; openedAt: string;
}
export interface ProviderSummary {
  isTestData: true; currency: 'TZS';
  initiatedCount: number; initiatedTzs: number; pendingCount: number; pendingTzs: number; verifiedCount: number; verifiedTzs: number;
  allocatedToInvoicesTzs: number; creditedTzs: number; paidNotAppliedCount: number; paidNotAppliedTzs: number; heldCount: number; heldTzs: number; failedCount: number; expiredCount: number;
  // P5c.1 §8: each provider transaction counted once; verified = applied + credit + reversed (booksBalanced).
  automatedVerifiedCount?: number; automatedVerifiedTzs?: number; twoPersonVerifiedCount?: number; twoPersonVerifiedTzs?: number;
  reversedCount?: number; reversedTzs?: number; booksBalanced?: boolean; outcomeUnknownCount?: number; outcomeUnknownTzs?: number;
  unverifiedReportedCount?: number; unverifiedReportedTzs?: number; consumedCreditAfterReversalTzs?: number; outstandingInvoiceTzs?: number;
}
export interface ProviderHealth {
  switches: Record<'provider' | 'initiation' | 'checkout' | 'admin' | 'reconcile', boolean> & { amountAttested?: boolean };
  provider: { name: 'azampay'; configured: boolean; environment: string | null; initiationAllowed: boolean; collectionStatusQuery: boolean; statementApi: boolean };
  job: { lastRunAt: string | null; lastStatus: string | null; lastSuccessAt: string | null; lastError: string | null };
  stale: { verificationPending: number; openCases: number; reconciliationRequired: number };
}
export type AttemptFilters = { status?: string; billingAccountId?: string; invoiceId?: string; from?: string; to?: string };

export const providerApi = {
  attempts: (token: string, f: AttemptFilters = {}) => request<{ isTestData: true; attempts: ProviderAttempt[] }>(`${P}/attempts${qs(f)}`, {}, token),
  attempt: (token: string, id: string) => request<{ attempt: ProviderAttempt; events: ProviderEvent[]; cases: ProviderCase[] }>(`${P}/attempts/${seg(id)}`, {}, token),
  cases: (token: string, status = 'open') => request<{ cases: ProviderCase[] }>(`${P}/cases${qs({ status })}`, {}, token),
  unmatched: (token: string) => request<{ events: ProviderEvent[] }>(`${P}/events/unmatched`, {}, token),
  summary: (token: string, f: { from?: string; to?: string; billingAccountId?: string } = {}) => request<ProviderSummary>(`${P}/summary${qs(f)}`, {}, token),
  health: (token: string) => request<ProviderHealth>(`${P}/health`, {}, token),
  /** Opens a provider_payment_resolve request; a different person with partner_finance_approve decides it in Approvals. */
  resolve: (token: string, caseId: string, body: { resolution: 'allocate' | 'no_funds'; amountTzs?: number; providerTransactionId?: string; evidenceRef: string; reason: string }) =>
    request<{ request: FinancialRequest }>(`${P}/cases/${seg(caseId)}/resolve`, { method: 'POST', body: JSON.stringify(body) }, token),
  reconcileNow: (token: string) => request<{ skipped?: 'switch_off' | 'another_instance'; expired?: number; retried?: { allocated: number; failed: number }; books?: { mismatches: string[]; totalsConsistent: boolean } }>(`${P}/reconcile`, { method: 'POST', body: '{}' }, token),
};
