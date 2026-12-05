'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { MessageKey } from '@/lib/i18n';
import {
  MAX_PLAN_SESSIONS, PLAN_DAYS_PER_WEEK, PLAN_WEEKS, REST, SUGGESTED, trainerPlans, trainerWorkouts,
  type MadePlan, type WorkoutTemplate,
} from '@/lib/trainer';
import { errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, CardHeader, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { useApp } from '../../app/providers';

type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const TONE: Record<string, 'success' | 'warning' | 'gray' | 'brand' | 'danger'> = { offered: 'warning', active: 'success', completed: 'brand', cancelled: 'gray', declined: 'gray' };
const isOpen = (p: MadePlan) => p.status === 'offered' || p.status === 'active';
const REFUSALS: Record<string, MessageKey> = {
  invalid_days: 'tr.tp.err.needDay', no_suggestion_for_day: 'tr.tp.err.stale', plan_not_found: 'tr.tp.err.plan', invalid_saved_workout: 'tr.tp.err.savedWorkout',
  not_editable: 'tr.tp.err.notEditable', invalid_duration_weeks: 'tr.tp.err.weeks', nothing_to_update: 'tr.tp.err.nothing', not_active: 'tr.cl.err.notActive', not_found: 'tr.tp.err.notEditable',
};

/**
 * The training plans a trainer has made for one client (the app's plan block on the client page and its plan page):
 * make a plan from saved workouts and FitFlex's suggested sessions, send it as an offer the client must accept,
 * change it, take the offer back or stop the plan. `onNotice` shows the outcome on the client page.
 */
export function TrainerTrainingPlans({ clientId, name, onNotice }: { clientId: string; name: string; onNotice: (n: Notice | null) => void }) {
  const { token, t } = useApp();
  const [plans, setPlans] = useState<MadePlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<null | { existing: MadePlan | null }>(null);
  const [ending, setEnding] = useState<MadePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { setPlans(await trainerPlans.list(token, clientId)); } catch { setFailed(true); }
  }, [token, clientId]);
  useEffect(() => { void load(); }, [load]);

  async function end() {
    if (!token || !ending || lock.current) return;
    const offered = ending.status === 'offered';
    lock.current = true; setBusy(true); onNotice(null);
    try { await trainerPlans.cancel(token, ending.id); onNotice({ tone: 'success', text: t(offered ? 'tr.tp.withdrawn' : 'tr.tp.stopped') }); }
    catch (err) { onNotice(err instanceof ApiError ? { tone: 'error', text: t(REFUSALS[errorCode(err) ?? ''] ?? 'tr.err.generic') } : { tone: 'warning', text: t('tr.unsure') }); }
    finally { setEnding(null); await load(); lock.current = false; setBusy(false); }
  }

  const line = (p: MadePlan) => [
    fmt(t('tr.tp.weeks'), { n: p.durationWeeks }), fmt(t('tr.tp.daysAWeek'), { n: p.daysPerWeek }),
    p.progress ? fmt(t('tr.tp.sessionsDone'), { n: p.progress.completed, total: p.progress.sessions }) : null,
    p.progress?.missed ? fmt(t('tr.tp.missed'), { n: p.progress.missed }) : null,
  ].filter(Boolean).join(' · ');
  const status = (p: MadePlan) => <Badge tone={TONE[p.status] ?? 'gray'}>{fmt(t(`tr.tp.status.${p.status}` as MessageKey), { name })}</Badge>;
  const latest = plans?.[0] ?? null;
  const open = latest && isOpen(latest);

  return (
    <Card>
      <CardHeader><h2 className="font-semibold">{t('tr.tp.section')}</h2></CardHeader>
      <CardContent className="space-y-3 text-sm" data-testid="tr-plans">
        {failed ? <Alert tone="error">{t('tr.tp.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert>
          : plans == null ? <Spinner className="h-5 w-5" />
          : (
            <>
              {!latest ? <p className="text-[var(--color-fg-quaternary)]" data-testid="tr-plan-none">{fmt(t('tr.tp.none'), { name })}</p> : (
                <div className="space-y-1" data-testid={`tr-plan-${latest.id}`}>
                  <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{latest.name}</span><span data-testid="tr-plan-status">{status(latest)}</span></p>
                  <p className="text-[var(--color-fg-tertiary)]">{line(latest)}</p>
                  {latest.note && <p className="text-[var(--color-fg-tertiary)]">{latest.note}</p>}
                  {latest.status === 'active' && !latest.progress && <p className="text-xs text-[var(--color-fg-quaternary)]">{fmt(t('tr.tp.progressNotShared'), { name })}</p>}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="min-h-11" onClick={() => { onNotice(null); setForm({ existing: null }); }} data-testid="tr-plan-make">{t(open ? 'tr.tp.makeAnother' : 'tr.tp.make')}</Button>
                {open && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => { onNotice(null); setForm({ existing: latest }); }} data-testid="tr-plan-edit">{t('tr.tp.edit')}</Button>}
                {open && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setEnding(latest)} data-testid="tr-plan-end">{t(latest.status === 'offered' ? 'tr.tp.withdraw' : 'tr.tp.stop')}</Button>}
              </div>
              {latest?.status === 'offered' && <p className="text-xs text-[var(--color-fg-quaternary)]">{t('tr.tp.makeAnotherNote')}</p>}
              {plans.length > 1 && (
                <div className="border-t border-[var(--color-border-secondary)] pt-3" data-testid="tr-plan-earlier">
                  <p className="mb-1 text-xs uppercase tracking-wide text-[var(--color-fg-quaternary)]">{t('tr.tp.earlier')}</p>
                  {plans.slice(1).map(p => <p key={p.id} className="flex flex-wrap items-center gap-2 py-0.5"><span>{p.name}</span>{status(p)}<span className="text-[var(--color-fg-tertiary)]">{line(p)}</span></p>)}
                </div>
              )}
            </>
          )}
      </CardContent>
      {ending && (
        <ConfirmDialog open onClose={() => { if (!busy) setEnding(null); }} onConfirm={end} busy={busy}
          title={t(ending.status === 'offered' ? 'tr.tp.withdraw.title' : 'tr.tp.stop.title')}
          description={fmt(t(ending.status === 'offered' ? 'tr.tp.withdraw.body' : 'tr.tp.stop.body'), { name })}
          confirmLabel={t(ending.status === 'offered' ? 'tr.tp.withdraw' : 'tr.tp.stop')} cancelLabel={t('common.cancel')} />
      )}
      {form && <PlanForm clientId={clientId} name={name} existing={form.existing} onClose={() => setForm(null)} onDone={async (n) => { setForm(null); onNotice(n); await load(); }} />}
    </Card>
  );
}

/** Lay out a week (rest, a saved workout, or FitFlex's session per weekday) for a number of weeks, then send or save it. */
function PlanForm({ clientId, name, existing, onClose, onDone }: { clientId: string; name: string; existing: MadePlan | null; onClose: () => void; onDone: (n: Notice) => void }) {
  const { token, t, locale } = useApp();
  const [saved, setSaved] = useState<WorkoutTemplate[] | null>(null);
  const [planName, setPlanName] = useState(existing?.name ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [weeks, setWeeks] = useState<number>(existing?.durationWeeks ?? 4);
  const [days, setDays] = useState<Record<number, string>>(() => Object.fromEntries(WEEKDAYS.map(d => [d, REST])));
  const [suggestion, setSuggestion] = useState<Record<number, string>>({});
  const [suggestDays, setSuggestDays] = useState<number>(3);
  const [usedPrefs, setUsedPrefs] = useState<boolean | null>(null);
  // A new plan always sends its week; a change sends it only when the week was touched, so a rename never reschedules.
  const [weekChanged, setWeekChanged] = useState(!existing);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  // Saved workouts first; then an existing plan opens on the week as it was laid out (by id, else by name).
  useEffect(() => {
    if (!token) return;
    let live = true;
    trainerWorkouts.templates(token).catch(() => [] as WorkoutTemplate[]).then(rows => {
      if (!live) return;
      setSaved(rows);
      if (!existing) return;
      const next: Record<number, string> = Object.fromEntries(WEEKDAYS.map(d => [d, REST]));
      const names: Record<number, string> = {};
      for (const d of existing.layout ?? []) {
        if (d.suggested) { next[d.day] = SUGGESTED; names[d.day] = d.name; continue; }
        const match = rows.find(p => (d.planId ? p.id === d.planId : p.name === d.name));
        if (match) next[d.day] = match.id;
      }
      setDays(next); setSuggestion(names);
      if (Object.keys(names).length) setSuggestDays(Math.min(6, Math.max(2, existing.daysPerWeek)));
    });
    return () => { live = false; };
  }, [token, existing]);

  const preferences = { daysPerWeek: suggestDays };
  const lang = locale === 'sw' ? 'sw' : 'en';

  async function suggest() {
    if (!token || suggesting) return;
    setSuggesting(true); setError(null);
    try {
      const res = await trainerPlans.suggest(token, clientId, { durationWeeks: weeks, preferences, lang });
      const names: Record<number, string> = Object.fromEntries((res.days ?? []).filter(s => Number.isInteger(s.day)).map(s => [s.day, s.name]));
      setSuggestion(names); setUsedPrefs(res.usedClientPreferences === true); setWeekChanged(true);
      // FitFlex's days take its sessions; the trainer's own choices on other days stay as they are.
      setDays(cur => Object.fromEntries(WEEKDAYS.map(d => [d, d in names ? SUGGESTED : cur[d] === SUGGESTED ? REST : cur[d]])));
    } catch { setError(t('tr.tp.suggest.failed')); }
    finally { setSuggesting(false); }
  }

  async function save() {
    if (!token || lock.current) return;
    const training = WEEKDAYS.filter(d => days[d] !== REST);
    if (training.length === 0) return setError(t('tr.tp.err.needDay'));
    if (training.length > MAX_PLAN_SESSIONS) return setError(t('tr.tp.err.tooManyDays'));
    const week = { durationWeeks: weeks, preferences, lang, days: training.map(d => (days[d] === SUGGESTED ? { day: d, suggested: true } : { day: d, planId: days[d] })) };
    const nameText = planName.trim(), noteText = note.trim();
    lock.current = true; setBusy(true); setError(null);
    try {
      if (existing) await trainerPlans.edit(token, existing.id, { ...(nameText ? { name: nameText } : {}), note: noteText || null, ...(weekChanged ? week : {}) });
      else await trainerPlans.offer(token, clientId, { ...(nameText ? { name: nameText } : {}), ...(noteText ? { note: noteText } : {}), ...week });
      onDone({ tone: 'success', text: fmt(t(existing ? 'tr.tp.saved' : 'tr.tp.sent'), { name }) });
    } catch (err) {
      if (err instanceof ApiError) setError(t(REFUSALS[errorCode(err) ?? ''] ?? 'tr.err.generic'));
      // No answer: it may have gone through. Not sent again by the page; the plans are reloaded.
      else onDone({ tone: 'warning', text: t('tr.unsure') });
    } finally { lock.current = false; setBusy(false); }
  }

  const pickDay = (d: number, value: string) => { setDays(cur => ({ ...cur, [d]: value })); setWeekChanged(true); setError(null); };
  const weekChoices = [...new Set<number>([...PLAN_WEEKS, weeks])].sort((a, b) => a - b);
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={existing ? t('tr.tp.form.edit') : fmt(t('tr.tp.form.new'), { name })} testId="tr-plan-form" size="lg" sheetOnMobile>
      <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-4 max-sm:max-h-none">
        {existing?.status === 'active' && <Alert tone="info">{fmt(t('tr.tp.form.editActive'), { name })}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('tr.tp.name')} hint={existing ? undefined : t('tr.tp.nameHint')}><Input value={planName} onChange={e => setPlanName(e.target.value)} maxLength={80} data-testid="tr-plan-name" /></Field>
          <Field label={t('tr.tp.length')}>
            <Select value={String(weeks)} onChange={e => { setWeeks(Number(e.target.value)); setWeekChanged(true); setError(null); }} data-testid="tr-plan-weeks">
              {weekChoices.map(w => <option key={w} value={w}>{fmt(t('tr.tp.weeks'), { n: w })}</option>)}
            </Select>
          </Field>
        </div>

        <div className="space-y-3 rounded-2xl border border-[var(--color-border-secondary)] p-4">
          <p className="font-medium">{t('tr.tp.suggest.title')}</p>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{t('tr.tp.suggest.body')}</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('tr.tp.suggest.days')}>
              <Select value={String(suggestDays)} onChange={e => setSuggestDays(Number(e.target.value))} data-testid="tr-plan-suggest-days">{PLAN_DAYS_PER_WEEK.map(d => <option key={d} value={d}>{d}</option>)}</Select>
            </Field>
            <Button variant="secondary" className="min-h-11" onClick={suggest} disabled={suggesting || busy} data-testid="tr-plan-suggest">{suggesting ? <Spinner className="h-4 w-4" /> : <Sparkles aria-hidden="true" className="h-4 w-4" />}{t('tr.tp.suggest.go')}</Button>
          </div>
          {usedPrefs != null && <p className="text-xs text-[var(--color-fg-quaternary)]" data-testid="tr-plan-suggest-note">{fmt(t(usedPrefs ? 'tr.tp.suggest.used' : 'tr.tp.suggest.generic'), { name })}</p>}
        </div>

        <fieldset className="space-y-2">
          <legend className="font-medium">{t('tr.tp.week')}</legend>
          {saved == null ? <Spinner className="h-5 w-5" /> : (
            <>
              {saved.length === 0 && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="tr-plan-no-saved">{t('tr.tp.noSaved')}</p>}
              {WEEKDAYS.map(d => (
                <label key={d} className="grid items-center gap-2 sm:grid-cols-[8rem_1fr]">
                  <span className="text-sm">{t(`tr.tp.day.${d}` as MessageKey)}</span>
                  <Select value={days[d]} onChange={e => pickDay(d, e.target.value)} data-testid={`tr-plan-day-${d}`}>
                    <option value={REST}>{t('tr.tp.rest')}</option>
                    {(suggestion[d] || days[d] === SUGGESTED) && <option value={SUGGESTED}>{suggestion[d] ? fmt(t('tr.tp.fitflex'), { name: suggestion[d] }) : t('tr.tp.fitflexPlain')}</option>}
                    {saved.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </label>
              ))}
            </>
          )}
        </fieldset>

        <Field label={fmt(t('tr.tp.note'), { name })}><Textarea rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={500} data-testid="tr-plan-note" /></Field>
        {!existing && <p className="text-xs text-[var(--color-fg-quaternary)]">{fmt(t('tr.tp.sendNote'), { name })}</p>}
        {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-plan-error">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="secondary" className="min-h-11" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button className="min-h-11" onClick={save} disabled={busy || saved == null} data-testid="tr-plan-save">{busy && <Spinner className="h-4 w-4" />}{existing ? t('tr.tp.save') : fmt(t('tr.tp.send'), { name })}</Button>
      </DialogFooter>
    </Dialog>
  );
}
