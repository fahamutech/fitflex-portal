'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { HOUR_SLOTS, joinAvailability, PRESETS, splitAvailability, trainerApi, WEEKDAYS, type AvailabilityEntry, type Weekday } from '@/lib/trainer';
import { fmt } from '@/lib/vendor';
import { Alert, Button, Card, CardContent, EmptyState, PageHeader, Spinner } from '@/components/shared';
import { useApp } from '../../providers';

/**
 * A trainer's weekly hours (the app's weekly-hours editor): one-hour slots, 05:00 to 22:00, per weekday. Hours set
 * for one gym or one date are not edited here and are sent back exactly as stored. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerAvailabilityPage() {
  const { token, t } = useApp();
  const [hours, setHours] = useState<Record<Weekday, string[]> | null>(null);
  const [kept, setKept] = useState<AvailabilityEntry[]>([]);
  const [day, setDay] = useState<Weekday>('monday');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { const me = await trainerApi.me(token); const split = splitAvailability(me.availability); setHours(split.hours); setKept(split.kept); }
    catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!hours) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const change = (next: Record<Weekday, string[]>) => { setHours(next); setError(null); setNotice(null); };
  const toggle = (slot: string) => change({ ...hours, [day]: hours[day].includes(slot) ? hours[day].filter(s => s !== slot) : [...hours[day], slot] });
  const preset = (slots: readonly string[]) => change({ ...hours, [day]: [...slots] });
  const copy = () => change({ ...hours, ...Object.fromEntries(WEEKDAYS.slice(0, 5).map(d => [d, [...hours[day]]])) } as Record<Weekday, string[]>);

  async function save() {
    if (!token || busy || !hours) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await trainerApi.update(token, { availability: joinAvailability(hours, kept) });
      setNotice({ tone: 'success', text: t('tr.hours.saved') });
    } catch (err) {
      if (err instanceof ApiError) setError(t('tr.err.generic'));
      // No answer: it may have been saved. Show what is stored.
      else { setNotice({ tone: 'warning', text: t('tr.hours.unsure') }); await load(); }
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-6" data-testid="tr-hours">
      <PageHeader title={t('tr.hours.title')} description={t('tr.hours.subtitle')} />
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('tr.hours.title')}>
            {WEEKDAYS.map(d => (
              <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => setDay(d)} data-testid={`tr-day-${d}`}
                className={`min-h-11 rounded-full border px-4 text-sm font-medium ${d === day ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-50)] text-[var(--color-fg-primary)]' : 'border-[var(--color-border-secondary)] text-[var(--color-fg-secondary)]'}`}>
                {t(`tr.hours.day.${d}` as MessageKey)}{hours[d].length > 0 && <span className="ml-1 text-xs text-[var(--color-fg-tertiary)]">· {fmt(t('tr.hours.count'), { n: hours[d].length })}</span>}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => preset(PRESETS.mornings)} data-testid="tr-preset-mornings">{t('tr.hours.mornings')}</Button>
            <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => preset(PRESETS.evenings)} data-testid="tr-preset-evenings">{t('tr.hours.evenings')}</Button>
            <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => preset([])} data-testid="tr-preset-off">{t('tr.hours.dayOff')}</Button>
            <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={copy} data-testid="tr-copy-weekdays">{t('tr.hours.copy')}</Button>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" data-testid="tr-slots">
            {HOUR_SLOTS.map(slot => {
              const on = hours[day].includes(slot);
              return (
                <button key={slot} type="button" aria-pressed={on} onClick={() => toggle(slot)} data-testid={`tr-slot-${slot}`}
                  className={`min-h-11 rounded-[var(--radius-lg)] border text-sm tabular-nums ${on ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-500)] font-semibold text-[var(--color-fg-primary)]' : 'border-[var(--color-border-secondary)] text-[var(--color-fg-secondary)]'}`}>
                  {slot}
                </button>
              );
            })}
          </div>
          {kept.length > 0 && <p className="text-xs text-[var(--color-fg-quaternary)]" data-testid="tr-kept">{fmt(t('tr.hours.kept'), { n: kept.length })}</p>}
        </CardContent>
      </Card>
      {error && <div data-testid="tr-error"><Alert tone="error">{error}</Alert></div>}
      {notice && <div role="status" data-testid="tr-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <Button size="lg" loading={busy} onClick={save} data-testid="tr-hours-save">{t('tr.hours.save')}</Button>
    </div>
  );
}
