// Cost and Margin (inside /admin/commercial → Revenue → Cost and margin; P5a). Backend: fitflex-functions
// docs/partner-usage-api.md (P5a cost sections). Admin only. EVERYTHING IS TEST DATA: no provider is called, no real tariff
// is assumed, statements are test fixtures, and the simulator writes nothing. Publishing a cost rate and resolving a
// difference are requests that a different person approves.
import { request } from './api';
import type { FinancialRequest } from './partner-billing';

const C = '/admin/partner-costs';
const seg = encodeURIComponent;
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};
const post = <T>(path: string, body: unknown, token: string) => request<T>(`${C}${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) }, token);
type Rows<T> = { isTestData: true; rows: T[] };
export type CostFilters = Record<string, string | undefined>;

export const COST_REQUEST_KINDS = ['cost_rate_publish', 'cost_rate_retire', 'cost_reconciliation_resolve'] as const;

export interface CostOverview {
  isTestData: true; notice: string; switches: { costs: boolean };
  counts: Record<'providers' | 'services' | 'approvedRates' | 'draftRates' | 'unverifiedApprovedRates' | 'costEvents' | 'statements' | 'openItems' | 'pendingRequests', number>;
}
export interface CostService { id: string; providerId: string; key: string; name: string; meterId: string | null; unit: string; pricingCategory: string; currency: string; status: string; createdAt: string }
export interface CostProvider { id: string; key: string; name: string; channel: string; status: string; note: string | null; createdBy: string; createdAt: string; services: CostService[] }
export interface CostRate {
  id: string; serviceId: string; version: number; status: 'draft' | 'approved' | 'retired'; unitCost: number; currency: string; effectiveFrom: string | null; effectiveTo: string | null;
  basis: 'fixture' | 'quote' | 'contract' | 'statement_derived'; tariffVerified: boolean; reference: string | null; note: string | null; createdBy: string; createdAt: string; requestId: string | null; approvedBy: string | null; approvedAt: string | null;
}
export interface CostEvent {
  id: string; kind: 'estimate' | 'actual' | 'correction'; serviceId: string; rateVersionId: string | null; usageEventId: string | null; billingAccountId: string | null; category: string;
  quantity: number; unitCost: number; amount: number; currency: string; tariffVerified: boolean; statementLineId: string | null; correctsId: string | null; occurredAt: string; createdAt: string;
}
export interface CostStatement { id: string; providerId: string; reference: string; periodStart: string; periodEnd: string; currency: string; totalCost: number; lineCount: number; source: 'test_fixture'; recordedBy: string; recordedAt: string }
export interface ReconItem {
  id: string; kind: string; serviceId: string | null; costEventId: string | null; statementLineId: string | null; usageEventId: string | null; expected: number | null; actual: number | null;
  detail: Record<string, unknown> | null; status: 'open' | 'resolved'; resolution: string | null; requestId: string | null; resolvedBy: string | null; resolvedAt: string | null; createdAt: string;
}
export interface MarginRow { key: string; value: number | null; definition: string | null; status?: string; basis?: string; costBasis?: string }
export interface MarginReport {
  isTestData: true; month: string; noBillingAccount?: boolean; revenue: MarginRow[]; costs: MarginRow[]; result: MarginRow[];
  costByCategory: Record<string, { estimated: number; actual: number; best: number }>; unconvertedCosts: { count: number; currencies: string[] }; notes: string[];
}
export interface Simulation {
  simulationOnly: true; createsObligation: false;
  perPartner: {
    usage: Record<'expectedUses' | 'fromAllowance' | 'fromComplimentary' | 'fromPacks' | 'overageUnits' | 'failedUses' | 'nonBillableUses', number>;
    revenue: { subscriptionNetTzs: number; packSalesNetTzs: number; overageNetTzs: number; totalNetTzs: number; testTaxTzs: number; note: string };
    cost: Record<'includedTzs' | 'complimentaryTzs' | 'packConsumptionTzs' | 'overageTzs' | 'nonBillableTzs' | 'failedDeliveriesTzs' | 'totalTzs', number>;
    contributionTzs: number; marginPercent: number | null;
  };
  allPartners: { partners: number; revenueNetTzs: number; costTzs: number; contributionTzs: number } | null;
  warnings: { code: string; [k: string]: unknown }[];
  commercialException: { required: boolean; approved?: false; note?: string };
}
export interface CostAudit { id: string; at: string; actor: string; action: string; target: string; after: unknown; reason: string | null }

export const costApi = {
  overview: (token: string) => request<CostOverview>(`${C}/overview`, {}, token),
  providers: (token: string) => request<Rows<CostProvider> & { channels: string[] }>(`${C}/providers`, {}, token),
  services: (token: string, f: CostFilters = {}) => request<Rows<CostService> & { pricingCategories: string[] }>(`${C}/services${qs(f)}`, {}, token),
  rates: (token: string, f: CostFilters = {}) => request<Rows<CostRate> & { bases: string[] }>(`${C}/rates${qs(f)}`, {}, token),
  ledger: (token: string, f: CostFilters = {}) => request<Rows<CostEvent>>(`${C}/ledger${qs(f)}`, {}, token),
  statements: (token: string, f: CostFilters = {}) => request<Rows<CostStatement>>(`${C}/statements${qs(f)}`, {}, token),
  items: (token: string, f: CostFilters = {}) => request<Rows<ReconItem> & { openByKind: Record<string, number>; kinds: string[] }>(`${C}/reconciliation/items${qs(f)}`, {}, token),
  margin: (token: string, f: CostFilters = {}) => request<MarginReport>(`${C}/margin${qs(f)}`, {}, token),
  requests: (token: string, f: CostFilters = {}) => request<Rows<FinancialRequest>>(`${C}/requests${qs(f)}`, {}, token),
  audit: (token: string, f: CostFilters = {}) => request<Rows<CostAudit>>(`${C}/audit${qs(f)}`, {}, token),
  simulate: (token: string, body: Record<string, unknown>) => post<Simulation>('/simulate', body, token),
  createProvider: (token: string, body: Record<string, unknown>) => post<{ provider: CostProvider }>('/providers', body, token),
  createService: (token: string, body: Record<string, unknown>) => post<{ service: CostService }>('/services', body, token),
  draftRate: (token: string, body: Record<string, unknown>) => post<{ rate: CostRate }>('/rates', body, token),
  runEstimates: (token: string, body: Record<string, unknown> = {}) => post<{ created: number; skippedNoRate: number }>('/estimates/run', body, token),
  /** A provider statement entered as a TEST fixture (codes, quantities and amounts; no raw payloads). */
  recordStatement: (token: string, body: Record<string, unknown>) => post<{ statement: { id: string; reference: string; lineCount: number; totalCost: number } }>('/statements', body, token),
  reconcile: (token: string, statementId: string) => post<{ lines: number; found: Record<string, number>; opened: number }>(`/statements/${seg(statementId)}/reconcile`, {}, token),
};
