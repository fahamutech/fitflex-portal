'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { money } from '@/lib/admin-utils';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import {
  bookingAsSession, offered, startOf, trainerApi, trainerWork,
  type ScheduleDay, type TrainerEarnings, type TrainerMe, type TrainerSession,
} from '@/lib/trainer';
import { addDays, dayMonth, eatDay, eatToday, errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, PageHeader, Select, Spinner } from '@/components/shared';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { useApp } from '../../providers';

type T = (key: MessageKey) => string;
type Step = 'complete' | 'noShow' | 'cancel';
type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
const TONE: Record<string, 'success' | 'warning' | 'danger' | 'gray' | 'brand'> = {
  confirmed: 'brand', completed: 'success', no_show: 'warning', cancelled: 'gray', payment_pending: 'warning', payment_rejected: 'danger', scheduled: 'gray',
};
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Refusals the page explains itself; anything else is the generic message. */
const REFUSALS: Record<string, MessageKey> = {
  booking_not_confirmable: 'tr.ses.err.changed', booking_not_confirmed: 'tr.ses.err.changed', booking_not_cancellable: 'tr.ses.err.changed',
  session_not_started: 'tr.ses.err.notStarted', no_show_window_passed: 'tr.ses.err.windowPassed', session_already_started: 'tr.ses.err.started',
  payment_in_progress: 'tr.ses.err.paying', booking_on_trainer_statement: 'tr.ses.err.onStatement', feature_disabled: 'tr.ses.err.unavailable',
  booking_not_found: 'tr.ses.err.notFound',
};

const nameOf = (s: TrainerSession, t: T) => s.member?.displayName || s.customerName || t('tr.ses.walkIn');
const placeOf = (s: TrainerSession) => s.gym?.name || s.locationLabel || '';

/**
 * A trainer's sessions (the app's Sessions page and its sheets): the day's bookings and recorded sessions, completing,
 * no-show and cancelling a booking, recording a walk-in session, earnings, and the next three weeks. Every button
 * sends one request; the server decides each time. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerSessionsPage() {
  const { token, t, locale } = useApp();
  const [tab, setTab] = useState<'day' | 'all'>('day');
  const [date, setDate] = useState(() => eatToday());
  const [sessions, setSessions] = useState<TrainerSession[] | null>(null);
  const [bookings, setBookings] = useState<TrainerSession[] | null>(null);
  const [past, setPast] = useState(false);
  const [earnings, setEarnings] = useState<TrainerEarnings | null>(null);
  const [days, setDays] = useState<ScheduleDay[] | null>(null);
  const [me, setMe] = useState<TrainerMe | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ask, setAsk] = useState<{ step: Step; session: TrainerSession } | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const loadDay = useCallback(async (day: string) => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setSessions((await trainerWork.sessions(token, day)).sessions); } catch { setFailed(true); }
  }, [token]);
  /** Earnings, the three-week view and the bookings list: figures beside the day, so a failure here leaves the day usable. */
  const loadAround = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    const [e, s, b] = await Promise.allSettled([trainerWork.earnings(token), trainerWork.schedule(token), trainerWork.bookings(token)]);
    if (e.status === 'fulfilled') setEarnings(e.value);
    if (s.status === 'fulfilled') setDays(s.value.days);
    if (b.status === 'fulfilled') setBookings(b.value.map(bookingAsSession));
  }, [token]);
  useEffect(() => { setSessions(null); void loadDay(date); }, [loadDay, date]);
  useEffect(() => { void loadAround(); }, [loadAround]);
  useEffect(() => { if (TRAINER_PORTAL && token) trainerApi.me(token).then(setMe).catch(() => undefined); }, [token]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;

  const reload = () => Promise.all([loadDay(date), loadAround()]);
  const when = (s: TrainerSession) => `${eatDay(s.date, locale)}${s.slot ? `, ${s.slot}` : ''}`;

  async function run() {
    if (!token || !ask || lock.current) return;
    const { step, session } = ask;
    lock.current = true; setBusy(true); setNotice(null);
    try {
      if (step === 'complete') await trainerWork.complete(token, session.id);
      else if (step === 'noShow') await trainerWork.noShow(token, session.id);
      const cancelled = step === 'cancel' ? await trainerWork.cancel(token, session.id) : null;
      setNotice({ tone: 'success', text: t(step === 'cancel' ? (cancelled?.refund ? 'tr.ses.cancel.doneRefund' : 'tr.ses.cancel.done') : `tr.ses.${step}.done` as MessageKey) });
    } catch (err) {
      if (err instanceof ApiError) setNotice({ tone: 'error', text: t(REFUSALS[errorCode(err) ?? ''] ?? 'tr.err.generic') });
      // No answer: it may have gone through. Never sent again by the page; the list shows what is stored.
      else setNotice({ tone: 'warning', text: t('tr.ses.unsure') });
    } finally {
      setAsk(null);
      await reload();
      lock.current = false; setBusy(false);
    }
  }

  const row = (s: TrainerSession, withDate: boolean) => {
    const can = offered(s);
    return (
      <li key={`${s.source}-${s.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-testid={`tr-session-${s.id}`}>
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-medium text-[var(--color-fg-primary)]">{nameOf(s, t)}</p>
          <p className="text-sm text-[var(--color-fg-tertiary)]">
            {[withDate ? eatDay(s.date, locale) : null, s.slot || t('tr.ses.noTime'), placeOf(s), s.source === 'manual' ? t('tr.ses.recorded') : null].filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className="tabular-nums text-sm font-medium">{money(s.amountTzs)}</span>
        <span data-testid={`tr-session-status-${s.id}`}><Badge tone={TONE[s.status] ?? 'gray'}>{t(`tr.ses.status.${s.status}` as MessageKey)}</Badge></span>
        {(can.complete || can.noShow || can.cancel) && (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {can.complete && <Button size="sm" className="min-h-11" onClick={() => setAsk({ step: 'complete', session: s })} data-testid={`tr-complete-${s.id}`}>{t('tr.ses.complete')}</Button>}
            {can.noShow && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setAsk({ step: 'noShow', session: s })} data-testid={`tr-noshow-${s.id}`}>{t('tr.ses.noShow')}</Button>}
            {can.cancel && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setAsk({ step: 'cancel', session: s })} data-testid={`tr-cancel-${s.id}`}>{t('tr.ses.cancel')}</Button>}
          </div>
        )}
      </li>
    );
  };

  const now = Date.now();
  const listed = (bookings ?? []).filter(b => { const start = startOf(b.date, b.slot); return past ? !(start > now) : start > now; })
    .sort((a, b) => (past ? -1 : 1) * `${a.date} ${a.slot}`.localeCompare(`${b.date} ${b.slot}`));
  const busyDays = (days ?? []).filter(d => d.slots.some(s => s.status === 'booked'));
  const noHours = days != null && days.every(d => d.slots.length === 0);

  return (
    <div className="space-y-6" data-testid="tr-sessions">
      <PageHeader
        title={t('tr.ses.title')} description={t('tr.ses.subtitle')}
        actions={<Button className="min-h-11" onClick={() => { setNotice(null); setRecording(true); }} data-testid="tr-record-open"><Plus aria-hidden="true" className="h-4 w-4" />{t('tr.rec.open')}</Button>}
      />
      {notice && <div data-testid="tr-ses-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}

      <Card>
        <CardHeader><h2 className="font-semibold">{t('tr.earn.title')}</h2></CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-3" data-testid="tr-earnings">
          {earnings == null ? <Spinner className="h-5 w-5" /> : (
            <>
              <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('tr.earn.total')}</p><p className="text-lg font-semibold tabular-nums" data-testid="tr-earn-total">{money(earnings.totalTzs)}</p></div>
              <div><p className="text-xs text-[var(--color-fg-tertiary)]">{fmt(t('tr.earn.bookings'), { n: earnings.bookingCount })}</p><p className="font-medium tabular-nums">{money(earnings.bookingTzs)}</p></div>
              <div><p className="text-xs text-[var(--color-fg-tertiary)]">{fmt(t('tr.earn.manual'), { n: earnings.manualSessionCount })}</p><p className="font-medium tabular-nums">{money(earnings.manualTzs)}</p></div>
              <p className="text-xs text-[var(--color-fg-quaternary)] sm:col-span-3">{t('tr.earn.hint')}</p>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2" role="tablist" aria-label={t('tr.ses.title')}>
        {(['day', 'all'] as const).map(k => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`tr-tab-${k}`}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium ${tab === k ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-50)] text-[var(--color-brand-700)]' : 'border-[var(--color-border-secondary)] text-[var(--color-fg-secondary)]'}`}>
            {t(`tr.ses.tab.${k}` as MessageKey)}
          </button>
        ))}
      </div>

      {tab === 'day' ? (
        <>
          <Card className="p-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border-secondary)] px-4 py-3">
              <Button variant="secondary" size="sm" className="min-h-11 min-w-11" aria-label={t('tr.ses.prev')} onClick={() => setDate(addDays(date, -1))} data-testid="tr-day-prev"><ChevronLeft aria-hidden="true" className="h-4 w-4" /></Button>
              <Input type="date" aria-label={t('tr.ses.date')} value={date} onChange={e => { if (DAY_RE.test(e.target.value)) setDate(e.target.value); }} className="!w-44" data-testid="tr-day-input" />
              <Button variant="secondary" size="sm" className="min-h-11 min-w-11" aria-label={t('tr.ses.next')} onClick={() => setDate(addDays(date, 1))} data-testid="tr-day-next"><ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
              {date !== eatToday() && <Button variant="link" className="min-h-11" onClick={() => setDate(eatToday())} data-testid="tr-day-today">{t('tr.ses.today')}</Button>}
            </div>
            {failed ? <div className="p-4" data-testid="tr-failed"><Alert tone="error">{t('tr.ses.loadFailed')} <button className="underline" onClick={() => loadDay(date)}>{t('tr.retry')}</button></Alert></div>
              : sessions == null ? <div className="flex justify-center p-8"><Spinner className="h-6 w-6" /></div>
              : sessions.length === 0 ? <div className="p-4" data-testid="tr-day-empty"><EmptyState title={t('tr.ses.none')} /></div>
              : <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="tr-day-list">{sessions.map(s => row(s, false))}</ul>}
          </Card>

          <Card>
            <CardHeader><h2 className="font-semibold">{t('tr.ses.upcoming')}</h2></CardHeader>
            <CardContent className="space-y-2 text-sm" data-testid="tr-upcoming">
              {days == null ? <Spinner className="h-5 w-5" />
                : noHours ? <p>{t('tr.ses.upcoming.noHours')} <Link className="underline" href="/trainer/availability/">{t('tr.ses.upcoming.setHours')}</Link></p>
                : busyDays.length === 0 ? <p className="text-[var(--color-fg-quaternary)]">{t('tr.ses.upcoming.none')}</p>
                : (
                  <ul className="divide-y divide-[var(--color-border-secondary)]">
                    {busyDays.map(d => {
                      const booked = d.slots.filter(s => s.status === 'booked');
                      return (
                        <li key={d.date}>
                          <button type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 py-2 text-left" onClick={() => setDate(d.date)} data-testid={`tr-upcoming-${d.date}`}>
                            <span><span className="font-medium">{dayMonth(d.date, locale)}</span> <span className="text-[var(--color-fg-tertiary)]">{booked.map(s => `${s.slot} ${s.booking?.member?.displayName ?? ''}`.trim()).join(', ')}</span></span>
                            <span className="text-xs text-[var(--color-fg-quaternary)]">{fmt(t('tr.ses.upcoming.day'), { booked: booked.length, open: d.slots.filter(s => s.status === 'available').length })}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card className="p-0">
          <div className="flex gap-2 border-b border-[var(--color-border-secondary)] px-4 py-3">
            {[false, true].map(p => (
              <Button key={String(p)} size="sm" variant={past === p ? 'primary' : 'secondary'} className="min-h-11" aria-pressed={past === p} onClick={() => setPast(p)} data-testid={p ? 'tr-all-past' : 'tr-all-upcoming'}>{t(p ? 'tr.ses.all.past' : 'tr.ses.all.upcoming')}</Button>
            ))}
          </div>
          {bookings == null ? <div className="flex justify-center p-8"><Spinner className="h-6 w-6" /></div>
            : listed.length === 0 ? <div className="p-4" data-testid="tr-all-empty"><EmptyState title={t('tr.ses.all.none')} /></div>
            : <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="tr-all-list">{listed.map(s => row(s, true))}</ul>}
        </Card>
      )}

      {ask && (
        <ConfirmDialog
          open onClose={() => { if (!busy) setAsk(null); }} onConfirm={run} busy={busy} tone={ask.step === 'complete' ? 'primary' : 'danger'}
          title={t(`tr.ses.${ask.step}.title` as MessageKey)}
          description={fmt(t(`tr.ses.${ask.step}.body` as MessageKey), { name: nameOf(ask.session, t), when: when(ask.session) })}
          confirmLabel={t(`tr.ses.${ask.step}` as MessageKey)} cancelLabel={t(ask.step === 'cancel' ? 'tr.ses.cancel.keep' : 'common.cancel')}
        />
      )}
      {recording && <RecordSession date={date} me={me} onClose={() => setRecording(false)} onDone={async (n) => { setRecording(false); setNotice(n); await reload(); }} />}
    </div>
  );
}

/** Record a session for a client who did not book through FitFlex (the app's add-session sheet), on the day shown. */
function RecordSession({ date, me, onClose, onDone }: { date: string; me: TrainerMe | null; onClose: () => void; onDone: (n: Notice) => void }) {
  const { token, t, locale } = useApp();
  const gyms = me?.gyms ?? [];
  const [form, setForm] = useState({ name: '', email: '', phone: '', slot: '', amount: '', where: 'my_gym', gymId: gyms[0]?.id ?? '', place: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => { setForm(f => ({ ...f, [k]: e.target.value })); setError(null); };

  async function save() {
    if (!token || lock.current) return;
    const name = form.name.trim(), email = form.email.trim(), phone = form.phone.trim(), place = form.place.trim(), amount = form.amount.trim();
    if (!name && !email && !phone) return setError(t('tr.rec.err.contact'));
    if (form.where !== 'my_gym' && !place) return setError(t('tr.rec.err.place'));
    if (amount && !/^\d{1,9}$/.test(amount)) return setError(t('tr.rec.err.amount'));
    lock.current = true; setBusy(true); setError(null);
    try {
      await trainerWork.record(token, {
        ...(name ? { customerName: name } : {}), ...(email ? { customerEmail: email } : {}), ...(phone ? { customerPhone: phone } : {}),
        date, ...(form.slot ? { slot: form.slot } : {}), ...(amount ? { amountTzs: Number(amount) } : {}),
        locationType: form.where, ...(form.where === 'my_gym' ? (form.gymId ? { gymId: form.gymId } : {}) : { locationLabel: place }),
      });
      onDone({ tone: 'success', text: t('tr.rec.saved') });
    } catch (err) {
      if (err instanceof ApiError) {
        const code = errorCode(err);
        setError(t(code === 'customer_contact_required' ? 'tr.rec.err.contact' : code === 'location_required' ? 'tr.rec.err.place'
          : code === 'my_gym_required' ? 'tr.rec.err.noGym' : code === 'gym_not_linked' || code === 'gym_not_found' ? 'tr.rec.err.gymNotLinked' : 'tr.err.generic'));
      // No answer: it may have been saved, and saving again would record it twice. Close and show what is stored.
      } else onDone({ tone: 'warning', text: t('tr.ses.unsure') });
    } finally { lock.current = false; setBusy(false); }
  }

  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={fmt(t('tr.rec.title'), { date: eatDay(date, locale) })} description={t('tr.rec.body')} testId="tr-record" sheetOnMobile>
      <div className="grid gap-4 px-6 py-4 sm:grid-cols-2">
        <Field label={t('tr.rec.name')}><Input value={form.name} onChange={set('name')} maxLength={120} data-testid="tr-rec-name" /></Field>
        <Field label={t('tr.rec.phone')}><Input type="tel" value={form.phone} onChange={set('phone')} maxLength={20} data-testid="tr-rec-phone" /></Field>
        <Field label={t('tr.rec.email')}><Input type="email" value={form.email} onChange={set('email')} maxLength={160} data-testid="tr-rec-email" /></Field>
        <Field label={t('tr.rec.time')}><Input type="time" value={form.slot} onChange={set('slot')} data-testid="tr-rec-time" /></Field>
        <Field label={t('tr.rec.amount')}><Input inputMode="numeric" value={form.amount} onChange={set('amount')} maxLength={9} data-testid="tr-rec-amount" /></Field>
        <Field label={t('tr.rec.where')}>
          <Select value={form.where} onChange={set('where')} data-testid="tr-rec-where">
            {(['my_gym', 'other_gym', 'other_location'] as const).map(w => <option key={w} value={w}>{t(`tr.rec.where.${w}` as MessageKey)}</option>)}
          </Select>
        </Field>
        {form.where === 'my_gym' && gyms.length > 1 && (
          <Field label={t('tr.rec.gym')}><Select value={form.gymId} onChange={set('gymId')} data-testid="tr-rec-gym">{gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</Select></Field>
        )}
        {form.where !== 'my_gym' && <Field label={t('tr.rec.place')} required><Input value={form.place} onChange={set('place')} maxLength={120} data-testid="tr-rec-place" /></Field>}
        {error && <p className="text-sm text-[var(--color-error-700)] sm:col-span-2" role="alert" data-testid="tr-rec-error">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="secondary" className="min-h-11" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button className="min-h-11" onClick={save} disabled={busy} data-testid="tr-rec-save">{busy && <Spinner className="h-4 w-4" />}{t('tr.rec.save')}</Button>
      </DialogFooter>
    </Dialog>
  );
}
