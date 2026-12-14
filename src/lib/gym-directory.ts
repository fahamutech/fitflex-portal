// Gym directory admin (Phase 2; backend functions/gym-directory.mjs). Listings FitFlex shows for information only:
// no price, tier, commission, payout or owner field exists in any of these shapes.
import { ApiError, qs, request, requestBlob, requestForm } from './api';

export type Visibility = 'draft' | 'published' | 'unlisted';
export type Operating = 'open' | 'temporarily_closed' | 'permanently_closed';
export type Basis = 'owner_consent' | 'public_source' | 'admin_decision';
export type PhotoPermission = 'taken_with_permission' | 'supplied_by_gym' | 'licensed';
export type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const DAYS: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export type Hours = Partial<Record<Day, { open: string; close: string }>>;
export type Area = { id: string; level: 'region' | 'city' | 'district'; name: string; nameSw: string | null; parentId: string | null };
export type AreaNames = { region: string | null; city: string | null; district: string | null; neighbourhood: string | null };
export type View = 'all' | 'draft' | 'published' | 'unpublished' | 'due' | 'no_pin' | 'duplicate' | 'merged';

export type ListingRow = {
  id: string; name: string; area: AreaNames; location: string | null; ownershipStatus: string; listingVisibility: Visibility; operatingStatus: Operating;
  infoVerifiedAt: string | null; dueCheck: boolean; hasPin: boolean; possibleDuplicate?: boolean; mergedIntoGymId: string | null; version: string;
};
export type Match = {
  id: string; name: string; kind: 'listing' | 'partner'; area: AreaNames; location: string | null; publicPhone: string | null; listingVisibility: Visibility;
  infoVerifiedAt: string | null; createdAt: string | null; reasons: string[]; metres: number | null;
};
export type ListingPhoto = { id: string; position: number; description: string; permission: PhotoPermission; permissionNote: string; width: number; height: number };
export type Listing = ListingRow & {
  neighbourhood: string | null; description: string | null; infoSource: string | null; regionId: string | null; cityId: string | null; districtId: string | null;
  publicPhone: string | null; publicEmail: string | null; publicWebsite: string | null; coordinates: { lat: number; lng: number } | null; operatingHours: Hours | null; amenities: string[];
  publicationBasis: string | null; publicationBasisNote: string | null; mergedInto: { id: string; name: string; kind: 'listing' | 'partner' } | null;
  photos: ListingPhoto[]; photoLimit: number; duplicates: Match[]; createdAt: string | null;
};
export type ListPage = { items: ListingRow[]; total: number; page: number; limit: number; counts: Record<View | 'duplicatePairs', number>; areas: Area[] };
export type PairGym = Omit<Match, 'reasons' | 'metres'>;
export type Pair = { reasons: string[]; metres: number | null; gyms: [PairGym, PairGym] };
export type HistoryItem = { id: string; at: string; action: string; by: string | null; reason: string | null; changes: { field: string; from: unknown; to: unknown }[] };

const base = '/admin/gym-directory';
const rec = (id: string) => `${base}/records/${encodeURIComponent(id)}`;
const send = (token: string, path: string, method: string, body: unknown) => request<{ listing: Listing }>(path, { method, body: JSON.stringify(body) }, token).then(r => r.listing);

export const directoryApi = {
  list: (token: string, params: { q?: string; view?: View; area?: string; operating?: string; page?: number }) => request<ListPage>(`${base}/records${qs(params)}`, {}, token),
  get: (token: string, id: string) => request<{ listing: Listing }>(rec(id), {}, token).then(r => r.listing),
  create: (token: string, body: object) => send(token, `${base}/records`, 'POST', body),
  edit: (token: string, id: string, body: object) => send(token, rec(id), 'PATCH', body),
  act: (token: string, id: string, action: 'visibility' | 'operating' | 'verified' | 'not-duplicate' | 'merge' | 'separate', body: object = {}) => send(token, `${rec(id)}/${action}`, 'POST', body),
  history: (token: string, id: string, page = 1) => request<{ items: HistoryItem[]; page: number; more: boolean }>(`${rec(id)}/history${qs({ page })}`, {}, token),
  duplicates: (token: string) => request<{ pairs: Pair[] }>(`${base}/duplicates`, {}, token).then(r => r.pairs),
  addPhoto: (token: string, id: string, form: FormData) => requestForm<{ listing: Listing }>(`${rec(id)}/photos`, form, token).then(r => r.listing),
  editPhoto: (token: string, id: string, photoId: string, body: object) => send(token, `${rec(id)}/photos/${encodeURIComponent(photoId)}`, 'PATCH', body),
  removePhoto: (token: string, id: string, photoId: string, reason: string) => send(token, `${rec(id)}/photos/${encodeURIComponent(photoId)}`, 'DELETE', { reason }),
  photoFile: (token: string, id: string, photoId: string, size: 'small' | 'large') => requestBlob(`${rec(id)}/photos/${encodeURIComponent(photoId)}/file${qs({ size })}`, token).then(r => r.blob),
};

export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? null) : null);
export const errorBody = (e: unknown): Record<string, unknown> => (e instanceof ApiError ? ((e.body as Record<string, unknown> | null) ?? {}) : {});
export const isOff = (e: unknown) => errorCode(e) === 'feature_disabled';
/** Codes with their own sentence (gd.err.<code>). Anything else says "That did not work. Try again." */
const TOLD = new Set(['listing_changed', 'listing_merged', 'listing_not_found', 'not_a_directory_listing', 'nothing_to_change', 'target_merged', 'listing_has_owner', 'too_many_photos',
  'unsupported_file_type', 'image_too_small', 'file_too_large', 'rate_limited', 'image_service_busy', 'gym_state_invalid', 'photo_not_found']);
export const errorKey = (e: unknown) => { const c = errorCode(e); return `gd.err.${c && TOLD.has(c) ? c : 'generic'}`; };

export const areaText = (a: AreaNames) => [a.neighbourhood, a.district, a.city ?? a.region].filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
