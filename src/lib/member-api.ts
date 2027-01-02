// Member web portal (/m, flag NEXT_PUBLIC_MEMBER_PORTAL). Its own session and fetch wrapper on purpose:
// - the staff portal's request() signs the whole staff session out on a 401; a member 401 must only end the member session;
// - the member session lives under its own storage key and never touches the staff `token`/`user` keys.
// Nothing here logs anything, and no token, PIN or QR value is ever put in an address.
import { API_BASE } from './api';
import { normaliseError, type CheckinCode } from './web-checkin';
import { clock } from './events';
import type { PassVisits } from './pass-visits';
import type { DurationUnit, PassCategory } from './gym-passes';

export const MEMBER_ROUTES = {
  home: '/m/', signin: '/m/signin/', pass: '/m/pass/', checkIn: '/m/check-in/',
  gyms: '/m/gyms/', trainers: '/m/trainers/', orders: '/m/orders/',
  activity: '/m/activity/', challenges: '/m/challenges/', events: '/m/events/', me: '/m/me/', gymPasses: '/m/gym-passes/', paymentReturn: '/m/payment-return/',
} as const;
const SESSION_KEY = 'ff_member_session';
const TIMEOUT_MS = 15_000;

// ── Types (shapes from fitflex-functions: subscriptions.mjs, mobile-money.mjs, checkins.mjs) ───────────────────────
export interface MemberUser { id: string; userType: string; name?: string | null; displayName?: string | null; phone?: string | null; email?: string | null; publicId?: string | null }
export interface MemberSession { token: string; user: MemberUser }
export interface Subscription { id: string; tier: string | null; type: string; status: string; startedAt?: string | null; expiresAt?: string | null; renewsAt?: string | null; homeGym?: { id: string; name: string } | null }
export interface PaymentRequest { id: string; tier: string | null; amountTzs: number; status: string; requestedAt: string; provider?: string | null; reference?: string | null; memberReference?: string | null; productType?: string | null; note?: string | null; gym?: { id: string; name: string } | null; eventName?: string | null; eventTitle?: string | null }
export interface MeResponse {
  user: MemberUser; subscription: Subscription | null; pendingPayment: PaymentRequest | null; pendingPayments?: PaymentRequest[];
  /** Counts for `subscription` (the newest of any kind: a gym plan too). */
  visitsUsed: number; visitCap: number | null;
  /** A pass that opens every gym level (server switch PASS_ALL_GYMS): visits left at each one. */
  passVisits?: PassVisits | null;
  /** The two access products side by side; the FitFlex Pass is `fitflexPass` (a gym plan never stands for it). */
  entitlements?: { fitflexPass: Subscription | null; gymSubscriptions?: Subscription[] } | null;
}
export interface Pass { id: string; key: string; label: string; price: number; visitCap: number | null; visits?: number | null; gymAccess?: string | null; visitsByLevel?: { level: string; visits: number }[] }
export interface UpgradeOption { tier: string; label: string; monthlyPrice: number; visits?: number | null; differenceTzs: number; visitsByLevel?: { level: string; visits: number }[] }
/**
 * GET /payments/options. AzamPay is the only payment method (owner decision 2026-11-17): `provider` is "azampay".
 * `methods` lists the ways a request can be paid now ("mobile_money", "bank", "page"; [] while paying is off); an older
 * server does not send it (mobile money only). `bank` and `page` come only while that way is on. `mobileMoney.products`
 * applies to every method.
 */
export interface PaymentOptions {
  enabled: boolean; provider?: string; environment?: string | null; mobileMoney?: { products: string[] };
  methods?: string[]; bank?: { providers?: string[]; maxAmountTzs?: number | null }; page?: { returnTo?: string[]; languages?: string[] };
}
export type PayMethod = 'mobile_money' | 'bank' | 'page';
export interface MemberQr { token: string; expiresAt: string; rotatesEverySeconds: number }
export interface Checkin { id: string; timestamp: string; status?: string; visitConsumed?: boolean; gym?: { id: string; name: string } | null }
export interface OperatingHours { [day: string]: { open?: string; close?: string; closed?: boolean } | string | null }
export interface Gym {
  id: string; name: string; tier?: string | null; location?: string | null; venueType?: string | null; accessMode?: string | null;
  coordinates?: { lat: number; lng: number } | null; thumbnail?: string | null; thumbnails?: string[]; images?: string[];
  operatingHours?: OperatingHours | null; amenities?: string[]; equipment?: string[]; verified?: boolean;
  rating?: number | null; reviewCount?: number | null;
  /** PASS_ALL_GYMS: the level a FitFlex Pass visit here counts as (above `tier` when the gym's day price is). */
  passLevel?: string | null;
}
export interface Trainer {
  id: string; displayName: string; photoUrl?: string | null; specialties?: string[]; bio?: string | null; gender?: string | null;
  rating?: number | null; reviewCount?: number | null; hourlyRateTzs?: number | null; experienceYears?: number | null;
  gymIds?: string[]; gyms?: Array<{ id: string; name: string }>; verified?: boolean; bookable?: boolean;
}
export interface ScheduleDay { date: string; weekday?: string; slots: Array<{ slot: string; status: 'available' | 'booked' | 'past'; gymIds?: string[] }> }
export interface BookingQuote { summary: { trainerId: string; gymId: string; slots: Array<{ date: string; slot: string }>; currency: string; passTier?: string | null; pricePerSession: number; discountPct: number; subtotal: number; discount: number; total: number } }
export interface TrainerBooking {
  id: string; trainerId: string; gymId: string; date: string; slot: string; status: string; amountTzs?: number; paymentRequestId?: string | null;
  trainer?: { id: string; displayName: string } | null; gym?: { id: string; name: string } | null;
}
export interface OrderItem { productId: string; name?: string | null; qty: number; priceTzs?: number; variant?: string | null; vendorName?: string | null }
export interface ShopOrder {
  id: string; items: OrderItem[]; totalTzs: number; status: string; deliveryMethod?: string; pickupGymId?: string | null; pickupGym?: { id: string; name: string } | null;
  paymentStatus?: string; timeline?: Array<{ status: string; at: string }>; createdAt: string; canCancel?: boolean;
  /** The pending payment request this order waits on; null once it is paid, cancelled or free (absent from an older server). */
  paymentRequestId?: string | null;
  /** GYM_PARCELS: the gym holds this order. `code`: the six digits for the front desk, while a parcel waits there. Absent otherwise. */
  pickup?: { gym: { id: string; name: string | null; location?: string | null }; code: string | null; parcels: Array<{ items: Array<{ name: string | null; variant?: string | null; qty: number }>; status: string; arrivedAt?: string | null; collectedAt?: string | null; collectorName?: string | null }>;
    /** The gym was asked to hold it ('waiting') or declined ('no'). Absent once one has agreed. `canChange`: the buyer may choose again. */
    gymAnswer?: 'waiting' | 'no'; canChange?: boolean };
}
/** What choosing a gym for a shop order means: it holds parcels, its owner will be asked, or not now. */
export interface PickupGym { id: string; name: string; location?: string | null; parcels: 'yes' | 'ask' | 'no' }
export type PayState = 'in_progress' | 'completed' | 'failed' | 'held' | 'none';
/** `checkoutUrl` is present while AzamPay's payment page is open for the request (it can be opened again). */
export interface PayReply { state: PayState; reason?: string; paymentRequest?: PaymentRequest; method?: string; alreadyRequested?: boolean; checkoutUrl?: string }

/** Error codes the member pages show. Sign-in codes come from the web check-in (same PIN sign-in, same EN/SW messages). */
export type MemberCode = CheckinCode | 'not_member' | 'payment_already_pending' | 'no_active_pass' | 'invalid_phone' | 'network_required'
  | 'invalid_bank' | 'invalid_account_number' | 'invalid_otp' | 'amount_over_bank_limit' | 'bank_attempts_exhausted' | 'upgrade_plan_not_active' | 'upgrade_plan_not_found' | 'provider_rejected'
  | 'not_payable_this_way' | 'return_not_configured' | 'invalid_return_to' | 'invalid_language'
  | 'feature_disabled' | 'payment_not_pending' | 'too_many_attempts' | 'active_subscription_required'
  | 'slot_already_booked' | 'slot_in_past' | 'slot_not_available' | 'trainer_unavailable' | 'trainer_not_available_at_gym' | 'cannot_book_own_sessions'
  | 'challenge_closed' | 'challenge_paused' | 'team_required' | 'gym_required' | 'not_your_gym' | 'already_joined' | 'not_joined' | 'gym_owner_has_checkin_activity' | 'trainer_has_bookings'
  | 'organizer_owner' | 'account_deletion_failed' | 'invalid_field' | 'event_not_open' | 'registration_closed' | 'hold_limit_reached'
  | 'already_registered' | 'sold_out' | 'waitlist_full' | 'not_sold_out' | 'price_changed' | 'consent_version_stale' | 'participant_invalid' | 'validation_failed' | 'hold_expired' | 'waitlist_unavailable' | 'verification_required'
  | 'too_many_attempts' | 'password_change_required' | 'open_paid_order' | 'idempotency_key_reused' | 'capacity_unavailable'
  | 'manual_payment_submitted' | 'provider_unavailable' | 'ticket_not_issued' | 'ticket_revoked' | 'not_member_owned' | 'invalid_team';
/** Codes with their own member.err.* message (src/lib/i18n-member.ts). */
export const MEMBER_PASSTHROUGH: ReadonlySet<string> = new Set<string>(['payment_already_pending', 'no_active_pass',
  'invalid_phone', 'network_required', 'feature_disabled', 'payment_not_pending',
  'invalid_bank', 'invalid_account_number', 'invalid_otp', 'amount_over_bank_limit', 'bank_attempts_exhausted', 'upgrade_plan_not_active', 'upgrade_plan_not_found', 'provider_rejected',
  'not_payable_this_way', 'return_not_configured', 'invalid_return_to', 'invalid_language',
  'active_subscription_required', 'slot_already_booked', 'slot_in_past', 'slot_not_available', 'trainer_unavailable',
  'trainer_not_available_at_gym', 'cannot_book_own_sessions', 'challenge_closed', 'challenge_paused', 'team_required', 'gym_required', 'not_your_gym', 'already_joined', 'not_joined',
  'gym_owner_has_checkin_activity', 'trainer_has_bookings', 'organizer_owner', 'account_deletion_failed', 'invalid_field',
  'event_not_open', 'registration_closed', 'hold_limit_reached', 'already_registered', 'sold_out', 'waitlist_full', 'not_sold_out',
  'price_changed', 'consent_version_stale', 'participant_invalid', 'validation_failed', 'hold_expired', 'waitlist_unavailable', 'verification_required',
  'too_many_attempts', 'password_change_required', 'open_paid_order', 'idempotency_key_reused', 'capacity_unavailable',
  'manual_payment_submitted', 'provider_unavailable', 'ticket_not_issued', 'ticket_revoked', 'not_member_owned', 'invalid_team']);

export class MemberApiError extends Error {
  /** `serverMessage`: the server's own sentence where it sends one in both languages (account deletion). */
  /** `body`: the server's answer, for callers that read more than the code (a changed price, the server's own code). */
  constructor(public status: number, public code: MemberCode, public serverMessage: { en?: string | null; sw?: string | null } | null = null, public body: Record<string, unknown> | null = null) { super(code); }
}

// ── Session (own storage key) ──────────────────────────────────────────────────────────────────────────────────
// Kept in this tab only (sessionStorage) unless the member ticks "Keep me signed in on this device" (localStorage).
// A shared computer (a gym front desk running the staff portal on the same site) must not hand the next person a
// signed-in member: the staff sign-in and sign-out clear it too (app/providers.tsx), a sign-out in one tab ends it in
// the others, and it ends after IDLE_MS without use. A blocked storage means memory only.
const IDLE_MS = 30 * 60_000;
const ACTIVITY_KEY = 'ff_member_last_active';
let mem: MemberSession | null = null;
let onEnded: (() => void) | null = null;
export function setOnSessionEnded(fn: (() => void) | null) { onEnded = fn; }

const stores = (): Storage[] => {
  const out: Storage[] = [];
  try { out.push(sessionStorage); } catch { /* blocked */ }
  try { out.push(localStorage); } catch { /* blocked */ }
  return out;
};
function readStored(): MemberSession | null {
  for (const st of stores()) {
    try {
      const raw = st.getItem(SESSION_KEY);
      if (!raw) continue;
      const v = JSON.parse(raw) as MemberSession;
      if (v && typeof v.token === 'string' && v.user?.userType === 'member') return v;
    } catch { /* corrupt */ }
  }
  return null;
}
function idleExpired(): boolean {
  try {
    const last = Number(localStorage.getItem(ACTIVITY_KEY) || sessionStorage.getItem(ACTIVITY_KEY) || 0);
    return last > 0 && Date.now() - last > IDLE_MS;
  } catch { return false; }
}
/** Called on use (every member request and page): pushes the idle limit back. */
export function touchSession() {
  try { (localStorage.getItem(SESSION_KEY) ? localStorage : sessionStorage).setItem(ACTIVITY_KEY, String(Date.now())); } catch { /* blocked */ }
}

export function loadSession(): MemberSession | null {
  // Another tab may have signed out: storage is the truth, the memory copy only a cache.
  const stored = readStored();
  if (!stored) { mem = null; return null; }
  if (idleExpired()) { clearSession(); return null; }
  mem = stored;
  return mem;
}
function saveSession(s: MemberSession, keep: boolean) {
  mem = s;
  clearStored();
  try { (keep ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* memory only */ }
  touchSession();
}
function clearStored() {
  for (const st of stores()) { try { st.removeItem(SESSION_KEY); st.removeItem(ACTIVITY_KEY); } catch { /* blocked */ } }
}
export function clearSession() {
  mem = null;
  clearStored();
}
/** A sign-out (or a staff sign-in) in another tab ends this tab's member session too. */
export function watchOtherTabs(onGone: () => void): () => void {
  const fn = (e: StorageEvent) => { if ((e.key === SESSION_KEY || e.key === null) && !readStored()) { mem = null; onGone(); } };
  window.addEventListener('storage', fn);
  return () => window.removeEventListener('storage', fn);
}

// ── HTTP ──────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Reply { status: number; body: Record<string, unknown> | null }
async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, opts: { body?: unknown; bearer?: string | null; headers?: Record<string, string> } = {}): Promise<Reply> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
    const res = await fetch(`${API_BASE}${path}`, {
      method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl.signal,
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body: body && typeof body === 'object' ? body as Record<string, unknown> : null };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function codeOf(r: Reply): MemberCode {
  const raw = typeof r.body?.error === 'string' ? r.body.error : '';
  if (MEMBER_PASSTHROUGH.has(raw)) return raw as MemberCode;
  return normaliseError(r.status, r.body);
}
/** Sign-in keeps the check-in mapping: there, too_many_attempts means the PIN is paused. */
const signInCodeOf = (r: Reply): MemberCode => normaliseError(r.status, r.body);
const messageOf = (r: Reply) => {
  const en = typeof r.body?.message === 'string' ? r.body.message : null;
  const sw = typeof r.body?.messageSw === 'string' ? r.body.messageSw : null;
  return en || sw ? { en, sw } : null;
};

/** Signed-in request. A 401 ends the member session (never the staff one). */
async function authed<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const s = loadSession();
  if (!s) throw new MemberApiError(401, 'unauthorized');
  const r = await call(method, path, { body, bearer: s.token, headers });
  // Signed out on the server, or the account was deleted or suspended (on another device too): end the session here.
  const raw = typeof r.body?.error === 'string' ? r.body.error : '';
  if (r.status === 401 || (r.status === 404 && raw === 'user_not_found') || (r.status === 403 && (raw === 'account_suspended' || raw === 'person_not_active'))) {
    clearSession(); onEnded?.(); throw new MemberApiError(401, 'unauthorized');
  }
  if (r.status < 200 || r.status >= 300) throw new MemberApiError(r.status, codeOf(r), messageOf(r), r.body);
  touchSession();
  return r.body as T;
}

// ── Sign-in: the same phone-or-email + PIN sign-in as the app and the web check-in ─────────────────────────────────
export type SignInResult = { ok: true; session: MemberSession } | { ok: false; code: MemberCode };
export async function signIn(identifier: string, pin: string, keep = false): Promise<SignInResult> {
  const id = identifier.trim();
  const r = await call('POST', '/auth/pin/login', { body: { ...(id.includes('@') ? { email: id } : { phone: id }), pin } });
  if (r.status < 200 || r.status >= 300) return { ok: false, code: signInCodeOf(r) };
  return adoptPinSignIn(r.body ?? {}, keep);
}

/**
 * Opens the member area from a successful POST /auth/pin/login reply (its body). Used by the member sign-in above
 * and by the portal sign-in (/login), which hands a person with no business or organisation role over to /m.
 */
export async function adoptPinSignIn(b: Record<string, unknown>, keep = false): Promise<SignInResult> {
  // A PIN still held only by Firebase, an invitation start PIN or a person with no profile: finish in the app.
  if (b.setupRequired || b.onboarding || b.startPin || typeof b.token !== 'string') return { ok: false, code: 'setup_required' };
  let token = b.token;
  let user = b.user as MemberUser | undefined;
  if (user && user.userType !== 'member') {
    // The sign-in opened another role (the one used last, or the person's only working one). When the same person is
    // also a member, open that role instead (POST /auth/switch-persona; the app then opens it next time too). The
    // other role's token is used for this one call and never stored.
    const personas = Array.isArray(b.personas) ? b.personas as Array<{ id: string; userType: string; accountStatus?: string; approvalStatus?: string; portalOnly?: boolean }> : [];
    const member = personas.find(p => p.userType === 'member' && !p.portalOnly && p.accountStatus !== 'suspended' && p.approvalStatus !== 'rejected');
    if (!member) return { ok: false, code: 'not_member' };
    const sw = await call('POST', '/auth/switch-persona', { body: { personaId: member.id }, bearer: token });
    const sb = sw.body ?? {};
    if (sw.status < 200 || sw.status >= 300 || typeof sb.token !== 'string') return { ok: false, code: 'not_member' };
    token = sb.token; user = sb.user as MemberUser | undefined;
  }
  if (!user || user.userType !== 'member') return { ok: false, code: 'not_member' };
  const session = { token, user };
  saveSession(session, keep);
  return { ok: true, session };
}

// ── Member data ───────────────────────────────────────────────────────────────────────────────────────────────────
export const memberApi = {
  me: () => authed<MeResponse>('GET', '/me'),
  passes: () => authed<Pass[] | { passes: Pass[] }>('GET', '/passes').then(r => Array.isArray(r) ? r : (r.passes ?? [])),
  upgradeOptions: () => authed<{ options: UpgradeOption[] }>('GET', '/me/upgrade-options').then(r => r.options ?? []),
  paymentOptions: () => authed<PaymentOptions>('GET', '/payments/options'),
  payments: () => authed<PaymentRequest[] | { payments: PaymentRequest[] }>('GET', '/me/payments').then(r => Array.isArray(r) ? r : (r.payments ?? [])),
  checkins: () => authed<Checkin[] | { checkins: Checkin[] }>('GET', '/me/checkins').then(r => Array.isArray(r) ? r : (r.checkins ?? [])),
  qr: () => authed<MemberQr>('GET', '/me/qr'),
  subscribe: (body: { tier: string }) =>
    authed<{ paymentRequest: PaymentRequest }>('POST', '/me/subscribe', { type: 'platform_pass', ...body }),
  upgrade: (body: { tier: string }) =>
    authed<{ paymentRequest: PaymentRequest }>('POST', '/me/upgrade', body),
  gyms: () => authed<Gym[]>('GET', '/gyms').then(r => Array.isArray(r) ? r : []),
  favoriteGymIds: () => authed<{ favoriteGymIds: string[] }>('GET', '/me/favorites/gyms').then(r => r.favoriteGymIds ?? []),
  setFavorite: (gymId: string, on: boolean) => authed<unknown>(on ? 'PUT' : 'DELETE', `/me/favorites/gyms/${encodeURIComponent(gymId)}`),
  trainers: () => authed<Trainer[] | { trainers: Trainer[] }>('GET', '/trainers').then(r => Array.isArray(r) ? r : (r.trainers ?? [])),
  trainerSchedule: (id: string, gymId: string, from: string, days = 7) =>
    authed<{ days: ScheduleDay[] }>('GET', `/trainers/${encodeURIComponent(id)}/schedule?from=${from}&days=${days}&gymId=${encodeURIComponent(gymId)}`).then(r => r.days ?? []),
  quoteBooking: (body: { trainerId: string; gymId: string; slots: Array<{ date: string; slot: string }> }) => authed<BookingQuote>('POST', '/me/trainer-bookings/quote', body),
  book: (body: { trainerId: string; gymId: string; slots: Array<{ date: string; slot: string }> }) =>
    authed<{ bookings: TrainerBooking[]; paymentRequest: PaymentRequest | null }>('POST', '/me/trainer-bookings', body),
  myBookings: () => authed<TrainerBooking[] | { bookings: TrainerBooking[] }>('GET', '/me/trainer-bookings').then(r => Array.isArray(r) ? r : (r.bookings ?? [])),
  pickupGyms: () => authed<{ gyms: PickupGym[] }>('GET', '/shop/pickup-gyms').then(r => r.gyms),
  changeDelivery: (orderId: string, body: { deliveryMethod: 'home_delivery'; deliveryAddress: string } | { deliveryMethod: 'gym_pickup'; pickupGymId: string }) =>
    authed<{ ok: boolean; waiting: boolean }>('POST', `/me/shop-orders/${encodeURIComponent(orderId)}/delivery`, body),
  shopOrders: () => authed<ShopOrder[] | { orders: ShopOrder[] }>('GET', '/me/shop-orders').then(r => Array.isArray(r) ? r : (r.orders ?? [])),
  /** `network` is the wallet paid from; without it the server takes the network from the number (400 network_required when it cannot). */
  payByMobileMoney: (paymentId: string, phone: string, network?: MomoWallet | null) =>
    authed<PayReply>('POST', `/me/payments/${encodeURIComponent(paymentId)}/mobile-money`, network ? { phone, network } : { phone }),
  refreshMobileMoney: (paymentId: string) =>
    authed<PayReply>('POST', `/me/payments/${encodeURIComponent(paymentId)}/mobile-money/refresh`),
  /**
   * Bank checkout (CRDB | NMB). `otp` is the one-time code the member's bank gave them: it goes in this request body
   * and nowhere else (never stored, never logged, never in an address).
   */
  payByBank: (paymentId: string, body: { bank: string; accountNumber: string; phone: string; otp: string }) =>
    authed<PayReply>('POST', `/me/payments/${encodeURIComponent(paymentId)}/bank`, body),
  /** AzamPay's hosted payment page. `returnTo` is a name the server knows ("web"), never an address. */
  checkoutPage: (paymentId: string, body: { returnTo?: 'web'; language?: 'en' | 'sw' }) =>
    authed<PayReply>('POST', `/me/payments/${encodeURIComponent(paymentId)}/checkout-page`, body),
  /** Where the request stands, for every method (a server that lists `methods` has it). It settles nothing. */
  refreshPayment: (paymentId: string) =>
    authed<PayReply>('POST', `/me/payments/${encodeURIComponent(paymentId)}/refresh`),
};

// ── Custom gym passes (server flag GYM_CUSTOM_PASSES; docs/custom-gym-passes-api.md in fitflex-functions) ─────────────
export interface GymPassSnapshot { name: string; description?: string | null; category: PassCategory; priceTzs: number; durationValue: number; durationUnit: DurationUnit; beneficiaryLimit: number }
/** A person on a pass as its BUYER sees them: masked by the server, shown as given. */
export interface GymPassPersonView { id: string; slot: number; isPurchaser: boolean; status: string; you?: boolean; displayName: string | null; contactType: 'phone' | 'email' | null; contact: string | null }
export interface MyGymPassPurchase {
  id: string; status: 'pending_payment' | 'active' | 'expired' | 'cancelled'; plan: GymPassSnapshot; priceTzs: number; paymentRequestId: string | null;
  gym?: { id: string; name: string } | null; startsAt: string | null; expiresAt: string | null;
  beneficiaries?: GymPassPersonView[]; slots?: { used: number; limit: number };
}
export interface MyGymPassMembership {
  purchaseId: string; beneficiaryId: string; status: string; purchaseStatus: string; plan: GymPassSnapshot;
  gym?: { id: string; name: string } | null; startsAt: string | null; expiresAt: string | null;
}
export const memberGymPassApi = {
  /** Opening it also attaches the member to passes waiting on a contact they have verified (the server's rule). */
  mine: () => authed<{ purchased?: MyGymPassPurchase[]; memberships?: MyGymPassMembership[] }>('GET', '/me/gym-passes')
    .then(r => ({ purchased: r.purchased ?? [], memberships: r.memberships ?? [] })),
  /** One payment request for the whole pass. The price is the server's; `expectedPriceTzs` makes it refuse a stale one (409 price_changed). */
  purchase: (body: { planId: string; beneficiaries: Array<{ phone: string } | { email: string }>; termsVersion?: number; expectedPriceTzs: number }) =>
    authed<{ purchase: MyGymPassPurchase; paymentRequest: PaymentRequest }>('POST', '/me/gym-pass-purchases', body),
  cancel: (purchaseId: string) => authed<{ purchase: MyGymPassPurchase }>('POST', `/me/gym-pass-purchases/${encodeURIComponent(purchaseId)}/cancel`),
};

/** Mobile money can pay a FitFlex Pass now (the `mobileMoney` key is absent while the B6a flag is off: passes are payable). */
export function canPayPassByMobileMoney(o: PaymentOptions | null): boolean {
  return canPayByMobileMoney(o, 'FITFLEX_PASS');
}
/**
 * Whether mobile money can pay this product now. Without the `mobileMoney` key (the server's trainer, event and shop
 * switches off) only passes and gym plans are payable this way; trainer sessions then are not.
 */
export function canPayByMobileMoney(o: PaymentOptions | null, product: 'FITFLEX_PASS' | 'GYM_SUBSCRIPTION' | 'TRAINER_SERVICE' | 'EVENT_ORDER' | 'SHOP_ORDER'): boolean {
  if (!o?.enabled) return false;
  if (!o.mobileMoney) return product === 'FITFLEX_PASS' || product === 'GYM_SUBSCRIPTION';
  return o.mobileMoney.products.includes(product);
}

/** The wallets AzamPay takes, as the server expects them (`network` on POST /me/payments/:id/mobile-money), in the order offered. */
export const MOMO_WALLETS = ['Mpesa', 'Tigo', 'Airtel', 'Halopesa', 'Azampesa'] as const;
export type MomoWallet = typeof MOMO_WALLETS[number];
/**
 * The wallet a Tanzanian number most likely pays from, or null (the same table as the mobile app's momoWalletGuess).
 * ASSUMPTION: the prefixes follow the TCRA ranges; numbers port between networks, so this is only a starting choice the
 * member can change. AzamPesa is a wallet, not a number range: it is never guessed.
 */
export function momoWalletGuess(raw: string): MomoWallet | null {
  let d = raw.replace(/[^0-9]/g, '');
  if (d.startsWith('255')) d = d.slice(3); else if (d.startsWith('0')) d = d.slice(1);
  if (d.length < 2) return null;
  const p = d.slice(0, 2);
  if (['74', '75', '76'].includes(p)) return 'Mpesa';
  if (['65', '67', '71', '77'].includes(p)) return 'Tigo';
  if (['68', '69', '78'].includes(p)) return 'Airtel';
  if (['61', '62'].includes(p)) return 'Halopesa';
  return null;
}

/** The address of AzamPay's payment page, only if it is an https URL (anything else is not opened). */
export function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password ? u.toString() : null;
  } catch { return null; }
}
/** A payment request id as it may come back in an address (untrusted): letters, digits, `_` and `-` only. */
export function paymentIdFrom(raw: string | null): string | null {
  return raw && /^[A-Za-z0-9_-]{1,80}$/.test(raw) ? raw : null;
}

/** Today in East Africa as YYYY-MM-DD. */
export function eatToday(now = new Date()): string {
  return new Date(+now + 3 * 3600_000).toISOString().slice(0, 10);
}

/** A server text given as { en, sw } (or, in older answers, a plain string) in the page language. */
export function localText(v: { en?: string | null; sw?: string | null } | string | null | undefined, locale: 'en' | 'sw'): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v;
  return (locale === 'sw' ? v.sw || v.en : v.en || v.sw) || null;
}

/** "TSh 60,000": the glossary's display label in English and Swahili (TZS stays the code in data). */
export function formatTzs(n: number, locale: 'en' | 'sw'): string {
  return `TSh ${new Intl.NumberFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB').format(Math.round(n))}`;
}
/**
 * Time of day in East Africa. Swahili: the 12-hour clock with the part of the day ("2:05 mchana", glossary
 * 2026-10-20, the same helper as the events pages); English: 24-hour "14:05".
 */
export function formatTime(d: Date, locale: 'en' | 'sw'): string {
  return clock(d, 'Africa/Dar_es_Salaam', locale);
}
/** A trainer slot or an opening hour given as "HH:MM" (East Africa time), in the page's clock. */
export function formatSlot(hhmm: string, locale: 'en' | 'sw'): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  return formatTime(new Date(`2000-01-03T${m[1].padStart(2, '0')}:${m[2]}:00+03:00`), locale);
}
export function formatDate(iso: string | null | undefined, locale: 'en' | 'sw', withTime = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const day = new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam',
  }).format(d);
  return withTime ? `${day}, ${formatTime(d, locale)}` : day;
}
/** A number in the page's locale ("8.2" / "8,2" as Intl gives it). */
export function formatNumber(n: number, locale: 'en' | 'sw', digits = 1): string {
  return new Intl.NumberFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n);
}

// ── Slice 3: activity, challenges, events, account ────────────────────────────────────────────────────────────────
export interface Activity {
  id: string; type: string; source?: string | null; startedAt: string; durationMinutes?: number | null; activeMinutes?: number | null;
  distanceKm?: number | null; steps?: number | null; calories?: number | null; movingSeconds?: number | null; elevationGainM?: number | null;
  hasRoute?: boolean; notes?: string | null; deviceName?: string | null; workoutId?: string | null;
}
export interface Workout { id: string; name?: string | null; status: string; scheduledDate?: string | null; completedAt?: string | null; durationMinutes?: number | null }
export type RoutePoint = [number, number, number | null, number, number | null];
export interface Challenge {
  id: string; name: string; description?: string | null; type: string; target: number; startDate: string; endDate: string;
  mode: 'individual' | 'teams' | 'gym_vs_gym' | 'department' | string; phase: 'upcoming' | 'active' | 'ended' | 'cancelled' | string;
  joined: boolean; leaderboardOptIn: boolean; participantCount: number; rewards?: unknown; status?: string;
  teams: Array<{ id: string; name: string; gymId?: string | null }>; creator?: { type: string; id: string; name: string | null } | null;
}
export interface Leaderboard {
  individuals: Array<{ rank: number; name: string; progress: number; fraction: number; completed: boolean; you?: boolean }>;
  you?: { optedIn: boolean; rank: number; of: number; progress: number };
  /** Team standings (teams of 3+ only): averageCompletion is 0–1. */
  teams?: Array<{ teamId: string; name: string; rank: number; members: number; averageCompletion: number; total?: number }>;
  hiddenTeams?: number;
}
export interface CommsPrefs {
  inAppMarketing: boolean; pushMarketing: boolean; whatsappMarketing: boolean; smsMarketing: boolean;
  whatsappAvailable: boolean; smsAvailable: boolean; locale?: string | null;
}

export const memberApi3 = {
  activities: () => authed<Activity[] | { activities: Activity[] }>('GET', '/me/activities').then(r => Array.isArray(r) ? r : (r.activities ?? [])),
  activityRoute: (id: string) => authed<{ route: { segments: RoutePoint[][] } }>('GET', `/me/activities/${encodeURIComponent(id)}/route`).then(r => r.route?.segments ?? []),
  deleteActivity: (id: string) => authed<unknown>('DELETE', `/me/activities/${encodeURIComponent(id)}`),
  workouts: () => authed<Workout[] | { workouts: Workout[] }>('GET', '/me/workouts').then(r => Array.isArray(r) ? r : (r.workouts ?? [])),
  challenges: () => authed<{ challenges: Challenge[] }>('GET', '/me/challenges').then(r => r.challenges ?? []),
  challenge: (id: string) => authed<Challenge | { challenge: Challenge }>('GET', `/challenges/${encodeURIComponent(id)}`).then(r => ('challenge' in r && r.challenge ? r.challenge : r) as Challenge),
  joinChallenge: (id: string, body: { teamId?: string; gymId?: string; leaderboardOptIn: boolean }) => authed<unknown>('POST', `/challenges/${encodeURIComponent(id)}/join`, body),
  leaveChallenge: (id: string) => authed<unknown>('POST', `/challenges/${encodeURIComponent(id)}/leave`),
  setLeaderboardOptIn: (id: string, optIn: boolean) => authed<unknown>('PUT', `/challenges/${encodeURIComponent(id)}/leaderboard-opt-in`, { optIn }),
  leaderboard: (id: string) => authed<Leaderboard>('GET', `/challenges/${encodeURIComponent(id)}/leaderboard`),
  myGyms: () => authed<{ gyms: Array<{ gym: { id: string; name: string }; reasons: string[] }> }>('GET', '/me/gym-sharing').then(r => r.gyms ?? []),
  saveProfile: (body: { displayName?: string; email?: string }) => authed<unknown>('POST', '/me/profile', body),
  commsPrefs: () => authed<{ preferences: CommsPrefs } | CommsPrefs>('GET', '/me/communication-preferences').then(r => ('preferences' in r ? r.preferences : r) as CommsPrefs),
  setCommsPrefs: (body: Partial<Pick<CommsPrefs, 'inAppMarketing' | 'pushMarketing' | 'whatsappMarketing' | 'smsMarketing'>> & { locale?: string }) =>
    authed<unknown>('PUT', '/me/communication-preferences', body),
  deleteAccount: () => authed<{ ok: boolean }>('DELETE', '/me'),
};

// ── Events (module behind EVENTS_MODULE on the server and NEXT_PUBLIC_EVENTS_MODULE here) ─────────────────────────
export interface EventsOptions { discovery: boolean; registration: boolean; payment?: 'none' | 'manual' | 'provider'; waitlist?: { enabled: boolean } | null; consentTextVersion?: string; /** Event types beyond running races (src/lib/events-types.ts). */ moreTypes?: string[] }
export interface EventSummary {
  id: string; slug?: string; title: string; type?: string; startsAt: string; timezone?: string; availability: string;
  venue?: { name?: string | null; city?: string | null } | null; heroThumbUrl?: string | null; fromPriceTzs?: number | null; distancesM?: number[];
  organizer?: { name: string; verified?: boolean } | null;
}
export interface TicketType { id: string; name: string; priceTzs: number; availability: string; waitlist?: { state: string } | null }
export interface EventCategory { id: string; name: string; distanceM?: number | null; startsAt?: string | null; availability: string; remaining?: number | null; ticketTypes: TicketType[] }
export interface EventDetail extends EventSummary {
  description?: { en?: string | null; sw?: string | null } | null; heroImageUrl?: string | null; categories: EventCategory[];
  terms?: { en?: string | null; sw?: string | null } | null;
  venue?: { name?: string | null; city?: string | null; address?: string | null } | null; refundPolicy?: { preset?: string | null; text?: { en?: string | null; sw?: string | null } | null; generated?: { en?: string | null; sw?: string | null } | string | null } | null;
}
export interface Participant {
  ticketTypeId: string; firstName: string; lastName: string; phone?: string; email?: string; gender?: string; dateOfBirth?: string;
  emergencyContact?: { name: string; phone: string }; kitSize?: string; consentBasis: 'self';
}
export type FieldPolicy = 'required' | 'optional' | 'off';
export interface EventQuote {
  valid: boolean; quote: { currency: string; subtotalTzs: number; discountTzs: number; feesTzs: number; totalTzs: number; feeLabel?: string | null };
  participants: Array<{ index: number; ok: boolean; problems: Array<{ field: string; code: string }> }>; problems: Array<{ code: string }>;
  fields?: Record<string, FieldPolicy>; termsVersion?: string; consentText?: { version: string; self: { en?: string | null; sw?: string | null } | string };
}
export interface EventOrder { id: string; reference: string; status: string; totalTzs: number; holdExpiresAt?: string | null }
/** One of the member's own orders in the list; `event` is null when the event can no longer be shown. */
export interface EventOrderRow extends EventOrder { event?: EventSummary | null }
export interface EventTicket { registrationId: string; ticketId?: string | null; displayCode?: string | null; state: string; event: EventSummary; category?: { name: string } | null; ticketType?: { name: string } | null; kit?: { state: string } | null; /** The code is scanned on arrival (an event without a kit). */ doorCheckIn?: boolean }

export function newIdempotencyKey(): string {
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `m-${r}`;
}

export const eventsApi = {
  options: () => authed<EventsOptions>('GET', '/events/options'),
  /** `moreTypes`: the server offers events beyond running races and this page can show them. */
  list: (moreTypes = false) => authed<{ items: EventSummary[] }>('GET', `/events?${moreTypes ? 'moreTypes=1&' : ''}sort=soonest&limit=30`).then(r => r.items ?? []),
  detail: (id: string) => authed<EventDetail>('GET', `/events/${encodeURIComponent(id)}`),
  quote: (body: { eventId: string; lines: Array<{ ticketTypeId: string; quantity: number }>; participants: Participant[] }) =>
    authed<EventQuote>('POST', '/me/event-orders/quote', body),
  place: (key: string, body: { eventId: string; lines: Array<{ ticketTypeId: string; quantity: number }>; participants: Participant[]; acceptedTerms: true; consentTextVersion?: string; expectedTotalTzs: number }) =>
    authed<{ order: EventOrder }>('POST', '/me/event-orders', body, { 'Idempotency-Key': key }),
  /** A member's order: the body is empty; `next.payment` is "provider" (the phone prompt) or "none". */
  startPayment: (orderId: string, key: string) =>
    authed<{ next: { payment: string; paymentRequestId?: string | null }; order: EventOrder }>('POST', `/me/event-orders/${encodeURIComponent(orderId)}/payment`, {}, { 'Idempotency-Key': key }),
  /** Orders that still wait for their payment, newest first. */
  unpaidOrders: () => authed<{ items: EventOrderRow[] }>('GET', '/me/event-orders?status=awaiting_payment').then(r => r.items ?? []),
  /** One order: `next.paymentRequestId` is the payment already started for it, if there is one. */
  order: (orderId: string) =>
    authed<{ order: EventOrder; next?: { payment: string; paymentRequestId?: string | null } }>('GET', `/me/event-orders/${encodeURIComponent(orderId)}`),
  tickets: () => authed<{ items: EventTicket[] }>('GET', '/me/event-tickets').then(r => r.items ?? []),
  ticket: (registrationId: string) => authed<{ ticket: { displayCode: string; state: string }; qrPayload: string }>('GET', `/me/event-registrations/${encodeURIComponent(registrationId)}/ticket`),
  joinWaitlist: (eventId: string, body: { ticketTypeId: string; participants: Participant[]; consent: { accepted: true; textVersion?: string } }) =>
    authed<{ entry: { id: string; position?: number | null } }>('POST', `/me/events/${encodeURIComponent(eventId)}/waitlist`, body),
};
