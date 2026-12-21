'use client';
import { ReactNode, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Field, Input, Radio, Select, Textarea, useToast } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import type { MessageKey } from '@/lib/i18n';
import { CaseDetail, CaseRow, CaseStatus, FAULTS, Fault, MEMBER_REASONS, Origin, Outcome, PARTNER_REASONS, RESTORING, casesApi, errorKey, newKey } from '@/lib/loyalty-cases';

/** t() with {placeholders} filled in. */
export function useText() {
  const { t } = useApp();
  return (key: string, vars: Record<string, string | number> = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(key as MessageKey));
}
export function useWhen() {
  const { locale } = useApp();
  return (at: string | null | undefined) => (at ? new Date(at).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'short' }) : '—');
}
const STATUS_TONE: Record<CaseStatus, 'gray' | 'info' | 'warning' | 'danger' | 'success'> = { open: 'info', in_review: 'gray', awaiting_information: 'warning', escalated: 'danger', resolved: 'success' };
export function StatusBadges({ c }: { c: Pick<CaseRow, 'status' | 'outcome' | 'kind' | 'late' | 'exceptional'> & { overdue?: CaseRow['overdue'] } }) {
  const tx = useText();
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {c.outcome ? <Badge tone={RESTORING.includes(c.outcome) ? 'success' : 'gray'}>{tx(`lc.outcome.${c.outcome}`)}</Badge> : <Badge tone={STATUS_TONE[c.status]}>{tx(`lc.status.${c.status}`)}</Badge>}
      {c.kind === 'appeal' && <Badge tone="info">{tx('lc.kind.appeal')}</Badge>}
      {c.late && <Badge tone="warning">{tx('lc.late')}</Badge>}
      {c.exceptional && <Badge tone="warning">{tx('lc.exceptional')}</Badge>}
      {c.overdue?.seniorReview ? <Badge tone="danger">{tx('lc.overdue.seniorReview')}</Badge> : c.overdue?.any ? <Badge tone="danger">{tx('lc.overdue')}</Badge> : null}
    </span>
  );
}
export const personName = (p: { id: string; displayName: string | null } | null | undefined, fallback: string) => (p ? (p.displayName ?? p.id) : fallback);

/** A dialog that ends in one action; refusals from the server are shown inside it and nothing closes. */
export function ActionDialog({ title, body, confirm, tone = 'primary', ready, run, done, onClose, children, size = 'md', testId }: {
  title: ReactNode; body?: ReactNode; confirm: string; tone?: 'primary' | 'destructive'; ready: boolean; run: () => Promise<void>; done?: string; onClose: () => void;
  children?: (tried: boolean) => ReactNode; size?: 'md' | 'lg'; testId: string;
}) {
  const { t } = useApp(); const tx = useText(); const toast = useToast();
  const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false); const [error, setError] = useState<string | null>(null);
  async function go() {
    setTried(true);
    if (!ready) { setTimeout(() => document.querySelector<HTMLElement>(`[data-testid="${testId}"] [aria-invalid="true"]`)?.focus(), 0); return; }
    setBusy(true); setError(null);
    try { await run(); if (done) toast.success(done); onClose(); } catch (e) { setError(tx(errorKey(e))); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={title} description={body} size={size} testId={testId} sheetOnMobile>
      <div className="space-y-4">{children?.(tried)}{error && <Alert tone="error"><span data-testid={`${testId}-error`}>{error}</span></Alert>}</div>
      <DialogFooter className="flex-wrap">
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="button" variant={tone} onClick={go} loading={busy} data-testid={`${testId}-confirm`}>{confirm}</Button>
      </DialogFooter>
    </Dialog>
  );
}

type Acted = (c: CaseDetail) => void;
type Props = { c: CaseDetail; token: string; onDone: Acted; onClose: () => void };

export function AskDialog({ c, token, onDone, onClose }: Props) {
  const tx = useText(); const [from, setFrom] = useState<'member' | 'partner' | ''>(''); const [message, setMessage] = useState('');
  const ok = message.trim().length >= 10;
  return (
    <ActionDialog testId="lc-ask" title={tx('lc.ask.title')} body={tx('lc.ask.body')} confirm={tx('lc.act.ask')} done={tx('lc.ask.done')} onClose={onClose} ready={!!from && ok}
      run={async () => onDone(await casesApi.requestInformation(token, c.id, { from: from as 'member' | 'partner', message: message.trim(), version: c.version }))}>
      {tried => <>
        <fieldset className="flex flex-col"><legend className="mb-1 text-sm font-medium">{tx('lc.ask.from')}</legend>
          {(['member', 'partner'] as const).map(f => <Radio key={f} name="lc-ask-from" value={f} label={tx(`lc.ask.${f}`)} checked={from === f} invalid={tried && !from} onChange={() => setFrom(f)} />)}</fieldset>
        <Field label={tx('lc.ask.message')} hint={tx('lc.ask.message.hint')} required error={tried && !ok ? tx(message.trim() ? 'lc.tooShort' : 'lc.required') : undefined}>
          <Textarea rows={3} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} data-testid="lc-ask-message" /></Field>
      </>}
    </ActionDialog>
  );
}

export function EscalateDialog({ c, token, onDone, onClose }: Props) {
  const tx = useText(); const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  return (
    <ActionDialog testId="lc-escalate" title={tx('lc.esc.title')} body={tx('lc.esc.body')} confirm={tx('lc.act.escalate')} done={tx('lc.esc.done')} onClose={onClose} ready={ok}
      run={async () => onDone(await casesApi.escalate(token, c.id, { reason: reason.trim(), version: c.version }))}>
      {tried => <Field label={tx('lc.esc.reason')} required error={tried && !ok ? tx('lc.required') : undefined}><Textarea rows={2} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} data-testid="lc-escalate-reason" /></Field>}
    </ActionDialog>
  );
}

/** The decision. The idempotency key is made once per dialog, so a retry after a lost answer cannot decide twice. */
export function DecideDialog({ c, token, onDone, onClose }: Props) {
  const tx = useText(); const [key] = useState(() => newKey('decide'));
  const [outcome, setOutcome] = useState<Outcome | ''>(''); const [fault, setFault] = useState<Fault | ''>(''); const [reason, setReason] = useState('');
  const [memberMessage, setMemberMessage] = useState(''); const [partnerMessage, setPartnerMessage] = useState('');
  const ok = reason.trim().length >= 10;
  const parties = new Set(c.submissions.map(s => s.source));
  return (
    <ActionDialog testId="lc-decide" size="lg" title={tx('lc.dec.title', { ref: c.reference })} body={tx('lc.dec.body')} confirm={tx('lc.dec.confirm')} done={tx('lc.dec.done')} onClose={onClose}
      ready={!!outcome && !!fault && ok}
      run={async () => onDone(await casesApi.decide(token, c.id, { outcome: outcome as Outcome, fault: fault as Fault, reason: reason.trim(), version: c.version, idempotencyKey: key,
        ...(memberMessage.trim() ? { memberMessage: memberMessage.trim() } : {}), ...(partnerMessage.trim() ? { partnerMessage: partnerMessage.trim() } : {}) }))}>
      {tried => <>
        <fieldset className="flex flex-col"><legend className="mb-1 text-sm font-medium">{tx('lc.dec.outcome')}</legend>
          {c.can.outcomes.map(o => <Radio key={o} name="lc-outcome" value={o} label={tx(`lc.outcome.${o}`)} description={tx(`lc.dec.outcome.${o}.hint`)} checked={outcome === o} invalid={tried && !outcome} onChange={() => setOutcome(o)} data-testid={`lc-outcome-${o}`} />)}</fieldset>
        {outcome && RESTORING.includes(outcome) && <Alert tone="info">{tx('lc.dec.restoreWarn')}</Alert>}
        <Field label={tx('lc.dec.fault')} required error={tried && !fault ? tx('lc.required') : undefined}>
          <Select value={fault} onChange={e => setFault(e.target.value as Fault)} data-testid="lc-decide-fault"><option value="">{tx('lc.choose')}</option>{FAULTS.map(f => <option key={f} value={f}>{tx(`lc.fault.${f}`)}</option>)}</Select></Field>
        <Field label={tx('lc.dec.reason')} hint={tx('lc.dec.reason.hint')} required error={tried && !ok ? tx(reason.trim() ? 'lc.tooShort' : 'lc.required') : undefined}>
          <Textarea rows={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} data-testid="lc-decide-reason" /></Field>
        {(parties.has('member') || c.member) && <Field label={tx('lc.dec.memberMessage')} hint={tx('lc.dec.message.hint')}><Textarea rows={2} maxLength={1000} value={memberMessage} onChange={e => setMemberMessage(e.target.value)} data-testid="lc-decide-member-message" /></Field>}
        {parties.has('partner') && <Field label={tx('lc.dec.partnerMessage')} hint={tx('lc.dec.message.hint')}><Textarea rows={2} maxLength={1000} value={partnerMessage} onChange={e => setPartnerMessage(e.target.value)} data-testid="lc-decide-partner-message" /></Field>}
      </>}
    </ActionDialog>
  );
}

const refsFrom = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean);
export function AppealDialog({ c, token, onDone, onClose }: Props) {
  const tx = useText(); const [key] = useState(() => newKey('appeal')); const [explanation, setExplanation] = useState(''); const [refs, setRefs] = useState('');
  const ok = explanation.trim().length >= 10; const refsOk = refsFrom(refs).length <= 5;
  return (
    <ActionDialog testId="lc-appeal" title={tx('lc.ap.title')} body={tx('lc.ap.body')} confirm={tx('lc.act.appeal')} done={tx('lc.ap.done')} onClose={onClose} ready={ok && refsOk}
      run={async () => onDone(await casesApi.appeal(token, c.id, { explanation: explanation.trim(), evidenceRefs: refsFrom(refs), idempotencyKey: key }))}>
      {tried => <>
        <Field label={tx('lc.ap.explanation')} required error={tried && !ok ? tx(explanation.trim() ? 'lc.tooShort' : 'lc.required') : undefined}><Textarea rows={3} maxLength={2000} value={explanation} onChange={e => setExplanation(e.target.value)} data-testid="lc-appeal-explanation" /></Field>
        <Field label={tx('lc.log.evidence')} hint={tx('lc.log.evidence.hint')} error={tried && !refsOk ? tx('lc.err.validation_failed') : undefined}><Textarea rows={2} value={refs} onChange={e => setRefs(e.target.value)} /></Field>
      </>}
    </ActionDialog>
  );
}

const REFERENCE = /^FFR-[0-9A-HJ-NP-Z]{6}$/;
export function LogDialog({ token, onDone, onClose }: { token: string; onDone: Acted; onClose: () => void }) {
  const tx = useText(); const [key] = useState(() => newKey('log'));
  const [reference, setReference] = useState(''); const [source, setSource] = useState<Origin | ''>(''); const [reason, setReason] = useState(''); const [explanation, setExplanation] = useState(''); const [refs, setRefs] = useState('');
  const ref = reference.trim().toUpperCase(); const refOk = REFERENCE.test(ref); const ok = explanation.trim().length >= 3; const refsOk = refsFrom(refs).length <= 5;
  const reasons: readonly string[] = source === 'partner' ? PARTNER_REASONS : source === 'member' ? MEMBER_REASONS : ['fitflex_finding', ...MEMBER_REASONS];
  return (
    <ActionDialog testId="lc-log" title={tx('lc.log.title')} body={tx('lc.log.body')} confirm={tx('lc.log')} done={tx('lc.log.done')} onClose={onClose} ready={refOk && !!source && !!reason && ok && refsOk}
      run={async () => onDone(await casesApi.open(token, { reference: ref, source: source as Origin, reason, explanation: explanation.trim(), evidenceRefs: refsFrom(refs), idempotencyKey: key }))}>
      {tried => <>
        <Field label={tx('lc.log.reference')} hint={tx('lc.log.reference.hint')} required error={tried && !refOk ? tx('lc.required') : undefined}><Input value={reference} maxLength={10} onChange={e => setReference(e.target.value)} data-testid="lc-log-reference" /></Field>
        <Field label={tx('lc.log.source')} required error={tried && !source ? tx('lc.required') : undefined}>
          <Select value={source} onChange={e => { setSource(e.target.value as Origin); setReason(''); }} data-testid="lc-log-source"><option value="">{tx('lc.choose')}</option>{(['member', 'partner', 'fitflex'] as const).map(o => <option key={o} value={o}>{tx(`lc.origin.${o}`)}</option>)}</Select></Field>
        <Field label={tx('lc.log.reason')} required error={tried && !reason ? tx('lc.required') : undefined}>
          <Select value={reason} onChange={e => setReason(e.target.value)} data-testid="lc-log-reason" disabled={!source}><option value="">{tx('lc.choose')}</option>{reasons.map(r => <option key={r} value={r}>{tx(`lc.reason.${r}`)}</option>)}</Select></Field>
        <Field label={tx('lc.log.explanation')} required error={tried && !ok ? tx('lc.required') : undefined}><Textarea rows={3} maxLength={2000} value={explanation} onChange={e => setExplanation(e.target.value)} data-testid="lc-log-explanation" /></Field>
        <Field label={tx('lc.log.evidence')} hint={tx('lc.log.evidence.hint')} error={tried && !refsOk ? tx('lc.err.validation_failed') : undefined}><Textarea rows={2} value={refs} onChange={e => setRefs(e.target.value)} /></Field>
      </>}
    </ActionDialog>
  );
}

/** Kept for the queue's footer: a button that runs one thing and toasts the result. */
export function RunButton({ label, run, testId }: { label: string; run: () => Promise<string>; testId: string }) {
  const tx = useText(); const toast = useToast(); const [busy, setBusy] = useState(false);
  return <Button type="button" variant="secondary" loading={busy} data-testid={testId} onClick={async () => { setBusy(true); try { toast.success(await run()); } catch (e) { toast.error(tx(errorKey(e))); } finally { setBusy(false); } }}>{label}</Button>;
}
