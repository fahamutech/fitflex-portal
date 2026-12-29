'use client';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button } from '@/components/shared';
import { EDITABLE_FIELDS, fieldLabelKey, REJECTION_CATEGORIES, standingOf, type Campaign, type PrimaryStatus, type Rejection } from '@/lib/loyalty-campaigns';
import { fmtDay, type Tx } from './common';

/**
 * D-R129: what FitFlex asked the gym to change. The category, the partner-facing explanation (or a safe sentence when an
 * older decision has none that may be shown), and each required change with a way to the field it names. A change with
 * no field is about the whole campaign. FitFlex's private note is never in the answer this reads.
 */
export function RejectionFeedback({ rejection, tx, title, next, onFix, testId = 'pc-changes' }: {
  rejection: Rejection; tx: Tx; title: string; next?: string; onFix?: (field: string | null) => void; testId?: string;
}) {
  const category = rejection.category && REJECTION_CATEGORIES.includes(rejection.category) ? rejection.category : null;
  return (
    <Alert tone="warning"><div data-testid={testId} data-legacy={rejection.legacy ? 'yes' : 'no'} className="space-y-2">
      <p className="font-semibold">{title}</p>
      {category && <p className="text-sm" data-testid={`${testId}-category`}>{tx('pc.rj.category', { category: tx(`pc.rj.cat.${category}`) })}</p>}
      {rejection.explanation
        ? <div><p className="text-sm font-medium">{tx('pc.rj.explanation')}</p><p className="text-sm [overflow-wrap:anywhere]" data-testid={`${testId}-explanation`}>{rejection.explanation}</p></div>
        : <p className="text-sm" data-testid={`${testId}-fallback`}>{tx('pc.rj.fallback')}</p>}
      {rejection.requiredChanges.length > 0 && <div>
        <p className="text-sm font-medium">{tx('pc.rj.changes')}</p>
        <ul className="mt-1 space-y-2" data-testid={`${testId}-list`}>
          {rejection.requiredChanges.map((r, i) => {
            const label = r.field ? tx(fieldLabelKey(r.field)) : tx('pc.rj.scope.campaign');
            const linkable = !!onFix && (!r.field || EDITABLE_FIELDS.includes(r.field));
            return (
              <li key={i} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-2 text-sm" data-testid={`${testId}-item`} data-field={r.field ?? 'campaign'}>
                <Badge tone="gray">{label}</Badge>
                <p className="mt-1 [overflow-wrap:anywhere]">{r.message}</p>
                {linkable && <Button size="sm" variant="link" className="min-h-11" onClick={() => onFix!(r.field)} data-testid={`${testId}-goto`}
                  aria-label={r.field ? tx('pc.rj.goto.aria', { field: label }) : tx('pc.rj.goto.general')}>{tx(r.field ? 'pc.rj.goto' : 'pc.rj.goto.general')}</Button>}
              </li>
            );
          })}
        </ul>
      </div>}
      {next && <p className="text-xs">{next}</p>}
    </div></Alert>
  );
}

const TONE: Record<PrimaryStatus, 'success' | 'warning' | 'danger' | 'info' | 'gray'> = {
  terminated: 'danger', fitflex_restricted: 'warning', termination_review: 'info', gym_paused: 'warning', enrolment_closed: 'gray', active: 'success',
};
/** D-R131: the badge for the single primary business status (never a positive colour for a termination, D-R133). */
export function PrimaryBadge({ status, tx }: { status: PrimaryStatus; tx: Tx }) {
  return <span data-testid="pc-primary" data-status={status}><Badge tone={TONE[status]} dot>{tx(`pc.ps.${status}`)}</Badge></span>;
}

/** The status key this section carried before D-R131 (tests and bookmarks of the explainer keep working). */
const LEGACY_KEY: Record<PrimaryStatus, string> = { terminated: 'pc.l.st.terminated', fitflex_restricted: 'pc.l.st.pausedFitflex', termination_review: 'pc.ps.review.body',
  gym_paused: 'pc.l.st.pausedGym', enrolment_closed: 'pc.l.st.activeClosed', active: 'pc.l.st.active' };
/**
 * D-R131 / D-R132 / D-R133: one primary status, then each other restriction with its own consequence, then what members
 * can do now. A FitFlex review of a possible termination shows the neutral sentence only. Everything comes from the
 * campaign answer; nothing here decides a rule.
 */
export function Standing({ c, tx }: { c: Campaign; tx: Tx }) {
  const { locale } = useApp();
  const s = standingOf(c);
  if (!s.primary || s.primary === 'active') return null;
  const vars = (r: PrimaryStatus) => ({ date: fmtDay(r === 'terminated' ? c.terminatedAt : c.enrolmentClosedAt, locale) });
  const sentence = (r: PrimaryStatus) => (r === 'termination_review' ? tx('pc.ps.review.body') : tx(`pc.ps.c.${r}`, vars(r)));
  const others = s.restrictions.filter(r => r !== s.primary);
  const ops = (['enrolment', 'earning', 'redemption'] as const).filter(k => s.operations[k] !== null);
  const closeCat = c.enrolmentCloseCategory ? tx(`pc.l.cc.${c.enrolmentCloseCategory}`) : '';
  const reconciling = c.terminated && c.status === 'closing';
  return (
    <section aria-labelledby="pc-standing-h" data-testid="pc-l-status" data-key={LEGACY_KEY[s.primary]} data-primary={s.primary} data-restrictions={s.restrictions.join(',')}>
      <h2 id="pc-standing-h" className="mb-2 flex flex-wrap items-center gap-2 text-base font-semibold">{tx('pc.l.status')} <PrimaryBadge status={s.primary} tx={tx} /></h2>
      <Alert tone={s.primary === 'terminated' ? 'error' : s.primary === 'termination_review' || s.primary === 'enrolment_closed' ? 'info' : 'warning'}>
        <p data-testid="pc-standing-primary">{sentence(s.primary)}</p>
        {/* A gym's own pause shows its category and words; FitFlex's reasons are internal and never sent here. */}
        {s.primary === 'gym_paused' && c.holdReasonCategory && <p className="mt-1 text-sm">{tx('pc.l.reason', { reason: `${tx(`pc.l.pc.${c.holdReasonCategory}`)}${c.holdReason ? ` — ${c.holdReason}` : ''}` })}</p>}
        {!c.terminated && s.restrictions.includes('enrolment_closed') && closeCat && <p className="mt-1 text-sm" data-testid="pc-l-close-cat">{tx('pc.l.closeCat', { category: closeCat })}</p>}
        {others.length > 0 && <div className="mt-2" data-testid="pc-standing-also">
          <p className="text-sm font-medium">{tx('pc.ps.also')}</p>
          <ul className="list-disc ps-5 text-sm">{others.map(r => <li key={r} data-restriction={r}>{sentence(r)}</li>)}</ul>
        </div>}
        {c.terminated && <div className="mt-2 space-y-1 text-sm" data-testid="pc-terminated">
          {c.attendanceCutoffAt && <p>{tx('pc.tm.earningEnded', { date: fmtDay(c.attendanceCutoffAt, locale) })}</p>}
          {c.inventory && <p data-testid="pc-terminated-owed"><span className="font-medium">{tx('pc.tm.owed', { count: c.inventory.reservedProgressing + c.inventory.issuedOutstanding + c.inventory.underReview })}</span> {tx('pc.tm.owed.body')}</p>}
          {reconciling && <p data-testid="pc-terminated-reconciling">{tx('pc.tm.reconciling')}</p>}
          {c.enrolmentClosedAt && closeCat && c.terminatedAt && +new Date(c.enrolmentClosedAt) < +new Date(c.terminatedAt) - 1000
            && <p className="text-xs" data-testid="pc-terminated-earlier">{tx('pc.tm.earlierClose', { date: fmtDay(c.enrolmentClosedAt, locale), category: closeCat })}</p>}
        </div>}
        {ops.length > 0 && <div className="mt-2" data-testid="pc-standing-ops">
          <p className="text-sm font-medium">{tx('pc.ps.ops.title')}</p>
          <ul className="list-disc ps-5 text-sm">{ops.map(k => <li key={k} data-op={k} data-open={s.operations[k] ? 'yes' : 'no'}>{tx(`pc.ps.ops.${k}.${s.operations[k] ? 'yes' : 'no'}`)}</li>)}</ul>
        </div>}
      </Alert>
    </section>
  );
}
