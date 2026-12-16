// Commercial Intelligence (inside /admin/commercial → Revenue → Intelligence; P5b). Backend: fitflex-functions
// docs/partner-usage-api.md ("P5b"). EVERYTHING IS TEST DATA: simulations write nothing and oblige nobody, draft simulation
// plans have no price and never become real plans, observation runs are synthetic or masked non-production only, and nothing
// is ever deleted except by a P5b.1 removal: one ended, non-production run, requested by one person and approved by another,
// blocked by legal holds, verified afterwards (switch PARTNER_OBSERVATION_REMOVAL). Approving a run, resuming one, setting a retention policy and placing or releasing a legal hold are
// requests that a different person approves.
import { API_BASE, ApiError, request } from './api';

const I = '/admin/partner-intelligence';
const seg = encodeURIComponent;
const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};
const post = <T>(path: string, body: unknown, token: string) => request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }, token);
export type IntelFilters = { dataset?: string; from?: string; to?: string; partnerType?: string; meterKey?: string };

export const OBSERVATION_SOURCES = ['comms.sms', 'comms.whatsapp', 'comms.push_promotional', 'comms.campaign', 'vendor.bulk_import_rows'] as const;
export const INTEL_REQUEST_KINDS = ['observation_run_approve', 'observation_run_resume', 'observation_removal', 'retention_policy_set', 'legal_hold_place', 'legal_hold_release', 'retention_archive_approve', 'usage_capture_resume', 'usage_outbox_replay'] as const;

export interface Provenance { dataset: string; environment: string | null; productionData: false; runId?: string | null; runStatus?: string | null }
export interface Distribution {
  accountsWithUsage: number; accountsInScope: number | null; zeroUsageShare: number | null; total: number; average: number | null;
  median: number | null; p75: number | null; p90: number | null; p95: number | null; max: number | null; top10PercentShare: number | null; note: string;
}
export interface MetricRow { meterKey: string; state: 'measured' | 'unavailable'; reason?: string; values: Distribution | null; missing?: string[] }
export interface Metrics { isTestData: true; provenance: Provenance; period: { from: string; to: string }; partnerTypes: string[]; sampleSize: { accountsInScope: number | null }; rows: MetricRow[]; definitions: Record<string, string>; assumptions: string[] }
export interface SegmentRow { partnerType: string; usageBand: 'low' | 'middle' | 'high'; sizeBand: string | null; accounts: number; total: number; shareOfUsage: number | null }
export interface Segments { provenance: Provenance; meterKey: string; sampleSize: { accountsWithUsage: number }; bands: Record<string, string>; rows: SegmentRow[]; notes: string[] }
export interface AllowanceResult {
  simulationOnly: true; createsObligation: false; provenance: Provenance; meterKey: string;
  result: { accountsWithUsage: number; withinAllowance: number; exceedingAllowance: number; exceedingShare: number | null; simulatedExcessUnits: number; simulatedExcessAmountTzs: number; packsToCoverExcess: number | null; estimatedDeliveryCostTzs: number; excessDistribution: Distribution };
  warnings?: { code: string }[];
}
export interface AllowanceExtras {
  complimentaryCostTzs?: number; failedDeliveryCostTzs?: number; testTaxTzs?: number;
  atAdoption?: { adoptionPercent: number; accounts: number; simulatedExcessAmountTzs: number; estimatedDeliveryCostTzs: number };
}
export interface AdoptionMeter {
  meterKey: string; state: 'measured' | 'unavailable' | 'excluded'; reason?: string; adoptingAccounts?: number; shareOfEligible?: number | null; shareOfActive?: number | null;
  allEligibleDistribution?: Distribution | null; activeAccountDistribution?: Distribution; missing?: string[];
}
export interface AdoptionRow { partnerType: string; eligibleAccounts: number | null; activeAccounts: number; activeShareOfEligible: number | null; meters: AdoptionMeter[] }
export interface Adoption { provenance: Provenance; period: { from: string; to: string }; rows: AdoptionRow[]; definitions: Record<string, string>; assumptions: string[] }
export interface CandidateRow {
  partnerType: string; state: 'measured' | 'no_draft_plans'; accountsSeen?: number; smallestFittingTier?: Record<string, number>; exceedEveryDraftTier?: number;
  upgradeCandidates?: number; protectedExcluded?: number | null; missing?: string[];
}
export interface Candidates { provenance: Provenance; simulationOnly: true; createsObligation: false; rows: CandidateRow[]; definitions: Record<string, string>; notes: string[] }
export interface RemovalPreview {
  runId: string; runStatus: string; records: number; aggregates: number; keyHeld: boolean; deletes: false; productionDeletionAuthorised: false;
  legalHolds: { id: string; category: string | null; accountLevel: boolean; reasonCode: string }[]; blockers: string[]; eligible: boolean; pendingRequestId: string | null;
  removal: ObservationRemoval | null; keeps: string[]; note: string;
}
export interface ObservationRemoval {
  id: string; runId: string; requestId: string; environment: string; status: 'in_progress' | 'completed'; manifestSha256: string | null; manifestIsArchive: false;
  removedRecords: number | null; removedAggregates: number | null; keyRemoved: boolean | null; requestedBy: string; approvedBy: string; createdAt: string; completedAt: string | null;
}
export interface DraftPlan { id: string; partnerType: string; tier: 'basic' | 'growth' | 'pro'; name: string; allowances: Record<string, number>; note: string | null; status: string; createdBy: string; updatedAt: string | null; price: null; priceNote: string }
export interface PlanFit { plan: DraftPlan; accountsSeen: number; fitWithinAllowances: number; exceedSomeAllowance: number; simulatedExcessUnits: Record<string, number>; priceInputTzs: number | null; simulatedRevenueTzs: number | null }
export interface ProviderRow {
  meterKey: string; logicalMessages: number; billedSegmentsEstimated: number | null; accepted: number; delivered: number; failed: number; billedButNonBillable: number | null;
  estimatedCostTzs: number | null; actualCostTzs: number | null; tariff: 'verified' | 'unverified' | 'none'; verificationStatus: string; billablePublication: 'blocked'; evidenceNeeded: string[];
}
export interface AccountingRow { value: number | null; state: 'measured' | 'unavailable' | 'pending' | 'not_recorded'; definition: string; reason?: string }
export interface ObservationRun {
  id: string; name: string; status: 'draft' | 'approved' | 'paused' | 'killed' | 'completed'; sources: string[]; environment: string; partnerTypes: string[]; cohortSize: number | null;
  startsAt: string; endsAt: string; samplingBps: number; batchSize: number; maxRowsPerCall: number; statementTimeoutMs: number; createdBy: string; approvedBy: string | null;
  pausedAt: string | null; killedAt: string | null; killReason: string | null; completedAt: string | null; keyDestroyedAt: string | null; records: number;
}
export interface RetentionPolicy { id: string; category: string; version: number; retainDays: number | null; archiveAfterDays: number | null; legalBasisRef: string | null; effectiveFrom: string | null; effectiveTo: string | null }
export interface LegalHold { id: string; category: string | null; billingAccountId: string | null; reasonCode: string; reference: string | null; placedBy: string; placedAt: string; releasedAt: string | null }
export interface RetentionOverview {
  categories: { key: string; label: string; financial: boolean; current: RetentionPolicy | null; history: RetentionPolicy[] }[];
  legalHolds: LegalHold[]; manifests: { id: string; category: string; cutoff: string; eligibleCount: number; heldCount: number; checksum: string; requestedBy: string; approvedBy: string; createdAt: string }[];
}
export interface RetentionPreview { basis: string; deletes: false; automatedDeletion: false; categories: { category: string; label: string; financial: boolean; cutoff: string | null; olderThanCutoff: number | null; underLegalHold: number | null; eligible: number; reason: string | null }[]; note: string }
export interface CaptureStatus {
  captureEnabled: boolean; serverSwitchesOn: boolean; killed: boolean; killedBy: string | null; killReason: string | null;
  switchLog: { enabled: boolean; killed: boolean; changedBy: string; changedAt: string }[];
  deadLetters: { id: number; source: string; sourceId: string; attempts: number; lastError: string | null; gaveUpAt: string | null }[];
  backlog: { source: string; waiting: number; oldestCapturedAt: string | null; maxAttempts: number }[];
}
export interface UsageAlert { id: string; kind: string; refType: string; refId: string; partner: { name: string; partnerType: string } | null; thresholdDays: number; ageDays: number; raisedAt: string; acknowledgedAt: string | null; acknowledgedBy: string | null; closedAt?: string | null }
export interface LookupAccount { billingAccountId: string; businessName: string | null; partnerType: string; status: string; currency: string; taxJurisdiction: string | null; billingEmail: string | null }

export const intelApi = {
  metrics: (token: string, f: IntelFilters) => request<Metrics>(`${I}/metrics${qs(f)}`, {}, token),
  segments: (token: string, f: IntelFilters) => request<Segments>(`${I}/segments${qs(f)}`, {}, token),
  simulateAllowance: (token: string, body: Record<string, unknown>) => post<AllowanceResult & { result: AllowanceExtras; assumptions?: string[] }>(`${I}/simulate/allowance`, body, token),
  adoption: (token: string, f: IntelFilters) => request<Adoption>(`${I}/adoption${qs({ ...f, meterKey: undefined })}`, {}, token),
  upgradeCandidates: (token: string, f: IntelFilters) => request<Candidates>(`${I}/upgrade-candidates${qs({ ...f, meterKey: undefined })}`, {}, token),
  draftPlans: (token: string) => request<{ rows: DraftPlan[] }>(`${I}/draft-plans`, {}, token),
  saveDraftPlan: (token: string, body: Record<string, unknown>) => post<{ plan: DraftPlan }>(`${I}/draft-plans`, body, token),
  archiveDraftPlan: (token: string, id: string) => post<{ archived: true }>(`${I}/draft-plans/${seg(id)}/archive`, {}, token),
  simulatePlans: (token: string, body: Record<string, unknown>) => post<{ rows: PlanFit[]; notes: string[] }>(`${I}/simulate/plans`, body, token),
  providers: (token: string, f: IntelFilters) => request<{ rows: ProviderRow[]; providerCalls: false; notes: string[] }>(`${I}/provider-validation${qs(f)}`, {}, token),
  accounting: (token: string, f: IntelFilters) => request<{ rows: Record<string, AccountingRow>; notes?: string[] }>(`${I}/accounting${qs(f)}`, {}, token),
  /** A CSV of aggregates only (no ids, pseudonyms or emails). */
  exportCsv: async (token: string, report: string, f: IntelFilters) => {
    const res = await fetch(`${API_BASE}${I}/export${qs({ report, ...f })}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || `fitflex-intelligence-${report}.csv`;
    return { name, blob: await res.blob() };
  },
  runs: (token: string) => request<{ environment: { allowed: boolean; here: string | null; list: string[] }; productionAuthorised: false; rows: ObservationRun[] }>(`${I}/observation/runs`, {}, token),
  createRun: (token: string, body: Record<string, unknown>) => post<{ run: ObservationRun }>(`${I}/observation/runs`, body, token),
  pauseRun: (token: string, id: string) => post<{ run: ObservationRun }>(`${I}/observation/runs/${seg(id)}/pause`, {}, token),
  killRun: (token: string, id: string, reason: string) => post<{ run: ObservationRun }>(`${I}/observation/runs/${seg(id)}/kill`, { reason }, token),
  completeRun: (token: string, id: string) => post<{ run: ObservationRun }>(`${I}/observation/runs/${seg(id)}/complete`, {}, token),
  collect: (token: string, id: string) => post<{ read: number; recorded: number; repeat: number; bySource: Record<string, { read: number; recorded: number }> }>(`${I}/observation/runs/${seg(id)}/collect`, {}, token),
  reconciliation: (token: string, id: string) => request<{ rows: { meterKey: string; sourceRowsReadWindow: number; observedRecords: number; readUntil: string | null; note: string }[] }>(`${I}/observation/runs/${seg(id)}/reconciliation`, {}, token),
  removalPreview: (token: string, id: string) => request<RemovalPreview>(`${I}/observation/runs/${seg(id)}/removal-preview`, {}, token),
  removals: (token: string) => request<{ removalOn: boolean; rows: ObservationRemoval[] }>(`${I}/observation/removals`, {}, token),
  verifyRemoval: (token: string, id: string) => request<{ removal: ObservationRemoval; checkedAt: string; left: { records: number; aggregates: number; keyHeld: boolean }; verified: boolean }>(`${I}/observation/removals/${seg(id)}/verify`, {}, token),
  retention: (token: string) => request<RetentionOverview>('/admin/partner-retention', {}, token),
  retentionPreview: (token: string, basis: 'retain' | 'archive') => request<RetentionPreview>(`/admin/partner-retention/preview${qs({ basis })}`, {}, token),
  capture: (token: string) => request<CaptureStatus>('/admin/partner-usage/capture', {}, token),
  killCapture: (token: string, reason: string) => post<{ capture: { enabled: boolean; killed: true; boundaryAt: string | null } }>('/admin/partner-usage/capture/kill', { reason }, token),
  alerts: (token: string, status = 'open') => request<{ sent: false; thresholds: { late_review_age: number[] }; rows: UsageAlert[] }>(`/admin/partner-usage/alerts${qs({ status })}`, {}, token),
  acknowledgeAlert: (token: string, id: string) => post<{ alert: UsageAlert }>(`/admin/partner-usage/alerts/${seg(id)}/acknowledge`, {}, token),
  setMonitor: (token: string, thresholdDays: number[]) => post<unknown>('/admin/partner-usage/monitor', { key: 'late_review_age', thresholdDays }, token),
  lookup: (token: string, q: string) => request<{ fields: string[]; rows: LookupAccount[] }>(`/admin/partner-billing-lookup${qs({ q })}`, {}, token),
};
