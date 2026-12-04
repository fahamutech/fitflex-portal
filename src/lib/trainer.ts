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

// ── Part 2: sessions, earnings, payout statements, reviews ──

export type SessionStatus = 'payment_pending' | 'payment_rejected' | 'confirmed' | 'completed' | 'no_show' | 'cancelled' | 'scheduled';
/** One row of the trainer's day: a member's booking, or a session the trainer recorded by hand. */
export interface TrainerSession {
  id: string;
  source: 'booking' | 'manual';
  date: string;
  slot: string | null;
  gym?: { id: string; name: string } | null;
  locationType?: 'my_gym' | 'other_gym' | 'other_location';
  locationLabel?: string | null;
  amountTzs: number;
  status: SessionStatus;
  member?: { id: string; displayName: string | null } | null;
  customerName?: string | null;
  /** What the server allows now; missing when its session-outcomes switch is off. */
  actions?: { canComplete: boolean; canMarkNoShow: boolean };
}
/** A booking as GET /trainer/bookings returns it (only what this workspace reads). */
export interface TrainerBookingRow {
  id: string; date: string; slot: string; status: SessionStatus; amountTzs?: number; trainerPayoutTzs?: number;
  member?: { id: string; displayName: string | null } | null; gym?: { id: string; name: string } | null;
  actions?: { canComplete: boolean; canMarkNoShow: boolean };
}
export interface TrainerEarnings { totalTzs: number; bookingTzs: number; manualTzs: number; bookingCount: number; manualSessionCount: number }
export interface ScheduleDay {
  date: string; weekday: string;
  slots: Array<{ slot: string; status: 'available' | 'booked' | 'past'; booking?: { id: string; status: string; member?: { displayName: string | null } | null } }>;
}
export interface TrainerStatement {
  id: string; periodStartDate: string; periodEndDate: string; status: string; sessionCount?: number; listTzs?: number; commissionTzs: number; finalNetTzs: number;
  onHold?: boolean; holdReason?: string | null; paidAt?: string | null; paymentReference?: string | null;
  paidTo?: { method: string | null; provider: string | null; accountLast4: string | null } | null;
}
export interface TrainerStatementLine {
  id: string; date?: string; slot?: string | null; memberName?: string | null; basis?: 'completed' | 'no_show' | 'took_place';
  listPriceTzs?: number; commissionTzs: number; payoutTzs: number;
}
export interface TrainerReview { id: string; rating: number; text?: string | null; createdAt: string; memberName?: string | null }

/** Ids go into the path: anything that is not a plain id is refused before a request is made. */
const idOf = (id: string) => { if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error('invalid_id'); return id; };
const post = <T>(path: string, token: string, body?: unknown) => request<T>(path, { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, token);

export const trainerWork = {
  sessions: (token: string, date: string) => request<{ date: string; sessions: TrainerSession[] }>(`/trainer/sessions?date=${encodeURIComponent(date)}`, {}, token),
  bookings: (token: string) => request<TrainerBookingRow[]>('/trainer/bookings', {}, token),
  schedule: (token: string) => request<{ days: ScheduleDay[] }>('/trainer/schedule?days=21', {}, token),
  earnings: (token: string) => request<TrainerEarnings>('/trainer/earnings', {}, token),
  complete: (token: string, id: string) => post<unknown>(`/trainer/bookings/${idOf(id)}/complete`, token),
  noShow: (token: string, id: string) => post<unknown>(`/trainer/bookings/${idOf(id)}/no-show`, token),
  cancel: (token: string, id: string) => post<{ refund?: unknown | null }>(`/trainer/bookings/${idOf(id)}/cancel`, token),
  record: (token: string, body: Record<string, unknown>) => post<unknown>('/trainer/sessions', token, body),
  statements: (token: string) => request<{ statements: TrainerStatement[]; payoutReady: boolean; payoutBlockedBy: string | null }>('/trainer/statements', {}, token),
  statement: (token: string, id: string) => request<{ statement: TrainerStatement; lines: TrainerStatementLine[] }>(`/trainer/statements/${idOf(id)}`, {}, token),
  reviews: (token: string) => request<{ summary: { averageRating: number | null; reviewCount: number; distribution: Record<string, number> }; reviews: TrainerReview[] }>('/trainer/reviews', {}, token),
};

/** When a session starts (East Africa Time), or NaN when the date or time cannot be read. */
export const startOf = (date: string, slot: string | null | undefined) => Date.parse(`${date}T${slot ?? ''}:00+03:00`);
export const bookingAsSession = (b: TrainerBookingRow): TrainerSession => ({
  id: b.id, source: 'booking', date: b.date, slot: b.slot, gym: b.gym ?? null, amountTzs: b.trainerPayoutTzs ?? b.amountTzs ?? 0,
  status: b.status, member: b.member ?? null, actions: b.actions,
});
/**
 * What the page offers for a row. The server decides again on every request; this only hides buttons that would be
 * refused. With the server's own `actions` missing (its switch is off) completing follows the same rule the app uses.
 */
export function offered(s: TrainerSession, now = Date.now()) {
  if (s.source !== 'booking') return { complete: false, noShow: false, cancel: false };
  const start = startOf(s.date, s.slot);
  const started = !Number.isNaN(start) && start <= now;
  return {
    complete: s.actions ? s.actions.canComplete : s.status === 'confirmed' && started,
    noShow: Boolean(s.actions?.canMarkNoShow),
    cancel: (s.status === 'confirmed' || s.status === 'payment_pending') && !Number.isNaN(start) && !started,
  };
}

// ── Slice 4B part 1: enquiries, clients, goals ──

export interface Enquiry {
  id: string; type: 'enquiry' | 'interest'; status: 'new' | 'read' | 'replied' | 'closed'; unread: boolean;
  lastMessageAt?: string | null; createdAt?: string | null;
  member?: { id: string; displayName: string | null } | null;
  messages: Array<{ id: string; from: 'member' | 'trainer'; text: string; at: string }>;
}
export const SHARE_KEYS = ['steps', 'distance', 'activeMinutes', 'workoutHistory', 'workoutDetails', 'goals', 'streaks', 'challenges'] as const;
export type ShareKey = (typeof SHARE_KEYS)[number];
export interface GoalProgress { current: number; target: number; completed: boolean }
export interface ClientSummary {
  week: { workouts?: number; steps?: number; distanceKm?: number; activeMinutes?: number };
  attention: Array<{ kind: 'attention' | 'positive'; code: string; value?: number | null }>;
  goal?: { type: string; period: string } & GoalProgress;
  streak?: { current: number; best: number };
  plannedNext7Days?: number; lastWorkoutDate?: string | null;
}
export interface TrainerClient {
  id: string; status: 'pending' | 'active' | 'declined' | 'ended'; requestedAt?: string; connectedAt?: string | null;
  permissions?: Partial<Record<ShareKey, boolean>>;
  member?: { id: string; displayName: string | null; username?: string } | null;
  summary?: ClientSummary;
}
export type GoalType = 'workouts' | 'steps' | 'active_minutes' | 'distance_km' | 'custom';
export type GoalPeriod = 'day' | 'week' | 'month' | 'custom';
export interface AssignedGoal {
  id: string; type: GoalType; period: GoalPeriod; target: number; startDate?: string | null; endDate?: string | null; title?: string | null;
  challengeId?: string | null; status: 'active' | 'paused' | 'archived'; progress?: GoalProgress;
}
export interface ClientOverview {
  client: TrainerClient;
  summary: ClientSummary;
  activity?: { days: Array<{ date: string; steps?: number; distanceKm?: number; activeMinutes?: number }> };
  workouts?: Array<{ id: string; name: string; scheduledDate: string; assignedByYou: boolean; status?: string; setsCompleted?: number; setsTotal?: number; durationMinutes?: number | null }>;
  goals?: Array<{ id: string; type: GoalType; period: GoalPeriod; title?: string | null; source?: string } & GoalProgress>;
  streaks?: { activity?: { current: number; best: number } };
  challenges?: Array<{ id: string; name: string; target: number; progress: number; completed: boolean; endDate: string }>;
  assignedGoals: AssignedGoal[];
  goalChallenges?: Array<{ id: string; name: string; type: string; target: number; startDate: string; endDate: string }>;
}

export const trainerPeople = {
  enquiries: (token: string) => request<Enquiry[]>('/trainer/engagements', {}, token),
  reply: (token: string, id: string, message: string) => post<{ engagement: Enquiry }>(`/trainer/engagements/${idOf(id)}/reply`, token, { message }),
  read: (token: string, id: string) => post<{ engagement: Enquiry }>(`/trainer/engagements/${idOf(id)}/read`, token),
  close: (token: string, id: string) => post<{ engagement: Enquiry }>(`/trainer/engagements/${idOf(id)}/close`, token),
  clients: (token: string) => request<TrainerClient[] | { clients: TrainerClient[] }>('/trainer/clients', {}, token).then(r => (Array.isArray(r) ? r : r.clients ?? [])),
  decide: (token: string, id: string, accept: boolean) => post<unknown>(`/trainer/clients/${idOf(id)}/${accept ? 'accept' : 'decline'}`, token),
  end: (token: string, id: string) => post<unknown>(`/trainer/clients/${idOf(id)}/end`, token),
  client: (token: string, id: string) => request<ClientOverview>(`/trainer/clients/${idOf(id)}`, {}, token),
  setGoal: (token: string, id: string, body: Record<string, unknown>) => post<unknown>(`/trainer/clients/${idOf(id)}/goals`, token, body),
  /** Only the fields sent are changed. */
  updateGoal: (token: string, id: string, goalId: string, body: Record<string, unknown>) =>
    request<unknown>(`/trainer/clients/${idOf(id)}/goals/${idOf(goalId)}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
};
export const isPlainId = (id: string | null | undefined): id is string => !!id && /^[A-Za-z0-9_-]{1,100}$/.test(id);

// ── Slice 4B part 2: workout templates and assigning them ──

export const WORKOUT_TYPES = ['strength', 'hiit', 'functional', 'mobility', 'stretching', 'sports', 'other'] as const;
export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'hamstrings', 'glutes', 'calves', 'core', 'hips', 'full_body'] as const;
export const AREA_GROUPS: Array<{ id: string; areas: string[] }> = [
  { id: 'upper_body', areas: ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms'] },
  { id: 'lower_body', areas: ['glutes', 'quadriceps', 'hamstrings', 'inner_thighs', 'calves'] },
  { id: 'core', areas: ['abs', 'obliques', 'lower_back'] },
  { id: 'general', areas: ['full_body', 'mobility', 'cardio'] },
];
export const MAX_TEMPLATE_EXERCISES = 20;
export const MAX_ASSIGN_DATES = 12;
/** One exercise in a template: what to do. Exactly one of reps and duration (seconds) is set. */
export interface TemplateExercise {
  exerciseName: string; libraryId?: string; muscleGroup?: string | null; sets: number; reps?: number | null; duration?: number | null;
  instructions?: string | null; tracksWeight?: boolean;
}
export interface WorkoutTemplate {
  id: string; name: string; description?: string | null; activityType: string; estimatedDuration?: number | null; exercises: TemplateExercise[];
}
export interface LibraryExercise {
  id: string; name: string; targetAreas?: string[]; equipment?: string[]; defaultSets?: number; defaultReps?: number; defaultDuration?: number;
  instructions?: string[] | string | null; tracksWeight?: boolean;
}
/** A library exercise as a template exercise (the same mapping the app uses). */
export const fromLibrary = (e: LibraryExercise): TemplateExercise => {
  const how = Array.isArray(e.instructions) ? e.instructions.join(' ') : (e.instructions ?? '');
  const reps = e.defaultReps ?? (e.defaultDuration == null ? 10 : null);
  return {
    exerciseName: e.name, libraryId: e.id, muscleGroup: e.targetAreas?.[0] ?? null, sets: Math.min(10, Math.max(1, e.defaultSets ?? 3)),
    reps, duration: reps == null ? e.defaultDuration ?? null : null, instructions: how.slice(0, 500) || null, tracksWeight: e.tracksWeight === true,
  };
};

export const trainerWorkouts = {
  templates: (token: string) => request<{ plans: WorkoutTemplate[] }>('/trainer/plans', {}, token).then(r => r.plans ?? []),
  create: (token: string, body: Record<string, unknown>) => post<{ plan: WorkoutTemplate }>('/trainer/plans', token, body),
  update: (token: string, id: string, body: Record<string, unknown>) => request<{ plan: WorkoutTemplate }>(`/trainer/plans/${idOf(id)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  remove: (token: string, id: string) => request<unknown>(`/trainer/plans/${idOf(id)}`, { method: 'DELETE' }, token),
  library: (token: string, lang: string) => request<{ exercises: LibraryExercise[] }>(`/training/exercises?lang=${lang === 'sw' ? 'sw' : 'en'}`, {}, token).then(r => r.exercises ?? []),
  assign: (token: string, clientId: string, planId: string, dates: string[]) => post<unknown>(`/trainer/clients/${idOf(clientId)}/workouts`, token, { planId: idOf(planId), dates }),
  cancelAssigned: (token: string, workoutId: string) => request<unknown>(`/trainer/workouts/${idOf(workoutId)}`, { method: 'DELETE' }, token),
};
/** The label of a body area; an area this page has no label for is shown as its plain name. */
export const areaLabel = (t: (key: never) => string, area: string) => {
  const key = `tr.area.${area}`;
  const text = (t as unknown as (k: string) => string)(key);
  return text === key || !text ? area.replace(/_/g, ' ') : text;
};

// ── Slice 4B part 3: training plans a trainer makes for a client ──

export const PLAN_WEEKS = [2, 4, 6, 8, 12] as const;
export const PLAN_DAYS_PER_WEEK = [2, 3, 4, 5, 6] as const;
export const MAX_PLAN_SESSIONS = 6;
/** What a weekday holds when a plan is laid out: rest, FitFlex's suggested session, or the id of a saved workout. */
export const REST = 'rest';
export const SUGGESTED = 'suggested';
export interface MadePlan {
  id: string; name: string; note?: string | null; status: 'offered' | 'active' | 'completed' | 'cancelled' | 'declined';
  durationWeeks: number; daysPerWeek: number; startDate?: string; endDate?: string;
  layout: Array<{ day: number; name: string; suggested?: boolean; planId?: string }>;
  progress?: { sessions: number; completed: number; skipped: number; missed: number };
}
export interface PlanSuggestion { usedClientPreferences: boolean; days: Array<{ day: number; name: string; estimatedDuration?: number | null; exercises?: unknown[] }> }

export const trainerPlans = {
  list: (token: string, clientId: string) => request<{ plans: MadePlan[] }>(`/trainer/clients/${idOf(clientId)}/training-plans`, {}, token).then(r => r.plans ?? []),
  suggest: (token: string, clientId: string, body: Record<string, unknown>) => post<PlanSuggestion>(`/trainer/clients/${idOf(clientId)}/training-plans/suggestion`, token, body),
  offer: (token: string, clientId: string, body: Record<string, unknown>) => post<unknown>(`/trainer/clients/${idOf(clientId)}/training-plans`, token, body),
  /** Only what is sent changes; the week is rescheduled only when `days` is sent. */
  edit: (token: string, planId: string, body: Record<string, unknown>) => request<unknown>(`/trainer/training-plans/${idOf(planId)}`, { method: 'PUT', body: JSON.stringify(body) }, token),
  cancel: (token: string, planId: string) => post<unknown>(`/trainer/training-plans/${idOf(planId)}/cancel`, token),
};

// ── Slice 4C part 1: gyms a trainer can train at, joining one, and their passes ──

export type GymAccess = 'home' | 'trainer_pass' | 'member_plan' | 'unavailable';
export type PassPeriod = 'daily' | 'weekly' | 'monthly';
export interface TrainerPass {
  id: string; kind: 'trainer_pass' | 'member_plan'; plan: PassPeriod; status: 'active' | 'payment_pending' | 'expired' | 'payment_rejected' | 'payment_cancelled' | 'cancelled' | string;
  startedAt?: string; expiresAt?: string | null; homeGymId?: string;
  gym?: { id: string; name: string; location?: string | null } | null;
  paymentRequest?: { id: string; amountTzs: number; status: string } | null;
}
export interface TrainerGym {
  id: string; name: string; location?: string | null; verified?: boolean;
  trainerAccess?: { access: GymAccess; options: Array<{ kind: 'trainer_pass' | 'member_plan'; period: PassPeriod; feeTzs: number }> };
  currentPass?: TrainerPass | null;
}
export const trainerGyms = {
  list: (token: string) => request<TrainerGym[]>('/trainer/gyms', {}, token),
  apply: (token: string, gymId: string) => post<unknown>(`/trainer/gyms/${idOf(gymId)}/apply`, token),
  cancelApplication: (token: string, gymId: string) => post<unknown>(`/trainer/gyms/${idOf(gymId)}/apply/cancel`, token),
  passes: (token: string) => request<TrainerPass[]>('/trainer/passes', {}, token),
  /** Withdraws a request that is still waiting for payment; a paid pass is never touched by this. */
  withdrawPass: (token: string, passId: string) => post<unknown>(`/trainer/passes/${idOf(passId)}/cancel`, token),
};

// ── Slice 4C part 2: buying a pass or plan, and paying a trainer pass by mobile money ──

export interface PayRequest { id: string; amountTzs: number; status?: string }
export type PayState = 'in_progress' | 'completed' | 'failed' | 'held' | 'none';
export interface PayAnswer { state: PayState; reason?: string; alreadyRequested?: boolean }
export interface PayOptions { enabled: boolean; provider?: string; environment?: string | null; mobileMoney?: { products: string[] } }
/** The product name the server uses for a trainer's own gym pass. */
export const TRAINER_GYM_PASS = 'TRAINER_GYM_PASS';
/** A trainer pays only their own trainer pass by mobile money, and only while the server lists it for them. */
export const canPayTrainerPass = (o: PayOptions | null | undefined) => Boolean(o?.enabled && o.mobileMoney?.products?.includes(TRAINER_GYM_PASS));
export const trainerPay = {
  /** Asking twice is refused by the server (`trainer_pass_pending`), so a repeat cannot make two passes. */
  buyPass: (token: string, gymId: string, period: PassPeriod) => post<{ subscription: { id: string }; paymentRequest: PayRequest | null }>(`/trainer/gyms/${idOf(gymId)}/trainer-pass`, token, { period }),
  buyPlan: (token: string, gymId: string, plan: PassPeriod) => post<{ subscription: { id: string }; paymentRequest: PayRequest | null }>(`/trainer/gyms/${idOf(gymId)}/member-plan`, token, { plan }),
  options: (token: string) => request<PayOptions>('/payments/options', {}, token),
  /** Sends the payment prompt to the phone. Nothing is paid until the server says so on `refresh`. */
  mobileMoney: (token: string, paymentId: string, phone: string, network: string | null) => post<PayAnswer>(`/me/payments/${idOf(paymentId)}/mobile-money`, token, network ? { phone, network } : { phone }),
  /** Where the payment stands. It settles nothing. */
  refresh: (token: string, paymentId: string) => post<PayAnswer>(`/me/payments/${idOf(paymentId)}/refresh`, token),
};

// ── Registering as a trainer on the web (flag NEXT_PUBLIC_TRAINER_REGISTRATION) ──

export type Contact = { phone: string } | { email: string };
export interface RegisterStarted { sent: boolean; channel?: string; identifierType?: 'phone' | 'email'; identifierValue?: string; expiresInSeconds?: number; resendAfterSeconds?: number }
export interface TermsText { required?: boolean; accepted: boolean; version: string; title: string; reference?: string; sections: Array<{ heading?: string; text: string }> }
/** A refusal of the registration token is an answer about the registration, not a dead session. */
const tokenRefusal = (body: unknown) => (body as { error?: string } | null)?.error === 'registration_token_invalid';
export const trainerRegistration = {
  options: () => request<{ pinLogin?: boolean; smsCodes?: boolean; emailCodes?: boolean }>('/auth/options'),
  start: (contact: Contact, locale: string) => request<RegisterStarted>('/auth/register/start', { method: 'POST', body: JSON.stringify({ ...contact, locale }) }),
  /** The token is kept in memory only, for the next step. */
  confirm: (contact: Contact, code: string) => request<{ verified: boolean; registrationToken: string }>('/auth/register/confirm', { method: 'POST', body: JSON.stringify({ ...contact, code }) }),
  /** Creates the trainer account and signs in. The PIN travels in this request body and nowhere else. */
  complete: (registrationToken: string, pin: string, displayName: string) =>
    request<{ token: string; user: { id: string; userType: string; displayName?: string | null; email?: string | null } }>(
      '/auth/register/complete', { method: 'POST', body: JSON.stringify({ registrationToken, role: 'trainer', pin, displayName }) }, undefined, tokenRefusal),
  terms: (token: string, locale: string) => request<TermsText>(`/me/terms?lang=${locale === 'sw' ? 'sw' : 'en'}`, {}, token),
  acceptTerms: (token: string, version: string) => post<unknown>('/me/terms', token, { version }),
  /** Whether the server wants a date of birth from this person (its PARTNER_DOB_REQUIRED switch; 404 when off). */
  personalDetails: (token: string) => request<{ ask?: boolean }>('/me/personal-details', {}, token),
  /** Saves the profile. Sending it again changes nothing more (the server updates the same profile). */
  profile: (token: string, body: Record<string, unknown>) => post<unknown>('/trainer/register', token, body),
};
