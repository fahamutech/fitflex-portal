// A partner's own home photo and logo (flag NEXT_PUBLIC_PARTNER_OWN_MEDIA; server PARTNER_MEDIA): the routes the app's
// "Home photo and logo" page calls. The admin side (queue, set-on-behalf) lives in partner-media.ts.
import { API_BASE, ApiError, IDENTITY_V2_CLIENT, notifyUnauthorized, request } from './api';
import type { PartnerMediaItem, PartnerMediaKind, PartnerMediaLimits, PartnerSubject, PlateChoice } from './partner-media';

/** The wording a partner ticks before uploading; the server refuses an upload that names an older version. */
export interface PartnerConfirmation { version: string; status?: string; rights: { en: string; sw: string }; ownLogo: { en: string; sw: string } }
export interface PartnerOwnSlot { live: PartnerMediaItem | null; lastTakedown: PartnerMediaItem | null }
export interface PartnerOwnMedia {
  subject: PartnerSubject; canEdit: boolean; hero: PartnerOwnSlot; logo: PartnerOwnSlot;
  confirmation: PartnerConfirmation; limits?: PartnerMediaLimits;
}
export interface OwnUploadFields { confirmationVersion: string; rightsConfirmed: boolean; ownLogoConfirmed?: boolean; focal?: { x: number; y: number }; plate?: PlateChoice; gymId?: string }

const headers = (token: string) => ({ authorization: `Bearer ${token}`, 'x-fitflex-client': IDENTITY_V2_CLIENT });
const gymQuery = (gymId?: string) => (gymId ? `?gymId=${encodeURIComponent(gymId)}` : '');

export const partnerOwnMediaApi = {
  /** 404 feature_disabled while the server has partner photos off; gym roles must name the gym (400 gym_id_required). */
  overview: (token: string, gymId?: string) => request<PartnerOwnMedia>(`/partner/media${gymQuery(gymId)}`, {}, token),
  /** The ORIGINAL file is sent (the server cleans, rotates and re-encodes it). Live at once; the previous one is replaced. */
  upload: async (token: string, kind: PartnerMediaKind, file: File, f: OwnUploadFields): Promise<{ item: PartnerMediaItem }> => {
    const form = new FormData();
    form.append('rightsConfirmed', String(f.rightsConfirmed));
    if (kind === 'logo') form.append('ownLogoConfirmed', String(!!f.ownLogoConfirmed));
    form.append('confirmationVersion', f.confirmationVersion);
    if (kind === 'hero' && f.focal) { form.append('focalX', String(f.focal.x)); form.append('focalY', String(f.focal.y)); }
    if (kind === 'logo' && f.plate) form.append('plate', f.plate);
    if (f.gymId) form.append('gymId', f.gymId);
    form.append('file', file, file.name); // last: the fields are read before the bytes
    const res = await fetch(`${API_BASE}/partner/media/${kind}${gymQuery(f.gymId)}`, { method: 'POST', headers: headers(token), body: form });
    const body = await res.json().catch(() => null);
    if (res.status === 401) notifyUnauthorized();
    if (!res.ok) throw new ApiError(res.status, body);
    return body as { item: PartnerMediaItem };
  },
  /** Removes a live photo or logo; its bytes are deleted at once. 409 not_editable when it is no longer live. */
  remove: (token: string, id: string) => request<{ item: PartnerMediaItem }>(`/partner/media/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),
  /** The bytes of a live item (signed-in readers of that partner only), as an object URL the caller must revoke. */
  fileUrl: async (token: string, path: string, signal?: AbortSignal): Promise<string> => {
    const res = await fetch(`${API_BASE}${path}`, { headers: headers(token), cache: 'no-store', signal });
    if (!res.ok) throw new ApiError(res.status, null);
    return URL.createObjectURL(await res.blob());
  },
};
