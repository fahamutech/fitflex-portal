'use client';
// Plan tab: what the plan includes (everyone), the plan list and the preview-then-confirm actions (account owner only).
// Every number comes from the server; nothing is priced or decided here.
import { useState } from 'react';
import { Alert, Badge, Card, CardContent, Field, Select, Table, TBody, Td, Th, THead, Tr, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { centreApi, type CatalogueEntry, type CentreOverview, type SubscriptionAction, type SubscriptionPreview } from './types';
import { Button, FeatureStatusBadge, Load, SectionTitle, Small, day, named, refusal, tzs, usePcc } from './common';
import { SubscriptionLine } from './subscription-line';

export function PlanTab({ ov, onChanged }: { ov: CentreOverview; onChanged: () => void }) {
  const { token, tp, locale } = usePcc();
  const owner = ov.viewer.role === 'billing_owner';
  const [done, setDone] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ action: SubscriptionAction; plan?: CatalogueEntry; period?: string } | null>(null);
  const sub = ov.subscription ?? null;
  const selfService = !!ov.sections.subscriptionActions;
  return (
    <div className="space-y-4" data-testid="pcc-plan">
      {done && <Alert tone="success">{done}</Alert>}
      <Card>
        <CardContent className="pt-5">
          <SectionTitle>{tp('pcc.ent.title')}</SectionTitle>
          <Load load={() => centreApi.entitlements(token!)} deps={[token, done]} testId="pcc-entitlements">
            {(e) => (
              <>
                <Table aria-label={tp('pcc.ent.title')}>
                  <THead><Tr><Th>{tp('pcc.ent.feature')}</Th><Th>{tp('pcc.ent.status')}</Th><Th>{tp('pcc.ent.from')}</Th></Tr></THead>
                  <TBody>
                    {e.features.map(f => (
                      <Tr key={f.key} data-testid={`pcc-ent-${f.key}`}>
                        <Td>{named(f, locale)}</Td>
                        <Td><FeatureStatusBadge f={f} /></Td>
                        <Td>{tp(`pcc.ent.origin.${f.origin ?? 'none'}`)}{f.origin === 'arrangement' && f.protected ? ` · ${f.endsAt ? tp('pcc.ent.protectedUntil', { date: day(f.endsAt, locale) }) : tp('pcc.ent.protected')}` : ''}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
                <div className="mt-2"><Small>{tp('pcc.ent.note')}</Small></div>
              </>
            )}
          </Load>
        </CardContent>
      </Card>

      {!owner && <Alert tone="info">{tp('pcc.cat.staffNote')}</Alert>}
      {owner && (
        <Card>
          <CardContent className="space-y-3 pt-5">
            <SectionTitle>{tp('pcc.cat.title')}</SectionTitle>
            {sub && <SubscriptionLine sub={sub} />}
            {sub && selfService && <SubscriptionButtons sub={sub} open={(action) => setConfirm({ action })} />}
            <Small>{tp('pcc.cat.rules')}</Small>
            {!selfService && <Alert tone="info">{tp(ov.viewer.gymBilledToAnotherOwner ? 'pcc.cat.billedElsewhere' : ov.viewer.billingOwnerNotDesignated ? 'pcc.cat.notDesignated' : 'pcc.cat.selfServiceOff')}</Alert>}
            <Load load={() => centreApi.plans(token!)} deps={[token, done]} testId="pcc-catalogue">
              {(cat) => (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {cat.plans.map(p => (
                    <PlanCard key={p.versionId ?? p.key} p={p} trialAvailable={cat.trialAvailable} selfService={selfService}
                      choose={(action, period) => setConfirm({ action, plan: p, period })} />
                  ))}
                </div>
              )}
            </Load>
          </CardContent>
        </Card>
      )}
      {confirm && (
        <ConfirmDialog {...confirm} onClose={() => setConfirm(null)} onDone={(msg) => { setConfirm(null); setDone(msg); onChanged(); }} />
      )}
    </div>
  );
}

function SubscriptionButtons({ sub, open }: { sub: NonNullable<CentreOverview['subscription']>; open: (a: SubscriptionAction) => void }) {
  const { tp } = usePcc();
  return (
    <div className="flex flex-wrap gap-2">
      {sub.status === 'payment_pending' && sub.invoice?.status === 'awaiting_issue' && <Button variant="secondary" size="sm" onClick={() => open('withdraw')} data-testid="pcc-act-withdraw">{tp('pcc.act.withdraw')}</Button>}
      {['active', 'trialing'].includes(sub.status) && !sub.cancelAtPeriodEnd && <Button variant="secondary" size="sm" onClick={() => open('cancel')} data-testid="pcc-act-cancel">{tp('pcc.act.cancel')}</Button>}
      {['active', 'trialing'].includes(sub.status) && sub.cancelAtPeriodEnd && <Button variant="secondary" size="sm" onClick={() => open('resume')} data-testid="pcc-act-resume">{tp('pcc.act.resume')}</Button>}
      {sub.status === 'active' && sub.scheduledPlan && <Button variant="secondary" size="sm" onClick={() => open('clear_scheduled_change')} data-testid="pcc-act-clear">{tp('pcc.act.clear')}</Button>}
    </div>
  );
}

function PlanCard({ p, trialAvailable, selfService, choose }: { p: CatalogueEntry; trialAvailable: boolean; selfService: boolean; choose: (a: SubscriptionAction, period?: string) => void }) {
  const { tp, locale } = usePcc();
  const [period, setPeriod] = useState(p.prices[0]?.billingPeriod ?? 'monthly');
  const price = p.prices.find(x => x.billingPeriod === period);
  const shown = p.features.filter(f => f.status !== 'not_included').slice(0, 8);
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-4" data-testid={`pcc-planCard-${p.key}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{p.isDefault ? tp('pcc.ov.default') : named(p, locale)}</p>
        {p.current && <Badge tone="brand">{tp('pcc.cat.current')}</Badge>}
      </div>
      {p.prices.length > 1 && (
        <div className="mt-2"><Field label={tp('pcc.cat.period')}><Select value={period} onChange={e => setPeriod(e.target.value)}>
          {p.prices.map(x => <option key={x.billingPeriod} value={x.billingPeriod}>{tp(`pcc.period.${x.billingPeriod}`)}</option>)}
        </Select></Field></div>
      )}
      {price && (
        <p className="mt-2 text-sm">
          <strong>{tp('pcc.cat.perPeriod', { price: tzs(price.priceTzs, locale), period: tp(`pcc.period.${price.billingPeriod}`).toLowerCase() })}</strong>
          {price.taxTzs > 0 && <span className="text-[var(--color-fg-tertiary)]"> · {tp('pcc.cat.withTax', { tax: tzs(price.taxTzs, locale), total: tzs(price.totalTzs, locale) })}</span>}
        </p>
      )}
      {p.reason && <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{tp(p.reason === 'not_priced' ? 'pcc.cat.notPriced' : p.reason === 'not_offered' ? 'pcc.cat.notOffered' : 'pcc.cat.requestPending')}</p>}
      {p.trialDays > 0 && trialAvailable && p.action === 'subscribe' && <p className="mt-1 text-xs">{tp('pcc.cat.trial', { days: p.trialDays })}</p>}
      {shown.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-[var(--color-fg-secondary)]" aria-label={tp('pcc.cat.features')}>
          {shown.map(f => <li key={f.key}>{named(f, locale)}: {tp(`pcc.ent.status.${f.status}`, { value: String(f.value ?? '') })}</li>)}
        </ul>
      )}
      {selfService && !p.current && (
        <div className="mt-3 flex flex-wrap gap-2">
          {p.action === 'subscribe' && <Button size="sm" onClick={() => choose('subscribe', period)} data-testid={`pcc-choose-${p.key}`}>{tp('pcc.cat.action.subscribe')}</Button>}
          {p.action === 'subscribe' && p.trialDays > 0 && trialAvailable && <Button size="sm" variant="secondary" onClick={() => choose('trial', period)} data-testid={`pcc-trial-${p.key}`}>{tp('pcc.cat.action.trial')}</Button>}
          {p.action === 'schedule_downgrade' && <Button size="sm" variant="secondary" onClick={() => choose('schedule_change', period)} data-testid={`pcc-downgrade-${p.key}`}>{tp('pcc.cat.action.schedule_downgrade')}</Button>}
          {p.action === 'cancel_to_default' && <Button size="sm" variant="secondary" onClick={() => choose('cancel')}>{tp('pcc.cat.action.cancel_to_default')}</Button>}
        </div>
      )}
    </div>
  );
}

/** Shows the server's preview (writes nothing), then confirms the action. Nothing is charged here. */
function ConfirmDialog({ action, plan, period, onClose, onDone }: { action: SubscriptionAction; plan?: CatalogueEntry; period?: string; onClose: () => void; onDone: (msg: string) => void }) {
  const { token, tp, has } = usePcc();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsReason = action === 'cancel';
  const send = async () => {
    setBusy(true); setError(null);
    try {
      await centreApi.act(token!, action, { planVersionId: plan?.versionId ?? undefined, billingPeriod: period, ...(needsReason ? { reason } : {}) });
      onDone(tp(`pcc.done.${action}`));
    } catch (e) { setError(refusal(tp, has, e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.pv.title')} size="lg" sheetOnMobile testId="pcc-confirm">
      <Load load={() => centreApi.preview(token!, { action, planVersionId: plan?.versionId ?? undefined, billingPeriod: period })} deps={[action, plan?.versionId, period]} testId="pcc-preview">
        {(pv) => (
          <div className="space-y-3 text-sm">
            <PreviewBody pv={pv} />
            {needsReason && (
              <Field label={tp('pcc.pv.reason')} hint={tp('pcc.pv.reasonHint')} required>
                <Textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={500} data-testid="pcc-reason" />
              </Field>
            )}
            {error && <Alert tone="error">{error}</Alert>}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>{tp('pcc.back')}</Button>
              <Button onClick={send} loading={busy} disabled={(action === 'withdraw' && pv.allowed === false) || pv.effective === 'not_possible' || pv.sellable === false}
                data-testid="pcc-confirm-send">{tp('pcc.confirm')}</Button>
            </DialogFooter>
          </div>
        )}
      </Load>
    </Dialog>
  );
}

function PreviewBody({ pv }: { pv: SubscriptionPreview }) {
  const { tp, locale } = usePcc();
  const fmt = (v: boolean | number | null, unlimited = false) => (typeof v === 'boolean' ? tp(v ? 'pcc.ent.status.included' : 'pcc.ent.status.not_included') : v === -1 || unlimited ? tp('pcc.ent.status.unlimited') : v == null ? '—' : String(v));
  return (
    <>
      <p>{tp('pcc.pv.from')}: <strong>{pv.current.isDefaultPlan ? tp('pcc.ov.default') : named(pv.current.plan, locale)}</strong>
        {pv.target && <> → {tp('pcc.pv.to')}: <strong>{pv.target.plan.isDefault ? tp('pcc.ov.default') : named(pv.target.plan, locale)}</strong></>}</p>
      {pv.effective && <p data-testid="pcc-pv-effective">{tp(`pcc.pv.effective.${pv.effective}`, { date: day(pv.effectiveAt, locale) })}</p>}
      {pv.changes && (
        <div>
          <p className="font-medium">{tp('pcc.pv.changes')}</p>
          {pv.changes.length === 0 ? <Small>{tp('pcc.pv.noChanges')}</Small> : (
            <ul className="list-disc pl-5">
              {pv.changes.map(c => <li key={c.key}>{named(c, locale)}: {fmt(c.before)} → {fmt(c.after, c.unlimited)}{c.keptBy ? ` (${tp('pcc.pv.kept', { origin: tp(`pcc.ent.origin.${c.keptBy}`).toLowerCase() })})` : ''}</li>)}
            </ul>
          )}
        </div>
      )}
      {!!pv.addOnOverlap?.length && <Alert tone="info">{tp('pcc.pv.overlap', { date: day(pv.addOnOverlap[0].keptUntil, locale) })} {pv.addOnOverlap.map(a => a.name).join(', ')}</Alert>}
      {pv.pricing && pv.pricing.totalTzs != null && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" data-testid="pcc-pv-pricing">
          <dt>{tp('pcc.pv.price')}</dt><dd className="text-right">{tzs(pv.pricing.priceTzs, locale)}</dd>
          {!!pv.pricing.discountTzs && <><dt>{tp('pcc.pv.discount')}</dt><dd className="text-right">− {tzs(pv.pricing.discountTzs, locale)}</dd></>}
          <dt>{tp('pcc.pv.tax')}</dt><dd className="text-right">{tzs(pv.pricing.taxTzs, locale)}</dd>
          <dt className="font-semibold">{tp('pcc.pv.total')}</dt><dd className="text-right font-semibold">{tzs(pv.pricing.totalTzs, locale)}</dd>
          {!!pv.pricing.accountCreditTzs && <><dt>{tp('pcc.pv.credit')}</dt><dd className="text-right">− {tzs(pv.pricing.accountCreditTzs, locale)}</dd></>}
          <dt>{tp('pcc.pv.estimate')}</dt><dd className="text-right" data-testid="pcc-pv-estimate">{tzs(pv.pricing.estimatedPayableTzs, locale)}</dd>
        </dl>
      )}
      {pv.pricing?.nextRenewalTzs != null && <p>{tp('pcc.pv.nextRenewal', { price: tzs(pv.pricing.nextRenewalTzs, locale), period: tp(`pcc.period.${pv.pricing.billingPeriod}`).toLowerCase() })}</p>}
      {pv.pricing && <Small>{tp('pcc.pv.estimateNote')}</Small>}
      {pv.trial && <p>{pv.trial.used ? tp('pcc.pv.trialUsed') : tp('pcc.pv.trial', { days: pv.trial.days, date: day(pv.trial.endsAt, locale) })}</p>}
      {pv.afterwards && <p>{tp('pcc.pv.cancel')}</p>}
      {pv.action === 'withdraw' && <p>{pv.allowed ? tp('pcc.pv.withdraw') : tp('pcc.pv.withdrawNotAllowed')}</p>}
      {pv.reviewNeeded && <Alert tone="warning">{tp('pcc.pv.reviewNeeded')}</Alert>}
      {pv.reason === 'account_setup_needed' && <div data-testid="pcc-pv-setup"><Alert tone="info">{tp('pcc.pv.accountSetup')}</Alert></div>}
      {pv.sellable === false && <Alert tone="warning">{tp('pcc.cat.notPriced')}</Alert>}
      <Small>{tp('pcc.cat.rules')}</Small>
    </>
  );
}
