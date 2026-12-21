'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, KeyValueList, PageHeader, SkeletonTable, Textarea, useToast } from '@/components/shared';
import { CaseDetail, Submission, casesApi, errorCode, errorKey, rewardName } from '@/lib/loyalty-cases';
import { AppealDialog, AskDialog, DecideDialog, EscalateDialog, StatusBadges, personName, useText, useWhen } from './parts';

type Open = 'ask' | 'escalate' | 'decide' | 'appeal' | null;

function SubmissionItem({ s }: { s: Submission }) {
  const tx = useText(); const when = useWhen();
  return (
    <li className="space-y-1 py-3 text-sm" data-testid="lc-submission">
      <div className="flex flex-wrap items-center gap-2"><Badge tone="info">{tx(`lc.origin.${s.source}`)}</Badge><span className="font-semibold">{tx(`lc.sub.${s.kind}`)}</span>
        {s.reason && <span>· {tx(`lc.reason.${s.reason}`)}</span>}{!s.withinWindow && <Badge tone="warning">{tx('lc.f.outsideWindow')}</Badge>}</div>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{s.explanation}</p>
      <div className="text-[var(--color-fg-tertiary)]">{tx('lc.f.evidence')}: {s.evidenceRefs.length ? s.evidenceRefs.join(' · ') : tx('lc.f.noEvidence')}</div>
      <div className="text-[var(--color-fg-tertiary)]">{tx('lc.h.by', { who: `${personName(s.submittedBy, '—')} (${tx(`lc.role.${s.submittedRole}`)})`, when: when(s.at) })}</div>
    </li>
  );
}

/** One case: evidence, what each party said, notes, history and the actions open to this person. */
export function CaseView({ id, onBack, onChanged, onOpen }: { id: string; onBack: () => void; onChanged: () => void; onOpen: (id: string) => void }) {
  const { token, t, locale } = useApp(); const tx = useText(); const when = useWhen(); const toast = useToast();
  const [c, setC] = useState<CaseDetail | null>(null); const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'missing'>('loading');
  const [open, setOpen] = useState<Open>(null); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [conflict, setConflict] = useState(false);
  const load = useCallback(async () => {
    if (!token) return;
    try { setC(await casesApi.get(token, id)); setState('ok'); } catch (e) { setState(errorCode(e) === 'case_not_found' ? 'missing' : 'failed'); }
  }, [token, id]);
  useEffect(() => { load(); }, [load]);
  const acted = (next: CaseDetail) => { setC(next); setConflict(false); onChanged(); };
  /** A refused change because someone else moved the case: reload it and say so. */
  const failed = async (e: unknown) => { if (errorCode(e) === 'version_conflict') { setConflict(true); await load(); } else toast.error(tx(errorKey(e))); };
  async function assign(me: boolean) {
    if (!token || !c) return; setBusy(true);
    try { acted(await casesApi.assign(token, c.id, { assigneeId: me ? 'me' : null, version: c.version })); toast.success(tx('lc.assigned')); } catch (e) { await failed(e); } finally { setBusy(false); }
  }
  async function addNote() {
    if (!token || !c || note.trim().length < 3) return; setBusy(true);
    try { acted(await casesApi.note(token, c.id, note.trim())); setNote(''); toast.success(tx('lc.notes.added')); } catch (e) { await failed(e); } finally { setBusy(false); }
  }
  if (state === 'missing') return <EmptyState title={tx('lc.notFound')} action={<Button type="button" variant="secondary" onClick={onBack}>{tx('lc.back')}</Button>} pageHeading />;
  if (state === 'failed') return <ErrorState title={tx('lc.loadFailed')} onRetry={() => { setState('loading'); load(); }} retryLabel={t('common.tryAgain')} />;
  if (!c || !token) return <SkeletonTable rows={6} columns={2} />;
  const resolved = c.status === 'resolved';
  const d = c.redemption;
  const wrapped = (fn: Open) => () => setOpen(fn);
  // A dialog that was refused for a stale version reloads the case and shows the conflict banner.
  const dialogDone = (next: CaseDetail) => acted(next);
  return (
    <div className="space-y-5" data-testid="lc-case">
      <div><Button type="button" variant="link" onClick={onBack} data-testid="lc-back">← {tx('lc.back')}</Button></div>
      <PageHeader title={c.reference} description={<StatusBadges c={{ ...c, overdue: c.sla.overdue }} />}
        actions={!resolved ? <div className="flex flex-wrap gap-2">
          {c.assignedTo ? <Button type="button" variant="secondary" loading={busy} onClick={() => assign(false)} data-testid="lc-unassign">{tx('lc.act.unassign')}</Button>
            : <Button type="button" variant="secondary" loading={busy} onClick={() => assign(true)} data-testid="lc-assign-me">{tx('lc.act.assignMe')}</Button>}
          <Button type="button" variant="secondary" onClick={wrapped('ask')} data-testid="lc-ask-open">{tx('lc.act.ask')}</Button>
          {c.status !== 'escalated' && <Button type="button" variant="secondary" onClick={wrapped('escalate')} data-testid="lc-escalate-open">{tx('lc.act.escalate')}</Button>}
          <Button type="button" onClick={wrapped('decide')} disabled={!c.can.decide} data-testid="lc-decide-open">{tx('lc.act.decide')}</Button>
        </div> : ((c.canOpenExceptionalAppeal ?? (c.kind === 'standard' && !c.appeal && c.outcome && !['correction_approved'].includes(c.outcome)))
          ? <Button type="button" variant="secondary" onClick={wrapped('appeal')} data-testid="lc-appeal-open">{tx('lc.act.appeal')}</Button> : null)} />
      {conflict && <Alert tone="warning"><span data-testid="lc-conflict">{tx('lc.err.version_conflict')}</span></Alert>}
      {!resolved && !c.can.decide && <Alert tone="info"><span data-testid="lc-cannot-decide">{tx(c.can.decideBlockedBy ? `lc.sod.${c.can.decideBlockedBy}` : 'lc.cannotDecide')}</span></Alert>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5"><h2 className="mb-3 text-base font-semibold">{tx('lc.section.summary')}</h2>
          <KeyValueList items={[
            { label: tx('lc.f.case'), value: <>{tx(`lc.kind.${c.kind}`)} · {tx(`lc.origin.${c.origin}`)} · {when(c.openedAt)}</> },
            { label: tx('lc.f.member'), value: personName(c.member, '—') },
            { label: tx('lc.f.gym'), value: c.gym.name ?? c.gym.id },
            { label: tx('lc.f.assignee'), value: personName(c.assignedTo, tx('lc.unassigned')) },
            ...(resolved ? [{ label: tx('lc.f.decidedBy'), value: `${personName(c.decidedBy, '—')}, ${when(c.decidedAt)}` }, { label: tx('lc.f.fault'), value: c.fault ? tx(`lc.fault.${c.fault}`) : '—' }] : []),
            ...(c.appealOf ? [{ label: tx('lc.f.appealOf'), value: <button type="button" className="text-[var(--color-brand-700)] underline" onClick={() => onOpen(c.appealOf!.id)}>{tx(`lc.outcome.${c.appealOf.outcome}`)}, {when(c.appealOf.decidedAt)}</button> }] : []),
            ...(!resolved && c.infoRequestedFrom ? [{ label: tx('lc.f.infoOutstanding'), value: <span data-testid="lc-info-outstanding">{tx('lc.f.infoOutstanding.value').replace('{who}', tx(c.infoRequestedFrom === 'member' ? 'lc.ask.member' : 'lc.ask.partner')).replace('{when}', when(c.infoRequestedAt ?? null))}</span> }] : []),
            ...((c.appeals?.length ? c.appeals : c.appeal ? [c.appeal] : []).length ? [{ label: tx((c.appeals?.length ?? 1) > 1 ? 'lc.f.appeals' : 'lc.f.appeal'), value: <span className="flex flex-col gap-1">{(c.appeals?.length ? c.appeals : [c.appeal!]).map(a => (
              <button key={a.id} type="button" className="text-left text-[var(--color-brand-700)] underline" onClick={() => onOpen(a.id)}>{a.outcome ? tx(`lc.outcome.${a.outcome}`) : tx(`lc.status.${a.status}`)}</button>))}</span> }] : []),
          ]} />
        </Card>
        <Card className="p-5"><h2 className="mb-3 text-base font-semibold">{tx('lc.section.redemption')}</h2>
          <KeyValueList items={[
            { label: tx('lc.f.reward'), value: rewardName(d.reward.name, locale) ?? '—' },
            { label: tx('lc.f.terms'), value: d.reward.termsVersion ?? '—' },
            { label: tx('lc.f.confirmedAt'), value: when(d.confirmedAt) },
            { label: tx('lc.f.confirmedBy'), value: `${personName(d.confirmedBy, '—')} (${tx(`lc.role.${d.confirmedRole}`)})` },
            { label: tx('lc.f.validatedBy'), value: d.validation ? `${personName(d.validation.by, '—')}, ${when(d.validation.at)}` : '—' },
            { label: tx('lc.f.window'), value: when(d.correctionWindowEndsAt) },
            { label: tx('lc.f.redemptionStatus'), value: <Badge tone={d.status === 'corrected' ? 'warning' : 'gray'}>{tx(`lc.redemption.${d.status}`)}</Badge> },
            { label: tx('lc.f.rewardStatus'), value: c.reward ? tx(`lc.reward.${c.reward.status}`) : '—' },
            { label: tx('lc.f.expires'), value: when(c.reward?.expiresAt) },
            { label: tx('lc.f.originalExpiry'), value: when(c.reward?.originalExpiresAt) },
            { label: tx('lc.f.credential'), value: d.credential ? <span title={tx('lc.credential.note')}>{d.credential.status}</span> : '—' },
            { label: tx('lc.f.inventory'), value: c.inventory ? tx('lc.f.inventory.value', { n: c.inventory.committed, total: c.inventory.total }) : '—' },
          ]} />
        </Card>
      </div>

      <Card className="p-5"><h2 className="mb-1 text-base font-semibold">{tx('lc.section.submissions')}</h2>
        <ul className="divide-y divide-[var(--color-border-secondary)]">{c.submissions.map(s => <SubmissionItem key={s.id} s={s} />)}</ul></Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5"><h2 className="mb-1 text-base font-semibold">{tx('lc.section.notes')}</h2>
          <p className="mb-3 text-sm text-[var(--color-fg-tertiary)]">{tx('lc.notes.private')}</p>
          {c.notes.length ? <ul className="mb-3 divide-y divide-[var(--color-border-secondary)]">{c.notes.map(n => <li key={n.id} className="py-2 text-sm" data-testid="lc-note"><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{n.note}</p><div className="text-[var(--color-fg-tertiary)]">{tx('lc.h.by', { who: personName(n.author, '—'), when: when(n.at) })}</div></li>)}</ul> : <p className="mb-3 text-sm">{tx('lc.notes.none')}</p>}
          {!resolved && <div className="space-y-2"><Field label={tx('lc.notes.label')}><Textarea rows={2} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} data-testid="lc-note-input" /></Field>
            <Button type="button" variant="secondary" size="sm" loading={busy} disabled={note.trim().length < 3} onClick={addNote} data-testid="lc-note-add">{tx('lc.notes.add')}</Button></div>}
        </Card>
        <Card className="p-5"><h2 className="mb-3 text-base font-semibold">{tx('lc.section.sla')}</h2>
          <KeyValueList items={[
            { label: tx('lc.f.firstReviewDue'), value: <>{when(c.sla.firstReviewDueAt)} {c.sla.overdue.firstReview && <Badge tone="danger">{tx('lc.overdue.firstReview')}</Badge>}</> },
            { label: tx('lc.f.firstReviewed'), value: when(c.sla.firstReviewedAt) },
            { label: tx('lc.f.resolutionDue'), value: <>{when(c.sla.resolutionDueAt)} {c.sla.overdue.resolution && <Badge tone="danger">{tx('lc.overdue.resolution')}</Badge>}</> },
            { label: tx('lc.f.escalationDue'), value: when(c.sla.escalationDueAt) },
            { label: tx('lc.f.seniorDue'), value: <>{when(c.sla.seniorReviewDueAt)} {c.sla.seniorReviewRequiredAt && <Badge tone="danger">{tx('lc.overdue.seniorReview')}</Badge>}</> },
          ]} />
        </Card>
      </div>

      <Card className="p-5"><h2 className="mb-1 text-base font-semibold">{tx('lc.section.history')}</h2>
        <ol className="divide-y divide-[var(--color-border-secondary)]">{c.history.map(h => (
          <li key={h.id} className="py-2 text-sm" data-testid="lc-history">
            <span className="font-semibold">{tx(`lc.h.${h.action}`)}</span>{h.outcome && <> · {tx(`lc.outcome.${h.outcome}`)}</>}{h.reason && h.action !== 'decided' && <> · <span className="[overflow-wrap:anywhere]">{h.reason}</span></>}
            {h.action === 'decided' && h.reason && <div className="whitespace-pre-wrap text-[var(--color-fg-secondary)] [overflow-wrap:anywhere]">{h.reason}</div>}
            {h.action === 'information_requested' && typeof h.data.message === 'string' && <div className="text-[var(--color-fg-secondary)]">{tx(`lc.ask.${String(h.data.from)}`)}: {h.data.message}</div>}
            <div className="text-[var(--color-fg-tertiary)]">{tx('lc.h.by', { who: h.actorRole === 'system' ? tx('lc.role.system') : personName(h.actor, '—'), when: when(h.at) })}</div>
          </li>))}</ol>
      </Card>

      {(c.corrections.length > 0 || c.expiryAdjustments.length > 0 || c.otherCases.length > 0) && (
        <Card className="p-5"><h2 className="mb-3 text-base font-semibold">{tx('lc.section.corrections')}</h2>
          <ul className="space-y-1 text-sm">
            {c.corrections.map(k => <li key={k.id}>{k.kind} · {k.status} · {when(k.appliedAt ?? k.decidedAt ?? k.requestedAt)}</li>)}
            {c.expiryAdjustments.map(a => <li key={a.at}>{tx('lc.f.expires')}: {when(a.previousExpiresAt)} → {when(a.newExpiresAt)}</li>)}
          </ul>
          {c.otherCases.length > 0 && <><h3 className="mt-3 text-sm font-semibold">{tx('lc.f.otherCases')}</h3>
            <ul className="text-sm">{c.otherCases.map(o => <li key={o.id}><button type="button" className="text-[var(--color-brand-700)] underline" onClick={() => onOpen(o.id)}>{tx(`lc.kind.${o.kind}`)} · {o.outcome ? tx(`lc.outcome.${o.outcome}`) : tx(`lc.status.${o.status}`)} · {when(o.openedAt)}</button></li>)}</ul></>}
        </Card>)}

      {open === 'ask' && <AskDialog c={c} token={token} onDone={dialogDone} onClose={() => { setOpen(null); }} />}
      {open === 'escalate' && <EscalateDialog c={c} token={token} onDone={dialogDone} onClose={() => setOpen(null)} />}
      {open === 'decide' && <DecideDialog c={c} token={token} onDone={dialogDone} onClose={() => setOpen(null)} />}
      {open === 'appeal' && <AppealDialog c={c} token={token} onDone={(next) => { onChanged(); onOpen(next.id); }} onClose={() => setOpen(null)} />}
    </div>
  );
}
