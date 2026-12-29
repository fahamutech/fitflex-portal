'use client';
// Flexi · AI Assistant Management (AI-3A): who reviews what and by when, the UAT execution summary, and the Kiswahili
// draft states. Assigning, commenting and editing a draft decide nothing and publish nothing; the server enforces that
// and every permission, whatever this screen shows.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, Checkbox, EmptyState, ErrorState, Field, Input, Select, SkeletonCard, Table, TBody, Td, Textarea, Th, THead, Tr } from '@/components/shared';
import { DraftEntry, DraftEvent, DraftState, ItemNotes as Notes, knowledgeApi, Perm, placeholderProblems, refusal, UatDefect, TranslationDrafts, UatSummary as Summary } from '@/lib/assistant-knowledge';
import { errorText, has, muted, sectionTitle, Tone, useAk } from './common';

/** Filters that fold away on a phone (a button opens them) and are always open from medium screens up. */
export function Filters({ children, testId }: { children: React.ReactNode; testId: string }) {
  const { k } = useAk();
  const [open, setOpen] = useState(false);
  return (
    <div data-testid={testId}>
      <button type="button" className="mb-2 min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] px-3 text-left text-sm font-semibold text-[var(--color-fg-primary)] md:hidden" aria-expanded={open} onClick={() => setOpen(o => !o)} data-testid={`${testId}-toggle`}>{k('ak.rq.filters')} {open ? '−' : '+'}</button>
      <div className={`${open ? 'block' : 'hidden'} md:block`}>{children}</div>
    </div>
  );
}

// ── reviewer, target date, priority and comments on one review item ──────────────
export function ItemNotes({ id, permissions }: { id: string; permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [notes, setNotes] = useState<Notes | null>(null);
  const [assignee, setAssignee] = useState(''); const [me, setMe] = useState(false); const [target, setTarget] = useState(''); const [priority, setPriority] = useState('normal');
  const [comment, setComment] = useState(''); const [evidence, setEvidence] = useState('');
  const [errors, setErrors] = useState<{ assign?: string; assignee?: string; target?: string; comment?: string; evidence?: string }>({});
  const [done, setDone] = useState<'assign' | 'comment' | null>(null);
  const [busy, setBusy] = useState<'assign' | 'comment' | null>(null);
  const mayAssign = has(permissions, 'knowledge_author', 'knowledge_review', 'knowledge_publish', 'knowledge_translation_review');
  const load = useCallback(async () => {
    try {
      const n = await knowledgeApi.itemNotes(ak.token, id); setNotes(n);
      if (n.assignment) { setAssignee(n.assignment.assignee ?? ''); setTarget(n.assignment.targetDate ? String(n.assignment.targetDate).slice(0, 10) : ''); setPriority(n.assignment.priority ?? 'normal'); }
    } catch { setNotes({ itemId: id, assignment: null, comments: [], assignmentHistory: [] }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, id]);
  useEffect(() => { void load(); }, [load]);
  const fieldOf = (code: string) => (code === 'assignee' ? 'assignee' : code === 'targetDate' ? 'target' : code === 'comment_required' ? 'comment' : code === 'evidenceRef' ? 'evidence' : null);
  const assign = async () => {
    setErrors({}); setDone(null);
    if (assignee.trim().length < 2) { setErrors({ assignee: k('ak.err.assignee') }); return; }
    setBusy('assign');
    try { await knowledgeApi.assignItem(ak.token, id, { assignee: assignee.trim(), assignToMe: me, targetDate: target || null, priority }); setDone('assign'); await load(); }
    catch (e) { const f = fieldOf(refusal(e).code); setErrors(f ? { [f]: errorText(ak, e) } : { assign: errorText(ak, e) }); } finally { setBusy(null); }
  };
  const add = async () => {
    setErrors({}); setDone(null);
    if (comment.trim().length < 3) { setErrors({ comment: k('ak.err.comment_required') }); return; }
    setBusy('comment');
    try { await knowledgeApi.commentItem(ak.token, id, { comment: comment.trim(), ...(evidence.trim() ? { evidenceRef: evidence.trim() } : {}) }); setComment(''); setEvidence(''); setDone('comment'); await load(); }
    catch (e) { const f = fieldOf(refusal(e).code); setErrors(f ? { [f]: errorText(ak, e) } : { comment: errorText(ak, e) }); } finally { setBusy(null); }
  };
  if (!notes) return <SkeletonCard lines={3} />;
  return (
    <section className="space-y-4" data-testid="ak-rq-notes">
      <Card><CardContent className="space-y-3">
        <h3 className={sectionTitle}>{k('ak.rq.assign.title')}</h3><p className={muted}>{k('ak.rq.assign.note')}</p>
        {!mayAssign ? (
          <p className={muted} data-testid="ak-rq-assign-cannot">{notes.assignment?.assignee ? `${k('ak.rq.reviewer')}: ${notes.assignment.assignee}. ` : ''}{k('ak.rq.assign.cannot')}</p>
        ) : (
          <form className="grid grid-cols-1 gap-3 md:grid-cols-3" onSubmit={e => { e.preventDefault(); void assign(); }} noValidate data-testid="ak-rq-assign-form">
            <Field label={k('ak.rq.assign.name')} error={errors.assignee}><Input value={assignee} maxLength={120} onChange={e => setAssignee(e.target.value)} data-testid="ak-rq-assignee" /></Field>
            <Field label={k('ak.rq.target')} error={errors.target}><Input type="date" value={target} onChange={e => setTarget(e.target.value)} data-testid="ak-rq-target" /></Field>
            <Field label={k('ak.rq.priority')}><Select value={priority} onChange={e => setPriority(e.target.value)} data-testid="ak-rq-priority">{['high', 'normal', 'low'].map(p => <option key={p} value={p}>{kx('ak.rq.p.', p)}</option>)}</Select></Field>
            <div className="md:col-span-3"><Checkbox label={k('ak.rq.assign.me')} checked={me} onChange={e => setMe(e.target.checked)} data-testid="ak-rq-me" /></div>
            {errors.assign && <p className="text-sm text-[var(--color-error-700)] md:col-span-3" role="alert" data-testid="ak-rq-assign-error">{errors.assign}</p>}
            {done === 'assign' && <p className="text-sm text-[var(--color-success-700)] md:col-span-3" role="status" data-testid="ak-rq-assign-saved">{k('ak.rq.assign.saved')}</p>}
            <div><Button type="submit" variant="secondary" loading={busy === 'assign'} data-testid="ak-rq-assign-save">{k('ak.rq.assign.save')}</Button></div>
          </form>
        )}
      </CardContent></Card>
      <Card><CardContent className="space-y-3">
        <h3 className={sectionTitle}>{k('ak.rq.comment.title')} ({notes.comments.length})</h3>
        {notes.comments.length === 0 ? <p className={muted} data-testid="ak-rq-comments-empty">{k('ak.rq.comment.none')}</p> : (
          <ul className="space-y-2" data-testid="ak-rq-comments">{notes.comments.map(c => (
            <li key={c.id} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="ak-rq-comment">
              <p className="whitespace-pre-wrap break-words text-[var(--color-fg-primary)]">{c.comment}</p>
              {c.evidenceRef && <p className="mt-1 break-words text-xs text-[var(--color-fg-secondary)]">{k('ak.rq.comment.evidence')}: {c.evidenceRef}</p>}
              <p className="mt-1 break-all text-xs text-[var(--color-fg-tertiary)]">{when(c.at)} · {c.actorId}</p>
            </li>
          ))}</ul>
        )}
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void add(); }} noValidate data-testid="ak-rq-comment-form">
          <Field label={k('ak.rq.comment')} error={errors.comment}><Textarea rows={2} value={comment} maxLength={2000} onChange={e => setComment(e.target.value)} data-testid="ak-rq-comment-text" /></Field>
          <Field label={k('ak.rq.comment.evidence')} hint={k('ak.rq.comment.evidence.hint')} error={errors.evidence}><Input value={evidence} maxLength={300} onChange={e => setEvidence(e.target.value)} data-testid="ak-rq-comment-evidence" /></Field>
          {done === 'comment' && <p className="text-sm text-[var(--color-success-700)]" role="status" data-testid="ak-rq-comment-added">{k('ak.rq.comment.added')}</p>}
          <Button type="submit" variant="secondary" loading={busy === 'comment'} data-testid="ak-rq-comment-add">{k('ak.rq.comment.add')}</Button>
        </form>
      </CardContent></Card>
    </section>
  );
}

// ── UAT execution, counted from what people recorded ─────────────────────────────
export function UatSummary() {
  const ak = useAk();
  const { k } = ak;
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => { let on = true; knowledgeApi.uatSummary(ak.token).then(v => { if (on) setS(v); }).catch(() => undefined); return () => { on = false; }; }, [ak.token]);
  if (!s) return null;
  const cols: Array<[keyof Summary['totals'], string]> = [['scenarios', k('ak.rq.uat.scenarios')], ['notTested', k('ak.rq.uat.notTested')], ['passed', k('ak.rq.uat.passed')], ['failed', k('ak.rq.uat.failed')], ['blocked', k('ak.rq.uat.blocked')], ['retestRequired', k('ak.rq.uat.retest')], ['evidenceProvided', k('ak.rq.uat.evidence')]];
  const defects = [...new Set(s.sets.flatMap(x => x.defectReferences))];
  return (
    <Card data-testid="ak-uat"><CardContent className="space-y-3">
      <h3 className={sectionTitle}>{k('ak.rq.uat.title')}</h3><p className={muted}>{k('ak.rq.uat.note')}</p>
      {/* Stacked on a phone, a table from medium screens: no sideways scrolling at 360px. */}
      <ul className="space-y-2 md:hidden" data-testid="ak-uat-cards">{s.sets.map(x => (
        <li key={x.type} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3"><p className="text-sm font-semibold text-[var(--color-fg-primary)]">{x.name}</p>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">{cols.map(([key, label]) => <div key={key} className="flex justify-between gap-2"><dt className="text-[var(--color-fg-tertiary)]">{label}</dt><dd className="font-medium">{x[key]}</dd></div>)}</dl></li>
      ))}</ul>
      <div className="hidden md:block">
        <Table aria-label={k('ak.rq.uat.title')}><THead><Tr><Th>{k('ak.rq.uat.set')}</Th>{cols.map(([key, label]) => <Th key={key}>{label}</Th>)}</Tr></THead>
          <TBody>{s.sets.map(x => <Tr key={x.type} data-testid="ak-uat-row" data-type={x.type} data-not-tested={x.notTested}><Th scope="row">{x.name}</Th>{cols.map(([key]) => <Td key={key}>{x[key]}</Td>)}</Tr>)}
            <Tr data-testid="ak-uat-total"><Th scope="row">{k('ak.rq.uat.total')}</Th>{cols.map(([key]) => <Td key={key} className="font-semibold">{s.totals[key]}</Td>)}</Tr></TBody></Table>
      </div>
      <p className={muted} data-testid="ak-uat-defects">{k('ak.rq.uat.defects')}: {defects.join(', ') || k('ak.none')}</p>
    </CardContent></Card>
  );
}

/** What UAT testers reported, in their own words. Reading only: a defect is fixed in code or knowledge, not closed here. */
export function UatDefects() {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [rows, setRows] = useState<UatDefect[] | null>(null);
  useEffect(() => { let on = true; knowledgeApi.uatDefects(ak.token).then(v => { if (on) setRows(v.defects); }).catch(() => undefined); return () => { on = false; }; }, [ak.token]);
  if (!rows) return null;
  return (
    <Card data-testid="ak-ud" data-count={rows.length}><CardContent className="space-y-3">
      <h3 className={sectionTitle}>{k('ak.ud.title')}</h3><p className={muted}>{k('ak.ud.note')}</p>
      {rows.length === 0 ? <p className={muted}>{k('ak.ud.none')}</p> : <ul className="space-y-2">{rows.map(d => (
        <li key={d.reference} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="ak-ud-row" data-reference={d.reference}>
          <p className="font-semibold text-[var(--color-fg-primary)]">{d.reference} · {kx('ak.ts.sev.', d.severity, d.severity)}{d.scenarioId ? ` · ${d.scenarioId}` : ''}</p>
          <p className="break-words text-[var(--color-fg-secondary)]">{d.summary}</p>
          {d.actual && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--color-fg-tertiary)]">{k('ak.ts.d.actual')}: {d.actual}</p>}
          <p className="text-xs text-[var(--color-fg-tertiary)]">{when(d.at)} · {d.reportedBy}</p>
        </li>))}</ul>}
    </CardContent></Card>
  );
}

// ── Kiswahili wording: seven states, kept apart ───────────────────────────────────
const STATE_TONE: Record<DraftState, Tone> = { missing: 'gray', ai_generated_draft: 'warning', human_edited_draft: 'info', awaiting_native_review: 'warning', changes_requested: 'danger', native_approved: 'success', published: 'success' };

function DraftCard({ entry, permissions, onChanged }: { entry: DraftEntry; permissions: Perm[]; onChanged: () => void }) {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(''); const [basedOn, setBasedOn] = useState('written'); const [name, setName] = useState('');
  const [reviewer, setReviewer] = useState(''); const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ text?: string; name?: string; reviewer?: string; note?: string; form?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [events, setEvents] = useState<DraftEvent[] | null>(null);
  const mayEdit = has(permissions, 'knowledge_translate', 'knowledge_author');
  const mayReview = has(permissions, 'knowledge_translation_review');
  const start = () => { setText(entry.workingText ?? ''); setBasedOn(entry.editedBy ? 'written' : entry.existingDraft ? 'existing_draft' : entry.aiDraft?.current ? 'ai_draft' : 'written'); setErrors({}); setEditing(true); };
  const fail = (e: unknown) => {
    const code = refusal(e).code; const msg = errorText(ak, e);
    setErrors(code === 'editedBy_required' ? { name: msg } : ['text_required', 'placeholders_changed'].includes(code) ? { text: msg } : ['reviewedBy_required', 'reviewer_must_differ_from_writer'].includes(code) ? { reviewer: msg } : code === 'note_required' ? { note: msg } : { form: msg });
  };
  const save = async () => {
    setErrors({});
    if (!text.trim()) { setErrors({ text: k('ak.err.text_required') }); return; }
    if (name.trim().length < 2) { setErrors({ name: k('ak.err.editedBy_required') }); return; }
    const p = placeholderProblems(entry.english, text);
    if (p.missing.length || p.extra.length) { setErrors({ text: `${k('ak.err.placeholders_changed')} ${entry.placeholders.join(' ')}` }); return; }
    setBusy('save');
    try { await knowledgeApi.editDraft(ak.token, entry.key, { text, editedBy: name.trim(), basedOn }); setEditing(false); onChanged(); } catch (e) { fail(e); } finally { setBusy(null); }
  };
  const submit = async () => { setErrors({}); setBusy('submit'); try { await knowledgeApi.submitDraft(ak.token, entry.key); onChanged(); } catch (e) { fail(e); } finally { setBusy(null); } };
  const review = async (decision: 'approve' | 'request_changes') => {
    setErrors({});
    if (reviewer.trim().length < 2) { setErrors({ reviewer: k('ak.err.reviewedBy_required') }); return; }
    if (decision === 'request_changes' && note.trim().length < 3) { setErrors({ note: k('ak.err.note_required') }); return; }
    setBusy(decision);
    try { await knowledgeApi.reviewDraft(ak.token, entry.key, { decision, reviewedBy: reviewer.trim(), ...(note.trim() ? { note: note.trim() } : {}) }); setNote(''); onChanged(); } catch (e) { fail(e); } finally { setBusy(null); }
  };
  const history = async () => { try { setEvents((await knowledgeApi.translationHistory(ak.token, entry.key)).events); } catch { setEvents([]); } };
  const block = (label: string, body: string, testId: string, lang?: string) => (
    <div data-testid={testId}><p className="text-xs font-semibold text-[var(--color-fg-tertiary)]">{label}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-[var(--color-fg-primary)]" lang={lang}>{body}</p></div>
  );
  // A person's text exists once someone has edited; only that can be submitted or reviewed.
  const written = Boolean(entry.editedBy);
  return (
    <li className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-4" data-testid="ak-kd-entry" data-key={entry.key} data-state={entry.state}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 break-all text-xs font-semibold text-[var(--color-fg-tertiary)]">{entry.key} · {entry.priority}</p>
        <span data-testid="ak-kd-state" data-state={entry.state}><Badge tone={STATE_TONE[entry.state]} dot>{kx('ak.kd.st.', entry.state)}</Badge></span>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {block(k('ak.kd.english'), entry.english, 'ak-kd-english', 'en')}
        <div className="space-y-3">
          {entry.existingDraft && block(k('ak.kd.existing'), entry.existingDraft, 'ak-kd-existing', 'sw')}
          {entry.aiDraft && block(entry.existingDraft ? k('ak.kd.ai.alt') : k('ak.kd.ai'), entry.aiDraft.text, 'ak-kd-ai', 'sw')}
          {written && entry.workingText && block(`${k('ak.kd.working')} · ${k('ak.kd.by')} ${entry.editedBy}`, entry.workingText, 'ak-kd-working', 'sw')}
        </div>
      </div>
      {entry.placeholders.length > 0 && <p className="mt-2 break-words text-xs text-[var(--color-fg-secondary)]" data-testid="ak-kd-placeholders">{k('ak.kd.keep')}: {entry.placeholders.join(' ')}</p>}
      {entry.sourceChanged && <p className="mt-2 text-xs font-semibold text-[var(--color-error-700)]" data-testid="ak-kd-source-changed">{k('ak.kd.sourceChanged')}</p>}
      {entry.terminologyNotes.length > 0 && <p className="mt-2 break-words text-xs text-[var(--color-accent-700)]" data-testid="ak-kd-terms">{k('ak.kd.terms')}: {entry.terminologyNotes.join('; ')}</p>}
      {entry.reviewNote && <p className="mt-2 break-words text-sm text-[var(--color-fg-secondary)]" data-testid="ak-kd-review-note">{k('ak.kd.reviewedBy')} {entry.reviewedBy}: {entry.reviewNote}</p>}
      {errors.form && <p className="mt-2 text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-kd-error">{errors.form}</p>}

      {editing ? (
        <form className="mt-3 space-y-3" onSubmit={e => { e.preventDefault(); void save(); }} noValidate data-testid="ak-kd-form">
          <div className="flex flex-wrap gap-2">
            {entry.aiDraft && <Button type="button" size="sm" variant="secondary" onClick={() => { setText(entry.aiDraft!.text); setBasedOn('ai_draft'); }} data-testid="ak-kd-use-ai">{k('ak.kd.useAi')}</Button>}
            {entry.existingDraft && <Button type="button" size="sm" variant="secondary" onClick={() => { setText(entry.existingDraft!); setBasedOn('existing_draft'); }} data-testid="ak-kd-use-existing">{k('ak.kd.useExisting')}</Button>}
          </div>
          <Field label={k('ak.kd.text')} error={errors.text}><Textarea rows={Math.min(10, Math.max(3, entry.english.split('\n').length + 1))} value={text} lang="sw" maxLength={6000} onChange={e => setText(e.target.value)} data-testid="ak-kd-text" /></Field>
          <Field label={k('ak.kd.name')} error={errors.name}><Input value={name} maxLength={120} onChange={e => setName(e.target.value)} data-testid="ak-kd-name" /></Field>
          <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy === 'save'} data-testid="ak-kd-save">{k('ak.kd.save')}</Button><Button type="button" variant="ghost" onClick={() => setEditing(false)} data-testid="ak-kd-cancel">{k('ak.kd.cancel')}</Button></div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {mayEdit && entry.state !== 'native_approved' && <Button type="button" size="sm" onClick={start} data-testid="ak-kd-edit">{k('ak.kd.edit')}</Button>}
          {mayEdit && entry.state === 'human_edited_draft' && <Button type="button" size="sm" variant="secondary" loading={busy === 'submit'} onClick={() => void submit()} data-testid="ak-kd-submit">{k('ak.kd.submit')}</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={() => (events ? setEvents(null) : void history())} aria-expanded={events !== null} data-testid="ak-kd-history-toggle">{k('ak.kd.history')}</Button>
        </div>
      )}
      {mayReview && written && entry.state === 'awaiting_native_review' && (
        <div className="mt-3 space-y-3 rounded-[var(--radius-md)] bg-[var(--color-brand-25)] p-3" data-testid="ak-kd-review">
          <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.kd.review')}</h4><p className={muted}>{k('ak.kd.review.note')}</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label={k('ak.kd.reviewer')} error={errors.reviewer}><Input value={reviewer} maxLength={120} onChange={e => setReviewer(e.target.value)} data-testid="ak-kd-reviewer" /></Field>
            <Field label={k('ak.kd.note')} error={errors.note}><Input value={note} maxLength={1000} onChange={e => setNote(e.target.value)} data-testid="ak-kd-note" /></Field>
          </div>
          <div className="flex flex-wrap gap-2"><Button type="button" size="sm" loading={busy === 'approve'} onClick={() => void review('approve')} data-testid="ak-kd-approve">{k('ak.kd.approve')}</Button>
            <Button type="button" size="sm" variant="secondary" loading={busy === 'request_changes'} onClick={() => void review('request_changes')} data-testid="ak-kd-request">{k('ak.kd.request')}</Button></div>
        </div>
      )}
      {events !== null && (
        <ul className="mt-3 space-y-1 text-sm" data-testid="ak-kd-history">
          {events.length === 0 ? <li className={muted}>{k('ak.kd.history.none')}</li> : events.map(ev => <li key={ev.id} className="break-words text-[var(--color-fg-secondary)]" data-testid="ak-kd-event" data-action={ev.action}>{when(ev.at)} · {kx('ak.kd.ev.', ev.action, ev.action)} · {ev.actorName}{ev.note ? ` · ${ev.note}` : ''}</li>)}
        </ul>
      )}
    </li>
  );
}

export function KiswahiliDrafts({ permissions }: { permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [data, setData] = useState<TranslationDrafts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState(''); const [priority, setPriority] = useState(''); const [search, setSearch] = useState(''); const [q, setQ] = useState('');
  const [shown, setShown] = useState(10);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.translationDrafts(ak.token, { state, priority, q })); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, state, priority, q]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <SkeletonCard lines={5} />;
  return (
    <section className="space-y-4" data-testid="ak-kd">
      <div><h3 className={sectionTitle}>{k('ak.kd.title')}</h3><p className={muted}>{k('ak.kd.sub')}</p></div>
      <ul className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7" data-testid="ak-kd-counts">
        {data.states.map(s => (
          <li key={s}><button type="button" onClick={() => { setState(state === s ? '' : s); setShown(10); }} aria-pressed={state === s} data-testid="ak-kd-count" data-state={s} data-count={data.counts[s]}
            className={`min-h-11 w-full rounded-[var(--radius-md)] border p-2 text-left ${state === s ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-50)]' : 'border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)]'}`}>
            <span className="block text-lg font-semibold text-[var(--color-fg-primary)]">{data.counts[s]}</span><span className="block text-xs text-[var(--color-fg-secondary)]">{kx('ak.kd.st.', s)}</span>
          </button></li>
        ))}
      </ul>
      {!has(permissions, 'knowledge_translate', 'knowledge_author') && <p className={muted} data-testid="ak-kd-cannot">{k('ak.kd.cannotEdit')}</p>}
      <Filters testId="ak-kd-filters">
        <form className="grid grid-cols-1 gap-3 md:grid-cols-3" onSubmit={e => { e.preventDefault(); setQ(search.trim()); setShown(10); }}>
          <Field label={k('ak.kd.state')}><Select value={state} onChange={e => { setState(e.target.value); setShown(10); }} data-testid="ak-kd-f-state"><option value="">{k('ak.kd.all')}</option>{data.states.map(s => <option key={s} value={s}>{kx('ak.kd.st.', s)}</option>)}</Select></Field>
          <Field label={k('ak.kd.priority')}><Select value={priority} onChange={e => { setPriority(e.target.value); setShown(10); }} data-testid="ak-kd-f-priority"><option value="">{k('ak.kd.all')}</option><option value="P1">P1</option><option value="P2">P2</option></Select></Field>
          <Field label={k('ak.kd.search')}><Input value={search} onChange={e => setSearch(e.target.value)} onBlur={() => setQ(search.trim())} data-testid="ak-kd-f-q" /></Field>
        </form>
      </Filters>
      {data.entries.length === 0 ? <EmptyState title={k('ak.kd.none')} /> : (
        <>
          <ul className="space-y-3" data-testid="ak-kd-list">{data.entries.slice(0, shown).map(e => <DraftCard key={`${e.key}:${e.state}:${e.editedAt ?? ''}`} entry={e} permissions={permissions} onChanged={() => void load()} />)}</ul>
          <p className={muted} data-testid="ak-kd-shown">{Math.min(shown, data.entries.length)} / {data.entries.length} {k('ak.kd.shown')}</p>
          {shown < data.entries.length && <Button type="button" variant="secondary" onClick={() => setShown(n => n + 20)} data-testid="ak-kd-more">{k('ak.kd.more')}</Button>}
        </>
      )}
      <Alert tone="info"><span data-testid="ak-kd-note">{k('ak.kd.review.note')}</span></Alert>
    </section>
  );
}
