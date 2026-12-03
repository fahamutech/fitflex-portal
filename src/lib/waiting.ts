// Phase 2B S7: how long a queue item has been waiting, and the oldest-first order for waiting lists.
// Presentation only: nothing here is sent to the server.
import type { MessageKey } from './i18n';

type T = (key: MessageKey) => string;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Whole units since `iso`, rounded down: under an hour in minutes, under a day in hours, then days. */
export function waitingParts(iso: string | null | undefined, now: number = Date.now()): { unit: 'now' | 'minute' | 'hour' | 'day'; n: number } | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const ms = Math.max(0, now - then);
  if (ms < MINUTE) return { unit: 'now', n: 0 };
  if (ms < HOUR) return { unit: 'minute', n: Math.floor(ms / MINUTE) };
  if (ms < DAY) return { unit: 'hour', n: Math.floor(ms / HOUR) };
  return { unit: 'day', n: Math.floor(ms / DAY) };
}

/** "3 days", "1 hour", "Under a minute"; an empty string when there is no usable date. */
export function waitingText(iso: string | null | undefined, t: T, now?: number): string {
  const p = waitingParts(iso, now);
  if (!p) return '';
  if (p.unit === 'now') return t('wait.now');
  const key = `wait.${p.unit}${p.n === 1 ? 'One' : 'Many'}` as MessageKey;
  return t(key).replace('{n}', String(p.n));
}

/** A copy of `rows` with the longest-waiting first; rows without a usable date go last, in their own order. */
export function oldestFirst<R>(rows: R[], dateOf: (row: R) => string | null | undefined): R[] {
  const time = (row: R) => {
    const iso = dateOf(row);
    const ms = iso ? new Date(iso).getTime() : NaN;
    return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
  };
  return rows.map((row, i) => ({ row, i, at: time(row) })).sort((a, b) => (a.at - b.at) || (a.i - b.i)).map(x => x.row);
}
