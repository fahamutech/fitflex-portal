'use client';
// Add-ons tab (account owner): what they hold (stop at period end, or keep), and what exists. With
// PARTNER_ADDONS_SELF_SERVICE on, an eligible add-on can be ordered after a preview (written to nothing); the order waits
// for FitFlex to issue the invoice and starts only after a verified payment. With it off, buying stays with FitFlex.
// Nothing here is shown as active before the server says so.
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Card, CardContent, Field, Input, Select, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { centreApi, type AddOnHeld, type AddOnOffer } from './types';
import type { UsageScope } from '@/lib/partner-centre';
import { Button, Load, SectionTitle, Small, day, named, refusal, tzs, usePcc, type Tp } from './common';

const TONE: Record<string, 'success' | 'warning' | 'gray' | 'info'> = { active: 'success', grace: 'warning', payment_pending: 'warning', scheduled: 'info', cancelled: 'gray', expired: 'gray' };

/** `usageScope`: set by the server only for a partly designated owner (OD-1): usage packs only, at the gyms it names. */
export function AddOnsTab({ usageScope }: { usageScope?: UsageScope } = {}) {
  const { token, tp, has, locale } = usePcc();
  const [n, setN] = useState(0);
  const [cancel, setCancel] = useState<AddOnHeld | null>(null);
  const [order, setOrder] = useState<AddOnOffer | null>(null);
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
          <Load load={() => centreApi.addOnOffers(token!)} deps={[token, n]} testId="pcc-addons-offers">
            {(d) => (
              <>
                {!d.selfServiceOrdering && <div className="mb-2"><Alert tone="info">{tp('pcc.ao.orderOff')}</Alert></div>}
                {d.selfServiceOrdering && usageScope && <UsageScopeCard scope={usageScope} />}
                {d.addOns.length === 0 ? <Small>{tp('pcc.none')}</Small> : (
                  <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {d.addOns.map(o => (
                      <li key={o.version.id} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm">
                        <strong>{named(o.addOn, locale)}</strong>
                        {o.addOn.description && <p className="text-[var(--color-fg-secondary)]">{o.addOn.description}</p>}
                        <div className="my-1" data-testid={`pcc-ao-scope-${o.addOn.key}`}><Badge tone={o.usageOnly ? 'info' : 'gray'}>{tp(o.usageOnly ? 'pcc.ao.usageOnlyBadge' : 'pcc.ao.accountWideBadge')}</Badge></div>
                        {o.prices.map(p => <p key={p.billingPeriod}>{tp('pcc.ao.price', { price: tzs(p.priceTzs, locale), period: p.billingPeriod === 'one_time' ? tp('pcc.ao.oneTime') : tp(`pcc.period.${p.billingPeriod}`).toLowerCase() })}</p>)}
                        {!o.forSale && <Small>{tp('pcc.ao.notForSale')}</Small>}
                        {o.forSale && !o.eligible && <Small>{tp('pcc.ao.notEligible')}</Small>}
                        {d.selfServiceOrdering && usageScope && !o.usageOnly && o.forSale && <Small>{tp('pcc.ao.needsAllGyms')}</Small>}
                        {d.selfServiceOrdering && (!usageScope || o.usageOnly) && o.forSale && o.eligible && o.prices.length > 0 && (
                          <div className="mt-2"><Button size="sm" onClick={() => setOrder(o)} data-testid={`pcc-ao-order-${o.addOn.key}`}>{tp('pcc.ao.choose')}</Button></div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Load>
        </CardContent>
      </Card>
      {order && <OrderDialog o={order} scope={usageScope} onClose={() => setOrder(null)} onDone={() => { setOrder(null); setMsg(tp('pcc.ao.ordered')); setN(x => x + 1); }} />}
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

type AddOnPreview = {
  items: { ok: boolean; error?: string; partlyIncluded?: boolean }[];
  entitlements: { key: string; name?: string; before?: unknown; after?: unknown }[];
  redundantHeld?: { name?: string }[];
  pricing: { tax: unknown | null; estimatedInvoice: { totalTzs: number; taxTzs: number } };
};

/** Check before ordering: the server's preview (writes nothing), then the order. The amount is never typed. */
function OrderDialog({ o, scope, onClose, onDone }: { o: AddOnOffer; scope?: UsageScope; onClose: () => void; onDone: () => void }) {
  const { token, tp, has, locale } = usePcc();
  const periods = o.prices.map(p => p.billingPeriod);
  const [period, setPeriod] = useState(periods[0]);
  const [qty, setQty] = useState(String(Math.max(1, o.version.minQuantity || 1)));
  const [pv, setPv] = useState<AddOnPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const item = { addOnVersionId: o.version.id, quantity: Number(qty) || 1, billingPeriod: period === 'one_time' ? undefined : period };
  useEffect(() => {
    const mine = ++seq.current;
    setPv(null); setError(null);
    centreApi.addOnPreview(token!, [item]).then(r => { if (mine === seq.current) setPv(r as AddOnPreview); }, e => { if (mine === seq.current) setError(refusal(tp, has, e)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, period, qty]);
  const first = pv?.items[0];
  const setupNeeded = pv && !pv.pricing.tax;
  const send = async () => {
    setBusy(true); setError(null);
    try { await centreApi.addOnOrder(token!, item); onDone(); } catch (e) { setError(refusal(tp, has, e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.ao.previewTitle')} size="md" testId="pcc-addon-order">
      <div className="space-y-3 text-sm">
        <p><strong>{named(o.addOn, locale)}</strong></p>
        <div className="grid grid-cols-2 gap-3">
          {periods.length > 1 && <Field label={tp('pcc.cat.period')}><Select value={period} onChange={e => setPeriod(e.target.value)}>{periods.map(p => <option key={p} value={p}>{p === 'one_time' ? tp('pcc.ao.oneTime') : tp(`pcc.period.${p}`)}</option>)}</Select></Field>}
          {o.version.maxQuantity !== 1 && <Field label={tp('pcc.ao.qtyLabel')}><Input type="number" min={o.version.minQuantity || 1} max={o.version.maxQuantity ?? undefined} value={qty} onChange={e => setQty(e.target.value)} data-testid="pcc-ao-qty" /></Field>}
        </div>
        {!pv && !error && <Small>…</Small>}
        {first && !first.ok && <Alert tone="warning">{has(`pcc.err.${first.error}`) ? tp(`pcc.err.${first.error}`) : tp('pcc.err.code', { code: first.error ?? '' })}</Alert>}
        {pv && pv.entitlements.length > 0 && (
          <div><SectionTitle>{tp('pcc.pv.changes')}</SectionTitle>
            <ul className="list-disc pl-5">{pv.entitlements.map(e => <li key={e.key}>{e.name ?? e.key}: {String(e.before ?? '—')} → {String(e.after ?? '—')}</li>)}</ul></div>
        )}
        {pv && (pv.redundantHeld?.length ?? 0) > 0 && <Alert tone="info">{tp('pcc.ao.redundantWarn')}</Alert>}
        {pv && first?.ok && !setupNeeded && <p data-testid="pcc-ao-estimate">{tp('pcc.pv.estimate')}: <strong>{tzs(pv.pricing.estimatedInvoice.totalTzs, locale)}</strong></p>}
        {setupNeeded && <div data-testid="pcc-ao-setup"><Alert tone="info">{tp('pcc.pv.accountSetup')}</Alert></div>}
        <Small>{tp('pcc.ao.orderNote')}</Small>
        {scope && <div data-testid="pcc-ao-usage-scope"><Alert tone="info">{tp('pcc.ao.scopeConfirm', { gyms: gymList(scope.eligibleGyms, tp), excluded: gymList(scope.excludedGyms, tp) })}</Alert></div>}
        {error && <Alert tone="error">{error}</Alert>}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>{tp('pcc.back')}</Button>
          <Button onClick={send} loading={busy} disabled={!first?.ok || Boolean(setupNeeded)} data-testid="pcc-ao-confirm">{tp('pcc.ao.order')}</Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}


const gymName = (g: { name: string | null }, tp: Tp) => (g.name && g.name.trim() ? g.name : tp('pcc.ao.unnamedGym'));
const gymList = (gyms: { name: string | null }[], tp: Tp) => (gyms.length ? gyms.map(g => gymName(g, tp)).join(', ') : tp('pcc.ao.scopeNone'));

/** OD-1 (P7.0 closure §3): the gyms a usage-only purchase covers and those it does not, with why, as the server names them. */
function UsageScopeCard({ scope }: { scope: UsageScope }) {
  const { tp, has } = usePcc();
  return (
    <div className="mb-3 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="pcc-usage-scope">
      <strong>{tp('pcc.ao.scopeTitle')}</strong>
      <p className="text-[var(--color-fg-secondary)]">{tp('pcc.ao.scopeIntro')}</p>
      <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
        <div>
          <p className="font-medium">{tp('pcc.ao.scopeEligible')}</p>
          {scope.eligibleGyms.length === 0 ? <Small>{tp('pcc.ao.scopeNone')}</Small> : (
            <ul className="list-disc pl-5">{scope.eligibleGyms.map(g => <li key={g.id} data-testid={`pcc-usage-eligible-${g.id}`}>{gymName(g, tp)}</li>)}</ul>
          )}
        </div>
        <div>
          <p className="font-medium">{tp('pcc.ao.scopeExcluded')}</p>
          {scope.excludedGyms.length === 0 ? <Small>{tp('pcc.ao.scopeNone')}</Small> : (
            <ul className="list-disc pl-5">{scope.excludedGyms.map(g => <li key={g.id} data-testid={`pcc-usage-excluded-${g.id}`}>{gymName(g, tp)}: {has(`pcc.ao.scopeReason.${g.reason}`) ? tp(`pcc.ao.scopeReason.${g.reason}`) : g.reason}</li>)}</ul>
          )}
        </div>
      </div>
    </div>
  );
}
