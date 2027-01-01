// A FitFlex Pass that opens every gym level (server switch PASS_ALL_GYMS, docs/pass-all-gyms.md in fitflex-functions).
// The server says how many times a pass still opens each level; members and gyms are shown only that. How a visit is
// counted (the "total" an admin sets in Settings) is never on a member's or a gym's screen.
import type { SubscriptionTierConfig } from './api';
import type { MessageKey } from './i18n';

/** Highest first: the order the texts use. */
export const PASS_LEVELS = ['luxury_executive', 'premium', 'midtier', 'standard'] as const;
export type PassLevel = typeof PASS_LEVELS[number];
export interface LevelVisits { level: string; listed?: boolean; left: number; max?: number; after?: Record<string, number> | null }
export interface PassVisits { visitsMade?: number; levels: LevelVisits[] }
export interface LevelDrop { level: string; from: number; to: number }
type T = (key: MessageKey) => string;

export const LEVEL_KEYS: Record<PassLevel, MessageKey> = {
  luxury_executive: 'plv.level.luxury_executive', premium: 'plv.level.premium', midtier: 'plv.level.midtier', standard: 'plv.level.standard',
};
const isLevel = (l: string): l is PassLevel => (PASS_LEVELS as readonly string[]).includes(l);
const rank = (l: string) => PASS_LEVELS.indexOf(l as PassLevel);   // 0 = highest
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** `passVisits` from the server, or null (an older server, the switch off, or no such pass). */
export function passVisitsFrom(raw: unknown): PassVisits | null {
  const levels = (raw as PassVisits | null)?.levels;
  if (!Array.isArray(levels)) return null;
  const ok = levels.filter(l => !!l && typeof l.level === 'string' && Number.isFinite(l.left));
  return ok.length ? { levels: ok } : null;
}

/** `visitsByLevel` of a pass on sale, highest level first; empty for any other pass. */
export function visitsByLevelFrom(raw: unknown): LevelVisits[] {
  if (!Array.isArray(raw)) return [];
  return (raw as { level: string; visits: number }[])
    .filter(l => !!l && isLevel(l.level) && Number.isFinite(l.visits))
    .map(l => ({ level: l.level, left: l.visits, max: l.visits }))
    .sort((a, b) => rank(a.level) - rank(b.level));
}

const listed = (v: PassVisits) => v.levels.filter(l => l.listed !== false && isLevel(l.level)).sort((a, b) => rank(a.level) - rank(b.level));

/** "2 times", or "every day" from 30 up. */
export const timesText = (n: number, t: T) => (n >= 30 ? t('plv.daily') : fill(t(n === 1 ? 'plv.timesOne' : 'plv.times'), { n }));

/** "Luxury 1 time, or Premium 2 times": the levels with visits left. On sale (`upTo`), "Luxury up to 1 time". */
export const levelList = (levels: LevelVisits[], t: T, upTo = false) =>
  levels.filter(l => l.left > 0 && isLevel(l.level)).map(l => `${t(LEVEL_KEYS[l.level as PassLevel])} ${upTo && l.left < 30 ? fill(t('plv.upTo'), { times: timesText(l.left, t) }) : timesText(l.left, t)}`).join(t('plv.join'));

/** What is left, as one sentence. `who`: "you" for a member, "they" for gym staff. */
export function leftText(v: PassVisits, t: T, who: 'you' | 'they' = 'you'): string {
  const list = levelList(listed(v), t);
  return list ? fill(t(who === 'you' ? 'plv.left' : 'plv.staff.left'), { list }) : t(who === 'you' ? 'plv.none' : 'plv.staff.none');
}

/** Refused because this gym's level is used up: that, and what is left elsewhere. */
export function usedUpText(v: PassVisits, level: string | null | undefined, t: T, who: 'you' | 'they' = 'you'): string {
  const list = levelList(listed(v), t);
  if (!list) return t(who === 'you' ? 'plv.none' : 'plv.staff.none');
  const p = who === 'you' ? 'plv' : 'plv.staff';
  const used = level && isLevel(level) ? fill(t(`${p}.usedUp` as MessageKey), { level: t(LEVEL_KEYS[level]) }) : t(`${p}.usedUpHere` as MessageKey);
  return `${used} ${fill(t(`${p}.still` as MessageKey), { list })}`;
}

/** The highest level that loses a visit, from a preview's `drops`. */
export function highestDrop(raw: unknown): LevelDrop | null {
  if (!Array.isArray(raw)) return null;
  return (raw as LevelDrop[]).filter(d => !!d && isLevel(d.level) && Number.isFinite(d.from) && Number.isFinite(d.to))
    .sort((a, b) => rank(a.level) - rank(b.level))[0] ?? null;
}

/** The same, worked out from what a visit at `level` would leave. */
export function dropAt(v: PassVisits, level: string | null | undefined): LevelDrop | null {
  const here = v.levels.find(l => l.level === level);
  if (!here || !here.after || here.left === 0 || !isLevel(here.level)) return null;
  const after = here.after;
  return highestDrop(listed(v)
    .filter(l => rank(l.level) < rank(here.level) && (after[l.level] ?? l.left) < l.left)
    .map(l => ({ level: l.level, from: l.left, to: after[l.level] })));
}

export const dropText = (d: LevelDrop, t: T) =>
  fill(t(d.to === 0 ? 'plv.dropNone' : 'plv.drop'), { level: t(LEVEL_KEYS[d.level as PassLevel]), from: d.from, to: d.to });

// ── Settings (FitFlex staff only) ──────────────────────────────────────────────────────────────────────────────────

/** Mirrors shared/pass-visits.mjs in the backend, for the preview beside the form. The backend decides. */
export const LEVEL_WEIGHT: Record<PassLevel, number> = { standard: 1, midtier: 2, premium: 4, luxury_executive: 8 };
export const PASS_BUDGET = { min: 8, max: 1000 };
export const PASS_MAX_VISITS = { min: 1, max: 31 };

/** The numbers agreed on 31 Dec 2026. */
export const AGREED_PLANS: Record<string, { budget: number; maxVisits: number; maxLuxury?: number }> = {
  basic: { budget: 16, maxVisits: 30, maxLuxury: 1 }, pro: { budget: 40, maxVisits: 30, maxLuxury: 3 },
  premium: { budget: 96, maxVisits: 30, maxLuxury: 6 }, executive: { budget: 224, maxVisits: 30 },
};

const wholeIn = (v: unknown, r: { min: number; max: number }) => Number.isInteger(v) && (v as number) >= r.min && (v as number) <= r.max;
/** True when the tier has no plan, or a usable one: the backend's own rule for saving. */
export const allGymsValid = (t: SubscriptionTierConfig) =>
  t.allGyms == null || (wholeIn(t.allGyms.budget, PASS_BUDGET) && wholeIn(t.allGyms.maxVisits, PASS_MAX_VISITS)
    && (t.allGyms.maxLuxury == null || wholeIn(t.allGyms.maxLuxury, PASS_MAX_VISITS)));

/** What a member of this tier would get at each level, or null while the plan is missing or unusable. */
export function planPreview(t: SubscriptionTierConfig): Record<PassLevel, number> | null {
  const p = t.allGyms;
  if (!p || !allGymsValid(t)) return null;
  return Object.fromEntries(PASS_LEVELS.map(l => [l, Math.min(
    Math.floor((p.budget as number) / LEVEL_WEIGHT[l]), p.maxVisits as number, l === 'luxury_executive' ? p.maxLuxury ?? Infinity : Infinity)])) as Record<PassLevel, number>;
}
