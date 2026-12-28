'use client';
import type { CentreOverview } from './types';
import { day, named, usePcc } from './common';

/** The partner's subscription in one block: status, period, trial or grace end, booked cancellation or change. */
export function SubscriptionLine({ sub }: { sub: NonNullable<CentreOverview['subscription']> }) {
  const { tp, locale } = usePcc();
  return (
    <div className="space-y-1 text-sm" data-testid="pcc-subscription">
      <p><strong>{tp(`pcc.sub.status.${sub.status}`)}</strong>{sub.billingPeriod ? ` · ${tp(`pcc.period.${sub.billingPeriod}`)}` : ''}
        {sub.currentPeriodStart && sub.currentPeriodEnd ? ` · ${tp('pcc.sub.period', { start: day(sub.currentPeriodStart, locale), end: day(sub.currentPeriodEnd, locale) })}` : ''}</p>
      {sub.status === 'trialing' && sub.trialEndsAt && <p>{tp('pcc.sub.trialEnds', { date: day(sub.trialEndsAt, locale) })}</p>}
      {sub.status === 'grace' && sub.graceEndsAt && <p>{tp('pcc.sub.graceEnds', { date: day(sub.graceEndsAt, locale) })}</p>}
      {sub.cancelAtPeriodEnd && <p>{tp('pcc.sub.cancelBooked', { date: day(sub.currentPeriodEnd, locale) })}</p>}
      {sub.scheduledPlan && <p>{tp('pcc.sub.changeBooked', { plan: named(sub.scheduledPlan, locale), date: day(sub.currentPeriodEnd, locale) })}</p>}
    </div>
  );
}
