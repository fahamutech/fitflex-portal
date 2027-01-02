'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useApp } from '../../providers';
import { LoadError, Loading, MemberFrame, PageTitle, card, ghostBtn, input, muted, primaryBtn } from '@/components/member/member-frame';
import { errorKey, PayPanel, type PayTarget } from '@/components/member/pay-panel';
import { fmt, revealPanel } from '@/components/member/member-shared';
import { EVENTS_MODULE } from '@/lib/flags';
import { isMoreType, moreTypesOf, typeKey, typeProfile, wordedKey } from '@/lib/events-types';
import {
  eventsApi, formatDate, formatTzs, localText, MEMBER_ROUTES, MemberApiError, memberApi, newIdempotencyKey,
  type EventDetail, type EventOrderRow, type EventQuote, type EventsOptions, type EventSummary, type EventTicket, type MemberCode, type MemberSession,
  type Participant, type PaymentOptions, type TicketType,
} from '@/lib/member-api';
import type { MessageKey } from '@/lib/i18n';

export default function MemberEventsPage() {
  return <MemberFrame testId="member-events-page">{s => <Events session={s} />}</MemberFrame>;
}

const AVAIL: Record<string, MessageKey> = {
  open: 'member.events.avail.open', closing_soon: 'member.events.avail.closing_soon', sold_out: 'member.events.avail.sold_out',
  closed: 'member.events.avail.closed', not_yet_open: 'member.events.avail.not_yet_open', in_progress: 'member.events.avail.in_progress',
};
const FIELD_KEYS: Record<string, MessageKey> = {
  firstName: 'member.events.firstName', lastName: 'member.events.lastName', phone: 'member.events.phone', email: 'member.events.email',
  dateOfBirth: 'member.events.dob', gender: 'member.events.gender', emergencyContact: 'member.events.emergencyName',
  'emergencyContact.name': 'member.events.emergencyName', 'emergencyContact.phone': 'member.events.emergencyPhone', kitSize: 'member.events.kitSize',
};
/** "10 km" through the translated unit; distances come in metres. */
const kmText = (m: number | null | undefined, t: (k: MessageKey) => string, locale: 'en' | 'sw') =>
  (m ? fmt(t('member.activity.km'), { n: new Intl.NumberFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { maximumFractionDigits: 1 }).format(m / 1000) }) : '');
const KIT_SIZES = ['xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl'] as const;
const GENDERS = ['female', 'male', 'other'] as const;

// Events ship with the events module (decision P3): this build needs NEXT_PUBLIC_EVENTS_MODULE, and the server must
// answer discovery: true on GET /events/options. Either off: one notice, no further request.
function Events({ session }: { session: MemberSession | null }) {
  const { t, locale } = useApp();
  const [opts, setOpts] = useState<EventsOptions | null>(null);
  const [payOpts, setPayOpts] = useState<PaymentOptions | null>(null);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [tickets, setTickets] = useState<EventTicket[]>([]);
  const [unpaid, setUnpaid] = useState<EventOrderRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'off'>(EVENTS_MODULE ? 'loading' : 'off');
  const [tab, setTab] = useState<'upcoming' | 'tickets'>('upcoming');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paying, setPaying] = useState<PayTarget | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!EVENTS_MODULE) return;
    if (!silent) setState('loading');
    try {
      // A 404 on the probe means the module is not there (fail closed, like the staff portal).
      const o = await eventsApi.options().catch(e => { if (e instanceof MemberApiError && e.status === 404) return null; throw e; });
      if (!o?.discovery) { setState('off'); return; }
      const [e, tk, p, un] = await Promise.all([eventsApi.list(moreTypesOf(o).length > 0), o.registration ? eventsApi.tickets().catch(() => []) : Promise.resolve([]), memberApi.paymentOptions().catch(() => null),
        o.registration && o.payment === 'provider' ? eventsApi.unpaidOrders().catch(() => []) : Promise.resolve([])]);
      setOpts(o); setEvents(e); setTickets(tk); setPayOpts(p); setUnpaid(un); setState('ready');
    } catch { setState('error'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (state === 'off') return (<><PageTitle eyebrow={t('member.events.eyebrow')} title={t('member.events.title')} /><p className={`${card} ${muted}`} data-testid="member-events-off">{t('member.events.off')}</p></>);
  if (state === 'loading') return <Loading />;
  if (state === 'error' || !opts) return <LoadError onRetry={() => void load()} />;
  if (paying) {
    return (
      <div className="mx-auto max-w-xl">
        <PageTitle title={t('member.events.payTitle')} />
        <PayPanel target={paying} options={payOpts} defaultPhone={session?.user.phone ?? ''} onBack={() => { setPaying(null); void load(true); }} />
      </div>
    );
  }
  const selected = events.find(e => e.id === selectedId) ?? null;
  const tabCls = (on: boolean) => `min-h-11 whitespace-nowrap border-b-[3px] px-4 text-[15px] ${on ? 'border-[#c8f04a] font-bold text-[#f1f5f9]' : 'border-transparent text-[#aab4c4]'}`;

  return (
    <>
      <PageTitle eyebrow={t('member.events.eyebrow')} title={t('member.events.title')} />
      <UnpaidOrders orders={unpaid} onPay={setPaying} onChanged={() => void load(true)} />
      <div role="tablist" aria-label={t('member.events.title')} className="mb-5 flex gap-1 border-b border-[#1e293b]">
        <button type="button" role="tab" aria-selected={tab === 'upcoming'} className={tabCls(tab === 'upcoming')} onClick={() => setTab('upcoming')}>{t('member.events.tab.upcoming')}</button>
        {opts.registration && <button type="button" role="tab" aria-selected={tab === 'tickets'} className={tabCls(tab === 'tickets')} onClick={() => setTab('tickets')} data-testid="member-events-tab-tickets">{fmt(t('member.events.tab.tickets'), { n: tickets.length })}</button>}
      </div>
      {tab === 'tickets' ? <Tickets tickets={tickets} /> : events.length === 0 ? <p className={`${card} ${muted}`}>{t('member.events.empty')}</p> : (
        <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr))]">
          <ul className="flex flex-col gap-3" data-testid="member-events-list">
            {events.map(e => {
              const d = new Date(e.startsAt);
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => { setSelectedId(e.id); revealPanel('member-event-detail'); }} aria-pressed={selected?.id === e.id} data-testid={`member-event-${e.id}`}
                    className={`flex w-full gap-4 rounded-[20px] bg-[#0f172a] p-4 text-left ${selected?.id === e.id ? 'border-2 border-[#c8f04a]' : 'border border-[#1e293b]'}`}>
                    <span className="flex w-16 flex-none flex-col items-center justify-center rounded-xl bg-[#1e293b] py-2">
                      <span className="text-xs uppercase text-[#aab4c4]">{new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { month: 'short', timeZone: 'Africa/Dar_es_Salaam' }).format(d)}</span>
                      <strong className="text-2xl">{new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'Africa/Dar_es_Salaam' }).format(d)}</strong>
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <strong className="text-base">{e.title}</strong>
                      <span className="text-sm text-[#cbd5e1]">{[isMoreType(e.type) ? t(typeKey(e.type)) : null, e.venue?.name, e.venue?.city, (e.distancesM ?? []).map(m => kmText(m, t, locale)).join(', ')].filter(Boolean).join(' · ')}</span>
                      <span className={`text-sm ${e.availability === 'sold_out' ? 'text-[#fec84b]' : e.availability === 'open' || e.availability === 'closing_soon' ? 'text-[#3dd98e]' : muted}`}>
                        {t(AVAIL[e.availability] ?? 'member.events.avail.closed')}{e.fromPriceTzs === 0 ? ` · ${t('member.events.free')}` : e.fromPriceTzs ? ` · ${fmt(t('member.events.fromPrice'), { amount: formatTzs(e.fromPriceTzs, locale) })}` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {selected ? <EventPanel key={selected.id} id={selected.id} opts={opts} session={session} onPay={setPaying} onRegistered={() => void load(true)} />
            : <p className={`${card} ${muted}`}>{t('member.events.selectHint')}</p>}
        </div>
      )}
    </>
  );
}

// A place that is held but not paid yet: the way back to its payment (the page was left, or the payment did not go through).
function UnpaidOrders({ orders, onPay, onChanged }: { orders: EventOrderRow[]; onPay: (t: PayTarget) => void; onChanged: () => void }) {
  const { t, locale } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<MemberCode | null>(null);
  // Only while the place is still held: after that the server refuses the payment.
  const open = orders.filter(o => o.totalTzs > 0 && (!o.holdExpiresAt || +new Date(o.holdExpiresAt) > Date.now()));
  const pay = async (o: EventOrderRow) => {
    setBusy(o.id); setError(null);
    try {
      // The payment already started for this order is paid again, never a second one.
      const started = (await eventsApi.order(o.id)).next;
      const id = started?.paymentRequestId ?? (await eventsApi.startPayment(o.id, newIdempotencyKey())).next.paymentRequestId;
      if (!id) { onChanged(); return; }
      onPay({ label: o.event?.title ?? o.reference, amountTzs: o.totalTzs, product: 'EVENT_ORDER', paymentId: id,
        doneTitleKey: 'member.events.registeredTitle', doneBody: t('member.events.registeredBody'), doneHref: MEMBER_ROUTES.events });
    } catch (e) {
      setError(e instanceof MemberApiError ? e.code : 'unknown');
      onChanged();
    } finally { setBusy(null); }
  };
  if (open.length === 0 && !error) return null;
  return (
    <div className="mb-5 flex flex-col gap-3" data-testid="member-events-unpaid">
      {error && <div role="alert" className="rounded-xl bg-[#3a1d14] px-4 py-3 text-sm text-[#ffd2c4]" data-testid="member-events-unpaid-error">{t(errorKey(error))}</div>}
      {open.map(o => (
        <section key={o.id} aria-label={o.event?.title ?? o.reference} className={`${card} flex flex-wrap items-center justify-between gap-4`}>
          <div className="flex min-w-0 flex-col gap-1">
            <strong className="text-base">{o.event?.title ?? o.reference}</strong>
            <span className="text-sm tabular-nums text-[#cbd5e1]">{formatTzs(o.totalTzs, locale)}</span>
            {o.holdExpiresAt && <span className="text-sm text-[#fec84b]">{fmt(t('member.events.holdUntil'), { time: formatDate(o.holdExpiresAt, locale, true) })}</span>}
          </div>
          <button type="button" className={primaryBtn} disabled={busy !== null} onClick={() => void pay(o)} data-testid={`member-event-pay-${o.id}`}>{t('member.events.payTitle')}</button>
        </section>
      ))}
    </div>
  );
}

function EventPanel({ id, opts, session, onPay, onRegistered }: {
  id: string; opts: EventsOptions; session: MemberSession | null; onPay: (t: PayTarget) => void; onRegistered: () => void;
}) {
  const { t, locale } = useApp();
  const [ev, setEv] = useState<EventDetail | null | 'error'>(null);
  const [ticketId, setTicketId] = useState('');
  const parts = (session?.user.displayName || session?.user.name || '').trim().split(/\s+/);
  const [first, setFirst] = useState(parts[0] ?? '');
  const [last, setLast] = useState(parts.slice(1).join(' '));
  const [phone, setPhone] = useState(session?.user.phone ?? '');
  const [dob, setDob] = useState('');
  const [emName, setEmName] = useState('');
  const [emPhone, setEmPhone] = useState('');
  const [kit, setKit] = useState('');
  const [email, setEmail] = useState(session?.user.email ?? '');
  const [gender, setGender] = useState('');
  // The participant fields this event asks for, from the first quote; kept when details change (the quote is redone).
  const [fields, setFields] = useState<Record<string, string>>({});
  const [quote, setQuote] = useState<EventQuote | null>(null);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MemberCode | null>(null);
  const [done, setDone] = useState<'registered' | { waitlist: number | null } | null>(null);
  const orderKey = useRef(newIdempotencyKey());

  useEffect(() => {
    let live = true;
    eventsApi.detail(id).then(d => { if (live) setEv(d); }).catch(() => { if (live) setEv('error'); });
    return () => { live = false; };
  }, [id]);

  if (ev === null) return <p role="status" className={`${card} ${muted}`}>{t('member.loading')}</p>;
  if (ev === 'error') return <p role="alert" className={card}>{t('member.error.load')}</p>;

  const { words } = typeProfile(ev.type);
  const all: Array<TicketType & { category: string; distanceM?: number | null; startsAt?: string | null; remaining?: number | null }> = ev.categories.flatMap(c => c.ticketTypes.map(tt => ({ ...tt, category: c.name, distanceM: c.distanceM, startsAt: c.startsAt, remaining: c.remaining })));
  const chosen = all.find(x => x.id === ticketId) ?? null;
  const soldOut = chosen?.availability === 'sold_out';
  // GET /events/options sends waitlist as { enabled, … }; a ticket type's own state is 'open' only when one can join.
  const canWaitlist = soldOut && opts.waitlist?.enabled === true && chosen?.waitlist?.state === 'open';
  const show = (k: string) => fields[k] === 'required' || fields[k] === 'optional';
  const need = (k: string) => fields[k] === 'required';
  const termsText = localText(ev.terms, locale);
  const refundText = localText(ev.refundPolicy?.text ?? null, locale) || localText(ev.refundPolicy?.generated ?? null, locale);
  const consentText = localText(quote?.consentText?.self, locale);
  const participant = (): Participant => ({
    ticketTypeId: ticketId, firstName: first.trim(), lastName: last.trim(), phone: phone.trim() || undefined, consentBasis: 'self',
    ...(email.trim() && show('email') ? { email: email.trim() } : {}), ...(gender && show('gender') ? { gender } : {}),
    ...(dob ? { dateOfBirth: dob } : {}), ...(emName && emPhone ? { emergencyContact: { name: emName.trim(), phone: emPhone.trim() } } : {}), ...(kit ? { kitSize: kit } : {}),
  });
  const body = () => ({ eventId: ev.id, lines: [{ ticketTypeId: ticketId, quantity: 1 }], participants: [participant()] });
  const total = quote?.quote.totalTzs ?? 0;
  // With the server's event payments off ('none') no place can be confirmed, free ones included: nothing is held on the web.
  const paymentBlocked = (opts.payment ?? 'none') === 'none';
  const problems = quote?.participants?.[0]?.problems ?? [];

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof MemberApiError ? e.code : 'unknown'); } finally { setBusy(false); }
  }
  // Also run before joining a waitlist: it answers the consent text and the fields this event asks for.
  const checkPrice = () => run(async () => {
    setTerms(false);
    try {
      const q = await eventsApi.quote(body());
      setQuote(q);
      if (q.fields) setFields(q.fields);
    } catch (e) {
      // A sold-out ticket type cannot be quoted; the waitlist still shows the event terms.
      if (!(soldOut && e instanceof MemberApiError)) throw e;
    }
  });
  const register = () => run(async () => {
    if (!quote) return;
    const { order } = await eventsApi.place(orderKey.current, { ...body(), acceptedTerms: true, consentTextVersion: quote.consentText?.version ?? opts.consentTextVersion, expectedTotalTzs: quote.quote.totalTzs });
    if (order.status === 'confirmed') { setDone('registered'); onRegistered(); return; }
    // A free place is confirmed by the payment step too (it answers next.payment "none" at once).
    if (order.totalTzs === 0) {
      await eventsApi.startPayment(order.id, newIdempotencyKey());
      setDone('registered'); onRegistered(); return;
    }
    if (opts.payment === 'provider') {
      const r = await eventsApi.startPayment(order.id, newIdempotencyKey());
      if (r.next.payment === 'none' || !r.next.paymentRequestId) { setDone('registered'); onRegistered(); return; }
      onPay({ label: `${ev.title} · ${chosen?.name ?? ''}`, amountTzs: order.totalTzs, product: 'EVENT_ORDER', paymentId: r.next.paymentRequestId,
        doneTitleKey: 'member.events.registeredTitle', doneBody: t('member.events.registeredBody'), doneHref: MEMBER_ROUTES.events });
      return;
    }
    // A member's paid order is paid by the phone prompt only; without it nothing is taken here (the button is not shown then).
    throw new MemberApiError(409, 'feature_disabled');
  });
  const joinWaitlist = () => run(async () => {
    if (!terms) return;
    const r = await eventsApi.joinWaitlist(ev.id, { ticketTypeId: ticketId, participants: [participant()], consent: { accepted: true, textVersion: quote?.consentText?.version ?? opts.consentTextVersion } });
    setDone({ waitlist: r.entry.position ?? null });
  });


  const termsBlock = (
    <div className="flex flex-col gap-2" data-testid="member-event-terms-block">
      {(termsText || refundText) && (
        <details className="rounded-2xl border border-[#1e293b] bg-[#020617] px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold">{t('member.events.readTerms')}</summary>
          {termsText && <div className="mt-3"><h4 className="font-bold">{t('member.events.termsTitle')}</h4><p className="mt-1 whitespace-pre-line text-[#cbd5e1]" data-testid="member-event-terms-text">{termsText}</p></div>}
          {refundText && <div className="mt-3"><h4 className="font-bold">{t('member.events.refundTitle')}</h4><p className="mt-1 whitespace-pre-line text-[#cbd5e1]" data-testid="member-event-refund-text">{refundText}</p></div>}
        </details>
      )}
      {consentText && <p className={`text-sm ${muted}`} data-testid="member-event-consent">{consentText}</p>}
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-[#c8f04a]" data-testid="member-event-terms" />{t('member.events.terms')}</label>
    </div>
  );
  const errBox = error && <div role="alert" className="rounded-xl bg-[#3a1d14] px-4 py-3 text-sm text-[#ffd2c4]" data-testid="member-event-error">{t(errorKey(error))}</div>;
  const field = (label: MessageKey, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1.5 text-sm font-semibold">{t(label)}<input className={input} value={value} onChange={e => { set(e.target.value); setQuote(null); }} {...extra} /></label>
  );

  return (
    <section aria-labelledby="ev-h" className={`${card} flex flex-col gap-4 lg:sticky lg:top-4`} data-testid="member-event-detail">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {ev.heroImageUrl && <img src={ev.heroImageUrl} alt="" className="h-36 w-full rounded-2xl object-cover" />}
      <div className="flex flex-col gap-1">
        <h2 id="ev-h" className="text-2xl font-extrabold">{ev.title}</h2>
        <span className={`text-sm ${muted}`}>{formatDate(ev.startsAt, locale, true)} · {[ev.venue?.name, ev.venue?.city].filter(Boolean).join(', ')}</span>
        {ev.organizer?.name && <span className={`text-sm ${muted}`}>{fmt(t('member.events.organizer'), { name: ev.organizer.name })}</span>}
      </div>
      {(locale === 'sw' ? ev.description?.sw || ev.description?.en : ev.description?.en || ev.description?.sw) && (
        <p className="whitespace-pre-line text-sm text-[#cbd5e1]">{locale === 'sw' ? ev.description?.sw || ev.description?.en : ev.description?.en || ev.description?.sw}</p>
      )}

      {done ? (
        <div className="flex flex-col gap-2 rounded-2xl border-2 border-[#3dd98e] p-4" data-testid="member-event-done" role="status">
          <strong className="text-lg">{done === 'registered' ? t('member.events.registeredTitle') : fmt(t('member.events.waitlistJoined'), { n: done.waitlist ?? t('member.unknown') })}</strong>
          <span className={`text-sm ${muted}`}>{done === 'registered' ? t('member.events.registeredBody') : t('member.events.waitlistBody')}</span>
        </div>
      ) : !opts.registration ? null : (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">{t(wordedKey('member.events.choose', words))}</legend>
            {all.map(x => (
              <label key={x.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 ${ticketId === x.id ? 'border-2 border-[#c8f04a]' : 'border border-[#334155]'}`}>
                <span className="flex items-center gap-3">
                  <input type="radio" name="ev-ticket" checked={ticketId === x.id} onChange={() => { setTicketId(x.id); setQuote(null); setError(null); }} className="h-5 w-5 accent-[#c8f04a]" data-testid={`member-event-ticket-${x.id}`} />
                  <span className="flex flex-col"><strong>{x.category}{x.name && x.name !== x.category ? ` · ${x.name}` : ''}</strong><span className={`text-sm ${muted}`}>{[kmText(x.distanceM, t, locale), words && x.startsAt ? formatDate(x.startsAt, locale, true) : '', words && x.remaining ? fmt(t('member.events.left'), { n: x.remaining }) : ''].filter(Boolean).join(' · ')}</span></span>
                </span>
                <span className="flex flex-col items-end text-sm tabular-nums">
                  <strong>{x.priceTzs === 0 ? t('member.events.free') : formatTzs(x.priceTzs, locale)}</strong>
                  {x.availability === 'sold_out' && <span className="text-[#fec84b]">{t('member.events.soldOut')}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          {chosen && (soldOut && !canWaitlist ? null : (
            <div className="flex flex-col gap-3">
              <h3 className="text-base font-extrabold">{t('member.events.yourDetails')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {field('member.events.firstName', first, setFirst, { autoComplete: 'given-name', 'data-testid': 'member-event-first' } as React.InputHTMLAttributes<HTMLInputElement>)}
                {field('member.events.lastName', last, setLast, { autoComplete: 'family-name', 'data-testid': 'member-event-last' } as React.InputHTMLAttributes<HTMLInputElement>)}
              </div>
              {field('member.events.phone', phone, setPhone, { type: 'tel', autoComplete: 'tel' })}
              {/* Every field the event asks for (required or optional), as the first quote reported them. */}
              {show('email') && field(need('email') ? 'member.events.email' : 'member.events.emailOptional', email, setEmail, { type: 'email', autoComplete: 'email', 'data-testid': 'member-event-email' } as React.InputHTMLAttributes<HTMLInputElement>)}
              {show('dateOfBirth') && field('member.events.dob', dob, setDob, { type: 'date', 'data-testid': 'member-event-dob' } as React.InputHTMLAttributes<HTMLInputElement>)}
              {show('gender') && (
                <label className="flex flex-col gap-1.5 text-sm font-semibold">{t('member.events.gender')}
                  <select className={input} value={gender} onChange={e => { setGender(e.target.value); setQuote(null); }} data-testid="member-event-gender">
                    <option value="">{t('member.events.choose1')}</option>
                    {GENDERS.map(g => <option key={g} value={g}>{t(`member.events.gender.${g}` as MessageKey)}</option>)}
                  </select>
                </label>
              )}
              {show('emergencyContact') && (
                <div className="grid gap-3 sm:grid-cols-2">{field('member.events.emergencyName', emName, setEmName)}{field('member.events.emergencyPhone', emPhone, setEmPhone, { type: 'tel' })}</div>
              )}
              {show('kitSize') && (
                <label className="flex flex-col gap-1.5 text-sm font-semibold">{t('member.events.kitSize')}
                  <select className={input} value={kit} onChange={e => { setKit(e.target.value); setQuote(null); }} data-testid="member-event-kit">
                    <option value="">{t('member.events.choose1')}</option>
                    {KIT_SIZES.map(k => <option key={k} value={k}>{k.toUpperCase()}</option>)}
                  </select>
                </label>
              )}
              <p className={`text-sm ${muted}`}>{t('member.events.selfOnly')}</p>
            </div>
          ))}
          {problems.length > 0 && <ul role="alert" className="flex flex-col gap-1 text-sm text-[#ffd2c4]">{problems.map(p => <li key={`${p.field}-${p.code}`}>{fmt(t('member.events.problem'), { field: FIELD_KEYS[p.field] ? t(FIELD_KEYS[p.field]) : t('member.events.yourDetails') })}</li>)}</ul>}
          {errBox}
          {chosen && canWaitlist && (
            <div className="flex flex-col gap-3">
              <p className={`text-sm ${muted}`}>{t('member.events.waitlistBody')}</p>
              {termsBlock}
              <button type="button" className={`${ghostBtn} self-start`} disabled={busy || !terms || !first.trim() || !last.trim()} onClick={() => void joinWaitlist()} data-testid="member-event-waitlist">{t('member.events.waitlist')}</button>
            </div>
          )}
          {chosen && !soldOut && !quote && (
            <button type="button" className={`${ghostBtn} self-start`} disabled={busy || !first.trim() || !last.trim()} onClick={() => void checkPrice()} data-testid="member-event-quote">{t('member.events.checkPrice')}</button>
          )}
          {quote && (
            <div className="flex flex-col gap-3" data-testid="member-event-quote-result">
              <div className="flex items-center justify-between rounded-2xl border border-[#1e293b] bg-[#020617] px-4 py-3.5">
                <span className="flex flex-col"><strong>{t('member.events.total')}</strong>{quote.quote.feesTzs > 0 && <span className={`text-sm ${muted}`}>{fmt(t('member.events.fees'), { amount: formatTzs(quote.quote.feesTzs, locale) })}</span>}</span>
                <strong className="text-xl tabular-nums">{total === 0 ? t('member.events.free') : formatTzs(total, locale)}</strong>
              </div>
              {termsBlock}
              {paymentBlocked
                ? <p className="rounded-xl bg-[#3a1d14] px-4 py-3 text-sm text-[#ffd2c4]" data-testid="member-event-pay-not-open">{t('member.events.payNotOpen')}</p>
                : <button type="button" className={primaryBtn} disabled={busy || !terms || !quote.valid} onClick={() => void register()} data-testid="member-event-register">
                    {busy ? t('member.events.registering') : total > 0 ? fmt(t('member.events.registerPay'), { amount: formatTzs(total, locale) }) : t('member.events.register')}
                  </button>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Tickets({ tickets }: { tickets: EventTicket[] }) {
  const { t, locale } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [qr, setQr] = useState<{ svg: string; code: string } | null | 'error' | 'revoked' | 'not_issued'>(null);
  const show = async (id: string) => {
    setOpen(id); setQr(null);
    try {
      const r = await eventsApi.ticket(id);
      setQr({ svg: await QRCode.toString(r.qrPayload, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }), code: r.ticket.displayCode });
    } catch (e) { setQr(e instanceof MemberApiError && e.code === 'ticket_not_issued' ? 'not_issued' : e instanceof MemberApiError && e.status === 409 ? 'revoked' : 'error'); }
  };
  if (tickets.length === 0) return <p className={`${card} ${muted}`}>{t('member.events.noTickets')}</p>;
  return (
    <ul className="flex flex-col gap-4" data-testid="member-event-tickets">
      {tickets.map(k => (
        <li key={k.registrationId} className={`${card} grid items-center gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))] ${k.state === 'active' ? 'border-2 border-[#3dd98e]' : ''}`}>
          <div className="flex flex-col gap-2">
            <strong className="text-lg">{k.event.title}</strong>
            <span className={`text-sm ${muted}`}>{formatDate(k.event.startsAt, locale, true)}{k.category?.name ? ` · ${k.category.name}` : ''}</span>
            {k.doorCheckIn && k.state === 'active' && <span className={k.kit?.state === 'collected' ? 'text-sm font-semibold text-[#3dd98e]' : `text-sm ${muted}`} data-testid={`member-event-door-${k.registrationId}`}>{t(k.kit?.state === 'collected' ? 'member.events.checkedIn' : 'member.events.ticketDoor')}</span>}
            {k.displayCode && <span className="font-mono text-sm">{fmt(t('member.events.ticketCode'), { code: k.displayCode })}</span>}
            {k.state === 'active'
              ? <button type="button" className={`${ghostBtn} self-start`} onClick={() => void show(k.registrationId)} data-testid={`member-event-show-${k.registrationId}`}>{t('member.events.showTicket')}</button>
              : <span className="text-sm text-[#fec84b]">{t('member.events.ticketRevoked')}</span>}
          </div>
          {open === k.registrationId && (
            qr === null ? <p role="status" className={muted}>{t('member.loading')}</p>
              : qr === 'revoked' ? <p className="text-[#fec84b]">{t('member.events.ticketRevoked')}</p>
              : qr === 'not_issued' ? <p className="text-[#fec84b]">{t('member.events.ticketNotIssued')}</p>
              : qr === 'error' ? <p role="alert">{t('member.error.load')}</p>
              : (
                <div className="flex flex-col items-center gap-2 rounded-2xl bg-[#f7f5f0] p-4 text-[#101828]" data-testid="member-event-qr">
                  <div role="img" aria-label={t('member.events.ticketAlt')} className="w-full max-w-[200px] bg-white p-1.5 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
                  <span className="font-mono font-bold tracking-wider">{qr.code}</span>
                </div>
              )
          )}
        </li>
      ))}
    </ul>
  );
}
