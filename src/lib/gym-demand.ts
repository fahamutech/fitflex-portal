// Gym directory Phase 6: what members say about listed gyms (backend functions/gym-demand.mjs, GYM_DEMAND; docs/gym-demand.md
// there). Directory staff can open who asked for a gym; the gym's owner gets numbers only. Nobody sees who reported.
import { errorCode, isOffline } from './gym-directory';
import { qs, request } from './api';

export const INTERESTS = ['fitflex_pass', 'gym_plans', 'classes', 'personal_training', 'corporate_wellness'] as const;
export type Interest = typeof INTERESTS[number];
export type DemandRow = { id: string; name: string; area: { region: string | null; district: string | null }; claimed: boolean; stage: 'listed' | 'setup' | 'live' | 'paused'; requests: number; wantToKnow: number; interests: Record<Interest, number> };
export type DemandPage = { gyms: DemandRow[]; total: number; requests: number; page: number; limit: number };
export type DemandPeople = { gym: { id: string; name: string }; people: { id: string; name: string | null; interests: Interest[]; notify: boolean; askedAt: string }[]; total: number; page: number; limit: number };
/** `few`: fewer than `minimum` asked, so the server keeps the figures back (one or two could point at a person). */
export type OwnerDemand = { id: string; name: string; few: boolean; requests: number | null; interests: Record<Interest, number> | null };
export const REPORT_STATUSES = ['open', 'done', 'dismissed'] as const;
export type ReportStatus = typeof REPORT_STATUSES[number];
export type MemberReport = { id: string; gym: { id: string; name: string }; kind: 'wrong_details' | 'closed' | 'moved' | 'duplicate' | 'other'; message: string | null; status: ReportStatus; staffNote: string | null; handledBy: string | null; handledAt: string | null; createdAt: string };
export type ReportsPage = { reports: MemberReport[]; total: number; page: number; limit: number; counts: Record<ReportStatus, number> };

export const demandApi = {
  people: (token: string, gymId: string, page: number) => request<DemandPeople>(`/admin/gym-demand/${encodeURIComponent(gymId)}/people${qs({ page })}`, {}, token),
  own: (token: string) => request<{ gyms: OwnerDemand[]; minimum: number }>('/owner/gym-demand', {}, token),
  wanted: (token: string, area: string, page: number) => request<DemandPage>(`/admin/gym-demand${qs({ area, page })}`, {}, token),
  reports: (token: string, status: ReportStatus, page: number) => request<ReportsPage>(`/admin/gym-reports${qs({ status, page })}`, {}, token),
  close: (token: string, id: string, status: 'done' | 'dismissed', note: string) => request<{ ok: true }>(`/admin/gym-reports/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ status, ...(note.trim() ? { note } : {}) }) }, token),
};
export const demandErrorKey = (e: unknown) => (isOffline(e) ? 'gd.err.offline' : errorCode(e) === 'report_closed' ? 'gm.err.report_closed' : 'gd.err.generic');
