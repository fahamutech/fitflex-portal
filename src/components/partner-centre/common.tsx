'use client';
// Partner "Plans & billing" centre: pieces every tab shares. Nothing here charges anyone or restricts a feature.
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { ApiError } from '@/lib/api';
import type { MessageKey } from '@/lib/i18n';
import type { AttemptStage, FeatureRow, PaymentAttempt } from '@/lib/partner-centre';
import { Badge, Button, ErrorState, SkeletonCard } from '@/components/shared';

export type Tp = (key: string, vars?: Record<string, string | number>) => string;
const fill = (text: string, vars?: Record<string, string | number>) =>
  (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

export function usePcc() {
  const { token, t, locale } = useApp();
  const tp: Tp = useCallback((key, vars) => fill(t(key as MessageKey) || key, vars), [t]);
  const has = useCallback((key: string) => { const v = t(key as MessageKey); return !!v && v !== key; }, [t]);
  return { token, tp, has, locale };
}

const TZ = 'Africa/Dar_es_Salaam';
export const day = (iso: string | null | undefined, locale: string) =>
  (iso ? new Date(iso).toLocaleDateString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '—');
/** Owner decision D-8 (2026-10-19), kept 24 Dec 2026 (option C): money is displayed as "TSh"; TZS stays the data code. */
export const tzs = (n: number | null | undefined, locale: string) => `TSh ${Number(n ?? 0).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB')}`;
/** A name in the partner's language: the Swahili name when there is one, else the English. */
export const named = (o: { name: string; nameSw?: string | null }, locale: string) => (locale === 'sw' && o.nameSw ? o.nameSw : o.name);

/** The words for an API refusal: a known code if we have words for it, else the code. Never a stack or a raw body. */
export function refusal(tp: Tp, has: (k: string) => boolean, err: unknown): string {
  if (!(err instanceof ApiError)) return tp('pcc.err.generic');
  const b = (err.body ?? {}) as { error?: string; retryAfterSeconds?: number; field?: string; reference?: string; max?: number };
  if (err.status === 429) return tp(b.error && has(`pcc.err.${b.error}`) ? `pcc.err.${b.error}` : 'pcc.err.rate_limited', { seconds: b.retryAfterSeconds ?? 60 });
  if (err.status === 403) return tp('pcc.err.forbidden');
  if (b.error && has(`pcc.err.${b.error}`)) return tp(`pcc.err.${b.error}`, { reference: b.reference ?? '', max: b.max ?? '' });
  if (b.error) return tp('pcc.err.code', { code: b.field ? `${b.error} (${b.field})` : b.error });
  return tp('pcc.err.generic');
}

/** Loading → a skeleton; failure → a retry; then the content. */
export function Load<T>({ load, deps, children, testId }: { load: () => Promise<T>; deps: unknown[]; children: (data: T, reload: () => void) => ReactNode; testId?: string }) {
  const { tp } = usePcc();
  const [state, setState] = useState<{ data?: T; failed?: boolean }>({});
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN(x => x + 1), []);
  useEffect(() => {
    let live = true;
    setState(s => ({ data: s.data }));
    load().then(data => { if (live) setState({ data }); }, () => { if (live) setState({ failed: true }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  if (state.failed) return <div data-testid={testId ? `${testId}-error` : undefined}><ErrorState title={tp('pcc.err.load')} onRetry={reload} retryLabel={tp('pcc.retry')} /></div>;
  if (state.data === undefined) return <SkeletonCard lines={4} />;
  return <div data-testid={testId}>{children(state.data, reload)}</div>;
}

// ── Features ────────────────────────────────────────────────────────────────
const FEATURE_TONE = { included: 'success', limited: 'info', unlimited: 'success', not_included: 'gray', planned: 'gray' } as const;
export function FeatureStatusBadge({ f }: { f: FeatureRow }) {
  const { tp } = usePcc();
  return <Badge tone={FEATURE_TONE[f.status] ?? 'gray'}>{tp(`pcc.ent.status.${f.status}`, { value: String(f.value ?? '') })}</Badge>;
}

// ── Payment states (Instruction 3 §4) ───────────────────────────────────────
export type PartnerPayState = 'initiating' | 'waiting_authorisation' | 'pending_confirmation' | 'verification_pending' | 'under_review' | 'outcome_unknown'
  | 'failed' | 'confirmed' | 'partially_settled' | 'paid_not_applied' | 'fulfilled' | 'reversed' | 'credited';
/**
 * What a partner is told about one provider payment. Never "failed" unless the server says it definitively failed: an expired
 * prompt or a case with no answer is "no answer yet" (money may have moved), and an open case is "being checked".
 */
export function payStateOf(a: Pick<PaymentAttempt, 'status' | 'stage' | 'expiresAt' | 'reconciliation'>, now = Date.now()): PartnerPayState {
  if (a.reconciliation === 'outcome_unknown') return 'outcome_unknown';
  if (a.reconciliation === 'under_review') return 'under_review';
  const byStage: Partial<Record<AttemptStage, PartnerPayState>> = {
    accepted: 'initiating', success_reported: 'verification_pending', verified: 'confirmed', fulfilled: 'fulfilled', paid_not_applied: 'paid_not_applied',
    failed: 'failed', cancelled: 'failed', expired: 'outcome_unknown', under_review: 'under_review', reversed: 'reversed', unknown: 'outcome_unknown',
  };
  if (a.stage === 'pending') return a.expiresAt && new Date(a.expiresAt).getTime() < now ? 'pending_confirmation' : 'waiting_authorisation';
  return byStage[a.stage] ?? 'outcome_unknown';
}
const PAY_TONE: Record<PartnerPayState, 'success' | 'warning' | 'danger' | 'gray' | 'info'> = {
  initiating: 'info', waiting_authorisation: 'info', pending_confirmation: 'info', verification_pending: 'info', under_review: 'warning', outcome_unknown: 'warning',
  failed: 'danger', confirmed: 'success', partially_settled: 'warning', paid_not_applied: 'warning', fulfilled: 'success', reversed: 'gray', credited: 'success',
};
/** States in which the partner must not be nudged to pay again. */
export const UNRESOLVED: ReadonlySet<PartnerPayState> = new Set(['initiating', 'waiting_authorisation', 'pending_confirmation', 'verification_pending', 'under_review', 'outcome_unknown']);
export function PayStateBadge({ state, withDetail = false }: { state: PartnerPayState; withDetail?: boolean }) {
  const { tp } = usePcc();
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span data-testid={`pay-state-${state}`}><Badge tone={PAY_TONE[state]} dot>{tp(`pcc.pay.${state}`)}</Badge></span>
      {withDetail && <span className="text-xs text-[var(--color-fg-tertiary)]">{tp(`pcc.pay.${state}.d`)}</span>}
    </span>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-[var(--color-fg-primary)]">{children}</h2>
      {action}
    </div>
  );
}
export function Small({ children }: { children: ReactNode }) {
  return <p className="text-xs text-[var(--color-fg-tertiary)]">{children}</p>;
}
export { Button };
