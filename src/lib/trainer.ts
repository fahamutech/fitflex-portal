// A trainer's own workspace on the web (flag NEXT_PUBLIC_TRAINER_PORTAL): the routes the app's trainer home calls.
import { request, type TrainerProfile } from './api';

export type TrainerMe = TrainerProfile & { phone?: string | null; pendingGymIds?: string[]; pendingGyms?: Array<{ id: string; name: string }> };
export type AvailabilityEntry = { day?: string; date?: string; gymId?: string; gymName?: string; slots: string[] };
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
/** Hours a trainer can offer: 05:00 … 22:00 (East Africa Time), one-hour sessions. */
export const HOUR_SLOTS = Array.from({ length: 18 }, (_, i) => `${String(i + 5).padStart(2, '0')}:00`);
export const PRESETS = { mornings: ['06:00', '07:00', '08:00', '09:00'], evenings: ['17:00', '18:00', '19:00', '20:00'] } as const;

export const weekdayOf = (day: unknown): Weekday | null => {
  const v = String(day ?? '').trim().toLowerCase();
  return WEEKDAYS.find(d => d === v || d.slice(0, 3) === v) ?? null;
};
/**
 * Split stored availability into the plain weekly hours this page edits and everything else (hours for one gym, or
 * for one date, which FitFlex or a gym set): those are kept exactly as they are and sent back unchanged.
 */
export function splitAvailability(entries: AvailabilityEntry[] | null | undefined) {
  const hours = Object.fromEntries(WEEKDAYS.map(d => [d, [] as string[]])) as Record<Weekday, string[]>;
  const kept: AvailabilityEntry[] = [];
  for (const entry of entries ?? []) {
    const day = weekdayOf(entry.day);
    if (!day || entry.gymId) { kept.push(entry); continue; }
    for (const s of entry.slots ?? []) if (!hours[day].includes(String(s))) hours[day].push(String(s));
  }
  return { hours, kept };
}
export const joinAvailability = (hours: Record<Weekday, string[]>, kept: AvailabilityEntry[]): AvailabilityEntry[] =>
  [...kept, ...WEEKDAYS.filter(d => hours[d].length).map(d => ({ day: d, slots: [...hours[d]].sort() }))];

export const trainerApi = {
  me: (token: string) => request<TrainerMe>('/trainer/me', {}, token),
  /** Only the fields sent are changed. */
  update: (token: string, body: Record<string, unknown>) => request<TrainerMe | { trainer: TrainerMe }>('/trainer/me', { method: 'PUT', body: JSON.stringify(body) }, token),
  specialties: () => request<string[]>('/settings/specialties'),
  /** Keeps the sign-in account's name and number the same as the profile just saved (one form for both, as in the app). */
  syncAccount: (token: string, data: { displayName: string; phone?: string }) => request<unknown>('/me/profile', { method: 'POST', body: JSON.stringify(data) }, token),
};
