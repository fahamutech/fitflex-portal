// Growth & Acquisition (initiative IOS): client for the admin acquisition overview and the app distribution
// configuration behind www.fitflex.africa/join. No strings here: every label is an i18n key (src/lib/i18n-growth.ts).
// Admin routes need the `growth` permission; with the server's ACQUISITION_GATEWAY off they answer 404 feature_disabled.
import { ApiError, qs, request } from './api';
import type { MessageKey } from './i18n';

/**
 * One campaign or partner row. `checkedIn` and `paid` are null when the server withholds them: the row has fewer than
 * `smallGroupMin` registrations, so the two numbers would say whether one identifiable person checked in or paid.
 * null means "not shown", never zero.
 */
export type GrowthCounts = { visits: number; storeClicks: number; registered: number; checkedIn: number | null; paid: number | null };
export type GrowthCampaignRow = GrowthCounts & { source: string | null; medium: string | null; campaign: string | null };
export type GrowthPartnerRow = GrowthCounts & { partner: string | null; ref: string | null };

export interface AcquisitionOverview {
  range: { from: string; to: string };
  /** 'client_asserted': campaign and partner values are what each visitor's device said. Marketing counts only, never a basis for paying a partner. */
  attributionTrust?: string;
  /** Rows with fewer registrations than this have null `checkedIn` and `paid`. */
  smallGroupMin?: number;
  web: {
    visits: number;
    byPlatform: { android: number; ios: number; desktop: number; other: number };
    androidClicks: number; iosTestflightClicks: number; iosAppStoreClicks: number; partnerClicks: number; leads: number;
  };
  registrations: { total: number; attributed: number; selfReported: number; unattributed: number };
  attributedFunnel: { registered: number; checkedIn: number; paid: number };
  trend: Array<{ day: string; visits: number; storeClicks: number; registrations: number }>;
  campaigns: GrowthCampaignRow[];
  partners: GrowthPartnerRow[];
  heardVia: Array<{ heardVia: string; count: number }>;
}

export type IosChannel = 'testflight' | 'app_store' | 'none';
export type ExpiryState = 'unknown' | 'ok' | 'warn_30' | 'warn_14' | 'warn_7' | 'expired';

/** The fields an admin may change with PUT /admin/app-distribution. */
export interface DistributionEditable {
  androidUrl: string | null;
  androidAvailable: boolean;
  iosTestflightUrl: string | null;
  iosAppStoreUrl: string | null;
  iosChannel: IosChannel;
  iosAvailable: boolean;
  maintenanceEn: string | null;
  maintenanceSw: string | null;
  iosInstructionsEn: string | null;
  iosInstructionsSw: string | null;
  lastVerifiedAt: string | null;
  testflightBuildLabel: string | null;
  testflightBuildExpiresAt: string | null;
}
export type DistributionField = keyof DistributionEditable;
export const DISTRIBUTION_FIELDS: DistributionField[] = [
  'androidUrl', 'androidAvailable', 'iosChannel', 'iosTestflightUrl', 'iosAppStoreUrl', 'iosAvailable',
  'testflightBuildLabel', 'testflightBuildExpiresAt', 'lastVerifiedAt', 'maintenanceEn', 'maintenanceSw', 'iosInstructionsEn', 'iosInstructionsSw',
];

export interface DistributionHistoryEntry {
  at: string;
  actor: string | null;
  reason: string | null;
  before: Partial<Record<string, unknown>> | null;
  after: Partial<Record<string, unknown>> | null;
}

export interface AppDistribution extends DistributionEditable {
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
  expiry: { daysLeft: number | null; state: ExpiryState };
  history: DistributionHistoryEntry[];
}

export const growthApi = {
  overview: (token: string, range: { from: string; to: string }) =>
    request<AcquisitionOverview>(`/admin/acquisition/overview${qs(range)}`, {}, token),
  distribution: (token: string) => request<AppDistribution>('/admin/app-distribution', {}, token),
  /** Only the changed fields are sent, with the reason and the version the admin was looking at. */
  saveDistribution: (token: string, changes: Partial<DistributionEditable>, reason: string, expectedVersion: number) =>
    request<unknown>('/admin/app-distribution', { method: 'PUT', body: JSON.stringify({ ...changes, reason, expectedVersion }) }, token),
};

/** The longest range the server accepts (400 invalid_range beyond it). */
export const MAX_RANGE_DAYS = 92;
export const rangeDays = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

// ── Errors ──
const codeOf = (err: unknown): string | null => (err instanceof ApiError ? ((err.body as { error?: string } | null)?.error ?? null) : null);
/** 404 feature_disabled: the server's ACQUISITION_GATEWAY switch is off. */
export const isFeatureDisabled = (err: unknown) => err instanceof ApiError && err.status === 404 && codeOf(err) === 'feature_disabled';
export const isForbidden = (err: unknown) => err instanceof ApiError && err.status === 403;
export const isVersionConflict = (err: unknown) => err instanceof ApiError && err.status === 409 && codeOf(err) === 'version_conflict';
const FIELD_REFUSALS = ['invalid_url', 'channel_url_missing', 'invalid_field', 'invalid_date'] as const;
export type FieldRefusalCode = typeof FIELD_REFUSALS[number];
/** A refused field: 400 invalid_url / channel_url_missing / invalid_field / invalid_date with the field's name. */
export function fieldRefusal(err: unknown): { code: FieldRefusalCode; field: string | null } | null {
  const code = codeOf(err) as FieldRefusalCode | null;
  if (!(err instanceof ApiError) || err.status !== 400 || !code || !FIELD_REFUSALS.includes(code)) return null;
  const field = (err.body as { field?: unknown } | null)?.field;
  return { code, field: typeof field === 'string' ? field : null };
}
/** 400 expected_version_required: the save did not say which version it was editing. Only a reload puts that right. */
export const isVersionMissing = (err: unknown) => err instanceof ApiError && err.status === 400 && codeOf(err) === 'expected_version_required';
/** 400 nothing_to_change: the server found no editable field in the save. */
export const isNothingToChange = (err: unknown) => err instanceof ApiError && err.status === 400 && codeOf(err) === 'nothing_to_change';

/** The server's length limits (fitflex-functions src/shared/acquisition.mjs: BUILD_LABEL_MAX, TEXT_MAX). */
export const BUILD_LABEL_MAX = 40;
export const TEXT_MAX = 600;
export const LONG_TEXT_FIELDS = ['maintenanceEn', 'maintenanceSw', 'iosInstructionsEn', 'iosInstructionsSw'] as const;

/**
 * The message for a field the server refused, or null when the field has no place on the form to show it
 * (the caller then names the field in the form's note).
 */
export function refusalKey(code: FieldRefusalCode, field: string | null): MessageKey | null {
  const isUrl = (URL_FIELDS as string[]).includes(field ?? '');
  if (code === 'invalid_url') return !isUrl ? null : field === 'iosAppStoreUrl' ? 'growth.err.serverInvalidAppStoreUrl' : 'growth.err.serverInvalidUrl';
  if (code === 'channel_url_missing') {
    if (field === 'iosChannel') return 'growth.err.iosChannelNone';
    if (field === 'androidUrl') return 'growth.err.androidUrlMissing';
    return field === 'iosTestflightUrl' || field === 'iosAppStoreUrl' ? 'growth.err.channelUrlMissing' : null;
  }
  if (code === 'invalid_date') return field === 'testflightBuildExpiresAt' ? 'growth.err.serverInvalidDate' : null;
  if (field === 'testflightBuildLabel') return 'growth.err.serverBuildLabel';
  if ((LONG_TEXT_FIELDS as readonly string[]).includes(field ?? '')) return 'growth.err.serverText';
  return field === 'iosChannel' ? 'growth.err.serverInvalidChannel' : null;
}
/** Any 400 the server gives about the reason (missing, too short, too long). */
export const isReasonRefusal = (err: unknown) => err instanceof ApiError && err.status === 400 && (codeOf(err) ?? '').startsWith('reason');
export function loadErrorKey(err: unknown): MessageKey {
  if (isForbidden(err)) return 'growth.forbidden.body';
  if (codeOf(err) === 'invalid_range') return 'growth.range.invalid';
  return 'growth.loadError';
}

// ── Link rules. They mirror the server's so a mistake shows at once; the server stays the authority. ──
type UrlField = 'androidUrl' | 'iosTestflightUrl' | 'iosAppStoreUrl';
export const URL_FIELDS: UrlField[] = ['androidUrl', 'iosTestflightUrl', 'iosAppStoreUrl'];
const parse = (v: string) => { try { return new URL(v); } catch { return null; } };
/**
 * The App Store link, the same rule on the website and the server: https://apps.apple.com, an optional two-letter
 * country, /app/, an optional name of lower-case letters, digits and hyphens, then id and the app's number. Nothing after it.
 */
const APP_STORE_URL = /^https:\/\/apps\.apple\.com(?:\/[a-z]{2})?\/app\/(?:[a-z0-9-]+\/)?id\d+$/;

/** null when the link is acceptable (or empty), else the message key that says what is wrong. */
export function urlProblem(field: UrlField, raw: string | null | undefined): MessageKey | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  const u = parse(v);
  if (!u || u.protocol !== 'https:') return 'growth.err.https';
  if (field === 'androidUrl') return u.hostname === 'play.google.com' && u.pathname === '/store/apps/details' ? null : 'growth.err.androidUrl';
  if (field === 'iosTestflightUrl') return /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]{6,16}$/.test(v) ? null : 'growth.err.testflightUrl';
  // The shape is checked on the link as typed, before any "?" or "#" part, so that part gets its own message.
  if (!APP_STORE_URL.test(v.split(/[?#]/)[0])) return 'growth.err.appStoreUrl';
  // The server refuses anything after the app id (no query string at all, no fragment). Which app id is allowed is the
  // server's setting (IOS_APP_STORE_ID), not known here: a link to another app comes back as 400 invalid_url.
  return v.includes('?') || v.includes('#') ? 'growth.err.appStoreUrlExtras' : null;
}

/** The link an iPhone visitor is sent to under this configuration, or null when there is none. */
export function iosTarget(c: Pick<DistributionEditable, 'iosChannel' | 'iosAvailable' | 'iosTestflightUrl' | 'iosAppStoreUrl'>): { channel: 'testflight' | 'app_store'; url: string } | null {
  if (!c.iosAvailable) return null;
  if (c.iosChannel === 'testflight' && c.iosTestflightUrl) return { channel: 'testflight', url: c.iosTestflightUrl };
  if (c.iosChannel === 'app_store' && c.iosAppStoreUrl) return { channel: 'app_store', url: c.iosAppStoreUrl };
  return null;
}

// ── The edit form: text in, typed values out ──
export type DistributionForm = {
  androidUrl: string; androidAvailable: boolean; iosTestflightUrl: string; iosAppStoreUrl: string; iosChannel: IosChannel; iosAvailable: boolean;
  maintenanceEn: string; maintenanceSw: string; iosInstructionsEn: string; iosInstructionsSw: string;
  testflightBuildLabel: string;
  /** YYYY-MM-DD in East Africa Time, or ''. */
  testflightBuildExpiresOn: string;
  /** Ticked: "I opened the links today and they work" (lastVerifiedAt becomes now). */
  verifiedNow: boolean;
};

const EAT_MS = 3 * 3600 * 1000;
/** The East Africa calendar day of a timestamp (or of a plain date), as YYYY-MM-DD; '' when there is none. */
export function eatDayOf(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? '' : new Date(ms + EAT_MS).toISOString().slice(0, 10);
}
/** The last second of an East Africa calendar day, as a UTC timestamp. */
export const endOfEatDay = (ymd: string) => new Date(Date.parse(`${ymd}T23:59:59Z`) - EAT_MS).toISOString();

export const formOf = (c: DistributionEditable): DistributionForm => ({
  androidUrl: c.androidUrl ?? '', androidAvailable: !!c.androidAvailable,
  iosTestflightUrl: c.iosTestflightUrl ?? '', iosAppStoreUrl: c.iosAppStoreUrl ?? '', iosChannel: c.iosChannel ?? 'none', iosAvailable: !!c.iosAvailable,
  maintenanceEn: c.maintenanceEn ?? '', maintenanceSw: c.maintenanceSw ?? '', iosInstructionsEn: c.iosInstructionsEn ?? '', iosInstructionsSw: c.iosInstructionsSw ?? '',
  testflightBuildLabel: c.testflightBuildLabel ?? '', testflightBuildExpiresOn: eatDayOf(c.testflightBuildExpiresAt), verifiedNow: false,
});

const TEXT_FIELDS = ['androidUrl', 'iosTestflightUrl', 'iosAppStoreUrl', 'maintenanceEn', 'maintenanceSw', 'iosInstructionsEn', 'iosInstructionsSw', 'testflightBuildLabel'] as const;

/** What the form would change, as the PUT body's fields: an emptied text is sent as null. Nothing changed gives {}. */
export function changesOf(current: DistributionEditable, form: DistributionForm, now: () => Date = () => new Date()): Partial<DistributionEditable> {
  const out: Partial<DistributionEditable> = {};
  for (const k of TEXT_FIELDS) {
    const next = form[k].trim() || null;
    if (next !== ((current[k] ?? '').trim() || null)) out[k] = next;
  }
  if (form.androidAvailable !== !!current.androidAvailable) out.androidAvailable = form.androidAvailable;
  if (form.iosAvailable !== !!current.iosAvailable) out.iosAvailable = form.iosAvailable;
  if (form.iosChannel !== current.iosChannel) out.iosChannel = form.iosChannel;
  if (form.testflightBuildExpiresOn !== eatDayOf(current.testflightBuildExpiresAt)) {
    out.testflightBuildExpiresAt = form.testflightBuildExpiresOn ? endOfEatDay(form.testflightBuildExpiresOn) : null;
  }
  if (form.verifiedNow) out.lastVerifiedAt = now().toISOString();
  return out;
}

/** Field-by-field problems the server would refuse, found before sending. */
export function formProblems(form: DistributionForm): Partial<Record<DistributionField, MessageKey>> {
  const out: Partial<Record<DistributionField, MessageKey>> = {};
  for (const f of URL_FIELDS) { const p = urlProblem(f, form[f]); if (p) out[f] = p; }
  // A platform cannot be marked available without the link it sends people to (the server: 400 channel_url_missing).
  // A channel may be chosen, and its link left empty, while the platform is not available.
  if (form.androidAvailable && !form.androidUrl.trim()) out.androidUrl = 'growth.err.androidUrlMissing';
  if (form.iosAvailable) {
    if (form.iosChannel === 'testflight') { if (!form.iosTestflightUrl.trim()) out.iosTestflightUrl = 'growth.err.channelUrlMissing'; }
    else if (form.iosChannel === 'app_store') { if (!form.iosAppStoreUrl.trim()) out.iosAppStoreUrl = 'growth.err.channelUrlMissing'; }
    else out.iosChannel = 'growth.err.iosChannelNone';
  }
  if (form.testflightBuildLabel.trim().length > BUILD_LABEL_MAX) out.testflightBuildLabel = 'growth.err.buildLabelTooLong';
  for (const f of LONG_TEXT_FIELDS) if (form[f].trim().length > TEXT_MAX) out[f] = 'growth.err.textTooLong';
  return out;
}

// ── Display helpers ──
export const num = (n: number | null | undefined) => new Intl.NumberFormat('en-US').format(Number(n || 0));
/** part / whole as a percentage; a dash when there is nothing to divide by (never 0%). */
export const share = (part: number | null | undefined, whole: number | null | undefined): string => {
  const w = Number(whole || 0);
  return w > 0 ? `${((Number(part || 0) / w) * 100).toFixed(1)}%` : '—';
};
export function dateTimeLabel(v: string | null | undefined, locale: string, withTime = true): string {
  if (!v) return '—';
  const ms = Date.parse(v);
  if (Number.isNaN(ms)) return v;
  return new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}), timeZone: 'Africa/Dar_es_Salaam' }).format(new Date(ms));
}

export const HEARD_VIA = ['instagram', 'facebook', 'whatsapp', 'tiktok', 'friend', 'gym', 'trainer', 'vendor', 'employer', 'hotel', 'event', 'website', 'other'] as const;
export const EXPIRY_TONE: Record<ExpiryState, 'gray' | 'success' | 'warning' | 'danger'> = { unknown: 'gray', ok: 'success', warn_30: 'warning', warn_14: 'warning', warn_7: 'danger', expired: 'danger' };
