'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, CardContent, Checkbox, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import { formatTzs } from '@/lib/loyalty-campaigns';
import { adminCampaignApi, TERMINATION_CATEGORIES, type AdminCampaign, type Impact, type Termination, type TerminationView } from '@/lib/loyalty-admin-campaigns';
import { fmtTime, useTx, type Tx } from '../loyalty-campaigns/common';
import { explainA } from './parts';

const CARD_ORDER = ['activeEnrolments', 'zeroProgress', 'welcomeCreditOnly', 'partialProgress', 'nearTarget', 'completedAwaitingIssue', 'issuedOutstanding', 'underReview',
  'redeemed', 'openCases', 'openCorrections'] as const;

function ImpactView({ impact, tx, testId }: { impact: Impact; tx: Tx; testId: string }) {
  const { locale } = useApp();
  return (
    <div className="space-y-2 text-sm" data-testid={testId}>
      <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('ac.t.asOf', { time: fmtTime(impact.asOf, locale) })}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        {CARD_ORDER.filter(k => k === 'activeEnrolments' || (impact.cards[k] ?? 0) > 0).map(k => (
          <div key={k} className="flex items-baseline justify-between gap-3 border-b border-[var(--color-border-secondary)] py-1" data-testid={`${testId}-${k}`}>
            <dt>{tx(`pc.o.c.${k}`)}</dt><dd className="tabular-nums">{impact.cards[k] ?? 0}</dd>
          </div>
        ))}
      </dl>
      <p><strong>{tx('ac.t.unfinished', { n: impact.outcome.unfinishedCards })}</strong> · {tx('ac.t.kept', { n: impact.outcome.keptRewards })}</p>
      {impact.estimatedPartnerCostOutstandingTzs !== null && <p>{tx('ac.t.cost')}: <strong>{formatTzs(impact.estimatedPartnerCostOutstandingTzs, locale)}</strong></p>}
      <p className="font-semibold">{tx('ac.t.outcomes')}</p>
      <ul className="list-disc space-y-1 ps-5">{impact.outcome.outcomes.map(o => <li key={o} data-outcome={o}>{tx(`ac.to.${o}`)}</li>)}</ul>
    </div>
  );
}

/**
 * M7-4 items 20–24 (D-R106): ending a campaign early. Stage 1 any authorised administrator proposes with the server's
 * impact assessment; stage 2 a different administrator approves the exact assessment reviewed (its fingerprint). A stale
 * assessment must be refreshed by the proposer first. Nothing here pays, compensates or replaces anything.
 */
export function TerminationPanel({ c, me, onDone }: { c: AdminCampaign; me: string; onDone: (t: string, tone?: 'success' | 'error') => Promise<void> }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [t, setT] = useState<Termination | null>(null); const [err, setErr] = useState<string | null>(null);
  const [cat, setCat] = useState(''); const [reason, setReason] = useState(''); const [expl, setExpl] = useState('');
  const [note, setNote] = useState(''); const [sure, setSure] = useState(false); const [why, setWhy] = useState(''); const [mode, setMode] = useState<'propose' | 'approve' | 'reject' | 'withdraw' | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!token) return;
    try { setT(await adminCampaignApi.termination(token, c.id)); setErr(null); } catch (e) { setErr(explainA(e, tx).message); }
  }, [token, c.id, c.version, tx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, text: string) => {
    setBusy(true); setErr(null);
    try { await fn(); setMode(null); setSure(false); setWhy(''); setNote(''); await onDone(text); await load(); }
    catch (e) { const x = explainA(e, tx); setErr(x.message); await load(); }
    finally { setBusy(false); }
  };
  if (!t) return err ? <Alert tone="error">{err}</Alert> : <Spinner />;
  const open: TerminationView | null = t.current;
  const live = ['scheduled', 'active', 'paused'].includes(c.status) && !c.terminated;
  const who = (id: string) => (id === me ? tx('ac.t.you') : tx('ac.t.other'));
  return (
    <section aria-labelledby="ac-term-h">
      <Card className="border-[var(--color-error-200)]"><CardContent className="space-y-3 p-4" data-testid="ac-term">
        <h2 id="ac-term-h" className="text-base font-semibold">{tx('ac.sec.terminate')}</h2>
        {live && <p className="text-sm">{tx('ac.t.lead')}</p>}
        {err && <Alert tone="error"><span data-testid="ac-term-msg">{err}</span></Alert>}

        {!open && live && !t.terminable && <p className="text-sm" data-testid="ac-term-none">{c.committedCount > 0 ? tx('ac.t.notLive') : tx('ac.t.none')}</p>}
        {!open && t.terminable && t.impactNow && <>
          <h3 className="font-semibold">{tx('ac.t.impact')}</h3>
          <ImpactView impact={t.impactNow} tx={tx} testId="ac-impact-now" />
          {mode !== 'propose' ? <Button variant="secondary" onClick={() => setMode('propose')} data-testid="ac-term-propose-open">{tx('ac.t.propose')}</Button> : <div className="space-y-3">
            <Field label={tx('ac.t.category')} required><Select value={cat} onChange={e => setCat(e.target.value)} data-testid="ac-term-cat" className="max-w-md">
              <option value="">{tx('pc.o.choose')}</option>{TERMINATION_CATEGORIES.map(k => <option key={k} value={k}>{tx(`ac.tc.${k}`)}</option>)}
            </Select></Field>
            <Field label={tx('ac.t.reason')} required><Input maxLength={200} value={reason} onChange={e => setReason(e.target.value)} data-testid="ac-term-reason" /></Field>
            <Field label={tx('ac.t.explanation')} required><Textarea rows={3} maxLength={2000} value={expl} onChange={e => setExpl(e.target.value)} data-testid="ac-term-expl" /></Field>
            <div className="flex flex-wrap gap-2">
              <Button loading={busy} disabled={!cat || reason.trim().length < 3 || expl.trim().length < 20} data-testid="ac-term-propose-go"
                onClick={() => void run(() => adminCampaignApi.proposeTermination(token!, c.id, { version: c.version, reasonCategory: cat, reason: reason.trim(), explanation: expl.trim() }), tx('ac.t.proposed'))}>{tx('ac.t.propose.go')}</Button>
              <Button variant="secondary" onClick={() => setMode(null)}>{tx('ac.notNow')}</Button>
            </div>
          </div>}
        </>}

        {open && <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3" data-testid="ac-term-open" data-stale={open.stale ? 'yes' : 'no'}>
          <p className="font-semibold">{tx('ac.t.open')}</p>
          <p className="text-sm">{tx('ac.t.by', { time: fmtTime(open.initiatedAt, locale), who: who(open.initiatedBy) })} · {tx(`ac.tc.${open.reasonCategory}`)}</p>
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{open.reason}</p>
          <p className="whitespace-pre-line text-sm [overflow-wrap:anywhere]">{open.explanation}</p>
          <Alert tone={open.stale ? 'warning' : 'info'}><span data-testid="ac-term-fresh">{tx(open.stale ? 'ac.t.stale' : 'ac.t.fresh')}</span></Alert>
          <ImpactView impact={open.impact} tx={tx} testId="ac-impact-proposed" />

          {open.initiatedBy === me ? <>
            <p className="text-sm" data-testid="ac-term-yours">{tx('ac.t.yours')}</p>
            <div className="flex flex-wrap gap-2">
              {open.stale && <Button loading={busy} onClick={() => void run(() => adminCampaignApi.refreshTermination(token!, c.id, open.id), tx('ac.t.refreshed'))} data-testid="ac-term-refresh">{tx('ac.t.refresh')}</Button>}
              <Button variant="secondary" onClick={() => setMode('withdraw')} data-testid="ac-term-withdraw-open">{tx('ac.t.withdraw')}</Button>
            </div>
          </> : mode !== 'approve' && <div className="flex flex-wrap gap-2">
            <Button variant="destructive" disabled={!!open.stale} onClick={() => setMode('approve')} data-testid="ac-term-approve-open">{tx('ac.t.approve.go')}</Button>
            <Button variant="secondary" onClick={() => setMode('reject')} data-testid="ac-term-reject-open">{tx('ac.t.reject')}</Button>
          </div>}

          {mode === 'approve' && !open.stale && <div className="space-y-3 rounded-[var(--radius-md)] border-2 border-[var(--color-error-300)] p-3" data-testid="ac-term-approve">
            <Field label={tx('ac.t.approve.note')}><Textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} data-testid="ac-term-note" /></Field>
            <Checkbox checked={sure} onChange={e => setSure(e.target.checked)} label={tx('ac.t.approve.sure')} data-testid="ac-term-sure" />
            <div className="flex flex-wrap gap-2">
              <Button variant="destructive" loading={busy} disabled={!sure} data-testid="ac-term-approve-go"
                onClick={() => void run(() => adminCampaignApi.approveTermination(token!, c.id, { version: c.version, terminationId: open.id, impactFingerprint: open.impactFingerprint, ...(note.trim() ? { note: note.trim() } : {}) }), tx('ac.t.approved'))}>{tx('ac.t.approve.go')}</Button>
              <Button variant="secondary" onClick={() => { setMode(null); setSure(false); }}>{tx('ac.notNow')}</Button>
            </div>
          </div>}
          {(mode === 'reject' || mode === 'withdraw') && <div className="space-y-2">
            <Field label={tx(mode === 'reject' ? 'ac.t.reject.reason' : 'ac.t.withdraw.reason')} required><Textarea rows={2} maxLength={500} value={why} onChange={e => setWhy(e.target.value)} data-testid="ac-term-why" /></Field>
            <div className="flex flex-wrap gap-2">
              <Button loading={busy} disabled={why.trim().length < 3} data-testid="ac-term-why-go"
                onClick={() => void run(() => (mode === 'reject' ? adminCampaignApi.rejectTermination(token!, c.id, { terminationId: open.id, reason: why.trim() })
                  : adminCampaignApi.withdrawTermination(token!, c.id, { terminationId: open.id, reason: why.trim() })), tx(mode === 'reject' ? 'ac.t.rejected' : 'ac.t.withdrawn'))}>{tx(mode === 'reject' ? 'ac.t.reject' : 'ac.t.withdraw')}</Button>
              <Button variant="secondary" onClick={() => setMode(null)}>{tx('ac.notNow')}</Button>
            </div>
          </div>}
        </div>}

        {t.history.filter(h => h.status !== 'proposed').length > 0 && <div data-testid="ac-term-past">
          <h3 className="font-semibold">{tx('ac.t.past')}</h3>
          <ul className="space-y-1 text-sm">{t.history.filter(h => h.status !== 'proposed').map(h => (
            <li key={h.id}><Badge tone="gray">{tx(`ac.t.st.${h.status}`)}</Badge> {tx(`ac.tc.${h.reasonCategory}`)} · {fmtTime(h.decidedAt ?? h.initiatedAt, locale)}{h.decisionNote ? ` · ${h.decisionNote}` : ''}</li>
          ))}</ul>
        </div>}
      </CardContent></Card>
    </section>
  );
}
