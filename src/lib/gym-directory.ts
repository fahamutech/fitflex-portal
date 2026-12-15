// Gym directory admin (Phase 2; backend functions/gym-directory.mjs). Listings FitFlex shows for information only:
// no price, tier, commission, payout or owner field exists in any of these shapes.
import { PhotoError } from './photo-prepare';
import { ApiError, qs, request, requestBlob, requestForm } from './api';

export type Visibility = 'draft' | 'published' | 'unlisted';
export type Operating = 'open' | 'temporarily_closed' | 'permanently_closed';
export type Basis = 'owner_consent' | 'public_source' | 'admin_decision';
export type PhotoPermission = 'taken_with_permission' | 'supplied_by_gym' | 'licensed';
export type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const DAYS: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export type Hours = Partial<Record<Day, { open: string; close: string }>>;
/** The directory's own areas: region > district > ward (mainland) or shehia (Zanzibar). Not the promotion or shop areas. */
/** `retired`: no longer an official area (e.g. Zanzibar West, now Magharibi A and B). Kept on the gyms that have it; never offered. */
export type Area = { id: string; level: 'region' | 'district' | 'ward' | 'shehia'; name: string; nameSw: string | null; parentId: string | null; zone: 'mainland' | 'zanzibar'; retired?: boolean };
export type AreaNames = { region: string | null; district: string | null; ward: string | null; wardLevel: 'ward' | 'shehia' | null; neighbourhood: string | null };
export type View = 'all' | 'unclaimed' | 'claimed' | 'mine' | 'draft' | 'published' | 'unpublished' | 'due' | 'never' | 'overdue' | 'due_soon' | 'no_pin' | 'duplicate' | 'permission_missing' | 'permission_granted' | 'permission_refused' | 'permission_conflict' | 'incomplete' | 'merged' | 'archived';
export type Decision = 'granted' | 'declined' | 'withdrawn';
/** The answer for a gym, counting the records merged into it: a mix is a conflict, settled only by a new answer. */
export type ConsentStatus = Decision | 'conflict' | 'none';
export const PERMISSION_METHODS = ['visit', 'phone', 'message', 'email', 'letter'] as const;
export type PermissionMethod = typeof PERMISSION_METHODS[number];
export type PermissionRecord = {
  id: string; decision: Decision; saidBy: string; method: PermissionMethod; decidedOn: string; note: string | null; recordedBy: string | null; recordedAt: string;
  /** The earlier answer this one corrects. */ correctsId: string | null;
  /** Given on a record later merged into this gym. */ from: { id: string; name: string } | null;
};
export type Verification = { lastCheckedAt: string | null; nextDueAt: string | null; status: 'never' | 'overdue' | 'due_soon' | 'ok' };
export const SOCIALS = ['instagram', 'facebook', 'tiktok', 'whatsapp', 'youtube'] as const;
export type Social = typeof SOCIALS[number];

/** How complete a profile is: a staff measure only. It never decides publishing, and the owner's answer is not part of it. */
export const COMPLETENESS_CLASSES = ['complete', 'nearly', 'partial', 'minimal'] as const;
export type CompletenessClass = typeof COMPLETENESS_CLASSES[number];
export const COMPLETENESS_PARTS = ['name', 'area', 'place', 'gps', 'contact', 'hours', 'amenities', 'description', 'photos', 'verified'] as const;
export type CompletenessPart = typeof COMPLETENESS_PARTS[number];
export type Completeness = { score: number; class: CompletenessClass; missing: CompletenessPart[] };

export type ListingRow = {
  id: string; name: string; area: AreaNames; location: string | null; ownershipStatus: string; listingVisibility: Visibility; operatingStatus: Operating;
  infoVerifiedAt: string | null; verification: Verification; checkedBy?: string | null; hasPin: boolean; possibleDuplicate?: boolean; permission?: ConsentStatus; archivedAt: string | null; mergedIntoGymId: string | null; version: string;
  completeness?: Completeness;
};
export type Match = {
  id: string; name: string; kind: 'listing' | 'partner'; area: AreaNames; location: string | null; publicPhone: string | null; listingVisibility: Visibility;
  infoVerifiedAt: string | null; createdAt: string | null; reasons: string[]; metres: number | null;
};
export type PhotoWithdrawal = { at: string; by: string | null; reason: string; saidBy: string | null; method: PermissionMethod | null };
/** `withdrawn`: permission taken back. Kept with its history, but never fetched, shown or counted. */
export type ListingPhoto = { id: string; position: number; description: string; permission: PhotoPermission; permissionNote: string; width: number; height: number; withdrawn: PhotoWithdrawal | null };
export const shownPhotos = (photos: ListingPhoto[]) => photos.filter(p => !p.withdrawn);
export type MergedRecord = { id: string; name: string; mergedAt: string | null; permission: Decision | 'none'; checkedAt: string | null; checkedBy: string | null };
export type Listing = Omit<ListingRow, 'permission'> & {
  socialLinks: Partial<Record<Social, string>> | null; internalNotes: string | null; archiveReason: string | null; addedBy: string | null; reverifyMonths: number; missing: string[];
  permission: { status: ConsentStatus; own: Decision | 'none'; conflict: (PermissionRecord & { gym: { id: string; name: string } })[] | null; history: PermissionRecord[] };
  completeness: Completeness & { weights: Record<CompletenessPart, number> };
  mergedRecords: MergedRecord[]; publication: { eligible: boolean; basis: string | null; problems: string[]; acceptedBases: string[] };
  can: { manage: boolean; edit: boolean; check: boolean };
  neighbourhood: string | null; description: string | null; infoSource: string | null; adminRegionId: string | null; adminDistrictId: string | null; adminWardId: string | null;
  publicPhone: string | null; publicEmail: string | null; publicWebsite: string | null; coordinates: { lat: number; lng: number } | null; operatingHours: Hours | null; amenities: string[];
  publicationBasis: string | null; publicationBasisNote: string | null; mergedInto: { id: string; name: string; kind: 'listing' | 'partner' } | null;
  photos: ListingPhoto[]; photoLimit: number; duplicates: Match[]; createdAt: string | null;
};
export type ListPage = { items: ListingRow[]; total: number; page: number; limit: number; reverifyMonths: number; counts: Record<View | 'duplicatePairs', number>; areas: Area[] };
export type Coverage = { id: string; name: string; parentId: string | null; listings: number; published: number; activePartners: number; averageCompleteness: number | null };
export type Overview = {
  uniqueGyms: number; partners: { active: number; suspended: number; onboarding: number; missingPin: number };
  listings: { total: number; unclaimed: number; claimedInactive: number; claimPending: number; draft: number; published: number; unpublished: number; missingPin: number; duplicatePairs: number; merged: number; archived: number; temporarilyClosed: number; permanentlyClosed: number };
  verification: { months: number; never: number; overdue: number; due_soon: number; ok: number }; permission: { none: number; granted: number; declined: number; withdrawn: number; conflict: number };
  completeness: { average: number | null; weights: Record<CompletenessPart, number> } & Record<CompletenessClass, number>;
  coverage: { regions: Coverage[]; districts: Coverage[]; listingsWithoutRegion: number; listingsWithoutDistrict: number; activePartnersWithoutRegion: number; activePartnersWithoutDistrict: number };
};
export const MAP_KINDS = ['active_partner', 'unclaimed', 'claimed_inactive', 'draft', 'temporarily_closed', 'onboarding', 'suspended_partner'] as const;
export type MapKind = typeof MAP_KINDS[number];
export type MapGym = {
  id: string; name: string; type: 'listing' | 'partner'; kind: MapKind; commercialStatus: 'none' | 'onboarding' | 'active' | 'suspended'; operatingStatus: Operating; listingVisibility: Visibility;
  adminRegionId: string | null; adminDistrictId: string | null; neighbourhood: string | null; lat?: number; lng?: number;
};
export type MapData = { gyms: (MapGym & { lat: number; lng: number })[]; missing: MapGym[]; areas: Area[] };
export type PairGym = Omit<Match, 'reasons' | 'metres'>;
export type Pair = { reasons: string[]; metres: number | null; gyms: [PairGym, PairGym] };
/** One person's figures for a date range (Tanzania days). "Now" figures (draftsOpen, consentPending, overdue) are as things stand today. */
export type TeamFigures = {
  added: number; duplicatesCreated: number; archivedOfAdded: number; addedWithGps: number; checks: number; gymsChecked: number; published: number; publishEvents: number; ofTheirsPublished: number;
  consentGranted: number; consentDeclined: number; consentWithdrawn: number; draftsOpen: number; consentPending: number; overdue: number;
  avgDaysToPublish: number | null; avgCompleteness: number | null; lastActivityAt: string | null;
};
export type TeamReport = { from: string; to: string; days: number; timezone: string; people: (TeamFigures & { personId: string | null; name: string | null })[]; totals: TeamFigures };
export type Resolved = { id: string; at: string; kind: 'merged' | 'separated' | 'not_duplicate'; by: string | null; reason: string | null; gym: { id: string; name: string | null }; other: { id: string; name: string | null } | null };
export type ListParams = {
  q?: string; view?: View; area?: string; operating?: string; page?: number; sort?: 'name' | 'due' | 'completeness';
  completeness?: CompletenessClass | ''; missing?: CompletenessPart | ''; addedBy?: string; from?: string; to?: string;
};
export type ExportKind = 'directory' | 'incomplete' | 'team';

export type HistoryItem = { id: string; at: string; action: string; by: string | null; reason: string | null; changes: { field: string; from: unknown; to: unknown }[] };

const base = '/admin/gym-directory';
const rec = (id: string) => `${base}/records/${encodeURIComponent(id)}`;
const send = (token: string, path: string, method: string, body: unknown) => request<{ listing: Listing }>(path, { method, body: JSON.stringify(body) }, token).then(r => r.listing);

export const directoryApi = {
  list: (token: string, params: ListParams) => request<ListPage>(`${base}/records${qs(params)}`, {}, token),
  /** Supervisors only. */
  team: (token: string, range: { from?: string; to?: string }) => request<TeamReport>(`${base}/reports/team${qs(range)}`, {}, token),
  resolved: (token: string, page = 1) => request<{ items: Resolved[]; page: number; more: boolean }>(`${base}/duplicates/resolved${qs({ page })}`, {}, token),
  /** A CSV of every matching record (all pages), built and checked on the server. Supervisors only. */
  exportCsv: (token: string, kind: ExportKind, params: Omit<ListParams, 'page'> & { from?: string; to?: string }) => requestBlob(`${base}/exports/${kind}${qs(params)}`, token, `gym-directory-${kind}.csv`),
  overview: (token: string) => request<Overview>(`${base}/overview`, {}, token),
  map: (token: string) => request<MapData>(`${base}/map`, {}, token),
  /** The wards or shehias of one district. */
  areas: (token: string, parent: string) => request<{ areas: Area[] }>(`${base}/areas${qs({ parent })}`, {}, token),
  get: (token: string, id: string) => request<{ listing: Listing }>(rec(id), {}, token).then(r => r.listing),
  create: (token: string, body: object) => send(token, `${base}/records`, 'POST', body),
  edit: (token: string, id: string, body: object) => send(token, rec(id), 'PATCH', body),
  act: (token: string, id: string, action: 'visibility' | 'operating' | 'verified' | 'not-duplicate' | 'merge' | 'separate' | 'permission' | 'archive' | 'restore', body: object = {}) => send(token, `${rec(id)}/${action}`, 'POST', body),
  history: (token: string, id: string, page = 1, only?: 'checked') => request<{ items: HistoryItem[]; page: number; more: boolean }>(`${rec(id)}/history${qs({ page, only })}`, {}, token),
  duplicates: (token: string) => request<{ pairs: Pair[] }>(`${base}/duplicates`, {}, token).then(r => r.pairs),
  /**
   * Send a photo. `known` are the photo ids the person could see before the first try: after a lost connection the server may
   * already hold this one, so a second try looks first and never adds it twice.
   */
  addPhoto: async (token: string, id: string, photo: { file: Blob; description: string; permission: string; permissionNote: string }, known: string[], retry = false) => {
    if (retry) {
      const now = await directoryApi.get(token, id);
      if (now.photos.some(p => !known.includes(p.id) && p.description === photo.description.trim())) return now;
    }
    const form = new FormData();
    // The words first: the server reads the form in order.
    for (const [k, v] of Object.entries({ description: photo.description, permission: photo.permission, permissionNote: photo.permissionNote, peopleConfirmed: 'true' })) form.append(k, v);
    form.append('file', photo.file, 'photo.jpg');
    return (await requestForm<{ listing: Listing }>(`${rec(id)}/photos`, form, token)).listing;
  },
  editPhoto: (token: string, id: string, photoId: string, body: object) => send(token, `${rec(id)}/photos/${encodeURIComponent(photoId)}`, 'PATCH', body),
  removePhoto: (token: string, id: string, photoId: string, reason: string) => send(token, `${rec(id)}/photos/${encodeURIComponent(photoId)}`, 'DELETE', { reason }),
  withdrawPhoto: (token: string, id: string, photoId: string, body: { reason: string; saidBy: string; method: PermissionMethod }) => send(token, `${rec(id)}/photos/${encodeURIComponent(photoId)}/withdraw`, 'POST', body),
  reinstatePhoto: (token: string, id: string, photoId: string, body: { reason: string; permission: PhotoPermission; permissionNote: string }) => send(token, `${rec(id)}/photos/${encodeURIComponent(photoId)}/reinstate`, 'POST', body),
  photoFile: (token: string, id: string, photoId: string, size: 'small' | 'large') => requestBlob(`${rec(id)}/photos/${encodeURIComponent(photoId)}/file${qs({ size })}`, token).then(r => r.blob),
};

export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? null) : null);
export const errorBody = (e: unknown): Record<string, unknown> => (e instanceof ApiError ? ((e.body as Record<string, unknown> | null) ?? {}) : {});
export const isOff = (e: unknown) => errorCode(e) === 'feature_disabled';
/** Codes with their own sentence (gd.err.<code>). Anything else says "That did not work. Try again." */
const TOLD = new Set(['listing_changed', 'listing_merged', 'listing_not_found', 'not_a_directory_listing', 'nothing_to_change', 'target_merged', 'listing_has_owner', 'too_many_photos',
  'unsupported_file_type', 'image_too_small', 'file_too_large', 'heic_not_supported', 'rate_limited', 'not_eligible_to_publish', 'photo_withdrawn', 'photo_not_withdrawn', 'listing_archived', 'listing_not_archived', 'nothing_to_withdraw', 'acl_forbidden', 'image_service_busy', 'gym_state_invalid', 'photo_not_found']);
/** The request never got an answer: no signal, or the connection dropped part-way. */
export const isOffline = (e: unknown) => e instanceof TypeError;
export const errorKey = (e: unknown) => {
  if (e instanceof PhotoError) return `gd.err.${e.code}`;
  if (isOffline(e)) return 'gd.err.offline';
  const c = errorCode(e); return `gd.err.${c && TOLD.has(c) ? c : 'generic'}`;
};

export const areaText = (a: AreaNames) => [a.neighbourhood, a.ward, a.district, a.region].filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
