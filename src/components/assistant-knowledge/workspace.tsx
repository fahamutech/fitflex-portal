'use client';
// Flexi · AI Assistant Management (AI-2E): the review workspace. One list of everything that waits for a person
// (business decisions, wording, translation, gym and internal UAT scenarios), each openable to see the question, the
// proposed answer, the evidence, the articles that depend on it and what a decision would unblock.
// Recording a decision stores who, when and why on the server. It approves no article and publishes nothing; the
// server refuses anyone without the permission the item needs, whatever this screen shows.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, Field, FormSection, Input, Select, SkeletonCard, Table, TBody, Td, Textarea, Th, THead, Tr } from '@/components/shared';
import { knowledgeApi, LanguageResource as Resource, Perm, QueueItem, refusal, ReviewDetail, ReviewList, ReviewQueue, ReviewState, TranslationStatus, UatDetails } from '@/lib/assistant-knowledge';
import { Filters, ItemNotes, UatDefects, UatSummary } from './queue';
import { errorText, has, muted, Query, sectionTitle, Tone, useAk } from './common';

const STATE_TONE: Record<ReviewState, Tone> = { pending: 'gray', approve: 'success', amend: 'success', hold: 'warning', pass: 'success', fail: 'danger', blocked: 'warning', retest_required: 'warning' };
const STATES: ReviewState[] = ['pending', 'approve', 'amend', 'hold', 'pass', 'fail', 'blocked', 'retest_required'];
const UAT = ['pass', 'fail', 'blocked', 'retest_required'];
const GROUPS = ['business', 'wording', 'translation', 'uat'] as const;

function StateTag({ state, stale }: { state: ReviewState; stale?: boolean }) {
  const { k, kx } = useAk();
  return <span data-testid="ak-wk-state" data-state={state}><Badge tone={stale ? 'warning' : STATE_TONE[state]} dot>{kx('ak.wk.st.', state)}</Badge>{stale && <span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]">{k('ak.wk.stale')}</span>}</span>;
}
const List = ({ items }: { items: string[] }) => <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--color-fg-secondary)]">{items.map((x, i) => <li key={i} className="break-words">{x}</li>)}</ul>;
const Block = ({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) => (
  <div data-testid={testId}><h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{title}</h3><div className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--color-fg-secondary)]">{children}</div></div>
);

function Detail({ id, permissions, onBack }: { id: string; permissions: Perm[]; onBack: () => void }) {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [data, setData] = useState<ReviewDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState('');
  const [reason, setReason] = useState('');
  const [amendment, setAmendment] = useState('');
  const [d, setD] = useState<UatDetails>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.reviewItem(ak.token, id)); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, id]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <SkeletonCard lines={6} />;
  const { item } = data;
  const uat = item.decisions.includes('pass');
  const may = has(permissions, item.needs);
  const save = async () => {
    setFormError(null); setSaved(false); setMissing([]);
    if (!decision) { setFormError(uat ? k('ak.wk.result.choose') : k('ak.wk.needDecision')); return; }
    if (reason.trim().length < 3) { setFormError(k('ak.wk.needReason')); return; }
    if (decision === 'amend' && amendment.trim().length < 3) { setFormError(k('ak.wk.needAmendment')); return; }
    setBusy(true);
    try {
      await knowledgeApi.decide(ak.token, id, { decision, reason: reason.trim(), ...(decision === 'amend' ? { amendment: amendment.trim() } : {}), ...(uat ? { details: d } : {}) });
      setSaved(true); setDecision(''); setReason(''); setAmendment(''); setD({});
      await load();
    } catch (e) {
      const r = refusal(e);
      // The server names the fields still needed; they are shown in words, never as field names.
      const missing = Array.isArray(r.body.missing) ? (r.body.missing as unknown[]).map(f => kx('ak.wk.f.', String(f), '')).filter(Boolean) : [];
      setMissing(Array.isArray(r.body.missing) ? (r.body.missing as unknown[]).map(String) : []);
      setFormError(missing.length ? `${k('ak.wk.missing')} ${missing.join(', ')}.` : errorText(ak, e));
    } finally { setBusy(false); }
  };
  const field = (key: keyof UatDetails, label: AkLabel, extra: { type?: string; hint?: string; testId: string }) => (
    <Field label={k(label)} hint={extra.hint} error={missing.includes(key) ? `${k('ak.wk.missing')} ${kx('ak.wk.f.', key)}` : undefined}><Input type={extra.type ?? 'text'} value={d[key] ?? ''} maxLength={500} onChange={e => setD(v => ({ ...v, [key]: e.target.value }))} data-testid={extra.testId} /></Field>
  );
  return (
    <div className="space-y-5" data-testid="ak-wk-detail" data-item={item.id}>
      <Button type="button" variant="ghost" size="sm" onClick={onBack} data-testid="ak-wk-back">← {k('ak.wk.back')}</Button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-semibold text-[var(--color-fg-tertiary)]">{item.id} · {item.reviewClass}</p><h2 className="text-lg font-semibold text-[var(--color-fg-primary)]">{item.title}</h2><p className={muted}>{k('ak.wk.owner')}: {item.owner}</p></div>
        <StateTag state={data.state} stale={data.decidedOnCurrentWording === false} />
      </div>
      <Alert tone="info"><span data-testid="ak-wk-effect">{data.effect}</span></Alert>
      <Card><CardContent className="space-y-4">
        <Block title={k('ak.wk.question')} testId="ak-wk-question">{item.question}</Block>
        {item.decisionsRequired && item.decisionsRequired.length > 0 && <div><h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.wk.required')}</h3><div className="mt-1"><List items={item.decisionsRequired} /></div></div>}
        {item.ask && <Block title={k('ak.wk.ask')}><span lang="en">{item.ask}</span>{item.persona ? ` · ${k('ak.wk.persona')}: ${item.persona}` : ''}{item.language ? ` · ${k('ak.wk.lang')}: ${item.language}` : ''}</Block>}
        {item.preconditions && <Block title={k('ak.wk.pre')}>{item.preconditions}</Block>}
        {item.steps && <Block title={k('ak.wk.steps')}>{item.steps}</Block>}
        {item.turns && item.turns.length > 0 && <div data-testid="ak-wk-turns"><h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.rq.uat.turns')}</h3><ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-[var(--color-fg-secondary)]">{item.turns.map((t, i) => <li key={i} className="break-words">{t}</li>)}</ol></div>}
        {item.expected && <Block title={k('ak.wk.expected')} testId="ak-wk-expected">{item.expected}</Block>}
        {item.evidenceRequired && <Block title={k('ak.wk.evidenceRequired')}>{item.evidenceRequired}</Block>}
        <Block title={uat ? k('ak.wk.col.state') : k('ak.wk.proposed')} testId="ak-wk-proposed">{item.proposedAnswer}</Block>
        {item.proposedWording && <Block title={k('ak.wk.wording')}>{item.proposedWording}</Block>}
        <Block title={k('ak.wk.ifNot')}>{item.ifNotApproved}</Block>
        {item.evidence.length > 0 && <div data-testid="ak-wk-evidence"><h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.wk.evidence')}</h3><div className="mt-1"><List items={item.evidence} /></div></div>}
        {item.plannedArticles && item.plannedArticles.length > 0 && <Block title={k('ak.wk.planned')}>{item.plannedArticles.join(', ')}</Block>}
      </CardContent></Card>

      <section className="space-y-3" data-testid="ak-wk-articles">
        <h3 className={sectionTitle}>{k('ak.wk.articles')} ({data.articles.length})</h3>
        {data.articles.length === 0 ? <p className={muted}>{k('ak.wk.articles.none')}</p> : data.articles.map(a => (
          <details key={a.articleKey} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-3" data-testid="ak-wk-article">
            <summary className="cursor-pointer text-sm font-semibold text-[var(--color-fg-primary)]">{a.title} <span className="font-normal text-[var(--color-fg-tertiary)]">· {a.articleKey} · {a.sensitivity}</span></summary>
            <div className="mt-3 space-y-3">
              <Block title={k('ak.wk.art.question')}>{a.question}</Block>
              <Block title={k('ak.wk.art.answer')}>{a.answer}</Block>
              <Block title={k('ak.wk.art.waits')}>{a.waitsFor.join(', ') || k('ak.none')}</Block>
              {a.openPoints.length > 0 && <div><h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.wk.art.open')}</h3><div className="mt-1"><List items={a.openPoints} /></div></div>}
            </div>
          </details>
        ))}
      </section>
      {data.wouldUnblock.length > 0 && (
        <section className="space-y-2" data-testid="ak-wk-unblock">
          <h3 className={sectionTitle}>{k('ak.wk.unblock')}</h3><p className={muted}>{k('ak.wk.unblock.note')}</p>
          <Table aria-label={k('ak.wk.unblock')}><THead><Tr><Th>{k('ak.wk.col.articles')}</Th><Th>{k('ak.wk.unblock')}</Th></Tr></THead>
            <TBody>{data.wouldUnblock.map(u => <Tr key={u.articleKey} data-testid="ak-wk-unblock-row" data-waits={u.stillWaitsFor.join(',')}><Td>{u.title}<span className="block text-xs text-[var(--color-fg-tertiary)]">{u.articleKey}</span></Td><Td>{u.then}</Td></Tr>)}</TBody></Table>
        </section>
      )}

      <FormSection title={uat ? k('ak.wk.record.uat') : k('ak.wk.record')}>
        {!may ? <p className={muted} data-testid="ak-wk-cannot">{k('ak.wk.cannot')} {kx('ak.scope.', item.needs)}</p> : (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); void save(); }} noValidate data-testid="ak-wk-form">
            <Field label={uat ? k('ak.wk.result') : k('ak.wk.decision')}>
              <Select value={decision} onChange={e => setDecision(e.target.value)} data-testid="ak-wk-decision"><option value="">{uat ? k('ak.wk.result.choose') : '—'}</option>{item.decisions.map(x => <option key={x} value={x}>{kx('ak.wk.d.', x)}</option>)}</Select>
            </Field>
            {decision === 'amend' && <Field label={k('ak.wk.amendment')}><Textarea rows={3} value={amendment} maxLength={4000} onChange={e => setAmendment(e.target.value)} data-testid="ak-wk-amendment" /></Field>}
            {uat && UAT.includes(decision) && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="ak-wk-uat">
                {field('environment', 'ak.wk.u.environment', { testId: 'ak-wk-u-environment' })}
                {item.type === 'gym_verification' && field('gym', 'ak.wk.u.gym', { testId: 'ak-wk-u-gym' })}
                {field('persona', 'ak.wk.u.persona', { testId: 'ak-wk-u-persona' })}
                {field('tester', 'ak.wk.u.tester', { testId: 'ak-wk-u-tester' })}
                {field('performedOn', 'ak.wk.u.date', { type: 'date', testId: 'ak-wk-u-date' })}
                {field('defectReference', 'ak.wk.u.defect', { hint: k('ak.wk.u.defect.hint'), testId: 'ak-wk-u-defect' })}
                <div className="md:col-span-2"><Field label={k('ak.wk.u.actual')} error={missing.includes('actualResult') ? `${k('ak.wk.missing')} ${k('ak.wk.f.actualResult')}` : undefined}><Textarea rows={2} value={d.actualResult ?? ''} maxLength={500} onChange={e => setD(v => ({ ...v, actualResult: e.target.value }))} data-testid="ak-wk-u-actual" /></Field></div>
                <div className="md:col-span-2">{field('evidence', 'ak.wk.u.evidence', { testId: 'ak-wk-u-evidence' })}</div>
              </div>
            )}
            <Field label={k('ak.wk.reason')} hint={k('ak.wk.reason.hint')}><Textarea rows={2} value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} data-testid="ak-wk-reason" /></Field>
            {formError && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-wk-form-error">{formError}</p>}
            {saved && <p className="text-sm text-[var(--color-success-700)]" role="status" data-testid="ak-wk-saved">{k('ak.wk.saved')}</p>}
            <Button type="submit" loading={busy} data-testid="ak-wk-save">{k('ak.wk.save')}</Button>
          </form>
        )}
      </FormSection>

      <ItemNotes id={id} permissions={permissions} />

      <section className="space-y-2" data-testid="ak-wk-history">
        <h3 className={sectionTitle}>{k('ak.wk.history')}</h3>
        {data.history.length === 0 ? <p className={muted} data-testid="ak-wk-history-empty">{uat ? k('ak.wk.notCarriedOut') : k('ak.wk.history.none')}</p> : (
          <Table aria-label={k('ak.wk.history')}><THead><Tr><Th>{k('ak.wk.h.when')}</Th><Th>{k('ak.wk.h.who')}</Th><Th>{k('ak.wk.h.what')}</Th><Th>{k('ak.wk.h.reason')}</Th></Tr></THead>
            <TBody>{data.history.map(h => (
              <Tr key={h.id} data-testid="ak-wk-history-row" data-decision={h.decision}>
                <Td className="whitespace-nowrap">{when(h.at)}</Td><Td className="break-all">{h.actorId}</Td>
                <Td>{kx('ak.wk.d.', h.decision)}{!h.onCurrentWording && <span className="block text-xs text-[var(--color-fg-tertiary)]">{k('ak.wk.stale')}</span>}</Td>
                <Td className="max-w-[28rem] whitespace-pre-wrap break-words">{h.reason}{h.amendment ? `\n${k('ak.wk.amendment')}: ${h.amendment}` : ''}
                  {h.details ? `\n${[h.details.tester, h.details.performedOn, h.details.gym, h.details.environment, h.details.actualResult, h.details.evidence, h.details.defectReference].filter(Boolean).join(' · ')}` : ''}</Td>
              </Tr>
            ))}</TBody></Table>
        )}
      </section>
    </div>
  );
}
type AkLabel = Parameters<ReturnType<typeof useAk>['k']>[0];

export function Decisions({ q, permissions }: { q: Query; permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [data, setData] = useState<ReviewList | null>(null);
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const type = q.get('type'); const state = q.get('state'); const articleKey = q.get('for'); const item = q.get('item');
  const group = q.get('group'); const mine = q.get('mine') === '1'; const overdue = q.get('overdue') === '1';
  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, rq] = await Promise.all([knowledgeApi.reviewItems(ak.token, { type, state, articleKey }), knowledgeApi.reviewQueue(ak.token)]);
      setData(list); setQueue(rq);
    } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, type, state, articleKey, item]);
  useEffect(() => { void load(); }, [load]);
  if (item) return <Detail key={item} id={item} permissions={permissions} onBack={() => q.set({ item: null })} />;
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data || !queue) return <SkeletonCard lines={6} />;
  // The list the filters give, in the queue's order (overdue first, then priority), with reviewer and dates.
  const wanted = new Set(data.items.map(i => i.id));
  const items: QueueItem[] = queue.items.filter(i => wanted.has(i.id) && (!group || i.group === group) && (!mine || (i.assignedToMe && i.open)) && (!overdue || i.overdue));
  const chip = (on: boolean) => `min-h-11 rounded-full border px-4 text-sm font-medium ${on ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-600)] text-white' : 'border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)]'}`;
  return (
    <div className="space-y-5" data-testid="ak-wk">
      <Alert tone="info"><span data-testid="ak-wk-intro">{k('ak.wk.intro')}</span></Alert>
      <div className="flex flex-wrap gap-2" role="group" aria-label={k('ak.rq.groups')} data-testid="ak-rq-groups">
        <button type="button" className={chip(!group)} aria-pressed={!group} onClick={() => q.set({ group: null, type: null })} data-testid="ak-rq-group" data-group="all">{k('ak.rq.g.all')}</button>
        {GROUPS.map(g => { const c = queue.groups.find(x => x.key === g); return (
          <button key={g} type="button" className={chip(group === g)} aria-pressed={group === g} onClick={() => q.set({ group: group === g ? null : g, type: null })} data-testid="ak-rq-group" data-group={g} data-open={c?.open ?? 0}>{kx('ak.rq.g.', g)} · {c?.open ?? 0} {k('ak.rq.open')}</button>
        ); })}
      </div>
      <div className="flex flex-wrap gap-2" data-testid="ak-rq-quick">
        <button type="button" className={chip(mine)} aria-pressed={mine} onClick={() => q.set({ mine: mine ? null : '1' })} data-testid="ak-rq-mine" data-count={queue.myPending}>{k('ak.rq.mine')} · {queue.myPending}</button>
        <button type="button" className={chip(overdue)} aria-pressed={overdue} onClick={() => q.set({ overdue: overdue ? null : '1' })} data-testid="ak-rq-overdue" data-count={queue.overdue}>{k('ak.rq.overdue')} · {queue.overdue}</button>
        <p className="self-center text-sm text-[var(--color-fg-tertiary)]" data-testid="ak-rq-unassigned">{k('ak.rq.unassigned')}: {queue.unassigned}</p>
      </div>
      {group === 'uat' && <><UatSummary /><UatDefects /></>}
      <p className={muted} data-testid="ak-wk-waiting">{k('ak.wk.waiting')}: {data.articles.waitingForADecision} {k('ak.wk.of')} {data.articles.drafts}</p>
      <Filters testId="ak-wk-filters">
        <div className="space-y-3">
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="ak-wk-types">
            {data.types.map(t => (
              <li key={t.key}><button type="button" onClick={() => q.set({ type: type === t.key ? null : t.key })} aria-pressed={type === t.key} data-testid="ak-wk-type" data-type={t.key}
                className={`min-h-11 w-full rounded-[var(--radius-lg)] border p-3 text-left ${type === t.key ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-50)]' : 'border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)]'}`}>
                <span className="block text-sm font-semibold text-[var(--color-fg-primary)]">{t.name}</span>
                <span className="text-xs text-[var(--color-fg-tertiary)]">{t.items} · {t.pending} {k('ak.wk.pendingCount')}</span>
              </button></li>
            ))}
          </ul>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Field label={k('ak.wk.type')}><Select value={type} onChange={e => q.set({ type: e.target.value || null })} data-testid="ak-wk-f-type"><option value="">{k('ak.wk.all')}</option>{data.types.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}</Select></Field>
            <Field label={k('ak.wk.state')}><Select value={state} onChange={e => q.set({ state: e.target.value || null })} data-testid="ak-wk-f-state"><option value="">{k('ak.wk.all')}</option>{STATES.map(s => <option key={s} value={s}>{kx('ak.wk.st.', s)}</option>)}</Select></Field>
            <Field label={k('ak.wk.article')} hint={k('ak.wk.article.hint')}><Input defaultValue={articleKey} onBlur={e => q.set({ for: e.target.value.trim() || null })} onKeyDown={e => { if (e.key === 'Enter') q.set({ for: (e.target as HTMLInputElement).value.trim() || null }); }} data-testid="ak-wk-f-article" /></Field>
          </div>
        </div>
      </Filters>
      {items.length === 0 ? <EmptyState title={k('ak.wk.empty')} /> : (
        // Stacked cards at every width: nothing scrolls sideways on a phone, and the primary action is always in view.
        <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2" aria-label={k('ak.wk.table')} data-testid="ak-wk-table">
          {items.map(i => (
            <li key={i.id} className={`rounded-[var(--radius-lg)] border bg-[var(--color-bg-primary)] p-4 ${i.overdue ? 'border-[var(--color-error-300)]' : 'border-[var(--color-border-secondary)]'}`} data-testid="ak-wk-row" data-item={i.id} data-state={i.state} data-group={i.group} data-overdue={i.overdue ? 'yes' : 'no'} data-priority={i.priority}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="break-all text-xs font-semibold text-[var(--color-fg-tertiary)]">{i.id} · {kx('ak.rq.g.', i.group)}</p><h3 className="break-words text-sm font-semibold text-[var(--color-fg-primary)]">{i.title}</h3></div>
                <Button type="button" size="sm" onClick={() => q.set({ item: i.id })} data-testid="ak-wk-open" aria-label={`${k('ak.open')}: ${i.title}`}>{k('ak.open')}</Button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StateTag state={i.state} stale={i.decidedOnCurrentWording === false} />
                {i.overdue && <span data-testid="ak-rq-overdue-tag"><Badge tone="danger">{k('ak.rq.overdue.tag')}</Badge></span>}
                {i.priority !== 'normal' && <Badge tone={i.priority === 'high' ? 'warning' : 'gray'}>{k('ak.rq.priority')}: {kx('ak.rq.p.', i.priority)}</Badge>}
                {i.assignedToMe && <Badge tone="brand">{k('ak.rq.you')}</Badge>}
              </div>
              <details className="mt-2">
                <summary className="min-h-11 cursor-pointer py-2 text-sm text-[var(--color-fg-secondary)]" data-testid="ak-rq-more"><span data-testid="ak-rq-reviewer">{i.assignee ?? k('ak.rq.reviewer.none')}</span> · <span data-testid="ak-rq-target-date">{i.targetDate ?? k('ak.rq.target.none')}</span></summary>
                <dl className="grid grid-cols-1 gap-1 text-sm text-[var(--color-fg-secondary)] sm:grid-cols-2">
                  <div><dt className="inline font-medium">{k('ak.wk.col.owner')}: </dt><dd className="inline break-words">{i.owner}</dd></div>
                  {i.area && <div><dt className="inline font-medium">{k('ak.wk.col.title')}: </dt><dd className="inline">{i.area}</dd></div>}
                  <div data-testid="ak-rq-dependent" data-count={i.dependentArticleCount}>{i.dependentArticleCount || (i.plannedArticles.length ? `${i.plannedArticles.length}*` : 0)} {k('ak.rq.dependent')}</div>
                  <div data-testid="ak-rq-unblock" data-count={i.wouldUnblockCount}>{i.wouldUnblockCount} {k('ak.rq.unblock')}</div>
                  <div data-testid="ak-rq-comment-count" data-count={i.comments}>{i.comments} {k('ak.rq.comments')}</div>
                  {i.lastDecision && <div>{k('ak.wk.col.last')}: {when(i.lastDecision.at)}</div>}
                </dl>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The one count of customer-facing Kiswahili work, as every export states it. */
export function TranslationStatusPanel() {
  const ak = useAk();
  const { k } = ak;
  const [t, setT] = useState<TranslationStatus | null>(null);
  useEffect(() => { let on = true; knowledgeApi.translationStatus(ak.token).then(v => { if (on) setT(v); }).catch(() => undefined); return () => { on = false; }; }, [ak.token]);
  if (!t) return null;
  const row = (label: string, c: TranslationStatus['now'], id: string) => (
    <Tr data-testid={`ak-ts-${id}`}><Th scope="row">{label}</Th><Td>{c.entries}</Td><Td>{c.p1}</Td><Td>{c.p2}</Td><Td>{c.existingDraft}</Td><Td>{c.missing}</Td><Td data-testid={`ak-ts-${id}-approved`}>{c.approved}</Td></Tr>
  );
  return (
    <Card data-testid="ak-ts"><CardContent className="space-y-2">
      <h3 className={sectionTitle}>{k('ak.ts.title')}</h3><p className={muted}>{k('ak.ts.sub')}</p>
      <Table aria-label={k('ak.ts.table')}><THead><Tr><Th><span className="sr-only">{k('ak.ts.table')}</span></Th><Th>{k('ak.ts.entries')}</Th><Th>{k('ak.ts.p1')}</Th><Th>{k('ak.ts.p2')}</Th><Th>{k('ak.ts.draft')}</Th><Th>{k('ak.ts.missing')}</Th><Th>{k('ak.ts.approved')}</Th></Tr></THead>
        <TBody>{row(k('ak.ts.then'), t.acceptedAtAi2d4, 'then')}{row(k('ak.ts.now'), t.now, 'now')}</TBody></Table>
      <p className={muted}>{t.addedInAi2e.length} {k('ak.ts.added')}</p>
    </CardContent></Card>
  );
}

const STATUSES = ['human_supplied', 'approved', 'rejected', 'synthetic_proposed', 'engineering_baseline'];
/** A engineering resource, B AI-generated proposal, C supplied by a person, D approved by a person. */
const originOf = (e: { origin: string; status: string }) => (e.status === 'approved' ? 'approved' : e.origin);

export function LanguageResource({ q, permissions }: { q: Query; permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx } = ak;
  const status = q.get('status') || 'synthetic_proposed';
  const [data, setData] = useState<Resource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ language: 'sw', kind: 'synonym', text: '', means: '', source: '', suppliedBy: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewer, setReviewer] = useState('');
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.language(ak.token, { status })); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, status]);
  useEffect(() => { void load(); }, [load]);
  const maySupply = has(permissions, 'knowledge_author', 'knowledge_translate');
  const mayReview = has(permissions, 'knowledge_translation_review', 'knowledge_review');
  const supply = async () => {
    setMsg(null); setBusy(true);
    try { await knowledgeApi.supplyLanguage(ak.token, form); setMsg({ ok: true, text: k('ak.lg.added') }); setForm(f => ({ ...f, text: '', source: '' })); q.set({ status: 'human_supplied' }); await load(); }
    catch (e) { setMsg({ ok: false, text: errorText(ak, e) }); } finally { setBusy(false); }
  };
  const review = async (id: string, decision: 'approve' | 'reject') => {
    setMsg(null); setBusy(true);
    try { await knowledgeApi.reviewLanguage(ak.token, id, { decision, reviewedBy: reviewer.trim() }); setMsg({ ok: true, text: k('ak.lg.reviewed') }); await load(); }
    catch (e) { setMsg({ ok: false, text: errorText(ak, e) }); } finally { setBusy(false); }
  };
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <SkeletonCard lines={6} />;
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }));
  return (
    <div className="space-y-5" data-testid="ak-lg">
      <Alert tone="info"><span data-testid="ak-lg-intro">{k('ak.lg.intro')}</span></Alert>
      <TranslationStatusPanel />
      <ul className="flex flex-wrap gap-2" data-testid="ak-lg-counts">
        {STATUSES.map(s => <li key={s}><button type="button" aria-pressed={status === s} onClick={() => q.set({ status: s })} data-testid="ak-lg-status" data-status={s} data-count={data.counts[s] ?? 0}
          className={`rounded-[var(--radius-lg)] border px-3 py-2 text-left text-sm ${status === s ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-50)]' : 'border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)]'}`}>
          <span className="font-semibold text-[var(--color-fg-primary)]">{data.counts[s] ?? 0}</span> <span className="text-[var(--color-fg-secondary)]">{kx('ak.lg.s.', s)}</span></button></li>)}
      </ul>
      <FormSection title={k('ak.lg.supply')} description={k('ak.lg.supply.d')}>
        {!maySupply ? <p className={muted} data-testid="ak-lg-cannot">{k('ak.lg.cannotSupply')}</p> : (
          <form className="grid grid-cols-1 gap-3 md:grid-cols-2" onSubmit={e => { e.preventDefault(); void supply(); }} noValidate data-testid="ak-lg-form">
            <Field label={k('ak.lg.language')}><Select value={form.language} onChange={set('language')} data-testid="ak-lg-f-language">{['sw', 'en', 'mixed'].map(l => <option key={l} value={l}>{kx('ak.lg.lang.', l)}</option>)}</Select></Field>
            <Field label={k('ak.lg.f.kind')}><Select value={form.kind} onChange={set('kind')} data-testid="ak-lg-f-kind"><option value="synonym">{k('ak.lg.kind.synonym')}</option><option value="negator">{k('ak.lg.kind.negator')}</option></Select></Field>
            <Field label={k('ak.lg.f.text')}><Input value={form.text} maxLength={41} onChange={set('text')} data-testid="ak-lg-f-text" /></Field>
            {form.kind !== 'negator' && <Field label={k('ak.lg.f.means')}><Select value={form.means} onChange={set('means')} data-testid="ak-lg-f-means"><option value="">—</option>{data.meanings.map(m => <option key={m} value={m}>{m}</option>)}</Select></Field>}
            <Field label={k('ak.lg.f.source')} hint={k('ak.lg.f.source.hint')}><Input value={form.source} maxLength={300} onChange={set('source')} data-testid="ak-lg-f-source" /></Field>
            <Field label={k('ak.lg.f.by')}><Input value={form.suppliedBy} maxLength={120} onChange={set('suppliedBy')} data-testid="ak-lg-f-by" /></Field>
            <div className="md:col-span-2"><Button type="submit" loading={busy} data-testid="ak-lg-add">{k('ak.lg.add')}</Button></div>
          </form>
        )}
      </FormSection>
      {msg && <p className={`text-sm ${msg.ok ? 'text-[var(--color-success-700)]' : 'text-[var(--color-error-700)]'}`} role={msg.ok ? 'status' : 'alert'} data-testid="ak-lg-msg">{msg.text}</p>}
      {status === 'human_supplied' && mayReview && data.entries.length > 0 && <Field label={k('ak.lg.reviewer')}><Input value={reviewer} maxLength={120} onChange={e => setReviewer(e.target.value)} data-testid="ak-lg-reviewer" /></Field>}
      <p className={muted}>{k('ak.lg.showing')}: {kx('ak.lg.s.', status)} ({data.entries.length})</p>
      {/* Engineering resources, AI proposals, people's expressions and approved ones are counted apart. */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--color-fg-secondary)]" aria-label={k('ak.lg.origins')} data-testid="ak-lg-origins">
        {(['engineering', 'ai_generated', 'staff', 'approved'] as const).map(o => { const n = data.entries.filter(e => originOf(e) === o).length; return n ? <li key={o} data-testid="ak-lg-origin" data-origin={o} data-count={n}>{kx('ak.lg.o.', o)}: {n}</li> : null; })}
      </ul>
      {data.entries.length === 0 ? <p className={muted} data-testid="ak-lg-empty">{k('ak.lg.empty')}</p> : (
        <Table aria-label={k('ak.lg.table')} data-testid="ak-lg-table">
          <THead><Tr><Th>{k('ak.lg.col.text')}</Th><Th>{k('ak.lg.col.means')}</Th><Th>{k('ak.lg.language')}</Th><Th>{k('ak.lg.col.status')}</Th><Th>{k('ak.lg.col.origin')}</Th><Th>{k('ak.lg.col.who')}</Th><Th>{k('ak.lg.col.use')}</Th><Th><span className="sr-only">{k('ak.lg.review')}</span></Th></Tr></THead>
          <TBody>{data.entries.slice(0, 300).map(e => (
            <Tr key={e.id} data-testid="ak-lg-row" data-status={e.status} data-origin={originOf(e)} data-in-use={e.inUse ? 'yes' : 'no'}>
              <Td><span lang={e.language === 'sw' ? 'sw' : 'en'}>{e.text}</span></Td><Td>{e.means}</Td><Td>{kx('ak.lg.lang.', e.language, e.language)}</Td>
              <Td><Badge tone={e.status === 'approved' ? 'success' : e.status === 'synthetic_proposed' || e.status === 'human_supplied' ? 'warning' : 'gray'}>{kx('ak.lg.s.', e.status)}</Badge></Td>
              <Td className="text-xs">{kx('ak.lg.o.', originOf(e), e.origin)}</Td>
              <Td className="text-xs">{[e.suppliedBy, e.reviewedBy].filter(Boolean).join(' / ') || e.source || ''}</Td>
              <Td>{e.inUse ? k('ak.yes') : k('ak.no')}</Td>
              <Td>{e.status === 'human_supplied' && mayReview && (
                <span className="flex gap-2"><Button type="button" size="sm" disabled={busy || reviewer.trim().length < 2} onClick={() => review(e.id, 'approve')} data-testid="ak-lg-approve">{k('ak.lg.approve')}</Button>
                  <Button type="button" size="sm" variant="secondary" disabled={busy || reviewer.trim().length < 2} onClick={() => review(e.id, 'reject')} data-testid="ak-lg-reject">{k('ak.lg.reject')}</Button></span>
              )}</Td>
            </Tr>
          ))}</TBody>
        </Table>
      )}
    </div>
  );
}
