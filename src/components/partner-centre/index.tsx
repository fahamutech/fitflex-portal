'use client';
// Partner monetisation P6: "Plans & billing" for a gym owner, trainer or vendor (and, read-only, their staff).
// One centre, the same in the owner, trainer and vendor areas. The server decides on every call what this person may see:
// the billing-account owner gets money, plans, actions and enquiries; staff get what their workplace's plan includes.
import { useEffect, useState } from 'react';
import { Alert, Card, CardContent, MetricCard, Tabs, TabPanel } from '@/components/shared';
import { centreApi, type CentreOverview, type TabKey } from './types';
import { Load, Small, SectionTitle, day, named, tzs, usePcc } from './common';
import { PlanTab } from './plan';
import { AddOnsTab } from './addons';
import { BillingTab } from './billing';
import { UsageTab } from './usage';
import { HelpTab } from './help';
import { SubscriptionLine } from './subscription-line';

const ALL_TABS: TabKey[] = ['overview', 'plan', 'addons', 'billing', 'usage', 'help'];

export function PartnerCommercialCentre() {
  const { token, tp } = usePcc();
  const [tab, setTab] = useState<TabKey>('overview');
  useEffect(() => {
    const sync = () => { const v = new URLSearchParams(window.location.search).get('tab') as TabKey | null; setTab(v && ALL_TABS.includes(v) ? v : 'overview'); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const go = (k: TabKey) => { history.pushState(null, '', k === 'overview' ? window.location.pathname : `?tab=${k}`); setTab(k); };
  if (!token) return null;
  return (
    <Load load={() => centreApi.overview(token)} deps={[token]} testId="pcc-centre">
      {(ov, reload) => {
        const owner = ov.viewer.role === 'billing_owner';
        const s = ov.sections;
        const tabs = ALL_TABS.filter(k => k === 'overview' || k === 'plan' || (owner && (
          (k === 'addons' && s.addOns) || (k === 'billing' && s.billing) || (k === 'usage' && s.usage) || k === 'help')));
        const active = tabs.includes(tab) ? tab : 'overview';
        return (
          <div className="space-y-4">
            <Alert tone="info">{tp('pcc.testBanner')}</Alert>
            <Tabs idBase="pcc" label={tp('pcc.tabs')} value={active} onChange={go} items={tabs.map(k => ({ key: k, label: tp(`pcc.tab.${k}`) }))} />
            {tabs.map(k => (
              <TabPanel key={k} idBase="pcc" tabKey={k} active={active === k}>
                {k === 'overview' && <OverviewTab ov={ov} go={go} />}
                {k === 'plan' && <PlanTab ov={ov} onChanged={reload} />}
                {k === 'addons' && <AddOnsTab usageScope={s.usagePackOrdering ? ov.viewer.usageScope : undefined} />}
                {k === 'billing' && <BillingTab ov={ov} onChanged={reload} />}
                {k === 'usage' && <UsageTab />}
                {k === 'help' && <HelpTab />}
              </TabPanel>
            ))}
          </div>
        );
      }}
    </Load>
  );
}

function OverviewTab({ ov, go }: { ov: CentreOverview; go: (k: TabKey) => void }) {
  const { tp, locale } = usePcc();
  const owner = ov.viewer.role === 'billing_owner';
  const m = ov.money;
  const sub = ov.subscription;
  const c = ov.entitlementCounts;
  return (
    <div className="space-y-4" data-testid="pcc-overview">
      <Card>
        <CardContent className="space-y-2 pt-5">
          <Small>{tp('pcc.ov.plan')}</Small>
          <p className="text-lg font-semibold" data-testid="pcc-plan-name">{ov.isDefaultPlan ? tp('pcc.ov.default') : named(ov.plan, locale)}</p>
          {ov.isDefaultPlan && <Small>{tp('pcc.ov.defaultNote')}</Small>}
          <p className="text-sm text-[var(--color-fg-secondary)]">
            {[c.included && tp('pcc.ov.included', { count: c.included }), c.limited && tp('pcc.ov.limited', { count: c.limited }),
              c.unlimited && tp('pcc.ov.unlimited', { count: c.unlimited }), c.planned && tp('pcc.ov.planned', { count: c.planned })].filter(Boolean).join(' · ')}
          </p>
          {ov.protectedBenefits && <Small>{tp('pcc.ov.protected')}</Small>}
          {sub && <SubscriptionLine sub={sub} />}
          <button type="button" className="text-sm font-medium text-[var(--color-brand-700)] underline" onClick={() => go('plan')}>{tp('pcc.ov.seePlan')}</button>
        </CardContent>
      </Card>
      {!owner && <Alert tone="info">{tp('pcc.ov.staffOnly')}</Alert>}
      {owner && ov.viewer.billingOwnerNotDesignated && <Alert tone="info"><span data-testid="pcc-not-designated">{tp('pcc.auth.notDesignated')}</span></Alert>}
      {owner && sub?.status === 'payment_pending' && (
        <Alert tone="warning"><strong>{tp('pcc.ov.pending')}</strong> {sub.invoice?.status === 'awaiting_issue' ? tp('pcc.ov.awaitingIssue') : tp('pcc.ov.issued')}</Alert>
      )}
      {owner && m && (
        <>
          {m.outcomeUnknown > 0 && <Alert tone="warning">{tp('pcc.ov.unknown', { count: m.outcomeUnknown })}</Alert>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label={tp('pcc.ov.payable')} value={<span data-testid="pcc-payable">{tzs(m.payableNowTzs, locale)}</span>}
              sub={[tp('pcc.ov.payableSub', { count: m.openInvoices }), m.overdueInvoices ? tp('pcc.ov.overdue', { count: m.overdueInvoices }) : '', m.nextDueAt ? tp('pcc.ov.nextDue', { date: day(m.nextDueAt, locale) }) : ''].filter(Boolean).join(' · ')} />
            <MetricCard label={tp('pcc.ov.credit')} value={<span data-testid="pcc-credit">{tzs(m.accountCreditTzs, locale)}</span>} sub={tp('pcc.ov.creditSub')} wrapLabel />
            <MetricCard label={tp('pcc.ov.review')} value={tzs(m.underReview.tzs, locale)} sub={tp('pcc.ov.reviewSub', { count: m.underReview.count })} />
            <MetricCard label={tp('pcc.ov.renewal')} value={m.nextRenewalAt ? day(m.nextRenewalAt, locale) : '—'} sub={m.nextRenewalAt ? '' : tp('pcc.ov.noRenewal')} />
          </div>
          {m.paidNotApplied.count > 0 && <Alert tone="info"><strong>{tp('pcc.ov.unapplied')}</strong> {tp('pcc.ov.unappliedSub')}</Alert>}
        </>
      )}
      {owner && !!ov.recentNotices?.length && (
        <Card>
          <CardContent className="pt-5">
            <SectionTitle>{tp('pcc.ov.notices')}</SectionTitle>
            <ul className="space-y-1 text-sm">
              {ov.recentNotices.map(n => <li key={n.id}>{tp(`pcc.notice.${n.template}`)} <span className="text-[var(--color-fg-tertiary)]">· {day(n.createdAt, locale)}</span></li>)}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
