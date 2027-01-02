// Marathon & Running Events, slice 2 (design spec docs/design/events-s2-organizer-and-discovery.md §2, §6, §7, §12,
// §14, §15). Pure helpers for the organizer area and the admin queue: no strings here, only i18n keys.
import {
  ApiError, type Bilingual, type DuplicatePolicy, type EventAllowedAction, type EventCategory, type EventCollectionPoint, type EventDocument,
  type EventOrderStatus, type EventPatch, type EventRefundPolicy, type EventRejectCode, type EventRegistrationStatus, type EventStatus, type EventTicketType, type EventType, type OrganizerRole,
  type OrganizerStatus, type ParticipantFieldKey, type ParticipantFieldPolicy, type ParticipantFields, type PayoutSchedule, type RefundPolicyPreset,
} from '@/lib/api';
import type { BadgeTone } from '@/lib/admin-utils';
import { messages, type Locale, type MessageKey } from '@/lib/i18n';
import { isMoreType, typeProfile, wordedKey } from '@/lib/events-types';

export { EVENT_TYPES, typeKey } from '@/lib/events-types';

/** Fill `{name}` placeholders. */
export const fmt = (text: string, vars: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));

export type Tone = BadgeTone | 'info';

// ── Organizer status (§2), text-first badges ──
export const ORGANIZER_STATUS: Record<OrganizerStatus, { key: MessageKey; tone: Tone }> = {
  draft: { key: 'organizer.status.draft', tone: 'gray' },
  pending_review: { key: 'organizer.status.pending_review', tone: 'warning' },
  active: { key: 'organizer.status.active', tone: 'success' },
  rejected: { key: 'organizer.status.rejected', tone: 'danger' },
  suspended: { key: 'organizer.status.suspended', tone: 'danger' },
};
export const ORGANIZER_ROLES: OrganizerRole[] = ['owner', 'admin', 'ops', 'finance', 'timing'];
/** Roles a staff invitation can carry (the owner is created with the organizer). */
export const INVITABLE_ROLES: OrganizerRole[] = ['admin', 'ops', 'finance', 'timing'];
export const roleKey = (role: string) => `organizer.role.${ORGANIZER_ROLES.includes(role as OrganizerRole) ? role : 'ops'}` as MessageKey;
export const roleDescKey = (role: OrganizerRole) => `organizer.role.${role}.desc` as MessageKey;
export const STAFF_STATUS: Record<string, { key: MessageKey; tone: Tone }> = {
  invited: { key: 'organizer.staff.status.invited', tone: 'warning' },
  active: { key: 'organizer.staff.status.active', tone: 'success' },
  removed: { key: 'organizer.staff.status.removed', tone: 'gray' },
};

/** Owner and admin manage events and staff; the organizer must be verified and not suspended (§2, §7.2). */
export const MANAGING_ROLES = new Set<OrganizerRole>(['owner', 'admin']);
export const canManageEvents = (status: OrganizerStatus | null | undefined, role: OrganizerRole | null | undefined) =>
  status === 'active' && !!role && MANAGING_ROLES.has(role);
/** The events list opens for verified and suspended organizers (read-only when suspended). */
export const eventsAreaOpen = (status: OrganizerStatus | null | undefined) => status === 'active' || status === 'suspended';
export const staffAreaOpen = (status: OrganizerStatus | null | undefined, role: OrganizerRole | null | undefined) =>
  status === 'active' && !!role && MANAGING_ROLES.has(role);

// ── Event status (§7.3) ──
export const EVENT_STATUSES: EventStatus[] = ['draft', 'submitted', 'published', 'registration_closed', 'in_progress', 'completed', 'cancelled', 'archived'];
export const EVENT_STATUS: Record<EventStatus, { key: MessageKey; tone: Tone }> = {
  draft: { key: 'events.status.draft', tone: 'gray' },
  submitted: { key: 'events.status.submitted', tone: 'warning' },
  published: { key: 'events.status.published', tone: 'success' },
  registration_closed: { key: 'events.status.registration_closed', tone: 'info' },
  in_progress: { key: 'events.status.in_progress', tone: 'brand' },
  completed: { key: 'events.status.completed', tone: 'default' },
  cancelled: { key: 'events.status.cancelled', tone: 'danger' },
  archived: { key: 'events.status.archived', tone: 'gray' },
};
export const eventStatusOf = (status: string | null | undefined) => EVENT_STATUS[(status ?? 'draft') as EventStatus] ?? EVENT_STATUS.draft;
/** Editable statuses: drafts autosave; published and later save explicitly (§6.2, §7.4). */
export const isEditableStatus = (status: EventStatus | null | undefined) => status === 'draft' || status === 'published';
export const isPublishedLike = (status: EventStatus | null | undefined) => status === 'published' || status === 'registration_closed' || status === 'in_progress';

// ── Reasons (§7.2) ──
export const REJECT_REASONS = ['incomplete_details', 'permit_missing', 'pricing_unclear', 'terms_unclear', 'duplicate_event', 'policy_violation', 'other'] as const;
export const rejectReasonKey = (reason: string) => `admin.events.rejectReason.${(REJECT_REASONS as readonly string[]).includes(reason) ? reason : 'other'}` as MessageKey;
export const CANCEL_REASONS = ['weather', 'permit', 'safety', 'low_turnout', 'organizer_decision', 'other'] as const;
export const cancelReasonKey = (reason: string) => `events.cancel.reason.${(CANCEL_REASONS as readonly string[]).includes(reason) ? reason : 'other'}` as MessageKey;
/** Backend audit `action` names (rows carry `events.<name>`); approve writes `published`. Unknown codes show as given. */
export const AUDIT_ACTIONS = [
  'organizer_created', 'organizer_status', 'event_created', 'event_updated', 'submitted', 'withdrawn', 'published', 'rejected', 'cancelled',
  'completed', 'archived', 'started', 'registration_closed', 'deleted', 'staff_invited', 'staff_removed', 'staff_role_changed', 'order_cancelled',
  // Events S7: offline desks, waitlist, incident controls, hardening jobs.
  'admin_registration_state_changed', 'rewards_eligible_changed', 'kit_offline_device_prepared', 'kit_offline_device_revoked', 'kit_offline_snapshot', 'kit_offline_synced', 'kit_offline_checked', 'kit_offline_invalid_burst', 'kit_offline_bib_assigned', 'kit_offline_bib_exception', 'kit_manual_collected', 'bib_assigned', 'organizer_status_corrected', 'alerts_sent', 'waitlist_joined', 'waitlist_offered', 'waitlist_left', 'waitlist_removed', 'waitlist_closed', 'waitlist_organizer_toggled', 'api_access_changed', 'admin_api_clients_revoked', 'admin_webhooks_disabled', 'registration_anonymised',
  // Money and messages on an event's own audit (live test 2026-12-15).
  'refund_batch_created', 'cancellation_notified', 'claim_invitations_sent', 'claim_invitation_resent', 'payment_cancelled', 'order_repaired',
  // A purchaser cancelling a paid place (live test 2026-12-16).
  'registration_cancelled_paid',
  // The purchaser gave a paid, unclaimed place to someone else (place handover, D86–D89).
  'participant_changed',
  // A new draft made from an earlier event.
  'event_copied',
] as const;
export const AUDIT_ACTION_PREFIX = 'events.';
export const auditActionName = (code: string) => code.replace(/^events\./, '');
export const auditActionLabel = (code: string, t: (k: MessageKey) => string) => {
  const name = auditActionName(code);
  if ((AUDIT_ACTIONS as readonly string[]).includes(name)) return t(`admin.events.audit.action.${name}` as MessageKey);
  // A code with no label yet reads as words ("refund_batch_created" → "Refund batch created"), never as the raw code.
  const words = name.replace(/[._]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : code;
};
/**
 * The Reason column of an event audit row. Cancellations carry a cancel reason (organizer_decision, weather…), rejections a
 * reject reason; the note is either text or { en, sw } and is shown in the reader's language.
 */
export const auditReasonText = (row: { action: string; reason: string | null; note: unknown }, t: (k: MessageKey) => string, locale: string) => {
  const name = auditActionName(row.action);
  // A purchaser's own cancellation (changed_mind, wrong_details…) or an order closed by FitFlex (admin): the order's reasons.
  if (ORDER_REASON_ACTIONS.includes(name)) return [row.reason ? t(closeReasonKey(row.reason)) : null, noteText(row.note, locale)].filter(Boolean).join(' · ') || '—';
  const isCancel = name === 'cancelled' || ((CANCEL_REASONS as readonly string[]).includes(row.reason ?? '') && !(REJECT_REASONS as readonly string[]).includes(row.reason ?? ''));
  const reason = row.reason ? t(isCancel ? cancelReasonKey(row.reason) : rejectReasonKey(row.reason)) : null;
  return [reason, noteText(row.note, locale)].filter(Boolean).join(' · ') || '—';
};
/** Audit actions whose reason is an order's close reason (MEMBER_CANCEL_REASONS, admin, expired…), not an event's. */
const ORDER_REASON_ACTIONS = ['registration_cancelled_paid', 'order_cancelled'];
/** An audit note: text, or { en, sw } shown in the reader's language. */
const noteText = (n: unknown, locale: string) => {
  const [first, second] = locale === 'sw' ? ['sw', 'en'] : ['en', 'sw'];
  const note = typeof n === 'string' ? n.trim()
    : n && typeof n === 'object' ? String((n as Record<string, unknown>)[first] || (n as Record<string, unknown>)[second] || '').trim()
    : '';
  return note || null;
};
/** D24 (S4 §6.7): all five presets are offered. */
export const POLICY_PRESETS: RefundPolicyPreset[] = ['no_refund', 'refund_until_close', 'full_until_days', 'tiered', 'custom'];
/** Server-side bounds (S4 §3.12.1): `days` 1..365; `tiered` 1..3 steps. */
export const POLICY_DAYS_MAX = 365;
export const POLICY_TIERS_MAX = 3;

/** `allowedActions` vocabulary (§7.2) and the i18n key of each button. */
export const ACTION_KEYS: Record<EventAllowedAction, MessageKey> = {
  submit: 'events.review.submit', withdraw: 'events.withdraw.action', cancel: 'events.cancel.action', complete: 'events.complete.action',
  archive: 'events.archive.action', delete: 'events.delete.action', edit: 'events.review.edit', approve: 'admin.events.approve', reject: 'admin.events.reject',
};
/** Lifecycle actions shown as buttons (edit and submit live in the wizard itself). */
export const LIFECYCLE_ACTIONS: EventAllowedAction[] = ['withdraw', 'cancel', 'complete', 'archive', 'delete'];

/** Fields whose change on a published event notifies participants (§7.4). Paths as in EventChange.fields. */
export const MATERIAL_FIELDS = [
  'startsAt', 'endsAt', 'timezone', 'venue.name', 'venue.address', 'venue.lat', 'venue.lng', 'routeUrl', 'routeImageUrl',
  'categories.distanceM', 'categories.startsAt', 'categories.ticketTypes.priceTzs', 'registrationClosesAt', 'refundPolicy',
  // S3 §6.4: what members must enter changes with these (ORG-007).
  'participantFields', 'duplicatePolicy',
] as const;

// ── Error codes surfaced to people (§14.6) ──
export const EVENTS_ERRORS: Record<string, MessageKey> = {
  feature_disabled: 'events.unavailable.title',
  event_not_found: 'events.error.event_not_found',
  not_your_organizer: 'events.error.not_your_organizer',
  organizer_not_active: 'events.error.organizer_not_active',
  organizer_suspended: 'events.error.organizer_suspended',
  forbidden_role: 'organizer.forbidden.body',
  invalid_transition: 'events.error.invalid_transition',
  version_conflict: 'events.wizard.conflict',
  event_invalid: 'events.error.event_invalid',
  change_note_required: 'events.material.title',
  has_registrations: 'events.cancel.hasRegistrations',
  organizer_exists: 'events.error.organizer_exists',
  persona_not_allowed: 'organizer.intro.notAllowed',
  already_staff: 'organizer.staff.alreadyStaff',
  invalid_contact: 'organizer.staff.invalidContact',
  cannot_invite_self: 'organizer.staff.cannotInviteSelf',
  cannot_remove_owner: 'events.error.cannot_remove_owner',
  kyc_incomplete: 'events.error.kyc_incomplete',
  rate_limited: 'events.error.rate_limited',
  invalid_role: 'events.error.invalid_role',
  staff_not_found: 'events.error.staff_not_found',
  cannot_remove_self: 'events.error.cannot_remove_self',
  invalid_email: 'events.validation.email',
  invalid_timezone: 'events.error.invalid_timezone',
  // S5 (spec events-s5-venue-api-and-webhooks §10.1 and the port list at its end).
  not_event_ticket: 'errors.events.not_event_ticket',
  already_collected: 'errors.events.already_collected',
  payout_schedule_locked: 'errors.events.payout_schedule_locked',
  preview_stale: 'errors.events.preview_stale',
  cursor_expired: 'errors.events.cursor_expired',
  bib_taken: 'errors.events.bib_taken',
  bib_already_assigned: 'errors.events.bib_already_assigned',
  bib_invalid: 'errors.events.bib_invalid',
  ticket_revoked: 'errors.events.ticket_revoked',
  registration_unpaid: 'errors.events.registration_unpaid',
  collection_point_required: 'errors.events.collection_point_required',
  manual_reason_required: 'errors.events.manual_reason_required',
  request_in_progress: 'errors.events.request_in_progress',
  invalid_scope: 'errors.events.invalid_scope',
  scope_not_available: 'errors.events.scope_not_available',
  invalid_url: 'errors.events.invalid_url',
  already_corrected: 'errors.events.already_corrected',
  ticket_not_issued: 'errors.events.ticket_not_issued',
  collection_not_found: 'errors.events.collection_not_found',
  assignment_not_found: 'errors.events.assignment_not_found',
  already_released: 'errors.events.already_released',
  bulk_not_applicable: 'errors.events.bulk_not_applicable',
  import_has_errors: 'errors.events.import_has_errors',
  csv_invalid: 'errors.events.csv_invalid',
  csv_header_invalid: 'errors.events.csv_header_invalid',
  export_too_large: 'errors.events.export_too_large',
  client_limit_reached: 'errors.events.client_limit_reached',
  endpoint_limit_reached: 'errors.events.endpoint_limit_reached',
  client_not_active: 'errors.events.client_not_active',
  client_not_found: 'errors.events.client_not_found',
  endpoint_not_found: 'errors.events.endpoint_not_found',
  delivery_not_found: 'errors.events.delivery_not_found',
  already_delivered: 'errors.events.already_delivered',
  verification_failed: 'errors.events.verification_failed',
  invalid_event_type: 'errors.events.invalid_event_type',
  reason_required: 'errors.events.reason_required',
  collection_point_invalid: 'errors.events.collection_point_invalid',
  payload_too_large: 'errors.events.payload_too_large',
  invalid_payload: 'errors.events.invalid_payload',
  query_too_short: 'errors.events.query_too_short',
  api_access_not_enabled: 'integrations.clients.notEnabled',
  // S3 §3.17 (registration and orders).
  idempotency_key_required: 'events.error.idempotency_key_required',
  idempotency_key_reused: 'events.error.idempotency_key_reused',
  participant_invalid: 'events.error.participant_invalid',
  terms_not_accepted: 'events.error.terms_not_accepted',
  consent_version_stale: 'events.error.consent_version_stale',
  too_many_participants: 'events.error.too_many_participants',
  price_changed: 'events.error.price_changed',
  capacity_unavailable: 'events.error.capacity_unavailable',
  quantity_out_of_range: 'events.error.quantity_out_of_range',
  event_not_open: 'events.error.event_not_open',
  registration_closed: 'events.error.registration_closed',
  sale_not_open: 'events.error.sale_not_open',
  sale_closed: 'events.error.sale_closed',
  ticket_type_inactive: 'events.error.ticket_type_inactive',
  category_inactive: 'events.error.category_inactive',
  order_not_found: 'events.error.order_not_found',
  registration_not_found: 'events.error.registration_not_found',
  invalid_reason: 'events.error.invalid_reason',
  remove_whole_line: 'events.error.remove_whole_line',
  team_not_found: 'events.error.team_not_found',
  team_full: 'events.error.team_full',
  team_disbanded: 'events.error.team_disbanded',
  team_name_taken: 'events.error.team_name_taken',
  claim_token_invalid: 'events.error.claim_token_invalid',
  claim_token_expired: 'events.error.claim_token_expired',
  claim_not_verified: 'events.error.claim_not_verified',
  already_claimed: 'events.error.already_claimed',
  claim_own_contact: 'events.error.claim_own_contact',
  registration_closed_state: 'events.error.registration_closed_state',
  organization_not_active: 'events.error.organization_not_active',
  organization_not_allowed: 'events.error.organization_not_allowed',
  too_many_rows: 'events.error.too_many_rows',
  invalid_lines: 'events.error.invalid_lines',
  participants_mismatch: 'events.error.participant_invalid',
  invalid_participant: 'events.error.participant_invalid',
  already_closed: 'events.error.invalid_transition_order',
  raw_text_too_long: 'events.error.raw_text_too_long',
  field_too_long: 'events.error.field_too_long',
  invalid_text: 'events.error.invalid_text',
  expected_total_required: 'events.error.price_changed',
  hold_limit_reached: 'events.error.capacity_unavailable',
  // S4 §3.17 (payments, cancellation and refunds) that a portal surface can receive.
  payment_mode_mismatch: 'events.error.payment_mode_mismatch',
  order_not_payable: 'events.error.order_not_payable',
  hold_expired: 'events.error.hold_expired',
  payment_in_progress: 'events.error.payment_in_progress',
  payment_submitted: 'events.error.payment_submitted',
  unsupported_currency: 'events.error.unsupported_currency',
  tickets_unavailable: 'events.error.tickets_unavailable',
  payment_reference_required: 'events.error.payment_reference_required',
  payment_reference_invalid: 'events.error.payment_reference_invalid',
  payment_reference_duplicate: 'events.error.payment_reference_duplicate',
  too_many_attempts: 'events.error.too_many_attempts',
  event_unavailable: 'events.error.event_unavailable',
  refund_changed: 'events.error.refund_changed',
  refund_in_progress: 'events.error.refund_in_progress',
  cancellation_window_closed: 'events.error.cancellation_window_closed',
  event_cancelled: 'events.error.event_cancelled',
  purchaser_only: 'events.error.purchaser_only',
  refundable_changed: 'events.error.refundable_changed',
  payment_not_unfulfilled: 'events.error.payment_not_unfulfilled',
  resend_limit_reached: 'events.error.resend_limit_reached',
  not_payable_by_role: 'events.error.not_payable_by_role',
  order_not_confirmed: 'events.error.order_not_confirmed',
  note_required: 'events.error.note_required',
  policy_not_evaluable: 'money2.err.policy_not_evaluable',
  payments_scope_required: 'money2.err.payments_scope_required',
  forbidden: 'money2.err.forbidden',
  event_payment_change_not_allowed: 'money2.err.event_payment_change_not_allowed',
  // Backend #270 (final contract check)
  expected_refundable_required: 'money2.err.expected_refundable_required',
  payment_held_mismatch: 'money2.err.payment_held_mismatch',
  payment_refunded_or_closed: 'money2.err.payment_refunded_or_closed',
  places_not_cancelled: 'money2.err.places_not_cancelled',
  refund_recipient_missing: 'money2.err.refund_recipient_missing',
  refund_already_exists: 'money2.err.refund_already_exists',
  nothing_to_repair: 'money2.err.nothing_to_repair',
  event_not_cancelled: 'money2.err.event_not_cancelled',
  batch_changed: 'money2.err.batch_changed',
  expected_totals_required: 'money2.err.expected_totals_required',
  batch_failed: 'money2.err.batch_failed',
  amount_required: 'money2.err.amount_required',
  amount_mismatch: 'money2.err.amount_mismatch',
};
export const errorCode = (err: unknown): string | null =>
  err instanceof ApiError ? ((err.body as { error?: string } | null)?.error ?? null) : null;
export const errorBody = <T = Record<string, unknown>>(err: unknown): (T & { error?: string }) | null =>
  err instanceof ApiError ? ((err.body as (T & { error?: string }) | null) ?? null) : null;
/** The i18n key for a refusal, else the generic one. */
export const errorKey = (err: unknown): MessageKey => EVENTS_ERRORS[errorCode(err) ?? ''] ?? 'common.somethingWrong';
/** The same for a bare code string (e.g. `batch.error` inside a 200 answer). */
export const errorKeyOfCode = (code: string | null | undefined): MessageKey => EVENTS_ERRORS[code ?? ''] ?? 'common.somethingWrong';
export const isForbidden = (err: unknown) => {
  const code = errorCode(err);
  return err instanceof ApiError && (err.status === 403 || code === 'not_your_organizer' || code === 'forbidden' || code === 'forbidden_role' || code === 'acl_forbidden');
};
export const isFeatureOff = (err: unknown) => errorCode(err) === 'feature_disabled';
export const isNoOrganizer = (err: unknown) => errorCode(err) === 'no_organizer';
/** Account types the server lets request an organizer (POST /me/organizer, CAN_BECOME_ORGANIZER); staff logins never can. */
const CAN_REQUEST_ORGANIZER = new Set(['member', 'trainer', 'gym_operator', 'vendor']);
export const canRequestOrganizer = (user: { userType?: string; portalUser?: boolean } | null | undefined) =>
  !!user && CAN_REQUEST_ORGANIZER.has(user.userType ?? '') && user.portalUser !== true;

// ── Dates in the event's timezone (§12) ──
const intlLocale = (locale: Locale) => (locale === 'sw' ? 'sw-TZ' : 'en-GB');
const safeTz = (tz: string | null | undefined) => {
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined }); return tz || 'Africa/Dar_es_Salaam'; } catch { return 'Africa/Dar_es_Salaam'; }
};
/** "EAT" from the zone when the payload has no abbreviation. */
/** Swahili clock: 12-hour with the part of the day ("2:05 mchana"); English keeps the 24-hour clock. */
export function clock(d: Date, zone: string | undefined, locale: Locale): string {
  if (locale !== 'sw') return d.toLocaleTimeString(intlLocale(locale), { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone });
  const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).formatToParts(d);
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 0) % 24;
  const m = parts.find(p => p.type === 'minute')?.value ?? '00';
  const part = h >= 5 && h < 12 ? 'asubuhi' : h >= 12 && h < 16 ? 'mchana' : h >= 16 && h < 19 ? 'jioni' : 'usiku';
  return `${h % 12 || 12}:${m} ${part}`;
}
export function tzAbbr(tz: string | null | undefined, at: Date = new Date(), given?: string | null) {
  if (given) return given;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: safeTz(tz), timeZoneName: 'short' }).formatToParts(at);
  return parts.find(p => p.type === 'timeZoneName')?.value ?? '';
}
/** "Sat 14 Mar 2027, 06:30 EAT" / "Jumamosi 14 Mac 2027, 06:30 EAT". */
export function eventDateTime(iso: string | null | undefined, tz: string | null | undefined, locale: Locale, abbr?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const zone = safeTz(tz);
  // "Sat 14 Mar 2027" (no comma after the weekday, as the spec writes it).
  const day = d.toLocaleDateString(intlLocale(locale), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: zone }).replace(/^([^\d,]+),\s*/, '$1 ');
  const time = clock(d, zone, locale);
  return `${day}, ${time} ${tzAbbr(zone, d, abbr)}`.trim();
}
/** "06:30" in the event's zone, for the "= 06:30 EAT" hint next to a local-time field. */
export function eventTime(iso: string | null | undefined, tz: string | null | undefined, locale: Locale) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return clock(d, safeTz(tz), locale);
}
export function eventDay(iso: string | null | undefined, tz: string | null | undefined, locale: Locale) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: safeTz(tz) });
}
/** "2 h ago" style, via Intl.RelativeTimeFormat. */
export function relativeTime(iso: string | null | undefined, locale: Locale, now = Date.now()) {
  const ms = Date.parse(iso ?? '');
  if (!Number.isFinite(ms)) return '—';
  const rtf = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: 'auto' });
  const diff = (ms - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86_400 * 30) return rtf.format(Math.round(diff / 86_400), 'day');
  return rtf.format(Math.round(diff / (86_400 * 30)), 'month');
}
export const clockTime = (d: Date, locale: Locale) => clock(d, undefined, locale);
/** "5K 10K 21K" from metres; empty for a category without a distance (a class, a meet-up). */
export const distanceLabel = (m: number | null | undefined) => {
  if (m == null) return '';
  const km = m / 1000;
  const n = Number.isInteger(km) ? String(km) : km.toFixed(1).replace(/\.0$/, '');
  return `${n}K`;
};

// ── Money (D4): whole shillings ──
/** "25,000" / "25000" → 25000; blank → null; anything else (decimals, letters) → NaN. */
export function parseShillings(text: string): number | null {
  const s = text.trim().replace(/,/g, '').replace(/\s/g, '');
  if (!s) return null;
  if (!/^\d+$/.test(s)) return Number.NaN;
  return Number(s);
}
export const formatShillings = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '' : new Intl.NumberFormat('en-US').format(n));

// ── Contacts ──
/** "+255 7•• ••• 123" / "a•••@example.com" when the server did not mask already. */
export function maskContact(value: string | null | undefined) {
  if (!value) return '—';
  if (value.includes('•')) return value;
  if (value.includes('@')) { const [u, d] = value.split('@'); return `${u.slice(0, 1)}•••@${d}`; }
  let digits = value.replace(/\D/g, '');
  // A local Tanzanian number ("0712 345 678") reads as +255 7•• ••• 678, like the server's own masking.
  if (digits.length === 10 && digits.startsWith('0')) digits = `255${digits.slice(1)}`;
  if (digits.length >= 9) return `+${digits.slice(0, 3)} ${digits.slice(3, 4)}•• ••• ${digits.slice(-3)}`;
  return value;
}
export const TZ_PHONE = /^(\+?255|0)[67]\d{8}$/;
export const normalisePhoneInput = (raw: string) => raw.trim().replace(/[\s\-().]/g, '');
export const isTzPhone = (raw: string) => TZ_PHONE.test(normalisePhoneInput(raw));
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) && v.length <= 254;
export const isHttps = (v: string) => /^https:\/\/\S+$/i.test(v.trim());

// ── Wizard (§6.2) ──
export const WIZARD_STEPS = ['basics', 'venue', 'categories', 'tickets', 'kit', 'terms', 'review'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];
/** The name of a step, in the words of this kind of event ("Sessions" for a class). */
export const stepKey = (step: WizardStep, type?: string | null) => wordedKey(`events.wizard.step.${step}` as MessageKey, typeProfile(type).words);
/** The steps this event goes through: a class or a meet-up has nothing to hand out, so no kit step (unless it already has one). */
export const wizardStepsFor = (form: Pick<EventForm, 'type' | 'hasKit'>): WizardStep[] => WIZARD_STEPS.filter(s => s !== 'kit' || typeProfile(form.type).kit || form.hasKit);

let uidN = 0;
export const uid = () => `u${Date.now().toString(36)}${(uidN++).toString(36)}`;

export type TicketForm = { id?: string; uid: string; name: string; priceText: string; capacity: string; noLimit: boolean; saleOpensAt: string; saleClosesAt: string; minPerOrder: string; maxPerOrder: string };
export type CategoryForm = { id?: string; uid: string; name: string; distanceKm: string; startsAt: string; capacity: string; noLimit: boolean; eligibilityEn: string; eligibilitySw: string; minAge: string; ticketTypes: TicketForm[] };
export type PointForm = { id?: string; uid: string; name: string; address: string; lat: number | null; lng: number | null; windows: Array<{ opensAt: string; closesAt: string }>; instructionsEn: string; instructionsSw: string };
export type SponsorForm = { id?: string; uid: string; name: string; logoUrl: string; url: string };
export type ScheduleForm = { id?: string; uid: string; at: string; labelEn: string; labelSw: string };
export type PolicyTierForm = { uid: string; daysBefore: string; percent: string };
export type EventForm = {
  title: string; type: EventType | ''; descriptionEn: string; descriptionSw: string; timezone: string;
  startsAt: string; endsAt: string; registrationOpensAt: string; registrationClosesAt: string; heroImageUrl: string; heroThumbUrl: string; coverAlt: string;
  venueName: string; venueAddress: string; venueCity: string; venueRegion: string; lat: number | null; lng: number | null; outsideTz: boolean;
  routeUrl: string; routeImageUrl: string; routeImageAlt: string; accessEn: string; accessSw: string;
  categories: CategoryForm[];
  hasKit: boolean; collectionPoints: PointForm[]; inclusionsEn: string; inclusionsSw: string;
  termsEn: string; termsSw: string; policyPreset: RefundPolicyPreset | ''; policyEn: string; policySw: string;
  /** S4 §6.7: `full_until_days` and `tiered` inputs, kept as typed. */
  policyDays: string; policyTiers: PolicyTierForm[];
  contactEmail: string; contactPhone: string; contactWhatsapp: string; sponsors: SponsorForm[]; schedule: ScheduleForm[];
  /** S3 §6.4: the organizer's choices as typed; `effectiveParticipantFields` applies the locked rules. */
  participantFields: Required<ParticipantFields>; duplicatePolicy: DuplicatePolicy;
  /** S5 §3: nothing pre-selected; required at submit, sent with step 4 while the event is a draft. */
  payoutSchedule: PayoutSchedule | '';
};

// ── Participant details (S3 §3.3, §6.4) ──
export const PARTICIPANT_FIELD_KEYS: ParticipantFieldKey[] = ['phone', 'email', 'dateOfBirth', 'gender', 'emergencyContact', 'kitSize'];
export const FIELD_POLICIES: ParticipantFieldPolicy[] = ['required', 'optional', 'off'];
export const DEFAULT_PARTICIPANT_FIELDS: Required<ParticipantFields> = { phone: 'required', email: 'optional', dateOfBirth: 'off', gender: 'off', emergencyContact: 'optional', kitSize: 'off' };
export const DUPLICATE_POLICIES: DuplicatePolicy[] = ['one_per_category', 'allow'];
export const hasMinAge = (form: Pick<EventForm, 'categories'>) => form.categories.some(c => c.minAge.trim() !== '' && Number(c.minAge) > 0);
export const minAgeCategory = (form: Pick<EventForm, 'categories'>) => form.categories.find(c => c.minAge.trim() !== '' && Number(c.minAge) > 0)?.name.trim() ?? '';
/** §3.3 rules on top of the typed choices: DOB is required when any category has a minimum age; kit size is off without a kit. */
export function effectiveParticipantFields(form: Pick<EventForm, 'participantFields' | 'categories' | 'hasKit'>): Required<ParticipantFields> {
  const f = { ...DEFAULT_PARTICIPANT_FIELDS, ...form.participantFields };
  if (hasMinAge(form)) f.dateOfBirth = 'required';
  if (!form.hasKit) f.kitSize = 'off';
  return f;
}
const fieldsFromDoc = (doc: Pick<EventDocument, 'participantFields' | 'categories' | 'kitProvided'>): Required<ParticipantFields> => {
  const typed = { ...DEFAULT_PARTICIPANT_FIELDS, ...(doc.participantFields ?? {}) };
  // The §3.3 defaults for a document that never saved these: kit size is optional once a kit exists.
  if (!doc.participantFields?.kitSize && doc.kitProvided) typed.kitSize = 'optional';
  return typed;
};

export const newPolicyTier = (previous?: PolicyTierForm): PolicyTierForm => ({ uid: uid(), daysBefore: '', percent: previous?.percent ?? '' });
export const newTicket = (): TicketForm => ({ uid: uid(), name: '', priceText: '', capacity: '', noLimit: true, saleOpensAt: '', saleClosesAt: '', minPerOrder: '1', maxPerOrder: '10' });
export const newCategory = (): CategoryForm => ({ uid: uid(), name: '', distanceKm: '', startsAt: '', capacity: '', noLimit: true, eligibilityEn: '', eligibilitySw: '', minAge: '', ticketTypes: [newTicket()] });
export const newPoint = (): PointForm => ({ uid: uid(), name: '', address: '', lat: null, lng: null, windows: [{ opensAt: '', closesAt: '' }], instructionsEn: '', instructionsSw: '' });
export const newSponsor = (): SponsorForm => ({ uid: uid(), name: '', logoUrl: '', url: '' });
export const newScheduleItem = (): ScheduleForm => ({ uid: uid(), at: '', labelEn: '', labelSw: '' });

export function emptyForm(timezone = 'Africa/Dar_es_Salaam'): EventForm {
  return {
    title: '', type: '', descriptionEn: '', descriptionSw: '', timezone, startsAt: '', endsAt: '', registrationOpensAt: '', registrationClosesAt: '',
    heroImageUrl: '', heroThumbUrl: '', coverAlt: '', venueName: '', venueAddress: '', venueCity: '', venueRegion: '', lat: null, lng: null, outsideTz: false,
    routeUrl: '', routeImageUrl: '', routeImageAlt: '', accessEn: '', accessSw: '', categories: [], hasKit: false, collectionPoints: [],
    inclusionsEn: '', inclusionsSw: '', termsEn: '', termsSw: '', policyPreset: '', policyEn: '', policySw: '', policyDays: '', policyTiers: [], contactEmail: '', contactPhone: '',
    contactWhatsapp: '', sponsors: [], schedule: [], participantFields: { ...DEFAULT_PARTICIPANT_FIELDS }, duplicatePolicy: 'one_per_category', payoutSchedule: '',
  };
}

/** Is any ticket sold for money? */
export const hasPaidTicket = (form: Pick<EventForm, 'categories'>) => form.categories.some(c => c.ticketTypes.some(tt => (parseShillings(tt.priceText) ?? 0) > 0));
/** An added type with only free tickets has no sales to pay out and no money to give back: neither is asked for (server: freeLight). */
export const needsMoneyTerms = (form: Pick<EventForm, 'type' | 'categories'>) => !isMoreType(form.type) || hasPaidTicket(form);
/** Another type: what the new one does not have goes away with it (the server clears the distances itself). */
export const withType = (form: EventForm, type: EventType): Partial<EventForm> => ({
  type, ...(typeProfile(type).kit ? {} : { hasKit: false, collectionPoints: [] }), ...(typeProfile(type).route ? {} : { routeUrl: '', routeImageUrl: '', routeImageAlt: '' }),
});

const s = (v: unknown) => (v == null ? '' : String(v));
const kmText = (m: number | null | undefined) => (m == null ? '' : String(Math.round(m / 100) / 10));
/** The server document as the form edits it. */
export function formFromDoc(doc: EventDocument): EventForm {
  const hasKit = typeof doc.kitProvided === 'boolean' ? doc.kitProvided : doc.collectionPoints.length > 0 || !!(doc.inclusions?.en || doc.inclusions?.sw);
  return {
    title: s(doc.title), type: doc.type ?? '', descriptionEn: s(doc.description?.en), descriptionSw: s(doc.description?.sw), timezone: doc.timezone || 'Africa/Dar_es_Salaam',
    startsAt: s(doc.startsAt), endsAt: s(doc.endsAt), registrationOpensAt: s(doc.registrationOpensAt), registrationClosesAt: s(doc.registrationClosesAt),
    heroImageUrl: s(doc.heroImageUrl), heroThumbUrl: s(doc.heroThumbUrl), coverAlt: s(doc.coverAlt),
    venueName: s(doc.venue?.name), venueAddress: s(doc.venue?.address), venueCity: s(doc.venue?.city), venueRegion: s(doc.venue?.region),
    lat: doc.venue?.lat ?? null, lng: doc.venue?.lng ?? null, outsideTz: doc.venue?.lat != null && !inTanzania(doc.venue.lat, doc.venue.lng ?? 0),
    routeUrl: s(doc.routeUrl), routeImageUrl: s(doc.routeImageUrl), routeImageAlt: s(doc.routeImageAlt), accessEn: s(doc.accessibility?.en), accessSw: s(doc.accessibility?.sw),
    categories: (doc.categories ?? []).map(c => ({
      id: c.id, uid: c.id ?? uid(), name: s(c.name), distanceKm: kmText(c.distanceM), startsAt: s(c.startsAt), capacity: c.capacity == null ? '' : String(c.capacity), noLimit: c.capacity == null,
      eligibilityEn: s(c.eligibility?.en), eligibilitySw: s(c.eligibility?.sw), minAge: c.minAge == null ? '' : String(c.minAge),
      ticketTypes: (c.ticketTypes ?? []).map(tt => ({
        id: tt.id, uid: tt.id ?? uid(), name: s(tt.name), priceText: formatShillings(tt.priceTzs), capacity: tt.capacity == null ? '' : String(tt.capacity), noLimit: tt.capacity == null,
        saleOpensAt: s(tt.saleOpensAt), saleClosesAt: s(tt.saleClosesAt), minPerOrder: String(tt.minPerOrder ?? 1), maxPerOrder: String(tt.maxPerOrder ?? 10),
      })),
    })),
    hasKit, collectionPoints: (doc.collectionPoints ?? []).map(p => ({
      id: p.id, uid: p.id ?? uid(), name: s(p.name), address: s(p.address), lat: p.lat ?? null, lng: p.lng ?? null,
      windows: p.windows?.length ? p.windows.map(w => ({ opensAt: s(w.opensAt), closesAt: s(w.closesAt) })) : [{ opensAt: '', closesAt: '' }],
      instructionsEn: s(p.instructions?.en), instructionsSw: s(p.instructions?.sw),
    })),
    inclusionsEn: s(doc.inclusions?.en), inclusionsSw: s(doc.inclusions?.sw),
    termsEn: s(doc.terms?.en), termsSw: s(doc.terms?.sw), policyPreset: doc.refundPolicy?.preset ?? '', policyEn: s(doc.refundPolicy?.text?.en), policySw: s(doc.refundPolicy?.text?.sw),
    policyDays: doc.refundPolicy?.days == null ? '' : String(doc.refundPolicy.days),
    policyTiers: (doc.refundPolicy?.tiers ?? []).map(tier => ({ uid: uid(), daysBefore: String(tier.daysBefore), percent: String(tier.percent) })),
    contactEmail: s(doc.contact?.email), contactPhone: s(doc.contact?.phone), contactWhatsapp: s(doc.contact?.whatsapp),
    sponsors: (doc.sponsors ?? []).map(sp => ({ id: sp.id, uid: sp.id ?? uid(), name: s(sp.name), logoUrl: s(sp.logoUrl), url: s(sp.url) })),
    schedule: (doc.schedule ?? []).map(it => ({ id: it.id, uid: it.id ?? uid(), at: s(it.at), labelEn: s(it.label?.en), labelSw: s(it.label?.sw) })),
    participantFields: fieldsFromDoc(doc), duplicatePolicy: doc.duplicatePolicy ?? 'one_per_category', payoutSchedule: doc.payoutSchedule ?? '',
  };
}

export const inTanzania = (lat: number, lng: number) => lat >= -12 && lat <= -0.9 && lng >= 29 && lng <= 41;
const nul = (v: string) => (v.trim() ? v.trim() : null);
const bi = (en: string, sw: string): Bilingual | null => (en.trim() || sw.trim() ? { en: en.trim(), sw: sw.trim() } : null);
const int = (v: string) => { const n = Number(v.trim()); return v.trim() && Number.isInteger(n) ? n : null; };

/** `refundPolicy` as the server takes it (S4 §6.7): `days` only for full_until_days, `tiers` only for tiered, `text` only for custom. */
export function refundPolicyPayload(form: Pick<EventForm, 'policyPreset' | 'policyEn' | 'policySw' | 'policyDays' | 'policyTiers'>): EventRefundPolicy {
  const preset = form.policyPreset || null;
  const out: EventRefundPolicy = { preset, text: preset === 'custom' ? bi(form.policyEn, form.policySw) : null };
  if (preset === 'full_until_days') out.days = int(form.policyDays);
  if (preset === 'tiered') out.tiers = form.policyTiers.map(tier => ({ daysBefore: int(tier.daysBefore) ?? 0, percent: int(tier.percent) ?? 0 }));
  return out;
}

/** The fields of one step, as PATCH /organizer/events/:id takes them (nested rows keep their ids for upsert). */
export function stepPayload(form: EventForm, step: WizardStep): Omit<EventPatch, 'version'> {
  switch (step) {
    case 'basics':
      return {
        title: form.title.trim(), type: form.type || undefined, description: { en: form.descriptionEn, sw: form.descriptionSw }, timezone: form.timezone,
        startsAt: nul(form.startsAt) as string, endsAt: nul(form.endsAt) as string, registrationOpensAt: nul(form.registrationOpensAt), registrationClosesAt: nul(form.registrationClosesAt),
        heroImageUrl: nul(form.heroImageUrl), coverAlt: nul(form.coverAlt),
        // A type without a route or a kit drops what an earlier choice left behind, whichever step it was typed in.
        ...(typeProfile(form.type).route ? {} : { routeUrl: null, routeImageUrl: null, routeImageAlt: null }),
        ...(typeProfile(form.type).kit || form.hasKit ? {} : { kitProvided: false, collectionPoints: [], inclusions: null }),
      };
    case 'venue':
      return {
        venue: { name: nul(form.venueName), address: nul(form.venueAddress), city: nul(form.venueCity), region: nul(form.venueRegion), lat: form.lat, lng: form.lng },
        routeUrl: nul(form.routeUrl), routeImageUrl: nul(form.routeImageUrl), routeImageAlt: nul(form.routeImageAlt), accessibility: bi(form.accessEn, form.accessSw),
      };
    case 'categories':
      return { categories: form.categories.map(c => categoryPayload(c, form.type)) };
    case 'tickets':
      // S5 §3.1: a draft may leave the schedule empty (it is simply not sent); published events never send it (409 payout_schedule_locked).
      return { categories: form.categories.map(c => categoryPayload(c, form.type)), ...(form.payoutSchedule ? { payoutSchedule: form.payoutSchedule } : {}) };
    case 'kit':
      return {
        kitProvided: form.hasKit,
        collectionPoints: form.hasKit ? form.collectionPoints.map(p => ({
          id: p.id, name: p.name.trim(), address: p.address.trim(), lat: p.lat, lng: p.lng,
          windows: p.windows.filter(w => w.opensAt && w.closesAt), instructions: { en: p.instructionsEn.trim(), sw: p.instructionsSw.trim() },
        })) : [],
        inclusions: form.hasKit ? bi(form.inclusionsEn, form.inclusionsSw) : null,
      };
    case 'terms':
      return {
        terms: { en: form.termsEn, sw: form.termsSw },
        refundPolicy: refundPolicyPayload(form),
        contact: { email: nul(form.contactEmail), phone: nul(form.contactPhone), whatsapp: nul(form.contactWhatsapp) },
        sponsors: form.sponsors.map(sp => ({ id: sp.id, name: sp.name.trim(), logoUrl: nul(sp.logoUrl), url: nul(sp.url) })),
        schedule: form.schedule.map(it => ({ id: it.id, at: it.at, label: { en: it.labelEn.trim(), sw: it.labelSw.trim() } })),
        // S3 §6.4: the effective policy (locked rules applied) and the duplicate rule travel with the Terms step.
        participantFields: effectiveParticipantFields(form), duplicatePolicy: form.duplicatePolicy,
      };
    default:
      return {};
  }
}
/** A row just added and not touched yet. It holds nothing the person could lose. */
const blankTicket = (tt: TicketForm) => !tt.id && ![tt.name, tt.priceText, tt.capacity, tt.saleOpensAt, tt.saleClosesAt].some(v => v.trim());
const blankCategory = (c: CategoryForm) => !c.id && ![c.name, c.distanceKm, c.startsAt, c.capacity, c.eligibilityEn, c.eligibilitySw, c.minAge].some(v => v.trim()) && c.ticketTypes.every(blankTicket);
const blankPoint = (p: PointForm) => !p.id && ![p.name, p.address, p.instructionsEn, p.instructionsSw].some(v => v.trim()) && p.lat == null && p.windows.every(w => !w.opensAt && !w.closesAt);
/** Only rows at the end are left out, so the row numbers in the server's answer still match the form. */
const dropBlankEnd = <T,>(rows: T[], blank: (row: T) => boolean): T[] => { let n = rows.length; while (n && blank(rows[n - 1])) n -= 1; return rows.slice(0, n); };
/**
 * One step as a DRAFT saves it. The server refuses a category, ticket type or collection point without a name (and a
 * category without a distance), and an empty price would be stored as free. So a new row nobody has filled in is left
 * out, and while a row is half typed its whole list is held back: the server replaces the list with what it is sent, so
 * sending only the finished rows would delete the others. `unfinished` is the number of rows that hold the list back.
 */
export function draftStepPayload(form: EventForm, step: WizardStep): { payload: Omit<EventPatch, 'version'>; unfinished: number } {
  if (step === 'categories' || step === 'tickets') {
    const categories = dropBlankEnd(form.categories, blankCategory).map(c => ({ ...c, ticketTypes: dropBlankEnd(c.ticketTypes, blankTicket) }));
    const unfinished = categories.reduce((n, c) => n + (!c.name.trim() || (typeProfile(form.type).distance === 'required' && !(Number(c.distanceKm) > 0)) ? 1 : 0)
      + c.ticketTypes.filter(tt => { const price = parseShillings(tt.priceText); return !tt.name.trim() || price == null || Number.isNaN(price); }).length, 0);
    const payload = stepPayload({ ...form, categories }, step);
    if (unfinished) delete payload.categories;
    return { payload, unfinished };
  }
  if (step === 'kit' && form.hasKit) {
    const collectionPoints = dropBlankEnd(form.collectionPoints, blankPoint);
    const unfinished = collectionPoints.filter(p => !p.name.trim()).length;
    const payload = stepPayload({ ...form, collectionPoints }, step);
    if (unfinished) delete payload.collectionPoints;
    return { payload, unfinished };
  }
  return { payload: stepPayload(form, step), unfinished: 0 };
}
function categoryPayload(c: CategoryForm, type: string): EventCategory {
  const km = Number(c.distanceKm);
  const { distance } = typeProfile(type);
  const distanceM = distance === 'none' || (distance === 'optional' && !c.distanceKm.trim()) ? null : Number.isFinite(km) ? Math.round(km * 1000) : 0;
  return {
    id: c.id, name: c.name.trim(), distanceM, startsAt: nul(c.startsAt), capacity: c.noLimit ? null : int(c.capacity),
    eligibility: bi(c.eligibilityEn, c.eligibilitySw), minAge: int(c.minAge),
    ticketTypes: c.ticketTypes.map(tt => ({
      id: tt.id, name: tt.name.trim(), priceTzs: parseShillings(tt.priceText) ?? 0, currency: 'TZS', capacity: tt.noLimit ? null : int(tt.capacity),
      saleOpensAt: nul(tt.saleOpensAt), saleClosesAt: nul(tt.saleClosesAt), minPerOrder: int(tt.minPerOrder) ?? 1, maxPerOrder: int(tt.maxPerOrder) ?? 10,
    } satisfies EventTicketType)),
  };
}
/** Every step's fields together (explicit saves on a published event, and the review summary). */
export function fullPayload(form: EventForm): Omit<EventPatch, 'version'> {
  return { ...stepPayload(form, 'basics'), ...stepPayload(form, 'venue'), ...stepPayload(form, 'categories'), ...stepPayload(form, 'kit'), ...stepPayload(form, 'terms') };
}
/** A document-shaped view of the form for the read-only summary (step 7). */
export function docFromForm(form: EventForm, base: Partial<EventDocument> = {}): EventDocument {
  const p = fullPayload(form);
  return {
    id: base.id ?? '', slug: base.slug ?? '', title: form.title, type: (form.type || 'road') as EventType, status: base.status ?? 'draft',
    startsAt: form.startsAt, endsAt: form.endsAt, timezone: form.timezone, utcOffsetMinutes: base.utcOffsetMinutes ?? 0, timezoneAbbr: base.timezoneAbbr ?? '',
    registrationOpensAt: nul(form.registrationOpensAt), registrationClosesAt: nul(form.registrationClosesAt), availability: null,
    venue: p.venue!, heroThumbUrl: form.heroThumbUrl || null, heroImageAlt: nul(form.coverAlt), distancesM: (p.categories ?? []).map(c => c.distanceM).filter((m): m is number => m != null),
    fromPriceTzs: minPrice(form), currency: 'TZS', organizer: base.organizer ?? { id: '', name: '', verified: false }, updatedAt: base.updatedAt ?? '',
    description: p.description!, heroImageUrl: nul(form.heroImageUrl), coverAlt: nul(form.coverAlt), routeUrl: p.routeUrl ?? null, routeImageUrl: p.routeImageUrl ?? null,
    routeImageAlt: p.routeImageAlt ?? null, accessibility: p.accessibility ?? null, inclusions: p.inclusions ?? null, kitProvided: form.hasKit, categories: p.categories ?? [],
    collectionPoints: p.collectionPoints ?? [], schedule: p.schedule ?? [], sponsors: p.sponsors ?? [], contact: p.contact!, terms: p.terms!,
    refundPolicy: { ...p.refundPolicy!, generated: base.refundPolicy?.generated ?? null }, cancellation: base.cancellation ?? null, shareUrl: base.shareUrl ?? null, publishedAt: base.publishedAt ?? null,
    version: base.version ?? 0, allowedActions: base.allowedActions ?? [], submittedAt: base.submittedAt ?? null, rejection: base.rejection ?? null, changeLogCount: base.changeLogCount ?? 0,
    participantFields: p.participantFields ?? null, duplicatePolicy: p.duplicatePolicy ?? null, payoutSchedule: form.payoutSchedule || null,
  };
}
export function minPrice(form: EventForm): number | null {
  const prices = form.categories.flatMap(c => c.ticketTypes.map(tt => parseShillings(tt.priceText))).filter((n): n is number => n != null && !Number.isNaN(n));
  return prices.length ? Math.min(...prices) : null;
}

// ── Validation (§6.2; the server is the authority, §14.3 returns the same codes) ──
export type FieldError = { key: MessageKey; vars?: Record<string, string | number> };
export type Errors = Record<string, FieldError>;
const STEP_OF_PATH: Array<[RegExp, WizardStep]> = [
  [/^payoutSchedule$/, 'tickets'],
  [/^(title|type|descriptionEn|descriptionSw|description|timezone|startsAt|endsAt|registrationOpensAt|registrationClosesAt|heroImageUrl|coverAlt)$/, 'basics'],
  [/^(venueName|venueAddress|venueCity|venueRegion|venue|pin|routeUrl|routeImageUrl|routeImageAlt|accessEn|accessSw|accessibility)/, 'venue'],
  [/^categories(\.\d+\.(?!ticketTypes).*)?$/, 'categories'],
  [/^categories\.\d+\.ticketTypes/, 'tickets'],
  [/^(collectionPoints|inclusions|hasKit)/, 'kit'],
  [/^(termsEn|termsSw|terms|policyPreset|policyEn|policySw|policyDays|policyTiers|refundPolicy|contactEmail|contactPhone|contactWhatsapp|contact|sponsors|schedule|participantFields|duplicatePolicy)/, 'terms'],
];
export const stepOfPath = (path: string): WizardStep => STEP_OF_PATH.find(([re]) => re.test(path))?.[1] ?? 'basics';
const ms = (iso: string) => Date.parse(iso);
const len = (v: string, min: number, max: number) => { const n = v.trim().length; return n >= min && n <= max; };

/** Client mirror of the server rules. `forSubmit` adds the rules a draft may still break (start ≥ now + 24 h). */
export function validateEvent(form: EventForm, opts: { forSubmit?: boolean; now?: number } = {}): Errors {
  const e: Errors = {};
  const req = (path: string, ok: boolean) => { if (!ok) e[path] = { key: 'events.validation.required' }; };
  const length = (path: string, v: string, min: number, max: number, required: boolean) => {
    if (!v.trim()) { if (required) e[path] = { key: 'events.validation.required' }; return; }
    if (!len(v, min, max)) e[path] = { key: 'events.validation.length', vars: { min, max } };
  };
  const both = (pathEn: string, en: string, pathSw: string, sw: string, max: number) => {
    if (!!en.trim() !== !!sw.trim()) e[en.trim() ? pathSw : pathEn] = { key: 'events.validation.bothLanguages' };
    if (en.trim().length > max) e[pathEn] = { key: 'events.validation.length', vars: { min: 0, max } };
    if (sw.trim().length > max) e[pathSw] = { key: 'events.validation.length', vars: { min: 0, max } };
  };
  const now = opts.now ?? Date.now();
  // 1 Basics
  length('title', form.title, 3, 80, true);
  req('type', !!form.type);
  length('descriptionEn', form.descriptionEn, 40, 4000, true);
  length('descriptionSw', form.descriptionSw, 40, 4000, true);
  req('timezone', !!form.timezone);
  req('startsAt', !!form.startsAt);
  req('endsAt', !!form.endsAt);
  req('registrationClosesAt', !!form.registrationClosesAt);
  const starts = ms(form.startsAt); const ends = ms(form.endsAt);
  if (form.startsAt && opts.forSubmit && starts < now + 24 * 3_600_000) e.startsAt = { key: 'events.validation.startsTooSoon' };
  if (form.startsAt && form.endsAt && !e.endsAt) {
    if (ends <= starts) e.endsAt = { key: 'events.validation.endAfterStart' };
    else if (ends > starts + 7 * 86_400_000) e.endsAt = { key: 'events.validation.tooLong' };
  }
  if (form.registrationClosesAt && !e.registrationClosesAt) {
    const closes = ms(form.registrationClosesAt);
    if (form.startsAt && closes > starts) e.registrationClosesAt = { key: 'events.validation.closeBeforeStart' };
    else if (form.registrationOpensAt && closes <= ms(form.registrationOpensAt)) e.registrationClosesAt = { key: 'events.validation.endAfterStart' };
  }
  if (form.heroImageUrl) length('coverAlt', form.coverAlt, 1, 120, true);
  if (form.heroImageUrl && !form.coverAlt.trim()) e.coverAlt = { key: 'events.validation.altRequired' };
  // 2 Venue
  const virtual = form.type === 'virtual';
  if (!virtual) {
    length('venueName', form.venueName, 1, 120, true);
    length('venueAddress', form.venueAddress, 1, 200, true);
    req('venueRegion', !!form.venueRegion.trim());
    if (form.lat == null || form.lng == null) e.pin = { key: 'events.validation.pinRequired' };
    else if (!form.outsideTz && !inTanzania(form.lat, form.lng)) e.pin = { key: 'events.validation.pinRequired' };
  } else if (form.venueAddress.trim().length > 200) e.venueAddress = { key: 'events.validation.length', vars: { min: 0, max: 200 } };
  if (form.routeUrl.trim() && !isHttps(form.routeUrl)) e.routeUrl = { key: 'events.validation.httpsOnly' };
  if (form.routeImageUrl && !form.routeImageAlt.trim()) e.routeImageAlt = { key: 'events.validation.altRequired' };
  both('accessEn', form.accessEn, 'accessSw', form.accessSw, 1000);
  // 3 Categories, 4 Tickets
  const { distance, words } = typeProfile(form.type);
  if (form.categories.length < 1) e.categories = { key: wordedKey('events.validation.minCategory', words) };
  if (form.categories.length > 12) e.categories = { key: 'events.validation.range', vars: { min: 1, max: 12 } };
  const names = new Set<string>();
  form.categories.forEach((c, i) => {
    const p = `categories.${i}`;
    length(`${p}.name`, c.name, 1, 60, true);
    const key = c.name.trim().toLowerCase();
    if (key && names.has(key)) e[`${p}.name`] = { key: 'events.validation.unique' }; names.add(key);
    const km = Number(c.distanceKm);
    if (!c.distanceKm.trim()) { if (distance === 'required') e[`${p}.distanceKm`] = { key: 'events.validation.required' }; }
    else if (distance !== 'none' && (!Number.isFinite(km) || km < 0.5 || km > 250 || !/^\d+(\.\d)?$/.test(c.distanceKm.trim()))) e[`${p}.distanceKm`] = { key: 'events.validation.range', vars: { min: 0.5, max: 250 } };
    if (c.startsAt) {
      const t = ms(c.startsAt);
      if ((form.startsAt && t < starts) || (form.endsAt && t > ends)) e[`${p}.startsAt`] = { key: 'events.validation.withinEvent' };
    }
    if (!c.noLimit) { const n = int(c.capacity); if (n == null || n < 1 || n > 100_000) e[`${p}.capacity`] = { key: 'events.validation.range', vars: { min: 1, max: 100000 } }; }
    both(`${p}.eligibilityEn`, c.eligibilityEn, `${p}.eligibilitySw`, c.eligibilitySw, 500);
    if (c.minAge.trim()) { const n = int(c.minAge); if (n == null || n < 5 || n > 99) e[`${p}.minAge`] = { key: 'events.validation.range', vars: { min: 5, max: 99 } }; }
    if (c.ticketTypes.length < 1) e[`${p}.ticketTypes`] = { key: wordedKey('events.validation.minTicket', words) };
    if (c.ticketTypes.length > 6) e[`${p}.ticketTypes`] = { key: 'events.validation.range', vars: { min: 1, max: 6 } };
    const tnames = new Set<string>();
    c.ticketTypes.forEach((tt, j) => {
      const q = `${p}.ticketTypes.${j}`;
      length(`${q}.name`, tt.name, 1, 40, true);
      const tk = tt.name.trim().toLowerCase();
      if (tk && tnames.has(tk)) e[`${q}.name`] = { key: 'events.validation.unique' }; tnames.add(tk);
      const price = parseShillings(tt.priceText);
      if (price == null) e[`${q}.priceText`] = { key: 'events.validation.required' };
      else if (Number.isNaN(price)) e[`${q}.priceText`] = { key: 'events.validation.wholeShillings' };
      if (!tt.noLimit) { const n = int(tt.capacity); if (n == null || n < 1 || n > 100_000) e[`${q}.capacity`] = { key: 'events.validation.range', vars: { min: 1, max: 100000 } }; }
      const regOpen = form.registrationOpensAt ? ms(form.registrationOpensAt) : null; const regClose = form.registrationClosesAt ? ms(form.registrationClosesAt) : null;
      const within = (iso: string) => { const t = ms(iso); return (regOpen == null || t >= regOpen) && (regClose == null || t <= regClose); };
      if (tt.saleOpensAt && !within(tt.saleOpensAt)) e[`${q}.saleOpensAt`] = { key: 'events.validation.withinRegistration' };
      if (tt.saleClosesAt && !within(tt.saleClosesAt)) e[`${q}.saleClosesAt`] = { key: 'events.validation.withinRegistration' };
      if (tt.saleOpensAt && tt.saleClosesAt && ms(tt.saleClosesAt) <= ms(tt.saleOpensAt)) e[`${q}.saleClosesAt`] = { key: 'events.validation.endAfterStart' };
      const min = int(tt.minPerOrder); const max = int(tt.maxPerOrder);
      if (min == null || min < 1 || min > 50) e[`${q}.minPerOrder`] = { key: 'events.validation.range', vars: { min: 1, max: 50 } };
      if (max == null || max < 1 || max > 50) e[`${q}.maxPerOrder`] = { key: 'events.validation.range', vars: { min: 1, max: 50 } };
      else if (min != null && max < min) e[`${q}.maxPerOrder`] = { key: 'events.validation.maxGteMin' };
    });
  });
  // 5 Kit
  if (form.hasKit) {
    if (form.collectionPoints.length < 1 || form.collectionPoints.length > 10) e.collectionPoints = { key: 'events.validation.range', vars: { min: 1, max: 10 } };
    form.collectionPoints.forEach((pt, i) => {
      const p = `collectionPoints.${i}`;
      length(`${p}.name`, pt.name, 1, 60, true);
      length(`${p}.address`, pt.address, 1, 200, true);
      const windows = pt.windows.filter(w => w.opensAt || w.closesAt);
      if (windows.length < 1 || windows.length > 5) e[`${p}.windows`] = { key: 'events.validation.range', vars: { min: 1, max: 5 } };
      windows.forEach((w, k) => {
        if (!w.opensAt || !w.closesAt) e[`${p}.windows.${k}`] = { key: 'events.validation.required' };
        else if (ms(w.closesAt) <= ms(w.opensAt)) e[`${p}.windows.${k}`] = { key: 'events.validation.endAfterStart' };
        else if (form.startsAt && ms(w.closesAt) >= starts) e[`${p}.windows.${k}`] = { key: 'events.validation.beforeEvent' };
      });
      length(`${p}.instructionsEn`, pt.instructionsEn, 1, 600, true);
      length(`${p}.instructionsSw`, pt.instructionsSw, 1, 600, true);
    });
    both('inclusionsEn', form.inclusionsEn, 'inclusionsSw', form.inclusionsSw, 600);
  }
  // 6 Terms
  length('termsEn', form.termsEn, 100, 20_000, true);
  length('termsSw', form.termsSw, 100, 20_000, true);
  req('policyPreset', !!form.policyPreset || !needsMoneyTerms(form));
  if (form.policyPreset === 'custom') { length('policyEn', form.policyEn, 50, 5000, true); length('policySw', form.policySw, 50, 5000, true); }
  Object.assign(e, validateRefundPolicy(form));
  if (!form.contactEmail.trim()) e.contactEmail = { key: 'events.validation.required' };
  else if (!isEmail(form.contactEmail)) e.contactEmail = { key: 'events.validation.email' };
  if (form.contactPhone.trim() && !isTzPhone(form.contactPhone)) e.contactPhone = { key: 'events.validation.phone' };
  if (form.sponsors.length > 10) e.sponsors = { key: 'events.validation.range', vars: { min: 0, max: 10 } };
  form.sponsors.forEach((sp, i) => {
    length(`sponsors.${i}.name`, sp.name, 1, 60, true);
    if (sp.url.trim() && !isHttps(sp.url)) e[`sponsors.${i}.url`] = { key: 'events.validation.httpsOnly' };
  });
  if (form.schedule.length > 20) e.schedule = { key: 'events.validation.range', vars: { min: 0, max: 20 } };
  form.schedule.forEach((it, i) => {
    const p = `schedule.${i}`;
    if (!it.at) e[`${p}.at`] = { key: 'events.validation.required' };
    else if ((form.startsAt && ms(it.at) < starts) || (form.endsAt && ms(it.at) > ends)) e[`${p}.at`] = { key: 'events.validation.withinEvent' };
    length(`${p}.labelEn`, it.labelEn, 1, 80, true);
    length(`${p}.labelSw`, it.labelSw, 1, 80, true);
  });
  // S5 §3.1: required at submit, not at create (a draft may leave it empty).
  if (opts.forSubmit && !form.payoutSchedule && needsMoneyTerms(form)) e.payoutSchedule = { key: 'events.validation.payoutRequired' };
  // S3 §6.4: one way to reach every participant must stay on.
  if (form.participantFields.phone === 'off' && form.participantFields.email === 'off') e['participantFields.contact'] = { key: 'events.validation.contact_policy' };
  return e;
}
/**
 * S4 §3.12.1 / §6.7 client mirror: `full_until_days` needs whole days 1..365; `tiered` needs 1..3 steps with `daysBefore`
 * strictly decreasing (1..365) and `percent` 1..100 and not rising. The server validates again (`event_invalid`).
 */
export function validateRefundPolicy(form: Pick<EventForm, 'policyPreset' | 'policyDays' | 'policyTiers'>): Errors {
  const e: Errors = {};
  if (form.policyPreset === 'full_until_days') {
    const d = int(form.policyDays);
    if (!form.policyDays.trim()) e.policyDays = { key: 'events.validation.required' };
    else if (d == null || d < 1 || d > POLICY_DAYS_MAX || !/^\d+$/.test(form.policyDays.trim())) e.policyDays = { key: 'events.validation.range', vars: { min: 1, max: POLICY_DAYS_MAX } };
  }
  if (form.policyPreset === 'tiered') {
    if (form.policyTiers.length < 1 || form.policyTiers.length > POLICY_TIERS_MAX) e.policyTiers = { key: 'events.validation.range', vars: { min: 1, max: POLICY_TIERS_MAX } };
    let prevDays: number | null = null; let prevPercent: number | null = null;
    form.policyTiers.forEach((tier, i) => {
      const days = int(tier.daysBefore); const percent = int(tier.percent);
      const dk = `policyTiers.${i}.daysBefore`; const pk = `policyTiers.${i}.percent`;
      if (!tier.daysBefore.trim()) e[dk] = { key: 'events.validation.required' };
      else if (days == null || days < 1 || days > POLICY_DAYS_MAX || !/^\d+$/.test(tier.daysBefore.trim())) e[dk] = { key: 'events.validation.range', vars: { min: 1, max: POLICY_DAYS_MAX } };
      else if (prevDays != null && days >= prevDays) e[dk] = { key: 'events.validation.policyTierDays' };
      if (!tier.percent.trim()) e[pk] = { key: 'events.validation.required' };
      else if (percent == null || percent < 1 || percent > 100 || !/^\d+$/.test(tier.percent.trim())) e[pk] = { key: 'events.validation.range', vars: { min: 1, max: 100 } };
      else if (prevPercent != null && percent > prevPercent) e[pk] = { key: 'events.validation.policyTierPercent' };
      if (days != null && !e[dk]) prevDays = days;
      if (percent != null && !e[pk]) prevPercent = percent;
    });
  }
  return e;
}

/**
 * The refund-policy sentence members read is built by the server (`refundPolicy.generated` / `policy.generated`, S4 review
 * item 15): the portal never words a policy itself. Null until the server has one (a policy just edited and not saved yet).
 */
export type GeneratedPolicy = { en?: string; sw?: string } | null | undefined;
export const generatedPolicyLine = (generated: GeneratedPolicy, locale: Locale): string => generated?.[locale] ?? '';

/** Errors per step, for the stepper badge and `maxReached`. */
export function errorsByStep(errors: Errors): Record<WizardStep, number> {
  const out = Object.fromEntries(WIZARD_STEPS.map(sk => [sk, 0])) as Record<WizardStep, number>;
  for (const path of Object.keys(errors)) out[stepOfPath(path)] += 1;
  return out;
}
/** Server 422 `event_invalid { fields: [{path, code}] }` (§14.3) merged onto the same paths. */
const SERVER_PATHS: Array<[RegExp, string]> = [
  [/^description\.en$/, 'descriptionEn'], [/^description\.sw$/, 'descriptionSw'], [/^heroImageAlt$/, 'coverAlt'], [/^coverAlt$/, 'coverAlt'],
  [/^venue\.name$/, 'venueName'], [/^venue\.address$/, 'venueAddress'], [/^venue\.city$/, 'venueCity'], [/^venue\.region$/, 'venueRegion'], [/^venue\.(lat|lng)$/, 'pin'],
  [/^accessibility\.en$/, 'accessEn'], [/^accessibility\.sw$/, 'accessSw'], [/^inclusions\.en$/, 'inclusionsEn'], [/^inclusions\.sw$/, 'inclusionsSw'],
  [/^terms\.en$/, 'termsEn'], [/^terms\.sw$/, 'termsSw'], [/^refundPolicy\.preset$/, 'policyPreset'], [/^refundPolicy\.days$/, 'policyDays'], [/^refundPolicy\.tiers(\.\d+)?$/, 'policyTiers'],
  [/^refundPolicy\.tiers\.(\d+)\.daysBefore$/, 'policyTiers.$1.daysBefore'], [/^refundPolicy\.tiers\.(\d+)\.percent$/, 'policyTiers.$1.percent'], [/^refundPolicy\.text\.en$/, 'policyEn'], [/^refundPolicy\.text\.sw$/, 'policySw'],
  [/^contact\.email$/, 'contactEmail'], [/^contact\.phone$/, 'contactPhone'], [/^contact\.whatsapp$/, 'contactWhatsapp'],
  [/^(categories\.\d+)\.distanceM$/, '$1.distanceKm'], [/^(categories\.\d+)\.eligibility\.en$/, '$1.eligibilityEn'], [/^(categories\.\d+)\.eligibility\.sw$/, '$1.eligibilitySw'],
  [/^(categories\.\d+\.ticketTypes\.\d+)\.priceTzs$/, '$1.priceText'],
  [/^(collectionPoints\.\d+)\.instructions\.en$/, '$1.instructionsEn'], [/^(collectionPoints\.\d+)\.instructions\.sw$/, '$1.instructionsSw'],
  [/^(collectionPoints\.\d+)\.(lat|lng)$/, '$1.pin'], [/^(collectionPoints\.\d+\.windows\.\d+)\.(opensAt|closesAt)$/, '$1'],
  [/^(schedule\.\d+)\.label\.en$/, '$1.labelEn'], [/^(schedule\.\d+)\.label\.sw$/, '$1.labelSw'],
];
/** A backend field path ("categories[0].ticketTypes[1].priceTzs") as the form names it ("categories.0.ticketTypes.1.priceText"). */
export function normaliseServerPath(path: string): string {
  let p = path.replace(/\[(\d+)\]/g, '.$1').replace(/^\./, '');
  for (const [re, to] of SERVER_PATHS) { if (re.test(p)) { p = p.replace(re, to); break; } }
  return p;
}
// Backend code → the portal's own message key where the wording already exists (`too_long` keeps its own generic text).
const CODE_ALIASES: Record<string, string> = { invalid_url: 'httpsOnly', invalid_email: 'email', invalid_phone: 'phone' };
/** Server 422 `event_invalid { fields: [{path, code}] }` (§14.3) merged onto the form's own paths. */
export function serverErrors(fields: Array<{ path: string; code: string; min?: number; max?: number }> | undefined): Errors {
  const out: Errors = {};
  for (const f of fields ?? []) {
    const raw = f.code.replace(/^events\.validation\./, '');
    const code = CODE_ALIASES[raw] ?? raw;
    const key = `events.validation.${code}`;
    // S4: a refund-policy code the portal has no text for still shows a sentence (never a raw key).
    const err: FieldError = { key: (key in messages.en ? key : /^refundPolicy/.test(f.path) ? 'events.validation.policyInvalid' : key) as MessageKey };
    const vars = serverLimits(f);
    if (vars) err.vars = vars;
    out[normaliseServerPath(f.path)] = err;
  }
  return out;
}
/**
 * The limits a `length` or `range` refusal carries (`{ min, max }`), so its message names them instead of showing
 * "{min}". A distance is refused in metres but typed in kilometres, so its limits are shown in kilometres.
 */
function serverLimits(f: { path: string; min?: number; max?: number }): FieldError['vars'] | undefined {
  if (typeof f.min !== 'number' && typeof f.max !== 'number') return undefined;
  const km = /distanceM$/.test(f.path.replace(/\[(\d+)\]/g, '.$1'));
  const show = (n: number | undefined) => (typeof n !== 'number' ? '' : km ? String(n / 1000) : n.toLocaleString('en-US'));
  return { min: show(f.min), max: show(f.max) };
}
/** A stable DOM id for a field path, so the review step can focus it. */
export const fieldId = (path: string) => `ev-${path.replace(/[^a-zA-Z0-9]+/g, '-')}`;

// ── Material changes on a published event (§7.4) ──
export type Diff = { path: string; before: unknown; after: unknown };
const flat = (value: unknown, prefix: string, out: Record<string, unknown>) => {
  if (Array.isArray(value)) value.forEach((v, i) => flat(v, `${prefix}.${i}`, out));
  else if (value && typeof value === 'object') Object.entries(value as Record<string, unknown>).forEach(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k, out));
  else out[prefix] = value ?? null;
};
const sameValue = (a: unknown, b: unknown) => (a ?? null) === (b ?? null) || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9);
/** Which material fields differ between the saved document and the payload about to be sent. */
export function materialDiff(doc: EventDocument, payload: Omit<EventPatch, 'version'>): Diff[] {
  const before: Record<string, unknown> = {}; const after: Record<string, unknown> = {};
  const scope: Record<string, unknown> = {};
  for (const k of Object.keys(payload)) scope[k] = (doc as unknown as Record<string, unknown>)[k];
  // S3: a document that never saved these carries the §3.3 defaults; only a real change is material.
  if ('participantFields' in payload) scope.participantFields = effectiveParticipantFields({ participantFields: fieldsFromDoc(doc), categories: formFromDoc(doc).categories, hasKit: !!doc.kitProvided });
  if ('duplicatePolicy' in payload) scope.duplicatePolicy = doc.duplicatePolicy ?? 'one_per_category';
  // The server-built sentence (`generated`) is output, never an edit: it is not a change.
  if (scope.refundPolicy && typeof scope.refundPolicy === 'object') { const { generated: _g, ...rest } = scope.refundPolicy as EventRefundPolicy; void _g; scope.refundPolicy = rest; }
  flat(scope, '', before); flat(payload, '', after);
  const generic = (p: string) => p.replace(/\.\d+\./g, '.').replace(/\.\d+$/, '');
  const out: Diff[] = [];
  for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const g = generic(path);
    const material = (MATERIAL_FIELDS as readonly string[]).some(mf => g === mf || g.startsWith(`${mf}.`));
    if (!material) continue;
    if (sameValue(before[path], after[path])) continue;
    // A row's id is not a change in itself.
    if (/\.id$/.test(path)) continue;
    out.push({ path, before: before[path] ?? null, after: after[path] ?? null });
  }
  return out;
}

// ── Analytics (§15): no client pipeline exists in the portal; named no-ops so S7 can connect them. ──
export type EventsAnalyticsName = 'organizer_event_submitted';
export function trackEventsAnalytics(_name: EventsAnalyticsName, _payload: Record<string, string | number | boolean>) {
  // Intentionally empty (reuse map: no portal analytics hook). No personal data may ever be put in `_payload`.
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
// Events S3: registration modes and checkout orders (design spec docs/design/events-s3-registration-and-orders.md
// §3, §5.10, §6; decisions D15–D22). Pure helpers for the corporate wizard, the organizer roster and the admin tabs.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Order status vocabulary (§5.10): text-first badges. Keys are kept apart from the event's own `events.status.*` (li- class). */
export const ORDER_STATUS: Record<EventOrderStatus, { key: MessageKey; tone: Tone }> = {
  awaiting_payment: { key: 'events.orderStatus.awaiting_payment', tone: 'warning' },
  confirmed: { key: 'events.orderStatus.confirmed', tone: 'success' },
  // S4 §3.3: a paid order that is later cancelled, refunded or part-cancelled.
  partially_cancelled: { key: 'events.orderStatus.partially_cancelled', tone: 'warning' },
  refund_pending: { key: 'events.orderStatus.refund_pending', tone: 'warning' },
  refunded: { key: 'events.orderStatus.refunded', tone: 'gray' },
  cancelled: { key: 'events.orderStatus.cancelled', tone: 'gray' },
  expired: { key: 'events.orderStatus.expired', tone: 'gray' },
};
export const ORDER_STATUSES: EventOrderStatus[] = ['awaiting_payment', 'confirmed', 'partially_cancelled', 'refund_pending', 'refunded', 'cancelled', 'expired'];
export const orderStatusOf = (status: string | null | undefined) => ORDER_STATUS[(status ?? 'awaiting_payment') as EventOrderStatus] ?? ORDER_STATUS.awaiting_payment;
/** Registration status (§5.10): `reserved` reads "Awaiting payment" (the order is unpaid). */
export const REGISTRATION_STATUS: Record<EventRegistrationStatus, { key: MessageKey; tone: Tone }> = {
  reserved: { key: 'events.regStatus.reserved', tone: 'warning' },
  confirmed: { key: 'events.regStatus.confirmed', tone: 'success' },
  cancelled: { key: 'events.regStatus.cancelled', tone: 'gray' },
  refunded: { key: 'events.regStatus.refunded', tone: 'gray' },
};
export const REGISTRATION_STATUSES: EventRegistrationStatus[] = ['reserved', 'confirmed', 'cancelled', 'refunded'];
export const registrationStatusOf = (status: string | null | undefined) => REGISTRATION_STATUS[(status ?? 'reserved') as EventRegistrationStatus] ?? REGISTRATION_STATUS.reserved;

/** §3.8 closed set a purchaser (member or organisation) may give. */
export const MEMBER_CANCEL_REASONS = ['changed_mind', 'wrong_details', 'duplicate', 'other'] as const;
export const memberCancelReasonKey = (reason: string) => `events.cancelReason.${(MEMBER_CANCEL_REASONS as readonly string[]).includes(reason) ? reason : 'other'}` as MessageKey;
/** `closeReason` of an order (store RELEASE_REASONS, §3.8) → label key; unknown values fall back to the generic "Other". */
export const closeReasonKey = (reason: string) => `events.cancelReason.${['admin', 'expired', 'cancelled', 'payment_failed', ...MEMBER_CANCEL_REASONS].includes(reason) ? reason : 'other'}` as MessageKey;
export const KIT_SIZES = ['xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl'] as const;
export const GENDERS = ['male', 'female', 'other'] as const;

/** D18: validating a roster needs the roster permission; placing the order needs a billing role (same set as `Shell.tsx` ORG_BILLING). */
export const ROSTER_PERMISSION = 'beneficiaries.manage';
export const ORG_BILLING_ROLES = new Set(['owner', 'admin', 'finance']);
export const canValidateRoster = (permissions: string[]) => permissions.includes(ROSTER_PERMISSION);
/** The backend allows owner | admin | finance only (functions events-roster-service `ORG_BILLING_ROLES`). */
export const canPlaceCorporateOrder = (role: string | null | undefined) => ORG_BILLING_ROLES.has(role ?? '');

/** Per-participant validation codes (§3.11 + roster codes of §3.10) → `events.validation.<code>`. Unknown codes fall back to a generic text. */
export const PARTICIPANT_CODES = [
  'required', 'not_collected', 'name_invalid', 'phone_invalid', 'email_invalid', 'contact_required', 'dob_invalid', 'dob_required', 'age_not_eligible',
  'gender_invalid', 'kit_size_invalid', 'emergency_contact_invalid', 'duplicate_participant', 'listed_twice', 'self_contact_mismatch', 'consent_basis_invalid',
  'category_unknown', 'category_closed', 'ticket_type_unknown', 'name_incomplete', 'group_ignored', 'invalid_participant', 'invalid_text',
] as const;
export const participantCodeKey = (code: string) => ((PARTICIPANT_CODES as readonly string[]).includes(code) ? `events.validation.${code}` : 'events.validation.invalid_participant') as MessageKey;
/** The wire field names a roster problem may name (§3.3, §3.10) → the column label key. */
export const ROSTER_FIELD_KEYS: Record<string, MessageKey> = {
  firstName: 'corp.events.col.firstName', lastName: 'corp.events.col.lastName', name: 'corp.events.col.name', phone: 'corp.events.col.phone',
  email: 'corp.events.col.email', category: 'corp.events.col.category', ticketType: 'organizer.reg.col.ticket', ticketTypeId: 'organizer.reg.col.ticket',
  dateOfBirth: 'corp.events.col.dob', gender: 'events.terms.fields.gender', kitSize: 'corp.events.col.kit', group: 'corp.events.col.group',
  groupLabel: 'corp.events.col.group', emergencyContact: 'events.terms.fields.emergency', consentBasis: 'corp.events.col.status',
};
export const rosterFieldKey = (field: string | null | undefined): MessageKey | null => (field && ROSTER_FIELD_KEYS[field]) || null;
/** Codes that are warnings (`ok: true` rows keep them, §3.11 `not_collected`, §3.10 `group_ignored`). */
export const isRosterWarning = (code: string) => code === 'not_collected' || code === 'group_ignored';

/** `cor_` + UUID: within the server's 8–100 `[A-Za-z0-9._:-]` rule (§3.5); one per wizard run, reused on retry (§6.2). */
export const newCorporateIdempotencyKey = () => `cor_${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`}`;

/** Whole minutes left until `iso` (never negative); null without a time. */
export function holdMinutesLeft(iso: string | null | undefined, now = Date.now()): number | null {
  const ms = Date.parse(iso ?? '');
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil((ms - now) / 60_000));
}
/** "Asha Mollel" → "A*** M*****" (friend-invitation `maskName`), for rows the server did not mask already. */
export function maskName(name: string | null | undefined) {
  if (!name) return '—';
  if (name.includes('*')) return name;
  return name.trim().split(/\s+/).map(w => `${w.slice(0, 1)}${'*'.repeat(Math.max(1, w.length - 1))}`).join(' ');
}
/** "••• 678": the last three digits only (§6.2 order detail). */
export function maskPhoneLast3(phone: string | null | undefined) {
  if (!phone) return '—';
  if (phone.includes('•')) return phone;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 3 ? `••• ${digits.slice(-3)}` : '•••';
}
export const maskEmail = (email: string | null | undefined) => (email ? maskContact(email) : '—');

// ── Roster CSV (§3.10 columns; D19 `group`) ──
export const ROSTER_COLUMNS = ['first name', 'last name', 'phone', 'email', 'category', 'date of birth', 'gender', 'kit size', 'group'] as const;
export const ROSTER_HEADER = ROSTER_COLUMNS.join(',');
export const ROSTER_EXAMPLE_CSV = `${ROSTER_HEADER}\nAsha,Mollel,0712 345 678,asha@example.co.tz,10K,1994-05-12,female,m,Finance\nJuma,Omari,0755 000 111,,21K Half Marathon,1988-11-02,male,l,Operations`;
/** Free text the server rejects (`invalid_text`): a leading = + - @ would be read as a spreadsheet formula. */
export const startsWithFormulaChar = (v: string) => /^\s*[=+\-@]/.test(v);
export const ROSTER_MAX_ROWS = 500;
/** Under the backend's 1,000,000-character `rawText` cap (413 `raw_text_too_long`). */
export const ROSTER_MAX_BYTES = 900_000;
const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** One CSV line in `ROSTER_COLUMNS` order. */
export const rosterCsvLine = (values: Record<(typeof ROSTER_COLUMNS)[number], string>) => ROSTER_COLUMNS.map(c => csvCell((values[c] ?? '').trim())).join(',');
/** Data lines in a pasted list (blank lines and the header do not count). */
export function rosterRowCount(text: string) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return 0;
  const first = lines[0].toLowerCase();
  const hasHeader = /\b(first ?name|last ?name|surname|phone|mobile|email|category|distance|race|name)\b/.test(first) && !/\d{6,}/.test(first);
  return hasHeader ? lines.length - 1 : lines.length;
}
/** Appends a row as CSV, writing the header first when the list is empty (one source of truth, §6.2 step 2). */
export function appendRosterRow(text: string, values: Record<(typeof ROSTER_COLUMNS)[number], string>) {
  const line = rosterCsvLine(values);
  const trimmed = text.replace(/\s+$/, '');
  return trimmed ? `${trimmed}\n${line}` : `${ROSTER_HEADER}\n${line}`;
}

/** The smallest `remaining` across the ticket types a roster asks for (null = unlimited for all). */
export function placesLeft(lines: Array<{ ticketTypeId: string }>, availability: Record<string, { remaining: number | null }> | null | undefined): number | null {
  let min: number | null = null;
  for (const l of lines) {
    const r = availability?.[l.ticketTypeId]?.remaining;
    if (r == null) continue;
    min = min == null ? r : Math.min(min, r);
  }
  return min;
}

// ── Analytics names reserved for S3 (§7.2); same no-op as S2. ──
export type EventsS3AnalyticsName = 'registration_started' | 'registration_roster_validated' | 'checkout_quote_created' | 'order_created' | 'order_cancelled';
export function trackEventsS3Analytics(_name: EventsS3AnalyticsName, _payload: Record<string, string | number | boolean>) {
  // Intentionally empty (reuse map: no portal analytics hook). No personal data may ever be put in `_payload`.
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
// Events S4: payments, refunds and finance (design spec docs/design/events-s4-payments-and-tickets.md §3, §6;
// decisions D23-D28). Pure helpers: no strings here, only i18n keys.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════

/** §3.7.5 closed set of rejection reasons; `other` needs the member note. */
export const REJECT_CODES: EventRejectCode[] = ['reference_not_found', 'amount_mismatch', 'wrong_account', 'duplicate_reference', 'other'];
export const rejectCodeKey = (code: string | null | undefined) => `payments.event.reject.${REJECT_CODES.includes(code as EventRejectCode) ? code : 'other'}` as MessageKey;
/** The member-visible rejection note limit (§3.7.5). */
export const MEMBER_NOTE_MAX = 140;
/** Corporate payment note limit (§3.4.3). */
export const CORPORATE_NOTE_MAX = 300;

/** `failureReason` of an EventPayment (§3.3 and the backend's later codes) → the reason text; `rejected:<code>` reads as the reject reason. */
export const ATTENTION_REASONS = [
  'amount_mismatch', 'provider_unknown', 'transaction_mismatch', 'capacity_unavailable', 'order_cancelled', 'order_already_paid', 'event_unavailable', 'refunded_after_late_payment', 'request_closed',
] as const;
export const attentionReasonKey = (reason: string | null | undefined): MessageKey => {
  if (reason?.startsWith('rejected:')) return rejectCodeKey(reason.slice('rejected:'.length));
  return (reason && (ATTENTION_REASONS as readonly string[]).includes(reason) ? `payments.event.attention.${reason}` : 'payments.event.attention.unknown') as MessageKey;
};

/** Refund scope labels (§6.3). */
export const REFUND_SCOPES = ['registration', 'order', 'event_cancelled', 'unfulfilled_payment'] as const;
export const refundScopeKey = (scope: string | null | undefined) => (scope && (REFUND_SCOPES as readonly string[]).includes(scope) ? `refunds.scope.${scope}` : null) as MessageKey | null;

/** Whole TZS from typed text (digits and thousands commas only); null when blank or not a positive whole number. */
export function parseAmountReceived(text: string): number | null {
  const n = parseShillings(text);
  return n == null || Number.isNaN(n) || n <= 0 ? null : n;
}

/** A payment-request row is an event order payment (the check precedes the shop `orderId` branch, §6.2). */
export const isEventPayment = (p: { productType?: string | null; eventOrderId?: string | null } | null | undefined) => p?.productType === 'EVENT_ORDER' || !!p?.eventOrderId;

/** `YYYY-MM-DD` for today in East Africa Time (the "paid on" day may not be in the future, §3.4.3). */
export const todayEat = (now = Date.now()) => new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);

/** `Idempotency-Key` for a corporate payment notice (§3.4.3): `pay_` + UUID, 8-100 chars of [A-Za-z0-9._:-]; reused on retry. */
export const newPaymentIdempotencyKey = () => `pay_${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`}`;

/** Finance tab roles (§6.1): finance, owner and admin only. */
export const FINANCE_ROLES = new Set<OrganizerRole>(['owner', 'admin', 'finance']);

// ── Analytics names reserved for S4 (§6.9); the same no-op as S2/S3. No personal data, no amounts below the order level. ──
export type EventsS4AnalyticsName = 'payment_panel_viewed' | 'event_payment_decided' | 'refund_batch_created' | 'finance_viewed';
export function trackEventsS4Analytics(_name: EventsS4AnalyticsName, _payload: Record<string, string | number | boolean> = {}) {
  // Intentionally empty (reuse map: no portal analytics hook). No personal data may ever be put in `_payload`.
}

/** One/other plural for strings with a count: `base.one` when n is 1, else `base.other`. */
export const pluralKey = (base: string, n: number) => `${base}.${n === 1 ? 'one' : 'other'}` as MessageKey;
