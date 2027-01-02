// Thin client for the bfast-functions backend.

import { MEMBER_PORTAL, TRAINER_PORTAL } from './flags';
import type { PassVisits } from './pass-visits';

// Set by next.config.mjs, which refuses to build or start without it (config/environment.mjs). Never defaulted to the live
// backend: if it were ever missing, requests would go nowhere rather than to production.
const BASE = process.env.NEXT_PUBLIC_API_BASE || '';
/** production | staging | uat | test | development: every one but production shows the environment banner. */
export const FITFLEX_ENV = process.env.NEXT_PUBLIC_FITFLEX_ENV || 'development';
/** The API server address (for feature modules that build their own requests, e.g. src/lib/shop-banners.ts). */
export const API_BASE = BASE;

/** Admin view-only read of a partner's declared details (GET /admin/{trainers|gym-owners}/:id/personal-details). */
export interface PartnerPersonalDetails {
  dateOfBirth: string | null;
  age: number | null;
  gender: 'male' | 'female' | 'other' | null;
  genderFrom: 'trainer_profile' | 'person' | null;
  source: 'person' | 'member' | null;
}

/**
 * GET /operator/gyms/:gymId/entrance-qr and GET /admin/gyms/:gymId/entrance-qr. `payload` is the app-only code
 * (fitflex:gym:<id>:<sig>); `webUrl` (<portal>/g/?q=<payload>) is what a phone camera opens, and is present only
 * when the server has PORTAL_PUBLIC_URL set.
 */
/** A payment QR linked to a gym (admin). The merchant number itself is never returned, only its last 4 digits. */
export interface GymPaymentQrCode { id: string; merchantName: string | null; last4: string | null; /** Whose QR staff say it is ('M-Pesa', 'CRDB Bank'); absent on an older server. */ provider?: string | null; linkedAt: string; linkedBy: string | null }
export interface GymEntranceQr { gymId: string; gymName: string; payload: string; webUrl?: string }

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    super(`API ${status}`);
    this.status = status;
    this.body = body;
  }
}

let _onUnauthorized: (() => void) | null = null;
/** Tell the session a request came back 401 (for XHR uploads outside request()). */
export function notifyUnauthorized() { _onUnauthorized?.(); }

/** Register a callback invoked when any API call returns 401. */
export function setOnUnauthorized(cb: (() => void) | null) {
  _onUnauthorized = cb;
}

let _onPasswordChangeRequired: (() => void) | null = null;

/**
 * Register a callback invoked when any API call answers 403 password_change_required:
 * the session belongs to someone who must replace the start password an admin set.
 */
export function setOnPasswordChangeRequired(cb: (() => void) | null) {
  _onPasswordChangeRequired = cb;
}

/** Fewest characters the backend accepts for a portal password (POST /auth/portal/password). */
export const PORTAL_PASSWORD_MIN_LENGTH = 10;

/**
 * True when the session token carries `pwc: true` (must choose their own password first).
 * Reads the JWT payload only; the server still decides, and a token that cannot be read counts as false.
 */
export function tokenRequiresPasswordChange(token: string | null | undefined): boolean {
  if (!token) return false;
  const part = token.split('.')[1];
  if (!part) return false;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    return payload?.pwc === true;
  } catch {
    return false;
  }
}

// Identity V2 (decision C3b): this build understands persons and personas.
// The backend ignores the header unless its V2 flags are on.
export const IDENTITY_V2_CLIENT = 'identity-v2';

type SessionResult = { token: string; user: { id: string; userType: string; gymId?: string; email?: string; portalUser?: boolean; aclPermissions?: string[]; organizationUser?: boolean; organizationRoles?: string[]; organizationIds?: string[]; passwordChangeRequired?: boolean } };

// The portal never registers anyone. It asks for an admin profile first (as it
// always has), then for an existing gym owner profile, then an existing gym
// staff profile. Only "no such profile" moves on to the next role; any other
// refusal (suspended, email not verified, …) is final.
const PORTAL_SIGN_IN_ROLES = [
  { requestedRole: 'admin' },
  { requestedRole: 'gym_operator', existingOnly: true },
  { requestedRole: 'gym_staff', existingOnly: true },
  // A business that sells on FitFlex, and its staff (vendor portal, S2). Never created here.
  { requestedRole: 'vendor', existingOnly: true },
  { requestedRole: 'vendor_staff', existingOnly: true },
  // Running-event organizers and their staff (events S2, decision D3). Never created here: POST /me/organizer does.
  { requestedRole: 'event_organizer', existingOnly: true },
  { requestedRole: 'organizer_staff', existingOnly: true },
  // A trainer's own workspace (flag NEXT_PUBLIC_TRAINER_PORTAL). Last: someone who also runs a gym or a shop lands
  // there first and can switch. Never created here.
  ...(TRAINER_PORTAL ? [{ requestedRole: 'trainer', existingOnly: true }] : []),
];
/** Session user types that open the vendor area (/vendor). */
export const VENDOR_USER_TYPES = new Set(['vendor', 'vendor_staff']);
/** Session user types that open the organizer area (/organizer) — events S2 (D3). */
export const ORGANIZER_USER_TYPES = new Set(['event_organizer', 'organizer_staff']);
const NO_SUCH_PROFILE = new Set(['admin_self_registration_not_allowed', 'profile_not_found']);
/** Roles in a B2B organisation that see its billing (invoices, payments, statement). */
export const ORG_BILLING_ROLES = new Set(['owner', 'admin', 'finance']);
/** Roles that see the organisation's people (beneficiaries). Everyone sees its programmes. */
export const ORG_PEOPLE_ROLES = new Set(['owner', 'admin', 'manager', 'hr', 'analyst']);

/** How a person is named when adding them: the email or mobile number of their FitFlex account, or their user id. */
export type UserContact = { userId?: string; email?: string; phone?: string };
export function userContact(text: string): UserContact {
  const value = text.trim();
  if (value.includes('@')) return { email: value };
  if (/^usr_/i.test(value)) return { userId: value };
  return { phone: value };
}

/** A persona (User row) of the signed-in Person, as the backend returns it. */
export interface PersonaSummary {
  id: string;
  userType: string;
  displayName?: string | null;
  approvalStatus?: string;
  accountStatus?: string;
  onboardingCompleted?: boolean;
  portalOnly?: boolean;
}

export type InviteRole = 'member' | 'staff' | 'trainer';

/** An invitation as the organisation that sent it sees it (Identity V2 · I6). */
export interface GymInvitation {
  id: string;
  role: InviteRole;
  status: 'pending' | 'claimed' | 'accepted' | 'declined' | 'cancelled' | 'expired';
  identifierType: 'phone' | 'email';
  identifierValue?: string;
  expiresAt: string;
  createdAt: string;
  plan?: { tier: string; durationUnit: 'D' | 'W' | 'M'; startDate: string; endDate: string };
  paidAmountTzs?: number | null;
  /** A paid invitation that expired unaccepted: re-issue it or record the refund. */
  needsResolution?: boolean;
}

export interface GymInvitationInput {
  role: InviteRole;
  phone?: string;
  email?: string;
  aclPermissions?: string[];
  durationUnit?: 'D' | 'W' | 'M';
  startDate?: string;
  endDate?: string;
  tier?: string;
  paidAmount?: number;
}

export async function request<T>(
  path: string,
  opts: RequestInit = {},
  token?: string,
  /** Return true when a 401 body is a business refusal, not a dead session (no sign-out). */
  isRefusal401?: (body: unknown) => boolean,
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      'x-fitflex-client': IDENTITY_V2_CLIENT,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {})
    }
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && _onUnauthorized && !isRefusal401?.(body)) {
      _onUnauthorized();
    }
    if (res.status === 403 && (body as { error?: string } | null)?.error === 'password_change_required') {
      _onPasswordChangeRequired?.();
    }
    throw new ApiError(res.status, body);
  }
  return body as T;
}

/** Shared failure path of the multipart and blob helpers: same 401 / password rules as request(). */
async function failFrom(res: Response): Promise<never> {
  const body = await res.json().catch(() => null);
  if (res.status === 401 && _onUnauthorized) _onUnauthorized();
  if (res.status === 403 && (body as { error?: string } | null)?.error === 'password_change_required') _onPasswordChangeRequired?.();
  throw new ApiError(res.status, body);
}

/**
 * POST (or PUT) a FormData body. The Content-Type header is left unset on purpose: the browser adds
 * multipart/form-data with the boundary. Errors are ApiError, as for request().
 */
export async function requestForm<T>(path: string, form: FormData, token?: string, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    body: form,
    headers: { 'x-fitflex-client': IDENTITY_V2_CLIENT, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) return failFrom(res);
  return (await res.json().catch(() => null)) as T;
}

/** GET a file with the sign-in header (a plain link carries no token). fileName comes from Content-Disposition, else `fallbackName`. */
export async function requestBlob(path: string, token?: string, fallbackName = 'download'): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'x-fitflex-client': IDENTITY_V2_CLIENT, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) return failFrom(res);
  const disposition = res.headers.get('content-disposition') ?? '';
  const fileName = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? fallbackName;
  return { blob: await res.blob(), fileName };
}

/** "?a=1&b=2" from the set values of `params`, or "". */
export function qs(params: object): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Group routes of a company's HR, or of a B2B organisation's own users. */
const groupsBase = (orgId?: string) => (orgId ? `/b2b/organizations/${encodeURIComponent(orgId)}/groups` : '/corporate/groups');

/** A PIN is always exactly four digits. */
export const isPin = (pin: string) => /^[0-9]{4}$/.test(pin);

/** The sign-in password the app derives from a PIN; the portal must send the same. */
export const passwordForPin = (pin: string) => `fitflex-pin:${pin}`;


// ─── Moderation (admin, 'moderation' / 'moderation_decide' scopes) ───
export type ModerationEntityType = 'gym' | 'trainer' | 'vendor' | 'product';
export type ModerationStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'hidden';
export type ModerationAction = 'approve' | 'reject' | 'suspend' | 'hide' | 'restore' | 'reopen' | 'require_review';
export type ModerationCounts = Record<ModerationStatus, number>;
export type ModerationRow = {
  entityType: ModerationEntityType; id: string; name: string; subtitle: string | null; status: string; tier?: string | null;
  moderationStatus: ModerationStatus; reason: string | null; decidedBy: string | null; decidedAt: string | null;
};
export type ModerationList = { items: ModerationRow[]; total: number; nextCursor: number | null; counts: ModerationCounts };
export type ModerationEvent = {
  id: string; entityType: ModerationEntityType; entityId: string; action: ModerationAction;
  fromStatus: ModerationStatus | null; toStatus: ModerationStatus; reason: string | null; actor: string; at: string;
};
export type ModerationDetail = {
  entityType: ModerationEntityType;
  summary: { id: string; name: string; subtitle: string | null; status: string; tier?: string | null };
  moderationStatus: ModerationStatus; reason: string | null; decidedBy: string | null; decidedAt: string | null;
  eligibility: { ok: boolean; reasons: string[] };
  history: ModerationEvent[];
  allowedActions: Array<{ action: ModerationAction; reasonRequired: boolean }>;
};
export type ModerationDecision = { entityType: ModerationEntityType; entityId: string; from: ModerationStatus; to: ModerationStatus; heldPromotions: number };


// ─── Promotions (admin: 'promotions', 'promotions_approve', 'campaigns' scopes) ───
export type PromotionType = 'featured' | 'promoted' | 'sponsored' | 'recommended' | 'campaign';
export type PromotionStatus = 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'active' | 'paused' | 'expired' | 'completed' | 'rejected' | 'cancelled';
export type PromotionPlacement = 'gym_discovery' | 'trainer_discovery' | 'vendor_discovery' | 'marketplace' | 'search_results' | 'home' | 'campaign_page';
export type GeoScope = { areaIds: string[]; radius?: { lat: number; lng: number; km: number } };
export type PromotionEntity = { id: string; name: string; subtitle: string | null; status: string };
export type Promotion = {
  id: string; entityType: ModerationEntityType; entityId: string; type: PromotionType; status: PromotionStatus; effectiveStatus: PromotionStatus;
  statusReason: string | null; campaignId: string | null; partnerRef: string | null; startsAt: string; endsAt: string; priority: number; boostWeight: number;
  geoScope: GeoScope; audience: Record<string, unknown>; categories: string[]; isCommercial: boolean; relationshipType: string | null;
  commercialRef: string | null; disclosureLabel: string | null; notes: string | null; createdBy: string; submittedBy: string | null; approvedBy: string | null;
  placements: PromotionPlacement[]; label: string | null; entity: PromotionEntity | null; createdAt: string; updatedAt: string;
};
export type PromotionList = { items: Promotion[]; total: number; nextCursor: number | null };
export type CapacityRow = { placement: PromotionPlacement; type: PromotionType; max: number; used: number; available: number; full: boolean };
export type AuditEntry = { id: string; at: string; actor: string; action: string; target: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
export type PromotionDetail = {
  promotion: Promotion; eligibility: { ok: boolean; reasons: string[] }; capacity: CapacityRow[]; history: AuditEntry[]; allowedActions: string[];
};
export type PromotionPreview = {
  entity: PromotionEntity; eligibility: { ok: boolean; reasons: string[] }; capacity: CapacityRow[]; canApprove: boolean;
  warnings: Array<{ code: string; reasons?: string[]; capacity?: CapacityRow[] }>;
};
export type PromotionInput = {
  entityType: ModerationEntityType; entityId: string; type: PromotionType; placements: PromotionPlacement[]; startsAt: string; endsAt: string;
  priority: number; boostWeight: number; geoScope: GeoScope; categories: string[]; campaignId?: string | null; partnerRef?: string | null;
  isCommercial: boolean; relationshipType?: string | null; commercialRef?: string | null; disclosureLabel?: string | null; notes?: string | null;
};
export type PromotionReference = {
  entityTypes: ModerationEntityType[];
  promotionTypes: Record<PromotionType, { label: string; disclosure: string; commercial: 'required' | 'forbidden' | 'either' }>;
  relationshipTypes: Record<string, string>;
  placements: Record<PromotionPlacement, { label: string; entityTypes: ModerationEntityType[] }>;
  defaultLimits: Record<PromotionType, number>; defaultMaxBoostFraction: number; maxPriority: number;
};
export type PromotionOverview = {
  active: number; scheduled: number; paused: number; drafts: number; pendingPromotionRequests: number; pendingModeration: number;
  moderation: ModerationCounts; expiringSoon: Array<{ id: string; entityType: ModerationEntityType; entityId: string; type: PromotionType; endsAt: string }>;
  recent: AuditEntry[];
};
export type PlacementLimit = {
  placement: PromotionPlacement; label: string; promotionType: PromotionType; entityTypes: ModerationEntityType[]; maxSlots: number;
  source: 'config' | 'default'; maxBoostFraction: number; rotationMode: 'none' | 'time_slice'; rotationWindowMinutes: number; used: number;
};
export type PromotionCampaign = {
  id: string; name: string; description: string | null; status: 'draft' | 'active' | 'ended' | 'cancelled'; statusReason: string | null;
  startsAt: string; endsAt: string; geoScope: GeoScope; createdBy: string; createdAt: string; updatedAt: string; promotionCount?: number;
};
export type PromotionMetrics = {
  impressions: number; searchAppearances: number; clicks: number; detailViews: number; saves: number; bookingClicks: number; subscriptionClicks: number;
  bookings: number; subscriptions: number; purchases: number; purchaseValueTzs: number; bookingValueTzs?: number; subscriptionValueTzs?: number; uniqueViewers: number;
  clickThroughRate: number | null; viewRate: number | null; conversions: number; conversionRate: number | null;
};
export type PromotionAnalyticsRef = {
  id: string; type: PromotionType; status: PromotionStatus; entityType: ModerationEntityType; entityId: string; entityName: string | null;
  startsAt: string; endsAt: string; campaignId: string | null; isCommercial: boolean;
};
export type PromotionAnalyticsItem = PromotionMetrics & { promotion: PromotionAnalyticsRef };
export type PromotionAnalyticsRange = { from: string; to: string };
export type PromotionAnalytics = { range: PromotionAnalyticsRange; totals: PromotionMetrics; items: PromotionAnalyticsItem[]; notTracked: string[]; unverifiedEvents?: number };
export type PromotionAnalyticsFilters = { from?: string; to?: string; type?: PromotionType; entityType?: ModerationEntityType; campaignId?: string; placement?: PromotionPlacement };
export type PromotionFunnelStep = { step: 'impressions' | 'clicks' | 'detailViews' | 'actionClicks' | 'conversions'; count: number };
export type PromotionAnalyticsDetail = {
  promotion: PromotionAnalyticsRef; range: PromotionAnalyticsRange; totals: PromotionMetrics;
  daily: Array<{ day: string } & Partial<PromotionMetrics>>; byPlacement: Array<{ placement: PromotionPlacement } & PromotionMetrics>;
  funnel: PromotionFunnelStep[]; notTracked: string[]; unverifiedEvents?: number;
};
export type CampaignAnalytics = {
  campaign: { id: string; name: string; status: string; startsAt: string; endsAt: string }; range: PromotionAnalyticsRange;
  totals: PromotionMetrics; items: PromotionAnalyticsItem[]; notTracked: string[]; unverifiedEvents?: number;
};
export type GeoArea = { id: string; level: 'country' | 'region' | 'city' | 'district'; name: string; parentId: string | null; active?: boolean;
  /** /shop/areas: place name per language (sw = nameSw or name). */ names?: { en?: string | null; sw?: string | null } | null;
  /** /admin/geo-areas (raw row): Swahili place name, null = same as name. */ nameSw?: string | null;
  /** /shop/areas: can stand for "where you are"; vendors may still pick any area. */ locatable?: boolean };
export type EntityMatch = {
  entityType: ModerationEntityType; id: string; name: string; subtitle: string | null; status: string; moderationStatus: ModerationStatus;
  promotable: boolean; reasons: string[]; placements: PromotionPlacement[];
};
export type PartnerMatch = { id: string; name: string; legalName: string; type: string; status: string };

/** One row of GET /owner/members. `phone` is masked by the server until a custom-pass person has visited once. */
export type OwnerMemberRow = {
  id: string; publicId: string | null; displayName: string | null; username?: string; phone: string | null; photoUrl: string | null;
  memberType: 'direct' | 'fitflex'; tier: string | null; status: string; lastCheckinAt: string | null;
  startDate: string | null; expiresAt: string | null; daysLeft: number | null;
};
export type OwnerMemberStats = { totalMembers: number; activeToday: number; expiringSoon: number };
export type OwnerMemberVisit = { id: string; timestamp: string; gymId: string; gymName: string | null };
export type OwnerMemberCheckinSummary = { period?: string; visits: number; lastCheckinAt: string | null; streakDays: number };
/** GET /owner/members/:id. `plan` is null for a FitFlex pass member (not the gym's own member). */
export type OwnerMemberDetail = {
  id: string; publicId: string | null; displayName: string | null; username?: string; email: string | null; phone: string | null; photoUrl: string | null;
  memberType: 'direct' | 'fitflex'; status: string; accountStatus: string; joinedAt: string | null;
  checkInSummary: OwnerMemberCheckinSummary;
  plan: { tier: string | null; startDate: string | null; expiresAt: string | null; daysLeft: number | null; status: string } | null;
  recentCheckins: OwnerMemberVisit[];
  paymentHistory: Array<{ id: string; amountTzs: number; tier: string | null; status: string; requestedAt: string }>;
};

/** One customer conversation (GET /vendor/enquiries), newest activity first. */
export type VendorEnquiry = {
  id: string; buyerId?: string; productId?: string | null; subject?: string | null; status: 'open' | 'resolved' | string; updatedAt?: string | null; createdAt?: string | null;
  messages?: Array<{ senderRole: 'customer' | 'vendor' | string; message: string; at?: string | null }>;
};
/** GET /vendor/profile (all optional: an empty object before the vendor has saved one). */
export type VendorShopProfile = {
  businessName?: string | null; logo?: string | null; banner?: string | null; description?: string | null; businessCategory?: string | null;
  contactNumber?: string | null; email?: string | null; address?: string | null; businessHours?: unknown; settlementAccount?: unknown;
  productCategories?: string[] | null; status?: string | null; cityId?: string | null; regionId?: string | null; deliveryAreaIds?: string[] | null;
};
/** GET /vendor/staff: exactly these fields (missing → null). */
export type VendorStaffMember = {
  id: string; displayName: string | null; email: string | null; phone: string | null; vendorRole: string | null;
  vendorPermissions: string[] | null; accountStatus: string | null; createdAt: string | null;
};

export const api = {
  firebaseSession: (idToken: string, requestedRole: 'member' | 'trainer' | 'gym_owner' | 'gym_operator' | 'admin' = 'gym_operator') =>
    request<{ token: string; user: { id: string; userType: string; gymId?: string; email?: string; portalUser?: boolean; aclPermissions?: string[] } }>(
      '/auth/firebase/session', { method: 'POST', body: JSON.stringify({ idToken, requestedRole }) }
    ),
  /** `memberOnly`: a member with no business, gym or organisation role; the caller opens the member area (/m), not the portal. */
  portalSession: async (idToken: string): Promise<SessionResult & { memberOnly?: boolean }> => {
    let refused: unknown;
    for (const role of PORTAL_SIGN_IN_ROLES) {
      try {
        return await request<SessionResult>('/auth/firebase/session', { method: 'POST', body: JSON.stringify({ idToken, ...role }) });
      } catch (err) {
        const code = err instanceof ApiError ? (err.body as { error?: string } | null)?.error : undefined;
        // A vendor staff profile the business owner turned off: say so, not the generic "suspended".
        if (role.requestedRole === 'vendor_staff' && code === 'account_suspended') {
          throw new ApiError((err as ApiError).status, { error: 'vendor_staff_inactive' });
        }
        // A business account that FitFlex suspended: say it is the business.
        if (role.requestedRole === 'vendor' && code === 'account_suspended') {
          throw new ApiError((err as ApiError).status, { error: 'vendor_account_suspended' });
        }
        if (!code || !NO_SUCH_PROFILE.has(code)) throw err;
        refused = err;
      }
    }
    // Not FitFlex staff and not a gym: someone who looks after billing for a B2B
    // organisation signs in with the account they already have. Nothing is
    // created, and an account with no such organisation is refused as before.
    try {
      const session = await request<SessionResult>('/auth/firebase/session', { method: 'POST', body: JSON.stringify({ idToken, requestedRole: 'member', existingOnly: true }) });
      const { organizations } = await request<{ organizations: Array<{ id: string; role: string }> }>('/b2b/me/organizations', {}, session.token);
      // Any role in an organisation opens its area; what each role sees is decided there and on the server.
      if (organizations.length) return { token: session.token, user: { ...session.user, organizationUser: true, organizationRoles: [...new Set(organizations.map(o => o.role))] } };
      // With the member area on, a plain member signs in here too, as they already can with their PIN.
      if (MEMBER_PORTAL && session.user.userType === 'member') return { token: session.token, user: session.user, memberOnly: true };
    } catch (err) {
      const code = err instanceof ApiError ? (err.body as { error?: string } | null)?.error : undefined;
      if (code && !NO_SUCH_PROFILE.has(code)) throw err;
    }
    throw refused;
  },
  // ─── Identity V2 · I7a: number or email + PIN (404 while V2_PIN_LOGIN is off) ───
  authOptions: () => request<{ pinLogin?: boolean }>('/auth/options'),
  /** A wrong PIN is a 401 refusal, not a dead session: never signs anyone out. */
  pinLogin: (body: { phone?: string; email?: string; pin: string }) =>
    request<PinLoginResult>('/auth/pin/login', { method: 'POST', body: JSON.stringify(body) }, undefined, () => true),

  /** The B2B organisations this session's person belongs to, with their role in each. */
  myOrganizations: (token: string) =>
    request<{ organizations: Array<{ id: string; role: string }> }>('/b2b/me/organizations', {}, token, () => true),

  /** Product categories with English and Swahili names (public). */
  shopCategories: () => request<{ categories: Array<{ key: string; en: string; sw: string }> }>('/shop/categories'),

  // ─── Vendor portal (S2): the signed-in vendor or vendor staff ───
  vendorMe: (token: string) => request<VendorMe>('/vendor/me', {}, token),
  vendorProducts: (token: string) => request<VendorProduct[]>('/vendor/products', {}, token),
  vendorLowStock: (token: string) => request<LowStockRow[]>('/vendor/stock/low', {}, token),
  // Vendor workspace (flag NEXT_PUBLIC_VENDOR_WORKSPACE): the routes the app's Enquiries, Staff and product menu call.
  vendorEnquiries: (token: string, search?: string) =>
    request<VendorEnquiry[]>(`/vendor/enquiries${qs({ search: search || undefined })}`, {}, token),
  /** Appends the vendor's message and reopens the conversation. Not repeat-safe on the server: send once. */
  vendorReplyEnquiry: (token: string, enquiryId: string, message: string) =>
    request<VendorEnquiry>(`/vendor/enquiries/${encodeURIComponent(enquiryId)}/reply`, { method: 'POST', body: JSON.stringify({ message }) }, token),
  vendorResolveEnquiry: (token: string, enquiryId: string) =>
    request<VendorEnquiry>(`/vendor/enquiries/${encodeURIComponent(enquiryId)}/resolve`, { method: 'POST' }, token),
  /** The business profile. Staff without `payments` get it without `settlementAccount`. `{}` before one exists. */
  vendorShopProfile: (token: string) => request<VendorShopProfile>('/vendor/profile', {}, token),
  /**
   * Business owner only. Fields left out keep their stored value; `publish: true` needs every mandatory field
   * (400 mandatory_profile_fields_missing { missing }). Also 400 invalid_media_src { field, reason },
   * 400 invalid_area { field, ids, reason }, 400 invalid_product_category.
   */
  vendorSaveShopProfile: (token: string, data: Record<string, unknown>) =>
    request<VendorShopProfile>('/vendor/profile', { method: 'PUT', body: JSON.stringify(data) }, token),
  vendorStaffList: (token: string) => request<VendorStaffMember[]>('/vendor/staff', {}, token),
  /** Business owner only. 400 staff_fields_missing { missing }, 400 invalid_staff_role, 409 duplicate_staff_email, 400 credentials_not_accepted (invitations on). */
  vendorCreateStaff: (token: string, data: { name: string; email: string; phone: string; password: string; role: string; permissions: string[] }) =>
    request<VendorStaffMember>('/vendor/staff', { method: 'POST', body: JSON.stringify(data) }, token),
  /** Business owner only. Turning off an already turned-off member answers the same row. */
  vendorDisableStaff: (token: string, staffId: string) =>
    request<VendorStaffMember>(`/vendor/staff/${encodeURIComponent(staffId)}/disable`, { method: 'POST' }, token),
  /**
   * Create (no id) or update a product: the app's product form. Refusals carry `error` and sometimes `field`,
   * `variant`, `reason`: name_required, priceTzs_required, invalid_stock, invalid_category, invalid_field,
   * invalid_media_src, invalid_vat_code, duplicate_variant, variant_has_stock, variant_has_reservations,
   * variant_stock_mixed, stock_changed, cost_forbidden, 409 sale_conflict, 404 product_not_found.
   */
  vendorSaveProduct: (token: string, body: Record<string, unknown>, productId?: string) =>
    request<VendorProduct>(productId ? `/vendor/products/${encodeURIComponent(productId)}` : '/vendor/products', { method: productId ? 'PUT' : 'POST', body: JSON.stringify(body) }, token),
  /** The VAT codes a product may use (VENDOR_VAT on; 404 while off). */
  vendorTaxRates: (token: string) =>
    request<{ codes?: Array<{ code: string; nameEn?: string; nameSw?: string; exempt?: boolean; ratePct?: number | null }> }>('/vendor/tax-rates', {}, token),
  /** Pause a product or put it back on sale: only `status` is sent, nothing else on the product changes. */
  vendorSetProductStatus: (token: string, productId: string, status: 'active' | 'paused') =>
    request<VendorProduct>(`/vendor/products/${encodeURIComponent(productId)}`, { method: 'PUT', body: JSON.stringify({ status }) }, token),
  /** A copy named "<name> Copy", waiting for approval. Not repeat-safe: each call makes another copy. */
  vendorDuplicateProduct: (token: string, productId: string) =>
    request<VendorProduct>(`/vendor/products/${encodeURIComponent(productId)}/duplicate`, { method: 'POST' }, token),
  vendorDeleteProduct: (token: string, productId: string) =>
    request<unknown>(`/vendor/products/${encodeURIComponent(productId)}`, { method: 'DELETE' }, token),
  /** S8: the product's whole set of codes (replace). Send only while tools.barcodes is true. */
  vendorSetBarcodes: (token: string, productId: string, barcodes: BarcodeInput[]) =>
    request<VendorProduct>(`/vendor/products/${encodeURIComponent(productId)}`, { method: 'PUT', body: JSON.stringify({ barcodes }) }, token),
  /** S8: add codes, never removes any (a code already on this product and variant is a no-op). */
  vendorAddBarcodes: (token: string, productId: string, addBarcodes: BarcodeInput[]) =>
    request<VendorProduct>(`/vendor/products/${encodeURIComponent(productId)}`, { method: 'PUT', body: JSON.stringify({ addBarcodes }) }, token),
  /** S8: find this vendor's product by a scanned or typed code (barcode first, then exact SKU). */
  vendorProductLookup: (token: string, code: string) =>
    request<ProductLookupResult>(`/vendor/products/lookup${qs({ code })}`, {}, token),
  vendorAdjustStock: (token: string, productId: string, body: StockAdjustmentInput) =>
    request<{ movement: StockMovement; product: ProductStock }>(`/vendor/products/${encodeURIComponent(productId)}/stock-adjustments`, { method: 'POST', body: JSON.stringify(body) }, token),
  vendorStockMovements: (token: string, productId: string, query: { from?: string; to?: string; variant?: string; limit?: number; cursor?: string }) =>
    request<StockMovementPage>(`/vendor/products/${encodeURIComponent(productId)}/stock-movements${qs(query)}`, {}, token),
  /** Always paged: newest first, `limit` 1–200; `nextCursor` null on the last page. */
  vendorOrders: (token: string, page: { limit?: number; cursor?: string | null } = {}) =>
    request<{ orders: VendorOrder[]; nextCursor: string | null; counts?: unknown }>(`/vendor/orders${qs({ limit: page.limit ?? 50, cursor: page.cursor })}`, {}, token),
  vendorOrder: (token: string, id: string) => request<VendorOrder>(`/vendor/orders/${encodeURIComponent(id)}`, {}, token),
  vendorOrderStatus: (token: string, id: string, body: { status: string; reason?: string }) =>
    request<VendorOrder>(`/vendor/orders/${encodeURIComponent(id)}/status`, { method: 'POST', body: JSON.stringify(body) }, token),
  // Walk-in (counter) sales, S3: read, detail, void. Recording happens in the app (no POS in the portal).
  vendorSales: (token: string, query: VendorSalesQuery = {}) =>
    request<VendorSalePage>(`/vendor/sales${qs({ ...query, limit: query.limit ?? 50 })}`, {}, token),
  vendorSale: (token: string, id: string) => request<{ sale: VendorSale }>(`/vendor/sales/${encodeURIComponent(id)}`, {}, token),
  vendorVoidSale: (token: string, id: string, reason: string) =>
    request<{ sale: VendorSale }>(`/vendor/sales/${encodeURIComponent(id)}/void`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  // S7 refunds on walk-in sales (functions#318). The client never sends amounts: the server computes them.
  // 201 = made; 200 (Idempotent-Replay) = the same clientRef answered again with the stored refund.
  vendorRefundSale: (token: string, saleId: string, body: VendorRefundInput) =>
    request<{ refund: VendorRefund; sale: VendorSale }>(`/vendor/sales/${encodeURIComponent(saleId)}/refunds`, { method: 'POST', body: JSON.stringify(body) }, token),
  vendorRevertRefund: (token: string, refundId: string, reason: string) =>
    request<{ refund: VendorRefund; sale: VendorSale }>(`/vendor/refunds/${encodeURIComponent(refundId)}/revert`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  /** Needs the refunds tool (404 feature_disabled when off). One refund by id (vendorRefund) stays readable with it off. */
  vendorRefunds: (token: string, query: { from?: string; to?: string; saleId?: string; status?: 'active' | 'reverted' | 'all'; limit?: number; cursor?: string | null } = {}) =>
    request<{ refunds: VendorRefundRow[]; nextCursor: string | null }>(`/vendor/refunds${qs({ ...query, limit: query.limit ?? 50 })}`, {}, token),
  vendorRefund: (token: string, refundId: string) =>
    request<{ refund: VendorRefund }>(`/vendor/refunds/${encodeURIComponent(refundId)}`, {}, token),
  // ─── Vendor customers, pay-later balances, customer payments, aging (S4) ───
  vendorCustomers: (token: string, query: VendorCustomersQuery = {}) =>
    request<VendorCustomerPage>(`/vendor/customers${qs({ ...query, limit: query.limit ?? 50 })}`, {}, token),
  vendorCreateCustomer: (token: string, body: VendorCustomerInput & { clientRef?: string }) =>
    request<{ customer: VendorCustomer; phoneDuplicate: VendorPhoneDuplicate }>('/vendor/customers', { method: 'POST', body: JSON.stringify(body) }, token),
  vendorUpdateCustomer: (token: string, id: string, body: Partial<VendorCustomerInput> & { archived?: boolean; updatedAt?: string }) =>
    request<{ customer: VendorCustomer; phoneDuplicate: VendorPhoneDuplicate }>(`/vendor/customers/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  vendorCustomer: (token: string, id: string) =>
    request<{ customer: VendorCustomerProfile }>(`/vendor/customers/${encodeURIComponent(id)}`, {}, token),
  vendorCustomerSales: (token: string, id: string, page: { limit?: number; cursor?: string | null } = {}) =>
    request<VendorSalePage>(`/vendor/customers/${encodeURIComponent(id)}/sales${qs({ limit: page.limit ?? 20, cursor: page.cursor })}`, {}, token),
  /** One walk-in sale of this customer (read-only; for staff with `customers` but not `sales`). */
  vendorCustomerSale: (token: string, id: string, saleId: string) =>
    request<{ sale: VendorSale }>(`/vendor/customers/${encodeURIComponent(id)}/sales/${encodeURIComponent(saleId)}`, {}, token),
  vendorCustomerOrders: (token: string, id: string, page: { limit?: number; cursor?: string | null } = {}) =>
    request<{ orders: VendorCustomerOrder[]; nextCursor: string | null }>(`/vendor/customers/${encodeURIComponent(id)}/orders${qs({ limit: page.limit ?? 20, cursor: page.cursor })}`, {}, token),
  vendorCustomerPayments: (token: string, id: string, page: { from?: string; limit?: number; cursor?: string | null } = {}) =>
    request<{ payments: VendorCustomerPayment[]; nextCursor: string | null }>(`/vendor/customers/${encodeURIComponent(id)}/payments${qs({ from: page.from, limit: page.limit ?? 20, cursor: page.cursor })}`, {}, token),
  vendorCustomerPayment: (token: string, id: string, paymentId: string) =>
    request<{ payment: VendorCustomerPayment }>(`/vendor/customers/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}`, {}, token),
  vendorRecordCustomerPayment: (token: string, id: string, body: VendorCustomerPaymentInput) =>
    request<{ payment: VendorCustomerPayment; customer: VendorCustomerMoney & { asOf: string } }>(`/vendor/customers/${encodeURIComponent(id)}/payments`, { method: 'POST', body: JSON.stringify(body) }, token),
  vendorVoidCustomerPayment: (token: string, id: string, paymentId: string, reason: string) =>
    request<{ payment: VendorCustomerPayment; customer: VendorCustomerMoney & { asOf: string } }>(
      `/vendor/customers/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}/void`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  vendorReceivablesAging: (token: string, query: { bucket?: AgingBucket | null; sort?: 'overdue' | 'owed' | 'name'; limit?: number; cursor?: string | null } = {}) =>
    request<VendorAgingPage>(`/vendor/receivables/aging${qs({ ...query, limit: query.limit ?? 50 })}`, {}, token),
  vendorPayments: (token: string) => request<VendorPayments>('/vendor/payments', {}, token),
  vendorStatements: (token: string) => request<VendorStatementList>('/vendor/statements', {}, token),
  vendorStatement: (token: string, id: string) =>
    request<{ statement: VendorStatement; lines: PartnerSettlementLine[] }>(`/vendor/statements/${encodeURIComponent(id)}`, {}, token),

  // ─── Identity V2 personas (404 while the backend flags are off) ───
  myPersonas: (token: string) =>
    request<{ personas: PersonaSummary[]; activePersonaId: string }>('/me/personas', {}, token),
  // Identity V2 · I6: invitations. Every route is 404 while the backend flag is off.
  myInvitations: (token: string) => request<{ invitations: unknown[] }>('/me/invitations', {}, token),
  gymLookupPerson: (token: string, gymId: string, contact: { phone?: string; email?: string }) =>
    request<{ found: boolean; maskedName: string | null }>(`/orgs/gym/${encodeURIComponent(gymId)}/people/lookup`, { method: 'POST', body: JSON.stringify(contact) }, token),
  /** `token` (the link) is returned once, and only for a newly created invitation. */
  gymCreateInvitation: (token: string, gymId: string, body: GymInvitationInput) =>
    request<{ created: boolean; invitation: GymInvitation; token?: string }>(`/orgs/gym/${encodeURIComponent(gymId)}/invitations`, { method: 'POST', body: JSON.stringify(body) }, token),
  gymInvitations: (token: string, gymId: string) =>
    request<{ invitations: GymInvitation[] }>(`/orgs/gym/${encodeURIComponent(gymId)}/invitations`, {}, token),
  gymInvitationAction: (token: string, gymId: string, invitationId: string, action: 'cancel' | 'resend' | 'reissue' | 'refunded') =>
    request<{ invitation: GymInvitation; token?: string }>(`/orgs/gym/${encodeURIComponent(gymId)}/invitations/${encodeURIComponent(invitationId)}/${action}`, { method: 'POST', body: '{}' }, token),
  switchPersona: (token: string, personaId: string) =>
    request<{ token: string; user: { id: string; userType: string; gymId?: string; email?: string; portalUser?: boolean; aclPermissions?: string[] }; personas: PersonaSummary[] }>(
      '/auth/switch-persona', { method: 'POST', body: JSON.stringify({ personaId }) }, token
    ),
  login: (email: string, password: string) =>
    request<{ token: string; user: { id: string; userType: string; gymId?: string; portalUser?: boolean; aclPermissions?: string[] } }>(
      '/auth/login', { method: 'POST', body: JSON.stringify({ email, password, requestedRole: 'admin' }) }
    ),
  /** Replace the start password an admin set (sessions with `pwc: true`). Ends every earlier session on success. */
  changePortalPassword: (token: string, newPassword: string) =>
    request<SessionResult>('/auth/portal/password', { method: 'POST', body: JSON.stringify({ newPassword }) }, token),
  /**
   * Gym staff replace the start PIN their owner chose (sessions with `pwc: true`; B3a, STAFF_PIN_CHANGE_REQUIRED).
   * Exactly 4 digits. Ends every earlier session of the person on success; store the returned token.
   */
  changeStaffPin: (token: string, newPin: string) =>
    request<SessionResult & { pendingApproval?: boolean; partnerVerified?: boolean }>(
      '/auth/pin/change', { method: 'POST', body: JSON.stringify({ newPin }) }, token
    ),
  // ─── Portal user management (admin only) ───
  listPortalUsers: (token: string) => request<PortalUser[]>('/admin/portal-users', {}, token),
  createPortalUser: (token: string, data: { email: string; password: string; displayName?: string; aclPermissions: string[] }) =>
    request<PortalUser>('/admin/portal-users', { method: 'POST', body: JSON.stringify(data) }, token),
  updatePortalUser: (token: string, id: string, data: { aclPermissions?: string[]; accountStatus?: string; displayName?: string; portalUser?: boolean }) =>
    request<PortalUser>(`/admin/portal-users/${id}`, { method: 'PUT', body: JSON.stringify(data) }, token),
  deletePortalUser: (token: string, id: string) =>
    request<{ ok: boolean }>(`/admin/portal-users/${id}`, { method: 'DELETE' }, token),
  dashboard: (token: string, filters?: { gymId?: string; periodStart?: string; periodEnd?: string; memberType?: 'all' | 'direct' | 'fitflex' }) => {
    const q = new URLSearchParams();
    if (filters?.gymId) q.set('gymId', filters.gymId);
    if (filters?.periodStart) q.set('periodStart', filters.periodStart);
    if (filters?.periodEnd) q.set('periodEnd', filters.periodEnd);
    if (filters?.memberType) q.set('memberType', filters.memberType);
    const s = q.toString();
    return request<DashboardResponse>(`/operator/dashboard${s ? '?' + s : ''}`, {}, token);
  },
  recentCheckIns: (token: string) => request<CheckIn[]>('/operator/checkins', {}, token),
  /** `gymId` is needed when the operator works at more than one gym (else `gym_required`). */
  checkIn: (token: string, qrToken: string, gymId?: string) =>
    // An expired member QR comes back as 401 { failure: 'invalid_or_expired_qr' };
    // that is the member's QR, not the operator's session, so stay signed in.
    request<CheckInResult>('/operator/checkins', { method: 'POST', body: JSON.stringify(gymId ? { qrToken, gymId } : { qrToken }) }, token,
      body => typeof (body as { failure?: unknown } | null)?.failure === 'string'),
  /** Slimmed list — no `images`/`thumbnails` arrays, only a single `thumbnail` field. */
  adminGyms: (token: string) => request<Gym[]>('/admin/gyms', {}, token),
  // ── Communications: a gym's messages to its direct members (scope 'owner')
  // and FitFlex-wide messages (scope 'admin'). Same shapes for both. ──
  commsOverview: (token: string, scope: CommsScope, gymId?: string) =>
    request<CommsOverview>(`/${scope}/communications/overview${gymId ? `?gymId=${encodeURIComponent(gymId)}` : ''}`, {}, token),
  /** FitFlex (admin) can ask for the trainer or vendor audiences with recipients 'trainers' / 'vendors'. */
  commsSegments: (token: string, scope: CommsScope, recipients: CommsRecipients = 'members') =>
    request<CommsCatalog>(`/${scope}/communications/segments${recipients !== 'members' ? `?recipients=${recipients}` : ''}`, {}, token),
  commsAudiencePreview: (token: string, scope: CommsScope, body: { gymId?: string; recipients?: CommsRecipients; preset?: string | null; filter?: unknown; purpose?: string }) =>
    request<CommsAudiencePreview>(`/${scope}/communications/audience/preview`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** Campaign history. Filters: gymId, status, purpose, channel, from, to, search; cursor paging. */
  commsCampaigns: (token: string, scope: CommsScope, opts: Record<string, string | undefined> = {}) =>
    request<{ campaigns: CommsCampaign[]; nextCursor: string | null }>(`/${scope}/communications/campaigns${qs(opts)}`, {}, token),
  commsCampaign: (token: string, scope: CommsScope, id: string) =>
    request<{ campaign: CommsCampaign; progress: Record<string, Record<string, number>>; stats: CommsStats | null }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}`, {}, token),
  // History (M8): the message log, one message, a campaign's recipients, a member's timeline, counts.
  commsMessages: (token: string, scope: CommsScope, filters: CommsHistoryFilters = {}) =>
    request<{ messages: CommsMessage[]; nextCursor: string | null }>(`/${scope}/communications/messages${qs(filters)}`, {}, token),
  commsMessage: (token: string, scope: CommsScope, id: string) =>
    request<{ message: CommsMessage }>(`/${scope}/communications/messages/${encodeURIComponent(id)}`, {}, token),
  commsRecipients: (token: string, scope: CommsScope, campaignId: string, filters: CommsHistoryFilters = {}) =>
    request<{ recipients: CommsRecipient[]; nextCursor: string | null }>(`/${scope}/communications/campaigns/${encodeURIComponent(campaignId)}/recipients${qs(filters)}`, {}, token),
  commsMemberHistory: (token: string, scope: CommsScope, memberId: string, filters: CommsHistoryFilters = {}) =>
    request<{ memberId: string; items: CommsTimelineItem[]; nextCursor: string | null }>(`/${scope}/members/${encodeURIComponent(memberId)}/communications${qs(filters)}`, {}, token),
  commsSummary: (token: string, scope: CommsScope, filters: CommsHistoryFilters = {}) =>
    request<CommsStats & { byDay: Array<{ day: string; messages: number }> }>(`/${scope}/communications/summary${qs(filters)}`, {}, token),
  commsPreviewDraft: (token: string, scope: CommsScope, body: CommsDraft) =>
    request<CommsPreview>(`/${scope}/communications/campaigns/preview`, { method: 'POST', body: JSON.stringify(body) }, token),
  commsCreate: (token: string, scope: CommsScope, body: CommsDraft) =>
    request<{ campaign: CommsCampaign }>(`/${scope}/communications/campaigns`, { method: 'POST', body: JSON.stringify(body) }, token),
  commsUpdate: (token: string, scope: CommsScope, id: string, body: Partial<CommsDraft>) =>
    request<{ campaign: CommsCampaign }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  commsDelete: (token: string, scope: CommsScope, id: string) =>
    request<{ ok: boolean }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),
  /** Any campaign copied into a new draft (same audience, message and channels). */
  commsDuplicate: (token: string, scope: CommsScope, id: string) =>
    request<{ campaign: CommsCampaign }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }, token),
  commsAction: (token: string, scope: CommsScope, id: string, action: 'cancel' | 'unschedule') =>
    request<{ campaign: CommsCampaign }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}/${action}`, { method: 'POST' }, token),
  commsSchedule: (token: string, scope: CommsScope, id: string, scheduledAt: string, confirmLargeSend = false) =>
    request<{ campaign: CommsCampaign }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}/schedule`, {
      method: 'POST', body: JSON.stringify({ scheduledAt, ...(confirmLargeSend ? { confirmLargeSend: true } : {}) }),
    }, token),
  commsSend: (token: string, scope: CommsScope, id: string, sendRequestId: string, confirmLargeSend = false) =>
    request<{ campaign: CommsCampaign; replayed?: boolean }>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}/send`, {
      method: 'POST', body: JSON.stringify({ sendRequestId, ...(confirmLargeSend ? { confirmLargeSend: true } : {}) }),
    }, token),
  // Templates: FitFlex's (read-only) and, for gyms, their own.
  commsTemplates: (token: string, scope: CommsScope, opts: { gymId?: string; group?: string } = {}) => {
    const q = new URLSearchParams();
    if (opts.gymId) q.set('gymId', opts.gymId);
    if (opts.group) q.set('group', opts.group);
    const qs = q.toString();
    return request<{ templates: CommsTemplate[] }>(`/${scope}/communications/templates${qs ? `?${qs}` : ''}`, {}, token);
  },
  commsTemplate: (token: string, scope: CommsScope, id: string) =>
    request<{ template: CommsTemplate }>(`/${scope}/communications/templates/${encodeURIComponent(id)}`, {}, token),
  commsTemplatePreview: (token: string, scope: CommsScope, id: string, body: { gymId?: string; values?: CommsTemplateValues } = {}) =>
    request<CommsTemplatePreview>(`/${scope}/communications/templates/${encodeURIComponent(id)}/preview`, { method: 'POST', body: JSON.stringify(body) }, token),
  commsTemplatePreviewNew: (token: string, scope: CommsScope, body: CommsTemplateDraft & { values?: CommsTemplateValues }) =>
    request<CommsTemplatePreview>(`/${scope}/communications/templates/preview`, { method: 'POST', body: JSON.stringify(body) }, token),
  commsTemplateCreate: (token: string, body: CommsTemplateDraft) =>
    request<{ template: CommsTemplate }>('/owner/communications/templates', { method: 'POST', body: JSON.stringify(body) }, token),
  commsTemplateUpdate: (token: string, id: string, body: Partial<CommsTemplateDraft>) =>
    request<{ template: CommsTemplate }>(`/owner/communications/templates/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  commsTemplateDuplicate: (token: string, id: string, opts: { gymId?: string; name?: string } = {}) =>
    request<{ template: CommsTemplate }>(`/owner/communications/templates/${encodeURIComponent(id)}/duplicate`, { method: 'POST', body: JSON.stringify(opts) }, token),
  // WhatsApp (FitFlex admins): provider status, kill switch, approved-template registry, test send.
  waStatus: (token: string) => request<WhatsAppStatus>('/admin/communications/whatsapp', {}, token),
  waSetEnabled: (token: string, enabled: boolean) =>
    request<WhatsAppStatus>('/admin/communications/whatsapp', { method: 'PUT', body: JSON.stringify({ enabled }) }, token),
  waRegistry: (token: string) => request<WhatsAppRegistry>('/admin/communications/whatsapp/templates', {}, token),
  waRegister: (token: string, body: { providerTemplateName: string; language: CommsLocale; category: WhatsAppCategory; variables: string[]; approvalStatus?: WhatsAppApproval }) =>
    request<{ template: WhatsAppRegistryRow }>('/admin/communications/whatsapp/templates', { method: 'POST', body: JSON.stringify(body) }, token),
  waUpdate: (token: string, id: string, body: { approvalStatus?: WhatsAppApproval; variables?: string[]; category?: WhatsAppCategory }) =>
    request<{ template: WhatsAppRegistryRow }>(`/admin/communications/whatsapp/templates/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  waSync: (token: string) =>
    request<WhatsAppRegistry & { synced: number }>('/admin/communications/whatsapp/templates/sync', { method: 'POST' }, token),
  waTest: (token: string, body: { phone: string; templateName: string; language: CommsLocale; parameters: string[] }) =>
    request<{ ok: boolean; providerMessageId: string }>('/admin/communications/whatsapp/test', { method: 'POST', body: JSON.stringify(body) }, token),
  // Analytics: delivery, engagement and attributed revenue.
  commsAnalytics: (token: string, scope: CommsScope, opts: { days?: number; gymId?: string } = {}) =>
    request<CommsResults>(`/${scope}/communications/analytics${qs(opts)}`, {}, token),
  commsCampaignAnalytics: (token: string, scope: CommsScope, id: string) =>
    request<CommsResults>(`/${scope}/communications/campaigns/${encodeURIComponent(id)}/analytics`, {}, token),
  commsAutomationAnalytics: (token: string, id: string, days = 30) =>
    request<CommsResults>(`/owner/communications/automations/${encodeURIComponent(id)}/analytics${qs({ days })}`, {}, token),
  // Automations (gym owners): lifecycle messages that send themselves.
  commsAutomations: (token: string, gymId?: string) =>
    request<{ automations: CommsAutomation[] }>(`/owner/communications/automations${qs({ gymId })}`, {}, token),
  commsAutomationUpdate: (token: string, id: string, body: { status?: 'enabled' | 'disabled'; channels?: CommsChannel[]; templateId?: string }) =>
    request<{ automation: CommsAutomation }>(`/owner/communications/automations/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  commsAutomationRuns: (token: string, id: string) =>
    request<{ runs: CommsAutomationRun[] }>(`/owner/communications/automations/${encodeURIComponent(id)}/runs`, {}, token),
  commsAutomationPreview: (token: string, id: string) =>
    request<CommsTemplatePreview>(`/owner/communications/automations/${encodeURIComponent(id)}/preview`, { method: 'POST' }, token),
  commsTemplateArchive: (token: string, id: string) =>
    request<{ ok: boolean }>(`/owner/communications/templates/${encodeURIComponent(id)}/archive`, { method: 'POST' }, token),

  // ── Challenges: FitFlex admin (scope 'admin') and company HR ('corporate') ──
  creatorChallenges: (token: string, scope: ChallengeApiScope) =>
    request<{ challenges: ManagedChallenge[] }>(`/${scope}/challenges`, {}, token),
  createChallenge: (token: string, scope: ChallengeApiScope, body: ChallengeInput) =>
    request<{ challenge: ManagedChallenge }>(`/${scope}/challenges`, { method: 'POST', body: JSON.stringify(body) }, token),
  updateChallenge: (token: string, scope: ChallengeApiScope, id: string, body: Partial<ChallengeInput>) =>
    request<{ challenge: ManagedChallenge }>(`/${scope}/challenges/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  challengeAction: (token: string, scope: ChallengeApiScope, id: string, action: 'cancel' | 'close' | 'archive' | 'publish' | 'pause' | 'resume') =>
    request<{ challenge: ManagedChallenge }>(`/${scope}/challenges/${encodeURIComponent(id)}/${action}`, { method: 'POST' }, token),
  challengeParticipation: (token: string, scope: ChallengeApiScope, id: string) =>
    request<ChallengeParticipation>(`/${scope}/challenges/${encodeURIComponent(id)}/participants`, {}, token),
  challengeStandings: (token: string, scope: ChallengeApiScope, id: string) =>
    request<ChallengeStandings>(`/${scope}/challenges/${encodeURIComponent(id)}/leaderboard`, {}, token),
  // ─── Exercise library (admin, 'exercises' scope) ───
  adminExercises: (token: string) =>
    request<{ exercises: Exercise[]; options: ExerciseOptions }>('/admin/exercises', {}, token),
  createExercise: (token: string, body: ExerciseInput) =>
    request<{ exercise: Exercise }>('/admin/exercises', { method: 'POST', body: JSON.stringify(body) }, token),
  updateExercise: (token: string, id: string, body: Partial<ExerciseInput>) =>
    request<{ exercise: Exercise }>(`/admin/exercises/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  resetExercise: (token: string, id: string) =>
    request<{ exercise: Exercise }>(`/admin/exercises/${encodeURIComponent(id)}/reset`, { method: 'POST' }, token),
  exportExercises: (token: string) =>
    request<{ csv: string; count: number }>('/admin/exercises/export', {}, token),
  /** A preview unless `dryRun` is false; only then is anything saved. */
  importExercises: (token: string, csv: string, dryRun: boolean) =>
    request<ExerciseImportResult>('/admin/exercises/import', { method: 'POST', body: JSON.stringify({ csv, dryRun }) }, token),
  // ─── Gym settlements (admin; reads need 'payments', each step its own scope) ───
  settlementRuns: (token: string, mode?: SettlementMode) =>
    request<SettlementRun[]>(`/admin/settlements/runs${qs({ mode })}`, {}, token),
  settlementRun: (token: string, id: string) =>
    request<{ run: SettlementRun; statements: GymSettlement[] }>(`/admin/settlements/runs/${encodeURIComponent(id)}`, {}, token),
  runSettlement: (token: string, body: { month: string; mode: SettlementMode }) =>
    request<{ run: SettlementRun; alreadyRun?: boolean }>('/admin/settlements/runs', { method: 'POST', body: JSON.stringify(body) }, token),
  settlementStatements: (token: string, filters: { mode?: SettlementMode; status?: GymSettlementStatus; gymId?: string } = {}) =>
    request<GymSettlement[]>(`/admin/settlements/statements${qs(filters)}`, {}, token),
  settlementStatement: (token: string, id: string) =>
    request<GymSettlementDetail>(`/admin/settlements/statements/${encodeURIComponent(id)}`, {}, token),
  settlementStep: (token: string, id: string, step: SettlementStep, body: { reason?: string; paymentReference?: string; receiptUrl?: string } = {}) =>
    request<unknown>(`/admin/settlements/statements/${encodeURIComponent(id)}/${step}`, { method: 'POST', body: JSON.stringify(body) }, token),
  proposeSettlementAdjustment: (token: string, id: string, body: { amountTzs: number; type: 'correction' | 'clawback' | 'manual'; reason: string }) =>
    request<{ adjustment: SettlementAdjustment }>(`/admin/settlements/statements/${encodeURIComponent(id)}/adjustments`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** Differences from voided check-ins: waiting for a draft statement, about to be raised, or needing a person. Nothing is changed. */
  settlementClawbacks: (token: string) => request<SettlementClawbacks>('/admin/settlements/clawbacks', {}, token),
  decideSettlementAdjustment: (token: string, id: string, decision: 'apply' | 'reject', reason?: string) =>
    request<unknown>(`/admin/settlements/adjustments/${encodeURIComponent(id)}/${decision}`, { method: 'POST', body: JSON.stringify({ reason }) }, token),

  // ─── Settlement configuration (admin, 'payments' scope) ───
  settlementConfig: (token: string) => request<SettlementConfig>('/admin/settlement-config', {}, token),
  draftPassTierVersion: (token: string, body: { tierKey: string; priceTzs: number; visitAllowance: number; reason?: string }) =>
    request<unknown>('/admin/settlement-config/pass-tiers', { method: 'POST', body: JSON.stringify(body) }, token),
  draftSettlementRule: (token: string, body: Partial<SettlementRuleValues> & { scopeType: SettlementRuleScope; scopeId?: string | null; name?: string; reason?: string }) =>
    request<unknown>('/admin/settlement-config/rules', { method: 'POST', body: JSON.stringify(body) }, token),
  draftGymRateCard: (token: string, body: { gymId: string; retailDailyTzs: number; retailWeeklyTzs: number; retailMonthlyTzs: number; reason?: string }) =>
    request<unknown>('/admin/settlement-config/rate-cards', { method: 'POST', body: JSON.stringify(body) }, token),
  draftMissingRateCards: (token: string) =>
    request<{ drafted: GymRateCard[]; skipped: Array<{ gymId: string; reason: string }> }>('/admin/settlement-config/rate-cards/draft-missing', { method: 'POST' }, token),
  activateSettlementConfig: (token: string, kind: SettlementConfigKind, id: string, effectiveFrom: string) =>
    request<unknown>(`/admin/settlement-config/${kind}/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify({ effectiveFrom }) }, token),
  rejectSettlementConfig: (token: string, kind: SettlementConfigKind, id: string, reason: string) =>
    request<unknown>(`/admin/settlement-config/${kind}/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }, token),

  // ─── Gym settlements (owner / gym staff with 'payments') ───
  ownerSettlements: (token: string, gymId?: string) =>
    request<OwnerStatement[]>(`/owner/settlements${qs({ gymId })}`, {}, token),
  ownerSettlement: (token: string, id: string) =>
    request<OwnerStatementDetail>(`/owner/settlements/${encodeURIComponent(id)}`, {}, token),

  // ─── Account recovery (admin, 'account_recovery' scope; 404 not_found while the backend flag is off) ───
  recoveries: (token: string, status: RecoveryFilter = 'open') =>
    request<{ recoveries: RecoveryRow[] }>(`/admin/account-recoveries${qs({ status })}`, {}, token),
  recovery: (token: string, id: string) =>
    request<RecoveryDetail>(`/admin/account-recoveries/${encodeURIComponent(id)}`, {}, token),
  recoveryNote: (token: string, id: string, note: string) =>
    request<{ added: boolean }>(`/admin/account-recoveries/${encodeURIComponent(id)}/note`, { method: 'POST', body: JSON.stringify({ note }) }, token),
  recoveryDecide: (token: string, id: string, body: { decision: 'approve' | 'refuse'; reason?: RecoveryRefusalReason; note?: string }) =>
    request<{ status: 'completed' | 'refused' }>(`/admin/account-recoveries/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) }, token),


  // ─── Moderation ───
  moderationQueue: (token: string, f: { entityType: ModerationEntityType; status?: ModerationStatus; q?: string; cursor?: number; limit?: number }) => {
    const q = new URLSearchParams({ entityType: f.entityType });
    if (f.status) q.set('status', f.status);
    if (f.q) q.set('q', f.q);
    if (f.cursor) q.set('cursor', String(f.cursor));
    if (f.limit) q.set('limit', String(f.limit));
    return request<ModerationList>(`/admin/moderation?${q.toString()}`, {}, token);
  },
  moderationCounts: (token: string, entityType?: ModerationEntityType) =>
    request<{ counts: ModerationCounts }>(`/admin/moderation/counts${entityType ? `?entityType=${entityType}` : ''}`, {}, token),
  moderationDetail: (token: string, entityType: ModerationEntityType, id: string) =>
    request<ModerationDetail>(`/admin/moderation/${entityType}/${encodeURIComponent(id)}`, {}, token),
  moderationDecide: (token: string, entityType: ModerationEntityType, id: string, action: ModerationAction, reason?: string) =>
    request<ModerationDecision>(`/admin/moderation/${entityType}/${encodeURIComponent(id)}/${action === 'require_review' ? 'require-review' : action}`,
      { method: 'POST', body: JSON.stringify({ reason: reason?.trim() || undefined }) }, token),


  // ─── Promotions ───
  promotionReference: (token: string) => request<PromotionReference>('/admin/promotion-reference', {}, token),
  promotionOverview: (token: string) => request<PromotionOverview>('/admin/promotion-overview', {}, token),
  promotions: (token: string, f: { cursor?: number; limit?: number; campaignId?: string } = {}) => {
    const q = new URLSearchParams();
    if (f.cursor) q.set('cursor', String(f.cursor));
    q.set('limit', String(f.limit ?? 100));
    if (f.campaignId) q.set('campaignId', f.campaignId);
    return request<PromotionList>(`/admin/promotions?${q.toString()}`, {}, token);
  },
  promotionDetail: (token: string, id: string) => request<PromotionDetail>(`/admin/promotions/${encodeURIComponent(id)}`, {}, token),
  createPromotion: (token: string, body: PromotionInput) => request<{ promotion: Promotion }>('/admin/promotions', { method: 'POST', body: JSON.stringify(body) }, token),
  updatePromotion: (token: string, id: string, body: Partial<PromotionInput> & { notes?: string | null }) =>
    request<{ promotion: Promotion }>(`/admin/promotions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  promotionAction: (token: string, id: string, action: 'submit' | 'approve' | 'reject' | 'reopen' | 'schedule' | 'activate' | 'pause' | 'resume' | 'cancel' | 'complete', reason?: string) =>
    request<{ promotion: Promotion; warnings?: Array<{ code: string }> }>(`/admin/promotions/${encodeURIComponent(id)}/${action}`,
      { method: 'POST', body: JSON.stringify({ reason: reason?.trim() || undefined }) }, token),
  previewPromotion: (token: string, body: { id: string } | PromotionInput) => request<PromotionPreview>('/admin/promotion-preview', { method: 'POST', body: JSON.stringify(body) }, token),
  searchPromotionEntities: (token: string, entityType: ModerationEntityType, q: string) =>
    request<{ items: EntityMatch[]; total: number }>(`/admin/promotion-entities?entityType=${entityType}&q=${encodeURIComponent(q)}`, {}, token),
  searchPromotionPartners: (token: string, q: string) =>
    request<{ items: PartnerMatch[]; total: number }>(`/admin/promotion-partners?q=${encodeURIComponent(q)}`, {}, token),
  geoAreas: (token: string) => request<{ areas: GeoArea[] }>('/admin/geo-areas', {}, token),
  /** Usable areas for any signed-in role (docs/shop-near-you-api.md); 404 feature_disabled while SHOP_NEAR_YOU is off. */
  shopAreas: (token: string) => request<{ areas: GeoArea[] }>('/shop/areas', {}, token),
  placementLimits: (token: string) => request<{ limits: PlacementLimit[] }>('/admin/promotion-limits', {}, token),
  setPlacementLimit: (token: string, placement: PromotionPlacement, type: PromotionType, body: { maxSlots: number; maxBoostFraction?: number | null; rotationMode?: 'none' | 'time_slice'; rotationWindowMinutes?: number }) =>
    request<{ limit: PlacementLimit }>(`/admin/promotion-limits/${placement}/${type}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  promotionCampaigns: (token: string) => request<{ items: PromotionCampaign[]; total: number }>('/admin/promotion-campaigns?limit=100', {}, token),
  promotionCampaign: (token: string, id: string) => request<{ campaign: PromotionCampaign; promotions: Promotion[] }>(`/admin/promotion-campaigns/${encodeURIComponent(id)}`, {}, token),
  createPromotionCampaign: (token: string, body: { name: string; description?: string; startsAt: string; endsAt: string; geoScope: GeoScope }) =>
    request<{ campaign: PromotionCampaign }>('/admin/promotion-campaigns', { method: 'POST', body: JSON.stringify(body) }, token),
  updatePromotionCampaign: (token: string, id: string, body: Partial<{ name: string; description: string; startsAt: string; endsAt: string; geoScope: GeoScope }>) =>
    request<{ campaign: PromotionCampaign }>(`/admin/promotion-campaigns/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  promotionCampaignAction: (token: string, id: string, action: 'start' | 'end' | 'cancel', reason?: string) =>
    request<{ campaign: PromotionCampaign; openPromotions: string[] }>(`/admin/promotion-campaigns/${encodeURIComponent(id)}/${action}`,
      { method: 'POST', body: JSON.stringify({ reason: reason?.trim() || undefined }) }, token),
  promotionAnalytics: (token: string, f: PromotionAnalyticsFilters = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) q.set(k, String(v));
    return request<PromotionAnalytics>(`/admin/promotion-analytics?${q.toString()}`, {}, token);
  },
  promotionAnalyticsDetail: (token: string, id: string, f: { from?: string; to?: string } = {}) => {
    const q = new URLSearchParams();
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    return request<PromotionAnalyticsDetail>(`/admin/promotions/${encodeURIComponent(id)}/analytics?${q.toString()}`, {}, token);
  },
  campaignAnalytics: (token: string, id: string, f: { from?: string; to?: string } = {}) => {
    const q = new URLSearchParams();
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    return request<CampaignAnalytics>(`/admin/promotion-campaigns/${encodeURIComponent(id)}/analytics?${q.toString()}`, {}, token);
  },

  // ─── Partner KYC / KYB review (admin, 'kyc' scope) ───
  kycCases: (token: string, filters: { status?: KycCaseStatus; partnerType?: KycPartnerType } = {}) => {
    const q = new URLSearchParams();
    if (filters.status) q.set('status', filters.status);
    if (filters.partnerType) q.set('partnerType', filters.partnerType);
    const s = q.toString();
    return request<KycCaseRow[]>(`/admin/kyc/cases${s ? '?' + s : ''}`, {}, token);
  },
  kycCase: (token: string, id: string) => request<KycCaseDetail>(`/admin/kyc/cases/${encodeURIComponent(id)}`, {}, token),
  claimKycCase: (token: string, id: string) =>
    request<KycCaseDetail>(`/admin/kyc/cases/${encodeURIComponent(id)}/claim`, { method: 'POST' }, token),
  decideKycCase: (token: string, id: string, body: { decision: KycDecision; reasonCode?: string; reasonNote?: string; override?: boolean }) =>
    request<KycCaseDetail>(`/admin/kyc/cases/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) }, token),
  reviewKycDocument: (token: string, id: string, documentId: string, body: { decision: 'accept' | 'reject'; note?: string }) =>
    request<KycCaseDetail>(`/admin/kyc/cases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/review`, { method: 'POST', body: JSON.stringify(body) }, token),
  reviewKycSettlementAccount: (token: string, id: string, accountId: string, body: { decision: 'verify' | 'reject'; note?: string }) =>
    request<KycCaseDetail>(`/admin/kyc/cases/${encodeURIComponent(id)}/settlement-accounts/${encodeURIComponent(accountId)}/review`, { method: 'POST', body: JSON.stringify(body) }, token),
  recordKycSiteVisit: (token: string, gymId: string, body: { result: 'passed' | 'failed'; score: number; maxScore?: number; tier: string; visitedOn?: string; notes?: string }) =>
    request<{ check: KycCheck; gymTier: string | null; tierMatches: boolean }>(`/admin/kyc/gyms/${encodeURIComponent(gymId)}/site-visit`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** A KYC document's file, fetched with the session token (it has no public URL). */
  kycDocumentFile: async (token: string, id: string, documentId: string): Promise<Blob> => {
    const res = await fetch(`${BASE}/admin/kyc/cases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/file`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      if (res.status === 401 && _onUnauthorized) _onUnauthorized();
      throw new ApiError(res.status, body);
    }
    return res.blob();
  },
  /** Earned rewards to hand out: FitFlex admin ('admin') or company HR ('corporate'). */
  rewardQueue: (token: string, scope: ChallengeApiScope, filters: { status?: RewardStatus; challengeId?: string } = {}) => {
    const q = new URLSearchParams();
    if (filters.status) q.set('status', filters.status);
    if (filters.challengeId) q.set('challengeId', filters.challengeId);
    const s = q.toString();
    return request<RewardQueue>(`/${scope}/rewards${s ? '?' + s : ''}`, {}, token);
  },
  setRewardStatus: (token: string, scope: ChallengeApiScope, id: string, body: { status: RewardStatus; reference?: string; note?: string }) =>
    request<{ reward: RewardAward }>(`/${scope}/rewards/${encodeURIComponent(id)}/status`, { method: 'POST', body: JSON.stringify(body) }, token),
  // ── Groups (company HR, or a B2B organisation's own users with `orgId`) and moderation (admin) ──
  corporateGroups: (token: string, orgId?: string) => request<{ groups: SocialGroup[] }>(groupsBase(orgId), {}, token),
  createCorporateGroup: (token: string, body: GroupInput, orgId?: string) =>
    request<{ group: SocialGroup }>(groupsBase(orgId), { method: 'POST', body: JSON.stringify(body) }, token),
  corporateGroup: (token: string, id: string, orgId?: string) =>
    request<{ group: SocialGroup; members: GroupMember[] }>(`${groupsBase(orgId)}/${encodeURIComponent(id)}`, {}, token),
  updateCorporateGroup: (token: string, id: string, body: Partial<GroupInput>, orgId?: string) =>
    request<{ group: SocialGroup; members: GroupMember[] }>(`${groupsBase(orgId)}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  archiveCorporateGroup: (token: string, id: string, orgId?: string) =>
    request<{ archived: boolean }>(`${groupsBase(orgId)}/${encodeURIComponent(id)}/archive`, { method: 'POST' }, token),
  corporateGroupMember: (token: string, id: string, userId: string, action: GroupMemberAction, orgId?: string) =>
    request<{ group: SocialGroup; members: GroupMember[] }>(`${groupsBase(orgId)}/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/${action}`, { method: 'POST' }, token),
  /** One page of the report queue. `open` comes oldest first, the other statuses newest first; `nextCursor` is null on the last page. */
  socialReports: (token: string, status: SocialReportStatus, page: { limit?: number; cursor?: string | null } = {}) =>
    request<{ reports: SocialReport[]; nextCursor?: string | null }>(
      `/admin/social/reports?${new URLSearchParams({ status, ...(page.limit ? { limit: String(page.limit) } : {}), ...(page.cursor ? { cursor: page.cursor } : {}) })}`, {}, token),
  /** Hide a product review, or put a hidden one back (admin, scope `social`). 400 invalid_action, 404 review_not_found. */
  moderateProductReview: (token: string, id: string, action: 'hide' | 'restore') =>
    request<{ ok: boolean; reviewId: string; status: 'hidden' | 'published' }>(
      `/admin/product-reviews/${encodeURIComponent(id)}/moderate`, { method: 'POST', body: JSON.stringify({ action }) }, token),
  resolveSocialReport: (token: string, id: string, action: 'remove' | 'dismiss' | 'clear_username') =>
    request<{ resolved: boolean }>(`/admin/social/reports/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify({ action }) }, token),
  // ─── Gym and trainer reviews ───
  /** Admin: every review of one kind, newest first (max 200), optionally one status. */
  adminReviews: (token: string, kind: ReviewKind, status?: ReviewStatus) =>
    request<AdminReview[]>(`/admin/${kind}-reviews${qs({ status })}`, {}, token),
  moderateReview: (token: string, kind: ReviewKind, id: string, action: ReviewAction) =>
    request<{ ok: boolean; reviewId: string; status: ReviewStatus }>(
      `/admin/${kind}-reviews/${encodeURIComponent(id)}/moderate`, { method: 'POST', body: JSON.stringify({ action }) }, token),
  /** Owner / gym staff: published reviews for one of their gyms. */
  ownerGymReviews: (token: string, gymId: string) =>
    request<{ gymId: string; summary: ReviewSummary; reviews: PublicReview[] }>(`/operator/gym-reviews${qs({ gymId })}`, {}, token),
  /** HR: the company's staff (for eligibility by department or person). */
  corporateStaff: (token: string) =>
    request<{ employees: CorporateEmployee[] }>('/corporate/staff', {}, token),
  provisionCorporateStaff: (token: string, body: { displayName: string; phone?: string; email?: string; department?: string }) =>
    request<{ employee: CorporateEmployee }>('/corporate/staff', { method: 'POST', body: JSON.stringify(body) }, token),
  setCorporateStaffStatus: (token: string, employeeId: string, status: string) =>
    request<{ employee: CorporateEmployee }>(`/corporate/staff/${encodeURIComponent(employeeId)}/status`, { method: 'POST', body: JSON.stringify({ status }) }, token),
  /**
   * Link an employee to their FitFlex member account (by email, mobile number or user id); `null` unlinks (and
   * withdraws an open link request). HR only asks: 202 pending_member_acceptance, by contact the same reply
   * whoever is behind it (functions#283); a FitFlex admin links directly.
   */
  linkCorporateStaff: (token: string, employeeId: string, contact: UserContact | null) =>
    request<{ employee: CorporateEmployee; unchanged?: boolean } | PendingMemberAcceptance>(`/corporate/staff/${encodeURIComponent(employeeId)}/link`, { method: 'POST', body: JSON.stringify(contact ?? { userId: null }) }, token),
  /** HR sign-in: email + password (not Firebase). */
  hrLogin: (email: string, password: string) =>
    // B5a (ORG_ONLY_SPONSORS on): a company HR login that reaches its organisation also gets the organisation marks.
    request<{ token: string; user: { id: string; userType: string; email?: string; displayName?: string; corporateId?: string; organizationUser?: boolean; organizationRoles?: string[]; organizationIds?: string[] } }>(
      '/auth/login', { method: 'POST', body: JSON.stringify({ email, password, requestedRole: 'corporate_hr' }) }
    ),
  // ── Companies and their HR logins (admin) ──
  corporateAccounts: (token: string) =>
    request<CorporateAccount[]>('/admin/corporate', {}, token),
  hrUsers: (token: string, corporateId: string) =>
    request<{ hrUsers: HrUser[] }>(`/admin/corporate/${encodeURIComponent(corporateId)}/hr-users`, {}, token),
  createHrUser: (token: string, corporateId: string, body: { displayName: string; email: string; password: string }) =>
    request<{ hrUser: HrUser }>(`/admin/corporate/${encodeURIComponent(corporateId)}/hr-users`, { method: 'POST', body: JSON.stringify(body) }, token),
  setHrUserStatus: (token: string, corporateId: string, userId: string, status: 'active' | 'suspended') =>
    request<{ hrUser: HrUser }>(`/admin/corporate/${encodeURIComponent(corporateId)}/hr-users/${encodeURIComponent(userId)}/status`, { method: 'POST', body: JSON.stringify({ status }) }, token),
  // ── B2B organisations (admin, 'b2b' scope) ──
  b2bReference: () => request<B2BReference>('/b2b/reference'),
  b2bOrganizations: (token: string, params: { type?: string; status?: string; search?: string; limit?: number; cursor?: number | null } = {}) =>
    request<Paged<B2BOrganization>>(`/admin/b2b/organizations${qs(params)}`, {}, token),
  createB2BOrganization: (token: string, body: Partial<B2BOrganization>) =>
    request<{ organization: B2BOrganization }>('/admin/b2b/organizations', { method: 'POST', body: JSON.stringify(body) }, token),
  b2bOrganization: (token: string, id: string) =>
    // companyStaffManage (B5a): may add, change, link and import a company's staff here (org roles hr/admin, ORG_ONLY_SPONSORS on).
    request<{ organization: B2BOrganization; access: { role: string; permissions: string[]; companyStaffManage?: boolean } }>(`/b2b/organizations/${encodeURIComponent(id)}`, {}, token),
  updateB2BOrganization: (token: string, id: string, body: Partial<B2BOrganization>) =>
    request<{ organization: B2BOrganization }>(`/b2b/organizations/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  setB2BOrganizationStatus: (token: string, id: string, status: string, reason?: string) =>
    request<{ organization: B2BOrganization }>(`/admin/b2b/organizations/${encodeURIComponent(id)}/status`, { method: 'POST', body: JSON.stringify({ status, reason }) }, token),
  syncCorporateOrganizations: (token: string) =>
    request<{ created: number; existing: number }>('/admin/b2b/corporate-sync', { method: 'POST' }, token),
  /** pendingMemberAcceptance: adds by user id, email or number the member has not accepted yet (absent on an older API). */
  b2bOrganizationUsers: (token: string, id: string, params: { status?: string; limit?: number } = {}) =>
    request<Paged<B2BOrganizationUser> & { pendingMemberAcceptance?: B2BMemberRequest[] }>(`/b2b/organizations/${encodeURIComponent(id)}/users${qs(params)}`, {}, token),
  addB2BOrganizationUser: (token: string, id: string, body: UserContact & { role: string; permissions?: string[] }) =>
    request<{ organizationUser: B2BOrganizationUser } | PendingMemberAcceptance>(`/b2b/organizations/${encodeURIComponent(id)}/users`, { method: 'POST', body: JSON.stringify(body) }, token),
  updateB2BOrganizationUser: (token: string, id: string, orgUserId: string, body: { role?: string; status?: string; permissions?: string[] }) =>
    request<{ organizationUser: B2BOrganizationUser }>(`/b2b/organizations/${encodeURIComponent(id)}/users/${encodeURIComponent(orgUserId)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  b2bBeneficiaries: (token: string, id: string, params: { status?: string; search?: string; limit?: number } = {}) =>
    request<Paged<B2BBeneficiary> & { pendingMemberAcceptance?: B2BMemberRequest[] }>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiaries${qs(params)}`, {}, token),
  /**
   * Withdraw an add by user id, email or number shown as waiting (beneficiaries.manage / users.manage, by kind).
   * Not for staff links (employee_link: 404); those are withdrawn by unlinking the staff record.
   */
  cancelB2BMemberRequest: (token: string, id: string, requestId: string) =>
    request<{ memberRequest: B2BMemberRequest }>(`/b2b/organizations/${encodeURIComponent(id)}/member-requests/${encodeURIComponent(requestId)}`, { method: 'DELETE' }, token),
  // Programme lifecycle: how long each has left, and its renewal.
  b2bProgramLifecycle: (token: string, id: string) =>
    request<{ today: string; items: B2BProgramLifecycle[] }>(`/b2b/organizations/${encodeURIComponent(id)}/program-lifecycle`, {}, token),
  prepareB2BProgramRenewal: (token: string, id: string, programId: string) =>
    request<{ program: B2BProgram; existing?: boolean; benefits: B2BBenefit[]; skipped: Array<{ name: string; reason: string }>; discountNotCarriedOver?: boolean }>(
      `/b2b/organizations/${encodeURIComponent(id)}/programs/${encodeURIComponent(programId)}/renewal`, { method: 'POST', body: '{}' }, token),
  // Many people at once (functions#283): nobody is enrolled by an import (`enrolled` is always 0 for a non-company
  // organisation); everyone new is invited, and anyone already on FitFlex is asked in the app.
  importB2BBeneficiaries: (token: string, id: string, body: { rawText: string; dryRun?: boolean }) =>
    request<B2BImportResult>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiaries/import`, { method: 'POST', body: JSON.stringify(body) }, token),
  b2bBeneficiaryInvites: (token: string, id: string) =>
    request<{ items: B2BBeneficiaryInvite[]; invited: number; emailConfigured: boolean; smsConfigured: boolean }>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiary-invites`, {}, token),
  cancelB2BBeneficiaryInvite: (token: string, id: string, inviteId: string) =>
    request<{ invite: B2BBeneficiaryInvite }>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiary-invites/${encodeURIComponent(inviteId)}/cancel`, { method: 'POST', body: '{}' }, token),
  resendB2BBeneficiaryInvite: (token: string, id: string, inviteId: string) =>
    request<{ invite: B2BBeneficiaryInvite; sent: { email: boolean; sms: boolean }; emailConfigured: boolean; smsConfigured: boolean }>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiary-invites/${encodeURIComponent(inviteId)}/resend`, { method: 'POST', body: '{}' }, token),
  // Organisations: by userId, email or number (org users) the member is asked first: 202 pending_member_acceptance
  // (fitflex-functions#241, #283). By email/number the reply is the same whoever is behind the contact.
  // A company's organisation with ORG_ONLY_SPONSORS on (B5a, functions#252): org roles hr/admin; displayName required;
  // written through to its staff list with an activation PIN (shown once). Name only → 201 { beneficiary, pin };
  // also named by userId/email/phone → 202 pending_member_acceptance with the unlinked beneficiary and the PIN.
  enrollB2BBeneficiary: (token: string, id: string, body: UserContact & { displayName?: string; beneficiaryType?: string; externalReference?: string; groupName?: string; status?: string }) =>
    request<({ beneficiary: B2BBeneficiary } | (PendingMemberAcceptance & { beneficiary?: B2BBeneficiary })) & CompanyStaffWrite>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiaries`, { method: 'POST', body: JSON.stringify(body) }, token),
  /**
   * B5a: link a company employee to their FitFlex member account; `{}` unlinks (and withdraws an open request).
   * An org user only asks the member (202 pending_member_acceptance); a FitFlex platform admin links directly.
   * 404 not_found while ORG_ONLY_SPONSORS is off.
   */
  linkB2BBeneficiary: (token: string, id: string, beneficiaryId: string, contact: UserContact | Record<string, never>) =>
    request<({ beneficiary: B2BBeneficiary } | (PendingMemberAcceptance & { beneficiary?: B2BBeneficiary })) & CompanyStaffWrite>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiaries/${encodeURIComponent(beneficiaryId)}/link`, { method: 'POST', body: JSON.stringify(contact) }, token),
  /**
   * B5a: what a sign-in would say about this session right now (functions#252): always { orgOnlySponsors };
   * for a company HR login that reaches its organisation while the flag is on, also the organisation fields.
   * 404 on an older server.
   */
  organizationSession: (token: string) =>
    request<{ orgOnlySponsors: boolean; organizationUser?: boolean; organizationRoles?: string[]; organizationIds?: string[] }>('/b2b/me/organization-session', {}, token),
  setB2BBeneficiaryStatus: (token: string, id: string, beneficiaryId: string, status: string) =>
    request<{ beneficiary: B2BBeneficiary }>(`/b2b/organizations/${encodeURIComponent(id)}/beneficiaries/${encodeURIComponent(beneficiaryId)}/status`, { method: 'POST', body: JSON.stringify({ status }) }, token),
  // ── B2B wellness programmes and benefits ──
  b2bProgramReference: () => request<B2BProgramReference>('/b2b/programs/reference'),
  adminB2BPrograms: (token: string, params: { status?: string; organizationId?: string; limit?: number } = {}) =>
    request<Paged<B2BProgram>>(`/admin/b2b/programs${qs(params)}`, {}, token),
  b2bPrograms: (token: string, orgId: string) =>
    request<Paged<B2BProgram>>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs?limit=100`, {}, token),
  b2bProgram: (token: string, orgId: string, programId: string) =>
    request<{ program: B2BProgram; benefits: B2BBenefit[] }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}`, {}, token),
  createB2BProgram: (token: string, orgId: string, body: B2BProgramInput) =>
    request<{ program: B2BProgram }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs`, { method: 'POST', body: JSON.stringify(body) }, token),
  updateB2BProgram: (token: string, orgId: string, programId: string, body: Partial<B2BProgramInput>) =>
    request<{ program: B2BProgram }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  setB2BProgramStatus: (token: string, orgId: string, programId: string, status: string, reason?: string) =>
    request<{ program: B2BProgram }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}/status`, { method: 'POST', body: JSON.stringify({ status, reason }) }, token),
  b2bProgramEligibility: (token: string, orgId: string, programId: string, params: { benefitId?: string; include?: 'all'; limit?: number } = {}) =>
    request<Paged<B2BEligibilityRow> & { counts: { beneficiaries: number; wouldBeEligible: number; eligibleToday: number } }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}/eligibility${qs(params)}`, {}, token),
  createB2BBenefit: (token: string, orgId: string, programId: string, body: B2BBenefitInput) =>
    request<{ benefit: B2BBenefit }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}/benefits`, { method: 'POST', body: JSON.stringify(body) }, token),
  updateB2BBenefit: (token: string, orgId: string, programId: string, benefitId: string, body: Partial<B2BBenefitInput>) =>
    request<{ benefit: B2BBenefit }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}/benefits/${encodeURIComponent(benefitId)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  setB2BBenefitStatus: (token: string, orgId: string, programId: string, benefitId: string, status: string) =>
    request<{ benefit: B2BBenefit }>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}/benefits/${encodeURIComponent(benefitId)}/status`, { method: 'POST', body: JSON.stringify({ status }) }, token),
  // ── B2B benefit usage (consumption ledger) ──
  b2bProgramUsage: (token: string, orgId: string, programId: string, params: { from?: string; to?: string } = {}) =>
    request<B2BProgramUsage>(`/b2b/organizations/${encodeURIComponent(orgId)}/programs/${encodeURIComponent(programId)}/usage${qs(params)}`, {}, token),
  adminB2BConsumptions: (token: string, params: B2BConsumptionFilters = {}) =>
    request<Paged<B2BConsumption> & { totals: B2BUsageMoney }>(`/admin/b2b/consumptions${qs(params)}`, {}, token),
  adminB2BConsumption: (token: string, id: string) =>
    request<{ consumption: B2BConsumption; sourceEvent: Record<string, unknown> | null; settlementCandidate: Record<string, unknown> }>(`/admin/b2b/consumptions/${encodeURIComponent(id)}`, {}, token),
  reverseB2BConsumption: (token: string, id: string, reason: string) =>
    request<{ consumption: B2BConsumption }>(`/admin/b2b/consumptions/${encodeURIComponent(id)}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  // ── B2B billing and financial management (Phase 5) ──
  adminB2BBilling: (token: string, period?: string) => request<B2BBillingDashboard>(`/admin/b2b/billing${qs({ period })}`, {}, token),
  adminB2BAgreements: (token: string, orgId: string) =>
    request<{ agreements: B2BAgreement[]; inForce: B2BAgreement | null }>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/agreements`, {}, token),
  createB2BAgreement: (token: string, orgId: string, body: B2BAgreementInput) =>
    request<{ agreement: B2BAgreement }>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/agreements`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** `version` is the agreement's `updatedAt` as the admin saw it: 409 agreement_changed if it has changed since. */
  activateB2BAgreement: (token: string, id: string, version: string) =>
    request<{ agreement: B2BAgreement }>(`/admin/b2b/agreements/${encodeURIComponent(id)}/activate`, { method: 'POST', body: JSON.stringify({ version }) }, token),
  endB2BAgreement: (token: string, id: string, effectiveTo?: string) =>
    request<{ agreement: B2BAgreement }>(`/admin/b2b/agreements/${encodeURIComponent(id)}/end`, { method: 'POST', body: JSON.stringify({ effectiveTo }) }, token),
  adminB2BBillingAccount: (token: string, orgId: string) =>
    request<{ account: B2BBillingAccount }>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/billing-account`, {}, token),
  setB2BBillingAccount: (token: string, orgId: string, body: Partial<Pick<B2BBillingAccount, 'contactName' | 'email' | 'phone'>>) =>
    request<{ account: B2BBillingAccount }>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/billing-account`, { method: 'PUT', body: JSON.stringify(body) }, token),
  prepareB2BFee: (token: string, orgId: string, period: string) =>
    request<{ invoice: B2BSponsorInvoice | null; added: number; reason?: string }>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/invoices/prepare-fee`, { method: 'POST', body: JSON.stringify({ period }) }, token),
  adminB2BStatement: (token: string, orgId: string, range: { from?: string; to?: string } = {}) =>
    request<B2BStatement>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/statement${qs(range)}`, {}, token),
  adminB2BPayments: (token: string, organizationId?: string) =>
    request<{ items: B2BPayment[]; total: number }>(`/admin/b2b/payments${qs({ organizationId, limit: 200 })}`, {}, token),
  recordB2BPayment: (token: string, orgId: string, body: B2BPaymentInput) =>
    request<{ payment: B2BPayment; invoices?: B2BSponsorInvoice[]; existing?: boolean; skipped?: Array<{ invoiceId: string; reason: string }> }>(
      `/admin/b2b/organizations/${encodeURIComponent(orgId)}/payments`, { method: 'POST', body: JSON.stringify(body) }, token),
  allocateB2BPayment: (token: string, paymentId: string, allocations: Array<{ invoiceId: string; amountTzs: number }>) =>
    request<{ payment: B2BPayment }>(`/admin/b2b/payments/${encodeURIComponent(paymentId)}/allocate`, { method: 'POST', body: JSON.stringify({ allocations }) }, token),
  reverseB2BPayment: (token: string, paymentId: string, reason: string) =>
    request<{ payment: B2BPayment }>(`/admin/b2b/payments/${encodeURIComponent(paymentId)}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  createB2BNote: (token: string, invoiceId: string, body: { type: 'credit' | 'debit'; amountTzs: number; reason: string }) =>
    request<{ note: B2BSponsorInvoice }>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}/notes`, { method: 'POST', body: JSON.stringify(body) }, token),
  issueB2BNote: (token: string, noteId: string) =>
    request<{ note: B2BSponsorInvoice }>(`/admin/b2b/notes/${encodeURIComponent(noteId)}/issue`, { method: 'POST', body: '{}' }, token),
  applyB2BCredit: (token: string, noteId: string, allocations: Array<{ invoiceId: string; amountTzs: number }>) =>
    request<{ invoices: B2BSponsorInvoice[] }>(`/admin/b2b/notes/${encodeURIComponent(noteId)}/apply`, { method: 'POST', body: JSON.stringify({ allocations }) }, token),
  adminB2BInvoiceDetail: (token: string, invoiceId: string) =>
    request<B2BInvoiceDetail>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}`, {}, token),
  adminB2BReconciliation: (token: string, invoiceId: string) =>
    request<B2BReconciliation>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}/reconciliation`, {}, token),
  // The organisation's own billing (billing.read: owner, admin, finance).
  myB2BOrganizations: (token: string) =>
    request<{ organizations: Array<{ id: string; legalName: string; tradingName?: string | null; role: string; status: string }> }>('/b2b/me/organizations', {}, token),
  orgBilling: (token: string, orgId: string) => request<B2BOrgBilling>(`/b2b/organizations/${encodeURIComponent(orgId)}/billing`, {}, token),
  orgInvoices: (token: string, orgId: string) =>
    request<{ items: B2BSponsorInvoice[]; total: number }>(`/b2b/organizations/${encodeURIComponent(orgId)}/invoices${qs({ limit: 100 })}`, {}, token),
  orgInvoice: (token: string, orgId: string, invoiceId: string) =>
    request<B2BInvoiceDetail>(`/b2b/organizations/${encodeURIComponent(orgId)}/invoices/${encodeURIComponent(invoiceId)}`, {}, token),
  orgPayments: (token: string, orgId: string) =>
    request<{ items: B2BPayment[]; total: number }>(`/b2b/organizations/${encodeURIComponent(orgId)}/payments${qs({ limit: 200 })}`, {}, token),
  orgStatement: (token: string, orgId: string, range: { from?: string; to?: string } = {}) =>
    request<B2BStatement>(`/b2b/organizations/${encodeURIComponent(orgId)}/statement${qs(range)}`, {}, token),
  // Paying (Phase 6): where to pay, "we have paid" notices, the hold.
  orgPaying: (token: string, orgId: string) => request<B2BOrgPaying>(`/b2b/organizations/${encodeURIComponent(orgId)}/paying`, {}, token),
  submitPaymentNotice: (token: string, orgId: string, body: B2BPaymentNoticeInput) =>
    request<{ notice: B2BPaymentNotice; existing?: boolean }>(`/b2b/organizations/${encodeURIComponent(orgId)}/payment-notices`, { method: 'POST', body: JSON.stringify(body) }, token),
  withdrawPaymentNotice: (token: string, orgId: string, noticeId: string) =>
    request<{ notice: B2BPaymentNotice }>(`/b2b/organizations/${encodeURIComponent(orgId)}/payment-notices/${encodeURIComponent(noticeId)}/withdraw`, { method: 'POST', body: '{}' }, token),
  // Analytics and reporting. `query` carries the period (period= or from=&to=) and filters.
  orgDashboard: (token: string, orgId: string, query: B2BAnalyticsQuery = {}) =>
    request<B2BDashboard>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/dashboard${qs(query)}`, {}, token),
  orgPeopleAnalytics: (token: string, orgId: string, query: B2BAnalyticsQuery & { search?: string; activity?: string; sort?: string; limit?: number; cursor?: number } = {}) =>
    request<{ period: B2BPeriod; items: B2BPersonRow[]; total: number; nextCursor: number | null }>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/people${qs(query)}`, {}, token),
  orgPersonAnalytics: (token: string, orgId: string, beneficiaryId: string, query: B2BAnalyticsQuery = {}) =>
    request<B2BPersonDetail>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/people/${encodeURIComponent(beneficiaryId)}${qs(query)}`, {}, token),
  orgProgramAnalytics: (token: string, orgId: string, query: B2BAnalyticsQuery = {}) =>
    request<{ period: B2BPeriod; items: B2BProgramAnalytics[] }>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/programs${qs(query)}`, {}, token),
  orgBenefitAnalytics: (token: string, orgId: string, query: B2BAnalyticsQuery = {}) =>
    request<{ period: B2BPeriod; items: B2BBenefitAnalytics[] }>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/benefits${qs(query)}`, {}, token),
  orgProviderAnalytics: (token: string, orgId: string, query: B2BAnalyticsQuery = {}) =>
    request<{ period: B2BPeriod; items: B2BProviderAnalytics[]; totals: { providers: number; visits: number; serviceValueTzs: number } }>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/providers${qs(query)}`, {}, token),
  orgFinanceAnalytics: (token: string, orgId: string, query: B2BAnalyticsQuery = {}) =>
    request<B2BFinanceAnalytics>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/finance${qs(query)}`, {}, token),
  orgExport: (token: string, orgId: string, report: string, query: B2BAnalyticsQuery = {}) =>
    request<{ filename: string; title: string; rows: number; csv: string }>(`/b2b/organizations/${encodeURIComponent(orgId)}/analytics/export/${encodeURIComponent(report)}${qs(query)}`, {}, token),
  adminB2BAnalytics: (token: string, query: B2BAnalyticsQuery = {}) => request<B2BAnalyticsOverview>(`/admin/b2b/analytics${qs(query)}`, {}, token),
  adminB2BDataQuality: (token: string) => request<B2BDataQuality>('/admin/b2b/analytics/data-quality', {}, token),
  // Operations: recurring jobs, exceptions and work waiting on a person.
  adminB2BOps: (token: string) => request<B2BOpsOverview>('/admin/b2b/ops', {}, token),
  adminB2BJobRuns: (token: string, job: string) => request<{ job: string; items: B2BJobRun[] }>(`/admin/b2b/ops/jobs/${encodeURIComponent(job)}/runs${qs({ limit: 20 })}`, {}, token),
  runB2BJob: (token: string, job: string) =>
    request<{ job: string; outcome?: 'ok' | 'failed'; failure?: string | null; skipped?: string; processed?: number; succeeded?: number; failed?: number }>(`/admin/b2b/ops/jobs/${encodeURIComponent(job)}/run`, { method: 'POST', body: '{}' }, token),
  pauseB2BJob: (token: string, job: string, body: { paused: boolean; reason?: string }) =>
    request<{ job: string; paused: boolean }>(`/admin/b2b/ops/jobs/${encodeURIComponent(job)}/pause`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminB2BExceptions: (token: string, query: { status?: string; severity?: string; type?: string; limit?: number } = {}) =>
    request<{ items: B2BOpsException[]; total: number }>(`/admin/b2b/ops/exceptions${qs(query)}`, {}, token),
  setB2BExceptionStatus: (token: string, id: string, body: { status: 'open' | 'investigating' | 'resolved' | 'ignored'; resolution?: string }) =>
    request<{ exception: B2BOpsException }>(`/admin/b2b/ops/exceptions/${encodeURIComponent(id)}/status`, { method: 'POST', body: JSON.stringify(body) }, token),
  retryB2BException: (token: string, id: string) =>
    request<{ exception: B2BOpsException; run: { outcome?: 'ok' | 'failed'; failure?: string | null; skipped?: string } }>(`/admin/b2b/ops/exceptions/${encodeURIComponent(id)}/retry`, { method: 'POST', body: '{}' }, token),
  // Collections (FitFlex staff).
  adminB2BCollections: (token: string) => request<B2BCollectionsQueue>('/admin/b2b/collections', {}, token),
  adminB2BPaymentInstructions: (token: string) => request<B2BAdminPaymentInstructions>('/admin/b2b/payment-instructions', {}, token),
  /** Only REQUESTS the change (202): `instructions` stay the ones in force, the request is in `pendingChange`. */
  setB2BPaymentInstructions: (token: string, body: Partial<B2BPaymentInstructions>) =>
    request<B2BAdminPaymentInstructions>('/admin/b2b/payment-instructions', { method: 'PUT', body: JSON.stringify(body) }, token),
  /**
   * A different admin from the requester puts the waiting change in force. `changeId` is the change the
   * admin is looking at: 409 change_superseded (with the current changeId) if another request replaced it.
   */
  confirmB2BPaymentInstructions: (token: string, changeId: string) =>
    request<B2BAdminPaymentInstructions>('/admin/b2b/payment-instructions/confirm', { method: 'POST', body: JSON.stringify({ changeId }) }, token),
  /** Drops the waiting change (the requester withdraws it, or another admin declines it); same `changeId` rule as confirm. */
  cancelB2BPaymentInstructions: (token: string, changeId: string, reason?: string) =>
    request<B2BAdminPaymentInstructions>('/admin/b2b/payment-instructions/cancel', { method: 'POST', body: JSON.stringify(reason ? { changeId, reason } : { changeId }) }, token),
  confirmB2BPaymentNotice: (token: string, noticeId: string, body: { amountTzs?: number; note?: string } = {}) =>
    request<{ notice: B2BPaymentNotice; payment?: B2BPayment; skipped?: Array<{ invoiceId: string; reason: string }> }>(
      `/admin/b2b/payment-notices/${encodeURIComponent(noticeId)}/confirm`, { method: 'POST', body: JSON.stringify(body) }, token),
  rejectB2BPaymentNotice: (token: string, noticeId: string, reason: string) =>
    request<{ notice: B2BPaymentNotice }>(`/admin/b2b/payment-notices/${encodeURIComponent(noticeId)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  remindB2BInvoice: (token: string, invoiceId: string) =>
    request<{ sent: boolean; recipients?: number; emailedTo?: string | null }>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}/remind`, { method: 'POST', body: '{}' }, token),
  setB2BBillingHold: (token: string, orgId: string, body: { onHold: boolean; reason?: string }) =>
    request<{ organizationId: string; onHold: boolean; holdReason: string | null }>(`/admin/b2b/organizations/${encodeURIComponent(orgId)}/billing-hold`, { method: 'POST', body: JSON.stringify(body) }, token),
  // ── B2B sponsor billing (FitFlex admin) ──
  prepareB2BInvoice: (token: string, programId: string, kind: 'prepaid' | 'usage', period: string) =>
    request<{ invoice: B2BSponsorInvoice | null; added: number; credited?: number }>(`/admin/b2b/programs/${encodeURIComponent(programId)}/invoices/prepare`, { method: 'POST', body: JSON.stringify({ kind, period }) }, token),
  adminB2BInvoices: (token: string, params: { organizationId?: string; programId?: string; period?: string; kind?: string; status?: string; limit?: number } = {}) =>
    request<Paged<B2BSponsorInvoice>>(`/admin/b2b/invoices${qs(params)}`, {}, token),
  adminB2BInvoice: (token: string, invoiceId: string) =>
    request<{ invoice: B2BSponsorInvoice; lines: B2BSponsorInvoiceLine[] }>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}`, {}, token),
  issueB2BInvoice: (token: string, invoiceId: string, vatRateBps: number) =>
    request<{ invoice: B2BSponsorInvoice }>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}/issue`, { method: 'POST', body: JSON.stringify({ vatRateBps }) }, token),
  payB2BInvoice: (token: string, invoiceId: string, paymentReference: string) =>
    request<{ invoice: B2BSponsorInvoice }>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}/paid`, { method: 'POST', body: JSON.stringify({ paymentReference }) }, token),
  voidB2BInvoice: (token: string, invoiceId: string, reason: string) =>
    request<{ invoice: B2BSponsorInvoice }>(`/admin/b2b/invoices/${encodeURIComponent(invoiceId)}/void`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  b2bEntitlements: (token: string, programId: string, period?: string) =>
    request<{ period: string; counts: Record<string, number>; entitlements: B2BPassEntitlement[] }>(`/admin/b2b/programs/${encodeURIComponent(programId)}/entitlements${qs({ period })}`, {}, token),
  convertCorporateToProgram: (token: string, corporateId: string) =>
    request<{ organizationId: string; program: B2BProgram; benefit: B2BBenefit }>(`/admin/b2b/corporate/${encodeURIComponent(corporateId)}/convert`, { method: 'POST' }, token),
  /** Internal product analytics (aggregates only). Days are member-local (EAT), inclusive. */
  adminAnalytics: (token: string, from: string, to: string) => {
    const qs = new URLSearchParams({ from, to });
    return request<AnalyticsOverview>(`/admin/analytics?${qs}`, {}, token);
  },
  /** Full gym record (with `images`/`thumbnails`) — fetch on demand for the detail/edit views. */
  /** Pass the admin token to include trainer-pass pricing (hidden from anonymous callers). */
  getGym: (id: string, token?: string) => request<Gym>(`/gyms/${id}`, {}, token),
  saveGym: (token: string, gym: Partial<Gym>) =>
    request<Gym>('/admin/gyms', { method: 'POST', body: JSON.stringify(gym) }, token),
  deleteGym: (token: string, id: string) =>
    request<{ ok: boolean; gym: Gym }>(`/admin/gyms/${id}`, { method: 'DELETE' }, token),
  gymOwners: (token: string) => request<GymOwner[]>('/admin/gym-owners', {}, token),
  /** Who a gym's payouts go to, and its owners (ACL gyms or owners). */
  gymPayoutOwner: (token: string, gymId: string) =>
    request<GymPayoutOwnerView>(`/admin/gyms/${encodeURIComponent(gymId)}/payout-owner`, {}, token),
  /** A gym's entrance QR (ACL gyms). Same reply as operatorGymEntranceQr. */
  adminGymEntranceQr: (token: string, gymId: string) =>
    request<GymEntranceQr>(`/admin/gyms/${encodeURIComponent(gymId)}/entrance-qr`, {}, token),
  /** The payment QRs linked to a gym (ACL gyms; server flag GYM_PAYMENT_QR). */
  adminGymPaymentQrs: (token: string, gymId: string) =>
    request<{ codes: GymPaymentQrCode[]; max: number }>(`/admin/gyms/${encodeURIComponent(gymId)}/payment-qrs`, {}, token),
  /** Link the scanned payment QR to this gym; `qr` is the scanned text, which the server does not keep. */
  adminLinkGymPaymentQr: (token: string, gymId: string, qr: string) =>
    request<{ code: GymPaymentQrCode; already: boolean }>(`/admin/gyms/${encodeURIComponent(gymId)}/payment-qrs`, { method: 'POST', body: JSON.stringify({ qr }) }, token),
  /** Say whose QR it is; null clears it. */
  adminNameGymPaymentQr: (token: string, gymId: string, id: string, provider: string | null) =>
    request<{ code: GymPaymentQrCode }>(`/admin/gyms/${encodeURIComponent(gymId)}/payment-qrs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ provider }) }, token),
  adminUnlinkGymPaymentQr: (token: string, gymId: string, id: string) =>
    request<{ ok: true }>(`/admin/gyms/${encodeURIComponent(gymId)}/payment-qrs/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),
  /** Name one of the gym's owners as its payout owner, or clear it with null. Audited; stored even while GYM_PAYOUT_OWNER is off. */
  setGymPayoutOwner: (token: string, gymId: string, ownerId: string | null) =>
    request<GymPayoutOwnerView>(`/admin/gyms/${encodeURIComponent(gymId)}/payout-owner`, { method: 'PUT', body: JSON.stringify({ ownerId }) }, token),
  /** View only, audited server-side: call only when an admin opens this owner's personal details. `id` is the owner user id. */
  adminGymOwnerPersonalDetails: (token: string, id: string) =>
    request<{ ownerId: string; personalDetails: PartnerPersonalDetails }>(`/admin/gym-owners/${encodeURIComponent(id)}/personal-details`, {}, token),
  /** Lightweight owner refs (id/displayName/email/gymIds) — use for owner-name lookups instead of the full gymOwners() list. */
  gymOwnerRefs: (token: string) => request<GymOwnerRef[]>('/admin/gym-owners?refs=true', {}, token),
  saveGymOwner: (token: string, owner: Partial<GymOwner>) =>
    request<GymOwner>('/admin/gym-owners', { method: 'POST', body: JSON.stringify(owner) }, token),
  /** `reason` is sent in the body only (the server ignores a ?reason= query). */
  deleteGymOwner: (token: string, id: string, reason?: string) =>
    request<{ ok: boolean; owner: GymOwner }>(`/admin/gym-owners/${id}`, reason ? { method: 'DELETE', body: JSON.stringify({ reason }) } : { method: 'DELETE' }, token),
  adminTrainers: (token: string) => request<TrainerProfile[]>('/admin/trainers', {}, token),
  /** View only, audited server-side: call only when an admin opens this trainer's personal details. `id` is the trainer profile id. */
  /** GET /admin/members/:id/personal-details (scope `members`): the server writes personal_details_viewed for every read. */
  adminMemberPersonalDetails: (token: string, id: string) =>
    request<{ memberId: string; personalDetails: { dateOfBirth: string | null; age: number | null; gender: string | null; heightCm: number | null; weightKg: number | null } }>(`/admin/members/${encodeURIComponent(id)}/personal-details`, {}, token),
  adminTrainerPersonalDetails: (token: string, id: string) =>
    request<{ trainerId: string; userId: string | null; personalDetails: PartnerPersonalDetails }>(`/admin/trainers/${encodeURIComponent(id)}/personal-details`, {}, token),
  /** Lightweight trainer refs (id/displayName/email/gymIds) — use for trainer-name/assignment lookups instead of the full adminTrainers() list. */
  adminTrainerRefs: (token: string) => request<TrainerRef[]>('/admin/trainers?refs=true', {}, token),
  saveTrainer: (token: string, trainer: Partial<TrainerProfile>) =>
    request<TrainerProfile>('/admin/trainers', { method: 'POST', body: JSON.stringify(trainer) }, token),
  deleteTrainer: (token: string, id: string) =>
    request<{ ok: boolean; trainer: TrainerProfile }>(`/admin/trainers/${id}`, { method: 'DELETE' }, token),
  /** Target filters (S2) are sent only when set; older backends ignore them. */
  adminProducts: (token: string, filters: AdminProductFilters = {}) => {
    const q = new URLSearchParams();
    if (filters.targetGender) q.set('targetGender', filters.targetGender);
    if (filters.targetAgeBand) q.set('targetAgeBand', filters.targetAgeBand);
    const qs = q.toString();
    return request<ShopProduct[]>(`/admin/products${qs ? `?${qs}` : ''}`, {}, token);
  },
  createAdminProduct: (token: string, product: AdminProductDraft) =>
    request<ShopProduct>('/admin/products', { method: 'POST', body: JSON.stringify(product) }, token),
  /** With the stock ledger on the server also takes the private fields (null clears one). */
  updateProductListing: (token: string, id: string, listing: {
    homepageVisible: boolean; homepagePriority: number; approvalStatus?: 'pending' | 'approved' | 'rejected';
    costTzs?: number | null; reorderLevel?: number | null;
    variants?: Array<{ name: string; costTzs?: number | null; reorderLevel?: number | null }>;
  }) =>
    request<ShopProduct>(`/admin/products/${id}/listing`, { method: 'PUT', body: JSON.stringify(listing) }, token),
  /** Works rating/reviewCount/soldCount out again from real reviews and orders; writes only with apply true. */
  recomputeProductStats: (token: string, body: { apply?: boolean; productIds?: string[] } = {}) =>
    request<ProductStatsRecompute>('/admin/shop/product-stats/recompute', { method: 'POST', body: JSON.stringify(body) }, token),
  adminVendors: (token: string) => request<VendorSummary[]>('/admin/vendors', {}, token),
  updateAdminVendor: (token: string, id: string, patch: Partial<Pick<VendorSummary, 'approvalStatus' | 'accountStatus' | 'approvalNote' | 'commissionPct'>> & VendorAreasPatch) =>
    request<VendorSummary>(`/admin/vendors/${id}`, { method: 'PUT', body: JSON.stringify(patch) }, token),
  trainerBookings: (token: string) => request<TrainerBooking[]>('/admin/trainer-bookings', {}, token),
  /** `no_show` only with TRAINER_SESSION_OUTCOMES on (functions#231); flag off it is 400 invalid_status. */
  updateTrainerBooking: (token: string, id: string, status: 'confirmed' | 'completed' | 'cancelled' | 'no_show') =>
    request<TrainerBooking>(`/admin/trainer-bookings/${id}`, { method: 'POST', body: JSON.stringify({ status }) }, token),
  /** `productType=EVENT_ORDER` (S4 §8 item 18) loads only event payments, so the queue stays small during a sale. */
  paymentRequests: (token: string, query: { productType?: string } = {}) => request<PaymentRequest[]>(`/admin/payment-requests${qs(query)}`, {}, token),
  // Trainer, vendor and gym plan sales payouts: weekly statements on the same path as gym statements.
  partnerSettlements: (token: string, kind: PayoutKind) => request<{ statements: PartnerSettlement[] }>(PAYOUT_PATH[kind], {}, token),
  partnerSettlement: (token: string, kind: PayoutKind, id: string) =>
    request<PartnerSettlementDetail>(`${PAYOUT_PATH[kind]}/${encodeURIComponent(id)}`, {}, token),
  preparePartnerSettlements: (token: string, kind: PayoutKind, periodStart?: string) =>
    request<{ periodStartDate: string; periodEndDate: string; prepared: number; rebuilt: number; skipped: number; removed: number; carried?: CarriedDebt[] }>(
      `${PAYOUT_PATH[kind]}/prepare`, { method: 'POST', body: JSON.stringify(periodStart ? { periodStart } : {}) }, token),
  partnerSettlementAction: (token: string, kind: PayoutKind, id: string, action: PartnerSettlementAction, body: { reason?: string; paymentReference?: string } = {}) =>
    request<{ statement: PartnerSettlement }>(`${PAYOUT_PATH[kind]}/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: JSON.stringify(body) }, token),
  refunds: (token: string, status?: RefundStatus) =>
    request<{ refunds: Refund[] }>(`/admin/refunds${status ? `?status=${status}` : ''}`, {}, token),
  raiseRefund: (token: string, body: { paymentRequestId: string; amountTzs?: number; note?: string }) =>
    request<{ refund: Refund }>('/admin/refunds', { method: 'POST', body: JSON.stringify(body) }, token),
  decideRefund: (token: string, id: string, body: { decision: 'approve' | 'reject'; note?: string; noteSw?: string; amountTzs?: number; endAccess?: boolean }) =>
    request<{ refund: Refund }>(`/admin/refunds/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** `clawback` is present only with REFUND_STATEMENT_CLAWBACK on and a pass refund; flag off the answer is `{ refund }` as before. */
  markRefundPaid: (token: string, id: string, body: { paymentReference: string; paidTo?: string }) =>
    request<{ refund: Refund; clawback?: RefundClawbackResult }>(`/admin/refunds/${encodeURIComponent(id)}/paid`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** A settlements scope is needed. `enabled` is false while REFUND_STATEMENT_CLAWBACK is off. */
  refundClawback: (token: string, id: string) =>
    request<{ refundId: string; enabled: boolean; adjustments: RefundClawbackAdjustment[] }>(`/admin/refunds/${encodeURIComponent(id)}/clawback`, {}, token),
  /** Idempotent retry: 404 feature_disabled / refund_not_found, 409 refund_not_paid. */
  retryRefundClawback: (token: string, id: string) =>
    request<RefundClawbackResult & { refundId: string }>(`/admin/refunds/${encodeURIComponent(id)}/clawback`, { method: 'POST', body: '{}' }, token),
  decidePayment: (token: string, id: string, decision: 'approve' | 'reject', reference?: string, note?: string) =>
    request<PaymentRequest>(`/admin/payment-requests/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, reference, note })
    }, token),
  updatePayment: (token: string, id: string, patch: Pick<Partial<PaymentRequest>, 'status' | 'reference' | 'note'>) =>
    request<PaymentRequest>(`/admin/payment-requests/${id}`, { method: 'POST', body: JSON.stringify(patch) }, token),
  // A1 second approver (MONEY_SECOND_APPROVER; 404 feature_disabled while off).
  verifyPayment: (token: string, id: string, body: { reference?: string; note?: string }) =>
    request<PaymentRequest>(`/admin/payment-requests/${encodeURIComponent(id)}/verify`, { method: 'POST', body: JSON.stringify(body) }, token),
  requestPaymentChange: (token: string, id: string, body: { status: PaymentStatusValue; reason: string }) =>
    request<PaymentRequest>(`/admin/payment-requests/${encodeURIComponent(id)}/change-request`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** amountTzs (the amount actually received) is required when a shop-order payment becomes approved. */
  confirmPaymentChange: (token: string, id: string, body: { amountTzs?: number } = {}) =>
    request<PaymentRequest>(`/admin/payment-requests/${encodeURIComponent(id)}/change-request/confirm`, { method: 'POST', body: JSON.stringify(body) }, token),
  cancelPaymentChange: (token: string, id: string, body: { reason?: string }) =>
    request<PaymentRequest>(`/admin/payment-requests/${encodeURIComponent(id)}/change-request/cancel`, { method: 'POST', body: JSON.stringify(body) }, token),
  members: (token: string) => request<MemberSummary[]>('/admin/members', {}, token),
  saveMember: (token: string, member: Partial<MemberSummary>) =>
    request<MemberSummary>('/admin/members', { method: 'POST', body: JSON.stringify(member) }, token),
  /** `reason` goes in the body; the server requires one to suspend only while ADMIN_REASONS_REQUIRED is on. */
  setMemberStatus: (token: string, id: string, status: 'active' | 'suspended', reason?: string) =>
    request<MemberSummary>(`/admin/members/${id}/status`, { method: 'POST', body: JSON.stringify(reason ? { status, reason } : { status }) }, token),
  memberPayments: (token: string, memberId: string) =>
    request<PaymentRequest[]>(`/admin/members/${memberId}/payments`, {}, token),
  adminMemberQr: (token: string, memberId: string) =>
    request<{ token: string; expiresAt: string; rotatesEverySeconds: number }>(`/admin/members/${memberId}/qr`, {}, token),
  adminMemberCheckins: (token: string, memberId: string, from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const q = qs.toString();
    return request<MemberCheckinRecord[]>(`/admin/members/${memberId}/checkins${q ? '?' + q : ''}`, {}, token);
  },
  roleApprovals: (token: string) => request<RoleApproval[]>('/admin/role-approvals?status=all', {}, token),
  decideRoleApproval: (token: string, id: string, decision: 'approve' | 'reject', note?: string) =>
    request<RoleApproval>(`/admin/role-approvals/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note })
    }, token),
  gymUsageSummary: (token: string) => request<GymUsageSummary[]>('/admin/gym-usage', {}, token),
  gymVisitDetails: (token: string, gymId: string) => request<GymVisitRecord[]>(`/admin/gym-usage/${gymId}/visits`, {}, token),
  bookKeeping: (token: string) => request<BookKeepingEntry[]>('/admin/book-keeping', {}, token),
  listInvoices: (token: string, params?: { gymId?: string; status?: string; ownerId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.gymId) qs.set('gymId', params.gymId);
    if (params?.status) qs.set('status', params.status);
    if (params?.ownerId) qs.set('ownerId', params.ownerId);
    const q = qs.toString();
    return request<Invoice[]>(`/admin/invoices${q ? '?' + q : ''}`, {}, token);
  },
  createInvoice: (token: string, data: { gymId: string; amount: number; note?: string; periodStart?: string; periodEnd?: string }) =>
    request<Invoice>('/admin/invoices', { method: 'POST', body: JSON.stringify(data) }, token),
  updateInvoice: (token: string, id: string, data: { receiptUrl?: string; paymentReference?: string; status?: string; note?: string }) =>
    request<Invoice>(`/admin/invoices/${id}`, { method: 'PUT', body: JSON.stringify(data) }, token),
  periodDistribution: (token: string) => request<PeriodDistribution[]>('/admin/distributions/periods', {}, token),
  getSettings: (token: string) => request<PlatformSettings>('/admin/settings', {}, token),
  /** `reason` goes in the body (ADMIN_REASONS_REQUIRED: required when tiers, bands, period, model or currency change). */
  updateSettings: (token: string, data: Partial<PlatformSettings> & { reason?: string }) =>
    request<PlatformSettings>('/admin/settings', { method: 'PUT', body: JSON.stringify(data) }, token),
  /** Is the Lipa Namba switched on at the server (LIPA_NAMBA_PAYMENTS) and shown to members? */
  lipaNambaOffered: async (token: string) => Boolean((await request<{ lipaNamba?: unknown }>('/payments/options', {}, token))?.lipaNamba),
  /** What the member sent to show they paid (ACL payments). */
  paymentProof: (token: string, id: string) => request<{ proof: PaymentProof }>(`/admin/payment-requests/${encodeURIComponent(id)}/proof`, {}, token),
  paymentProofFile: (token: string, id: string) => requestBlob(`/admin/payment-requests/${encodeURIComponent(id)}/proof/file`, token, 'receipt'),
  getSpecialties: () => request<string[]>('/settings/specialties'),
  /** Public: the FitFlex Pass tiers on sale today (fitflex-functions#189 lists only sellable tiers). */
  subscriptionTiers: () => request<unknown>('/subscription-tiers'),
  adminGetSpecialties: (token: string) => request<string[]>('/admin/settings/specialties', {}, token),
  adminSaveSpecialty: (token: string, name: string) =>
    request<string[]>('/admin/settings/specialties', { method: 'POST', body: JSON.stringify({ name }) }, token),
  adminDeleteSpecialty: (token: string, name: string) =>
    request<string[]>(`/admin/settings/specialties/${encodeURIComponent(name)}`, { method: 'DELETE' }, token),

  // ─── Owner/Operator role ───
  ownerGyms: (token: string) => request<Gym[]>('/owner/gyms', {}, token),
  /** The gym's entrance QR (owner, or gym staff with `checkins`). `webUrl` is absent until the server has PORTAL_PUBLIC_URL. */
  operatorGymEntranceQr: (token: string, gymId: string) =>
    request<GymEntranceQr>(`/operator/gyms/${encodeURIComponent(gymId)}/entrance-qr`, {}, token),
  ownerInvoices: (token: string) => request<Invoice[]>('/owner/invoices', {}, token),
  ownerEarnings: (token: string) => request<OwnerEarnings>('/owner/earnings', {}, token),
  ownerGymCheckins: (token: string, gymId: string) => request<CheckIn[]>(`/owner/gyms/${gymId}/checkins`, {}, token),
  ownerUpdateGym: (token: string, gymId: string, data: Partial<Gym>) =>
    request<Gym>(`/owner/gyms/${gymId}`, { method: 'PUT', body: JSON.stringify(data) }, token),
  ownerMembers: (token: string, gymId?: string) =>
    request<{ members: any[]; stats: Record<string, number> }>(`/owner/members${gymId ? `?gymId=${encodeURIComponent(gymId)}` : ''}`, {}, token),
  ownerCreateMember: (token: string, data: { displayName: string; email?: string; phone?: string; initialPassword?: string; gymId?: string; paidAmount?: number; durationUnit: 'D' | 'W' | 'M'; startDate: string; endDate: string; tier?: string }) =>
    request<{ member: any; subscription: any }>('/owner/members', { method: 'POST', body: JSON.stringify(data) }, token),
  // Owner members page (flag NEXT_PUBLIC_OWNER_MEMBERS): the same routes the app's Members screens call.
  ownerMemberList: (token: string, query: { gymId?: string; memberType?: string; status?: string; search?: string }) =>
    request<{ members: OwnerMemberRow[]; stats: OwnerMemberStats }>(`/owner/members${qs(query)}`, {}, token),
  ownerMember: (token: string, memberId: string) =>
    request<OwnerMemberDetail>(`/owner/members/${encodeURIComponent(memberId)}`, {}, token),
  ownerMemberCheckinSummary: (token: string, memberId: string, period: 'week' | 'month' | 'year') =>
    request<OwnerMemberCheckinSummary>(`/owner/members/${encodeURIComponent(memberId)}/checkin-summary${qs({ period })}`, {}, token),
  ownerMemberCheckins: (token: string, memberId: string, query: { cursor?: number; limit?: number } = {}) =>
    request<{ items: OwnerMemberVisit[]; total: number; nextCursor: number | null }>(`/owner/members/${encodeURIComponent(memberId)}/checkins${qs(query)}`, {}, token),
  /** Manual desk check-in. The server records one visit per member per day: a repeat answers `idempotent: true`. */
  ownerCheckInMember: (token: string, memberId: string, gymId?: string) =>
    request<{ ok: boolean; checkin: OwnerMemberVisit; idempotent?: boolean }>(`/owner/members/${encodeURIComponent(memberId)}/checkin`, { method: 'POST', body: JSON.stringify(gymId ? { gymId } : {}) }, token),
  /** `clientRef` names one renewal: a server that knows it records the payment once however often the request is sent. */
  ownerRenewMember: (token: string, memberId: string, data: { tier: string; durationUnit: 'D' | 'W' | 'M'; startDate: string; endDate: string; paidAmount?: number; clientRef?: string }) =>
    request<{ subscription: unknown; payment: unknown; replayed?: boolean }>(`/owner/members/${encodeURIComponent(memberId)}/renew`, { method: 'POST', body: JSON.stringify(data) }, token),
  ownerUpdateMember: (token: string, memberId: string, data: { displayName: string; phone?: string; tier?: string }) =>
    request<{ member: { id: string; displayName: string; phone: string | null } }>(`/owner/members/${encodeURIComponent(memberId)}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  ownerSuspendMember: (token: string, memberId: string, suspend: boolean) =>
    request<{ member: { id: string; membershipStatus: string } }>(`/owner/members/${encodeURIComponent(memberId)}/suspend`, { method: 'POST', body: JSON.stringify({ suspend }) }, token),
  ownerStaff: (token: string) => request<any[]>('/owner/staff', {}, token),
  ownerCreateStaff: (token: string, data: { displayName: string; email: string; password: string; gymIds: string[]; aclPermissions: string[] }) =>
    request<any>('/owner/staff', { method: 'POST', body: JSON.stringify(data) }, token),
  /**
   * Owner gives a staff member a new start PIN (B3a). The staff member is signed out everywhere and must choose
   * their own PIN at the next sign-in; returns the staff row with passwordChangeRequired: true.
   */
  ownerResetStaffPin: (token: string, staffId: string, pin: string) =>
    request<any>(`/owner/staff/${encodeURIComponent(staffId)}/pin`, { method: 'POST', body: JSON.stringify({ pin }) }, token),
  /** Owner only: a staff member's name, permissions (the whole list) and gyms (the whole list, at least one). */
  ownerUpdateStaff: (token: string, staffId: string, data: { displayName?: string; aclPermissions?: string[]; gymIds?: string[] }) =>
    request<any>(`/owner/staff/${encodeURIComponent(staffId)}`, { method: 'PUT', body: JSON.stringify(data) }, token),
  /** Owner only: removes the staff account. A second call answers 404 staff_not_found. */
  ownerRemoveStaff: (token: string, staffId: string) =>
    request<{ ok: boolean }>(`/owner/staff/${encodeURIComponent(staffId)}/remove`, { method: 'POST' }, token),
  /** Unlinks the trainer from all of the owner's gyms; the trainer's own profile stays. */
  ownerRemoveTrainer: (token: string, trainerId: string) =>
    request<{ ok: boolean }>(`/owner/trainers/${encodeURIComponent(trainerId)}/remove`, { method: 'POST' }, token),
  ownerTrainers: (token: string, gymId?: string) =>
    request<TrainerProfile[]>(`/owner/trainers${gymId ? `?gymId=${encodeURIComponent(gymId)}` : ''}`, {}, token),
  ownerPendingTrainers: (token: string) => request<TrainerProfile[]>('/owner/trainers/pending', {}, token),
  ownerDecideTrainer: (token: string, trainerId: string, gymId: string, decision: 'approve' | 'reject') =>
    request<TrainerProfile>(`/owner/trainers/${trainerId}/decision`, { method: 'POST', body: JSON.stringify({ gymId, decision }) }, token),

  // ─── Trainer role ───
  trainerProfile: (token: string) => request<TrainerProfile>('/trainer/me', {}, token),
  trainerUpdateProfile: (token: string, data: Partial<TrainerProfile>) =>
    request<TrainerProfile>('/trainer/me', { method: 'PUT', body: JSON.stringify(data) }, token),
  trainerMyBookings: (token: string) => request<TrainerBooking[]>('/trainer/bookings', {}, token),
  trainerCompleteBooking: (token: string, id: string) =>
    request<TrainerBooking>(`/trainer/bookings/${id}/complete`, { method: 'POST' }, token),

  // ─── Member role ───
  memberMe: (token: string) => request<MemberMeResponse>('/me', {}, token),
  memberProfile: (token: string, data: Partial<MemberProfile>) =>
    request<{ user: MemberSummary }>('/me/profile', { method: 'POST', body: JSON.stringify(data) }, token),
  memberCheckins: (token: string) => request<CheckIn[]>('/me/checkins', {}, token),
  memberBookings: (token: string) => request<TrainerBooking[]>('/me/trainer-bookings', {}, token),
  memberCreateBooking: (token: string, data: { trainerId: string; gymId: string; date: string; slot: string }) =>
    request<{ booking: TrainerBooking; trainer: TrainerProfile }>('/me/trainer-bookings', { method: 'POST', body: JSON.stringify(data) }, token),
  memberMyPayments: (token: string) => request<PaymentRequest[]>('/me/payments', {}, token),
  memberSubscribe: (token: string, data: { tier: string; type?: string; homeGymId?: string }) =>
    request<{ subscription: any; paymentRequest: PaymentRequest | null }>('/me/subscribe', { method: 'POST', body: JSON.stringify(data) }, token),
  memberQr: (token: string) => request<{ token: string; expiresAt: string }>('/me/qr', {}, token),

  // ─── Public ───
  publicGyms: () => request<Gym[]>('/gyms'),
  publicTrainers: (q?: string, specialty?: string) => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (specialty) qs.set('specialty', specialty);
    const s = qs.toString();
    return request<TrainerProfile[]>(`/trainers${s ? '?' + s : ''}`);
  },
  publicPasses: () => request<any[]>('/passes'),

  // ─── App photos (admin, 'brand_media' scope; every route 404 feature_disabled while HERO_IMAGES_CMS is off) ───
  adminHeroImages: (token: string) => request<HeroImagesState>('/admin/hero-images', {}, token),
  /**
   * Uploads the ORIGINAL photo file (no browser resize or re-encode; the server cleans it and makes
   * the app sizes). Uses XHR for upload progress; `signal` aborts it.
   */
  uploadHeroImage: (
    token: string,
    file: File,
    fields: HeroImageUploadFields,
    opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  ): Promise<{ image: HeroImage }> => new Promise((resolve, reject) => {
    const form = new FormData();
    // Text fields first, the file last, so the server has every field before it reads the file.
    form.append('source', fields.source);
    form.append('photographer', fields.photographer);
    form.append('licence', fields.licence);
    if (fields.licenceRef) form.append('licenceRef', fields.licenceRef);
    form.append('people', fields.people);
    if (fields.consentRef) form.append('consentRef', fields.consentRef);
    form.append('rightsConfirmed', fields.rightsConfirmed ? 'true' : 'false');
    form.append('noFacesConfirmed', fields.noFacesConfirmed ? 'true' : 'false');
    form.append('file', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}/admin/hero-images`);
    xhr.setRequestHeader('authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-fitflex-client', IDENTITY_V2_CLIENT);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      let body: unknown = null;
      try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { body = null; }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as { image: HeroImage });
      if (xhr.status === 401 && _onUnauthorized) _onUnauthorized();
      reject(new ApiError(xhr.status, body));
    };
    xhr.onerror = () => reject(new TypeError('network_error'));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    if (opts.signal) {
      if (opts.signal.aborted) { xhr.abort(); return; }
      opts.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(form);
  }),
  /** A private (cleaned) photo, fetched with the session token: drafts have no public address. */
  heroImagePreview: async (token: string, id: string, width?: HeroPreviewWidth, signal?: AbortSignal): Promise<Blob> => {
    const res = await fetch(`${BASE}/admin/hero-images/${encodeURIComponent(id)}/preview${qs({ w: width })}`, {
      headers: { authorization: `Bearer ${token}`, 'x-fitflex-client': IDENTITY_V2_CLIENT },
      cache: 'no-store',
      signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      if (res.status === 401 && _onUnauthorized) _onUnauthorized();
      throw new ApiError(res.status, body);
    }
    return res.blob();
  },
  updateHeroImage: (token: string, id: string, body: HeroImagePatch) =>
    request<{ image: HeroImage; inLiveSnapshot?: boolean }>(
      `/admin/hero-images/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  /** Fast takedown: re-publishes the live snapshot without this photo. Drafts are untouched (the next publish brings it back). */
  unpublishHeroImage: (token: string, id: string, note?: string) =>
    request<{ publication: HeroPublication; removedFromSlots: string[]; rollbackBlockedBefore?: number }>(`/admin/hero-images/${encodeURIComponent(id)}/unpublish`, { method: 'POST', body: JSON.stringify(note ? { note } : {}) }, token),
  /** Sets a slot's DRAFT photos in order ([] = the app's built-in photo). Nothing changes in the apps until publish. */
  setHeroSlot: (token: string, slotId: string, imageIds: string[]) =>
    request<{ slot: { id: string; draft: string[] } }>(
      `/admin/hero-slots/${encodeURIComponent(slotId)}`, { method: 'PUT', body: JSON.stringify({ imageIds }) }, token),
  publishHeroSlots: (token: string, note?: string) =>
    request<{ publication: HeroPublication }>('/admin/hero-slots/publish', { method: 'POST', body: JSON.stringify(note ? { note } : {}) }, token),
  rollbackHeroSlots: (token: string, publicationId: number) =>
    request<{ publication: HeroPublication }>('/admin/hero-slots/rollback', { method: 'POST', body: JSON.stringify({ publicationId }) }, token),
  /** Public, no sign-in: the published app photos. An empty `slots` means "use the built-in photos". */
  appHeroImages: async (signal?: AbortSignal): Promise<HeroManifest> => {
    // No custom headers: a plain GET needs no CORS preflight and stays cacheable.
    const res = await fetch(`${BASE}/app/hero-images`, { signal });
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
    return res.json() as Promise<HeroManifest>;
  },

  /**
   * Uploads a single file (image) to the Zebra storage service via the
   * backend's multipart proxy (`POST /storage`). Returns the persisted URL
   * to store in place of a base64 data URL.
   */
  uploadFile: async (token: string, file: Blob, filename: string): Promise<UploadedFile> => {
    const form = new FormData();
    form.append('file', file, filename);
    const res = await fetch(`${BASE}/storage/upload`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body);
    // `url`/`thumbnailUrl` from the backend are root-relative to the API
    // server (e.g. `/storage/<cid>/<filename>`), not the portal's own
    // origin — resolve them against the API base so <img src> works from
    // the portal domain.
    return { ...body, url: `${BASE}${body.url}`, thumbnailUrl: `${BASE}${body.thumbnailUrl}` } as UploadedFile;
  },

  // ─── Events S2: public options, organizer self-service, partner KYC self-service, admin moderation (spec §14) ───
  /** Public, no auth; answers with the server flag off too (`discovery: false`). */
  eventsOptions: () => request<EventsOptions>('/events/options'),

  /** 404 `no_organizer` when this person has none; 404 `feature_disabled` with the server flag off. */
  organizerMe: (token: string) => request<OrganizerMe>('/organizer/me', {}, token),
  /** Creates the organizer (draft), its owner staff row and the KYC case. Auth-touching (rule 6, D3). */
  createOrganizer: (token: string, body: { name: string; timezone: string; contactPhone: string; contactEmail?: string }) =>
    request<{ organizer: OrganizerMe['organizer']; kycCaseId: string; personaId: string }>('/me/organizer', { method: 'POST', body: JSON.stringify(body) }, token),
  organizerSummary: (token: string) => request<OrganizerSummary>('/organizer/summary', {}, token),
  organizerEvents: (token: string, query: { status?: string; type?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<OrganizerEventRow>>(`/organizer/events${qs(query)}`, {}, token),
  createOrganizerEvent: (token: string, body: { title: string }) =>
    request<{ id: string; version: number }>('/organizer/events', { method: 'POST', body: JSON.stringify(body) }, token),
  organizerEvent: (token: string, id: string) => request<EventDocument>(`/organizer/events/${encodeURIComponent(id)}`, {}, token),
  patchOrganizerEvent: (token: string, id: string, body: EventPatch) =>
    request<{ version: number; updatedAt: string; material: boolean }>(`/organizer/events/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
  /** submit · withdraw · cancel {reason, note{en,sw}} · complete · archive → { status }. */
  organizerEventAction: (token: string, id: string, action: EventOrganizerAction, body?: { reason?: string; note?: Bilingual }) =>
    request<{ status: EventStatus }>(`/organizer/events/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: JSON.stringify(body ?? {}) }, token),
  /** A new draft with the same details; every date moves with the start. No `startsAt`: the next free week, same day and time. */
  copyOrganizerEvent: (token: string, id: string, body: { startsAt?: string } = {}) =>
    request<{ id: string; version: number; startsAt: string | null }>(`/organizer/events/${encodeURIComponent(id)}/copy`, { method: 'POST', body: JSON.stringify(body) }, token),
  deleteOrganizerEvent: (token: string, id: string) => request<null>(`/organizer/events/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),
  organizerEventChanges: (token: string, id: string, cursor?: string | null) =>
    request<EventsPage<EventChange>>(`/organizer/events/${encodeURIComponent(id)}/changes${qs({ cursor })}`, {}, token),
  organizerStaff: (token: string) => request<{ items: OrganizerStaffRow[] }>('/organizer/staff', {}, token),
  /** Phone or email only (no userId): 400 `invalid_contact` otherwise. */
  inviteOrganizerStaff: (token: string, body: { email?: string; phone?: string; role: OrganizerRole }) =>
    request<{ invitation: OrganizerStaffRow }>('/organizer/staff', { method: 'POST', body: JSON.stringify(body) }, token),
  changeOrganizerStaffRole: (token: string, id: string, role: OrganizerRole) =>
    request<OrganizerStaffRow>(`/organizer/staff/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ role }) }, token),
  removeOrganizerStaff: (token: string, id: string) => request<null>(`/organizer/staff/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),

  // Partner KYC self-service (existing functions/partner-kyc.mjs routes; the organizer onboarding checklist sits on them).
  myKyc: (token: string) => request<MyKyc>('/me/kyc', {}, token),
  myKycBusiness: (token: string, body: Record<string, unknown>) => request<MyKyc>('/me/kyc/business', { method: 'PUT', body: JSON.stringify(body) }, token),
  myKycPerson: (token: string, role: string, body: Record<string, unknown>) =>
    request<MyKyc>(`/me/kyc/people/${encodeURIComponent(role)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  /** multipart/form-data, field "file" (PDF, JPEG, PNG or WebP, up to 10 MB). */
  myKycUploadDocument: async (token: string, requirementKey: string, file: File): Promise<MyKyc> => {
    const form = new FormData();
    form.append('file', file, file.name);
    const res = await fetch(`${BASE}/me/kyc/documents/${encodeURIComponent(requirementKey)}/file`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-fitflex-client': IDENTITY_V2_CLIENT }, body: form,
    });
    const body = await res.json().catch(() => null);
    if (res.status === 401) notifyUnauthorized();
    if (!res.ok) throw new ApiError(res.status, body);
    return body as MyKyc;
  },
  myKycAddSettlementAccount: (token: string, body: { method: 'bank' | 'mobile_money'; provider: string; accountName: string; accountNumber: string; branch?: string }) =>
    // Answers the new account only ({ account }), not the whole record: read /me/kyc again afterwards.
    request<{ account: KycSettlementAccount }>('/me/kyc/settlement-accounts', { method: 'POST', body: JSON.stringify(body) }, token),
  /** A document's details (the file is attached separately). Fields left out keep their stored value. */
  myKycDocumentDetails: (token: string, requirementKey: string, body: { docType?: string; documentNumber?: string | null; issuer?: string | null; issuedOn?: string | null; expiresOn?: string | null }) =>
    request<MyKyc>(`/me/kyc/documents/${encodeURIComponent(requirementKey)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  /** Removes a payout account that has not been verified yet. */
  myKycRemoveSettlementAccount: (token: string, accountId: string) =>
    // Answers { ok: true }, not the whole record: read /me/kyc again afterwards.
    request<{ ok: boolean }>(`/me/kyc/settlement-accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' }, token),
  myKycAgreements: (token: string, lang: 'en' | 'sw') => request<{ agreements: MyKycAgreement[] }>(`/me/kyc/agreements${qs({ lang })}`, {}, token),
  myKycAcceptAgreement: (token: string, body: { agreementType: string; version: string }) =>
    request<MyKyc>('/me/kyc/agreements', { method: 'POST', body: JSON.stringify(body) }, token),
  /** 409 `kyc_incomplete { missing }` until the checklist is ready. */
  myKycSubmit: (token: string) => request<MyKyc>('/me/kyc/submit', { method: 'POST' }, token),
  myKycWithdraw: (token: string) => request<MyKyc>('/me/kyc/withdraw', { method: 'POST' }, token),

  // Admin, scope `events`.
  adminEvents: (token: string, query: { status?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<AdminEventRow>>(`/admin/events${qs(query)}`, {}, token),
  adminEventsSummary: (token: string) => request<{ submitted: number }>('/admin/events/summary', {}, token),
  adminEvent: (token: string, id: string) => request<AdminEventDetail>(`/admin/events/${encodeURIComponent(id)}`, {}, token),
  adminEventDecision: (token: string, id: string, body: { decision: 'approve' | 'reject'; reason?: string; note?: string }) =>
    request<{ status: EventStatus }>(`/admin/events/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminEventAction: (token: string, id: string, action: 'cancel' | 'archive' | 'complete', body?: { reason?: string; note?: Bilingual }) =>
    request<{ status: EventStatus }>(`/admin/events/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: JSON.stringify(body ?? {}) }, token),
  adminEventAudit: (token: string, id: string) => request<EventsPage<EventAuditRow>>(`/admin/events/${encodeURIComponent(id)}/audit`, {}, token),
  adminEventsAudit: (token: string, query: { action?: string; cursor?: string | null } = {}) =>
    request<EventsPage<EventAuditRow>>(`/admin/events/audit${qs(query)}`, {}, token),

  // ─── Events S3 (spec events-s3-registration-and-orders §3.10, §3.13; D18, D19) ───
  /** Public discovery (S2 §14.1): the corporate event picker lists open events. */
  publicEvents: (query: { moreTypes?: 1; availability?: string; q?: string; cursor?: string | null; limit?: number } = {}, token?: string) =>
    request<EventsPage<EventSummary>>(`/events${qs(query)}`, {}, token),
  publicEvent: (idOrSlug: string, token?: string) => request<PublicEventDetail>(`/events/${encodeURIComponent(idOrSlug)}`, {}, token),
  /** Dry run of a corporate roster (§3.10): nothing is written. */
  validateEventRoster: (token: string, orgId: string, body: { eventId: string; rows?: Array<Partial<EventParticipantInput>>; rawText?: string }) =>
    request<EventRosterValidation>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/roster/validate`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** Places the corporate order (§3.10). `Idempotency-Key` is required by the server (400 `idempotency_key_required`). */
  createCorporateEventOrder: (token: string, orgId: string, body: CorporateEventOrderBody, idempotencyKey: string) =>
    request<CorporateEventOrderCreated>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  corporateEventOrders: (token: string, orgId: string, query: { status?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<CorporateEventOrderRow>>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders${qs(query)}`, {}, token),
  corporateEventOrder: (token: string, orgId: string, orderId: string) =>
    request<CorporateEventOrderDetail>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/${encodeURIComponent(orderId)}`, {}, token),
  /** `expectedRefundTzs` (S4 §3.12.2) is required for a paid order: only an equality check against a fresh evaluation. */
  cancelCorporateEventOrder: (token: string, orgId: string, orderId: string, reason: string, expectedRefundTzs?: number) =>
    request<{ order?: EventOrder; registrations?: EventOrderRegistration[]; requested?: boolean }>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST', body: JSON.stringify(expectedRefundTzs == null ? { reason } : { reason, expectedRefundTzs }) }, token),
  // Organizer reads (roles per §3.13; masked per status by the server).
  organizerEventRegistrations: (token: string, id: string, query: { status?: string; categoryId?: string; q?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<EventRegistrationRow>>(`/organizer/events/${encodeURIComponent(id)}/registrations${qs(query)}`, {}, token),
  organizerEventRegistrationsSummary: (token: string, id: string) =>
    request<EventRegistrationsSummary>(`/organizer/events/${encodeURIComponent(id)}/registrations/summary`, {}, token),
  organizerEventOrders: (token: string, id: string, query: { status?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<EventOrderRow>>(`/organizer/events/${encodeURIComponent(id)}/orders${qs(query)}`, {}, token),
  // Admin, scope `events`: full names.
  adminEventOrders: (token: string, id: string, query: { status?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<EventOrderRow>>(`/admin/events/${encodeURIComponent(id)}/orders${qs(query)}`, {}, token),
  adminEventOrder: (token: string, id: string, orderId: string) =>
    request<AdminEventOrderDetail>(`/admin/events/${encodeURIComponent(id)}/orders/${encodeURIComponent(orderId)}`, {}, token),
  adminEventRegistrations: (token: string, id: string, query: { status?: string; categoryId?: string; q?: string; cursor?: string | null; limit?: number } = {}) =>
    request<EventsPage<EventRegistrationRow>>(`/admin/events/${encodeURIComponent(id)}/registrations${qs(query)}`, {}, token),
  /** §3.8: releases an unpaid order with reason `admin`; the note goes to the audit row `events.order_cancelled`. */
  adminCancelEventOrder: (token: string, id: string, orderId: string, note: string, refundMode?: AdminCancelRefundMode) =>
    request<{ order: EventOrder; registrations: EventOrderRegistration[] }>(`/admin/events/${encodeURIComponent(id)}/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST', body: JSON.stringify(refundMode ? { note, refundMode } : { note }) }, token),

  // ─── Events S4 (spec events-s4-payments-and-tickets §3.4-§3.14) ───
  /** Approve (amountTzs = what actually arrived, mandatory for event payments, §3.7.3) or reject (reasonCode, §3.7.5). */
  decideEventPayment: (token: string, id: string, body:
    { decision: 'approve'; amountTzs: number; reference?: string; note?: string } | { decision: 'reject'; reasonCode: EventRejectCode; memberNote?: string; memberNoteSw?: string; note?: string }) =>
    request<EventPaymentDecision & Partial<PaymentRequest>>(`/admin/payment-requests/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** §3.7.8: re-applies an approved payment whose order was not confirmed (scope payments); idempotent. */
  repairEventPayment: (token: string, eventId: string, orderId: string) =>
    request<unknown>(`/admin/events/${encodeURIComponent(eventId)}/orders/${encodeURIComponent(orderId)}/repair-payment`, { method: 'POST', body: JSON.stringify({}) }, token),
  /** §3.12.5: a refund for an approved payment whose order could not be honoured. */
  raiseEventPaymentRefund: (token: string, body: { eventPaymentId: string; amountTzs?: number; note: string }) =>
    request<{ refund: Refund }>('/admin/refunds', { method: 'POST', body: JSON.stringify({ ...body, reasonCode: 'payment_error' }) }, token),
  /** §3.12.3 preview for the admin dialog (NOT IN THE SPEC as an admin route: the member-style preview, 404 = no amounts shown). */
  adminEventOrderCancelPreview: (token: string, eventId: string, orderId: string) =>
    request<AdminOrderCancelPreview>(`/admin/events/${encodeURIComponent(eventId)}/orders/${encodeURIComponent(orderId)}/cancel-preview`, {}, token),
  adminEventCancelPreview: (token: string, eventId: string) => request<EventCancelImpact>(`/admin/events/${encodeURIComponent(eventId)}/cancel-preview`, {}, token),
  adminCancelEvent: (token: string, eventId: string, body: AdminEventCancelBody) =>
    request<AdminEventCancelResult>(`/admin/events/${encodeURIComponent(eventId)}/cancel`, { method: 'POST', body: JSON.stringify(body) }, token),
  adminEventRefundBatch: (token: string, eventId: string, body: { note?: string; expectedRefundableTzs?: number }) =>
    request<EventRefundBatchResult>(`/admin/events/${encodeURIComponent(eventId)}/refund-batch`, { method: 'POST', body: JSON.stringify(body) }, token),
  /** §3.12.4 helpers: approve every requested refund of a batch (equality checks), record payouts row by row. */
  approveRefundBatch: (token: string, body: { batchId: string; expectedTotalTzs: number; expectedCount: number }) =>
    request<RefundBatchDecisionResult>('/admin/refunds/batch-decision', { method: 'POST', body: JSON.stringify({ ...body, decision: 'approve' }) }, token),
  recordRefundBatchPaid: (token: string, body: { batchId: string; items: Array<{ refundId: string; paymentReference: string; paidTo?: string }> }) =>
    request<Record<string, unknown>>('/admin/refunds/batch-paid', { method: 'POST', body: JSON.stringify(body) }, token),
  /** §3.14, roles finance | owner | admin. */
  organizerEventFinance: (token: string, id: string) => request<EventFinance>(`/organizer/events/${encodeURIComponent(id)}/finance`, {}, token),

  // ─── Events S5 (spec events-s5-venue-api-and-webhooks §4, §5, §7) ───
  /** §4.1: read-only. A scan outcome is a 200; 400 `not_event_ticket` / `invalid_payload`. */
  verifyEventTicket: (token: string, eventId: string, body: { payload: string; collectionPointId?: string }) =>
    request<KitVerifyResult>(`/organizer/events/${encodeURIComponent(eventId)}/tickets/verify`, { method: 'POST', body: JSON.stringify(body), cache: 'no-store' }, token),
  /** §4.2: `Idempotency-Key` required (8 to 100 chars). */
  collectEventKit: (token: string, eventId: string, body: KitCollectBody, idempotencyKey: string) =>
    request<{ collection: { id: string; status: string; collectedAt: string; collectionPointId: string | null }; card: KitCard }>(
      `/organizer/events/${encodeURIComponent(eventId)}/kit-collections`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  correctEventKit: (token: string, eventId: string, collectionId: string, body: { action: 'void' | 'recollect'; reason: string }, idempotencyKey: string) =>
    request<Record<string, unknown>>(`/organizer/events/${encodeURIComponent(eventId)}/kit-collections/${encodeURIComponent(collectionId)}/corrections`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  eventKitCollections: (token: string, eventId: string, query: { cursor?: string | null; limit?: number; status?: string; collectionPointId?: string } = {}) =>
    request<{ items: KitCollectionRow[]; nextCursor: string | null }>(`/organizer/events/${encodeURIComponent(eventId)}/kit-collections${qs(query)}`, {}, token),
  eventKitSummary: (token: string, eventId: string) => request<KitSummary>(`/organizer/events/${encodeURIComponent(eventId)}/kit/summary`, {}, token),
  eventKitLookup: (token: string, eventId: string, q: string) =>
    request<{ items: KitLookupItem[] }>(`/organizer/events/${encodeURIComponent(eventId)}/kit/lookup${qs({ q })}`, {}, token),
  eventBibs: (token: string, eventId: string, query: { cursor?: string | null; limit?: number; categoryId?: string; filter?: string; q?: string } = {}) =>
    request<BibList>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments${qs(query)}`, {}, token),
  assignEventBib: (token: string, eventId: string, body: { registrationId: string; bibNumber: string; reason?: string; replace?: boolean }, idempotencyKey: string) =>
    request<Record<string, unknown>>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  releaseEventBib: (token: string, eventId: string, assignmentId: string, reason: string, idempotencyKey: string) =>
    request<Record<string, unknown>>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments/${encodeURIComponent(assignmentId)}/release`, { method: 'POST', body: JSON.stringify({ reason }), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  previewEventBibsBulk: (token: string, eventId: string, body: BibBulkBody) =>
    request<BibBulkPreview>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments/bulk/preview`, { method: 'POST', body: JSON.stringify(body) }, token),
  applyEventBibsBulk: (token: string, eventId: string, body: BibBulkBody & { previewHash: string }, idempotencyKey: string) =>
    request<Record<string, unknown>>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments/bulk`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  previewEventBibsImport: (token: string, eventId: string, csv: string) =>
    request<BibImportPreview>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments/import/preview`, { method: 'POST', body: JSON.stringify({ csv }) }, token),
  applyEventBibsImport: (token: string, eventId: string, body: { csv: string; previewHash: string }, idempotencyKey: string) =>
    request<Record<string, unknown>>(`/organizer/events/${encodeURIComponent(eventId)}/bib-assignments/import`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  /** §4.5: an authenticated fetch -> Blob (a plain link cannot carry the bearer). 429 `rate_limited { retryAfterSeconds }`. */
  exportEventRegistrations: async (token: string, eventId: string): Promise<Blob> => {
    const res = await fetch(`${BASE}/organizer/events/${encodeURIComponent(eventId)}/exports/registrations.csv`, { headers: { authorization: `Bearer ${token}`, 'x-fitflex-client': IDENTITY_V2_CLIENT }, cache: 'no-store' });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      if (res.status === 401) notifyUnauthorized();
      throw new ApiError(res.status, body);
    }
    return res.blob();
  },
  /** §3.1: a FitFlex admin with scope `events`, published events; `reason` is 10 to 300 chars. */
  adminSetPayoutSchedule: (token: string, eventId: string, body: { payoutSchedule: PayoutSchedule; reason: string }) =>
    request<unknown>(`/admin/events/${encodeURIComponent(eventId)}/payout-schedule`, { method: 'POST', body: JSON.stringify(body) }, token),

  // §5.1 API clients (owner/admin). The list/detail envelopes are not spelled out in the spec; see the PR.
  apiClients: (token: string) => request<{ items: ApiClientRow[]; max?: number; accessEnabled?: boolean }>('/organizer/api-clients', {}, token),
  apiClient: (token: string, id: string) => request<ApiClientDetail>(`/organizer/api-clients/${encodeURIComponent(id)}`, {}, token),
  createApiClient: (token: string, body: { name: string; environment: 'live' | 'sandbox'; scopes: string[]; eventIds?: string[]; expiresInDays?: number }) =>
    request<{ client: ApiClientRow; clientSecret: string }>('/organizer/api-clients', { method: 'POST', body: JSON.stringify(body) }, token),
  rotateApiClient: (token: string, id: string, graceHours: 0 | 24 | 72) =>
    request<{ client: ApiClientRow; clientSecret: string }>(`/organizer/api-clients/${encodeURIComponent(id)}/rotate`, { method: 'POST', body: JSON.stringify({ graceHours }) }, token),
  revokeApiClient: (token: string, id: string, reason?: string) =>
    request<unknown>(`/organizer/api-clients/${encodeURIComponent(id)}/revoke`, { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }, token),

  // §7.2 webhook endpoints (owner/admin) and §7.5 delivery log.
  webhookEndpoints: (token: string) => request<{ items: WebhookEndpointRow[]; max?: number; types?: string[]; available?: boolean }>('/organizer/webhook-endpoints', {}, token),
  /** `{ endpoint, attempts }`: the endpoint with its last 10 attempts (verification and test sends included). */
  webhookEndpoint: (token: string, id: string) => request<{ endpoint: WebhookEndpointRow; attempts: WebhookAttempt[] }>(`/organizer/webhook-endpoints/${encodeURIComponent(id)}`, {}, token),
  /** Runs the handshake now: `{ ok, host, reason? }`. */
  verifyWebhookEndpoint: (token: string, id: string) => request<{ ok: boolean; host: string; reason?: string }>(`/organizer/webhook-endpoints/${encodeURIComponent(id)}/verify`, { method: 'POST', body: JSON.stringify({}) }, token),
  createWebhookEndpoint: (token: string, body: { url: string; events: string[]; eventIds?: string[]; description?: string }) =>
    request<{ endpoint: WebhookEndpointRow; signingSecret: string }>('/organizer/webhook-endpoints', { method: 'POST', body: JSON.stringify(body) }, token),
  rotateWebhookSecret: (token: string, id: string, graceHours: 0 | 24 | 72) =>
    request<{ endpoint?: WebhookEndpointRow; signingSecret: string }>(`/organizer/webhook-endpoints/${encodeURIComponent(id)}/rotate-secret`, { method: 'POST', body: JSON.stringify({ graceHours }) }, token),
  testWebhookEndpoint: (token: string, id: string) =>
    request<WebhookTestResult>(`/organizer/webhook-endpoints/${encodeURIComponent(id)}/test`, { method: 'POST', body: JSON.stringify({}) }, token),
  setWebhookEndpointState: (token: string, id: string, action: 'disable' | 'enable') =>
    request<unknown>(`/organizer/webhook-endpoints/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: JSON.stringify({}) }, token),
  webhookDeliveries: (token: string, query: { endpointId?: string; status?: string; eventId?: string; cursor?: string | null } = {}) =>
    request<{ items: WebhookDeliveryRow[]; nextCursor: string | null }>(`/organizer/webhook-deliveries${qs(query)}`, {}, token),
  /** `{ delivery, attempts, payload, manualRetriesLeft }`. */
  webhookDelivery: (token: string, id: string) => request<WebhookDeliveryDetail>(`/organizer/webhook-deliveries/${encodeURIComponent(id)}`, {}, token),
  retryWebhookDelivery: (token: string, id: string) =>
    request<{ alreadyQueued?: boolean }>(`/organizer/webhook-deliveries/${encodeURIComponent(id)}/retry`, { method: 'POST', body: JSON.stringify({}) }, token),
  integrationsHealth: (token: string) => request<IntegrationsHealth>('/organizer/integrations/health', {}, token),
  // Corporate payment (§3.4.3, §3.5): `Idempotency-Key` is required.
  submitCorporateEventPayment: (token: string, orgId: string, orderId: string, body: CorporateEventPaymentBody, idempotencyKey: string) =>
    request<{ payment: EventPaymentView; order: { id: string; status: EventOrderStatus; holdExpiresAt: string | null }; replayed?: boolean }>(
      `/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/${encodeURIComponent(orderId)}/payment`, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }, token),
  corporateEventPaymentStatus: (token: string, orgId: string, orderId: string) =>
    request<EventPaymentStatus>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/${encodeURIComponent(orderId)}/payment-status`, {}, token),
  /** NOT IN THE SPEC as a route (§3.12.2 names only the corporate cancel twin): the corporate twin of the member preview. */
  corporateEventCancelPreview: (token: string, orgId: string, orderId: string) =>
    request<EventCancelPreview>(`/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/${encodeURIComponent(orderId)}/cancel-preview`, {}, token),
  /** §3.10 resend: a new link; the old one stops working. */
  resendCorporateClaimInvitation: (token: string, orgId: string, orderId: string, registrationId: string) =>
    request<{ sent: boolean; channel: 'sms' | 'email' | null; nextAllowedAt?: string | null }>(
      `/b2b/organizations/${encodeURIComponent(orgId)}/event-orders/${encodeURIComponent(orderId)}/claim-invitations`, { method: 'POST', body: JSON.stringify({ registrationId }) }, token),
};

// ─── App photos (design spec photo-hero-screens §36–§37; backend functions#216) ───
export type HeroPeople = 'none' | 'hands_backs' | 'unclear_faces';
export type HeroImageStatus = 'draft' | 'published' | 'retired';
export type HeroPreviewWidth = 240 | 480 | 960;
export type HeroLuminance = { mean: number; maxPatch: number };

export interface HeroImage {
  id: string;
  sourceId: string;
  status: HeroImageStatus;
  width: number;
  height: number;
  /** Each -1..1 (Flutter Alignment). */
  focal: { x: number; y: number };
  focalX: number;
  focalY: number;
  variants: Record<string, unknown> | null;
  /** Not a scalar: per text zone. Use `brightWarning` for the badge. */
  textZoneLuminance: { vertical: HeroLuminance; horizontal: HeroLuminance } | null;
  /** vertical = phone layouts (bottom 55%), horizontal = the desktop panel (left 50%). */
  brightWarning: { vertical: boolean; horizontal: boolean };
  source: string;
  photographer: string;
  licence: string;
  licenceRef: string | null;
  people: HeroPeople;
  consentRef: string | null;
  rightsConfirmedBy: string;
  rightsConfirmedByName: string | null;
  rightsConfirmedAt: string;
  noFacesConfirmedBy: string;
  noFacesConfirmedByName: string | null;
  noFacesConfirmedAt: string;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  /** Root-relative and authenticated: fetch with the token, never put it in an <img>. */
  previewUrl: string;
  /** Public copies exist on storage (a failed publish can make them without the photo ever going live). */
  hasPublicFiles?: boolean;
  /** In the current live snapshot (GET /admin/hero-images only; null elsewhere). `status: 'published'` = has been live. */
  live?: boolean | null;
  /** Publication id of this photo's latest unpublish; older snapshots holding it can't be put back. */
  unpublishedInPublication?: number | null;
}

export interface HeroSlot {
  id: string;
  area: string;
  surface: 'mobile' | 'portal';
  variant: 'full' | 'compact' | 'footer' | 'panel' | string;
  aspectHint: number;
  maxImages: number;
  /** Image ids, in order. */
  draft: string[];
  published: string[];
  brightWarning: boolean;
}

export interface HeroPublication {
  id: number;
  publishedBy: string;
  publishedByName?: string | null;
  publishedAt: string;
  note: string | null;
  rolledBackFrom: number | null;
  /** slotId → image ids. */
  slots: Record<string, string[]>;
}

export interface HeroImagesState {
  areas: string[];
  images: HeroImage[];
  slots: HeroSlot[];
  /** The last 20, newest first. */
  publications: HeroPublication[];
}

export interface HeroImageUploadFields {
  source: string;
  photographer: string;
  licence: string;
  licenceRef?: string;
  people: HeroPeople;
  consentRef?: string;
  rightsConfirmed: boolean;
  noFacesConfirmed: boolean;
}

export type HeroImagePatch = Partial<{
  focal: { x: number; y: number };
  source: string;
  photographer: string;
  licence: string;
  licenceRef: string | null;
  people: HeroPeople;
  consentRef: string | null;
  status: 'retired';
  /** Required again whenever source, photographer, licence, licenceRef, people or consentRef change. */
  rightsConfirmed: boolean;
  noFacesConfirmed: boolean;
}>;

export interface HeroManifestEntry {
  id: string;
  sourceId: string;
  url: string;
  url1x: string;
  urlWide: string;
  urlAvif: string | null;
  width: number;
  height: number;
  bytes: number;
  focal: { x: number; y: number };
}
export interface HeroManifest {
  version: number;
  publishedAt?: string;
  slots: Record<string, HeroManifestEntry[]>;
}

/**
 * A published app photo's address. The server sends root-relative `/storage/<cid>/<file>`; anything
 * else (absolute, protocol-relative, other paths) is refused so the portal only ever loads FitFlex's files.
 */
export function heroAssetUrl(path: string | null | undefined): string | null {
  // No percent-escapes (so no %2e / %2f smuggling), no "..", and no "." segment.
  const m = typeof path === 'string' ? /^\/storage\/([A-Za-z0-9._~-]+)\/([A-Za-z0-9._~-]+)$/.exec(path) : null;
  if (!m || [m[1], m[2]].some(seg => seg === '.' || seg.includes('..'))) return null;
  return `${BASE}${path}`;
}

export interface UploadedFile {
  cid: string | null;
  filename: string | null;
  url: string;
  thumbnailCid: string | null;
  thumbnailFilename: string | null;
  thumbnailUrl: string;
}

export interface PortalUser {
  id: string;
  email: string | null;
  displayName: string | null;
  userType: string;
  accountStatus: 'active' | 'suspended';
  portalUser: boolean;
  aclPermissions: string[];
  createdAt?: string;
  isEnvAdmin?: boolean;
  /** Still has the start password an admin set; asked to choose their own at the next sign-in. */
  passwordChangeRequired?: boolean;
}

export interface DashboardResponse {
  gym: { id: string; name: string; tier: string; perVisitRate: number };
  gyms?: Array<{ id: string; name: string; tier: string; perVisitRate: number }>;
  todayCount: number;
  monthVisits: number;
  periodStart?: string;
  periodEnd?: string;
  memberType?: 'all' | 'direct' | 'fitflex';
  periodVisits?: number;
  periodMembers?: number;
  directVisits?: number;
  directMembers?: number;
  fitflexVisits?: number;
  fitflexMembers?: number;
  /** Custom gym pass visits (not voided) and the distinct members behind them; absent while the server flag is off. */
  passVisits?: number;
  passMembers?: number;
  overall?: {
    gymCount: number;
    totalVisits: number;
    uniqueMembers: number;
    directVisits: number;
    directMembers: number;
    fitflexVisits: number;
    fitflexMembers: number;
    passVisits?: number;
    passMembers?: number;
  };
  gymSummaries?: Array<{
    gymId: string;
    gymName: string;
    tier: string;
    totalVisits: number;
    uniqueMembers: number;
    directVisits: number;
    directMembers: number;
    fitflexVisits: number;
    fitflexMembers: number;
    passVisits?: number;
    passMembers?: number;
  }>;
  /** What FitFlex pays the gym. Null for staff without the payments permission. */
  settlement?: {
    rates: { dailyTzs: number; weeklyTzs: number; monthlyTzs: number } | null;
    latest: OwnerStatement | null;
    awaitingPaymentTzs: number;
    lastPaid: { periodStartDate: string; payableTzs: number; paidAt: string | null } | null;
  } | null;
}

export interface CheckIn {
  id: string;
  memberId: string;
  memberPublicId?: string;
  /** The visitor's name (when the gym's server shows names) and username. */
  displayName?: string | null;
  username?: string | null;
  memberPhone: string | null;
  memberEmail?: string | null;
  timestamp: string;
  passTier: string | null;
  visitNumberInCycle: number | null;
  gymTier: string;
  /** Custom gym pass behind the visit (functions#365). Absent while the server flag is off; null for any other visit. */
  pass?: { name: string; category: string } | null;
}

export interface CheckInResult {
  ok: boolean;
  failure?: string;
  /** Some refusals (not_your_gym, operator_not_assigned_to_gym, member_not_found) use `error`. */
  error?: string;
  checkin?: CheckIn;
  visitNumberInCycle?: number;
  /** True when the member already checked in at this gym today: the existing visit is returned, no new one is used. */
  idempotent?: boolean;
  /** GYM_CUSTOM_PASSES: the custom pass the visit was made with (name, category and dates only), null for any other visit; absent while the server flag is off. */
  pass?: { name: string | null; category: string | null; expiresAt: string | null; daysLeft: number | null; status: string } | null;
  /** PASS_ALL_GYMS: what the member's pass has left at each gym level (also with visits_exhausted, beside the level of this gym). */
  passVisits?: PassVisits;
  passLevel?: string | null;
}

export interface Gym {
  id: string;
  name: string;
  tier: string;
  location: string;
  perVisitRate: number;
  ratePerDay?: number;
  ratePerWeek?: number;
  ratePerMonth?: number;
  /** The gym sells only its own passes, not its day, week and month plans. Absent on a server without the choice. */
  ownPassesOnly?: boolean;
  commissionRate: number;
  status: string;
  accessMode?: 'free_online' | 'paid_visit';
  venueType?: 'physical';
  coordinates?: { lat: number | null; lng: number | null };
  /** Only present on the full record (GET /gyms/:id or ?full=true) — absent from the slimmed admin list. */
  images?: string[];
  /** Small WebP previews, parallel to `images` (same index = same photo). Only present on the full record. */
  thumbnails?: string[];
  /** Single pre-generated thumbnail for list rows — present on the slimmed admin list response. */
  thumbnail?: string | null;
  amenities?: string[];
  equipment?: string[];
  verified?: boolean;
  homepageVisible?: boolean;
  homepagePriority?: number;
  /** Trainer passes the owner sells — only trainers (and admins) see them. */
  trainerPass?: TrainerPassConfig;
  /** Admin gym rows only (GET /admin/gyms): the named payout owner (stored even while GYM_PAYOUT_OWNER is off). */
  payoutOwnerId?: string | null;
  /** Admin gym rows only: every owner account of this gym, by name. */
  owners?: GymOwnerSummary[];
  /** Admin gym rows only: who would be paid now, under the current switch. */
  payoutOwner?: GymPayoutOwnerState;
}

/** One owner account of a gym, as the payout-owner endpoints list it. */
export interface GymOwnerSummary {
  id: string;
  displayName: string | null;
  email: string | null;
}

export type GymPayoutOwnerSource = 'named' | 'only_owner' | 'first_owner';
export type GymPayoutOwnerReason = 'payout_owner_required' | 'no_owner_account';

/**
 * Who a gym's payouts go to now. mode 'first_owner': GYM_PAYOUT_OWNER is off and the
 * first owner account found is paid (ownerId null). mode 'named': the switch is on.
 */
export interface GymPayoutOwnerState {
  mode: 'named' | 'first_owner';
  ownerId: string | null;
  source: GymPayoutOwnerSource | null;
  reason: GymPayoutOwnerReason | null;
}

/** GET / PUT /admin/gyms/:id/payout-owner. */
export interface GymPayoutOwnerView {
  gymId: string;
  payoutOwnerId: string | null;
  owners: GymOwnerSummary[];
  payoutOwner: GymPayoutOwnerState;
}

export type TrainerPassPeriod = 'daily' | 'weekly' | 'monthly';

/**
 * Gym trainer passes: any of daily/weekly/monthly, each with its own fee in
 * TZS. `feeTzs`/`period` mirror the first option for older app builds.
 */
export interface TrainerPassConfig {
  enabled: boolean;
  options?: Partial<Record<TrainerPassPeriod, number>>;
  feeTzs?: number;
  period?: TrainerPassPeriod;
}

/** Trainer social profiles, stored as bare handles. */
export interface TrainerSocialLinks {
  instagram?: string;
  facebook?: string;
  twitter?: string;
}

export interface GymVisitRecord {
  gymId: string;
  gymName: string;
  memberId: string;
  memberName?: string;
  memberEmail?: string;
  date: string;
  billingType: 'day' | 'week' | 'month';
  rate: number;
}

export interface GymUsageSummary {
  gymId: string;
  gymName: string;
  location: string;
  totalVisits: number;
  uniqueMembers: number;
  dayVisits: number;
  weekVisits: number;
  monthVisits: number;
  totalOwed: number;
  totalPaid: number;
  balance: number;
}

export interface BookKeepingEntry {
  id: string;
  date: string;
  type: 'income' | 'expense';
  category: string;
  description: string;
  amount: number;
  reference?: string;
  gymId?: string;
  memberId?: string;
}

export interface SubscriptionTierConfig {
  key: string;
  label: string;
  monthlyPrice: number;
  /** -1 = unlimited; a whole number above zero = visits a month. Null (not set): the tier isn't sold and holders can't check in. */
  visits: number | null;
  gymAccess: string;
  /** PASS_ALL_GYMS: the pass opens every gym level, out of this total, at most so many visits a month and so many at Luxury. FitFlex staff only. */
  allGyms?: { budget: number | null; maxVisits: number | null; maxLuxury?: number | null } | null;
}

export interface PayoutBandConfig {
  key: string;
  label: string;
  minVisits: number;
  maxVisits: number;
  payoutTiming: 'daily' | 'weekly' | 'biweekly' | 'monthly';
  commissionPct: number;
}

export interface PlatformSettings {
  id: string;
  subscriptionTiers: SubscriptionTierConfig[];
  payoutBands: PayoutBandConfig[];
  paymentPeriodDays: number;
  payoutModel: 'commission' | 'discounted_rate';
  currency: string;
  /** The Lipa Namba members pay by hand until AzamPay is live (server flag LIPA_NAMBA_PAYMENTS); null or absent when none is saved. */
  manualPayment?: LipaNambaSettings | null;
  updatedAt: string;
}

/** `qr` is the text of the Lipa Namba's own QR. */
export interface LipaNambaSettings { lipaNamba: string; accountName: string; network?: string | null; qr?: string | null }

/** What a member sent after paying the Lipa Namba. `reference` / `amountTzs` are what the server read in it. Only a claim. */
export interface PaymentProof {
  kind: 'sms' | 'receipt' | 'transaction_id';
  smsText: string | null;
  reference: string | null;
  amountTzs: number | null;
  expectedTzs: number;
  amountMatches: boolean | null;
  hasFile: boolean;
  mimeType: string | null;
  fileName: string | null;
  submittedAt: string;
}

export interface PeriodMemberDetail {
  memberId: string;
  memberName: string;
  visitCount: number;
  billingType: string;
  amount: number;
}

export interface PeriodGymBreakdown {
  gymId: string;
  gymName: string;
  location: string;
  totalVisits: number;
  uniqueMembers: number;
  totalOwed: number;
  totalPaid: number;
  balance: number;
  members: PeriodMemberDetail[];
  invoice: Invoice | null;
}

export interface PeriodDistribution {
  periodStart: string;
  periodEnd: string;
  periodDays: number;
  gyms: PeriodGymBreakdown[];
  totalOwed: number;
  totalPaid: number;
  balance: number;
}

export interface Invoice {
  id: string;
  gymId: string;
  gymName: string;
  ownerId: string | null;
  ownerName: string | null;
  amount: number;
  status: 'unpaid' | 'paid';
  note: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  receiptUrl: string | null;
  paymentReference: string | null;
  createdAt: string;
  createdBy: string;
  paidAt: string | null;
}

/** gymPlan: what a gym is owed for its own plans sold in the app (GYM_PLAN_STATEMENTS). */
export type PayoutKind = 'trainer' | 'vendor' | 'gymPlan';
const PAYOUT_PATH: Record<PayoutKind, string> = { trainer: '/admin/trainer-settlements', vendor: '/admin/vendor-settlements', gymPlan: '/admin/gym-plan-statements' };
/** A gym that owes more than it earned: no statement is made for it and the debt waits. netTzs is below zero. */
export interface CarriedDebt { gym: { id: string; name: string | null }; netTzs: number }
export type PartnerSettlementAction = 'submit' | 'reject' | 'approve' | 'hold' | 'release' | 'payable' | 'pay' | 'void-request' | 'void-request/cancel' | 'void';

/** A trainer's or vendor's weekly payout statement. */
export interface PartnerSettlement {
  id: string;
  periodStartDate: string;
  periodEndDate: string;
  commissionTzs: number;
  finalNetTzs: number;
  status: GymSettlementStatus;
  submittedBy: string | null;
  holdReason: string | null;
  rejectReason: string | null;
  voidReason: string | null;
  /** Someone has asked for this statement to be voided; a different person has to confirm. */
  voidRequestedBy?: string | null;
  voidRequestedAt?: string | null;
  voidRequestReason?: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  destinationSnapshot: { method?: string | null; provider?: string | null; accountName?: string | null; accountLast4?: string | null } | null;
  // Trainer statements.
  trainer?: { id: string; displayName: string | null; fullName?: string | null; nickname?: string | null; userId: string | null } | null;
  sessionCount?: number;
  listTzs?: number;
  // Vendor statements.
  vendor?: { id: string; businessName: string | null } | null;
  orderCount?: number;
  salesTzs?: number;
  // Statements of a gym's own plan sales.
  gym?: { id: string; name: string | null } | null;
  saleCount?: number;
  soldTzs?: number;
  refundedTzs?: number;
}

export interface PartnerSettlementLine {
  id: string;
  commissionTzs: number;
  payoutTzs: number;
  voided: boolean;
  // A trainer's session.
  bookingId?: string;
  memberName?: string | null;
  date?: string;
  slot?: string | null;
  basis?: 'completed' | 'no_show' | 'took_place';
  listPriceTzs?: number;
  memberPaidTzs?: number;
  // A vendor's share of a delivered order.
  orderId?: string;
  deliveredOn?: string;
  itemCount?: number;
  salesTzs?: number;
  // A sale of a gym's own plan. Amounts are below zero where money is taken back.
  kind?: 'sale' | 'part' | 'refund' | 'cancelled' | 'correction';
  part?: number;
  parts?: number;
  soldOn?: string;
  plan?: { kind: 'daily' | 'weekly' | 'monthly' | 'custom' | 'other'; name: string | null; forTrainer: boolean };
  buyer?: string | null;
  soldTzs?: number;
  refundedTzs?: number;
}

export interface PartnerSettlementDetail {
  statement: PartnerSettlement;
  lines: PartnerSettlementLine[];
  /** Whether the partner can be paid right now, and why not. */
  payout: { ok: boolean; reason?: string; until?: string | null; destination?: PartnerSettlement['destinationSnapshot'] };
}

export type RefundStatus = 'requested' | 'approved' | 'paid' | 'rejected';
/** Slice D (functions#343, REFUND_STATEMENT_CLAWBACK): what happened to the gym share of a paid pass refund. */
export type RefundClawbackStatus = 'raised' | 'pending' | 'already_raised' | 'unsettled' | 'nothing_to_claw_back' | 'not_applicable' | 'failed';
export interface RefundClawbackResult {
  status: RefundClawbackStatus;
  raised?: unknown[]; existing?: unknown[]; pending?: unknown[]; skipped?: unknown[]; held?: unknown[];
  error?: string;
}
export interface RefundClawbackAdjustment {
  id: string; gymSettlementId: string; sourceSettlementId: string | null; gymId: string; amountTzs: number;
  status: 'proposed' | 'applied' | 'rejected' | 'voided'; reason: string | null; createdBy: string | null; createdAt: string;
  /** True when raising it put the source statement on hold (released again if it is rejected or voided). */
  heldSource?: boolean;
}
export type RefundKind = 'subscription' | 'trainer_booking' | 'shop_order' | 'event_order';
/** Events S4 (spec §3.2, §3.12): what an event refund covers. */
export type EventRefundScope = 'registration' | 'order' | 'event_cancelled' | 'unfulfilled_payment';

/** Money FitFlex owes back to a payer: requested → approved → paid, or rejected. */
export interface Refund {
  id: string;
  memberId: string;
  kind: RefundKind;
  subscriptionId: string | null;
  bookingId: string | null;
  orderId: string | null;
  paymentRequestId: string | null;
  amountTzs: number;
  currency: string;
  reasonCode: string;
  note: string | null;
  status: RefundStatus;
  requestedBy: string | null;
  requestedRole: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  paidTo: string | null;
  createdAt: string;
  member?: { id: string; displayName: string | null; phone: string | null; email: string | null } | null;
  /** MONEY_SECOND_APPROVER on only (absent while it is off). */
  secondApproverRequired?: boolean;
  approvalStage?: RefundApprovalStage | null;
  /** The admin who may not approve it (raised it). */
  approveNotBy?: string | null;
  /** The admin who may not mark it paid (approved it). */
  payNotBy?: string | null;
  /** Display names (functions#206; null for members, policy or unknown; absent on older servers). */
  requestedByName?: string | null;
  decidedByName?: string | null;
  paidByName?: string | null;
  /**
   * Events S4 (spec §6.3): present on `kind = 'event_order'` rows. `policySnapshot` is {preset, percent, deadlineAt, evaluatedAt}
   * (§3.12.2); `payerPhone` and `organizationName` are admin-only fields of the Refunds list.
   */
  event?: { id: string; title: string } | null;
  orderReference?: string | null;
  scope?: EventRefundScope | null;
  batchId?: string | null;
  policySnapshot?: { preset?: string | null; percent?: number | null; deadlineAt?: string | null; evaluatedAt?: string | null } | null;
  payerPhone?: string | null;
  organizationName?: string | null;
  /** The server-built policy sentence for this refund (both languages), when it carries one. */
  policy?: { generated?: { en: string; sw: string } | null } | null;
}

/** A1 second approver: where a payment or refund stands (flag MONEY_SECOND_APPROVER on only). */
export type PaymentApprovalStage = 'awaiting_verification' | 'awaiting_second_approval' | 'change_requested';
export type RefundApprovalStage = 'awaiting_approval' | 'awaiting_payment';
export type PaymentStatusValue = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface PaymentRequest {
  id: string;
  memberId: string;
  /** Null when the request pays for a trainer booking or a shop order instead. */
  subscriptionId: string | null;
  /** Set when the request pays for a group of trainer booking slots. */
  bookingGroupId?: string | null;
  /** Set when the request pays for a marketplace order. */
  orderId?: string | null;
  /** Set when the request pays for a custom gym pass purchase (GYM_CUSTOM_PASSES): one request for the whole sale. */
  passPurchaseId?: string | null;
  plan?: string | null;
  currency?: string | null;
  tier: string | null;
  amountTzs: number;
  status: string;
  provider: string;
  reference: string | null;
  /** Slice A3: the transaction ID the member typed (upper case); null when none. */
  memberReference?: string | null;
  /** Slice A3: the number the member says they paid from (+255… E.164); null when none. */
  payerPhone?: string | null;
  /** What the member sent after paying the Lipa Namba by hand (GET …/:id/proof), and when; null or absent when nothing. */
  proofKind?: PaymentProof['kind'] | null;
  proofAt?: string | null;
  note?: string | null;
  /** The gym a gym-bound request pays for (trainer pass / gym plan). */
  gymId?: string | null;
  gym?: { id: string; name: string } | null;
  requestedAt: string;
  decidedAt: string | null;
  member?: { email?: string | null; phone?: string | null; displayName?: string | null };
  subscription?: {
    tier?: string | null;
    /** 'platform_pass' | 'direct_sub' | 'trainer_pass' | … */
    type?: string | null;
    plan?: string | null;
    status: string;
    renewsAt?: string;
    expiresAt?: string | null;
  } | null;
  /** Columns (null unless used): who checked the money arrived, and a pending change request. */
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  changeRequestedStatus?: PaymentStatusValue | null;
  changeRequestedBy?: string | null;
  changeRequestedAt?: string | null;
  changeRequestReason?: string | null;
  /** MONEY_SECOND_APPROVER on only (absent while it is off). */
  secondApproverRequired?: boolean;
  approvalStage?: PaymentApprovalStage | null;
  /** The admin who may not approve it (verified it). */
  approveNotBy?: string | null;
  /** The admin who may not confirm the requested change (requested it). */
  confirmChangeNotBy?: string | null;
  /**
   * Display names of the admins above (functions#206; null for members, policy or unknown; absent on older servers).
   * Without a name the portal says "another admin", never the raw id.
   */
  verifiedByName?: string | null;
  changeRequestedByName?: string | null;
  /** The admin who decided it (the row column; the list spreads the whole row). */
  decidedBy?: string | null;
  decidedByName?: string | null;
  /** Events S4 (spec §3.7.1): `'EVENT_ORDER'` for an event order; the list adds the `eventOrder` projection. */
  productType?: string | null;
  eventOrderId?: string | null;
  eventOrder?: AdminPaymentEventOrder | null;
}
/** The `eventOrder` projection of a payment-request row (spec §3.7.1; the `?` fields are not in the spec, see the PR). */
export interface AdminPaymentEventOrder {
  orderId: string; reference: string; status: string; eventId: string; eventTitle: string; placesCount: number; holdExpiresAt: string | null;
  totalTzs: number; expectedTzs: number; organizationName: string | null; lateOutcome: 'none' | 'would_rehold' | 'would_refund';
  /** NOT IN THE SPEC: approved request whose order was not updated (spec §6.2 reads `eventOrder.repairable`). */
  repairable?: boolean;
  /** NOT IN THE SPEC: the linked EventPayment status and failureReason, for the "needs attention" row. */
  paymentStatus?: string | null; failureReason?: string | null; refundId?: string | null;
  /** NOT IN THE SPEC: the event's own status, for the "Event cancelled" cell. */
  eventStatus?: string | null;
}

export interface MemberProfile {
  fitnessGoal?: string | null;
  fitnessLevel?: string | null;
  heightCm?: number | null;
  weightKg?: number | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  preferredWorkoutTimes?: string[];
}

export interface MemberSummary {
  id: string;
  email?: string | null;
  phone?: string | null;
  displayName?: string | null;
  photoUrl?: string | null;
  userType: string;
  accountStatus?: 'active' | 'suspended';
  memberProfile?: MemberProfile | null;
  subscription?: { tier?: string | null; status: string; renewsAt: string } | null;
  pendingPayment?: PaymentRequest | null;
  /** The paid plan the account runs on (one still running wins over a later one that ended); status is derived from its dates. Absent on an older server. */
  currentPlan?: { id: string; tier?: string | null; type?: string | null; plan?: string | null; status: string; expiresAt?: string | null } | null;
  /** A paid renewal waiting for the current plan to end. */
  scheduledPlan?: { id: string; tier?: string | null; type?: string | null; plan?: string | null; startsAt?: string | null } | null;
  /** When the account was created (ISO). */
  createdAt?: string | null;
  /** Every open payment request, newest first, labelled by what it buys (FITFLEX_PASS, GYM_SUBSCRIPTION, SHOP_ORDER…). */
  openPayments?: Array<{ id: string; amountTzs: number; tier?: string | null; status: string; requestedAt: string; productType?: string | null }>;
}

export interface RoleApproval {
  id: string;
  email?: string | null;
  displayName?: string | null;
  photoUrl?: string | null;
  userType: 'gym_operator' | 'trainer' | 'vendor';
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected';
  verified?: boolean;
  approvalNote?: string | null;
  createdAt?: string;
}

export interface GymOwner {
  id: string;
  email?: string | null;
  displayName?: string | null;
  photoUrl?: string | null;
  userType: 'gym_operator';
  gymId?: string | null;
  gymIds?: string[];
  gym?: Gym | null;
  gyms?: Gym[];
  accountStatus?: 'active' | 'suspended';
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected';
  /** POST /admin/gym-owners answer only (GYM_PAYOUT_OWNER on): gyms this change left with 2+ owners and no named payout owner. */
  payoutOwnerRequiredGymIds?: string[];
  /** When the account was created (ISO). */
  createdAt?: string | null;
  phone?: string | null;
}

export interface TrainerProfile {
  id: string;
  userId?: string | null;
  email?: string | null;
  /** The name clients see: the nickname when the trainer chose one, otherwise their own name. */
  displayName: string;
  /** The trainer's own name. */
  fullName?: string | null;
  /** The optional name the trainer chose for clients to see. */
  nickname?: string | null;
  photoUrl?: string | null;
  images?: string[];
  imageThumbnails?: string[];
  specialties: string[];
  bio?: string;
  rating?: number;
  reviewCount?: number;
  hourlyRateTzs: number;
  experienceYears?: number;
  gymIds: string[];
  gyms?: Gym[];
  status: 'active' | 'inactive' | 'suspended';
  sessionRateCurrency?: 'TZS' | 'USD';
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected';
  verified?: boolean;
  homepageVisible?: boolean;
  homepagePriority?: number;
  availability?: Array<{ day?: string; date?: string; gymId?: string; gymName?: string; slots: string[] }>;
  socialLinks?: TrainerSocialLinks;
  /** When the trainer profile was created (ISO). */
  createdAt?: string | null;
  phone?: string | null;
  /** As the trainer gave it; shown to clients in the app. */
  gender?: string | null;
}

export interface ShopProduct {
  id: string;
  vendorId: string;
  name: string;
  description?: string | null;
  category?: string | null;
  brand?: string | null;
  priceTzs: number;
  discountPriceTzs?: number | null;
  stock: number;
  images?: string[];
  status: 'active' | 'paused' | 'archived';
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  homepageVisible?: boolean;
  homepagePriority?: number;
  /** Private, stock ledger on only (absent otherwise): what the vendor paid for one. */
  costTzs?: number | null;
  /** Private, stock ledger on only (absent otherwise). */
  reorderLevel?: number | null;
  variants?: ProductVariant[] | unknown;
  /** Shop personalisation (S2), set by the vendor in the app. Absent on older backends. null = everyone. */
  targetGender?: ProductTargetGender | null;
  /** Shop personalisation (S2). Absent on older backends. Empty = all ages. */
  targetAgeBands?: ProductAgeBand[];
}

export type ProductTargetGender = 'women' | 'men';
export type ProductAgeBand = '18_29' | '30_44' | '45_59' | '60_plus';
/** GET /admin/products filters (S2). 'everyone' = untagged gender, 'all' = no age bands. */
export interface AdminProductFilters {
  targetGender?: ProductTargetGender | 'everyone';
  targetAgeBand?: ProductAgeBand | 'all';
}
export const PRODUCT_AGE_BANDS: ProductAgeBand[] = ['18_29', '30_44', '45_59', '60_plus'];

/** A product option ("variant"). Private and effective fields come only with the stock ledger on. */
export interface ProductVariant {
  name: string;
  stock?: number | null;
  costTzs?: number | null;
  reorderLevel?: number | null;
  effectiveCostTzs?: number | null;
  effectiveReorderLevel?: number | null;
}

// ─── Vendor portal (S2) ───

/** GET /vendor/me: who I am in my business. */
export interface VendorMe {
  vendorId: string;
  businessName: string | null;
  userType: 'vendor' | 'vendor_staff';
  vendorRole: string | null;
  permissions: string[];
  approvalStatus: string | null;
  accountStatus: string | null;
  tools: VendorTools;
}

/** The vendor tools switched on (same object as GET /vendor/tools/options). */
export interface VendorTools {
  portal?: boolean;
  stockLedger?: boolean;
  buyerContact?: boolean;
  canSeeCost?: boolean;
  /** Shop banners (SHOP_BANNERS): merch.banners; flash sales (SHOP_FLASH_SALES): merch.flashSales. When absent the
   *  portal asks GET /vendor/shop-banners or GET /vendor/flash-sales once. */
  merch?: { banners?: boolean; flashSales?: boolean };
  /** S5 (VENDOR_DOCUMENTS): share links, PDF, the document view and order invoices. Missing = off. */
  documents?: boolean;
  /** S5 (VENDOR_VAT): tax details, VAT codes and VAT on documents. Missing = off. */
  vat?: boolean;
  /** S5: VAT applies to this vendor's new sales now (registered, verified, certificate standing). */
  vatInForce?: boolean;
  /** S6 (VENDOR_REPORTS): the Reports area. Missing = off. */
  reports?: boolean;
  /** S6: this caller may see commission and payouts (the report App sales after commission). Missing = no. */
  canSeeOrderMoney?: boolean;
  /** S7 (VENDOR_TOOLS + VENDOR_WALKIN_SALES + VENDOR_REFUNDS): make, undo and share refunds on walk-in sales. Missing = off. */
  refunds?: boolean;
  /** Smart import (VENDOR_IMPORT; functions#326): the CSV import area. Missing = off. */
  import?: boolean;
  /** The caps to show before uploading; the server enforces them. */
  importLimits?: { maxBytes?: number; maxRows?: number };
  /** S9 (VENDOR_TOOLS + VENDOR_STOCK_LEDGER + VENDOR_PURCHASES): suppliers, receive stock, payables. Missing = off. */
  purchases?: boolean;
  /** S8 (VENDOR_TOOLS + VENDOR_STOCK_LEDGER + VENDOR_BARCODES): barcodes on products and Enter-to-match in Receive
   *  stock. Shown only when exactly true; missing, false or a failed options load = off. */
  barcodes?: boolean;
  /** Sale extras (VENDOR_TOOLS + VENDOR_SALE_REFERENCE_OPTIONAL; functions#341): a reference is optional on every walk-in
   *  sale payment method and kept for cash. The portal records no sales, so it only reads it. Missing = off. */
  referenceOptional?: boolean;
  /** Sale extras (VENDOR_TOOLS + VENDOR_SALE_CUSTOMER_DETAILS; functions#341): the app's customer section on a sale.
   *  The portal records no sales; it shows a stored customer type whatever this says. Missing = off. */
  saleCustomerDetails?: boolean;
  [tool: string]: unknown;
}

export interface VendorProduct extends ShopProduct {
  variants?: ProductVariant[];
  /** Free text, not unique (S1). S8 matches it exactly on Enter in Receive stock (B-9). */
  sku?: string | null;
  /** S8 (tools.barcodes on): the product's codes, whole-product codes first; variant null = the whole product.
   *  Absent while the tool is off. Private shop data: never on /shop/*. */
  barcodes?: Array<{ code: string; variant: string | null }>;
  /** SHOP_FLASH_SALES: present while an approved sale of this product is scheduled or live (price and discount locked). */
  priceLock?: { saleId: string; startsAt: string; endsAt: string; effectiveStatus?: string } | null;
}

/** S8: one code in a product save. variant left out = the whole product. Never put inside a variant object. */
export interface BarcodeInput { code: string; variant?: string }

/** GET /vendor/products/lookup?code= (S8 §2.4). matches: [] (none), 1 (barcode) or 1–10 (SKU, by name). */
export interface ProductLookupMatch {
  productId: string;
  name: string;
  /** The code's variant; null for a whole-product code or a SKU match. */
  variant: string | null;
  /** Only when variant is null and the product's variants keep stock. */
  variants: Array<{ name: string; stock: number | null }> | null;
  priceTzs: number | null;
  discountPriceTzs: number | null;
  stock: number;
  status: 'active' | 'paused' | 'archived';
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  sku: string | null;
  matchedBy: 'barcode' | 'sku';
}
export interface ProductLookupResult { code: string; codeKey: string; matches: ProductLookupMatch[] }

export interface LowStockRow { productId: string; name: string; variant: string | null; stock: number; reorderLevel: number }

export type StockReason = 'count' | 'restock' | 'returned' | 'found' | 'damaged' | 'expired' | 'lost' | 'other';

export interface StockAdjustmentInput {
  variant?: string;
  reason: StockReason;
  quantity: number;
  expectedStock?: number;
  direction?: 'in' | 'out';
  note?: string;
  clientRef: string;
}

/** A product's stock as the stock endpoints return it (no private fields). */
export interface ProductStock { id: string; stock: number; variants: Array<{ name: string; stock: number | null }> }

export interface StockMovement {
  id: string;
  productId: string;
  variant: string | null;
  reason: string;
  kind?: string;
  delta: number;
  stockBefore: number | null;
  stockAfter: number | null;
  note: string | null;
  actor: { id: string; name: string | null } | null;
  orderId?: string | null;
  document: { type: string; id: string; number: string | null; shortRef?: string | null } | null;
  createdAt: string;
}

export interface StockMovementPage {
  productId: string;
  variant: string | null;
  openingStock: number;
  closingStock: number;
  rows: StockMovement[];
  nextCursor: string | null;
}

/** A marketplace order as its vendor sees it (server allowlist; own lines and own status only). */
export interface VendorOrder {
  id: string;
  shortRef: string;
  createdAt: string | null;
  /** This vendor's own fulfilment status. */
  status: string;
  /** The combined, customer-facing status. */
  orderStatus: string;
  nextStatuses: string[];
  /** GYM_PARCELS: the gym, not the seller, says when it has the parcel and when the buyer has collected it. Absent otherwise. */
  gymConfirms?: boolean;
  /** GYM_PARCELS: no gym has agreed to take it yet, so it must not be sent. Absent otherwise. */
  gymWaiting?: boolean;
  timeline: Array<{ status: string; at: string | null; reason?: string }>;
  items: Array<{ productId: string | null; name: string | null; variant: string | null; qty: number; priceTzs: number; image: string | null; commissionTzs?: number | null; vendorPayoutTzs?: number | null }>;
  totalTzs: number;
  paymentStatus: string | null;
  paymentMethod: string | null;
  deliveryMethod: string | null;
  note: string | null;
  pickupGymId: string | null;
  pickupGym: { id: string; name: string | null } | null;
  /** customerLinked (S4, being added on the backend): the buyer is an app customer of mine whose profile can open. */
  /** forgotten (S4, being added on the backend): the buyer deleted their FitFlex account — show "Deleted member". */
  buyer: { customerId: string | null; customerLinked?: boolean; forgotten?: boolean; displayName: string | null; phone?: string | null; contactVisibleUntil?: string | null };
  deliveryAddress?: string | null;
}

/** GET /vendor/sales query. from/to are EAT days (YYYY-MM-DD, inclusive, on soldAt). */
export interface VendorSalesQuery {
  from?: string;
  to?: string;
  status?: 'completed' | 'voided' | 'all';
  createdBy?: 'me';
  /** S4: cash | credit (pay later) | all. */
  kind?: 'cash' | 'credit';
  /** S4: one customer's sales; only for callers who also hold `customers`. */
  customerId?: string;
  limit?: number;
  cursor?: string | null;
}
export type VendorSalePerson = { id: string; name: string | null } | null;
/** A row of GET /vendor/sales. */
export interface VendorSaleRow {
  id: string;
  number: string;
  soldAt: string;
  recordedAt: string;
  status: 'completed' | 'voided';
  totalTzs: number;
  itemCount: number;
  methods: string[];
  createdBy: VendorSalePerson;
  /** A line was sold at another price than the shop's. (#214 always sends it; the UI still copes if absent.) */
  hasOverride: boolean;
  /** Line discounts + sale discount. */
  discountTzs: number;
  /** recordedAt − soldAt > 5 min (the UI falls back to comparing them if absent). */
  lateRecorded: boolean;
  /** S4: cash | credit (pay later). Older servers omit these four. */
  kind?: 'cash' | 'credit';
  /** Still owed now; 0 for cash. */
  balanceTzs?: number;
  dueDate?: string | null;
  /** Never contact details. forgotten (being added on the backend): the app buyer deleted their account. */
  customer?: { id: string; name: string | null; forgotten?: boolean } | null;
  /** S7: Σ active refunds, and none | partial | full. Older servers omit them. */
  refundedTzs?: number;
  refundState?: VendorRefundState;
  /** S7 (functions#321): taken off the pay-later balance by active refunds (list and customer-profile rows). */
  balanceReducedTzs?: number;
  /** Sale extras (functions#341): what kind of customer this purchase was; null or absent (older servers) = not set. */
  customerType?: VendorSaleCustomerType | null;
}
/** Completed sales over the whole from/to/createdBy range (not the page, not the status filter); cash net of change. */
export interface VendorSaleSummary {
  count: number;
  totalTzs: number;
  voidedCount: number;
  byMethod: Array<{ method: string; amountTzs: number }>;
  /** Completed: line + sale discounts. (#214 always sends these three; the UI hides a tile if one is absent.) */
  discountTzs: number;
  /** Completed sales with a changed price. */
  overrideCount: number;
  /** All sales in the range (voided too) recorded > 5 min after soldAt. */
  lateCount: number;
  /** S4, only for callers who also hold `customers`: what completed pay-later sales left owing at the counter (byMethod + payLaterTzs = totalTzs). */
  payLaterTzs?: number;
  /** S4, only for callers who also hold `customers`: completed pay-later sales in the range, still owed now. */
  owedTzs?: number;
  /** S7: refunds made in the range (by refund date); refundTzs = refunds − undos in the range; netTzs = totalTzs − refundTzs. */
  refundCount?: number;
  refundTzs?: number;
  netTzs?: number;
  /** S7: money paid back (paidOutTzs) by method; byMethod stays money received. */
  refundsByMethod?: Array<{ method: string; amountTzs: number }>;
}
export interface VendorSalePage { sales: VendorSaleRow[]; nextCursor: string | null; summary?: VendorSaleSummary | null }
/** A walk-in sale (GET /vendor/sales/:id, POST …/void). Never carries cost. */
export interface VendorSale {
  id: string;
  number: string;
  status: 'completed' | 'voided';
  /** cash, or credit = pay later (S4). */
  kind: 'cash' | 'credit';
  soldAt: string;
  recordedAt: string;
  /** Σ qty × unitPriceTzs, before discounts. */
  subtotalTzs: number;
  /** Σ line discounts. */
  lineDiscountTzs: number;
  /** Whole-sale discount, after line discounts. */
  discountTzs: number;
  totalTzs: number;
  paidTzs: number;
  changeTzs: number;
  note: string | null;
  createdBy: VendorSalePerson;
  voidedBy: VendorSalePerson;
  voidedAt: string | null;
  voidReason: string | null;
  /** recordedAt − soldAt > 5 min (the UI falls back to comparing them if absent). */
  lateRecorded: boolean;
  lines: Array<{
    /** The sale line id (refunds name lines by it). */
    id?: string;
    productId?: string | null;
    nameSnapshot: string;
    variant: string | null;
    qty: number;
    listPriceTzs: number;
    unitPriceTzs: number;
    priceChanged: boolean;
    priceChangedBy: VendorSalePerson;
    discountTzs: number;
    lineTotalTzs: number;
    /** S5: VAT inside the line (stored, half-up per line). */
    vatTzs?: number;
    vatCode?: string | null;
    /** S7: lineTotalTzs − its share of the sale discount (what the customer paid for it), and the active refund counters. */
    lineNetTzs?: number;
    refundedQty?: number;
    refundableQty?: number;
    refundedTzs?: number;
    /** S7 (functions#318 round 3): VAT already given back by active refunds; older answers omit it. */
    refundedVatTzs?: number;
  }>;
  payments: Array<{ method: string; amountTzs: number; reference: string | null }>;
  /** S7 (returned whatever the flags): Σ active refunds; Σ lineNet − refundedTzs; totalTzs − refundedTzs. */
  refundedTzs?: number;
  refundableTzs?: number;
  netAfterRefundsTzs?: number;
  refundState?: VendorRefundState;
  /** S7: taken off the pay-later balance by active refunds. */
  balanceReducedTzs?: number;
  /** S7: every refund of the sale, active and undone, oldest first. */
  refunds?: Array<{ id: string; number: string; status: VendorRefundStatus; refundedAt: string; amountTzs: number }>;
  /** S4 pay later. Older servers omit these. */
  customer?: { id: string; name: string | null; forgotten?: boolean } | null;
  dueDate?: string | null;
  /** Still owed now; 0 for cash. */
  balanceTzs?: number;
  /** Paid at the counter. */
  paidAtSaleTzs?: number;
  /** Customer payments towards this sale; only for callers who also hold `customers`. */
  allocations?: Array<{ paymentId: string; number: string; amountTzs: number; receivedOn: string; voided: boolean }>;
  /** Sale extras (functions#341): what kind of customer this purchase was. Never on the receipt. Null or absent = not set. */
  customerType?: VendorSaleCustomerType | null;
}
/** Sale extras (functions#341): the five customer types a sale may carry. */
export const VENDOR_SALE_CUSTOMER_TYPES = ['new', 'returning', 'walk_in', 'online', 'other'] as const;
export type VendorSaleCustomerType = typeof VENDOR_SALE_CUSTOMER_TYPES[number];

// ─── Vendor refunds on walk-in sales (S7; functions#318) ───
export type VendorRefundState = 'none' | 'partial' | 'full';
export type VendorRefundStatus = 'active' | 'reverted';
/** POST /vendor/sales/:id/refunds. Never amounts. */
export interface VendorRefundInput {
  clientRef: string;
  lines: Array<{ saleLineId: string; qty: number; restock?: boolean }>;
  reason: string;
  method?: string;
  reference?: string;
}
/** A refund (credit note CN-…) as GET /vendor/refunds/:id and the POSTs return it. Never cost. */
export interface VendorRefund {
  id: string;
  number: string;
  status: VendorRefundStatus;
  saleId: string;
  saleNumber: string;
  saleInvoiceNumber: string | null;
  saleKind: 'cash' | 'credit';
  refundedAt: string;
  createdBy: { id: string; name: string | null } | null;
  reason: string;
  method: string | null;
  reference: string | null;
  amountTzs: number;
  balanceReducedTzs: number;
  paidOutTzs: number;
  vatTzs: number;
  vatSummary: Array<{ code: string; ratePct: number | null; netTzs: number; vatTzs: number }>;
  customer: { id: string; name: string | null; forgotten: boolean } | null;
  lines: Array<{ saleLineId: string; productId: string | null; variant: string | null; nameSnapshot: string; qty: number; unitPriceTzs: number; amountTzs: number; vatTzs: number; vatCode: string | null; restock: boolean }>;
  revertedBy: { id: string; name: string | null } | null;
  revertedAt: string | null;
  revertReason: string | null;
}
/** A row of GET /vendor/refunds (newest first). */
export interface VendorRefundRow {
  id: string;
  number: string;
  status: VendorRefundStatus;
  refundedAt: string;
  revertedAt: string | null;
  saleId: string;
  saleNumber: string;
  amountTzs: number;
  paidOutTzs: number;
  balanceReducedTzs: number;
  method: string | null;
  restockedUnits: number;
  createdBy: { id: string; name: string | null } | null;
}

// ─── Vendor customers (S4) ───
export type AgingBucket = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90plus';
export type VendorAging = Record<AgingBucket, number>;
export type VendorCustomerFilter = 'all' | 'owes' | 'overdue' | 'manual' | 'marketplace' | 'archived';
export type VendorCustomerSort = 'name' | 'owed' | 'overdue' | 'recent';
export interface VendorCustomersQuery {
  q?: string;
  filter?: VendorCustomerFilter;
  bucket?: AgingBucket;
  sort?: VendorCustomerSort;
  limit?: number;
  cursor?: string | null;
}
/** Money owed by one customer, EAT days. */
export interface VendorCustomerMoney {
  owedTzs: number;
  /** Balance of sales past their due date. */
  overdueTzs: number;
  oldestDueDate: string | null;
  /** 0 when nothing is overdue. */
  maxDaysOverdue: number;
  aging: VendorAging;
}
/** A row of GET /vendor/customers (caller holds `customers`). */
export interface VendorCustomerRow extends VendorCustomerMoney {
  id: string;
  /** manual = walk-in (the vendor's own record) · marketplace = app buyer. */
  source: 'manual' | 'marketplace';
  name: string | null;
  /** Walk-in customers only (A-02: never for app customers). */
  phone: string | null;
  archived: boolean;
  /** The app buyer deleted their FitFlex account: name is null, show "Deleted member". */
  forgotten: boolean;
  lastPurchaseAt: string | null;
}
export interface VendorCustomerPage { customers: VendorCustomerRow[]; nextCursor: string | null; asOf?: string }
/** A customer record. App customers never carry phone, email, address or a user id (A-02). */
export interface VendorCustomer {
  id: string;
  source: 'manual' | 'marketplace';
  name: string | null;
  forgotten: boolean;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface VendorCustomerOpenSale {
  id: string;
  number: string;
  soldAt: string;
  dueDate: string;
  totalTzs: number;
  balanceTzs: number;
  /** 0 when not yet due. */
  daysOverdue: number;
  overdue: boolean;
}
/** GET /vendor/customers/:id. */
export interface VendorCustomerProfile extends VendorCustomer, VendorCustomerMoney {
  lastPurchaseAt: string | null;
  totals: { shopSalesTzs: number; shopSalesCount: number; appOrdersTzs: number; appOrdersCount: number; lastPurchaseAt: string | null };
  asOf: string;
  /** Oldest due first. */
  openSales: VendorCustomerOpenSale[];
}
export interface VendorCustomerInput { name: string | null; phone: string | null; email: string | null; address: string | null; note: string | null }
export type VendorPhoneDuplicate = { id: string; name: string | null } | null;
/** A paid app order of an app customer (own lines only; never contact details). */
export interface VendorCustomerOrder {
  id: string;
  shortRef: string;
  createdAt: string | null;
  status: string;
  orderStatus: string;
  tab: 'open' | 'delivered' | 'cancelled';
  paymentStatus: string | null;
  totalTzs: number;
  itemCount: number;
}
export interface VendorCustomerPayment {
  id: string;
  /** PMT-000001, continuous per vendor. */
  number: string;
  customerId: string;
  status: 'recorded' | 'voided';
  amountTzs: number;
  method: string;
  reference: string | null;
  /** EAT day. */
  receivedOn: string;
  note: string | null;
  clientRef: string;
  recordedAt: string;
  recordedBy: VendorSalePerson;
  allocations: Array<{ saleId: string; saleNumber: string; amountTzs: number }>;
  voidedAt: string | null;
  voidedBy: VendorSalePerson;
  voidReason: string | null;
}
export interface VendorCustomerPaymentInput {
  clientRef: string;
  amountTzs: number;
  method: string;
  reference?: string;
  receivedOn?: string;
  note?: string;
  /** Manual; omitted → oldest due first. */
  allocations?: Array<{ saleId: string; amountTzs: number }>;
}
export interface VendorAgingRow extends VendorAging {
  customerId: string;
  name: string | null;
  /** Being added on the backend: the app buyer deleted their account ("Deleted member"). */
  forgotten?: boolean;
  source: 'manual' | 'marketplace';
  owedTzs: number;
  overdueTzs: number;
  oldestDueDate: string | null;
  maxDaysOverdue: number;
  openSaleCount: number;
  overdueSaleCount: number;
}
/** GET /vendor/receivables/aging: totals cover every customer who owes, not the bucket filter or the page. */
export interface VendorAgingPage {
  asOf: string;
  totals: VendorAging & { owedTzs: number; overdueTzs: number; customerCount: number; overdueCustomerCount: number; openSaleCount: number; overdueSaleCount: number };
  rows: VendorAgingRow[];
  nextCursor: string | null;
}

export interface VendorPayments { todaySalesTzs: number; pendingSettlementTzs: number; [figure: string]: unknown }

/** A vendor's own payout statement (partner view: no staff ids, `paidTo` instead of the snapshot). */
export interface VendorStatement extends Omit<PartnerSettlement, 'destinationSnapshot' | 'submittedBy'> {
  onHold?: boolean;
  paidTo?: { method: string | null; provider: string | null; accountLast4: string | null } | null;
}

export interface VendorStatementList { statements: VendorStatement[]; payoutReady: boolean; payoutBlockedBy: string | null }

/** POST /auth/pin/login: a session, or a step to finish in the app. */
export interface PinLoginResult {
  token?: string;
  user?: { id: string; userType: string; gymId?: string; email?: string; portalUser?: boolean; aclPermissions?: string[]; displayName?: string | null };
  personas?: PersonaSummary[];
  setupRequired?: boolean;
  startPin?: boolean;
  onboarding?: boolean;
}

export interface AdminProductDraft {
  vendorId: string;
  name: string;
  description?: string;
  category?: string;
  brand?: string;
  priceTzs: number;
  stock: number;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  homepageVisible?: boolean;
  homepagePriority?: number;
}

/** A product's stored marketplace stats, as POST /admin/shop/product-stats/recompute reports them (rating to 2 decimals). */
export interface ProductStats { rating: number; reviewCount: number; soldCount: number }
/**
 * POST /admin/shop/product-stats/recompute (functions#220): a dry run (apply false) or the applied run.
 * Errors: 403 non-admin; 409 recompute_in_progress (another apply running); 400 invalid_apply / invalid_product_ids / too_many_product_ids.
 */
export interface ProductStatsRecompute {
  dryRun: boolean;
  checked: number;
  changed: Array<{ productId: string; name: string; vendorId: string; before: ProductStats; after: ProductStats }>;
  unchanged: number;
  appliedAt?: string;
  runId?: string;
}

export interface VendorSummary {
  id: string;
  displayName?: string | null;
  email?: string | null;
  phone?: string | null;
  userType: 'vendor';
  approvalStatus: 'pending_approval' | 'approved' | 'rejected';
  approvalNote?: string | null;
  accountStatus: 'active' | 'suspended';
  /** The vendor's KYC case status; null if they haven't started. */
  kycStatus?: KycCaseStatus | null;
  /** Existing vendors predate KYC and keep working without it. */
  kycExempt?: boolean;
  /** The marketplace commission FitFlex takes on this vendor's sales (percent). */
  commissionPct?: number;
  productCount: number;
  pendingProductCount: number;
  createdAt?: string;
  vendorProfile?: {
    businessName?: string | null;
    businessCategory?: string | null;
    address?: string | null;
    status?: string | null;
    /** Free text the vendor typed (list or comma text); shown so admins can map it to areas. */
    deliveryRegions?: string[] | string | null;
    /** "Based in": a city or district GeoArea id (docs/shop-near-you-api.md). Absent when not set. */
    cityId?: string | null;
    /** The region the vendor is based in; the server fills it from cityId. */
    regionId?: string | null;
    /** "Delivers to": GeoArea ids of any level; the country id = nationwide; [] = doesn't deliver. */
    deliveryAreaIds?: string[] | null;
    /** Read-only: who set the area fields last. */
    areasSource?: 'vendor' | 'admin' | 'backfill' | null;
  } | null;
}

/** Admin vendor area mapping (PUT /admin/vendors/:id): null clears cityId/regionId, [] clears deliveryAreaIds. */
export type VendorAreasPatch = { cityId?: string | null; regionId?: string | null; deliveryAreaIds?: string[] };

/** Lightweight owner projection (id/displayName/email/gymIds) for pages that only need owner names, e.g. the gyms table's owner column and owner-select dropdown. */
export interface GymOwnerRef {
  id: string;
  displayName?: string | null;
  email?: string | null;
  gymId?: string | null;
  gymIds?: string[];
}

/** Lightweight trainer projection (id/displayName/email/gymIds) for pages that only need trainer names and gym links, e.g. the gyms table's trainer-select dropdown. */
export interface TrainerRef {
  id: string;
  displayName?: string | null;
  fullName?: string | null;
  nickname?: string | null;
  email?: string | null;
  gymIds?: string[];
}

export interface TrainerBooking {
  id: string;
  memberId: string;
  trainerId: string;
  gymId: string;
  date: string;
  slot: string;
  amountTzs: number;
  /** `payment_pending` / `payment_rejected` while its payment is open; `no_show` with TRAINER_SESSION_OUTCOMES on (functions#231). */
  status: 'payment_pending' | 'payment_rejected' | 'confirmed' | 'completed' | 'no_show' | 'cancelled';
  /** What the caller may do now; present only with TRAINER_SESSION_OUTCOMES on (missing = flag off). */
  actions?: { canComplete: boolean; canMarkNoShow: boolean };
  createdAt?: string;
  member?: { email?: string | null; phone?: string | null; displayName?: string | null } | null;
  trainer?: TrainerProfile | null;
  gym?: Gym | null;
}

export interface OwnerEarnings {
  totalPaid: number;
  totalPending: number;
  paidCount: number;
  pendingCount: number;
}

export interface MemberCheckinRecord {
  id: string;
  memberId: string;
  gymId: string;
  timestamp: string;
  method: string;
  subscriptionType: string;
  passTier: string | null;
  visitNumberInCycle: number | null;
  gymTier: string;
  visitConsumed: boolean;
  gym: Gym | null;
}

export interface MemberMeResponse {
  user: MemberSummary;
  subscription: { id: string; type: string; tier: string | null; status: string; renewsAt: string; expiresAt: string } | null;
  pendingPayment: PaymentRequest | null;
  visitsUsed: number;
  visitCap: number | null;
}

// ── Internal analytics ──────────────────────────────────────────────────
/** Share 0–1, or null when there was nothing to measure. */
export type Rate = number | null;
export interface WorkoutTally { due: number; completed: number; skipped: number; missed: number; completionRate: Rate }
export interface CompletionTally { evaluated: number; met: number; completionRate: Rate }
export interface AnalyticsOverview {
  period: { from: string; to: string; days: number };
  generatedAt: string;
  members: number;
  dailyActive: {
    series: { day: string; members: number }[];
    averageDaily: number; activeInPeriod: number; activeLast7Days: number; stickiness: Rate;
  };
  activityLogging: {
    activities: number; membersLogging: number; loggingRate: Rate; perLoggingMember: number | null;
    byOrigin: { device: number; fitflex: number; manual: number };
  };
  workouts: WorkoutTally & { trainerAssigned: WorkoutTally; selfPlanned: WorkoutTally; completedInPeriod: number };
  challenges: {
    running: number; byCreator: Record<string, number>; joinsInPeriod: number; participants: number;
    participationRate: Rate; finishedEntries: number; completionRate: Rate; leaderboardOptInRate: Rate;
  };
  streaks: {
    distributionAtEnd: { from: number; to: number | null; members: number }[];
    onStreakAtStart: number; unbrokenThroughPeriod: number; streakRetention: Rate;
    weeklyRetention: { week: string; active: number; activeNextWeek: number; retention: Rate }[];
  };
  goals: {
    membersWithGoals: number; periodsEvaluated: number; periodsMet: number; completionRate: Rate;
    byType: Record<string, CompletionTally>; byPeriod: Record<string, CompletionTally>;
  };
  trainers: {
    activeConnections: number; trainersWithClients: number; requests: number; accepted: number; declined: number;
    pending: number; acceptanceRate: Rate; clientsSharingData: number; workoutsAssigned: number;
    trainersAssigning: number; assignedCompletionRate: Rate;
  };
  gyms: {
    checkins: number; membersVisiting: number; visitRate: Rate; visitsPerVisitingMember: number | null;
    gymsVisited: number; topGyms: { gymId: string; name: string | null; checkins: number; members: number }[];
    gymChallenges: number; gymChallengeParticipants: number; membersSharingWithGyms: number;
  };
}

// ── Challenge management (admin + HR) ───────────────────────────────────
export type ChallengeScope = 'admin' | 'corporate';
/** Where the challenge and reward routes live: FitFlex admin, a company's HR, or a B2B organisation's own users. */
export type ChallengeApiScope = ChallengeScope | `b2b/organizations/${string}`;
export type ChallengeType = 'steps' | 'distance_km' | 'workouts' | 'active_minutes' | 'consistency' | 'gym_attendance';
export type ChallengeMode = 'individual' | 'teams' | 'gym_vs_gym' | 'department';
export type RewardFunding = 'fitflex' | 'company' | 'partner';
export interface SocialGroup {
  id: string;
  name: string;
  description: string | null;
  ownerType: 'member' | 'trainer' | 'gym' | 'corporate';
  joinPolicy: 'open' | 'approval';
  discoverable: boolean;
  memberCount: number;
  inviteCode?: string;
  pending?: number;
  canManage?: boolean;
}
export interface GroupInput { name: string; description?: string; joinPolicy: 'open' | 'approval'; discoverable: boolean }
export interface GroupMember { id: string; displayName: string | null; role: 'admin' | 'member'; status: 'active' | 'pending' }
export type GroupMemberAction = 'approve' | 'remove' | 'make_admin' | 'make_member';
export type ReviewKind = 'gym' | 'trainer';
export type ReviewStatus = 'published' | 'flagged' | 'hidden';
export type ReviewAction = 'hide' | 'flag' | 'restore';
/** A review as admins see it: full member name and moderation state. */
export interface AdminReview {
  id: string;
  gymId?: string;
  trainerId?: string;
  gymName?: string | null;
  trainerName?: string | null;
  memberId: string;
  memberName: string | null;
  rating: number;
  text: string | null;
  status: ReviewStatus;
  moderatedBy?: string | null;
  moderatedAt?: string | null;
  createdAt: string;
}
/** A published review as the public sees it: first name + initial only. */
export interface PublicReview {
  id: string;
  rating: number;
  text: string | null;
  memberName: string;
  memberPhotoUrl: string | null;
  createdAt: string;
}
export interface ReviewSummary {
  averageRating: number | null;
  reviewCount: number;
  distribution: Record<string, number>;
}
export type SocialReportStatus = 'open' | 'actioned' | 'dismissed';
/** The targets the report queue knows how to show. The last five arrive only when the server's UGC_REPORTS_EXTENDED is on. */
export type SocialReportTargetType = 'user' | 'activity' | 'comment' | 'group' | 'gym_review' | 'trainer_review' | 'product_review' | 'trainer_enquiry' | 'shop_enquiry';
export type SocialReportPartyRole = 'member' | 'trainer' | 'customer' | 'vendor';
export interface SocialReport {
  id: string;
  /** A type this portal does not know yet is still listed (a neutral row), so the union is open. */
  targetType: SocialReportTargetType | (string & {});
  targetId: string;
  reason: string | null;
  status: SocialReportStatus;
  createdAt: string;
  reporter: string | null;
  /** Reviews and threads only (absent on the four original types). The reporter's role; null when the account is gone. */
  reporterRole?: string | null;
  /** Reviews: true when the reporter is the reviewed gym, trainer or vendor (or its staff). null for a thread or a review that is gone. */
  reporterIsSubjectOwner?: boolean | null;
  /** Threads: which side of the conversation reported it. null for a review or a thread that is gone. */
  reporterParty?: SocialReportPartyRole | null;
  /**
   * What was reported; null when it no longer exists. One loose shape for every type:
   * comment { text, author, authorUsername, removed } · user { displayName, username } · group { name, archived } ·
   * activity { owner, type, title } · reviews { text, rating, author, subjectId, subjectName, status } ·
   * trainer_enquiry { status, parties, messages } · shop_enquiry { status, subject, parties, messages } (last 50 messages).
   * A thread's `messages` and `subject` are sent only while its report is open; afterwards the keys are absent.
   */
  target: {
    text?: string | null; author?: string | null; authorUsername?: string | null; removed?: boolean;
    displayName?: string | null; username?: string | null; name?: string; archived?: boolean;
    owner?: string | null; type?: string; title?: string | null;
    rating?: number | null; subjectId?: string | null; subjectName?: string | null; status?: string | null;
    subject?: string | null;
    parties?: { role: SocialReportPartyRole; name: string | null }[];
    messages?: { from: SocialReportPartyRole; text: string | null; at: string | null }[];
  } | null;
}
export type RewardType = 'points' | 'discount' | 'gym_pass' | 'trainer_session' | 'vendor_voucher' | 'corporate_reward' | 'badge' | 'certificate' | 'other';
export type RewardRule = 'finishers' | 'top' | 'team';
export interface RewardItem {
  id: string;
  type: RewardType;
  label: string;
  value: string | null;
  rule: RewardRule;
  topN: number | null;
}
export type RewardItemInput = Omit<RewardItem, 'id'> & { id?: string };
export type RewardStatus = 'pending' | 'approved' | 'issued' | 'rejected';
export interface RewardHistoryEntry { status: RewardStatus; at: string; by: string | null; byName?: string | null; note?: string; reference?: string }
/** One member's earned reward, as a fulfilment queue sees it (never their activity). */
export interface RewardAward {
  id: string;
  challenge: { id: string; name: string | null; endDate: string | null };
  reward: { id: string; type: RewardType; label: string; value: string | null; rule: RewardRule };
  rank: number | null;
  status: RewardStatus;
  earnedAt: string;
  issuedAt: string | null;
  reference: string | null;
  note: string | null;
  member: { id: string; displayName: string | null; department?: string | null };
  funder: string;
  history: RewardHistoryEntry[];
}
export interface RewardQueue { rewards: RewardAward[]; counts: Record<RewardStatus, number> }
export type Eligibility =
  | { kind: 'all' }
  | { kind: 'tiers'; tiers: string[] }
  | { kind: 'departments'; departments: string[] }
  | { kind: 'employees'; employeeIds: string[] };
export interface ChallengeInput {
  name: string;
  description?: string | null;
  type: ChallengeType;
  target: number;
  startDate: string;
  endDate: string;
  rewardItems: RewardItemInput[];
  rewardFunding?: RewardFunding;
  eligibility?: Eligibility;
  mode?: ChallengeMode;
  teams?: string[];
  /** Save without publishing: nobody sees it until it is published. */
  draft?: boolean;
}
export interface ManagedChallenge {
  id: string;
  name: string;
  description?: string | null;
  type: ChallengeType;
  target: number;
  startDate: string;
  endDate: string;
  rewards: string[];
  rewardItems?: RewardItem[] | null;
  rewardFunding?: RewardFunding | null;
  eligibility: Eligibility | null;
  mode?: ChallengeMode;
  /** `paused` takes no new people; those already in carry on. */
  status: 'draft' | 'active' | 'paused' | 'closed' | 'cancelled' | 'archived';
  phase: 'draft' | 'upcoming' | 'active' | 'ended' | 'cancelled';
  participantCount: number;
  teams?: { id: string; name: string }[];
}
export interface ChallengeSummary {
  eligible: number | null;
  joined: number;
  participationRate: Rate;
  /** null (with `resultsHidden`) while too few people take part for results to be shown. */
  completed: number | null;
  completionRate: Rate;
  averageProgress: number | null;
  /** Company challenges: completion and progress are withheld until `minGroupSize` people take part. */
  resultsHidden?: boolean;
}
export interface DepartmentParticipation {
  department: string | null;
  other: boolean;
  eligible: number;
  joined: number;
  participationRate: Rate;
  completed?: number;
  averageProgress?: number;
}
export interface ChallengeParticipation {
  summary: ChallengeSummary;
  byDepartment?: DepartmentParticipation[];
  minGroupSize?: number;
}
export interface ChallengeStandings {
  teams: { rank: number; teamId: string; name: string; members: number; averageCompletion: number }[];
  hiddenTeams: number;
  minTeamSize: number;
  participants: number;
}
export interface CorporateEmployee {
  id: string;
  displayName: string;
  department?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Their FitFlex member account, once linked; benefits only work for a linked employee. */
  userId?: string | null;
  status: string;
  /**
   * A link the member has not accepted yet (fitflex-functions#241); null or absent when none. By email or
   * number (functions#283) it has userId null and carries the contact HR typed instead.
   */
  pendingLink?: B2BMemberRequest | null;
}
/**
 * An add waiting for the member to accept in the app: by user id (fitflex-functions#241) or by email or
 * mobile number (consent slice (a), functions#283). The organisation's view: never who is behind it.
 */
export interface B2BMemberRequest {
  /**
   * null when nothing was stored (an unknown user id or not a member): the answer looks the same on purpose.
   * Always set for a request by email or number (stored whoever is behind the contact).
   */
  id: string | null;
  kind: 'beneficiary' | 'org_user' | 'employee_link';
  /** How the person was named (absent on an older API: by user id). 'invite' requests are never listed to the organisation. */
  source?: 'user_id' | 'contact' | 'invite';
  status: 'pending_member_acceptance' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  organizationId: string | null;
  corporateId: string | null;
  employeeId: string | null;
  /** The user ID the organisation typed; null for a request by email or number until the member accepts. */
  userId: string | null;
  /** By email or number: which, and the value the organisation typed (null otherwise). */
  contactType?: 'email' | 'phone' | null;
  contact?: string | null;
  /** null until the member accepts: the organisation never learns who the id belongs to before that. */
  displayName: string | null;
  role: string | null;
  permissions: string[] | null;
  beneficiaryType: string | null;
  groupName: string | null;
  externalReference: string | null;
  beneficiaryStatus: string | null;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
  reason: string | null;
}
/** B5a: what a company staff write-through adds to a reply (functions#252): the activation PIN, shown once. */
export type CompanyStaffWrite = { pin?: string | null; writtenThrough?: 'corporate_staff' };
/** 202 answer to an add by user id, email or number: nobody is added until the member accepts. */
export type PendingMemberAcceptance = { outcome: 'pending_member_acceptance'; memberRequest: B2BMemberRequest };
/** True when an add answered "request sent" rather than "added" (older backends never do). */
export function isPendingMemberAcceptance(r: unknown): r is PendingMemberAcceptance {
  return !!r && typeof r === 'object' && (r as { outcome?: unknown }).outcome === 'pending_member_acceptance'
    && !!(r as { memberRequest?: unknown }).memberRequest;
}
export interface CorporateAccount {
  id: string;
  companyName: string;
  status: string;
  seatLimit?: number;
  industrySector?: string;
}
export interface Paged<T> {
  items: T[];
  total: number;
  nextCursor: number | null;
}
export type B2BOrganizationStatus = 'pending' | 'active' | 'suspended' | 'inactive';
export interface B2BReference {
  organizationTypes: Record<string, string>;
  organizationStatuses: Record<B2BOrganizationStatus, B2BOrganizationStatus[]>;
  organizationUserRoles: string[];
  organizationUserStatuses: string[];
  permissions: string[];
  beneficiaryTypes: Record<string, string>;
  beneficiaryStatuses: Record<string, string[]>;
  industrySectors: Record<string, string>;
}
export interface B2BOrganization {
  id: string;
  organizationType: string;
  legalName: string;
  tradingName?: string | null;
  industrySector?: string | null;
  registrationNumber?: string | null;
  taxIdentificationNumber?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: Record<string, string> | null;
  status: B2BOrganizationStatus;
  statusReason?: string | null;
  legacyCorporateId?: string | null;
  /** 'corporate' = mapped from a CorporateAccount, which owns `managedFields`. */
  source: 'b2b' | 'corporate';
  managedFields: string[];
  kyc: { supported: boolean; caseId: string | null; status: string | null };
  createdAt?: string;
}
export interface B2BOrganizationUser {
  id: string;
  organizationId: string;
  userId: string;
  role: string;
  permissions: string[];
  status: 'active' | 'suspended' | 'removed';
  source: 'b2b' | 'corporate_hr';
  readOnly: boolean;
  user: { displayName: string | null; email: string | null; userType: string } | null;
}
export interface B2BBeneficiary {
  id: string;
  organizationId: string;
  userId: string | null;
  displayName: string | null;
  externalReference: string | null;
  beneficiaryType: string;
  groupName: string | null;
  status: 'pending' | 'active' | 'suspended' | 'inactive';
  enrolledAt: string | null;
  source: 'b2b' | 'corporate_employee';
  readOnly: boolean;
  // B5a, a company's employee with ORG_ONLY_SPONSORS on: the staff-list status, whether a FitFlex
  // account is linked, and (only for beneficiaries.manage) the contact details.
  employeeStatus?: 'pending' | 'active' | 'suspended' | 'exited';
  linked?: boolean;
  email?: string | null;
  phone?: string | null;
  /** B5a: a link the member has not accepted yet: when and until when, never who (hr/admin only). */
  pendingLink?: { status: string; createdAt: string | null; expiresAt: string | null } | null;
}
export type B2BProgramStatus = 'draft' | 'pending' | 'active' | 'paused' | 'expired' | 'cancelled';
export interface B2BProgramReference {
  programTypes: Record<string, string>;
  programStatuses: Record<B2BProgramStatus, B2BProgramStatus[]>;
  benefitTypes: Record<string, { label: string; fulfilledBy: string; providerKeys: string[] }>;
  benefitStatuses: Record<string, string[]>;
  fundingTypes: Record<string, string>;
  /** Funding each benefit type may have; a per-use benefit is fully sponsored. Absent on an older API. */
  fundingByBenefitType?: Record<string, string[]>;
  usagePeriods: string[];
  eligibilityScopes: string[];
}
export interface B2BEligibility {
  scope: 'all' | 'groups' | 'selected';
  groups: string[];
  beneficiaryIds: string[];
  beneficiaryTypes: string[];
  enrolledOnOrBefore: string | null;
}
export interface B2BProgramInput {
  name: string;
  description?: string | null;
  programType?: string;
  startDate: string;
  endDate?: string | null;
  eligibility?: Partial<B2BEligibility>;
  budgetTzs?: number | null;
  /** Discount on the pass tier's price, basis points. FitFlex admins only. */
  discountBps?: number;
}
export interface B2BProgram extends B2BProgramInput {
  id: string;
  organizationId: string;
  programType: string;
  endDate: string | null;
  eligibility: B2BEligibility;
  status: B2BProgramStatus;
  effectiveStatus: B2BProgramStatus;
  statusReason?: string | null;
  budgetTzs: number | null;
  activatedAt?: string | null;
  createdAt?: string;
}
export interface B2BProviderRules {
  scope: 'all' | 'selected';
  gymIds?: string[];
  gymTiers?: string[];
  trainerIds?: string[];
  vendorIds?: string[];
  productCategories?: string[];
  challengeIds?: string[];
}
export interface B2BBenefitInput {
  name: string;
  description?: string | null;
  benefitType: string;
  fundingType: string;
  sponsorAmountTzs?: number | null;
  sponsorShareBps?: number | null;
  sponsorCapTzs?: number | null;
  beneficiaryAmountTzs?: number | null;
  usageLimit?: number | null;
  usagePeriod: string;
  periodSponsorCapTzs?: number | null;
  eligibility?: { groups: string[]; beneficiaryTypes: string[] } | null;
  providerRules?: B2BProviderRules;
  startDate?: string | null;
  endDate?: string | null;
  terms?: string | null;
  /** Sponsored pass only: the pass tier the member gets. */
  passTier?: string | null;
  /** Sponsored pass only, set by FitFlex: the fee per person per month, instead of the pass price less the programme's discount. */
  fixedFeeTzs?: number | null;
}
export interface B2BBenefit extends B2BBenefitInput {
  id: string;
  programId: string;
  status: 'draft' | 'active' | 'inactive';
  providerRules: B2BProviderRules;
  validity: { startDate: string; endDate: string | null };
  fundingSummary: string;
}
export interface B2BEligibilityRow {
  beneficiary: { id: string; displayName: string | null; userId: string | null; beneficiaryType: string; groupName: string | null; status: string; source: string };
  wouldBeEligible: boolean;
  reason: string | null;
  eligibleToday: boolean;
  todayReason: string | null;
}
export interface B2BUsageMoney { grossTzs: number; sponsorTzs: number; beneficiaryTzs: number }
export interface B2BUsageRow extends B2BUsageMoney { uses: number }
export interface B2BProgramUsage {
  program: { id: string; name: string; status: string; statusReason: string | null };
  budget: { budgetTzs: number | null; spentTzs: number; remainingTzs: number | null };
  totals: B2BUsageRow;
  byStatus: Record<string, number>;
  byBenefit: (B2BUsageRow & { benefitId: string; benefitName: string | null })[];
  byProvider: (B2BUsageRow & { providerType: string; providerId: string; providerName: string | null })[];
  byBeneficiary: (B2BUsageRow & { beneficiaryId: string; beneficiaryName: string | null })[];
}
export interface B2BConsumptionFilters {
  organizationId?: string; programId?: string; benefitId?: string; beneficiaryId?: string; userId?: string;
  providerId?: string; serviceType?: string; status?: string; from?: string; to?: string; limit?: number; cursor?: number | null;
}
export interface B2BConsumption extends B2BUsageMoney {
  id: string;
  organizationId: string; organizationName: string | null;
  programId: string; programName: string | null;
  benefitId: string; benefitName: string | null;
  beneficiaryId: string; beneficiaryName: string | null; userId: string | null;
  sourceType: string; sourceId: string; serviceType: string;
  providerType: string; providerId: string; providerName: string | null;
  consumedAt: string; businessDate: string; quantity: number;
  status: 'pending' | 'approved' | 'rejected' | 'reversed' | 'cancelled';
  rejectionReason: string | null;
  verifiedAt: string | null;
  reversedAt: string | null; reversedBy: string | null; reversalReason: string | null;
  rulesSnapshot: Record<string, unknown> | null;
}
export interface B2BSponsorInvoice {
  id: string;
  number: string;
  organizationId: string;
  programId: string | null;
  period: string;
  kind: 'prepaid' | 'usage' | 'fee' | 'credit_note' | 'debit_note';
  status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'void';
  /** EAT day the invoice falls due; null for a credit. */
  dueDate?: string | null;
  amountPaidTzs?: number;
  /** What is still owed (negative: credit still to apply). */
  outstandingTzs?: number;
  overdue?: boolean;
  relatedInvoiceId?: string | null;
  reason?: string | null;
  createdBy?: string | null;
  /** VAT-inclusive. */
  totalTzs: number;
  vatRateBps: number | null;
  vatTzs: number | null;
  issuedAt: string | null;
  /** Who issued it (FitFlex admin views only). The same person can't record it as paid. */
  issuedBy?: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  voidReason: string | null;
}
export interface B2BSponsorInvoiceLine {
  id: string;
  kind: 'pass' | 'usage' | 'credit';
  description: string;
  beneficiaryId: string | null;
  beneficiaryName: string | null;
  quantity: number;
  amountTzs: number;
}
export interface B2BPassEntitlement {
  id: string;
  beneficiaryId: string;
  beneficiaryName: string | null;
  period: string;
  passTier: string;
  feeTzs: number;
  sponsorTzs: number;
  memberTzs: number;
  status: 'invoiced' | 'scheduled' | 'awaiting_link' | 'awaiting_member' | 'active' | 'void';
}
export interface HrUser {
  id: string;
  displayName: string;
  email: string;
  accountStatus: 'active' | 'suspended';
  createdAt?: string;
}

// ── Communications ──────────────────────────────────────────────────────
export type CommsScope = 'owner' | 'admin';
export type CommsChannel = 'in_app' | 'push' | 'whatsapp' | 'sms';
export type CommsPurpose = 'promotion' | 'renewal' | 'payment' | 'announcement' | 'engagement' | 'general';
export type CommsStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'partially_failed' | 'failed' | 'cancelled';
export type CommsDeepLink = 'message' | 'membership' | 'renewal' | 'payment' | 'gym';
export type CommsLocale = 'en' | 'sw';
export interface CommsText { title: string; body: string; ctaLabel?: string }
/** The main language's text is inline; the other language, if written, is in `translations`. */
export interface CommsContent {
  title: string; body: string; ctaLabel?: string; deepLink?: CommsDeepLink;
  offerName?: string; discount?: string; amountTzs?: number;
  locale?: CommsLocale; translations?: Partial<Record<CommsLocale, CommsText>>;
}
export type CommsTemplateGroup = 'membership' | 'payment' | 'marketing' | 'engagement' | 'general';
export interface CommsTemplate {
  id: string; key: string; system: boolean; gymId: string | null; name: string;
  group: CommsTemplateGroup; purpose: CommsPurpose; category: string; deepLink: CommsDeepLink;
  bodies: Partial<Record<CommsLocale, CommsText>>; variables: string[]; status: string;
  basedOn: string | null; updatedAt: string | null;
  /** Only on a single template (GET …/templates/:id): whether it's approved for WhatsApp. */
  whatsapp?: { ready: boolean; byLocale: Partial<Record<CommsLocale, { ready: boolean; reason?: string }>> };
}
export interface CommsTemplateDraft {
  gymId?: string; name: string; purpose: CommsPurpose; group?: CommsTemplateGroup; deepLink?: CommsDeepLink;
  bodies: Partial<Record<CommsLocale, CommsText>>;
}
export type WhatsAppApproval = 'pending' | 'approved' | 'rejected' | 'paused';
export type WhatsAppCategory = 'utility' | 'marketing' | 'authentication';
export interface WhatsAppStatus {
  /** Never includes credentials — only which environment variables are missing. */
  provider: { name: string; configured: boolean; setup?: { reason: string; wanted: string | null; missing: string[] } };
  enabled: boolean; available: boolean;
  webhook: { path: string; secretSet: boolean };
  members: { withPhone: number; marketingOptedIn: number; optedOut: number };
  templates: Record<WhatsAppApproval, number>;
  last7Days: Record<string, number>;
}
export interface WhatsAppRegistryRow {
  id: string; provider: string; providerTemplateName: string; language: CommsLocale; category: WhatsAppCategory;
  variables: string[]; approvalStatus: WhatsAppApproval; lastSyncedAt: string | null; updatedAt: string | null;
}
export interface WhatsAppExpected {
  templateKey: string; providerTemplateName: string; language: CommsLocale; category: WhatsAppCategory;
  variables: string[]; body: string; registered: { id: string; approvalStatus: WhatsAppApproval } | null;
}
export interface WhatsAppRegistry { provider: string; templates: WhatsAppRegistryRow[]; expected: WhatsAppExpected[] }
export interface CommsTemplateValues { offerName?: string; discount?: string; amountTzs?: number }
export interface CommsTemplatePreview {
  senderName: string; sampleMember: string;
  byLocale: Partial<Record<CommsLocale, {
    in_app: { title: string; body: string; ctaLabel: string | null; deepLink: CommsDeepLink };
    push: { title: string; body: string; truncated: boolean };
  }>>;
  whatsapp: { ready: boolean; byLocale: Partial<Record<CommsLocale, { ready: boolean; reason?: string }>> };
  needsValues: string[];
}
/** Who a FitFlex message goes to; gym messages always go to members. */
/** 'trainers' and 'vendors' are FitFlex (admin) only: a gym sending to them gets 400 invalid_recipients. */
export type CommsRecipients = 'members' | 'trainers' | 'vendors';
export interface CommsAudience { preset?: string | null; filter?: unknown; recipients?: CommsRecipients }
export interface CommsDraft {
  gymId?: string; name?: string; purpose?: CommsPurpose; audience?: CommsAudience;
  content?: CommsContent; channels?: CommsChannel[]; templateId?: string | null;
}
export interface CommsCounts {
  targeted: number; queued: number; skipped: Record<string, number>;
  byChannel: Partial<Record<CommsChannel, { queued: number; skipped: number }>>;
}
export interface CommsCampaign {
  id: string; senderType: 'gym' | 'platform'; gymId: string | null; name: string; purpose: CommsPurpose;
  category: 'transactional' | 'marketing'; status: CommsStatus; audience?: CommsAudience; content?: CommsContent;
  channels: CommsChannel[]; scheduledAt: string | null; sentAt: string | null; createdAt: string;
  counts: CommsCounts | null; title?: string | null; preset?: string | null; recipients?: CommsRecipients; templateId?: string | null;
  /** History: who created it and its delivery numbers from the ledger. */
  createdByName?: string | null; stats?: CommsStats | null;
  template?: { id: string; key: string; name: string; system: boolean } | null;
}
export type CommsMessageStatus = 'queued' | 'sending' | 'sent' | 'delivered' | 'read' | 'clicked' | 'failed' | 'skipped';
export interface CommsTotals { pending: number; sent: number; delivered: number; opened: number; clicked: number; failed: number; skipped: number }
export interface CommsStats {
  targeted?: number; messages: number;
  byChannel: Partial<Record<CommsChannel, Partial<Record<CommsMessageStatus | 'opened', number>>>>;
  totals: CommsTotals;
}
export interface CommsMessage {
  id: string; campaignId: string | null; automationRunId: string | null; campaignName: string | null;
  senderType: 'gym' | 'platform'; gymId: string | null; memberId: string; memberName: string | null;
  channel: CommsChannel; category: 'transactional' | 'marketing'; messageType: CommsPurpose;
  title: string; body: string; locale: string | null; deepLink: string | null;
  status: CommsMessageStatus; skipReason: string | null; failureReason: string | null; failurePermanent: boolean; attempts: number;
  /** Who delivered it and their reference — never credentials. */
  provider: { name: 'inbox' | 'fcm' | 'whatsapp' | 'sms'; messageId: string | null; templateName?: string | null; language?: string | null; devices?: number | null; failedDevices?: number; errors?: string[]; parameters?: string[] };
  createdAt: string | null; sentAt: string | null; deliveredAt: string | null; openedAt: string | null;
  clickedAt: string | null; failedAt: string | null; nextAttemptAt: string | null;
  /** Only on a single message. */
  notificationId?: string | null;
  campaign?: { id: string; name: string; purpose: CommsPurpose; status: CommsStatus } | null;
  template?: { id: string; key: string | null; name: string | null; system: boolean } | null;
}
export type CommsOutcome = 'reached' | 'pending' | 'failed' | 'skipped';
/** Results. A null count means there's no data for it (shown as "—"), never zero. */
export interface CommsResults {
  period?: { from: string; to: string; days?: number };
  attribution: { model: 'last_touch'; clickWindowDays: number; openWindowDays: number };
  members: {
    recipients: number; sent: number; delivered: number | null; failed: number;
    opened: number; clicked: number; ctaCompleted?: number | null; renewed: number; paid: number;
  };
  revenue: { currency: 'TZS'; attributedTzs: number; payments: number };
  channels: Partial<Record<CommsChannel, { messages: number; sent: number; delivered: number | null; opened: number; clicked: number; failed: number; skipped: number; pending: number }>>;
  reasons?: { failed: Record<string, number>; skipped: Record<string, number> };
  conversions?: Array<{ paymentId: string; memberId: string; memberName: string | null; amountTzs: number; paidAt: string | null; via: 'click' | 'open'; touchAt: string | null; renewal: boolean }>;
  sources?: Array<{
    type: 'campaign' | 'automation'; id: string; name: string | null; purpose?: CommsPurpose | null; trigger?: CommsAutomationTrigger | null;
    offsetDays?: number | null; lastSentAt: string | null; recipients: number; sent: number; opened: number; clicked: number; paid: number; attributedTzs: number;
  }>;
}
export type CommsAutomationTrigger = 'membership_activated' | 'membership_expiring' | 'membership_expired' | 'payment_failed' | 'member_inactive';
export interface CommsAutomation {
  id: string; gymId: string; name: string; trigger: CommsAutomationTrigger; offsetDays: number;
  conditions: Record<string, unknown> | null; channels: CommsChannel[];
  /** 'paused' = stopped by the engine; see pausedReason. */
  status: 'enabled' | 'disabled' | 'paused'; pausedReason: string | null;
  template: { id: string; key: string | null; name: string | null; system: boolean; purpose: CommsPurpose | null } | null;
  lastRunAt: string | null; updatedAt: string | null;
  stats?: { fired: number; skipped: number; messages: number; reached: number; failed: number; opened: number };
}
export interface CommsAutomationRun {
  id: string; memberId: string; memberName: string | null; occurrenceKey: string; status: 'queued' | 'skipped';
  context: Record<string, unknown> | null; createdAt: string | null;
  channels: Array<{ id: string; channel: CommsChannel; status: CommsMessageStatus; reason: string | null }>;
}
export interface CommsTimelineItem {
  key: string; campaignId: string | null; automationRunId: string | null; campaignName: string | null;
  memberId: string; memberName: string | null; category: string; messageType: CommsPurpose;
  title: string; body: string; locale: string | null; createdAt: string | null; outcome: CommsOutcome; channels: CommsMessage[];
}
export interface CommsRecipient { memberId: string; memberName: string | null; outcome: CommsOutcome; channels: CommsMessage[] }
export interface CommsHistoryFilters {
  memberId?: string; campaignId?: string; channel?: string; category?: string; messageType?: string;
  status?: string; from?: string; to?: string; search?: string; gymId?: string; cursor?: string; limit?: number;
}
export interface CommsOverview {
  senderType: 'gym' | 'platform'; members: number | null;
  /** FitFlex only: active trainers FitFlex can message. */
  trainers?: number | null;
  /** FitFlex only: people FitFlex can message at vendors (vendor accounts and their admin staff). */
  vendors?: number | null;
  campaigns: Partial<Record<CommsStatus, number>>;
  recent: CommsCampaign[]; channels: Record<CommsChannel, boolean>;
  limits: { largeSendThreshold: number; marketingWeeklyCap: number };
}
export interface CommsCatalog {
  scope: 'gym' | 'platform' | 'trainers' | 'vendors';
  presets: Array<{ key: string; filter: unknown }>;
  fields: Array<{ key: string; type: string; ops: string[]; values?: string[] }>;
  limits?: { maxDepth: number; maxConditions: number };
}
export interface CommsAudiencePreview {
  count: number; category: string;
  channels: Record<CommsChannel, { eligible: number; excluded: Record<string, number> }>;
  sample: Array<{
    id: string; displayName: string | null; status: string;
    /** Vendor audiences only: which shop, and whether this is the vendor account or one of its admin staff. */
    businessName?: string | null; vendorId?: string; vendorRecipient?: 'account' | 'admin_staff';
  }>;
}
export interface CommsPreview {
  category: string; counts: CommsCounts; largeSendThreshold: number;
  example: { memberName: string | null; title: string; body: string; ctaLabel: string | null; deepLink: CommsDeepLink } | null;
  /** `empty_value`: placeholder `variable` is blank for `count` of `of` recipients. */
  warnings: Array<{ code: string; count?: number; channel?: CommsChannel; variable?: string; of?: number }>;
}

// ── Partner KYC / KYB ────────────────────────────────────────────────────
export type KycPartnerType = 'gym_owner' | 'trainer' | 'vendor' | 'corporate' | 'event_organizer';
export type KycCaseStatus = 'draft' | 'submitted' | 'in_review' | 'info_requested' | 'approved' | 'rejected' | 'suspended';
export type KycDecision = 'approve' | 'reject' | 'request_info' | 'suspend' | 'reinstate' | 'reopen';
export type KycItemStatus = 'complete' | 'submitted' | 'missing' | 'incomplete' | 'file_missing' | 'rejected' | 'expired' | 'failed' | 'mismatch';

export interface KycCaseRow {
  id: string;
  partnerType: KycPartnerType;
  subjectId: string;
  partnerName: string | null;
  legalName: string | null;
  status: KycCaseStatus;
  tier: number;
  round: number;
  submittedAt: string | null;
  updatedAt: string;
  createdAt: string;
  /** Uploaded documents waiting for review (e.g. renewals on an approved case). */
  documentsToReview?: number;
}

export interface KycAddress { line1?: string; line2?: string; city?: string; region?: string; country?: string; postalCode?: string }

export interface KycCase {
  id: string;
  partnerType: KycPartnerType;
  userId: string | null;
  corporateId: string | null;
  status: KycCaseStatus;
  tier: number;
  round: number;
  legalName: string | null;
  tradingName: string | null;
  entityType: string | null;
  registrationNumber: string | null;
  registrationAuthority: string | null;
  incorporatedOn: string | null;
  registeredAddress: KycAddress | null;
  businessActivity: string | null;
  tin: string | null;
  submittedAt: string | null;
  reviewerId: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  reasonCode: string | null;
  reasonNote: string | null;
  reverifyAt: string | null;
  updatedAt: string;
}

export interface KycPerson {
  id: string;
  role: string;
  fullName: string;
  dateOfBirth: string | null;
  nationality: string | null;
  idType: string | null;
  idNumber: string | null;
  idExpiresOn: string | null;
  phone: string | null;
  email: string | null;
  address: KycAddress | null;
  position: string | null;
  relationship: string | null;
  authority: string | null;
  ownershipPct: number | null;
  status: string;
}

export interface KycDocument {
  id: string;
  requirementKey: string;
  docType: string;
  status: 'pending' | 'accepted' | 'rejected' | 'expired' | 'superseded';
  hasFile: boolean;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  documentNumber: string | null;
  issuer: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  details: Record<string, unknown>;
  reviewNote: string | null;
  reviewedAt: string | null;
  supersedesId: string | null;
  round: number;
  createdAt: string;
}

export interface KycSettlementAccount {
  id: string;
  method: 'bank' | 'mobile_money';
  provider: string;
  accountName: string;
  accountNumber: string;
  branch: string | null;
  currency: string;
  status: 'pending_verification' | 'verified' | 'rejected' | 'disabled';
  isPrimary: boolean;
  createdAt: string;
}

export interface KycCheck {
  id: string;
  checkType: string;
  targetType: string;
  targetId: string | null;
  method: string;
  provider: string | null;
  result: 'pending' | 'passed' | 'failed' | 'inconclusive';
  evidence: Record<string, unknown>;
  note: string | null;
  performedAt: string | null;
  createdAt: string;
}

export interface KycEvent {
  id: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  targetType: string | null;
  targetId: string | null;
  actorId: string | null;
  actorRole: string | null;
  reasonCode: string | null;
  note: string | null;
  data: Record<string, unknown>;
  at: string;
}

export interface KycChecklistItem {
  key: string;
  by: 'partner' | 'reviewer';
  status: KycItemStatus;
  gymId?: string;
  gymName?: string;
  requirementKey?: string;
  /** Collected if given, never required (e.g. a vendor's business licence). */
  optional?: boolean;
  missingFields?: string[];
  note?: string | null;
  expiresOn?: string | null;
  score?: number;
  maxScore?: number | null;
  gymTier?: string | null;
  vettedTier?: string;
  expectedIdType?: string;
}

export interface KycChecklist {
  partnerType: KycPartnerType;
  tier: number;
  sections: Array<{ key: string; items: KycChecklistItem[] }>;
  missing: string[];
  awaitingReview: string[];
  readyToSubmit: boolean;
  complete: boolean;
}

export interface KycCaseDetail {
  partnerType: KycPartnerType;
  case: KycCase;
  people: KycPerson[];
  documents: KycDocument[];
  settlementAccounts: KycSettlementAccount[];
  checklist: KycChecklist;
  checks: KycCheck[];
  agreements: Array<{ id: string; agreementType: string; version: string; status: string; acceptedAt: string; acceptedIp?: string | null; acceptedUserAgent?: string | null }>;
  events: KycEvent[];
}

// ─── Gym settlements ───
export type SettlementMode = 'live' | 'shadow';
export type GymSettlementStatus = 'draft' | 'submitted' | 'approved' | 'payable' | 'paid' | 'voided';
export type SettlementStep = 'submit' | 'reject' | 'approve' | 'hold' | 'release' | 'payable' | 'pay' | 'void-request' | 'void-request/cancel' | 'void';

export interface SettlementRunException { subscriptionId: string; memberId: string; reason: string; missing?: string[] }

export interface SettlementRun {
  id: string;
  mode: SettlementMode;
  periodStartDate: string;
  periodEndDate: string;
  status: 'draft' | 'locked' | 'failed';
  engineVersion: string;
  error?: string | null;
  createdAt?: string;
  lockedAt?: string | null;
  configurationSnapshot?: {
    stats?: { candidateCycles: number; settledCycles: number; skippedCycles: number; statements: number; b2bCycles: number; payableVisits: number; totalPreliminaryTzs: number; totalFinalTzs: number };
    exceptions?: SettlementRunException[];
  } | null;
}

export interface GymSettlement {
  id: string;
  runId: string;
  mode: SettlementMode;
  gymId: string;
  gymName: string | null;
  periodStartDate: string;
  periodEndDate: string;
  memberCycleCount: number;
  qualifyingVisitCount: number;
  heldVisitCount: number;
  preliminaryTzs: number;
  networkAdjustmentTzs: number;
  adjustmentsTzs: number;
  carryForwardTzs: number;
  finalNetTzs: number;
  status: GymSettlementStatus;
  holdReason?: string | null;
  rejectReason?: string | null;
  voidReason?: string | null;
  voidedAt?: string | null;
  /** Someone has asked for this statement to be voided; a different person has to confirm. */
  voidRequestedBy?: string | null;
  voidRequestedAt?: string | null;
  voidRequestReason?: string | null;
  destinationSnapshot?: { accountLast4?: string; method?: string; provider?: string; accountName?: string } | null;
  submittedBy?: string | null;
  submittedAt?: string | null;
  approvedAt?: string | null;
  paidAt?: string | null;
  paymentReference?: string | null;
  receiptUrl?: string | null;
}

export interface GymSettlementLine {
  id: string;
  memberId: string;
  member: { publicId: string | null; displayName: string | null } | null;
  fundingType: 'platform_pass' | 'b2b_benefit' | null;
  qualifyingVisitCount: number;
  heldVisitCount: number;
  bracket: string | null;
  rawPreliminaryTzs: number;
  preliminaryTzs: number;
  monotonicGuardApplied: boolean;
  networkAdjustmentTzs: number;
  finalTzs: number;
  rateCardSnapshot?: { wholesaleDailyTzs?: number; wholesaleWeeklyTzs?: number; wholesaleMonthlyTzs?: number } | null;
}

export interface SettlementVisit {
  id: string;
  lineId: string | null;
  checkinId: string;
  businessDate: string | null;
  outcome: string;
  eligibility: string;
  allowanceSlot: number | null;
}

export interface SettlementAdjustment {
  id: string;
  gymSettlementId: string;
  amountTzs: number;
  type: 'correction' | 'clawback' | 'manual' | 'carry_forward';
  reason: string;
  status: 'proposed' | 'applied' | 'rejected' | 'voided';
  createdBy: string;
  createdAt?: string;
  appliedAt?: string | null;
  rejectReason?: string | null;
}

/** Who a gym statement is paid to (admin statement detail, GYM_PAYOUT_OWNER on). */
export interface SettlementPayee {
  ownerId: string | null;
  displayName: string | null;
  source: 'destination_snapshot' | GymPayoutOwnerSource | null;
  reason: GymPayoutOwnerReason | null;
}

export interface GymSettlementDetail {
  statement: GymSettlement;
  /** Present only while GYM_PAYOUT_OWNER is on. */
  payee?: SettlementPayee;
  lines: GymSettlementLine[];
  visits: SettlementVisit[];
  adjustments: SettlementAdjustment[];
}

// ─── Settlement configuration ───
export type SettlementConfigKind = 'pass-tiers' | 'rules' | 'rate-cards';
export type SettlementConfigStatus = 'draft' | 'active' | 'rejected';
export type SettlementRuleScope = 'global' | 'pass_tier' | 'gym_tier' | 'gym';

interface SettlementConfigRow {
  id: string;
  version: number;
  status: SettlementConfigStatus;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  reason: string | null;
  createdBy: string | null;
  approvedBy: string | null;
  createdAt?: string;
}

export interface PassTierVersion extends SettlementConfigRow { tierKey: string; priceTzs: number; visitAllowance: number }

export interface SettlementRuleValues {
  networkPayoutBps: number | null;
  dailyDiscountBps: number | null; weeklyDiscountBps: number | null; monthlyDiscountBps: number | null;
  dailyCeilingTzs: number | null; weeklyCeilingTzs: number | null; monthlyCeilingTzs: number | null;
}

export interface SettlementRule extends SettlementConfigRow, SettlementRuleValues {
  name: string | null;
  scopeType: SettlementRuleScope | 'special_contract';
  scopeId: string | null;
}

export interface GymRateCard extends SettlementConfigRow, Omit<SettlementRuleValues, 'networkPayoutBps'> {
  gymId: string;
  gymTier: string;
  retailDailyTzs: number; retailWeeklyTzs: number; retailMonthlyTzs: number;
}

export interface SettlementConfig { passTierVersions: PassTierVersion[]; rules: SettlementRule[]; rateCards: GymRateCard[] }

// ─── Gym settlements, as the gym's owner sees them ───
export type OwnerStatementStatus = 'preparing' | 'in_review' | 'approved' | 'payment_due' | 'paid';

export interface OwnerStatement {
  id: string;
  gymId: string;
  gymName: string | null;
  periodStartDate: string;
  periodEndDate: string;
  status: OwnerStatementStatus;
  onHold: boolean;
  members: number;
  visits: number;
  earnedTzs: number;
  networkAdjustmentTzs: number;
  adjustmentsTzs: number;
  carriedForwardTzs: number;
  payableTzs: number;
  paidAt: string | null;
  paymentReference: string | null;
  receiptUrl: string | null;
  payoutAccountLast4: string | null;
}

export interface OwnerStatementLine {
  memberCode: string | null;
  funding: 'pass' | 'sponsored';
  visits: number;
  visitDates: string[];
  bracket: string | null;
  rates: { dailyTzs: number; weeklyTzs: number; monthlyTzs: number } | null;
  earnedTzs: number;
  networkAdjustmentTzs: number;
  finalTzs: number;
}

export interface OwnerStatementDetail {
  statement: OwnerStatement;
  lines: OwnerStatementLine[];
  adjustments: Array<{ amountTzs: number; type: string; reason: string; appliedAt: string | null }>;
}

export interface SettlementClawbackItem {
  gymId: string;
  gymName: string | null;
  memberCycleSettlementId: string;
  amountTzs: number;
  type: 'clawback' | 'correction';
  reason: string;
}

export interface SettlementClawbacks {
  raised: SettlementClawbackItem[];
  pending: SettlementClawbackItem[];
  skipped: Array<{ memberCycleSettlementId: string; memberId: string; reason: string }>;
}

// ── B2B billing and financial management (Phase 5) ──
export type B2BAging = Record<'current' | 'days1to30' | 'days31to60' | 'days61to90' | 'over90', number>;
export interface B2BBalances {
  outstandingTzs: number; overdueTzs: number; seatBillsTzs: number; creditTzs: number; balanceTzs: number;
  unallocatedPaymentsTzs: number; unappliedCreditNotesTzs: number; aging: B2BAging; asOf: string;
}
export interface B2BAgreement {
  id: string; organizationId: string; reference: string; contractReference: string | null;
  status: 'draft' | 'active' | 'ended'; effectiveFrom: string; effectiveTo: string | null;
  billingCycle: string; currency: string; prepaidTermsDays: number; usageTermsDays: number;
  platformFeeTzs: number | null; vatRateBps: number | null; notes: string | null;
  /** The organisation's agreed fee per person per month for a sponsored pass, by tier. */
  passRates?: Record<string, number> | null;
  /** Who drafted it, who last changed it and everyone who ever edited it: none of them can activate it. */
  createdBy?: string | null; updatedBy?: string | null; editors?: string[] | null;
  /** Sent back as `version` when activating. */
  updatedAt?: string | null;
}
export interface B2BAgreementInput {
  effectiveFrom: string; effectiveTo?: string | null; prepaidTermsDays?: number; usageTermsDays?: number;
  platformFeeTzs?: number | null; vatRateBps?: number | null; contractReference?: string | null;
  passRates?: Record<string, number> | null;
}
export interface B2BBillingAccount {
  organizationId: string; contactName: string | null; email: string | null; phone: string | null;
  taxIdentificationNumber: string | null; registrationNumber: string | null; currency: string;
  source: 'billing_account' | 'corporate_account' | 'organization';
  onHold?: boolean; holdReason?: string | null;
}
export interface B2BAnalyticsQuery { period?: string; from?: string; to?: string; programId?: string; benefitId?: string; providerId?: string; group?: string }
export interface B2BPeriod { preset: string; from: string; to: string; days: number; previous: { from: string; to: string }; bucket: 'day' | 'week' | 'month'; timezone: string }
export interface B2BUsageMoney { uses: number; grossTzs: number; sponsorTzs: number; beneficiaryTzs: number }
export interface B2BDashboard {
  organization: { id: string; name: string }; period: B2BPeriod; freshness: string; generatedAt: string;
  beneficiaries: { total: number; enrolled: number; pending: number; suspended: number; inactive: number; linkedToAccount: number; enrolledInPeriod: number; groups: string[] };
  participation: { activeBeneficiaries: number; previousActiveBeneficiaries: number; changePct: number | null; utilisationRatePct: number | null; inactiveBeneficiaries: number };
  usage: B2BUsageMoney & { passCheckins: number; sponsoredVisits: number; usesChangePct: number | null; averagePerActiveBeneficiary: number | null };
  spend: {
    sponsorPerUseTzs: number; sponsorPassFeesTzs: number; sponsorTotalTzs: number; memberPerUseTzs: number; memberPassSharesTzs: number; serviceValueTzs: number;
    passes: number; passesStarted: number; costPerActiveBeneficiaryTzs: number | null; costPerSponsoredVisitTzs: number | null;
  };
  benefits: { active: number; usedInPeriod: number; endingWithin30Days: number; total: number };
  providers: { used: number; top: Array<{ providerType: string; providerId: string; name: string | null; visits: number; uses: number; passCheckins: number; sponsorTzs: number }> };
  engagement: { peopleWithActivity: number; activities: number; workouts: number; steps: number; distanceKm: number; activeMinutes: number; gymCheckins: number; peopleInChallenges: number };
  trend: Array<{ bucket: string; uses: number; sponsorTzs: number; passCheckins: number; activities: number; activeBeneficiaries: number }>;
  billing?: { invoicedTzs: number; invoices: number; paidTzs: number; payments: number; outstandingTzs: number; overdueTzs: number; creditTzs: number; aging: B2BAging; asOf: string };
}
export interface B2BPersonRow {
  beneficiaryId: string; name: string | null; externalReference: string | null; group: string | null; beneficiaryType: string; status: string; enrolledAt: string | null;
  linkedToAccount: boolean; active: boolean; sponsoredUses: number; passCheckins: number; sponsorTzs: number; memberTzs: number; serviceValueTzs: number;
  gymCheckins: number; activities: number; workouts: number; steps: number; activeMinutes: number; lastActiveDay: string | null;
}
export interface B2BPersonDetail {
  period: B2BPeriod;
  beneficiary: { id: string; name: string | null; externalReference: string | null; group: string | null; beneficiaryType: string; status: string; enrolledAt: string | null; linkedToAccount: boolean };
  totals: B2BUsageMoney & { passCheckins: number; activities: number; otherGymVisits: number; capped: boolean };
  byBenefit: Array<B2BUsageMoney & { benefitId: string; benefitName: string | null }>;
  passes: Array<{ period: string; passTier: string; status: string; sponsorTzs: number; memberTzs: number; benefitName: string | null; startedAt: string | null }>;
  sponsoredUsage: Array<{ id: string; day: string; benefitName: string | null; serviceType: string; providerType: string; provider: string | null; quantity: number; serviceValueTzs: number; sponsorTzs: number; memberTzs: number }>;
  passCheckins: Array<{ id: string; day: string; gym: string | null; passTier: string | null; benefitName: string | null }>;
  otherGymVisits: Array<{ id: string; day: string; gym: string | null }>;
  activities: Array<{ id: string; day: string; type: string; source: string; durationMinutes: number | null; distanceKm: number | null; steps: number | null; activeMinutes: number | null; intensity: string | null; gym: string | null }>;
  challenges: Array<{ id: string; name: string; type: string; target: number; endDate: string; phase: string; progress: number; completed: boolean }>;
  notShown: string[];
}
export interface B2BBenefitAnalytics {
  benefitId: string; name: string; benefitType: string; status: string; programId: string; programName: string | null; fundingType: string;
  usageLimit: number | null; usagePeriod: string | null; eligible: number; users: number; uses: number; reachPct: number | null; averageUsesPerUser: number | null;
  serviceValueTzs: number; sponsorTzs: number; memberTzs: number; passes: number | null; passesStarted: number | null;
  allowance: { windowStart: string; windowEnd: string | null; consumedUnits: number; availableUnits: number; usedPct: number | null; peopleAtLimit: number; peopleNearLimit: number } | null;
}
export interface B2BProgramAnalytics {
  programId: string; name: string; programType: string; status: string; startDate: string; endDate: string | null; benefits: number; activeBenefits: number;
  eligible: number; activeBeneficiaries: number; participationPct: number | null; uses: number; passCheckins: number; serviceValueTzs: number;
  sponsorPerUseTzs: number; sponsorPassFeesTzs: number; sponsorTotalTzs: number; memberTzs: number;
  budget: { budgetTzs: number | null; committedTzs: number; remainingTzs: number | null; usedPct: number | null };
}
export interface B2BProviderAnalytics {
  providerType: string; providerId: string; name: string | null; location: string | null; visits: number; uses: number; passCheckins: number; people: number; repeatPeople: number;
  serviceValueTzs: number; sponsorTzs: number; memberTzs: number; settlement?: { perUseVisits: number; inLiveSettlement: number; notYetSettled: number };
}
export interface B2BFinanceAnalytics {
  period: B2BPeriod; billing: NonNullable<B2BDashboard['billing']>; note: string;
  months: Array<{ month: string; invoicedTzs: number; creditNotesTzs: number; collectedTzs: number; sponsorPerUseTzs: number; sponsorPassFeesTzs: number; memberTzs: number; serviceValueTzs: number }>;
}
export interface B2BAnalyticsOverview {
  period: B2BPeriod; generatedAt: string;
  organizations: { total: number; active: number; createdInPeriod: number; withUsage: number; byStatus: Array<{ status: string; count: number }>; byType: Array<{ organizationType: string; count: number }> };
  beneficiaries: { total: number; enrolled: number; linkedToAccount: number; active: number; utilisationRatePct: number | null };
  usage: B2BUsageMoney & { passCheckins: number; usesChangePct: number | null };
  billing: { invoicedTzs: number; collectedTzs: number };
  topOrganizations: Array<B2BUsageMoney & { organizationId: string; name: string | null; passCheckins: number; activeBeneficiaries: number }>;
  topProviders: Array<B2BUsageMoney & { providerType: string; providerId: string; name: string | null; people: number; organizations: number }>;
  trend: Array<{ bucket: string; uses: number; sponsorTzs: number }>;
}
export interface B2BProgramLifecycle {
  programId: string; status: string; endDate: string | null; daysLeft: number | null; endingSoon: boolean; canRenew: boolean;
  renewal: { programId: string; status: string; startDate: string; endDate: string | null } | null; renewalOf: string | null;
}
export interface B2BImportResult {
  dryRun?: boolean; importId?: string; total: number; enrolled: number; invited: number; unchanged: number; rejected: number; withoutEmail: number; withoutPhone: number; emailConfigured: boolean; smsConfigured: boolean;
  /** False when FitFlex can't send email codes, so email-only people can't confirm their email. Absent on older backends. */
  emailCodesAvailable?: boolean;
  problems: Array<{ line: number; name: string | null; contact: string | null; problem: string }>;
  // B5a, a company's organisation with ORG_ONLY_SPONSORS on: added to its staff list, nobody invited.
  companyStaff?: boolean;
  /** Free seats before this list; null = no seat limit. */
  seatsAvailable?: number | null;
  /** Activation PINs, one for every person added (linked or not): shown once, never stored. */
  credentials?: Array<{ line: number; employeeId: string; displayName: string | null; pin: string }>;
}
export interface B2BBeneficiaryInvite {
  id: string; organizationId: string; email: string | null; phone: string | null; displayName: string | null; externalReference: string | null; groupName: string | null;
  beneficiaryType: string; status: 'invited' | 'enrolled' | 'cancelled'; invitedAt: string; emailsSent: number; lastEmailAt: string | null; nextEmailAt: string | null;
  emailFailures: number; lastEmailError: string | null; smsSent: number; lastSmsAt: string | null; nextSmsAt: string | null; smsFailures: number; canResend: boolean;
}
export interface B2BJobRun {
  id: string; job: string; status: 'running' | 'ok' | 'failed'; slot: string | null; trigger: 'schedule' | 'catch_up' | 'retry' | 'manual' | null; triggeredBy: string | null;
  attempt: number; startedAt: string; finishedAt: string | null; processed: number | null; succeeded: number | null; failed: number | null; error: string | null;
}
export interface B2BJobStatus {
  name: string; title: string; description: string | null; domain: 'finance' | 'operations'; schedule: { type: 'daily'; utc: string } | { type: 'every'; minutes: number };
  state: 'ok' | 'running' | 'delayed' | 'retrying' | 'failed' | 'paused'; paused: boolean; pauseReason: string | null; currentSlotDone: boolean | null; attemptsThisSlot: number;
  nextDue: string; lastSuccessAt: string | null;
  lastRun: { id: string; status: string; trigger: string | null; startedAt: string; finishedAt: string | null; processed: number | null; succeeded: number | null; failed: number | null; error: string | null } | null;
}
export interface B2BOpsException {
  id: string; type: string; severity: 'low' | 'medium' | 'high'; status: 'open' | 'investigating' | 'retrying' | 'resolved' | 'ignored' | 'permanently_failed'; title: string;
  job: string | null; entityType: string | null; entityId: string | null; organizationId: string | null; detail: Record<string, unknown> | null;
  occurrences: number; retryCount: number; detectedAt: string; lastSeenAt: string; resolvedAt: string | null; resolution: string | null; resolvedBy: string | null;
}
export interface B2BOpsOverview {
  generatedAt: string;
  jobs: { total: number; ok: number; running: number; delayed: number; retrying: number; failed: number; paused: number; items: B2BJobStatus[] };
  exceptions: { live: number; bySeverity: Record<string, number>; byStatus: Record<string, number>; oldestDetectedAt: string | null; mostUrgent: B2BOpsException[] };
  /** Whether staff are emailed about exceptions. Absent on older servers. */
  alerts?: { recipients: number; emailConfigured: boolean; active: boolean } | null;
  pending: {
    billing: { draftInvoices: number; draftsOlderThan7Days: number; paymentNoticesToCheck: number; overdueInvoices: number; organizationsOnHold: number; paymentsNotFullyApplied: number };
    usage: { holdsOlderThan1Hour: number; passesAwaitingMemberPayment: number; passesAwaitingAccountLink: number };
    people: { beneficiariesPending: number; employeesNotLinked: number; invitesWaiting?: number; invitesNotDelivered?: number; importsWithRejectedRowsLast7Days?: number };
    programmes?: { renewalDraftsToReview: number; endingWithin30Days: number };
  };
}
export interface B2BDataQuality { checkedAt: string; issues: number; checks: Array<{ key: string; severity: 'low' | 'medium' | 'high'; title: string; count: number; examples: string[] }> }
export interface B2BPaymentInstructions {
  bankName: string | null; accountName: string | null; accountNumber: string | null; branch: string | null; swiftCode: string | null;
  lipaNamba: string | null; lipaNambaName: string | null; notes: string | null; updatedAt?: string | null;
}
/** A change to the payment details asked for by one admin, waiting for a different admin to confirm it. */
export interface B2BPaymentInstructionsChange {
  /** Names this request; confirm and cancel send it back. */
  changeId: string;
  instructions: Pick<B2BPaymentInstructions, 'bankName' | 'accountName' | 'accountNumber' | 'branch' | 'swiftCode' | 'lipaNamba' | 'lipaNambaName' | 'notes'>;
  requestedBy: string; requestedAt: string;
}
export interface B2BAdminPaymentInstructions {
  instructions: B2BPaymentInstructions; configured: boolean; pendingChange: B2BPaymentInstructionsChange | null;
}
export interface B2BPaymentNotice {
  id: string; organizationId: string; organizationName?: string | null; amountTzs: number; method: string; reference: string; paidOn: string;
  invoiceIds: string[]; invoices?: Array<{ id: string; number: string; totalTzs: number; outstandingTzs: number; status: string; dueDate: string | null }>;
  note: string | null; proofUrl: string | null; status: 'submitted' | 'confirmed' | 'rejected' | 'withdrawn';
  submittedAt: string; decidedAt: string | null; decisionNote: string | null; paymentId: string | null;
}
export interface B2BPaymentNoticeInput {
  amountTzs: number; method: string; reference: string; paidOn?: string; invoiceIds?: string[]; note?: string; proofUrl?: string;
}
export interface B2BOrgPaying {
  instructions: B2BPaymentInstructions; configured: boolean; canPay: boolean; onHold: boolean; holdReason: string | null; notices: B2BPaymentNotice[];
}
export interface B2BCollectionsQueue {
  today: string;
  notices: B2BPaymentNotice[];
  overdue: Array<{
    id: string; number: string; kind: string; organizationId: string; organizationName: string | null; dueDate: string; daysOverdue: number;
    totalTzs: number; outstandingTzs: number; lastReminder: { stage: string; sentAt: string; count: number } | null; onHold: boolean;
  }>;
  onHold: Array<{ organizationId: string; organizationName: string | null; holdReason: string | null; holdAt: string | null }>;
  totals: { noticesToCheck: number; overdueInvoices: number; overdueTzs: number; organizationsOnHold: number };
}
export interface B2BPayment {
  id: string; number: string; organizationId: string; amountTzs: number; method: string; reference: string;
  receivedAt: string; status: 'received' | 'reversed'; allocatedTzs: number; unallocatedTzs: number;
  reversalReason?: string | null; note?: string | null; recordedBy?: string | null;
}
export interface B2BPaymentInput {
  amountTzs: number; method: string; reference: string; receivedAt?: string; note?: string;
  autoAllocate?: boolean; allocations?: Array<{ invoiceId: string; amountTzs: number }>;
}
export interface B2BStatementEntry {
  at: string; day: string; type: 'invoice' | 'credit_note' | 'debit_note' | 'payment' | 'payment_reversal' | 'seat_bill' | 'seat_bill_payment';
  reference: string; description: string; status: string; dueDate?: string | null; invoiceId?: string;
  chargeTzs: number; creditTzs: number; balanceTzs: number;
}
export interface B2BStatement extends B2BBalances {
  organization: { id: string; name: string }; from: string | null; to: string | null;
  openingBalanceTzs: number; closingBalanceTzs: number; entries: B2BStatementEntry[];
  totals: { chargesTzs: number; creditsTzs: number };
}
export interface B2BInvoiceSettlement {
  id: string; amountTzs: number; createdAt: string; paymentNumber: string | null; method: string | null;
  reference: string | null; receivedAt: string | null; creditNoteNumber: string | null;
}
export interface B2BInvoiceDetail {
  invoice: B2BSponsorInvoice;
  lines: Array<{ kind: string; description?: string | null; beneficiaryName?: string | null; quantity: number; amountTzs: number; benefitId?: string | null }>;
  settlements: B2BInvoiceSettlement[];
  relatedInvoice: { id: string; number: string } | null;
  notes: Array<{ id: string; number: string; kind: string; status: string; totalTzs: number; reason: string | null }>;
}
export interface B2BOrgBilling extends B2BBalances {
  organization: { id: string; name: string };
  account: B2BBillingAccount;
  terms: { reference: string | null; contractReference?: string | null; billingCycle: string; prepaidTermsDays: number; usageTermsDays: number; platformFeeTzs: number | null; passRates?: Record<string, number> | null; effectiveFrom?: string; effectiveTo?: string | null };
  recentInvoices: B2BSponsorInvoice[];
}
export interface B2BBillingDashboard {
  asOf: string;
  totals: { invoicedTzs: number; creditNotesTzs: number; collectedTzs: number; outstandingTzs: number; overdueTzs: number; creditTzs: number };
  aging: B2BAging;
  organizations: Array<{ organizationId: string; name: string; status: string; invoicedTzs: number; creditNotesTzs: number; collectedTzs: number; outstandingTzs: number; overdueTzs: number; creditTzs: number; aging: B2BAging }>;
  currentPeriod: { period: string; draftInvoices: number; draftTotalTzs: number };
  billedAgainstProviders: {
    period: string; billedTzs: number; differenceTzs: number; note: string;
    providerObligations: { gymVisitsTzs: number; sponsoredPassesTzs: number; trainerSessionsTzs: number; totalTzs: number };
  };
}
export interface B2BReconciliation {
  invoice: B2BSponsorInvoice;
  lines: Array<{
    lineId: string; kind: string; description: string; amountTzs: number; active: boolean;
    consumption: { id: string; status: string; businessDate: string; sourceType: string; sourceId: string; providerType: string; providerId: string; grossTzs: number; sponsorTzs: number; beneficiaryTzs: number } | null;
    entitlement: { id: string; status: string; passTier: string; listPriceTzs: number; discountBps: number; feeTzs: number; priceBasis?: string | null; sponsorTzs: number; memberTzs: number; subscriptionId: string | null } | null;
    provider: { outcome?: string; statementId?: string | null; statementStatus?: string | null; gymsOwedTzs?: number; collectedForPassTzs?: number } | null;
  }>;
  settlements: B2BInvoiceSettlement[];
  checks: { linesAddUp: boolean; linesTotalTzs: number; invoiceTotalTzs: number; usageMatchesLedger: boolean; reversedSinceInvoiced: string[]; amountPaidTzs: number; outstandingTzs: number };
}

export type RecoveryStatus = 'open' | 'cancelled' | 'refused' | 'completed';
export type RecoveryFilter = RecoveryStatus | 'all';
export type RecoveryRefusalReason = 'evidence_insufficient' | 'details_do_not_match' | 'other';
export type RecoveryRow = {
  id: string; status: RecoveryStatus; tier: string | null; claimedName: string; accountName: string | null;
  newIdentifierType: 'phone' | 'email'; createdAt: string; waitUntil: string; ready: boolean; answered: boolean;
};
export type RecoveryDetail = {
  recovery: {
    id: string; status: RecoveryStatus; tier: string | null; claimedName: string;
    oldIdentifier: { type: string; masked: string };
    newIdentifier: { type: 'phone' | 'email'; value: string };
    evidence: { homeGym?: string; plan?: string; lastCheckin?: string; paymentRef?: string; other?: string };
    createdAt: string; waitUntil: string; ready: boolean;
    cancelledBy: string | null; decisionReason: string | null; decisionNote: string | null;
    decidedBy: string | null; decidedAt: string | null; requestIp: string | null;
  };
  account: {
    registeredAt: string | null;
    personas: Array<{ id: string; userType: string; displayName: string | null; approvalStatus: string | null }>;
    subscription: { type: string | null; tier: string | null; status: string | null; startedAt: string | null; expiresAt: string | null; homeGym: string | null; paymentRef: string | null } | null;
    lastCheckins: Array<{ at: string; gym: string | null }>;
    payments: Array<{ reference: string; amountTzs: number; status: string; at: string }>;
    identifiers: Array<{ type: string; masked: string; status: string; verified: boolean }>;
  };
  events: Array<{ kind: string; actor: string | null; detail: Record<string, unknown> | null; createdAt: string }>;
};

// ─── Exercise library ───
export interface ExerciseTranslation { name?: string; description?: string; instructions?: string[] }
export interface ExerciseInput {
  name: string;
  description?: string;
  category: string;
  targetAreas: string[];
  secondaryAreas?: string[];
  movementPattern?: string | null;
  difficulty: string;
  equipment: string[];
  environment: string[];
  suitableGoals: string[];
  defaultSets: number;
  /** Counted in reps, or timed in seconds — one or the other. */
  defaultReps?: number | null;
  defaultDuration?: number | null;
  restSeconds: number;
  tracksWeight?: boolean;
  instructions: string[];
  alternatives?: string[];
  active?: boolean;
  i18n?: { sw?: ExerciseTranslation };
  /** https links (Programmes P1); "" clears. Hosting and licence still open (PD-4). */
  clipUrl?: string | null;
  stillUrl?: string | null;
}
export interface Exercise extends ExerciseInput {
  id: string;
  active: boolean;
  alternatives: string[];
  secondaryAreas: string[];
  /** `builtin` ships with FitFlex, `edited` is a built-in FitFlex changed, `custom` was added here. */
  source: 'builtin' | 'edited' | 'custom';
  updatedAt?: string | null;
}
/** One row of an imported exercise file and what happens to it. */
export interface ExerciseImportRow {
  /** The line of the file the row starts on. */
  line: number;
  id: string | null;
  name: string;
  action: 'create' | 'update' | 'unchanged' | 'error';
  /** For an update: the fields that change. */
  changed?: string[];
  error?: 'invalid_exercise' | 'unknown_id' | 'listed_twice';
  field?: string;
}
export interface ExerciseImportResult {
  applied: boolean;
  summary: { create: number; update: number; unchanged: number; errors: number };
  rows: ExerciseImportRow[];
  unknownColumns: string[];
}
export interface ExerciseOptions {
  categories: string[];
  targetAreaGroups: { id: string; areas: string[] }[];
  movementPatterns: string[];
  difficulties: string[];
  equipment: string[];
  environments: string[];
  goals: string[];
}

// ─── Events S2 (design spec events-s2-organizer-and-discovery §14; decisions D3, D4, D5) ───
export type Bilingual = { en: string; sw: string };
export type OrganizerStatus = 'draft' | 'pending_review' | 'active' | 'rejected' | 'suspended';
export type OrganizerRole = 'owner' | 'admin' | 'ops' | 'finance' | 'timing';
export type EventType = 'road' | 'trail' | 'fun' | 'charity' | 'virtual'
  // Beyond running races (src/lib/events-types.ts): only while the server lists them in `moreTypes`.
  | 'meetup' | 'indoor_cycling' | 'group_workout' | 'jog_walk' | 'cycling' | 'hiking';
export type EventStatus = 'draft' | 'submitted' | 'published' | 'registration_closed' | 'in_progress' | 'completed' | 'cancelled' | 'archived';
export type EventAvailability = 'open' | 'closing_soon' | 'sold_out' | 'closed' | 'not_yet_open' | 'cancelled' | 'in_progress' | 'completed';
export type RefundPolicyPreset = 'no_refund' | 'refund_until_close' | 'full_until_days' | 'tiered' | 'custom';
/** Events S4 (spec §3.12.1, §6.7): `days` for full_until_days; up to three steps for tiered. */
export type RefundPolicyTier = { daysBefore: number; percent: number };
/** `generated` is the sentence members read, built by the server in both languages (the portal never words a policy). */
export type EventRefundPolicy = { preset: RefundPolicyPreset | null; text: Bilingual | null; days?: number | null; tiers?: RefundPolicyTier[] | null; generated?: { en: string; sw: string } | null };
/** POST /organizer/events/:id/<action> (§7.2); approve/reject are the admin's decision route. */
export type EventOrganizerAction = 'submit' | 'withdraw' | 'cancel' | 'complete' | 'archive';
/** `allowedActions` vocabulary on organizer and admin event documents (§7.2, §16.5). */
export type EventAllowedAction = EventOrganizerAction | 'delete' | 'edit' | 'approve' | 'reject';
export type EventsPage<T> = { items: T[]; nextCursor: string | null; total?: number };

export interface EventsOptions {
  discovery: boolean; favourites: boolean; registration: boolean; currency: string; closingSoonHours: number;
  regions: Array<{ code: string; name: Bilingual }>; timezones: string[];
  // Events S3 (spec §3.1): present only while the server's EVENTS_REGISTRATION is on.
  holdTtlMinutes?: number; maxParticipantsPerOrder?: number; payment?: 'none' | 'manual' | 'provider';
  teams?: boolean; corporate?: boolean; claim?: { smsCodes: boolean; emailCodes: boolean }; consentTextVersion?: string;
  // Events S4 (spec §3.1): present only while EVENTS_REGISTRATION is on.
  manualConfirmHours?: number; refundDays?: number;
  hold?: { manualExtendHours: number; manualMaxHours: number; providerExtendMinutes: number; lateGraceHours: number };
  tickets?: { qr: boolean; scanning: boolean };
  // Events S5 (spec events-s5-venue-api-and-webhooks §11.1): the server's flags, so the portal never infers availability from the build flag alone.
  ops?: { kit: boolean; api: boolean; webhooks: boolean; /** Events S7 §7.1: the offline kit desk (false unless the ticket secret is usable). */ kitOffline?: boolean };
  payoutSchedules?: PayoutSchedule[];
  // Events S6 (spec events-s6-runs-results-medals-rewards §8.3): the server's results flags. Absent or all false = S5 behaviour.
  results?: { enabled: boolean; runs: boolean; public: boolean; rewards: boolean; medalArt: boolean };
  // Events S7 (spec events-s7-hardening-and-pilot §7.1, H14): additive blocks. An older server without them changes nothing.
  waitlist?: { enabled: boolean; offerHours?: number; maxActivePerUser?: number };
  analytics?: { enabled: boolean };
  payments?: { blockedReason: null | 'second_approver_off' | 'no_ticket_secret' | 'flag_off' };
  /** The event types beyond running races this server offers (its EVENTS_MORE_TYPES); absent while that is off. Also the switch for copying an event. */
  moreTypes?: string[];
}
/** D33: the two payout schedules an event may choose (S5 §3). */
export type PayoutSchedule = 'biweekly' | 'monthly';
export interface OrganizerMe {
  organizer: { id: string; name: string; status: OrganizerStatus; timezone: string; kycCaseId: string | null; kycStatus: KycCaseStatus | null; statusReason: string | null };
  role: OrganizerRole;
  permissions: string[];
}
export interface EventSummary {
  id: string; slug: string; title: string; type: EventType; status: EventStatus;
  startsAt: string; endsAt: string; timezone: string; utcOffsetMinutes: number; timezoneAbbr: string;
  registrationOpensAt: string | null; registrationClosesAt: string | null; availability: EventAvailability | null;
  venue: { name: string | null; city: string | null; region: string | null };
  heroThumbUrl: string | null; heroImageAlt: string | null; distancesM: number[]; fromPriceTzs: number | null; currency: string;
  organizer: { id: string; name: string; verified: boolean }; isSaved?: boolean; updatedAt: string;
}
export interface OrganizerEventRow extends EventSummary { categoriesCount: number; allowedActions: EventAllowedAction[] }
export interface OrganizerSummary {
  eventsTotal: number; publishedTotal: number; registrationsTotal: number; awaitingPaymentTotal: number; confirmedTotal: number;
  nextEvents: OrganizerEventRow[];
}
export interface EventTicketType {
  id?: string; name: string; priceTzs: number; currency: string; capacity: number | null;
  saleOpensAt: string | null; saleClosesAt: string | null; minPerOrder: number; maxPerOrder: number; availability?: EventAvailability;
}
export interface EventCategory {
  id?: string; name: string; /** Null for a type without a distance (class, meet-up). */ distanceM: number | null; startsAt: string | null; capacity: number | null; availability?: EventAvailability;
  remaining?: number | null; eligibility: Bilingual | null; minAge: number | null; ticketTypes: EventTicketType[];
}
export interface EventCollectionPoint {
  id?: string; name: string; address: string; lat: number | null; lng: number | null;
  windows: Array<{ opensAt: string; closesAt: string }>; instructions: Bilingual;
}
export interface EventScheduleItem { id?: string; at: string; label: Bilingual }
export interface EventSponsor { id?: string; name: string; logoUrl: string | null; url: string | null }
/** The organizer's full editable document (GET /organizer/events/:id), both languages always. */
export interface EventDocument extends EventSummary {
  description: Bilingual; heroImageUrl: string | null; coverAlt: string | null;
  routeUrl: string | null; routeImageUrl: string | null; routeImageAlt: string | null;
  venue: { name: string | null; address: string | null; city: string | null; region: string | null; lat: number | null; lng: number | null };
  accessibility: Bilingual | null; inclusions: Bilingual | null;
  /** Whether a race kit is handed out (the submit rule keys on it); collection points are required when true. */
  kitProvided: boolean;
  categories: EventCategory[]; collectionPoints: EventCollectionPoint[]; schedule: EventScheduleItem[]; sponsors: EventSponsor[];
  contact: { email: string | null; phone: string | null; whatsapp: string | null };
  terms: Bilingual; refundPolicy: EventRefundPolicy;
  cancellation: { reason: string; note: Bilingual } | null;
  shareUrl: string | null; publishedAt: string | null; version: number; allowedActions: EventAllowedAction[];
  submittedAt: string | null; rejection: { reason: string; note: string; at: string } | null; changeLogCount: number;
  /** Events S3 (spec §3.2, §3.3): which participant fields are collected and the duplicate rule. Absent on older documents. */
  participantFields?: ParticipantFields | null; duplicatePolicy?: DuplicatePolicy | null;
  /** Events S5 §3.1: null until chosen (required at submit); never on public payloads. */
  payoutSchedule?: PayoutSchedule | null;
}
/** PATCH /organizer/events/:id: the current version plus the fields that changed (nested lists carry ids for upsert). */
export type EventPatch = { version: number; changeNote?: Bilingual } & Partial<Omit<EventDocument, 'id' | 'slug' | 'status' | 'version' | 'allowedActions' | 'organizer' | 'updatedAt'>>;
export interface EventChange {
  id: string; at: string; actor: { name: string | null; role: string }; fields: string[]; material: boolean; note: Bilingual | null;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null;
}
export interface OrganizerStaffRow {
  id: string; userId: string | null; displayName: string | null; maskedContact: string | null; role: OrganizerRole;
  status: 'invited' | 'active' | 'removed'; addedAt: string;
}
export interface AdminEventRow extends OrganizerEventRow {
  organizer: EventSummary['organizer'] & { status: OrganizerStatus; kycCaseId: string | null }; permitOnFile: boolean; submittedAt: string | null;
}
export interface AdminEventDetail extends EventDocument {
  organizer: EventSummary['organizer'] & { status: OrganizerStatus; kycCaseId: string | null }; permitOnFile: boolean;
  /** Events S7 §6.1 H6: false by default; a FitFlex admin switches it. Absent on an older server. */
  rewardsEligible?: boolean;
  /** Events S7 §8: counts only. */
  waitlist?: { waiting?: number; offered?: number } | null;
}
export interface EventAuditRow { id?: string; at: string; actor: { id: string; name: string | null }; action: string; target: string | null; reason: string | null; /** Text, or { en, sw } for a cancellation note. */ note: string | Bilingual | null }

/** GET /me/kyc: the partner's own case, details and checklist (functions partner-kyc-service overview()). */
export interface MyKyc {
  partnerType: string; case: KycCase | null; people: KycPerson[]; documents: KycDocument[];
  settlementAccounts: KycSettlementAccount[]; checklist: KycChecklist;
}
export interface MyKycAgreement {
  agreementType: string; version: string; reference: string; title: string; lang: 'en' | 'sw';
  sections: Array<{ heading: string; text: string }>; acceptedAt: string | null;
}

// ─── Events S3 (design spec events-s3-registration-and-orders §3; decisions D15–D22) ───
export type ParticipantFieldPolicy = 'required' | 'optional' | 'off';
export type ParticipantFieldKey = 'phone' | 'email' | 'dateOfBirth' | 'gender' | 'emergencyContact' | 'kitSize';
export type ParticipantFields = Partial<Record<ParticipantFieldKey, ParticipantFieldPolicy>>;
export type DuplicatePolicy = 'one_per_category' | 'allow';
export type EventOrderStatus = 'awaiting_payment' | 'confirmed' | 'partially_cancelled' | 'refund_pending' | 'refunded' | 'cancelled' | 'expired';
export type EventRegistrationStatus = 'reserved' | 'confirmed' | 'cancelled' | 'refunded';
export type EventClaimState = 'self' | 'unclaimed' | 'claimed';
export type EventConsentBasis = 'self' | 'purchaser_authorised' | 'organisation';
export type EventKitSize = 'xs' | 's' | 'm' | 'l' | 'xl' | 'xxl' | 'xxxl';
/** The participant wire shape (§3.3) plus the corporate `groupLabel` column (D19). */
export interface EventParticipantInput {
  ticketTypeId: string; firstName: string; lastName: string; phone?: string | null; email?: string | null; dateOfBirth?: string | null;
  gender?: 'male' | 'female' | 'other' | null; emergencyContact?: { name: string; phone: string } | null; kitSize?: EventKitSize | null;
  groupLabel?: string | null; consentBasis: EventConsentBasis;
}
export interface EventQuoteLine {
  ticketTypeId: string; ticketTypeName: string; categoryId: string; categoryName: string; quantity: number;
  unitPriceTzs: number; discountTzs: number; feesTzs: number; lineTotalTzs: number;
}
export interface EventQuote {
  currency: string; lines: EventQuoteLine[]; subtotalTzs: number; discountTzs: number; feesTzs: number; totalTzs: number; feeLabel: Bilingual | null;
}
export type EventAvailabilityMap = Record<string, { availability: EventAvailability; remaining: number | null }>;
/** §3.4 serves one text per basis as `{ version, en, sw }`; §6.2 reads `consentText.organisation`. Both shapes are accepted. */
export type EventConsentText = { version?: string; en?: string; sw?: string; organisation?: Bilingual; self?: Bilingual; purchaser_authorised?: Bilingual };
export interface EventRosterProblem { field: string; code: string; minAge?: number; ageOnEventDay?: number; registrationId?: string }
export interface EventRosterRow {
  index: number; line?: number; ok: boolean; participant: Partial<EventParticipantInput> & { categoryId?: string | null }; categoryId: string | null; ticketTypeId: string | null;
  problems: EventRosterProblem[];
  /** Real backend: notes on an ok row (e.g. `not_collected`); ok rows carry no problems. */
  warnings?: EventRosterProblem[];
}
export interface EventRosterDuplicate { index: number; kind: 'in_list' | 'already_registered'; otherIndex?: number; registrationStatus?: string }
/** POST /b2b/organizations/:id/event-orders/roster/validate (§3.10). */
export interface EventRosterValidation {
  rows: EventRosterRow[]; duplicates: EventRosterDuplicate[]; summary: { total: number; ok: number; problems: number; duplicates: number };
  lines: Array<{ ticketTypeId: string; quantity: number }>; quote: EventQuote | null; availability: EventAvailabilityMap; fields: ParticipantFields;
  consentText: EventConsentText; refundPolicy: EventRefundPolicy | null;
  capacityShort: Array<{ ticketTypeId: string; requested: number; remaining: number }>;
}
export interface EventOrder {
  id: string; reference: string; eventId: string; status: EventOrderStatus; currency: string; subtotalTzs: number; discountTzs: number; feesTzs: number;
  totalTzs: number; holdExpiresAt: string | null; holdCycle?: number; createdAt: string; teamId: string | null; closedAt?: string | null; closeReason?: string | null;
  organizationId?: string | null; costCentre?: string | null; purchaserReference?: string | null; termsAcceptedAt?: string | null; consentTextVersion?: string | null;
  createdBy?: { name: string | null } | null;
}
export interface EventOrderRegistration {
  id: string; ticketTypeId: string; categoryId: string; firstName: string; lastName: string; status: EventRegistrationStatus; consentBasis: EventConsentBasis;
  isSelf?: boolean; claimState: EventClaimState;
  /** NOT IN THE SPEC: when the claim invitation was sent (S3 column `claimInvitedAt`) and how often; null = none sent. */
  claimInvitedAt?: string | null; claimInviteCount?: number; hasContact?: boolean;
  /** Same data nested (backend S4): the portal reads the flat fields first, then this. */
  invitation?: { sentAt: string | null; count: number; hasContact: boolean } | null;
  phone?: string | null; email?: string | null; dateOfBirth?: string | null; gender?: string | null;
  kitSize?: string | null; groupLabel?: string | null; cancelReason?: string | null; categoryName?: string; ticketTypeName?: string;
}
export type EventOrderEvent = { id: string; slug: string; title: string; startsAt: string; timezone: string; utcOffsetMinutes: number; timezoneAbbr: string; heroThumbUrl: string | null };
/** GET /b2b/organizations/:id/event-orders rows (§3.6 shape + §3.10 extras). */
export interface CorporateEventOrderRow {
  id: string; reference: string; status: EventOrderStatus; event: EventOrderEvent; placesCount: number; totalTzs: number; currency: string;
  holdExpiresAt: string | null; createdAt: string; closedAt: string | null; closeReason: string | null;
  createdBy?: { name: string | null } | null; costCentre?: string | null; purchaserReference?: string | null;
}
export interface CorporateEventOrderDetail {
  order: EventOrder; lines: EventQuoteLine[]; registrations: EventOrderRegistration[];
  event: EventSummary & { refundPolicy?: EventRefundPolicy | null; contact?: { email: string | null; phone: string | null; whatsapp: string | null } | null; shareUrl?: string | null };
  team: { id: string; name: string; teamType: string; memberCount: number } | null;
  next: { payment: 'none' | 'manual' | 'provider'; instructions: EventOrgPaymentInstructions | null }; allowedActions: Array<'cancel' | 'cancel_refund'>;
  createdBy?: { name: string | null } | null; costCentre?: string | null; purchaserReference?: string | null;
  /** Events S4 (spec §3.5): latest payment and the order's refunds. */
  payment?: EventPaymentView | null; refunds?: EventRefundView[];
}
/** 201 of POST /b2b/organizations/:id/event-orders (§3.5 + organizationId). */
export interface CorporateEventOrderCreated {
  order: EventOrder; lines: EventQuoteLine[]; registrations: EventOrderRegistration[]; holdExpiresAt: string | null;
  next: { payment: 'none' | 'manual' | 'provider'; instructions: unknown | null }; event: EventSummary; replayed: boolean; organizationId?: string;
}
export interface CorporateEventOrderBody {
  eventId: string; rows: Array<Partial<EventParticipantInput> & { ticketTypeId?: string | null; categoryId?: string | null; category?: string; ticketType?: string; group?: string | null }>;
  costCentre?: string; purchaserReference?: string; team?: { create: { name: string } }; acceptedTerms: true; consentTextVersion: string; expectedTotalTzs: number;
}
/** Organizer and admin registration rows (§3.13): the server masks reserved names for organizers; never contact fields. */
export interface EventRegistrationRow {
  id: string; participant: { name: string }; categoryName: string; ticketTypeName: string; status: EventRegistrationStatus; orderReference: string;
  teamName: string | null; kitSize: string | null; createdAt: string; claimed: boolean; groupLabel?: string | null;
  /** Events S5 §4.5. */
  bibNumber?: string | null; kit?: { state: KitState; collectedAt?: string | null };
}
export interface EventRegistrationsSummary {
  byStatus: { reserved: number; confirmed: number; cancelled: number };
  byCategory: Array<{ categoryId: string; name: string; capacity: number | null; sold: number; held: number }>;
}
export interface EventOrderRow {
  id: string; reference: string; status: EventOrderStatus; purchaser: { type: 'member' | 'organization'; label: string }; placesCount: number;
  totalTzs: number; feesTzs: number; currency: string; createdAt: string; holdExpiresAt: string | null; closedAt: string | null; closeReason: string | null;
}
/** GET /admin/events/:id/orders/:orderId (functions events-registration adminGetOrder): the order detail is nested, not flat. */
export interface AdminEventOrderDetail {
  order: EventOrder; lines: EventQuoteLine[]; registrations: EventOrderRegistration[];
  event?: EventSummary | null; team?: { id: string; name: string; teamType: string; memberCount: number } | null;
  next?: { payment: 'none' | 'manual' | 'provider'; instructions: unknown | null }; allowedActions?: string[];
  purchaser?: { type: 'member' | 'organization'; id?: string | null; label: string | null }; createdBy?: { id?: string; name: string | null } | null;
  /**
   * Events S4 (backend #270): the staff view of the order's money is `paymentPanel` (payments newest first, with the EventPayment
   * `status`), its ticket counts and refunds. The member-style `payment` is not used for staff data.
   */
  paymentPanel?: { payments?: AdminEventOrderPayment[]; tickets?: unknown; refunds?: EventRefundView[] } | null; refunds?: EventRefundView[];
}
// ─── Events S4: payments, refunds and finance (design spec events-s4-payments-and-tickets §3, §6; decisions D23-D28) ───
// Whole TZS integers everywhere (D4). Fields marked "NOT IN THE SPEC" are read defensively (optional) and listed in the PR.
export type EventPaymentState = 'none' | 'submitted' | 'processing' | 'confirmed' | 'rejected' | 'failed' | 'expired' | 'needs_attention';
export type EventPaymentMethod = 'manual' | 'provider' | 'free';
export type EventRejectCode = 'reference_not_found' | 'amount_mismatch' | 'wrong_account' | 'duplicate_reference' | 'other';
/** PaymentView (§3.5): what the purchaser (and a corporate billing user) sees about their own payment. */
export interface EventPaymentView {
  id: string; state: EventPaymentState; method: EventPaymentMethod; amountTzs: number; currency: string;
  reference: string | null; payerPhoneMasked: string | null; submittedAt: string | null; decidedAt: string | null; confirmTargetAt: string | null;
  rejectCode: EventRejectCode | null; memberNote: string | null; late: boolean; canRetry: boolean; refundId: string | null;
  /** NOT IN THE SPEC: the corporate method and paid-on day the billing user sent (stored on EventPayment, §3.4.3). */
  payerMethod?: 'bank_transfer' | 'mobile_money' | null; paidOn?: string | null;
}
/** RefundView (§3.5). */
export interface EventRefundView {
  id: string; status: RefundStatus; scope: EventRefundScope; amountTzs: number; currency: string; requestedAt: string | null; decidedAt: string | null;
  paidAt: string | null; paidTo: string | null; paymentReference: string | null; rejectionNote: string | null;
}
/** `next.instructions` of an organisation order (§3.4.3). */
export interface EventOrgPaymentInstructions {
  kind: 'organisation'; bankName: string | null; accountName: string | null; accountNumber: string | null; branch: string | null;
  lipaNamba: string | null; lipaNambaName: string | null; notes: string | null; reference: string; amountTzs: number;
}
export interface EventPaymentStatus {
  order: { id: string; status: EventOrderStatus; holdExpiresAt: string | null; totalTzs: number; currency: string };
  payment: EventPaymentView | null; refund: EventRefundView | null;
}
/** Body of POST /b2b/organizations/:id/event-orders/:orderId/payment (§3.4.3). `paidOn` is an EAT day (YYYY-MM-DD). */
export interface CorporateEventPaymentBody { method: 'bank_transfer' | 'mobile_money'; reference: string; paidOn: string; note?: string }
/** GET …/cancel-preview (§3.12.2). */
export type EventCancelBlock = 'payment_submitted' | 'refund_in_progress' | 'cancellation_window_closed' | 'event_cancelled' | 'purchaser_only' | 'kit_collected';
export interface EventCancelPreview {
  eligible: boolean; mode: 'auto' | 'none' | 'manual_review' | 'closed'; percent: number; paidTzs: number; refundTzs: number; currency: string;
  deadlineAt: string | null; policy: { preset: RefundPolicyPreset | null; text: Bilingual | null; generated?: { en: string; sw: string } | null }; places?: Array<{ registrationId: string; name: string; paidTzs: number; refundTzs: number }>;
  releaseInventory: boolean; blocked: EventCancelBlock | null;
}
/** Decision of an event payment: the request (or the row spread) plus the confirmation outcome (§3.9.4). */
export interface EventPaymentDecision {
  paymentRequest?: PaymentRequest; event?: { outcome: 'confirmed' | 'reheld' | 'refund_raised'; reason?: string; refundId?: string };
}
/** GET /organizer/events/:id/finance (§3.14): totals only, never a payer field. */
export interface EventFinance {
  eventId: string; currency: string; asOf: string; paidTzs: number; refundedTzs: number; refundPendingTzs: number; awaitingPaymentTzs: number;
  commissionPct: number | null; commissionTzs: number; expectedNetTzs: number;
  orders: { paid: number; refunded: number; partlyRefunded: number };
  byTicketType: Array<{ ticketTypeId: string; name: string; sold: number; grossTzs: number }>;
  settlement: { state: string };
  /** Events S5 §3.1. */
  payoutSchedule?: PayoutSchedule | null;
}
/** GET /admin/events/:eventId/cancel-preview (§3.12.4). */
export interface EventCancelImpact {
  awaitingOrders: number; awaitingWithSubmittedPayment: number; paidOrders: number; paidPlaces: number; totalPaidTzs: number;
  alreadyRefundedTzs: number; refundableTzs: number; openRefunds: number;
}
/** POST /admin/events/:eventId/refund-batch (§3.12.4). */
export interface EventRefundBatchResult { batchId: string; created: number; existing: number; remaining: number; amountTzs: number }
export type AdminEventCancelBody = { reason?: string; note?: Bilingual; refundPaidOrders?: boolean; expectedRefundableTzs?: number };
/** Cancel response: `{ status }` today; the batch fields are read when the backend adds them (NOT IN THE SPEC, see the PR). */
/** `batch.error` (with `resumeWith`) when raising the refunds failed after the event was cancelled (backend #270). */
export type AdminEventCancelResult = { status: EventStatus; batch?: (Partial<EventRefundBatchResult> & { error?: string; status?: string | null; resumeWith?: string; released?: number; failed?: number }) | null } & Partial<EventRefundBatchResult>;
/** GET /admin/events/:id/orders/:orderId/cancel-preview (backend #270): the amount per refund mode. */
export interface AdminOrderCancelPreview {
  eligible: boolean; blocked: string | null; paidTzs: number; currency: string; releaseInventory: boolean;
  modes: { full: { refundTzs: number }; policy: { evaluable: boolean; refundTzs: number | null; mode?: string; percent?: number; error?: string }; none: { refundTzs: number; requiresScope?: string } };
  policy: { preset: RefundPolicyPreset | null; generated?: { en: string; sw: string } | null };
}
export type RefundBatchDecisionResult = { approved?: number; failed?: number; results?: Array<{ refundId: string; ok: boolean; error?: string }> };
export type AdminCancelRefundMode = 'full' | 'policy' | 'none';
/** NOT IN THE SPEC: the payment block of GET /admin/events/:eventId/orders/:id (the S3 detail grows these for the order panel, §6.4). */
export interface AdminEventOrderPayment {
  id?: string; status: string; state?: EventPaymentState; method: EventPaymentMethod; amountTzs: number; expectedTzs?: number | null; currency?: string;
  reference?: string | null; payerPhone?: string | null; submittedAt?: string | null; verifiedAt?: string | null; verifiedByName?: string | null;
  decidedAt?: string | null; decidedByName?: string | null; rejectCode?: EventRejectCode | null; memberNote?: string | null; late?: boolean;
  repairable?: boolean; failureReason?: string | null; refundId?: string | null; paymentRequestId?: string | null;
  ticketsIssuedAt?: string | null; holdHistory?: Array<{ at: string; holdExpiresAt: string }>;
}

/** GET /events/:id (S2 §14.2): the public detail a corporate coordinator reads before registering staff. */
export type PublicEventDetail = Omit<EventDocument, 'allowedActions' | 'submittedAt' | 'rejection' | 'changeLogCount' | 'version'> & { version?: number };


// ─── Events S5 types (spec events-s5-venue-api-and-webhooks §4, §5, §7) ───
export type KitState = 'not_ready' | 'ready' | 'collected' | 'exception';
export type KitResult = 'valid' | 'already_collected' | 'wrong_event' | 'revoked' | 'unpaid' | 'unknown';
export type KitWarning = 'bib_missing' | 'kit_size_missing' | 'outside_collection_window' | 'bib_changed_after_collection' | 'claim_pending';
/** The masked card: first name + last initial, never contact data. */
export interface KitCard {
  displayName: string; ticketCode: string; categoryName: string; distanceM: number | null; ticketTypeName: string; teamName: string | null;
  bibNumber: string | null; kitSize: string | null;
  kit: { state: KitState; collectedAt?: string | null; collectionPointName?: string | null };
  payment: 'paid' | 'unpaid' | 'refunded';
}
export interface KitVerifyResult {
  result: KitResult; registrationId?: string; card?: KitCard; warnings: KitWarning[];
  revokedReason?: 'cancelled' | 'refunded' | 'event_cancelled' | 'admin' | 'replaced'; otherEvent?: { title: string };
  canCollect: boolean; canOverride: boolean;
  /** Backend is adding it on `already_collected` (verify and the 409): the handover an override corrects. */
  collectionId?: string;
  /** Present on `already_collected` (§4.1 step 6). */
  collectedAt?: string; collectionPointName?: string | null; byFirstName?: string | null;
}
export interface KitCollectBody {
  method: 'scan' | 'manual'; payload?: string; registrationId?: string;
  manualReason?: 'phone_lost' | 'no_signal' | 'screen_damaged' | 'other'; collectionPointId?: string; kitSize?: string; bibNumber?: string;
  status?: 'collected' | 'exception'; note?: string;
}
export interface KitCollectionRow {
  id: string; registrationId: string; displayName: string; bibNumber: string | null; status: 'collected' | 'exception' | 'corrected'; collectedAt: string;
  collectionPointName: string | null; byFirstName: string | null; method: 'scan' | 'manual' | 'api'; manualReason?: string | null; correctionReason?: string | null;
}
export interface KitSummary {
  confirmed: number; collected: number; remaining: number; exceptions: number;
  byCategory?: Array<{ categoryId?: string; name?: string; collected?: number; confirmed?: number }>; byCollectionPoint?: Array<{ collectionPointId?: string; name?: string; collected?: number }>;
}
/** A lookup hit is "the masked card of §4.1": the card fields may sit at the top level or under `card`. */
export type KitLookupItem = Partial<KitCard> & { registrationId?: string; card?: KitCard; result?: KitResult; warnings?: KitWarning[]; canCollect?: boolean };
export interface BibRow {
  registrationId: string; displayName: string; categoryName: string; bibNumber: string | null; assignedAt: string | null; kit: { state: KitState };
  /** Not in the spec's list item; the release route needs it (see the PR). */
  assignmentId?: string | null; warnings?: KitWarning[];
}
export interface BibList { items: BibRow[]; nextCursor: string | null; counts: { assigned: number; unassigned: number } }
export interface BibBulkBody { categoryId?: string; start: number; end?: number; prefix?: string; padTo?: number; order: 'registered_at' | 'last_name' }
export interface BibBulkPreview { previewHash: string; count: number; first: string | null; last: string | null; conflicts: Array<Record<string, unknown>>; shortfall: number }
export interface BibImportPreview {
  previewHash?: string; total?: number; ok?: number; bad?: number;
  rows: Array<{ line: number; status: 'ok' | 'error'; code?: string | null; bibNumber?: string }>;
}

export type ApiScope = 'registrations:read' | 'registrations:demographics' | 'kit:write' | 'bibs:write' | 'webhooks:manage' | 'results:write' | 'results:read';
export interface ApiClientRow {
  id: string; clientId: string; name: string; environment: 'live' | 'sandbox'; scopes: ApiScope[]; eventIds: string[] | null;
  status: 'active' | 'revoked' | 'expired'; expiresAt: string | null; lastUsedAt: string | null; createdAt: string; createdBy?: { name: string | null } | null;
  rotation?: { inGrace: boolean; graceEndsAt: string | null } | null; rateLimitPerMinute?: number;
}
/** `GET /organizer/api-clients/:id`: "detail + usage" (the envelope is not spelled out; both `{client, usage}` and a flat row are read). */
export type ApiClientDetail = { client: ApiClientRow; usage?: ApiClientUsage; history?: Array<{ at: string; action: string }> };
export interface ApiClientUsage { days: Array<{ day: string; requests: number; errors: number; rateLimited: number }> }

export type WebhookHealth = 'healthy' | 'degraded' | 'failing' | 'disabled' | 'unverified';
export interface WebhookEndpointRow {
  id: string; url: string; host?: string; events: string[]; eventIds?: string[] | null; description?: string | null;
  status: 'active' | 'disabled'; verifiedAt: string | null; lastSuccessAt: string | null;
  last24h: { delivered: number; failed: number; dead: number }; pending: number; oldestPendingAgeSeconds?: number | null; consecutiveFailures: number;
  health: WebhookHealth; disabledReason?: string | null; disabledAt?: string | null; secretHint?: string | null;
  rotation?: { inGrace: boolean; graceEndsAt: string | null }; createdAt?: string;
}
export type WebhookDeliveryStatus = 'pending' | 'delivered' | 'failed' | 'dead';
export interface WebhookDeliveryRow {
  /** `eventId` is the OUTBOX id (the backend renames it to `outboxEventId`; both are read). */
  id: string; endpointId: string; eventType: string; eventId?: string; outboxEventId?: string; status: WebhookDeliveryStatus; attemptCount: number;
  createdAt: string; lastAttemptAt: string | null; nextAttemptAt: string | null; responseCode: number | null; lastError: string | null;
}
export interface WebhookAttempt {
  id?: string; attemptNo: number; trigger: 'auto' | 'manual' | 'test' | 'verify'; startedAt: string; durationMs: number | null;
  outcome: 'success' | 'http_error' | 'timeout' | 'network_error' | 'tls_error' | 'blocked_address' | 'redirect_not_followed' | 'organizer_mismatch';
  responseCode: number | null; responseSnippet: string | null; errorCode: string | null; nextAttemptAt: string | null;
}
export interface WebhookDeliveryDetail { delivery: WebhookDeliveryRow; attempts: WebhookAttempt[]; payload?: unknown; manualRetriesLeft?: number }
/** The test-send answer is shown inline; the spec does not fix its shape (see the PR). */
export interface WebhookTestResult { ok?: boolean; outcome?: WebhookAttempt['outcome']; responseCode?: number | null; durationMs?: number | null; errorCode?: string | null; snippet?: string | null }
export interface IntegrationsHealth {
  webhooks: { endpoints: number; healthy: number; degraded: number; failing: number; disabled: number; unverified?: number; deadLast24h: number } | null;
  apiClients: { active: number; expiringSoon: number } | null;
}
