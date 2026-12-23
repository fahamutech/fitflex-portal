'use client';
// Commercial Management Centre → Revenue → Provider payments (P5c). AzamPay SANDBOX ONLY, TEST data only.
// Staff READ here: attempts and their stages, the verification record, provider events (allowlisted fields; never a phone
// number, a signature or a credential), held cases, figures and the job's health. The only actions: a reconciliation maker
// (partner_billing_reconcile) proposes how a held payment is closed, with evidence, and may run the reconciliation now.
// A DIFFERENT person with partner_finance_approve decides the proposal in Approvals. There is no "mark as paid", no
// verification typed by hand, no refund.
import { useState } from 'react';
import { useApp } from '../../../app/providers';
import { ATTEMPT_STATUSES, AttemptFilters, ProviderAttempt, ProviderCase, providerApi } from '@/lib/partner-provider-payments';
import { Alert, Badge, Button, Field, Input, Select, Stat, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { dayTime, Loadable, Tc, tzs } from './common';
import { muted, Table, title, useRev, why } from './sections-revenue';

const SECTIONS = ['overview', 'attempts', 'cases', 'unmatched', 'health'] as const;
type Section = typeof SECTIONS[number];
const TONE: Record<string, 'success' | 'warning' | 'danger' | 'gray' | 'info'> = {
  allocated: 'success', paid_unapplied: 'warning', reconciliation_required: 'warning', verification_pending: 'info', verified: 'info',
  pending_provider: 'info', initiating: 'info', created: 'info', failed: 'danger', expired: 'gray', cancelled: 'gray', reversed: 'gray',
};
const word = (tc: Tc, key: string, fallback: string) => (tc(key) === key ? fallback : tc(key));
const StatusBadge = ({ s, tc }: { s: string; tc: Tc }) => <Badge tone={TONE[s] ?? 'gray'} dot>{word(tc, `prv.status.${s}`, s)}</Badge>;

export function ProviderPaymentsView() {
  const { token, tc } = useRev();
  const [section, setSection] = useState<Section>('overview');
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = (m: string | null = null) => { setNotice(m); setError(null); setTick(n => n + 1); };
  if (!token) return null;
  return (
    <div className="space-y-5">
      <Alert tone="info"><span data-testid="prv-note">{tc('prv.note')}</span></Alert>
      {notice && <Alert tone="success"><span data-testid="prv-notice">{notice}</span></Alert>}
      {error && <Alert tone="error"><span data-testid="prv-error">{error}</span></Alert>}
      <Tabs idBase="prv" label={tc('prv.sections')} value={section} onChange={v => { setSection(v as Section); setNotice(null); setError(null); }} items={SECTIONS.map(k => ({ key: k, label: tc(`prv.section.${k}`) }))} />
      <div key={`${section}-${tick}`}>
        {section === 'overview' && <OverviewSection />}
        {section === 'attempts' && <AttemptsSection />}
        {section === 'cases' && <CasesSection onDone={done} onError={setError} />}
        {section === 'unmatched' && <UnmatchedSection />}
        {section === 'health' && <HealthSection onDone={done} onError={setError} />}
      </div>
    </div>
  );
}

function OverviewSection() {
  const { token, tc } = useRev();
  const { locale } = useApp();
  return (
    <Loadable tc={tc} testId="prv-summary" deps={[token]} load={() => providerApi.summary(token!)}>
      {s => (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="prv-figures">
            <Stat label={tc('prv.fig.initiated')} value={<span data-testid="prv-fig-initiated">{tzs(s.initiatedTzs, locale)}</span>} sub={tc('prv.fig.initiatedSub', { count: s.initiatedCount })} />
            <Stat label={tc('prv.fig.verified')} value={<span data-testid="prv-fig-verified">{tzs(s.verifiedTzs, locale)}</span>} sub={tc('prv.fig.count', { count: s.verifiedCount })} />
            <Stat label={tc('prv.fig.allocated')} value={<span data-testid="prv-fig-allocated">{tzs(s.allocatedToInvoicesTzs, locale)}</span>} sub={tc('prv.fig.allocatedSub')} />
            <Stat label={tc('prv.fig.credited')} value={<span data-testid="prv-fig-credited">{tzs(s.creditedTzs, locale)}</span>} sub={tc('prv.fig.creditedSub')} />
            <Stat label={tc('prv.fig.pending')} value={tzs(s.pendingTzs, locale)} sub={tc('prv.fig.count', { count: s.pendingCount })} />
            <Stat label={tc('prv.fig.held')} value={<span data-testid="prv-fig-held">{tzs(s.heldTzs, locale)}</span>} sub={tc('prv.fig.count', { count: s.heldCount })} />
            <Stat label={tc('prv.fig.unapplied')} value={tzs(s.paidNotAppliedTzs, locale)} sub={tc('prv.fig.count', { count: s.paidNotAppliedCount })} />
            <Stat label={tc('prv.fig.closed')} value={s.failedCount + s.expiredCount} sub={tc('prv.fig.closedSub', { failed: s.failedCount, expired: s.expiredCount })} />
            <Stat label={tc('prv.fig.reversed')} value={<span data-testid="prv-fig-reversed">{tzs(s.reversedTzs ?? 0, locale)}</span>} sub={tc('prv.fig.count', { count: s.reversedCount ?? 0 })} />
            <Stat label={tc('prv.fig.unknown')} value={<span data-testid="prv-fig-unknown">{tzs(s.outcomeUnknownTzs ?? 0, locale)}</span>} sub={tc('prv.fig.unknownSub', { count: s.outcomeUnknownCount ?? 0 })} />
            <Stat label={tc('prv.fig.unsigned')} value={tzs(s.unverifiedReportedTzs ?? 0, locale)} sub={tc('prv.fig.unsignedSub', { count: s.unverifiedReportedCount ?? 0 })} />
            <Stat label={tc('prv.fig.outstanding')} value={tzs(s.outstandingInvoiceTzs ?? 0, locale)} sub={tc('prv.fig.consumedSub', { amount: tzs(s.consumedCreditAfterReversalTzs ?? 0, locale) })} />
          </div>
          {s.booksBalanced === false && <p className="text-sm font-medium text-red-700" role="alert" data-testid="prv-books-unbalanced">{tc('prv.fig.unbalanced')}</p>}
          <p className={muted} data-testid="prv-definitions">{tc('prv.fig.definitions')}</p>
        </section>
      )}
    </Loadable>
  );
}

function AttemptsSection() {
  const { token, tc } = useRev();
  const { locale } = useApp();
  const [filters, setFilters] = useState<AttemptFilters>({});
  const [open, setOpen] = useState<string | null>(null);
  const set = (k: keyof AttemptFilters, v: string) => setFilters({ ...filters, [k]: v || undefined });
  return (
    <section className="space-y-3">
      <h3 className={title}>{tc('prv.section.attempts')}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={tc('prv.f.status')}><Select value={filters.status ?? ''} onChange={e => set('status', e.target.value)} data-testid="prv-filter-status">
          <option value="">{tc('prv.all')}</option>{ATTEMPT_STATUSES.map(s => <option key={s} value={s}>{word(tc, `prv.status.${s}`, s)}</option>)}
        </Select></Field>
        <Field label={tc('prv.f.invoice')}><Input value={filters.invoiceId ?? ''} onChange={e => set('invoiceId', e.target.value)} data-testid="prv-filter-invoice" /></Field>
        <Field label={tc('rev.filter.from')}><Input type="date" value={filters.from ?? ''} onChange={e => set('from', e.target.value)} /></Field>
        <Field label={tc('rev.filter.to')}><Input type="date" value={filters.to ?? ''} onChange={e => set('to', e.target.value)} /></Field>
      </div>
      <Loadable tc={tc} testId="prv-attempts" deps={[token, JSON.stringify(filters)]} load={() => providerApi.attempts(token!, filters)}>
        {d => (
          <Table tc={tc} testId="prv-attempts-table" empty={tc('prv.none')} rows={d.attempts} columns={[
            { key: 'invoice', cell: (a: ProviderAttempt) => <><span className="font-medium">{a.invoiceNumber}</span><div className={muted}>{dayTime(a.createdAt, locale)}</div></> },
            { key: 'amount', right: true, cell: a => tzs(a.amountTzs, locale) },
            { key: 'channel', cell: a => <>{a.operator}<div className={muted}>{a.phoneLast3 ? `***${a.phoneLast3}` : '—'}</div></> },
            { key: 'status', cell: a => <StatusBadge s={a.status} tc={tc} /> },
            { key: '_open', cell: a => <Button size="sm" variant="secondary" onClick={() => setOpen(a.id)} data-testid={`prv-open-${a.id}`}>{tc('prv.open')}</Button> },
          ]} />
        )}
      </Loadable>
      {open && <AttemptDialog id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function AttemptDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { token, tc } = useRev();
  const { locale } = useApp();
  return (
    <Dialog open onClose={onClose} title={tc('prv.detail')} testId="prv-attempt-dialog">
      <Loadable tc={tc} testId="prv-attempt" deps={[token, id]} load={() => providerApi.attempt(token!, id)}>
        {({ attempt: a, events, cases }) => (
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-2 gap-2">
              <dt className={muted}>{tc('prv.d.status')}</dt><dd><StatusBadge s={a.status} tc={tc} /></dd>
              <dt className={muted}>{tc('prv.d.amount')}</dt><dd>{tzs(a.amountTzs, locale)}</dd>
              <dt className={muted}>{tc('prv.d.verifiedAmount')}</dt><dd>{a.verifiedAmountTzs == null ? '—' : tzs(a.verifiedAmountTzs, locale)}</dd>
              <dt className={muted}>{tc('prv.d.environment')}</dt><dd>{a.environment}</dd>
              <dt className={muted}>{tc('prv.d.outcome')}</dt><dd>{a.initiationOutcome ? word(tc, `prv.outcome.${a.initiationOutcome}`, a.initiationOutcome) : '—'}</dd>
              <dt className={muted}>{tc('prv.d.transaction')}</dt><dd className="break-all">{a.providerTransactionId ?? '—'}</dd>
              <dt className={muted}>{tc('prv.d.reference')}</dt><dd className="break-all">{a.reference}</dd>
              <dt className={muted}>{tc('prv.d.failure')}</dt><dd>{a.failureReason ?? '—'}</dd>
            </dl>
            {a.verification && <p className={muted} data-testid="prv-verification">{tc('prv.d.verification')}</p>}
            {a.allocation && <p data-testid="prv-allocation">{a.allocation.parts.map(p => `${word(tc, `prv.target.${p.target}`, p.target)}: ${tzs(p.amountTzs, locale)}`).join(' · ')}</p>}
            <h4 className="font-medium">{tc('prv.events')}</h4>
            <Table tc={tc} testId="prv-events" empty={tc('prv.none')} rows={events} columns={[
              { key: 'when', cell: e => dayTime(e.receivedAt, locale) },
              { key: 'signed', cell: e => (e.signed ? tc('prv.yes') : tc('prv.no')) },
              { key: 'outcome', cell: e => word(tc, `prv.outcome.${e.outcome}`, e.outcome) },
              { key: 'amount', right: true, cell: e => (e.amountTzs == null ? '—' : tzs(e.amountTzs, locale)) },
            ]} />
            {cases.length > 0 && <p className={muted}>{tc('prv.hasCases', { count: cases.length })}</p>}
          </div>
        )}
      </Loadable>
      <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('prv.close')}</Button></DialogFooter>
    </Dialog>
  );
}

function CasesSection({ onDone, onError }: { onDone: (m: string) => void; onError: (m: string) => void }) {
  const { token, tc } = useRev();
  const { locale, hasPermission } = useApp();
  const canPropose = hasPermission('partner_billing_reconcile');
  const [picked, setPicked] = useState<ProviderCase | null>(null);
  return (
    <section className="space-y-3">
      <h3 className={title}>{tc('prv.section.cases')}</h3>
      <p className={muted}>{tc('prv.cases.note')}</p>
      <Loadable tc={tc} testId="prv-cases" deps={[token]} load={() => providerApi.cases(token!, 'all')}>
        {d => (
          <Table tc={tc} testId="prv-cases-table" empty={tc('prv.cases.none')} rows={d.cases} columns={[
            { key: 'heldWhy', cell: (c: ProviderCase) => <><span className="font-medium">{word(tc, `prv.case.${c.kind}`, c.kind)}</span><div className={muted}>{dayTime(c.openedAt, locale)}</div></> },
            { key: 'amount', right: true, cell: c => <>{c.reportedAmountTzs == null ? '—' : tzs(c.reportedAmountTzs, locale)}<div className={muted}>{tc('prv.expected', { amount: tzs(c.expectedAmountTzs, locale) })}</div></> },
            { key: 'status', cell: c => <Badge tone={c.status === 'open' ? 'warning' : 'success'} dot>{tc(`prv.caseState.${c.status}`)}</Badge> },
            { key: '_act', cell: c => (c.status === 'open' && canPropose ? <Button size="sm" onClick={() => setPicked(c)} data-testid={`prv-resolve-${c.id}`}>{tc('prv.resolve')}</Button> : null) },
          ]} />
        )}
      </Loadable>
      {picked && <ResolveDialog c={picked} onClose={() => setPicked(null)} onSent={() => { setPicked(null); onDone(tc('prv.resolve.sent')); }} onError={onError} />}
    </section>
  );
}

function ResolveDialog({ c, onClose, onSent, onError }: { c: ProviderCase; onClose: () => void; onSent: () => void; onError: (m: string) => void }) {
  const { token, tc } = useRev();
  const [resolution, setResolution] = useState<'allocate' | 'no_funds'>('allocate');
  const [amount, setAmount] = useState(String(c.reportedAmountTzs ?? ''));
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const [txn, setTxn] = useState('');
  const [busy, setBusy] = useState(false);
  const needsTxn = resolution === 'allocate' && !c.providerTransactionId;
  const amountOk = resolution === 'no_funds' || (/^\d+$/.test(amount) && Number(amount) > 0);
  const valid = amountOk && evidence.trim().length >= 5 && reason.trim().length >= 5 && (!needsTxn || /^[A-Za-z0-9._:-]{4,100}$/.test(txn.trim()));
  const send = async () => {
    setBusy(true);
    try { await providerApi.resolve(token!, c.id, { resolution, ...(resolution === 'allocate' ? { amountTzs: Number(amount) } : {}), ...(needsTxn ? { providerTransactionId: txn.trim() } : {}), evidenceRef: evidence.trim(), reason: reason.trim() }); onSent(); } catch (e) { onError(why(tc, e)); onClose(); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('prv.resolve')} testId="prv-resolve-dialog">
      <div className="space-y-3">
        <Alert tone="warning"><span>{tc('prv.resolve.note')}</span></Alert>
        <Field label={tc('prv.f.resolution')} required><Select value={resolution} onChange={e => setResolution(e.target.value as 'allocate' | 'no_funds')} data-testid="prv-resolution">
          <option value="allocate">{tc('prv.resolution.allocate')}</option><option value="no_funds">{tc('prv.resolution.no_funds')}</option>
        </Select></Field>
        {resolution === 'allocate' && <Field label={tc('prv.f.amount')} hint={tc('prv.f.amountHint')} required><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} data-testid="prv-amount" /></Field>}
        {needsTxn && <Field label={tc('prv.f.txn')} hint={tc('prv.f.txnHint')} required><Input value={txn} onChange={e => setTxn(e.target.value)} data-testid="prv-txn" /></Field>}
        <Field label={tc('prv.f.evidence')} hint={tc('prv.f.evidenceHint')} required><Input value={evidence} onChange={e => setEvidence(e.target.value)} data-testid="prv-evidence" /></Field>
        <Field label={tc('prv.f.reason')} required><Textarea value={reason} onChange={e => setReason(e.target.value)} data-testid="prv-reason" /></Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
        <Button type="button" disabled={!valid} loading={busy} onClick={() => void send()} data-testid="prv-resolve-send">{tc('prv.resolve.send')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

function UnmatchedSection() {
  const { token, tc } = useRev();
  const { locale } = useApp();
  return (
    <section className="space-y-3">
      <h3 className={title}>{tc('prv.section.unmatched')}</h3>
      <p className={muted}>{tc('prv.unmatched.note')}</p>
      <Loadable tc={tc} testId="prv-unmatched" deps={[token]} load={() => providerApi.unmatched(token!)}>
        {d => (
          <Table tc={tc} testId="prv-unmatched-table" empty={tc('prv.none')} rows={d.events} columns={[
            { key: 'when', cell: e => dayTime(e.receivedAt, locale) },
            { key: 'outcome', cell: e => word(tc, `prv.outcome.${e.outcome}`, e.outcome) },
            { key: 'signed', cell: e => (e.signed ? tc('prv.yes') : tc('prv.no')) },
            { key: 'amount', right: true, cell: e => (e.amountTzs == null ? '—' : tzs(e.amountTzs, locale)) },
          ]} />
        )}
      </Loadable>
    </section>
  );
}

function HealthSection({ onDone, onError }: { onDone: (m: string) => void; onError: (m: string) => void }) {
  const { token, tc } = useRev();
  const { locale, hasPermission } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { const r = await providerApi.reconcileNow(token!); onDone(r.skipped ? tc(`prv.health.skipped.${r.skipped}`) : tc('prv.health.ran', { expired: r.expired ?? 0, allocated: r.retried?.allocated ?? 0, mismatches: r.books?.mismatches.length ?? 0 })); } catch (e) { onError(why(tc, e)); } finally { setBusy(false); }
  };
  return (
    <Loadable tc={tc} testId="prv-health" deps={[token]} load={() => providerApi.health(token!)}>
      {h => (
        <section className="space-y-4" data-testid="prv-health-panel">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Stat label={tc('prv.health.provider')} value={<span data-testid="prv-health-env">{h.provider.configured ? (h.provider.environment ?? '—') : tc('prv.health.notConfigured')}</span>} sub={h.provider.initiationAllowed ? tc('prv.health.sandboxOnly') : tc('prv.health.noInitiation')} />
            <Stat label={tc('prv.health.lastRun')} value={h.job.lastRunAt ? dayTime(h.job.lastRunAt, locale) : '—'} sub={h.job.lastStatus ? word(tc, `prv.job.${h.job.lastStatus}`, h.job.lastStatus) : tc('prv.health.never')} />
            <Stat label={tc('prv.health.lastSuccess')} value={<span data-testid="prv-health-success">{h.job.lastSuccessAt ? dayTime(h.job.lastSuccessAt, locale) : '—'}</span>} sub={tc('prv.health.stale', { cases: h.stale.openCases, pending: h.stale.verificationPending })} />
          </div>
          <ul className="flex flex-wrap gap-2" data-testid="prv-switches">
            {Object.entries(h.switches).map(([k, v]) => <li key={k}><Badge tone={v ? 'success' : 'gray'} dot>{`${tc(`prv.switch.${k}`)}: ${v ? tc('prv.on') : tc('prv.off')}`}</Badge></li>)}
          </ul>
          <p className={muted}>{tc('prv.health.capabilities')}</p>
          {hasPermission('partner_billing_reconcile') && <Button size="sm" variant="secondary" loading={busy} onClick={() => void run()} data-testid="prv-reconcile-now">{tc('prv.health.run')}</Button>}
        </section>
      )}
    </Loadable>
  );
}
