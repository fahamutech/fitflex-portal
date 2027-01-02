// Shop orders collected at a gym (NEXT_PUBLIC_GYM_PARCELS; backend functions/gym-parcels.mjs, docs/gym-parcels.md): what the
// gym's desk reads and does. The gym is never sent the buyer's code, phone number or full name.
import { ApiError, request } from './api';

export interface ParcelItem { name: string | null; variant: string | null; qty: number }
export interface Parcel {
  id: string; orderRef: string; status: 'expected' | 'at_gym' | 'collected'; memberName: string | null; sellerName: string | null; items: ParcelItem[];
  stage?: 'preparing' | 'on_the_way'; receivedAt?: string | null; receivedBy?: string | null;
  /** At the gym: false when the order was cancelled or refunded, so it goes back to the seller. */
  handOver?: boolean;
  problem?: { reason: string; note: string | null; at: string | null };
  collectedAt?: string | null; handedBy?: string | null; proof?: 'code' | 'phone'; noCodeReason?: string | null; collectorName?: string | null;
}
export interface ParcelDesk { gym: { id: string; name: string }; accepts: boolean; canChange: boolean;
  /** Owner only: orders whose members chose this gym before it agreed, and wait for the answer. Never who. */
  requests?: Array<{ items: ParcelItem[]; askedAt: string | null }>;
  atGym: Parcel[]; coming: Parcel[]; collected: Parcel[] }
export interface ParcelMatch { proof: 'code' | 'phone'; orderRef: string; memberName: string | null; parcels: Parcel[]; stillComing: number }
/** How the person at the desk proves the parcel is theirs. Sent once; never stored here. */
export type ParcelProof = { code: string } | { orderRef: string; phone: string };
export const NO_CODE_REASONS = ['phone_off', 'no_phone', 'other'] as const;
export const PARCEL_PROBLEMS = ['wrong_item', 'damaged', 'missing', 'other'] as const;

const at = (gymId: string) => `/owner/gyms/${encodeURIComponent(gymId)}/parcels`;
const send = <T>(token: string, method: 'POST' | 'PUT', path: string, body: unknown) => request<T>(path, { method, body: JSON.stringify(body) }, token);
export const gymParcelsApi = {
  desk: (token: string, gymId: string) => request<ParcelDesk>(at(gymId), {}, token),
  setAccepts: (token: string, gymId: string, accepts: boolean) => send<{ accepts: boolean; answered?: number }>(token, 'PUT', `${at(gymId)}/settings`, { accepts }),
  receive: (token: string, gymId: string, parcelId: string) => send<{ parcel: Parcel; already: boolean }>(token, 'POST', `${at(gymId)}/receive`, { parcelId }),
  check: (token: string, gymId: string, proof: ParcelProof) => send<ParcelMatch>(token, 'POST', `${at(gymId)}/check`, proof),
  handOver: (token: string, gymId: string, body: { parcelIds: string[]; collector: 'self' | 'other'; collectorName?: string; noCodeReason?: string } & ParcelProof) =>
    send<{ parcels: Parcel[]; already: boolean }>(token, 'POST', `${at(gymId)}/hand-over`, body),
  problem: (token: string, gymId: string, body: { parcelId: string; reason: string; note?: string }) => send<{ parcel: Parcel }>(token, 'POST', `${at(gymId)}/problem`, body),
};

const OWN = new Set(['wrong_code', 'no_match', 'use_order_number', 'too_many_tries', 'order_cancelled', 'parcel_not_found', 'parcel_not_here', 'seller_not_accepted', 'code_needed_for_other', 'feature_disabled', 'not_your_gym']);
/** The sentence for a refusal (parcel.err.<code>); `minutes` only with too_many_tries. */
export function parcelError(e: unknown): { key: string; minutes?: number } {
  if (!(e instanceof ApiError)) return { key: 'parcel.err.offline' };
  const body = (e.body ?? {}) as { error?: string; field?: string; retryAfterSeconds?: number };
  if (body.error === 'invalid_field') return { key: ['code', 'phone', 'orderRef', 'collectorName'].includes(body.field ?? '') ? `parcel.err.${body.field}` : 'parcel.err.failed' };
  if (!OWN.has(body.error ?? '')) return { key: 'parcel.err.failed' };
  return { key: `parcel.err.${body.error}`, ...(body.error === 'too_many_tries' ? { minutes: Math.max(1, Math.ceil((body.retryAfterSeconds ?? 60) / 60)) } : {}) };
}
