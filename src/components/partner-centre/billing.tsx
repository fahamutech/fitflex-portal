'use client';
// Billing tab (account owner): invoices, how to pay, payment history and account credit. The amount for a mobile-money
// prompt is always the server's whole balance (never typed); an outcome we do not know is never shown as failed; the
// partner is never nudged to pay again while a payment is unresolved. Status checks back off (5, 10, 20, 40 s) then stop.
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Card, CardContent, Field, Input, Select, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { ApiError } from '@/lib/api';
import {
  centreApi, newCheckoutKey, STATUS_BACKOFF_MS, type CentreOverview, type InvoiceDetail, type PartnerInvoice, type PaymentAttempt, type PaymentReceipt,
} from './types';
import { BillingSetupCard } from './billing-setup';
import { Button, Load, PayStateBadge, SectionTitle, Small, UNRESOLVED, day, payStateOf, refusal, tzs, usePcc } from './common';

const INVOICE_TONE: Record<string, 'success' | 'warning' | 'gray' | 'info'> = { issued: 'info', partially_paid: 'warning', paid: 'success', void: 'gray' };
const INVOICE_FILTERS = ['all', 'open', 'paid', 'void'] as const;
type InvoiceFilter = typeof INVOICE_FILTERS[number];
/** Open = still to pay (issued or partly paid, with a balance); paid; cancelled (void). */
const inFilter = (i: PartnerInvoice, f: InvoiceFilter) => f === 'all' || (f === 'open' ? ['issued', 'partially_paid'].includes(i.status) && i.balanceTzs > 0 : i.status === f);
const MANUAL_METHODS = ['mobile_money', 'bank_transfer', 'cash_deposit', 'cheque', 'other'] as const;

export function BillingTab({ ov, onChanged }: { ov: CentreOverview; onChanged: () => void }) {
  const { token, tp, locale } = usePcc();
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<PartnerInvoice | null>(null);
  const [n, setN] = useState(0);
  const refresh = () => { setN(x => x + 1); onChanged(); };
  const payments = !!ov.sections.providerCheckout;
  // Invoices with a payment whose outcome is not settled yet: no "Pay" for those (security review M-1; as on mobile).
  const [unresolved, setUnresolved] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<InvoiceFilter>('all');
  useEffect(() => {
    if (!payments || !token) { setUnresolved(new Set()); return; }
    let live = true;
    centreApi.payments(token).then(r => { if (live) setUnresolved(new Set(r.attempts.filter(a => UNRESOLVED.has(payStateOf(a))).map(a => a.invoiceId))); }, () => undefined);
    return () => { live = false; };
  }, [payments, token, n]);
  return (
    <div className="space-y-4" data-testid="pcc-billing">
      <Alert tone="info">{tp('pcc.bill.held')}</Alert>
      <BillingSetupCard onChanged={onChanged} />
      <Card>
        <CardContent className="pt-5">
          <SectionTitle>{tp('pcc.bill.invoices')}</SectionTitle>
          <Load load={() => centreApi.invoices(token!)} deps={[token, n]} testId="pcc-invoices">
            {(d) => (
              <>
                {d.creditTzs > 0 && <p className="mb-2 text-sm" data-testid="pcc-credit-line"><strong>{tp('pcc.bill.creditTitle')}:</strong> {tp('pcc.bill.creditBody', { amount: tzs(d.creditTzs, locale) })}</p>}
                <div role="group" aria-label={tp('pcc.bill.filter')} className="mb-2 flex flex-wrap gap-1" data-testid="pcc-inv-filter">
                  {INVOICE_FILTERS.map(f => (
                    <Button key={f} size="sm" variant={filter === f ? 'primary' : 'ghost'} aria-pressed={filter === f} onClick={() => setFilter(f)} data-testid={`pcc-inv-filter-${f}`}>{tp(`pcc.bill.filter.${f}`)}</Button>
                  ))}
                </div>
                {d.invoices.filter(i => inFilter(i, filter)).length === 0 ? <Small>{tp('pcc.none')}</Small> : (
                  <Table aria-label={tp('pcc.bill.invoices')}>
                    <THead><Tr><Th>{tp('pcc.bill.number')}</Th><Th>{tp('pcc.bill.issued')}</Th><Th>{tp('pcc.bill.due')}</Th><Th>{tp('pcc.bill.total')}</Th><Th>{tp('pcc.bill.balance')}</Th><Th>{tp('pcc.bill.status')}</Th><Th><span className="sr-only">{tp('pcc.bill.open')}</span></Th></Tr></THead>
                    <TBody>
                      {d.invoices.filter(i => inFilter(i, filter)).map(i => (
                        <Tr key={i.id} data-testid={`pcc-inv-${i.number ?? i.id}`}>
                          <Td>{i.number ?? '—'}</Td><Td>{day(i.issuedAt, locale)}</Td><Td>{day(i.dueAt, locale)}</Td><Td>{tzs(i.totalTzs, locale)}</Td><Td>{tzs(i.balanceTzs, locale)}</Td>
                          <Td><Badge tone={INVOICE_TONE[i.status] ?? 'gray'}>{tp(`pcc.bill.inv.${i.status}`)}</Badge>{i.overdue && <> <Badge tone="danger">{tp('pcc.bill.overdue')}</Badge></>}</Td>
                          <Td className="whitespace-nowrap">
                            <Button size="sm" variant="ghost" onClick={() => setOpen(i.id)}>{tp('pcc.bill.open')}</Button>
                            {i.balanceTzs > 0 && ['issued', 'partially_paid'].includes(i.status) && !i.lapsedAt && (unresolved.has(i.id)
                              ? <span data-testid={`pcc-dont-pay-${i.number ?? i.id}`}><Small>{tp('pcc.bill.dontPayAgain')}</Small></span>
                              : <Button size="sm" onClick={() => setPaying(i)} data-testid={`pcc-pay-${i.number ?? i.id}`}>{tp('pcc.bill.pay')}</Button>)}
                          </Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                )}
                <div className="mt-2"><Small>{tp('pcc.bill.notFiscal')}</Small></div>
              </>
            )}
          </Load>
        </CardContent>
      </Card>
      {payments && <PaymentHistory n={n} />}
      {open && <InvoiceDialog id={open} onClose={() => setOpen(null)} />}
      {paying && <PayDialog invoice={paying} providerCheckout={payments} onClose={() => setPaying(null)} onChanged={refresh} />}
    </div>
  );
}

function InvoiceDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { token, tp, locale } = usePcc();
  const pdf = async () => {
    const { blob, fileName } = await centreApi.invoicePdf(token!, id);
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = fileName; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.bill.number')} size="lg" sheetOnMobile testId="pcc-invoice">
      <Load load={() => centreApi.invoice(token!, id)} deps={[id]}>
        {(d: InvoiceDetail) => (
          <div className="space-y-3 text-sm">
            <p className="font-semibold">{d.invoice.number} · <Badge tone={INVOICE_TONE[d.invoice.status] ?? 'gray'}>{tp(`pcc.bill.inv.${d.invoice.status}`)}</Badge></p>
            <Table aria-label={tp('pcc.bill.lines')}>
              <TBody>{d.lines.map(l => <Tr key={l.id}><Td>{l.description}</Td><Td className="text-right">{tzs(l.grossTzs, locale)}</Td></Tr>)}</TBody>
            </Table>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>{tp('pcc.bill.subtotal')}</dt><dd className="text-right">{tzs(d.invoice.netTzs, locale)}</dd>
              <dt>{tp('pcc.bill.tax')}</dt><dd className="text-right">{tzs(d.invoice.taxTzs, locale)}</dd>
              <dt className="font-semibold">{tp('pcc.bill.total')}</dt><dd className="text-right font-semibold">{tzs(d.invoice.totalTzs, locale)}</dd>
              <dt>{tp('pcc.bill.paid')}</dt><dd className="text-right">{tzs(d.invoice.paidTzs, locale)}</dd>
              {d.invoice.creditedTzs > 0 && <><dt>{tp('pcc.bill.credited')}</dt><dd className="text-right">{tzs(d.invoice.creditedTzs, locale)}</dd></>}
              <dt className="font-semibold">{tp('pcc.bill.balance')}</dt><dd className="text-right font-semibold">{tzs(d.invoice.balanceTzs, locale)}</dd>
            </dl>
            {d.invoice.status === 'partially_paid' && <PayStateBadge state="partially_settled" withDetail />}
            {d.notices.length > 0 && (
              <ul className="space-y-1">{d.notices.map(x => <li key={x.id}>{tp('pcc.bill.method.manual')}: {tzs(x.amountTzs, locale)} · {x.paidOn ?? '—'} · {x.status}</li>)}</ul>
            )}
            <Small>{tp('pcc.bill.notFiscal')}</Small>
            <DialogFooter><Button variant="secondary" onClick={pdf}>{tp('pcc.bill.pdf')}</Button><Button onClick={onClose}>{tp('pcc.close')}</Button></DialogFooter>
          </div>
        )}
      </Load>
    </Dialog>
  );
}

/** Pay one invoice: the mobile-money prompt (only when the server offers it) or "I have already paid". */
function PayDialog({ invoice, providerCheckout, onClose, onChanged }: { invoice: PartnerInvoice; providerCheckout: boolean; onClose: () => void; onChanged: () => void }) {
  const { token, tp, locale } = usePcc();
  const [method, setMethod] = useState<'push' | 'manual' | null>(null);
  const [attempt, setAttempt] = useState<PaymentAttempt | null>(null);
  return (
    <Dialog open onClose={onClose} title={tp('pcc.bill.payTitle', { number: invoice.number ?? '' })} size="md" sheetOnMobile testId="pcc-pay">
      <div className="space-y-3 text-sm">
        <p data-testid="pcc-pay-amount">{tp('pcc.bill.payAmount', { amount: tzs(invoice.balanceTzs, locale) })}</p>
        {attempt ? <AttemptTracker initial={attempt} onChanged={onChanged} /> : (
          <Load load={async () => (providerCheckout ? centreApi.paymentMethods(token!) : { methods: [{ method: 'manual_notice' as const, available: true as const, verifiedBy: 'two_people' as const, wholeBalanceOnly: false as const }] })} deps={[providerCheckout]}>
            {(m) => {
              const push = m.methods.find(x => x.method === 'mobile_money_push');
              const pushOn = !!push && push.method === 'mobile_money_push' && push.available;
              const chosen = method ?? (pushOn ? 'push' : 'manual');
              return (
                <>
                  {pushOn && (
                    <div role="radiogroup" className="flex flex-col gap-1">
                      <label className="flex items-center gap-2"><input type="radio" name="pcc-method" checked={chosen === 'push'} onChange={() => setMethod('push')} />{tp('pcc.bill.method.push')}</label>
                      <label className="flex items-center gap-2"><input type="radio" name="pcc-method" checked={chosen === 'manual'} onChange={() => setMethod('manual')} />{tp('pcc.bill.method.manual')}</label>
                    </div>
                  )}
                  {!pushOn && providerCheckout && <Small>{tp('pcc.bill.pushOff')}</Small>}
                  {chosen === 'push' && pushOn && push.method === 'mobile_money_push'
                    ? <PushForm invoice={invoice} operators={push.operators} sandbox={push.environment === 'sandbox'} onStarted={(a) => { setAttempt(a); onChanged(); }} onUnknown={onChanged} />
                    : <ManualForm invoice={invoice} onSent={() => { onChanged(); onClose(); }} />}
                </>
              );
            }}
          </Load>
        )}
        <DialogFooter><Button variant="secondary" onClick={onClose}>{tp('pcc.close')}</Button></DialogFooter>
      </div>
    </Dialog>
  );
}

function PushForm({ invoice, operators, sandbox, onStarted, onUnknown }: { invoice: PartnerInvoice; operators: string[]; sandbox: boolean; onStarted: (a: PaymentAttempt) => void; onUnknown: () => void }) {
  const { token, tp, has } = usePcc();
  const [phone, setPhone] = useState('');
  const [operator, setOperator] = useState(operators[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unknown, setUnknown] = useState(false);
  // One key per click; a retry of the same click (network drop) sends the same key, so AzamPay is never asked twice.
  const key = useRef(newCheckoutKey());
  const send = async () => {
    setBusy(true); setError(null); setUnknown(false);
    try {
      const r = await centreApi.checkout(token!, invoice.id, { phone: phone.trim(), operator: operator || undefined }, key.current);
      setPhone(''); // the number is not kept on this page once sent
      onStarted(r.attempt);
    } catch (e) {
      // Security review M-2: no answer from the server (network drop, timeout) or a server fault means the prompt may
      // have gone out. Say "no answer yet, do not pay again", keep the same key, and refresh the payments list. Only a
      // refusal (4xx) is a clear "not started", and only then does the next click get a new key.
      if (!(e instanceof ApiError) || e.status >= 500) { setPhone(''); setUnknown(true); onUnknown(); }
      else { setError(refusal(tp, has, e)); key.current = newCheckoutKey(); }
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      {sandbox && <Alert tone="info">{tp('pcc.bill.sandbox')}</Alert>}
      <Field label={tp('pcc.bill.phone')} hint={tp('pcc.bill.phoneHint')} required>
        <Input type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={e => setPhone(e.target.value)} maxLength={16} data-testid="pcc-phone" />
      </Field>
      {operators.length > 1 && (
        <Field label={tp('pcc.bill.operator')}><Select value={operator} onChange={e => setOperator(e.target.value)} data-testid="pcc-operator">{operators.map(o => <option key={o} value={o}>{o}</option>)}</Select></Field>
      )}
      {unknown && <div data-testid="pcc-push-unknown"><Alert tone="warning">{tp('pcc.pay.outcome_unknown.d')}</Alert></div>}
      {error && <Alert tone="error">{error}</Alert>}
      <Button onClick={send} loading={busy} disabled={unknown || phone.trim().length < 9} data-testid="pcc-send-push">{tp('pcc.bill.send')}</Button>
    </div>
  );
}

function ManualForm({ invoice, onSent }: { invoice: PartnerInvoice; onSent: () => void }) {
  const { token, tp, has } = usePcc();
  const [amount, setAmount] = useState(String(invoice.balanceTzs));
  const [method, setMethod] = useState<string>('mobile_money');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try { await centreApi.submitNotice(token!, invoice.id, { amountTzs: Number(amount), method, reference: reference.trim(), paidOn }); onSent(); }
    catch (e) { setError(refusal(tp, has, e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <Small>{tp('pcc.bill.manual.note')}</Small>
      <Field label={tp('pcc.bill.manual.amount')} required><Input type="number" min={1} value={amount} onChange={e => setAmount(e.target.value)} data-testid="pcc-manual-amount" /></Field>
      <Field label={tp('pcc.bill.manual.method')}><Select value={method} onChange={e => setMethod(e.target.value)}>{MANUAL_METHODS.map(m => <option key={m} value={m}>{tp(`pcc.bill.manual.m.${m}`)}</option>)}</Select></Field>
      <Field label={tp('pcc.bill.manual.reference')} required><Input value={reference} onChange={e => setReference(e.target.value)} maxLength={100} data-testid="pcc-manual-ref" /></Field>
      <Field label={tp('pcc.bill.manual.paidOn')} required><Input type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} /></Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button onClick={send} loading={busy} disabled={!reference.trim() || !(Number(amount) > 0)} data-testid="pcc-manual-send">{tp('pcc.bill.manual.send')}</Button>
    </div>
  );
}

/** Follows one payment: checks at 5, 10, 20 and 40 seconds while AzamPay may still answer, then stops (the partner can check by hand). */
function AttemptTracker({ initial, onChanged }: { initial: PaymentAttempt; onChanged: () => void }) {
  const { token, tp } = usePcc();
  const [a, setA] = useState(initial);
  const [step, setStep] = useState(0);
  const [wait, setWait] = useState<number | null>(null);
  const state = payStateOf(a);
  const moving = ['initiating', 'waiting_authorisation', 'pending_confirmation', 'verification_pending'].includes(state);
  const check = async () => {
    try { const r = await centreApi.attempt(token!, a.id); setA(r.attempt); if (payStateOf(r.attempt) !== state) onChanged(); } catch { /* keep the last known state */ }
  };
  useEffect(() => {
    if (!moving || step >= STATUS_BACKOFF_MS.length) { setWait(null); return; }
    const ms = STATUS_BACKOFF_MS[step];
    setWait(ms / 1000);
    const timer = setTimeout(() => { void check().then(() => setStep(s => s + 1)); }, ms);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, moving]);
  return (
    <div className="space-y-2" data-testid="pcc-attempt">
      <PayStateBadge state={state} withDetail />
      {UNRESOLVED.has(state) && <Alert tone="warning">{tp('pcc.bill.dontPayAgain')}</Alert>}
      {moving && wait != null && <Small>{tp('pcc.bill.nextCheck', { seconds: wait })}</Small>}
      {moving && step >= STATUS_BACKOFF_MS.length && <Small>{tp('pcc.bill.stopped')}</Small>}
      <Button size="sm" variant="secondary" onClick={() => void check()} data-testid="pcc-check-status">{tp('pcc.bill.refresh')}</Button>
    </div>
  );
}

function PaymentHistory({ n }: { n: number }) {
  const { token, tp, locale } = usePcc();
  const [receipt, setReceipt] = useState<string | null>(null);
  return (
    <Card>
      <CardContent className="pt-5">
        <SectionTitle>{tp('pcc.bill.payments')}</SectionTitle>
        <Load load={() => centreApi.payments(token!)} deps={[token, n]} testId="pcc-payments">
          {(p) => (
            <>
              {p.paidNotApplied.length > 0 && <div className="mb-2"><PayStateBadge state="paid_not_applied" withDetail /></div>}
              {p.attempts.length === 0 ? <Small>{tp('pcc.none')}</Small> : (
                <Table aria-label={tp('pcc.bill.payments')}>
                  <THead><Tr><Th>{tp('pcc.bill.date')}</Th><Th>{tp('pcc.bill.number')}</Th><Th>{tp('pcc.bill.amount')}</Th><Th>{tp('pcc.bill.method')}</Th><Th>{tp('pcc.bill.status')}</Th><Th><span className="sr-only">{tp('pcc.bill.receipt')}</span></Th></Tr></THead>
                  <TBody>
                    {p.attempts.map(a => {
                      const s = payStateOf(a);
                      return (
                        <Tr key={a.id} data-testid={`pcc-attempt-${a.reference}`}>
                          <Td>{day(a.createdAt, locale)}</Td><Td>{a.invoiceNumber}</Td><Td>{tzs(a.amountTzs, locale)}</Td>
                          <Td>{tp('pcc.bill.method.push')}{a.phoneLast3 ? ` ···${a.phoneLast3}` : ''}</Td>
                          <Td><PayStateBadge state={s} /></Td>
                          <Td>{['fulfilled', 'paid_not_applied', 'reversed'].includes(s) && <Button size="sm" variant="ghost" onClick={() => setReceipt(a.id)}>{tp('pcc.bill.receipt')}</Button>}</Td>
                        </Tr>
                      );
                    })}
                  </TBody>
                </Table>
              )}
            </>
          )}
        </Load>
        {receipt && <ReceiptDialog id={receipt} onClose={() => setReceipt(null)} />}
      </CardContent>
    </Card>
  );
}

function ReceiptDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { token, tp, locale } = usePcc();
  return (
    <Dialog open onClose={onClose} title={tp('pcc.bill.receipt')} size="sm" testId="pcc-receipt">
      <Load load={() => centreApi.receipt(token!, id)} deps={[id]}>
        {({ receipt: r }: PaymentReceipt) => (
          <div className="space-y-2 text-sm">
            <p>{r.invoiceNumber} · {r.operator}{r.phoneLast3 ? ` ···${r.phoneLast3}` : ''}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>{tp('pcc.bill.amount')}</dt><dd className="text-right">{tzs(r.paidTzs, locale)}</dd>
              <dt>{tp('pcc.bill.receipt.applied')}</dt><dd className="text-right">{tzs(r.appliedToInvoiceTzs, locale)}</dd>
              {r.accountCreditTzs > 0 && <><dt>{tp('pcc.bill.receipt.credit')}</dt><dd className="text-right">{tzs(r.accountCreditTzs, locale)}</dd></>}
            </dl>
            {r.accountCreditTzs > 0 && <PayStateBadge state="credited" withDetail />}
            {r.reversed && <PayStateBadge state="reversed" withDetail />}
            <Small>{tp('pcc.bill.notFiscal')}</Small>
            <DialogFooter><Button onClick={onClose}>{tp('pcc.close')}</Button></DialogFooter>
          </div>
        )}
      </Load>
    </Dialog>
  );
}
