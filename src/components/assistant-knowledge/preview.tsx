'use client';
// Flexi · AI Assistant Management (AI-3A, refined in AI-3B.1): the Customer Preview, inside the staff Playground.
// It shows how Flexi could look and reply: name, avatar, chat bubbles, starters, choices, follow-ups, feedback.
// It is a STAFF-ONLY SIMULATION. One compact staff strip never leaves the screen, in the page and in full screen;
// the longer explanation is behind "About this preview" so the conversation is the first thing on a phone.
// Two languages are kept apart: the staff strip, settings and diagnostics follow the portal's language; everything
// inside the chat (the customer's side) follows the PREVIEW language and comes from the server's customer copy.
// Every message goes to the staff knowledge API, which decides it again in full; the only thing remembered between
// messages is the small `context` object held in this component's state (never stored on the server; cleared by
// Start again and by a change of role or mode; a change of language keeps the conversation, as it would for a
// customer). Scores, article keys and engineering terms stay out of the chat: they are in the staff Diagnostics panel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Checkbox, Field, Input, Segmented, Select } from '@/components/shared';
import { Comparison, knowledgeApi, Perm, PreviewContext, PreviewCustomer, PreviewMode, PreviewTurn } from '@/lib/assistant-knowledge';
import { errorText, has, muted, useAk } from './common';

type Mode = PreviewMode | 'compare';
type Message = { id: number; who: 'you' | 'flexi'; text: string; turn?: PreviewTurn; asked?: string };
type Said = { query?: string; select?: string; journey?: string; label: string };
const LABEL: Record<Mode, 'ak.cp.label.approved' | 'ak.cp.label.draft' | 'ak.cp.label.proposed_language' | 'ak.cp.label.compare'> = {
  approved: 'ak.cp.label.approved', draft: 'ak.cp.label.draft', proposed_language: 'ak.cp.label.proposed_language', compare: 'ak.cp.label.compare' };
const ABOUT: Record<Mode, 'ak.cp.about.approved' | 'ak.cp.about.draft' | 'ak.cp.about.proposed_language' | 'ak.cp.about.compare'> = {
  approved: 'ak.cp.about.approved', draft: 'ak.cp.about.draft', proposed_language: 'ak.cp.about.proposed_language', compare: 'ak.cp.about.compare' };
const staffButton = 'min-h-11 rounded-[var(--radius-md)] border border-[var(--color-accent-700)] bg-transparent px-3 text-xs font-semibold text-[var(--color-accent-700)] hover:bg-white/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent-700)] aria-pressed:bg-white aria-expanded:bg-white';
const small = 'min-h-11 rounded-full border border-[var(--color-border-secondary)] bg-white px-3 text-xs font-medium text-[var(--color-fg-secondary)] hover:bg-[var(--color-brand-50)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-600)]';
/** A long reply is shown by its first paragraph, with the rest one tap away. */
const LONG = 320;
const opening = (text: string) => { const first = text.split(/\n\s*\n/)[0]; if (first.length <= LONG) return first; const cut = first.slice(0, LONG); return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 120))}…`; };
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
  const [options, setOptions] = useState<PreviewCustomer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('approved');
  const [role, setRole] = useState('guest');
  const [locale, setLocale] = useState<'en' | 'sw'>('en');
  const [frame, setFrame] = useState<'phone' | 'desktop'>('phone');
  const [full, setFull] = useState(false);
  const [settings, setSettings] = useState(true);
  const [about, setAbout] = useState(false);
  const [diag, setDiag] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [context, setContext] = useState<PreviewContext | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ customer: string; staff?: string } | null>(null);
  const [rated, setRated] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [handover, setHandover] = useState<Record<number, boolean>>({});
  const seq = useRef(0);
  const end = useRef<HTMLDivElement | null>(null);
  const log = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  const shell = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const fullButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { let on = true; knowledgeApi.previewCustomer(ak.token).then(o => { if (on) setOptions(o); }).catch(e => { if (on) setLoadError(errorText(ak, e)); }); return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  // On a phone the settings start closed, so the conversation is the first thing on the screen.
  useEffect(() => { if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches) setSettings(false); }, []);
  // A change of who is asking, or of the knowledge used, starts a new conversation. A change of language does not.
  const reset = useCallback(() => { setMessages([]); setContext(null); setError(null); setRated({}); setOpen({}); setHandover({}); setDraft(''); }, []);
  useEffect(() => { reset(); }, [mode, role, reset]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [messages.length, busy]);
  // In the page, the chat is as tall as the first screen allows, so the message box is reachable without scrolling.
  useEffect(() => {
    if (full) return undefined;
    const fit = () => { const el = log.current; if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY; const strip = document.querySelector<HTMLElement>('[data-testid="env-banner"]')?.offsetHeight ?? 0; setRoom(Math.round(window.innerHeight - top - 84 - strip)); };
    fit(); const t = window.setTimeout(fit, 250);
    window.addEventListener('resize', fit);
    return () => { window.clearTimeout(t); window.removeEventListener('resize', fit); };
  }, [full, settings, about, mode, options, loadError]);
  // Full screen: the page behind does not scroll, Escape leaves, Tab stays inside, and focus returns where it was.
  useEffect(() => {
    if (!full) return undefined;
    const before = document.body.style.overflow; document.body.style.overflow = 'hidden';
    input.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setFull(false); return; }
      if (e.key !== 'Tab' || !shell.current) return;
      const stops = Array.from(shell.current.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), input:not([disabled]), summary, [href], [tabindex]:not([tabindex="-1"])')).filter(el => el.offsetParent !== null);
      if (stops.length === 0) return;
      const first = stops[0]; const last = stops[stops.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    const back = fullButton.current;
    return () => { document.body.style.overflow = before; document.removeEventListener('keydown', key); back?.focus(); };
  }, [full]);

  /** The customer's side: in the preview language, from the server. Kiswahili is an unreviewed draft, shown to staff only. */
  const c = (key: string) => options?.customer.ui[key]?.[locale] ?? options?.customer.ui[key]?.en ?? '';
  const roles = options?.roles ?? [];
  const persona = roles.find(r => r.key === role)?.as ?? role;
  const name = options?.assistantName ?? 'Flexi';

  const send = async (said: Said) => {
    if (mode === 'compare' || busy) return;
    setError(null);
    if (!said.select && !said.journey && !said.query?.trim()) { setError({ customer: c('emptyState') }); input.current?.focus(); return; }
    const mine: Message = { id: (seq.current += 1), who: 'you', text: said.label };
    setMessages(m => [...m, mine]); setDraft(''); setBusy(true);
    try {
      const turn = await knowledgeApi.previewMessage(ak.token, { ...(said.select ? { select: said.select } : said.journey ? { journey: said.journey } : { query: said.query!.trim() }), context, locale, as: persona, mode });
      setContext(turn.context);
      setMessages(m => [...m, { id: (seq.current += 1), who: 'flexi', text: turn.preview.text, turn, asked: said.label }]);
    } catch (e) { setError({ customer: c('errorState'), staff: errorText(ak, e) }); setMessages(m => m.filter(x => x.id !== mine.id)); } finally { setBusy(false); input.current?.focus(); }
  };
  const rate = async (m: Message, classification: 'correct' | 'unhelpful') => {
    if (!m.turn || rated[m.id]) return;
    try {
      await knowledgeApi.feedback(ak.token, { classification, mode: m.turn.mode, locale, as: persona, query: m.asked ?? '', replyKind: m.turn.preview.kind, matchedArticleKey: m.turn.diagnostics.matchedArticle?.articleKey ?? null, keepQuestion: false });
      setRated(r => ({ ...r, [m.id]: classification }));
    } catch (e) { setError({ customer: c('errorState'), staff: errorText(ak, e) }); }
  };

  const modes: Array<[string, string]> = [['approved', k('ak.cp.mode.approved')], ...(maySimulate ? [['draft', k('ak.cp.mode.draft')], ['proposed_language', k('ak.cp.mode.proposed_language')], ['compare', k('ak.cp.mode.compare')]] as Array<[string, string]> : [])];
  const starters = (options?.starters[role] ?? []).map(s => (s.text ? s.text[locale] : locale === 'sw' ? s.sw ?? s.en : s.en)).filter((s): s is string => Boolean(s));
  const last = [...messages].reverse().find(m => m.turn)?.turn ?? null;
  const latest = messages[messages.length - 1];
  const chat = mode !== 'compare';

  const diagnostics = (
    <section className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-3" aria-label={k('ak.cp.diag')} data-testid="ak-cp-diag">
      <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.cp.diag')}</h4>
      {!last ? <p className={`mt-2 ${muted}`}>{k('ak.cp.diag.none')}</p> : (
        <dl className="mt-2 grid grid-cols-1 gap-3 text-sm" data-testid="ak-cp-diag-body" data-used={last.diagnostics.read.used}>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.read')}</dt><dd>{kx('ak.cp.diag.used.', last.diagnostics.read.used, last.diagnostics.read.used)}</dd></div>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.readAs')}</dt><dd className="break-words" data-testid="ak-cp-diag-readas">{last.diagnostics.read.used === 'context' ? last.diagnostics.read.readAs : last.diagnostics.read.selected ?? last.diagnostics.read.journey ?? k('ak.cp.diag.asTyped')}</dd></div>
          {last.diagnostics.intent && <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.intent')}</dt><dd className="break-words" data-testid="ak-cp-diag-intent">{[...last.diagnostics.intent.actions, last.diagnostics.intent.subject, last.diagnostics.intent.journey].filter(Boolean).join(' · ') || k('ak.none')}</dd></div>}
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.topic')}</dt><dd data-testid="ak-cp-diag-topic">{last.diagnostics.read.topicAfter ?? k('ak.none')}</dd></div>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.article')}</dt><dd className="break-words" data-testid="ak-cp-diag-article">{last.diagnostics.matchedArticle ? `${last.diagnostics.matchedArticle.articleKey} · ${last.diagnostics.matchedArticle.matchPoints} ${k('ak.pt.points')}` : k('ak.pt.article.none')}</dd></div>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.reason')}</dt><dd className="break-words">{[...last.diagnostics.withheldBecause, ...last.diagnostics.reasonCodes].join(', ') || (last.diagnostics.matchedArticle?.matchReason ?? k('ak.none'))}</dd></div>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.candidates')}</dt><dd className="break-words">{last.diagnostics.candidates.map(x => `${x.articleKey} (${x.matchPoints})`).join(', ') || k('ak.none')}</dd></div>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.time')}</dt><dd>{last.diagnostics.responseMs} ms</dd></div>
          <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.diag.customer')}</dt><dd data-testid="ak-cp-diag-customer" data-could={last.customerCouldReceiveThis ? 'yes' : 'no'}>{last.customerCouldReceiveThis ? k('ak.cp.diag.customer.yes') : k('ak.cp.diag.customer.no')}</dd></div>
        </dl>
      )}
      <ul className="mt-3 list-disc space-y-1 border-t border-[var(--color-border-secondary)] pt-3 pl-5 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-cp-context"><li>{k('ak.cp.context.1')}</li><li>{k('ak.cp.context.2')}</li><li>{k('ak.cp.context.3')}</li></ul>
    </section>
  );

  return (
    <div ref={shell} className={full ? 'fixed inset-0 z-50 flex flex-col gap-2 bg-[var(--color-bg-secondary)] p-2 pb-[calc(0.5rem+var(--env-banner-h,0px))] sm:p-3 sm:pb-[calc(0.75rem+var(--env-banner-h,0px))]' : 'space-y-3'} data-testid="ak-cp" data-mode={mode} data-full={full ? 'yes' : 'no'}
      {...(full ? { role: 'dialog', 'aria-modal': true, 'aria-label': k('ak.cp.full.label') } : {})}>
      {/* The one staff indicator. It stays in view while the preview scrolls, and in full screen. */}
      <div className={`${full ? '' : 'sticky top-0 z-10'} rounded-[var(--radius-md)] bg-[var(--color-accent-100)] px-3 py-1 text-[var(--color-accent-700)]`} data-testid="ak-cp-staff">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="min-w-0 flex-1 text-xs font-semibold leading-snug"><strong data-testid="ak-cp-banner">{k('ak.cp.banner')}</strong>{' · '}<span data-testid="ak-cp-label" data-mode={mode}>{k(LABEL[mode])}</span>
            {chat && roles.length > 0 && <span className="font-medium" data-testid="ak-cp-who">{' · '}{kx('ak.cp.role.', role, role)}{' · '}{locale === 'sw' ? k('ak.lang.sw') : k('ak.lang.en')}</span>}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={staffButton} aria-expanded={about} aria-controls="ak-cp-about" onClick={() => setAbout(v => !v)} data-testid="ak-cp-about-toggle">{k('ak.cp.about')}</button>
            <button type="button" className={staffButton} aria-expanded={settings} aria-controls="ak-cp-controls" onClick={() => setSettings(v => !v)} data-testid="ak-cp-settings-toggle">{k('ak.cp.settings')}</button>
            {chat && <button type="button" className={staffButton} aria-expanded={diag} onClick={() => setDiag(v => !v)} data-testid="ak-cp-diag-toggle">{k('ak.cp.diag.short')}</button>}
            {chat && <button ref={fullButton} type="button" className={staffButton} aria-pressed={full} onClick={() => setFull(v => !v)} data-testid="ak-cp-full-toggle">{full ? k('ak.cp.full.exit') : k('ak.cp.full')}</button>}
          </div>
        </div>
        <div id="ak-cp-about" hidden={!about} className="space-y-1 pb-2 pt-1 text-xs font-medium" data-testid="ak-cp-about">
          <p>{k('ak.cp.about.all')}</p><p>{k(ABOUT[mode])}</p>
          {locale === 'sw' && <p data-testid="ak-cp-starters-sw">{k('ak.cp.starters.sw')}</p>}
        </div>
      </div>
      <div id="ak-cp-controls" hidden={!settings} className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" data-testid="ak-cp-controls">
        <div className="md:col-span-2 xl:col-span-4" role="group" aria-label={k('ak.cp.mode')} data-testid="ak-cp-mode"><Segmented value={mode} options={modes} onChange={v => { setMode(v as Mode); if (v === 'compare') setFull(false); }} className="flex-wrap" /></div>
        <Field label={k('ak.cp.persona')}><Select value={role} onChange={e => setRole(e.target.value)} data-testid="ak-cp-persona">{(roles.length ? roles.map(r => r.key) : ['guest']).map(p => <option key={p} value={p}>{kx('ak.cp.role.', p, p)}</option>)}</Select></Field>
        <Field label={k('ak.cp.language')}><Select value={locale} onChange={e => setLocale(e.target.value === 'sw' ? 'sw' : 'en')} data-testid="ak-cp-locale"><option value="en">{k('ak.lang.en')}</option><option value="sw">{k('ak.lang.sw')}</option></Select></Field>
        {chat && !full && <div role="group" aria-label={k('ak.cp.frame')} data-testid="ak-cp-frame"><span className="mb-1 block text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.cp.frame')}</span><Segmented value={frame} options={[['phone', k('ak.cp.frame.phone')], ['desktop', k('ak.cp.frame.desktop')]]} onChange={v => setFrame(v === 'desktop' ? 'desktop' : 'phone')} /></div>}
        {!maySimulate && <p className={`${muted} md:col-span-2 xl:col-span-4`} data-testid="ak-cp-needs">{k('ak.cp.needsPermission')}</p>}
      </div>

      {mode === 'compare' ? <Compare persona={persona} locale={locale} mayProposed={maySimulate} /> : loadError ? <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-cp-load-error">{loadError}</p> : (
        <div className={full ? 'flex min-h-0 flex-1 flex-col gap-2 lg:flex-row' : 'space-y-3'}>
          {/* Everything inside this frame is the customer's side, in the preview language. */}
          <div lang={locale} className={`mx-auto flex w-full flex-col overflow-hidden border border-[var(--color-border-secondary)] bg-[var(--color-brand-25)] shadow-sm ${full ? 'min-h-0 max-w-3xl flex-1 rounded-[var(--radius-lg)]' : frame === 'phone' ? 'max-w-[390px] rounded-[28px]' : 'max-w-3xl rounded-[var(--radius-lg)]'}`} data-testid="ak-cp-device" data-frame={full ? 'full' : frame}>
            <div className="flex shrink-0 items-center gap-2 bg-[var(--color-brand-600)] px-3 py-2 text-white">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white font-bold text-[var(--color-brand-700)]" aria-hidden="true">F</span>
              <div className="min-w-0 flex-1"><p className="text-base font-semibold leading-tight" data-testid="ak-cp-name">{name}</p><p className="truncate text-xs opacity-90" data-testid="ak-cp-sub">{c('assistantDescription')}</p></div>
              <div role="group" aria-label={c('language')} className="flex overflow-hidden rounded-full border border-white/60" data-testid="ak-cp-lang">
                {(['en', 'sw'] as const).map(l => <button key={l} type="button" lang={l} aria-pressed={locale === l} aria-label={l === 'en' ? 'English' : 'Kiswahili'} onClick={() => setLocale(l)} className="min-h-11 min-w-11 px-2 text-xs font-semibold uppercase hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white aria-pressed:bg-white aria-pressed:text-[var(--color-brand-700)]" data-testid={`ak-cp-lang-${l}`}>{l}</button>)}
              </div>
              <button type="button" onClick={() => { reset(); input.current?.focus(); }} className="min-h-11 rounded-full border border-white/60 px-3 text-xs font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" data-testid="ak-cp-reset">{c('startAgain')}</button>
            </div>
            <div className={`space-y-3 overflow-y-auto px-3 py-3 ${full ? 'min-h-0 flex-1' : ''}`} style={full ? undefined : { height: Math.max(200, Math.min(frame === 'phone' ? 520 : 460, room ?? 360)) }} ref={log} role="log" aria-live="polite" aria-label={c('conversation')} data-testid="ak-cp-log">
              <div className="flex items-end gap-2"><Avatar size={28} /><p className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-primary)] shadow-sm" data-testid="ak-cp-greeting">{c('intro')}</p></div>
              {messages.length === 0 && (
                <div className="space-y-2 pl-9" data-testid="ak-cp-starters">
                  <p className="text-xs font-medium text-[var(--color-fg-tertiary)]" data-testid="ak-cp-empty">{starters.length > 0 ? c('tryAsking') : c('emptyState')}</p>
                  <div className="flex flex-col items-start gap-2">{starters.map(s => <button key={s} type="button" className={touch} disabled={busy} onClick={() => void send({ query: s, label: s })} data-testid="ak-cp-starter">{s}</button>)}</div>
                </div>
              )}
              {messages.map(m => (m.who === 'you' ? (
                <div key={m.id} className="flex justify-end" data-testid="ak-cp-msg" data-who="you"><p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-[var(--color-brand-600)] px-3 py-2 text-sm text-white"><span className="sr-only">{c('you')}: </span>{m.text}</p></div>
              ) : (() => {
                const p = m.turn?.preview; const isLong = m.text.length > LONG; const shown = isLong && !open[m.id] ? opening(m.text) : m.text; const isLatest = m === latest;
                return (
                  <div key={m.id} className="flex items-start gap-2" data-testid="ak-cp-msg" data-who="flexi" data-kind={p?.kind}>
                    <Avatar size={28} />
                    <div className="max-w-[85%] space-y-2">
                      <div className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-primary)] shadow-sm">
                        <span className="sr-only">{name}: </span>
                        {p?.title && p.kind === 'answer' && <p className="mb-1 font-semibold" data-testid="ak-cp-title">{p.title}</p>}
                        <p id={`ak-cp-text-${m.id}`} className="whitespace-pre-wrap break-words" lang={p?.locale} data-testid="ak-cp-text">{shown}</p>
                        {isLong && <button type="button" className="mt-1 min-h-11 text-sm font-semibold text-[var(--color-brand-700)] underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-600)]" aria-expanded={open[m.id] === true} aria-controls={`ak-cp-text-${m.id}`} onClick={() => setOpen(o => ({ ...o, [m.id]: !o[m.id] }))} data-testid="ak-cp-more">{open[m.id] ? c('showLess') : c('readMore')}</button>}
                        {p?.notice && <p className="mt-2 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-cp-notice">{p.notice}</p>}
                      </div>
                      {p?.wordingIsProposed && <p className="text-xs font-semibold text-[var(--color-accent-700)]" lang={ak.locale} data-testid="ak-cp-proposed">{k('ak.cp.proposedWording')}</p>}
                      {p && (p.journeys?.length ?? 0) > 0 && (
                        <div className="space-y-2" role="group" aria-label={c('chooseOne')} data-testid="ak-cp-journeys"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{c('chooseOne')}</p>
                          <div className="flex flex-col items-start gap-2">{p.journeys!.map(j => <button key={j.code} type="button" className={touch} disabled={busy || !isLatest} onClick={() => void send({ journey: j.code, label: j.label })} data-testid="ak-cp-journey" data-code={j.code}>{j.label}</button>)}</div></div>
                      )}
                      {p && p.options.length > 0 && (
                        <div className="space-y-2" role="group" aria-label={c('chooseOne')} data-testid="ak-cp-options"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{c('chooseOne')}</p>
                          <div className="flex flex-col items-start gap-2">{p.options.map(o => <button key={o.articleKey} type="button" className={touch} disabled={busy || !isLatest} onClick={() => void send({ select: o.articleKey, label: o.title })} data-testid="ak-cp-option">{o.title}</button>)}</div></div>
                      )}
                      {p && p.followUps.length > 0 && isLatest && (
                        <div className="space-y-2" role="group" aria-label={c('youCouldAlsoAsk')} data-testid="ak-cp-followups"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{c('youCouldAlsoAsk')}</p>
                          <div className="flex flex-col items-start gap-2">{p.followUps.map(o => <button key={o.articleKey} type="button" className={touch} disabled={busy} onClick={() => void send({ select: o.articleKey, label: o.title })} data-testid="ak-cp-followup">{o.title}</button>)}</div></div>
                      )}
                      {p && options?.support.available && p.quickActions.some(a => a.kind === 'support') && (
                        <div className="rounded-2xl border border-[var(--color-brand-600)] bg-white p-2" data-testid="ak-cp-support">
                          <button type="button" className={`${touch} w-full text-center`} aria-describedby={`ak-cp-support-${m.id}`} onClick={() => setHandover(h => ({ ...h, [m.id]: true }))} data-testid="ak-cp-support-button">{c('contactSupport')}</button>
                          <p id={`ak-cp-support-${m.id}`} className="mt-1 px-2 text-xs text-[var(--color-fg-tertiary)]">{c('contactSupportHint')}</p>
                          {handover[m.id] && <p className="mt-1 px-2 text-xs font-semibold text-[var(--color-accent-700)]" role="status" lang={ak.locale} data-testid="ak-cp-handover">{k('ak.cp.support.note')}</p>}
                        </div>
                      )}
                      {m.turn && (
                        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={c('wasThisHelpful')} data-testid="ak-cp-feedback">
                          {rated[m.id] ? <p className="text-xs text-[var(--color-success-700)]" role="status" data-testid="ak-cp-rated" data-as={rated[m.id]}>{c('thanksForFeedback')}</p> : (
                            <>
                              <span className="text-xs text-[var(--color-fg-tertiary)]">{c('wasThisHelpful')}</span>
                              <button type="button" className={small} onClick={() => void rate(m, 'correct')} data-testid="ak-cp-helpful">{c('helpful')}</button>
                              <button type="button" className={small} onClick={() => void rate(m, 'unhelpful')} data-testid="ak-cp-unhelpful">{c('notHelpful')}</button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()))}
              {busy && <div className="flex items-end gap-2" data-testid="ak-cp-typing"><Avatar size={28} /><p className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-tertiary)] shadow-sm" role="status">{c('loading')}</p></div>}
              <div ref={end} />
            </div>
            <form className="flex shrink-0 items-end gap-2 border-t border-[var(--color-border-secondary)] bg-white p-2" onSubmit={e => { e.preventDefault(); void send({ query: draft, label: draft.trim() }); }} noValidate data-testid="ak-cp-form">
              <label className="min-w-0 flex-1"><span className="sr-only">{c('typeYourQuestion')}</span>
                <input ref={input} value={draft} maxLength={500} onChange={e => setDraft(e.target.value)} placeholder={c('typeYourQuestion')} aria-invalid={error ? true : undefined} aria-describedby={error ? 'ak-cp-error' : undefined} enterKeyHint="send" autoComplete="off"
                  className="min-h-11 w-full rounded-full border border-[var(--color-border-primary)] bg-white px-4 text-base text-[var(--color-fg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-600)] sm:text-sm" data-testid="ak-cp-input" /></label>
              <Button type="submit" loading={busy} data-testid="ak-cp-send">{c('send')}</Button>
            </form>
            {error && <p id="ak-cp-error" className="shrink-0 bg-white px-4 pb-2 text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-cp-error">{error.customer}{error.staff && <span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]" lang={ak.locale} data-testid="ak-cp-error-staff">{k('ak.cp.error.staff')} {error.staff}</span>}</p>}
          </div>
          {/* Staff only, and apart from the conversation: beside it on a wide screen, under it on a phone. */}
          {diag && <div className={full ? 'max-h-[45dvh] shrink-0 overflow-y-auto lg:max-h-none lg:w-96' : ''}>{diagnostics}</div>}
        </div>
      )}
    </div>
  );
}
