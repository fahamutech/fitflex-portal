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
import { Comparison, FeedbackInput, knowledgeApi, Perm, PreviewContext, PreviewCustomer, PreviewMessageInput, PreviewMode, PreviewTurn, ScreenEvent, UsageRef } from '@/lib/assistant-knowledge';
import { errorText, has, muted, useAk } from './common';

type Mode = PreviewMode | 'compare';
/** `note`: a line of the interface itself in the log (the language was changed). It is not a reply and is not rated. */
type Message = { id: number; who: 'you' | 'flexi' | 'note'; text: string; turn?: PreviewTurn; asked?: string; to?: 'en' | 'sw'; usage?: UsageRef };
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

/** Flexi's avatar: the existing FitFlex mark (public/brand) on white, ringed in the brand colour. Decorative; the name is always written beside it. */
function Avatar({ size = 36, src = '/brand/fitflex-icon.png' }: { size?: number; src?: string }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--color-brand-600)] bg-white" style={{ width: size, height: size }} data-testid="ak-cp-avatar">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={size} height={size} className="h-full w-full object-contain p-0.5" />
    </span>
  );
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

/** Where the preview's calls go. Staff use the knowledge API; a UAT tester uses the tester API, which offers less. */
export type PreviewClient = {
  load: (token: string) => Promise<PreviewCustomer>;
  message: (token: string, body: PreviewMessageInput) => Promise<PreviewTurn>;
  feedback: (token: string, body: FeedbackInput) => Promise<unknown>;
  /** What the screen itself reports for the usage figures. */
  event?: (token: string, body: ScreenEvent) => Promise<unknown>;
};
const STAFF_CLIENT: PreviewClient = { load: knowledgeApi.previewCustomer, message: knowledgeApi.previewMessage, feedback: knowledgeApi.feedback, event: knowledgeApi.usageEvent };
/** What a tester needs to describe one reply in a defect report. Codes and the reply as shown. */
export type ReportedReply = { locale: 'en' | 'sw'; persona: string; mode: string; replyKind: string; matchedArticleKey: string | null; actual: string; asked: string };
/** A random name for one chat session. It says nothing about the person and is stored on the server only as a hash. */
const newSession = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); return Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); };

export function CustomerPreview({ permissions, client = STAFF_CLIENT, tester = false, onReport }: { permissions: Perm[]; client?: PreviewClient; tester?: boolean; onReport?: (r: ReportedReply) => void }) {
  const ak = useAk();
  const { k, kx } = ak;
  const maySimulate = tester || has(permissions, 'knowledge_author', 'knowledge_review', 'knowledge_publish');
  const [options, setOptions] = useState<PreviewCustomer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(tester ? 'draft' : 'approved');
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
  /** The reply under which "Did this solve your question?" was answered. Asked once in a conversation. */
  const [solved, setSolved] = useState<number | null>(null);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [handover, setHandover] = useState<Record<number, boolean>>({});
  const [session, setSession] = useState(newSession);
  const seq = useRef(0);
  /** The usage figures: the last question counted in this session, the last one that failed, and how often Start again was pressed. */
  const counted = useRef({ turn: 0, failed: null as { label: string; turn: number } | null, resets: 0 });
  const end = useRef<HTMLDivElement | null>(null);
  const log = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  const shell = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const fullButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { let on = true; client.load(ak.token).then(o => { if (on) setOptions(o); }).catch(e => { if (on) setLoadError(errorText(ak, e)); }); return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  const roles = options?.roles ?? [];
  const persona = roles.find(r => r.key === role)?.as ?? role;
  // On a phone the settings start closed, so the conversation is the first thing on the screen.
  useEffect(() => { if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches) setSettings(false); }, []);
  // A change of who is asking, or of the knowledge used, starts a new conversation. A change of language does not.
  const reset = useCallback(() => { setMessages([]); setContext(null); setError(null); setRated({}); setSolved(null); setOpen({}); setHandover({}); setDraft(''); }, []);
  // AI-3B.2: changing the language keeps the conversation. A line in the log marks where it changed, so what was written
  // before (and stays as written) is told apart from what is said after. Nothing is asked again and nothing is re-translated.
  const changeLanguage = useCallback((to: 'en' | 'sw') => {
    setLocale((from) => {
      if (from !== to) setMessages(m => (m.length === 0 ? m : m[m.length - 1].who === 'note' ? [...m.slice(0, -1), { ...m[m.length - 1], to }] : [...m, { id: (seq.current += 1), who: 'note', text: '', to }]));
      return to;
    });
  }, []);
  // A change of persona or knowledge is another visitor: a new session for the usage figures as well.
  const first = useRef(true);
  useEffect(() => { reset(); if (first.current) { first.current = false; return; } counted.current = { turn: 0, failed: null, resets: 0 }; setSession(newSession()); }, [mode, role, reset]);
  // An opening is reported once per session. An opening without a question is never counted as a conversation.
  const loaded = options !== null;
  useEffect(() => { if (loaded && mode !== 'compare') void client.event?.(ak.token, { type: 'session_opened', session, locale, as: persona }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, loaded]);
  const startAgain = () => { reset(); counted.current.resets += 1; void client.event?.(ak.token, { type: 'reset', session, resetNo: counted.current.resets, locale, as: persona }).catch(() => undefined); input.current?.focus(); };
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
  const name = options?.assistantName ?? 'Flexi';

  const send = async (said: Said) => {
    if (mode === 'compare' || busy) return;
    setError(null);
    if (!said.select && !said.journey && !said.query?.trim()) { setError({ customer: c('emptyState') }); input.current?.focus(); return; }
    const mine: Message = { id: (seq.current += 1), who: 'you', text: said.label };
    setMessages(m => [...m, mine]); setDraft(''); setBusy(true);
    // The same question sent again after a failure keeps its number, so it is counted once.
    const again = counted.current.failed?.label === said.label ? counted.current.failed.turn : null;
    const usage: UsageRef = { session, turn: again ?? (counted.current.turn += 1) };
    try {
      const turn = await client.message(ak.token, { ...(said.select ? { select: said.select } : said.journey ? { journey: said.journey } : { query: said.query!.trim() }), context, locale, as: persona, mode, usage });
      counted.current.failed = null;
      setContext(turn.context);
      setMessages(m => [...m, { id: (seq.current += 1), who: 'flexi', text: turn.preview.text, turn, asked: said.label, usage }]);
    } catch (e) { counted.current.failed = { label: said.label, turn: usage.turn }; setError({ customer: c('errorState'), staff: errorText(ak, e) }); setMessages(m => m.filter(x => x.id !== mine.id)); } finally { setBusy(false); input.current?.focus(); }
  };
  const rate = async (m: Message, classification: 'correct' | 'unhelpful') => {
    if (!m.turn || rated[m.id]) return;
    try {
      await client.feedback(ak.token, { classification, mode: m.turn.mode, locale, as: persona, query: m.asked ?? '', replyKind: m.turn.preview.kind, matchedArticleKey: m.turn.diagnostics.matchedArticle?.articleKey ?? null, keepQuestion: false, ...(m.usage ? { usage: m.usage } : {}) });
      setRated(r => ({ ...r, [m.id]: classification }));
    } catch (e) { setError({ customer: c('feedbackNotSaved'), staff: errorText(ak, e) }); }
  };

  const answerSolved = async (m: Message, resolution: 'solved' | 'not_solved') => {
    if (!m.usage || solved !== null || !client.event) return;
    try { await client.event(ak.token, { type: 'resolution', resolution, ...m.usage, locale, as: persona }); setSolved(m.id); input.current?.focus(); }
    catch (e) { setError({ customer: c('feedbackNotSaved'), staff: errorText(ak, e) }); }
  };

  const modes: Array<[string, string]> = [['approved', k('ak.cp.mode.approved')], ...(maySimulate ? [['draft', k('ak.cp.mode.draft')], ['proposed_language', k('ak.cp.mode.proposed_language')], ...(tester ? [] : [['compare', k('ak.cp.mode.compare')]])] as Array<[string, string]> : [])];
  const starters = (options?.starters[role] ?? []).map(s => { const own = s.text ? s.text[locale] : locale === 'sw' ? s.sw : s.en; const text = own ?? s.text?.en ?? s.en; return text ? { text, locale: own ? locale : 'en' } : null; }).filter((s): s is { text: string; locale: 'en' | 'sw' } => s !== null);
  const last = [...messages].reverse().find(m => m.turn)?.turn ?? null;
  const latest = [...messages].reverse().find(m => m.who !== 'note');
  const greeting = options?.greetings?.[role]?.[locale] ?? options?.greetings?.[role]?.en ?? c('intro');
  const avatar = options?.avatar?.asset ?? '/brand/fitflex-icon.png';
  const ui = (key: string, l: 'en' | 'sw') => options?.customer.ui[key]?.[l] ?? options?.customer.ui[key]?.en ?? '';
  /** A choice whose title is not in the language of the conversation says so, instead of passing as Kiswahili. */
  const other = (l?: string) => (l && l !== locale ? <span className="ml-2 rounded-full bg-[var(--color-bg-secondary)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-fg-tertiary)]" data-testid="ak-cp-other-language">{c('englishOnlySuggestion')}</span> : null);
  const chat = mode !== 'compare';

  // A tester's replies carry no engineering detail, so there is nothing to draw.
  const diagnostics = tester ? null : (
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
          <p className="min-w-0 flex-[1_1_15rem] text-xs font-semibold leading-snug"><strong data-testid="ak-cp-banner">{k(tester ? 'ak.ts.banner' : 'ak.cp.banner')}</strong>{' · '}<span data-testid="ak-cp-label" data-mode={mode}>{k(LABEL[mode])}</span>
            {chat && roles.length > 0 && <span className="font-medium" data-testid="ak-cp-who">{' · '}{kx('ak.cp.role.', role, role)}{' · '}{locale === 'sw' ? k('ak.lang.sw') : k('ak.lang.en')}</span>}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={staffButton} aria-expanded={about} aria-controls="ak-cp-about" onClick={() => setAbout(v => !v)} data-testid="ak-cp-about-toggle">{k('ak.cp.about')}</button>
            <button type="button" className={staffButton} aria-expanded={settings} aria-controls="ak-cp-controls" onClick={() => setSettings(v => !v)} data-testid="ak-cp-settings-toggle">{k('ak.cp.settings')}</button>
            {chat && !tester && <button type="button" className={staffButton} aria-expanded={diag} onClick={() => setDiag(v => !v)} data-testid="ak-cp-diag-toggle">{k('ak.cp.diag.short')}</button>}
            {chat && <button ref={fullButton} type="button" className={staffButton} aria-pressed={full} onClick={() => setFull(v => !v)} data-testid="ak-cp-full-toggle">{full ? k('ak.cp.full.exit') : k('ak.cp.full')}</button>}
          </div>
        </div>
        <div id="ak-cp-about" hidden={!about} className="space-y-1 pb-2 pt-1 text-xs font-medium" data-testid="ak-cp-about">
          <p>{k(tester ? 'ak.ts.about' : 'ak.cp.about.all')}</p><p>{k(ABOUT[mode])}</p>
          {locale === 'sw' && <p data-testid="ak-cp-starters-sw">{k('ak.cp.starters.sw')}</p>}
        </div>
      </div>
      <div id="ak-cp-controls" hidden={!settings} className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" data-testid="ak-cp-controls">
        <div className="md:col-span-2 xl:col-span-4" role="group" aria-label={k('ak.cp.mode')} data-testid="ak-cp-mode"><Segmented value={mode} options={modes} onChange={v => { setMode(v as Mode); if (v === 'compare') setFull(false); }} className="flex-wrap" /></div>
        <Field label={k('ak.cp.persona')}><Select value={role} onChange={e => setRole(e.target.value)} data-testid="ak-cp-persona">{(roles.length ? roles.map(r => r.key) : ['guest']).map(p => <option key={p} value={p}>{kx('ak.cp.role.', p, p)}</option>)}</Select></Field>
        <Field label={k('ak.cp.language')}><Select value={locale} onChange={e => changeLanguage(e.target.value === 'sw' ? 'sw' : 'en')} data-testid="ak-cp-locale"><option value="en">{k('ak.lang.en')}</option><option value="sw">{k('ak.lang.sw')}</option></Select></Field>
        {chat && !full && <div role="group" aria-label={k('ak.cp.frame')} data-testid="ak-cp-frame"><span className="mb-1 block text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.cp.frame')}</span><Segmented value={frame} options={[['phone', k('ak.cp.frame.phone')], ['desktop', k('ak.cp.frame.desktop')]]} onChange={v => setFrame(v === 'desktop' ? 'desktop' : 'phone')} /></div>}
        {!maySimulate && <p className={`${muted} md:col-span-2 xl:col-span-4`} data-testid="ak-cp-needs">{k('ak.cp.needsPermission')}</p>}
      </div>

      {mode === 'compare' ? <Compare persona={persona} locale={locale} mayProposed={maySimulate} /> : loadError ? <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-cp-load-error">{loadError}</p> : (
        <div className={full ? 'flex min-h-0 flex-1 flex-col gap-2 lg:flex-row' : 'space-y-3'}>
          {/* Everything inside this frame is the customer's side, in the preview language. */}
          <div lang={locale} className={`mx-auto flex w-full flex-col overflow-hidden border border-[var(--color-border-secondary)] bg-[var(--color-brand-25)] shadow-sm ${full ? 'min-h-0 max-w-3xl flex-1 rounded-[var(--radius-lg)]' : frame === 'phone' ? 'max-w-[390px] rounded-[28px]' : 'max-w-3xl rounded-[var(--radius-lg)]'}`} data-testid="ak-cp-device" data-frame={full ? 'full' : frame}>
            <div className="flex shrink-0 items-center gap-2 bg-[var(--color-brand-600)] px-3 py-2 text-white">
              <Avatar size={36} src={avatar} />
              <div className="min-w-0 flex-1"><p className="text-base font-semibold leading-tight" data-testid="ak-cp-name">{name}</p><p className="truncate text-xs opacity-90" data-testid="ak-cp-sub">{c('assistantDescription')}</p></div>
              <div role="group" aria-label={c('language')} className="flex overflow-hidden rounded-full border border-white/60" data-testid="ak-cp-lang">
                {(['en', 'sw'] as const).map(l => <button key={l} type="button" lang={l} aria-pressed={locale === l} aria-label={l === 'en' ? 'English' : 'Kiswahili'} onClick={() => changeLanguage(l)} className="min-h-11 min-w-11 px-2 text-xs font-semibold uppercase hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white aria-pressed:bg-white aria-pressed:text-[var(--color-brand-700)]" data-testid={`ak-cp-lang-${l}`}>{l}</button>)}
              </div>
              <button type="button" onClick={startAgain} className="min-h-11 rounded-full border border-white/60 px-3 text-xs font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" data-testid="ak-cp-reset">{c('startAgain')}</button>
            </div>
            <div className={`space-y-3 overflow-y-auto px-3 py-3 ${full ? 'min-h-0 flex-1' : ''}`} style={full ? undefined : { height: Math.max(200, Math.min(frame === 'phone' ? 520 : 460, room ?? 360)) }} ref={log} role="log" aria-live="polite" aria-label={c('conversation')} data-testid="ak-cp-log">
              <div className="flex items-end gap-2"><Avatar size={28} src={avatar} /><p className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-primary)] shadow-sm" data-testid="ak-cp-greeting" data-role={role}>{greeting}</p></div>
              {messages.length === 0 && (
                <div className="space-y-2 pl-9" data-testid="ak-cp-starters">
                  <p className="text-xs font-medium text-[var(--color-fg-tertiary)]" data-testid="ak-cp-empty">{starters.length > 0 ? c('tryAsking') : c('emptyState')}</p>
                  <div className="flex flex-col items-start gap-2">{starters.map(s => <button key={s.text} type="button" className={touch} disabled={busy} lang={s.locale} onClick={() => void send({ query: s.text, label: s.text })} data-testid="ak-cp-starter">{s.text}{other(s.locale)}</button>)}</div>
                </div>
              )}
              {messages.map(m => (m.who === 'note' ? (
                <div key={m.id} className="flex items-center gap-2 py-1" role="status" lang={m.to} data-testid="ak-cp-language-changed" data-to={m.to}>
                  <span className="h-px flex-1 bg-[var(--color-border-secondary)]" aria-hidden="true" />
                  <p className="max-w-[80%] text-center text-xs text-[var(--color-fg-tertiary)]">{ui(`languageChangedTo_${m.to}`, m.to ?? 'en')} {ui('earlierMessagesKept', m.to ?? 'en')}</p>
                  <span className="h-px flex-1 bg-[var(--color-border-secondary)]" aria-hidden="true" />
                </div>
              ) : m.who === 'you' ? (
                <div key={m.id} className="flex justify-end" data-testid="ak-cp-msg" data-who="you"><p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-[var(--color-brand-600)] px-3 py-2 text-sm text-white"><span className="sr-only">{c('you')}: </span>{m.text}</p></div>
              ) : (() => {
                const p = m.turn?.preview; const isLong = m.text.length > LONG; const shown = isLong && !open[m.id] ? opening(m.text) : m.text; const isLatest = m === latest;
                return (
                  <div key={m.id} className="flex items-start gap-2" data-testid="ak-cp-msg" data-who="flexi" data-kind={p?.kind}>
                    <Avatar size={28} src={avatar} />
                    <div className="max-w-[85%] space-y-2">
                      <div className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-primary)] shadow-sm">
                        <span className="sr-only">{name}: </span>
                        {p?.title && p.kind === 'answer' && <p className="mb-1 font-semibold" data-testid="ak-cp-title">{p.title}</p>}
                        <p id={`ak-cp-text-${m.id}`} className="whitespace-pre-wrap break-words" lang={p?.language?.text ?? p?.locale} data-testid="ak-cp-text" data-language={p?.language?.text ?? p?.locale}>{shown}</p>
                        {isLong && <button type="button" className="mt-1 min-h-11 text-sm font-semibold text-[var(--color-brand-700)] underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-600)]" aria-expanded={open[m.id] === true} aria-controls={`ak-cp-text-${m.id}`} onClick={() => setOpen(o => ({ ...o, [m.id]: !o[m.id] }))} data-testid="ak-cp-more">{open[m.id] ? c('showLess') : c('readMore')}</button>}
                        {p?.language?.englishOnly ? <p className="mt-2 text-xs font-medium text-[var(--color-fg-tertiary)]" data-testid="ak-cp-english-only">{ui('englishOnlyAnswer', p.language.asked === 'sw' ? 'sw' : 'en')}</p>
                          : p?.notice && <p className="mt-2 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-cp-notice">{p.notice}</p>}
                      </div>
                      {p?.wordingIsProposed && <p className="text-xs font-semibold text-[var(--color-accent-700)]" lang={ak.locale} data-testid="ak-cp-proposed">{k('ak.cp.proposedWording')}</p>}
                      {p && (p.journeys?.length ?? 0) > 0 && (
                        <div className="space-y-2" role="group" aria-label={c('chooseOne')} data-testid="ak-cp-journeys"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{c('chooseOne')}</p>
                          <div className="flex flex-col items-start gap-2">{p.journeys!.map(j => <button key={j.code} type="button" className={touch} disabled={busy || !isLatest} lang={j.locale} onClick={() => void send({ journey: j.code, label: j.label })} data-testid="ak-cp-journey" data-code={j.code}>{j.label}</button>)}</div></div>
                      )}
                      {p && p.options.length > 0 && (
                        <div className="space-y-2" role="group" aria-label={c('chooseOne')} data-testid="ak-cp-options"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{c('chooseOne')}</p>
                          <div className="flex flex-col items-start gap-2">{p.options.map(o => <button key={o.articleKey} type="button" className={touch} disabled={busy || !isLatest} lang={o.locale} onClick={() => void send({ select: o.articleKey, label: o.title })} data-testid="ak-cp-option">{o.title}{other(o.locale)}</button>)}</div></div>
                      )}
                      {p && p.followUps.length > 0 && isLatest && (
                        <div className="space-y-2" role="group" aria-label={c('youCouldAlsoAsk')} data-testid="ak-cp-followups"><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{c('youCouldAlsoAsk')}</p>
                          <div className="flex flex-col items-start gap-2">{p.followUps.map(o => <button key={o.articleKey} type="button" className={touch} disabled={busy} lang={o.locale} onClick={() => void send({ select: o.articleKey, label: o.title })} data-testid="ak-cp-followup">{o.title}{other(o.locale)}</button>)}</div></div>
                      )}
                      {p && p.kind === 'answer' && p.followUps.length === 0 && isLatest && <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-cp-no-suggestions">{c('noSuggestions')}</p>}
                      {p && options?.support.available && p.quickActions.some(a => a.kind === 'support') && (
                        <div className="rounded-2xl border border-[var(--color-brand-600)] bg-white p-2" data-testid="ak-cp-support">
                          <button type="button" className={`${touch} w-full text-center`} aria-describedby={`ak-cp-support-${m.id}`} onClick={() => { setHandover(h => ({ ...h, [m.id]: true })); if (!handover[m.id] && m.usage) void client.event?.(ak.token, { type: 'escalation_requested', ...m.usage, locale, as: persona }).catch(() => undefined); }} data-testid="ak-cp-support-button">{c('contactSupport')}</button>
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
                          {onReport && <button type="button" className={small} lang={ak.locale} onClick={() => onReport({ locale, persona, mode, replyKind: p?.kind ?? '', matchedArticleKey: m.turn?.diagnostics.matchedArticle?.articleKey ?? null, actual: m.text.slice(0, 1000), asked: m.asked ?? '' })} data-testid="ak-cp-report">{k('ak.ts.reportReply')}</button>}
                        </div>
                      )}
                      {/* Helpful is an opinion of one reply; solved is about the question. Only this answer counts as resolved. */}
                      {m.usage && client.event && rated[m.id] && (solved === m.id || (solved === null && isLatest)) && (
                        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={c('didThisSolveIt')} data-testid="ak-cp-solved" data-done={solved === m.id ? 'yes' : 'no'}>
                          {solved === m.id ? <p className="text-xs text-[var(--color-success-700)]" role="status">{c('thanksForFeedback')}</p> : (
                            <>
                              <span className="text-xs text-[var(--color-fg-tertiary)]">{c('didThisSolveIt')}</span>
                              <button type="button" className={small} onClick={() => void answerSolved(m, 'solved')} data-testid="ak-cp-solved-yes">{c('solvedYes')}</button>
                              <button type="button" className={small} onClick={() => void answerSolved(m, 'not_solved')} data-testid="ak-cp-solved-no">{c('solvedNo')}</button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()))}
              {busy && <div className="flex items-end gap-2" data-testid="ak-cp-typing"><Avatar size={28} src={avatar} /><p className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-[var(--color-fg-tertiary)] shadow-sm" role="status">{c('loading')}</p></div>}
              <div ref={end} />
            </div>
            <form className="flex shrink-0 items-end gap-2 border-t border-[var(--color-border-secondary)] bg-white p-2" onSubmit={e => { e.preventDefault(); void send({ query: draft, label: draft.trim() }); }} noValidate data-testid="ak-cp-form">
              <label className="min-w-0 flex-1"><span className="sr-only">{c('typeYourQuestion')}</span>
                <input ref={input} value={draft} maxLength={500} onChange={e => setDraft(e.target.value)} placeholder={c('typeYourQuestion')} aria-invalid={error ? true : undefined} aria-describedby={error ? 'ak-cp-error' : undefined} enterKeyHint="send" autoComplete="off"
                  className="min-h-11 w-full scroll-mb-16 rounded-full border border-[var(--color-border-primary)] bg-white px-4 text-base text-[var(--color-fg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-600)] sm:text-sm" data-testid="ak-cp-input" /></label>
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
