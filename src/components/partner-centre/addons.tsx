'use client';
// Add-ons tab (account owner): what they hold (stop at period end, or keep), and what exists. Buying stays with FitFlex
// while PARTNER_ADDONS_SELF_SERVICE is off; nothing here is shown as active before the server says so.
import { useState } from 'react';
import { Alert, Badge, Card, CardContent, Field, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { centreApi, type AddOnHeld } from './types';
import { Button, Load, SectionTitle, Small, day, named, refusal, tzs, usePcc } from './common';

const TONE: Record<string, 'success' | 'warning' | 'gray' | 'info'> = { active: 'success', grace: 'warning', payment_pending: 'warning', scheduled: 'info', cancelled: 'gray', expired: 'gray' };

export function AddOnsTab() {
  const { token, tp, has, locale } = usePcc();
  const [n, setN] = useState(0);
  const [cancel, setCancel] = useState<AddOnHeld | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const resume = async (a: AddOnHeld) => {
    try { await centreApi.addOnResume(token!, a.id); setN(x => x + 1); } catch (e) { setMsg(refusal(tp, has, e)); }
  };
  return (
    <div className="space-y-4" data-testid="pcc-addons">
      {msg && <Alert tone="warning">{msg}</Alert>}
      <Card>
        <CardContent className="pt-5">
          <SectionTitle>{tp('pcc.ao.mine')}</SectionTitle>
          <Load load={() => centreApi.addOnsMine(token!)} deps={[token, n]} testId="pcc-addons-mine">
            {(d) => d.addOns.length === 0 ? <Small>{tp('pcc.none')}</Small> : (
              <ul className="space-y-3">
                {d.addOns.map(a => (
                  <li key={a.id} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{a.addOn ? named(a.addOn, locale) : '—'}</strong>
                      <Badge tone={TONE[a.status] ?? 'gray'}>{tp(`pcc.ao.status.${a.status}`)}</Badge>
                    </div>
                    <p className="text-[var(--color-fg-secondary)]">
                      {tp('pcc.ao.qty', { qty: a.quantity })}{a.billingPeriod ? ` · ${tp(`pcc.period.${a.billingPeriod}`)}` : ''}{a.currentPeriodEnd ? ` · ${tp('pcc.ao.until', { date: day(a.currentPeriodEnd, locale) })}` : ''}
                    </p>
                    {a.cancelAtPeriodEnd && <Small>{tp('pcc.ao.endsAtPeriodEnd')}</Small>}
                    {a.redundantSince && <Small>{tp('pcc.ao.redundant')}</Small>}
                    {a.fulfilmentStatus !== 'not_required' && has(`pcc.ao.fulfil.${a.fulfilmentStatus}`) && <Small>{tp(`pcc.ao.fulfil.${a.fulfilmentStatus}`)}</Small>}
                    <div className="mt-2 flex gap-2">
                      {['active', 'grace'].includes(a.status) && a.billingPeriod && !a.cancelAtPeriodEnd && <Button size="sm" variant="secondary" onClick={() => setCancel(a)}>{tp('pcc.ao.cancel')}</Button>}
                      {['active', 'grace'].includes(a.status) && a.cancelAtPeriodEnd && <Button size="sm" variant="secondary" onClick={() => void resume(a)}>{tp('pcc.ao.resume')}</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Load>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-5">
          <SectionTitle>{tp('pcc.ao.available')}</SectionTitle>
          <Load load={() => centreApi.addOnOffers(token!)} deps={[token]} testId="pcc-addons-offers">
            {(d) => (
              <>
                {!d.selfServiceOrdering && <div className="mb-2"><Alert tone="info">{tp('pcc.ao.orderOff')}</Alert></div>}
                {d.addOns.length === 0 ? <Small>{tp('pcc.none')}</Small> : (
                  <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {d.addOns.map(o => (
                      <li key={o.version.id} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm">
                        <strong>{named(o.addOn, locale)}</strong>
                        {o.addOn.description && <p className="text-[var(--color-fg-secondary)]">{o.addOn.description}</p>}
                        {o.prices.map(p => <p key={p.billingPeriod}>{tp('pcc.ao.price', { price: tzs(p.priceTzs, locale), period: p.billingPeriod === 'one_time' ? tp('pcc.ao.oneTime') : tp(`pcc.period.${p.billingPeriod}`).toLowerCase() })}</p>)}
                        {!o.forSale && <Small>{tp('pcc.ao.notForSale')}</Small>}
                        {o.forSale && !o.eligible && <Small>{tp('pcc.ao.notEligible')}</Small>}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Load>
        </CardContent>
      </Card>
      {cancel && <CancelDialog a={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); setN(x => x + 1); }} />}
    </div>
  );
}

function CancelDialog({ a, onClose, onDone }: { a: AddOnHeld; onClose: () => void; onDone: () => void }) {
  const { token, tp, has, locale } = usePcc();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try { await centreApi.addOnCancel(token!, a.id, reason); onDone(); } catch (e) { setError(refusal(tp, has, e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.ao.cancel')} size="sm" testId="pcc-addon-cancel">
      <div className="space-y-3 text-sm">
        <p>{a.addOn ? named(a.addOn, locale) : ''} · {tp('pcc.ao.until', { date: day(a.currentPeriodEnd, locale) })}</p>
        <Small>{tp('pcc.pv.cancel')}</Small>
        <Field label={tp('pcc.pv.reason')} hint={tp('pcc.pv.reasonHint')} required><Textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} maxLength={500} /></Field>
        {error && <Alert tone="error">{error}</Alert>}
        <DialogFooter><Button variant="secondary" onClick={onClose}>{tp('pcc.back')}</Button><Button onClick={send} loading={busy} disabled={reason.trim().length < 5}>{tp('pcc.confirm')}</Button></DialogFooter>
      </div>
    </Dialog>
  );
}
