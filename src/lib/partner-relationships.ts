// Partner relationships (flag NEXT_PUBLIC_PARTNER_RELATIONSHIPS): the businesses FitFlex wants to work with. Types and API.
import { qs, request } from './api';
import { errorBody, errorCode, isOffline, type Area } from './gym-directory';

export const PARTNER_TYPES = ['gym', 'trainer', 'vendor', 'hotel', 'insurer', 'corporate'] as const;
export const STAGES = ['identified', 'contacted', 'engaged', 'meeting', 'evaluating', 'agreed', 'converted'] as const;
export const DISPOSITIONS = ['open', 'on_hold', 'declined', 'disqualified'] as const;
export const RESPONSES = ['no_answer', 'replied', 'call_back', 'interested', 'not_now', 'refused'] as const;
export const DECLINE_REASONS = ['price_or_commission', 'does_not_want_app', 'with_competitor', 'too_small_or_seasonal', 'not_reachable', 'closing_or_moved', 'trust_or_payment', 'other'] as const;
export const SOURCES = ['field_visit', 'referral', 'social_media', 'whatsapp', 'website_enquiry', 'directory_listing', 'member_request', 'import', 'self_registration', 'claim', 'existing_partner', 'other'] as const;
export const PRIORITIES = ['high', 'normal', 'low'] as const;
export const ACTIVITY_KINDS = ['call', 'visit', 'message', 'email', 'meeting', 'demo', 'note'] as const;
export const CHANNELS = ['phone', 'whatsapp', 'sms', 'email', 'in_person', 'social_media', 'video', 'other'] as const;
export const TASK_KINDS = ['call', 'visit', 'message', 'email', 'meeting', 'send_information', 'other'] as const;
export const CONTACT_ROLES = ['owner', 'manager', 'reception', 'finance', 'other'] as const;
export const CONTACT_SOURCES = ['the_person', 'colleague', 'public_information', 'referral', 'fitflex_account', 'other'] as const;
export const INBOX_KINDS = ['open_claim', 'owner_registration', 'published_listing', 'directory_draft', 'existing_partner'] as const;
export const WHEN = ['overdue', 'today', 'upcoming'] as const;

export type Stage = typeof STAGES[number]; export type Disposition = typeof DISPOSITIONS[number]; export type InboxKind = typeof INBOX_KINDS[number];
export type Person = { id: string; name: string | null } | null;
type Place = { region: string | null; district: string | null };
export type Conversion = { total: number; activated: number; state: 'not_applicable' | 'none' | 'partial' | 'full' };
export type Row = {
  id: string; partnerType: typeof PARTNER_TYPES[number]; name: string | null; area: Place; areaText: string | null; stage: Stage; disposition: Disposition; responseStatus: string; priority: typeof PRIORITIES[number]; reviewOn: string | null;
  officer: Person; source: string; branches: number; conversion: Conversion; convertedAt: string | null; nextFollowUp: { dueOn: string; overdue: boolean } | null; updatedAt: string; version: number;
};
/** `now` and `reached` are separate: a suspended gym is not activated now, and was. `reachedAt: null` with `reached` = the date was never recorded. */
/** What the records do and do not show about money. None of it is an amount, and none of it is FitFlex revenue. */
export type Evidence = { kind: string; state: 'recorded' | 'none' | 'not_recorded'; type: string | null; source: string | null; at: string | null; refunded?: boolean };
export type Milestone = { evidence?: Evidence[]; transactionType?: string | null; key: string; applies: boolean; now: boolean; reached: boolean; reachedAt: string | null; note: string | null; basis: string | null; missing?: string[]; ownPlans?: boolean; passVisits?: boolean };
export type LinkedGym = { id: string; linkId: string; name: string; address: string | null; area: Place; linkedAt: string; milestones: Milestone[]; activated: boolean; counts: boolean };
export type Contact = { id: string; role: string; name: string | null; phone: string | null; email: string | null; preferredLanguage: string | null; mayContact: 'yes' | 'no' | 'unknown'; mayContactBasis: string | null; source: string; erased: boolean; version: number };
export type Activity = {
  id: string; kind: string; channel: string | null; at: string; recordedAt: string; by: Person; contactId: string | null; responseStatus: string | null; note: string | null; noteHidden: boolean; noteErased: boolean; correctsId: string | null; correctedBy: string | null;
  data: { from?: string; to?: string; reason?: string; reviewOn?: string; officer?: Person; change?: string; kind?: string };
};
export type FollowUp = { id: string; dueOn: string; kind: string; note: string | null; status: 'open' | 'done' | 'cancelled'; overdue: boolean; assignedTo: Person; closedAt: string | null; closedBy: Person };
export type Relationship = Row & {
  ownName: string | null; adminRegionId: string | null; adminDistrictId: string | null; knownBranches: number | null; priorityReason: string | null; sourceRef: string | null; closeReason: string | null; closeNote: string | null; openedAt: string; openedBy: Person; closedAt: string | null;
  gyms: LinkedGym[]; accounts: { linkId: string; kind: 'account' | 'organization'; name: string | null }[]; contacts: Contact[]; contactsHidden: boolean; activities: Activity[]; moreActivities: boolean; activityPage: number; followUps: FollowUp[];
  can: { work: boolean; manage: boolean; take: boolean; convert: boolean };
};
export type Page<K extends string, T> = { [P in K]: T[] } & { total: number; page: number; limit: number };
export type InboxGym = { id: string; name: string; address: string | null; area: Place; kind: InboxKind; source: string; since: string | null; ownerVerified: boolean };
export type InboxPage = Page<'gyms', InboxGym> & { counts: Record<InboxKind, number> };
export type FoundRelationship = { id: string | null; name: string | null; officer: string | null; stage: Stage | null };
export type Found = { relationships: FoundRelationship[]; gyms: { id: string; name: string; address: string | null; region: string | null; linked: boolean; relationshipId: string | null; officer: string | null }[] };
export type Filters = { q: string; partnerType: string; stage: string; disposition: string; priority: string; responseStatus: string; officer: string; region: string; district: string };
export const NO_FILTERS: Filters = { q: '', partnerType: '', stage: '', disposition: '', priority: '', responseStatus: '', officer: '', region: '', district: '' };
export type MyFollowUp = FollowUp & { relationship: Pick<Row, 'id' | 'name' | 'area' | 'areaText' | 'stage' | 'priority'> };
export type FollowUpPage = Page<'followUps', MyFollowUp> & { counts: Record<typeof WHEN[number], number> };

const base = '/admin/partner-relationships'; const rec = (id: string) => `${base}/records/${encodeURIComponent(id)}`;
const send = (token: string, path: string, method: string, body: object) => request<{ relationship: Relationship }>(path, { method, body: JSON.stringify(body) }, token).then(r => r.relationship);
export const relationsApi = {
  list: (token: string, f: Partial<Filters>, page = 1) => request<Page<'relationships', Row>>(`${base}/records${qs({ ...f, page })}`, {}, token),
  board: (token: string, f: Partial<Filters>) => request<{ columns: { stage: Stage; total: number; relationships: Row[] }[]; limit: number }>(`${base}/board${qs(f)}`, {}, token),
  get: (token: string, id: string, page = 1) => request<{ relationship: Relationship }>(`${rec(id)}${qs({ page })}`, {}, token).then(r => r.relationship),
  create: (token: string, body: object) => send(token, `${base}/records`, 'POST', body),
  edit: (token: string, id: string, body: object) => send(token, rec(id), 'PATCH', body),
  /** A step on one relationship: stage, disposition, assign, activities, contacts, follow-ups, links. */
  act: (token: string, id: string, action: string, body: object) => send(token, `${rec(id)}/${action}`, 'POST', body),
  /** A step on one of its entries, e.g. ('contacts', cid, 'erase'). */
  child: (token: string, id: string, list: string, childId: string, action: string, body: object = {}) => send(token, `${rec(id)}/${list}/${encodeURIComponent(childId)}/${action}`, 'POST', body),
  editContact: (token: string, id: string, contactId: string, body: object) => send(token, `${rec(id)}/contacts/${encodeURIComponent(contactId)}`, 'PATCH', body),
  followUps: (token: string, q: { when?: string; who?: string; page?: number }) => request<FollowUpPage>(`${base}/my-follow-ups${qs(q)}`, {}, token),
  inbox: (token: string, q: { kind?: string; q?: string; region?: string; district?: string; page?: number }) => request<InboxPage>(`${base}/inbox${qs(q)}`, {}, token),
  inboxGym: (token: string, id: string) => request<{ gym: InboxGym & { milestones: Milestone[] }; matches: FoundRelationship[] }>(`${base}/inbox/${encodeURIComponent(id)}`, {}, token),
  officers: (token: string) => request<{ officers: { id: string; name: string | null }[] }>(`${base}/officers`, {}, token).then(r => r.officers),
  areas: (token: string) => request<{ areas: Area[] }>(`${base}/areas`, {}, token).then(r => r.areas),
};

/** Codes with their own sentence (prel.err.<code>). */
const TOLD = new Set(['relationship_not_found', 'take_it_first', 'version_conflict', 'gym_already_linked', 'gym_merged', 'gym_archived', 'gym_not_found', 'not_activated', 'relationship_not_open', 'relationship_closed', 'already_corrected', 'follow_up_closed', 'contact_erased', 'do_not_contact', 'nothing_to_change', 'acl_forbidden', 'too_many_links']);
/** Fields whose error is shown by name (prel.field.<field>). */
const FIELDS = new Set(['name', 'phone', 'email', 'knownBranches', 'dueOn', 'reviewOn', 'at', 'note', 'reason', 'mayContactBasis', 'contactId', 'closeNote', 'adminRegionId', 'adminDistrictId', 'officerId', 'sourceRef']);
/** What went wrong, for a person. `tx` fills in the names. */
export function relationError(tx: (key: string, vars?: Record<string, string | number>) => string, e: unknown): string {
  if (isOffline(e)) return tx('prel.err.offline');
  const code = errorCode(e); const body = errorBody(e);
  if (code === 'invalid_field' && body.reason === 'asked_to_stop') return tx('prel.err.asked_to_stop');
  if (code === 'invalid_field' && FIELDS.has(String(body.field))) return tx('prel.err.field', { field: tx(`prel.field.${body.field}`) });
  if (code === 'gym_already_linked' && body.officer) return tx('prel.err.gym_already_linked.with', { name: String(body.officer) });
  return tx(`prel.err.${code && TOLD.has(code) ? code : 'generic'}`);
}
