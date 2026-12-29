// FitFlex Rewards · M7-2 partner campaign builder (flag NEXT_PUBLIC_LOYALTY_CAMPAIGNS). Calls the M7-1A..D partner campaign
// API on fitflex-functions; the portal adds no business rule of its own. The server decides who may do what (the
// settings answer carries the caller's capabilities), which audiences the gym may use, every limit, and validation.
//
// Privacy: the partner's own cost estimate is shown to the gym's owner and managers only (the API never sends it to
// members, and redeem-only staff cannot open this area). An unsaved draft may be kept in this browser's localStorage for
// recovery after a refresh or a lost connection; it holds campaign wording and figures only, never a credential or
// member data, and is removed once the server has the same draft.
import { request } from './api';

export const LOYALTY_MANAGE_SCOPE = 'loyalty_manage';

type U = { userType?: string; aclPermissions?: string[] } | null | undefined;
/** Owner, or staff with `loyalty_manage`. Redeem-only staff (`loyalty_redeem`) do not manage campaigns. The server checks again. */
export function canManageCampaigns(user: U): boolean {
  if (user?.userType === 'gym_operator') return true;
  return user?.userType === 'gym_staff' && Array.isArray(user.aclPermissions) && user.aclPermissions.includes(LOYALTY_MANAGE_SCOPE);
}

export type Bi = { en: string; sw: string };
export const emptyBi = (): Bi => ({ en: '', sw: '' });
export type Audience = 'direct' | 'platform_pass' | 'both';
export const audienceOf = (cats: string[] | undefined): Audience => {
  const d = cats?.includes('direct'); const p = cats?.includes('platform_pass');
  return d && p ? 'both' : p ? 'platform_pass' : 'direct';
};
export const categoriesOf = (a: Audience): string[] => (a === 'both' ? ['direct', 'platform_pass'] : [a]);

export type Terms = {
  id: string; version: number; status: string; name: Bi; description: Bi; rewardName: Bi; rewardDescription: Bi; terms: Bi;
  rewardImageUrl?: string | null; eligibleCategories: string[]; stampsRequired: number; rewardValidityDays: number; estimatedCostTzs: number;
  rewardType?: string; passVisitsRequired?: number; passWindowDays?: number; welcomeCredits?: number; objective?: string | null;
  proposedEndsAt?: string | null; submittedAt?: string | null; decidedAt?: string | null; decisionReason?: string | null;
  requiredChanges?: { field?: string; message: string }[] | null; createdAt?: string;
  rejectionCategory?: string | null; rejection?: Rejection | null;
};
/** D-R129: what the gym may read about a rejected version. `explanation` is null when no publishable text exists. */
export type RequiredChange = { field: string | null; scope: 'field' | 'campaign'; message: string };
export type Rejection = { category: string | null; explanation: string | null; explanationAvailable: boolean; requiredChanges: RequiredChange[]; legacy: boolean };
export const REJECTION_CATEGORIES = ['information_unclear', 'reward_details', 'eligibility_rules', 'dates_duration', 'stock_or_cost', 'content_or_image', 'policy_compliance', 'other'];
/**
 * The rejection feedback of a terms version. The server's `rejection` is used as it is. An answer without one (an older
 * backend) gives the structured changes only: free text is never shown unless the server says it was written for the gym.
 */
export function rejectionOf(t: Terms | null | undefined): Rejection | null {
  if (!t || t.status !== 'rejected') return null;
  if (t.rejection) return t.rejection;
  return { category: null, explanation: null, explanationAvailable: false, legacy: true,
    requiredChanges: (t.requiredChanges ?? []).map(r => ({ field: r.field ?? null, scope: r.field ? 'field' as const : 'campaign' as const, message: r.message })) };
}
/** Campaign fields a required change or a validation answer can name → the label key. Unknown fields get the generic label. */
const FIELD_LABELS: Record<string, string> = {
  name: 'pc.f.name', description: 'pc.f.description', rewardName: 'pc.f.rewardName', rewardDescription: 'pc.f.rewardDescription', terms: 'pc.f.terms',
  rewardImageUrl: 'pc.fl.rewardImageUrl', qualifyingSources: 'pc.fl.qualifyingSources', eligibleCategories: 'pc.fl.eligibleCategories', stampsRequired: 'pc.f.stamps',
  rewardValidityDays: 'pc.f.validity', estimatedCostTzs: 'pc.fl.estimatedCostTzs', visibility: 'pc.fl.visibility', passVisitsRequired: 'pc.f.passVisits',
  passWindowDays: 'pc.fl.passWindowDays', welcomeCredits: 'pc.f.welcome', objective: 'pc.fl.objective', startsAt: 'pc.f.startsAt', endsAt: 'pc.f.endsAt',
  inventoryTotal: 'pc.f.inventory', rewardType: 'pc.f.rewardType', version: 'pc.fl.version',
};
export const fieldLabelKey = (path: string | null | undefined): string => FIELD_LABELS[String(path ?? '').split('.')[0]] ?? 'pc.fl.other';
/** Fields the builder can open directly (a required change links to them). */
export const EDITABLE_FIELDS = ['name', 'description', 'rewardName', 'rewardDescription', 'terms', 'eligibleCategories', 'stampsRequired', 'rewardValidityDays',
  'estimatedCostTzs', 'passVisitsRequired', 'passWindowDays', 'welcomeCredits', 'objective', 'startsAt', 'endsAt', 'inventoryTotal', 'rewardType'];

/** D-R131: the single primary business status and what each restriction means. */
export type PrimaryStatus = 'terminated' | 'fitflex_restricted' | 'termination_review' | 'gym_paused' | 'enrolment_closed' | 'active';
export type Operations = { enrolment: boolean | null; earning: boolean | null; redemption: boolean | null };
export type Standing = { primary: PrimaryStatus | null; restrictions: PrimaryStatus[]; operations: Operations; underReview: boolean };
type StandingSource = { status: string; holdBy?: string | null; holdKind?: string | null; redemptionWhileHeld?: string | null; enrolmentClosed?: boolean; terminated?: boolean;
  primaryStatus?: PrimaryStatus | null; restrictions?: PrimaryStatus[]; operations?: Operations; terminationReview?: { underReview: boolean; since: string | null } | null };
/**
 * The server's standing when it sends one; otherwise the same precedence worked out from the fields every backend
 * sends (terminated > FitFlex restricted > [review: server only] > gym paused > enrolment closed > active).
 */
export function standingOf(c: StandingSource): Standing {
  if (c.restrictions && c.operations) return { primary: c.primaryStatus ?? null, restrictions: c.restrictions, operations: c.operations, underReview: Boolean(c.terminationReview?.underReview) };
  const running = ['active', 'paused'].includes(c.status);
  const restrictions: PrimaryStatus[] = [];
  if (c.terminated) restrictions.push('terminated');
  if (c.status === 'paused' && c.holdBy && c.holdBy !== 'owner') restrictions.push('fitflex_restricted');
  if (c.status === 'paused' && c.holdBy === 'owner') restrictions.push('gym_paused');
  if (c.enrolmentClosed && running) restrictions.push('enrolment_closed');
  const blocked = c.status === 'paused' && c.redemptionWhileHeld === 'blocked';
  const operations: Operations = c.terminated ? { enrolment: false, earning: false, redemption: ['completed', 'cancelled'].includes(c.status) ? null : !blocked }
    : running || c.status === 'closing' ? { enrolment: c.status === 'active' && !c.enrolmentClosed, earning: c.status === 'active', redemption: !blocked }
      : { enrolment: null, earning: null, redemption: null };
  return { primary: restrictions[0] ?? (c.status === 'active' ? 'active' : null), restrictions, operations, underReview: false };
}
export type Campaign = {
  id: string; gymId: string; status: string; displayStatus: string; holdBy?: string | null; holdKind?: string | null; endReason?: string | null;
  startsAt: string; endsAt: string; inventoryTotal: number; committedCount: number; version: number; createdAt?: string; updatedAt?: string;
  currentTerms: Terms | null; openTerms: Terms | null; openChanges?: string[]; termsVersions?: Terms[]; enrolmentClosed?: boolean;
  // M7-3 (read from the same detail answer)
  holdReason?: string | null; holdReasonCategory?: string | null; redemptionWhileHeld?: string | null; attendanceCutoffAt?: string | null; finalisedAt?: string | null;
  enrolmentClosedAt?: string | null; enrolmentCloseCategory?: string | null; terminated?: boolean; terminatedAt?: string | null;
  passExposureReviewedInventory?: number | null; inventory?: Inventory;
  // D-R131 / D-R132 (sent by backends that have them)
  primaryStatus?: PrimaryStatus | null; restrictions?: PrimaryStatus[]; operations?: Operations; terminationReview?: { underReview: boolean; since: string | null } | null;
};
/** D-R117: the server's inventory breakdown (one source for partner and admin). committed = reserved + issued + under review + redeemed. */
export type Inventory = {
  total: number; committed: number; available: number; reservedProgressing: number; issuedOutstanding: number; underReview: number; redeemed: number;
  released: number; expired: number; voided: number; utilisation: number; ok?: boolean;
};
/** Statuses in which a change to the approved terms may be prepared (server: REVISABLE). */

/** M7-1E closure preview (GET closure-preview). Writes nothing. */
export type ClosureCards = { activeEnrolments: number; zeroProgress: number; welcomeCreditOnly: number; partialProgress: number; nearTarget: number;
  completedAwaitingIssue: number; issuedOutstanding: number; underReview: number; redeemed: number; openCases: number; openCorrections: number };
export type ClosurePreview = { campaignId: string; version: number; committed: number; asOf: string; freshUntil: string; canClose: boolean; outcome: string;
  refusal: string | null; effects: string[]; earningEndsAt: string | null; cards: ClosureCards; reasonCategories: string[]; pauseRecommendedFor: string[];
  otherExplanationMin: number; pauseAvailable: boolean; estimatedOutstandingCostTzs: number | null };
export type CancelPreview = { campaignId: string; version: number; committed: number; canCancel: boolean; outcome: 'cancelled_now' | 'closing' | 'use_close_enrolment' | 'not_allowed';
  effects: string[]; alternative: string | null; inventory: Inventory; outstandingRewards: number; estimatedOutstandingCostTzs: number | null };
export type InventoryPreview = { campaignId: string; version: number; existingInventory: number; additional: number; revisedInventory: number;
  estimatedCostPerRewardTzs: number | null; existingMaxCostTzs: number | null; incrementalMaxCostTzs: number | null; revisedMaxCostTzs: number | null;
  allowed: boolean; refusal: string | null };
export const REVISABLE = ['scheduled', 'active', 'paused'];
export type OverviewRow = {
  id: string; status: string; displayStatus: string; name: Bi | null; rewardName: Bi | null; objective?: string | null; startsAt: string; endsAt: string;
  version: number; openChange?: string | null; activeMembers: number; inventory?: { total: number; committed: number; available: number } | null;
  inventoryWarning?: 'low' | 'critical' | 'full' | null; attention: string[];
  holdBy?: string | null; holdKind?: string | null; enrolmentClosed?: boolean; terminated?: boolean; terminatedAt?: string | null; finalisedAt?: string | null;
  outstandingCommitments?: number; primaryStatus?: PrimaryStatus | null; restrictions?: PrimaryStatus[]; operations?: Operations;
  terminationReview?: { underReview: boolean; since: string | null } | null;
};
export type Overview = { gymId: string; asOf: string; totals: { campaigns: number; live: number; needsAttention: number; activeMembers: number; committed: number; available: number }; campaigns: OverviewRow[] };
export type Settings = {
  gymId: string; enablement: { enabled: boolean; /** Not sent by older backends. */ state?: 'open' | 'turned_off' | 'opens_on_approval' | 'not_opened'; stampsEnabled: boolean; allowedCategories: string[] }; availableCategories: string[];
  features: { platformMembers: boolean; sponsoredMembers: boolean; welcomeCredits: boolean };
  limits: { stampsRequired: [number, number]; rewardValidityDays: [number, number]; estimatedCostTzs: [number, number]; inventoryTotal: [number, number]; maxCampaignDays: number; nameMax: number; descriptionMax: number; termsMax: number };
  passDefaults: { visits: number; windowDays: number }; passWindows: number[]; welcomeMax: number; objectives: string[]; rewardTypes: string[]; pauseReasonCategories?: string[];
  fixed: { rewardsPerMember: number; maxStampsPerDay: number; fundedBy: string; cashValue: boolean; transferable: boolean };
  you: { role: 'owner' | 'manager' | string; capabilities: string[] };
};
export type FieldError = { path: string; code: string };
export type Handover = {
  current: { id: string; termsVersion: number; status: string; note?: string | null; preparedBy?: { kind: string; name: string | null }; preparedByYou?: boolean; preparedAt?: string; changedSince?: boolean } | null;
  history: { id: string; status: string; termsVersion: number; preparedAt?: string; closedAt?: string | null; closedBy?: { kind: string; name: string | null } | null; closeReason?: string | null }[];
};
export type Notice = { id: string; campaignId: string; kind: string; createdAt: string; by?: { kind: string; name: string | null } | null; read: boolean; actionRequired: boolean; resolved: boolean; resolution?: string | null; acknowledgeable?: boolean; data?: Record<string, unknown> };
export type HistoryEntry = { at: string; entityType: string; from?: string | null; to?: string | null; actor: { kind: string; name: string | null }; reason?: string | null; data?: Record<string, unknown> };
export type MemberPreview = {
  member: { name: Bi; description: Bi; rewardName: Bi; rewardDescription: Bi; terms: Bi; stampsRequired: number; rewardValidityDays: number; eligibleCategories: string[]; passVisitsRequired: number; passWindowDays: number; welcomeCredits: number };
  routes: { direct: boolean; pass: boolean; passVisitsRequired: number; passWindowDays: number; welcomeCreditsUpTo: number }; rules: string[];
  scenarios: { id: string; reason: string; eligible: boolean; route: string | null; passVisitsCounted: number; passVisitsRequired: number; welcomeCreditsUpTo: number }[];
};

/** What the form holds. Numbers stay strings while typed so a half-typed value is never silently coerced. */
export type Form = {
  objective: string; name: Bi; description: Bi; rewardName: Bi; rewardDescription: Bi; terms: Bi; audience: Audience;
  passVisitsRequired: string; passWindowDays: string; welcomeCredits: string; stampsRequired: string; rewardValidityDays: string;
  inventoryTotal: string; estimatedCostTzs: string; startsAt: string; endsAt: string;
};
const eatDay = (d: Date) => new Date(+d + 3 * 3_600_000).toISOString().slice(0, 10);
/** The server keeps endsAt as the instant the campaign ends (00:00 EAT after the last day; R.eatDayBounds(day).end).
 *  The last day a member can collect stamps is the EAT day just before it. */
export const lastDayOf = (endsAt: string | Date) => eatDay(new Date(+new Date(endsAt) - 1));
export function blankForm(s?: Settings | null, today = new Date()): Form {
  const start = new Date(+today + 7 * 86_400_000);
  return {
    objective: '', name: emptyBi(), description: emptyBi(), rewardName: emptyBi(), rewardDescription: emptyBi(), terms: emptyBi(), audience: 'direct',
    passVisitsRequired: String(s?.passDefaults.visits ?? 1), passWindowDays: String(s?.passDefaults.windowDays ?? 30), welcomeCredits: '0',
    stampsRequired: '10', rewardValidityDays: '30', inventoryTotal: '50', estimatedCostTzs: '', startsAt: eatDay(start), endsAt: eatDay(new Date(+start + 89 * 86_400_000)),
  };
}
const bi = (v: Partial<Bi> | null | undefined): Bi => ({ en: v?.en ?? '', sw: v?.sw ?? '' });
export function formFrom(c: Campaign, t: Terms): Form {
  return {
    objective: t.objective ?? '', name: bi(t.name), description: bi(t.description), rewardName: bi(t.rewardName), rewardDescription: bi(t.rewardDescription), terms: bi(t.terms),
    audience: audienceOf(t.eligibleCategories), passVisitsRequired: String(t.passVisitsRequired ?? 1), passWindowDays: String(t.passWindowDays ?? 30),
    welcomeCredits: String(t.welcomeCredits ?? 0), stampsRequired: String(t.stampsRequired), rewardValidityDays: String(t.rewardValidityDays),
    inventoryTotal: String(c.inventoryTotal), estimatedCostTzs: String(t.estimatedCostTzs ?? ''), startsAt: c.startsAt ? eatDay(new Date(c.startsAt)) : '',
    endsAt: (t.proposedEndsAt ?? c.endsAt) ? lastDayOf(t.proposedEndsAt ?? c.endsAt) : '',
  };
}
const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
/** The API body for create / edit. Fields the gym may not use are left out (the server would refuse them). */
export function bodyOf(f: Form, s: Settings | null, { isNew }: { isNew: boolean }) {
  const cats = categoriesOf(f.audience);
  const pass = cats.includes('platform_pass');
  return {
    name: f.name, description: f.description, rewardName: f.rewardName, rewardDescription: f.rewardDescription, terms: f.terms,
    objective: f.objective || null, eligibleCategories: cats, stampsRequired: int(f.stampsRequired), rewardValidityDays: int(f.rewardValidityDays),
    estimatedCostTzs: int(f.estimatedCostTzs || '0'),
    ...(pass ? { passVisitsRequired: int(f.passVisitsRequired), passWindowDays: int(f.passWindowDays) } : {}),
    ...(s?.features.welcomeCredits ? { welcomeCredits: int(f.welcomeCredits || '0') } : {}),
    ...(isNew ? { startsAt: f.startsAt, inventoryTotal: int(f.inventoryTotal) } : {}),
    endsAt: f.endsAt,
  };
}

/** D-R85: the partner's own planning estimate. Never a FitFlex charge; the redemption share is not stored. */
export function costPlan(costPerReward: number, inventory: number, redemptionPercent: number) {
  const ok = Number.isFinite(costPerReward) && costPerReward >= 0 && Number.isInteger(inventory) && inventory > 0;
  const pct = Math.min(100, Math.max(0, Math.round(redemptionPercent)));
  if (!ok) return null;
  const max = costPerReward * inventory;
  const expected = Math.round((max * pct) / 100 / 100) * 100; // rounded to the nearest 100 TZS
  return { max, expected, percent: pct };
}
export const formatTzs = (n: number, locale: string) => `TZS ${new Intl.NumberFormat(locale === 'sw' ? 'sw-TZ' : 'en-TZ', { maximumFractionDigits: 0 }).format(n)}`;

/** D-R88: starter templates only pre-fill existing fields; every one still needs validation and FitFlex approval. */
export const TEMPLATES = ['welcome_back', 'consistent_member', 'discover_classes', 'regular_visitors'] as const;
export type TemplateKey = typeof TEMPLATES[number];
export const TEMPLATE_VALUES: Record<TemplateKey, { objective: string; stampsRequired: number; rewardValidityDays: number; audience: Audience; days: number }> = {
  welcome_back: { objective: 'retention', stampsRequired: 4, rewardValidityDays: 30, audience: 'direct', days: 60 },
  consistent_member: { objective: 'member_loyalty', stampsRequired: 12, rewardValidityDays: 30, audience: 'direct', days: 90 },
  discover_classes: { objective: 'service_discovery', stampsRequired: 6, rewardValidityDays: 30, audience: 'both', days: 60 },
  regular_visitors: { objective: 'attendance', stampsRequired: 10, rewardValidityDays: 30, audience: 'both', days: 90 },
};

// ── Draft recovery (D-R… M7-2 item 17) ───────────────────────────────────────
const keyOf = (gymId: string, campaignId: string | null) => `ff.campaign.unsaved.${gymId}.${campaignId ?? 'new'}`;
export type Unsaved = { form: Form; baseVersion: number | null; savedAt: string };
export const unsaved = {
  read(gymId: string, campaignId: string | null): Unsaved | null {
    try { const v = localStorage.getItem(keyOf(gymId, campaignId)); return v ? JSON.parse(v) as Unsaved : null; } catch { return null; }
  },
  write(gymId: string, campaignId: string | null, form: Form, baseVersion: number | null) {
    try { localStorage.setItem(keyOf(gymId, campaignId), JSON.stringify({ form, baseVersion, savedAt: new Date().toISOString() })); } catch { /* not kept */ }
  },
  clear(gymId: string, campaignId: string | null) { try { localStorage.removeItem(keyOf(gymId, campaignId)); } catch { /* nothing */ } },
};
export const sameForm = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

// ── API ──────────────────────────────────────────────────────────────────────
const g = (gymId: string) => `/owner/loyalty/gyms/${encodeURIComponent(gymId)}`;
const one = (gymId: string, id: string) => `${g(gymId)}/campaigns/${encodeURIComponent(id)}`;
const send = <T,>(method: string, path: string, token: string, body: object = {}) => request<T>(path, { method, body: JSON.stringify(body) }, token);
export const campaignApi = {
  settings: (token: string, gymId: string) => request<{ settings: Settings }>(`${g(gymId)}/campaign-settings`, {}, token).then(r => r.settings),
  overview: (token: string, gymId: string) => request<{ overview: Overview }>(`${g(gymId)}/campaign-overview`, {}, token).then(r => r.overview),
  detail: (token: string, gymId: string, id: string) => request<{ campaign: Campaign }>(one(gymId, id), {}, token).then(r => r.campaign),
  create: (token: string, gymId: string, body: object) => send<{ campaign: Campaign }>('POST', `${g(gymId)}/campaigns`, token, body).then(r => r.campaign),
  edit: (token: string, gymId: string, id: string, body: object) => send<{ campaign: Campaign }>('PUT', `${one(gymId, id)}/draft`, token, body).then(r => r.campaign),
  validate: (token: string, gymId: string, id: string) => send<{ valid: boolean; fields: FieldError[] }>('POST', `${one(gymId, id)}/validate`, token),
  submit: (token: string, gymId: string, id: string, version: number) => send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/submit`, token, { version }).then(r => r.campaign),
  // M7-3a: withdraw what was sent to FitFlex (owner); start a change to approved terms (the first save carries the changes)
  withdraw: (token: string, gymId: string, id: string, version: number) => send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/withdraw`, token, { version }).then(r => r.campaign),
  revise: (token: string, gymId: string, id: string, body: object) => send<{ campaign: Campaign; changed: string[]; material: string[] }>('POST', `${one(gymId, id)}/revisions`, token, body),
  // M7-3b operations (owner or manager per the server's capabilities; the server decides).
  pause: (token: string, gymId: string, id: string, body: { version: number; reasonCategory: string; reason: string }) => send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/pause`, token, body).then(r => r.campaign),
  resume: (token: string, gymId: string, id: string, version: number) => send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/resume`, token, { version }).then(r => r.campaign),
  inventoryPreview: (token: string, gymId: string, id: string, inventoryTotal: number) => request<{ preview: InventoryPreview }>(`${one(gymId, id)}/inventory-preview?inventoryTotal=${encodeURIComponent(String(inventoryTotal))}`, {}, token).then(r => r.preview),
  increaseInventory: (token: string, gymId: string, id: string, version: number, inventoryTotal: number) => send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/inventory`, token, { version, inventoryTotal }).then(r => r.campaign),
  closurePreview: (token: string, gymId: string, id: string) => request<{ preview: ClosurePreview }>(`${one(gymId, id)}/closure-preview`, {}, token).then(r => r.preview),
  closeEnrolment: (token: string, gymId: string, id: string, body: { version: number; previewCommitted: number; confirm: true; reasonCategory: string; reason: string; pauseConsidered?: boolean }) =>
    send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/close-enrolment`, token, body).then(r => r.campaign),
  cancelPreview: (token: string, gymId: string, id: string) => request<{ preview: CancelPreview }>(`${one(gymId, id)}/cancel-preview`, {}, token).then(r => r.preview),
  cancel: (token: string, gymId: string, id: string, body: { version: number; reason: string; previewCommitted: number }) => send<{ campaign: Campaign }>('POST', `${one(gymId, id)}/cancel`, token, body).then(r => r.campaign),
  memberPreview: (token: string, gymId: string, id: string) => send<{ preview: MemberPreview }>('POST', `${one(gymId, id)}/member-preview`, token, {}).then(r => r.preview),
  history: (token: string, gymId: string, id: string) => request<{ history: HistoryEntry[] }>(`${one(gymId, id)}/history`, {}, token).then(r => r.history),
  handover: (token: string, gymId: string, id: string) => request<{ handover: Handover }>(`${one(gymId, id)}/handover`, {}, token).then(r => r.handover),
  prepareHandover: (token: string, gymId: string, id: string, version: number, note: string) =>
    send<{ handover: { id: string; status: string }; duplicate?: boolean }>('POST', `${one(gymId, id)}/handover`, token, { version, ...(note.trim() ? { note: note.trim() } : {}) }),
  returnHandover: (token: string, gymId: string, id: string, handoverId: string, reason: string) =>
    send<{ handover: { id: string; status: string } }>('POST', `${one(gymId, id)}/handover/return`, token, { handoverId, reason }),
  notices: (token: string, gymId: string) => request<{ notices: { unread: number; openActions: number; items: Notice[] } }>(`${g(gymId)}/campaign-notices?limit=50`, {}, token).then(r => r.notices),
  readNotice: (token: string, gymId: string, id: string) => send<{ ok: boolean }>('POST', `${g(gymId)}/campaign-notices/${encodeURIComponent(id)}/read`, token),
  resolveNotice: (token: string, gymId: string, id: string) => send<{ ok: boolean }>('POST', `${g(gymId)}/campaign-notices/${encodeURIComponent(id)}/resolve`, token, { resolution: 'acknowledged' }),
};

/** Where a campaign stands in the approval path (M7-2 item 22). */
export type Stage = 'draft' | 'with_owner' | 'with_fitflex' | 'changes_requested' | 'approved' | 'running' | 'ended';
export function stageOf(c: Pick<Campaign, 'status' | 'displayStatus'>, handoverReady: boolean): Stage {
  if (c.displayStatus === 'rejected') return 'changes_requested';
  if (c.status === 'draft') return handoverReady ? 'with_owner' : 'draft';
  if (c.status === 'pending_approval') return 'with_fitflex';
  if (c.status === 'scheduled') return 'approved';
  if (['active', 'paused'].includes(c.status)) return 'running';
  return 'ended';
}
export const STAGES: Stage[] = ['draft', 'with_owner', 'with_fitflex', 'approved', 'running'];

/** The open draft a gym user may change now (a new campaign's draft, or a revision draft). */
export const editableTerms = (c: Campaign | null) => (c?.openTerms && c.openTerms.status === 'draft' ? c.openTerms : null);
