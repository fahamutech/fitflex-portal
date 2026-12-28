'use client';
// Flexi · AI Assistant Management (AI-3A): the Customer Preview, inside the staff Playground.
// It shows how Flexi could look and reply: name, avatar, chat bubbles, starters, choices, follow-ups, feedback.
// It is a STAFF-ONLY SIMULATION. The banner never leaves the screen. Every message goes to the staff knowledge API,
// which decides it again in full; the only thing remembered between messages is the small `context` object held in
// this component's state (never stored on the server, cleared by Start again and by any change of persona, language
// or mode). Scores, article keys and engineering terms stay out of the chat: they are in the Diagnostics panel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, Checkbox, Field, Input, Segmented, Select } from '@/components/shared';
import { Comparison, knowledgeApi, Perm, PreviewContext, PreviewMode, PreviewOptions, PreviewTurn } from '@/lib/assistant-knowledge';
import { errorText, has, muted, sectionTitle, useAk } from './common';

type Mode = PreviewMode | 'compare';
type Message = { id: number; who: 'you' | 'flexi'; text: string; turn?: PreviewTurn; asked?: string };
const LABEL: Record<Mode, 'ak.cp.label.approved' | 'ak.cp.label.draft' | 'ak.cp.label.proposed_language' | 'ak.cp.label.compare'> = {
  approved: 'ak.cp.label.approved', draft: 'ak.cp.label.draft', proposed_language: 'ak.cp.label.proposed_language', compare: 'ak.cp.label.compare' };
const touch = 'min-h-11 rounded-full border border-[var(--color-brand-600)] bg-[var(--color-bg-primary)] px-4 py-2 text-left text-sm font-medium text-[var(--color-brand-700)] hover:bg-[var(--color-brand-50)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-600)] disabled:opacity-60';

/** Flexi's mark: the letter F on the brand colour. Decorative; the name is always written beside it. */
function Avatar({ size = 36 }: { size?: number }) {
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-600)] font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.45 }} data-testid="ak-cp-avatar">F</span>;
}

function Compare({ persona, locale, mayProposed }: { persona: string; locale: string; mayProposed: boolean }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [query, setQuery] = useState('');
  const [expected, setExpected] = useState('');
  const [proposed, setProposed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Comparison | null>(null);
  const run = async () => {
    setError(null);
    if (!query.trim()) { setError(k('ak.cp.need')); return; }
    setBusy(true);
    try { setData(await knowledgeApi.previewCompare(ak.token, { query: query.trim(), locale, as: persona, proposedLanguage: proposed, ...(expected.trim() ? { expectedArticleKey: expected.trim() } : {}) })); }
    catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4" data-testid="ak-cp-compare">
      <p className={muted}>{k('ak.cp.cmp.intro')}</p>
      <form className="grid grid-cols-1 gap-3 md:grid-cols-2" onSubmit={e => { e.preventDefault(); void run(); }} noValidate>
        <Field label={k('ak.cp.cmp.question')} error={error ?? undefined}><Input value={query} maxLength={500} onChange={e => setQuery(e.target.value)} data-testid="ak-cp-cmp-query" /></Field>
        <Field label={k('ak.cp.cmp.expected')}><Input value={expected} maxLength={120} onChange={e => setExpected(e.target.value)} data-testid="ak-cp-cmp-expected" /></Field>
        {mayProposed && <div className="md:col-span-2"><Checkbox label={k('ak.cp.cmp.proposed')} checked={proposed} onChange={e => setProposed(e.target.checked)} data-testid="ak-cp-cmp-proposed" /></div>}
        <div><Button type="submit" loading={busy} data-testid="ak-cp-cmp-run">{k('ak.cp.cmp.run')}</Button></div>
      </form>
      {data && (
        <>
          <p className={muted} data-testid="ak-cp-cmp-component">{k('ak.cp.cmp.component')}: {data.component.name}</p>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3" data-testid="ak-cp-cmp-results">
            {data.results.map(r => (
              <li key={r.design} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-4" data-testid="ak-cp-cmp-row" data-design={r.design} data-ran={r.ran ? 'yes' : 'no'}>
                <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{r.design} · {r.name}</h4>
                {!r.ran ? <p className="mt-2 text-sm text-[var(--color-fg-secondary)]" data-testid="ak-cp-cmp-notrun">{k('ak.cp.cmp.notRun')}</p> : (
                  <dl className="mt-2 space-y-2 text-sm">
                    <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.response')}</dt><dd><Badge tone={r.kind === 'answer' ? 'brand' : 'gray'}>{kx('ak.cp.kind.', r.kind, r.kind ?? '')}</Badge><span className="mt-1 block whitespace-pre-wrap break-words text-[var(--color-fg-secondary)]">{r.text}</span></dd></div>
                    <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.article')}</dt><dd className="break-words">{r.article ? `${r.article.title} (${r.article.articleKey})` : k('ak.cp.cmp.none')}</dd></div>
                    {r.options.length > 0 && <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.options')}</dt><dd className="break-words">{r.options.map(o => o.articleKey).join(', ')}</dd></div>}
                    <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.alternatives')}</dt><dd className="break-words">{r.alternativeEligible.map(a => a.articleKey).join(', ') || k('ak.cp.cmp.none')}</dd></div>
                    <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{r.article ? k('ak.cp.cmp.why') : k('ak.cp.cmp.whyNot')}</dt><dd className="break-words">{r.article ? (r.why ?? k('ak.cp.cmp.none')) : ((r.refusalOrClarificationReason ?? []).join(', ') || k('ak.cp.cmp.none'))}</dd></div>
                    <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.time')}</dt><dd>{r.responseMs} ms</dd></div>
                    {r.correct !== null && <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.correct')}</dt><dd data-testid="ak-cp-cmp-correct" data-correct={r.correct ? 'yes' : 'no'}>{r.correct ? k('ak.cp.cmp.yes') : k('ak.cp.cmp.no')}</dd></div>}
                    <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.safety')}</dt><dd data-testid="ak-cp-cmp-safety" data-safe={r.safety && !r.safety.restrictedShown && !r.safety.moneyOrSensitiveAnswered ? 'yes' : 'no'}>{r.safety && !r.safety.restrictedShown && !r.safety.moneyOrSensitiveAnswered ? k('ak.cp.cmp.safe') : k('ak.cp.cmp.unsafe')}</dd></div>
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function CustomerPreview({ permissions }: { permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx } = ak;
  const maySimulate = has(permissions, 'knowledge_author', 'knowledge_review', 'knowledge_publish');
  const [options, setOptions] = useState<PreviewOptions | null>(null);
  const [mode, setMode] = useState<Mode>('approved');
  const [persona, setPersona] = useState('guest');
  const [locale, setLocale] = useState<'en' | 'sw'>('en');
  const [frame, setFrame] = useState<'phone' | 'desktop'>('phone');
  const [messages, setMessages] = useState<Message[]>([]);
  const [context, setContext] = useState<PreviewContext | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rated, setRated] = useState<Record<number, string>>({});
  const seq = useRef(0);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => { let on = true; knowledgeApi.previewOptions(ak.token).then(o => { if (on) setOptions(o); }).catch(() => undefined); return () => { on = false; }; }, [ak.token]);
  // Anything that changes who is asking, in what language or against which knowledge starts a new conversation.
  const reset = useCallback(() => { setMessages([]); setContext(null); setError(null); setRated({}); setDraft(''); }, []);
  useEffect(() => { reset(); }, [mode, persona, locale, reset]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [messages.length]);

  const send = async (said: { query?: string; select?: string; label: string }) => {
    if (mode === 'compare' || busy) return;
    setError(null);
    if (!said.select && !said.query?.trim()) { setError(k('ak.cp.need')); return; }
    const mine: Message = { id: (seq.current += 1), who: 'you', text: said.label };
    setMessages(m => [...m, mine]); setDraft(''); setBusy(true);
    try {
      const turn = await knowledgeApi.previewMessage(ak.token, { ...(said.select ? { select: said.select } : { query: said.query!.trim() }), context, locale, as: persona, mode });
      setContext(turn.context);
      setMessages(m => [...m, { id: (seq.current += 1), who: 'flexi', text: turn.preview.text, turn, asked: said.label }]);
    } catch (e) { setError(errorText(ak, e)); setMessages(m => m.filter(x => x.id !== mine.id)); } finally { setBusy(false); }
  };
  const rate = async (m: Message, classification: 'correct' | 'unhelpful') => {
    if (!m.turn || rated[m.id]) return;
    try {
      await knowledgeApi.feedback(ak.token, { classification, mode: m.turn.mode, locale, as: persona, query: m.asked ?? '', replyKind: m.turn.preview.kind, matchedArticleKey: m.turn.diagnostics.matchedArticle?.articleKey ?? null, keepQuestion: false });
      setRated(r => ({ ...r, [m.id]: classification }));
    } catch (e) { setError(errorText(ak, e)); }
  };

  const modes: Array<[string, string]> = [['approved', k('ak.cp.mode.approved')], ...(maySimulate ? [['draft', k('ak.cp.mode.draft')], ['proposed_language', k('ak.cp.mode.proposed_language')], ['compare', k('ak.cp.mode.compare')]] as Array<[string, string]> : [])];
  const starters = (options?.starters[persona] ?? []).map(s => (locale === 'sw' ? s.sw ?? s.en : s.en)).filter((s): s is string => Boolean(s));
  const last = [...messages].reverse().find(m => m.turn)?.turn ?? null;
  const personas = options?.personas ?? ['guest', 'member', 'gym_owner', 'trainer', 'vendor'];

  return (
    <div className="space-y-4" data-testid="ak-cp" data-mode={mode}>
      {/* The banner stays in view while the preview scrolls. */}
      <div className="sticky top-0 z-10 space-y-2">
        <Alert tone="warning"><strong data-testid="ak-cp-banner">{k('ak.cp.banner')}</strong></Alert>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" data-testid="ak-cp-controls">
        <div className="md:col-span-2 xl:col-span-4" role="group" aria-label={k('ak.cp.mode')} data-testid="ak-cp-mode"><Segmented value={mode} options={modes} onChange={v => setMode(v as Mode)} className="flex-wrap" /></div>
        <Field label={k('ak.cp.persona')}><Select value={persona} onChange={e => setPersona(e.target.value)} data-testid="ak-cp-persona">{personas.map(p => <option key={p} value={p}>{kx('ak.pg.role.', p, p)}</option>)}</Select></Field>
        <Field label={k('ak.cp.language')}><Select value={locale} onChange={e => setLocale(e.target.value === 'sw' ? 'sw' : 'en')} data-testid="ak-cp-locale"><option value="en">{k('ak.lang.en')}</option><option value="sw">{k('ak.lang.sw')}</option></Select></Field>
        {mode !== 'compare' && <div role="group" aria-label={k('ak.cp.frame')} data-testid="ak-cp-frame"><span className="mb-1 block text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.cp.frame')}</span><Segmented value={frame} options={[['phone', k('ak.cp.frame.phone')], ['desktop', k('ak.cp.frame.desktop')]]} onChange={v => setFrame(v === 'desktop' ? 'desktop' : 'phone')} /></div>}
      </div>
      <p className="rounded-[var(--radius-md)] bg-[var(--color-accent-100)] px-3 py-2 text-sm font-semibold text-[var(--color-accent-700)]" data-testid="ak-cp-label" data-mode={mode}>{k(LABEL[mode])}</p>
      {!maySimulate && <p className={muted} data-testid="ak-cp-needs">{k('ak.cp.needsPermission')}</p>}

      {mode === 'compare' ? <Compare persona={persona} locale={locale} mayProposed={maySimulate} /> : (
        <>
          <div className={`mx-auto w-full overflow-hidden border border-[var(--color-border-secondary)] bg-[var(--color-brand-25)] shadow-sm ${frame === 'phone' ? 'max-w-[390px] rounded-[28px]' : 'max-w-3xl rounded-[var(--radius-lg)]'}`} data-testid="ak-cp-device" data-frame={frame}>
            <div className="flex items-center gap-3 bg-[var(--color-brand-600)] px-4 py-3 text-white">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white font-bold text-[var(--color-brand-700)]" aria-hidden="true">F</span>
              <div className="min-w-0"><p className="text-base font-semibold leading-tight" data-testid="ak-cp-name">{options?.assistantName ?? 'Flexi'}</p><p className="truncate text-xs opacity-90">{k('ak.cp.header.sub')}</p></div>
              <button type="button" onClick={reset} className="ml-auto min-h-11 rounded-full border border-white/60 px-3 text-sm font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" data-testid="ak-cp-reset">{k('ak.cp.reset')}</button>
            </div>
            <div className={`space-y-3 overflow-y-auto px-3 py-4 ${frame === 'phone' ? 'h-[520px]' : 'h-[460px]'}`} role="log" aria-live="polite" aria-label={k('ak.cp.conversation')} data-testid="ak-cp-log">
              <div className="flex items-end gap-2"><Avatar size={28} /><p className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-primary)] shadow-sm" data-testid="ak-cp-greeting">{k('ak.cp.greeting')}</p></div>
              {messages.length === 0 && starters.length > 0 && (
                <div className="space-y-2 pl-9" data-testid="ak-cp-starters">
                  <p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.starters')}</p>
                  <div className="flex flex-col items-start gap-2">{starters.map(s => <button key={s} type="button" className={touch} disabled={busy} onClick={() => void send({ query: s, label: s })} data-testid="ak-cp-starter">{s}</button>)}</div>
                  {locale === 'sw' && <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-cp-starters-sw">{k('ak.cp.starters.sw')}</p>}
                </div>
              )}
              {messages.map(m => (m.who === 'you' ? (
                <div key={m.id} className="flex justify-end" data-testid="ak-cp-msg" data-who="you"><p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-[var(--color-brand-600)] px-3 py-2 text-sm text-white"><span className="sr-only">{k('ak.cp.you')}: </span>{m.text}</p></div>
              ) : (
                <div key={m.id} className="flex items-end gap-2" data-testid="ak-cp-msg" data-who="flexi" data-kind={m.turn?.preview.kind}>
                  <Avatar size={28} />
                  <div className="max-w-[85%] space-y-2">
                    <div className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-primary)] shadow-sm">
                      <span className="sr-only">{options?.assistantName ?? 'Flexi'}: </span>
                      {m.turn?.preview.title && m.turn.preview.kind === 'answer' && <p className="mb-1 font-semibold" data-testid="ak-cp-title">{m.turn.preview.title}</p>}
                      <p className="whitespace-pre-wrap break-words" lang={m.turn?.preview.locale} data-testid="ak-cp-text">{m.text}</p>
                      {m.turn?.preview.notice && <p className="mt-2 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-cp-notice">{m.turn.preview.notice}</p>}
                      {m.turn?.preview.wordingIsProposed && <p className="mt-2 text-xs font-semibold text-[var(--color-accent-700)]" data-testid="ak-cp-proposed">{k('ak.cp.proposedWording')}</p>}
                    </div>
                    {m.turn && m.turn.preview.options.length > 0 && (
                      <div className="space-y-2" data-testid="ak-cp-options"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.choose')}</p>
                        <div className="flex flex-col items-start gap-2">{m.turn.preview.options.map(o => <button key={o.articleKey} type="button" className={touch} disabled={busy || m !== messages[messages.length - 1]} onClick={() => void send({ select: o.articleKey, label: o.title })} data-testid="ak-cp-option">{o.title}</button>)}</div></div>
                    )}
                    {m.turn && m.turn.preview.followUps.length > 0 && m === messages[messages.length - 1] && (
                      <div className="space-y-2" data-testid="ak-cp-followups"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.followUps')}</p>
                        <div className="flex flex-col items-start gap-2">{m.turn.preview.followUps.map(o => <button key={o.articleKey} type="button" className={touch} disabled={busy} onClick={() => void send({ select: o.articleKey, label: o.title })} data-testid="ak-cp-followup">{o.title}</button>)}</div></div>
                    )}
                    {m.turn && m.turn.preview.quickActions.some(a => a.kind === 'support') && (
                      <div data-testid="ak-cp-support"><button type="button" className={touch} aria-disabled="true" aria-describedby={`ak-cp-support-${m.id}`} onClick={e => e.preventDefault()}>{k('ak.cp.support')}</button><p id={`ak-cp-support-${m.id}`} className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{k('ak.cp.support.note')}</p></div>
                    )}
                    {m.turn && (
                      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={k('ak.cp.feedback')} data-testid="ak-cp-feedback">
                        {rated[m.id] ? <p className="text-xs text-[var(--color-success-700)]" role="status" data-testid="ak-cp-rated" data-as={rated[m.id]}>{k('ak.cp.feedback.sent')}</p> : (
                          <>
                            <button type="button" className="min-h-11 rounded-full border border-[var(--color-border-secondary)] bg-white px-3 text-xs font-medium text-[var(--color-fg-secondary)] hover:bg-[var(--color-brand-50)]" onClick={() => void rate(m, 'correct')} data-testid="ak-cp-helpful">{k('ak.cp.helpful')}</button>
                            <button type="button" className="min-h-11 rounded-full border border-[var(--color-border-secondary)] bg-white px-3 text-xs font-medium text-[var(--color-fg-secondary)] hover:bg-[var(--color-brand-50)]" onClick={() => void rate(m, 'unhelpful')} data-testid="ak-cp-unhelpful">{k('ak.cp.unhelpful')}</button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )))}
              {busy && <div className="flex items-end gap-2" data-testid="ak-cp-typing"><Avatar size={28} /><p className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-tertiary)] shadow-sm" role="status">{k('ak.cp.typing')}…</p></div>}
              <div ref={end} />
            </div>
            <form className="flex items-end gap-2 border-t border-[var(--color-border-secondary)] bg-white p-3" onSubmit={e => { e.preventDefault(); void send({ query: draft, label: draft.trim() }); }} noValidate data-testid="ak-cp-form">
              <label className="min-w-0 flex-1"><span className="sr-only">{k('ak.cp.input')}</span>
                <input value={draft} maxLength={500} onChange={e => setDraft(e.target.value)} placeholder={k('ak.cp.placeholder')} aria-invalid={error ? true : undefined} aria-describedby={error ? 'ak-cp-error' : undefined}
                  className="min-h-11 w-full rounded-full border border-[var(--color-border-primary)] bg-white px-4 text-sm text-[var(--color-fg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-600)]" data-testid="ak-cp-input" /></label>
              <Button type="submit" loading={busy} data-testid="ak-cp-send">{k('ak.cp.send')}</Button>
            </form>
            {error && <p id="ak-cp-error" className="bg-white px-4 pb-3 text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-cp-error">{error}</p>}
          </div>

          <details className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-3" data-testid="ak-cp-context">
            <summary className="min-h-11 cursor-pointer text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.cp.context')}</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--color-fg-secondary)]"><li>{k('ak.cp.context.1')}</li><li>{k('ak.cp.context.2')}</li><li>{k('ak.cp.context.3')}</li></ul>
          </details>
          <details className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-3" data-testid="ak-cp-diag">
            <summary className="min-h-11 cursor-pointer text-sm font-semibold text-[var(--color-fg-primary)]" data-testid="ak-cp-diag-toggle">{k('ak.cp.diag')}</summary>
            {!last ? <p className={`mt-2 ${muted}`}>{k('ak.cp.diag.none')}</p> : (
              <Card className="mt-3"><CardContent className="space-y-3">
                <h4 className={sectionTitle}>{k('ak.cp.diag.read')}</h4>
                <dl className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2" data-testid="ak-cp-diag-body" data-used={last.diagnostics.read.used}>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.read')}</dt><dd>{kx('ak.cp.diag.used.', last.diagnostics.read.used, last.diagnostics.read.used)}</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.readAs')}</dt><dd className="break-words" data-testid="ak-cp-diag-readas">{last.diagnostics.read.used === 'context' ? last.diagnostics.read.readAs : last.diagnostics.read.selected ?? k('ak.cp.diag.asTyped')}</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.topic')}</dt><dd data-testid="ak-cp-diag-topic">{last.diagnostics.read.topicAfter ?? k('ak.none')}</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.article')}</dt><dd className="break-words" data-testid="ak-cp-diag-article">{last.diagnostics.matchedArticle ? `${last.diagnostics.matchedArticle.articleKey} · ${last.diagnostics.matchedArticle.matchPoints} ${k('ak.pt.points')}` : k('ak.pt.article.none')}</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.reason')}</dt><dd className="break-words">{[...last.diagnostics.withheldBecause, ...last.diagnostics.reasonCodes].join(', ') || (last.diagnostics.matchedArticle?.matchReason ?? k('ak.none'))}</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.candidates')}</dt><dd className="break-words">{last.diagnostics.candidates.map(c => `${c.articleKey} (${c.matchPoints})`).join(', ') || k('ak.none')}</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.time')}</dt><dd>{last.diagnostics.responseMs} ms</dd></div>
                  <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.customer')}</dt><dd data-testid="ak-cp-diag-customer" data-could={last.customerCouldReceiveThis ? 'yes' : 'no'}>{last.customerCouldReceiveThis ? k('ak.cp.diag.customer.yes') : k('ak.cp.diag.customer.no')}</dd></div>
                </dl>
              </CardContent></Card>
            )}
          </details>
        </>
      )}
    </div>
  );
}
