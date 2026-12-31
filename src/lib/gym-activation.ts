// Gym directory Phase 5: a claimed listing becomes a partner gym (backend functions/gym-activation.mjs, GYM_ACTIVATION;
// docs/gym-activation.md there). For FitFlex staff who manage partner gyms (`gyms`).
import { errorBody, errorCode, isOffline } from './gym-directory';
import { qs, request } from './api';

export const STAGES = ['claimed', 'setup', 'live', 'paused'] as const;
export type Stage = typeof STAGES[number];
export const RATES = ['ratePerDay', 'ratePerWeek', 'ratePerMonth', 'perVisitRate'] as const;
export type Rate = typeof RATES[number];
export type Check = { key: 'owner' | 'open' | 'profile' | 'prices' | 'site_visit' | 'tier' | 'agreements' | 'kyc'; ok: boolean; missing?: string[]; status?: string; tier?: string | null; vettedTier?: string | null };
export type ActivationRow = { id: string; name: string; address: string | null; area: { region: string | null; district: string | null }; tier: string | null; since: string | null };
export type ActivationList = { gyms: ActivationRow[]; total: number; page: number; limit: number; counts: Record<Stage, number> };
export type Terms = { tier: string; commissionRate: number } & Record<Rate, number>;
export type ActivationGym = {
  id: string; name: string; address: string | null; stage: Stage; operatingStatus: string; listingVisibility: string; reason: string | null; since: string | null; terms: Terms | null;
  /** What the owner asks, saved after their claim was approved and before set-up. Absent on an older backend. */
  ownerPrices?: Record<'ratePerDay' | 'ratePerWeek' | 'ratePerMonth', number | null> | null;
  owners: { id: string; name: string | null; phone: string | null; email: string | null; verified: boolean }[]; kycCaseId: string | null; checks: Check[]; tiers: string[]; can: { start: boolean; activate: boolean };
};

const one = (id: string) => `/admin/gym-activation/${encodeURIComponent(id)}`;
const gym = (r: { gym: ActivationGym }) => r.gym;
export const activationApi = {
  list: (token: string, stage: Stage, page: number) => request<ActivationList>(`/admin/gym-activation${qs({ stage, page })}`, {}, token),
  get: (token: string, id: string) => request<{ gym: ActivationGym }>(one(id), {}, token).then(gym),
  start: (token: string, id: string, terms: Record<string, string>) => request<{ gym: ActivationGym }>(`${one(id)}/start`, { method: 'POST', body: JSON.stringify(terms) }, token).then(gym),
  activate: (token: string, id: string, note: string) => request<{ gym: ActivationGym }>(`${one(id)}/activate`, { method: 'POST', body: JSON.stringify(note.trim() ? { note } : {}) }, token).then(gym),
};

const TOLD = new Set(['already_started', 'needs_owner', 'gym_closed', 'not_ready', 'already_active', 'not_started', 'gym_not_found', 'acl_forbidden', 'gym_state_conflict']);
/** The sentence for an error, and the field it is about when the server named one. */
export const activationError = (e: unknown): { key: string; field?: string } => {
  if (isOffline(e)) return { key: 'gc.err.offline' };
  const code = errorCode(e);
  if (code === 'invalid_field') return { key: 'gc.err.field', field: String(errorBody(e).field ?? '') };
  return { key: code === 'acl_forbidden' ? 'ga.err.acl_forbidden' : code && TOLD.has(code) ? `ga.err.${code}` : 'gc.err.generic' };
};
