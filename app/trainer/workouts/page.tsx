'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Library, Plus, Trash2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import {
  AREA_GROUPS, areaLabel, fromLibrary, isPlainId, MAX_TEMPLATE_EXERCISES, MUSCLE_GROUPS, trainerWorkouts, WORKOUT_TYPES,
  type LibraryExercise, type TemplateExercise, type WorkoutTemplate,
} from '@/lib/trainer';
import { errorCode, fmt } from '@/lib/vendor';
import { Alert, Button, Card, CardContent, EmptyState, Field, Input, PageHeader, Select, Spinner, Textarea } from '@/components/shared';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { useApp } from '../../providers';

type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
/** An exercise as it is being typed. `libraryName` is the name the library exercise had when it was picked. */
type Draft = { key: number; name: string; libraryId?: string; libraryName?: string; muscle: string; by: 'reps' | 'time'; sets: string; count: string; weight: boolean; instructions: string };
let nextKey = 1;
const blank = (): Draft => ({ key: nextKey++, name: '', muscle: '', by: 'reps', sets: '3', count: '10', weight: false, instructions: '' });
const toDraft = (e: TemplateExercise): Draft => ({
  key: nextKey++, name: e.exerciseName, libraryId: e.libraryId, libraryName: e.libraryId ? e.exerciseName.trim() : undefined, muscle: e.muscleGroup ?? '',
  by: e.reps == null && e.duration != null ? 'time' : 'reps', sets: String(e.sets ?? 1), count: String((e.reps ?? e.duration) ?? ''), weight: e.tracksWeight === true, instructions: e.instructions ?? '',
});
const whole = (raw: string, min: number, max: number) => (/^\d{1,5}$/.test(raw.trim()) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : null);

/**
 * A trainer's saved workouts (the app's plan list and plan editor): write a workout once, with exercises typed in or
 * picked from the FitFlex library, then assign it from a client's page. ?id=<workoutId> edits one, ?new=1 starts
 * one. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerWorkoutsPage() {
  const { token, t } = useApp();
  const [rows, setRows] = useState<WorkoutTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<{ id: string | null; creating: boolean }>({ id: null, creating: false });
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const sync = () => { const q = new URLSearchParams(window.location.search); const id = q.get('id'); setView({ id: isPlainId(id) ? id : null, creating: q.get('new') === '1' }); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const go = (next: { id?: string; creating?: boolean }) => {
    history.pushState(null, '', next.id ? `?id=${encodeURIComponent(next.id)}` : next.creating ? '?new=1' : window.location.pathname);
    setView({ id: next.id ?? null, creating: !!next.creating });
  };

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setRows(await trainerWorkouts.templates(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.wo.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!rows) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  if (view.id || view.creating) {
    const existing = view.id ? rows.find(r => r.id === view.id) ?? null : null;
    const back = <Button variant="link" className="h-auto min-h-11 px-0 text-sm font-semibold" onClick={() => go({})} data-testid="tr-wo-back"><ArrowLeft aria-hidden="true" className="h-4 w-4" />{t('tr.wo.back')}</Button>;
    if (view.id && !existing) return <div className="space-y-4" data-testid="tr-wo-missing">{back}<Alert tone="warning">{t('tr.wo.notFound')}</Alert></div>;
    return <Editor key={view.id ?? 'new'} template={existing} back={back} onDone={async (n) => { setNotice(n); go({}); await load(); }} />;
  }

  return (
    <div className="space-y-5" data-testid="tr-workouts">
      <PageHeader title={t('tr.wo.title')} description={t('tr.wo.subtitle')}
        actions={<Button className="min-h-11" onClick={() => { setNotice(null); go({ creating: true }); }} data-testid="tr-wo-new"><Plus aria-hidden="true" className="h-4 w-4" />{t('tr.wo.new')}</Button>} />
      {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {rows.length === 0 ? <div data-testid="tr-wo-empty"><EmptyState title={t('tr.wo.none')} body={t('tr.wo.noneBody')} /></div> : (
        <ul className="space-y-3" data-testid="tr-wo-list">
          {rows.map(p => (
            <li key={p.id}>
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3" data-testid={`tr-wo-${p.id}`}>
                  <div className="min-w-0">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-sm text-[var(--color-fg-tertiary)]">
                      {[t(`tr.wo.type.${p.activityType}` as MessageKey), fmt(t('tr.wo.line'), { n: p.exercises?.length ?? 0 }), p.estimatedDuration ? fmt(t('tr.wo.minutes'), { n: p.estimatedDuration }) : null].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" className="min-h-11" onClick={() => { setNotice(null); go({ id: p.id }); }} data-testid={`tr-wo-edit-${p.id}`}>{t('tr.wo.edit')}</Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Editor({ template, back, onDone }: { template: WorkoutTemplate | null; back: React.ReactNode; onDone: (n: Notice) => void }) {
  const { token, t } = useApp();
  const [name, setName] = useState(template?.name ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [type, setType] = useState(template?.activityType ?? 'strength');
  const [minutes, setMinutes] = useState(template?.estimatedDuration ? String(template.estimatedDuration) : '');
  const [list, setList] = useState<Draft[]>(() => (template?.exercises?.length ? template.exercises.map(toDraft) : [blank()]));
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const patch = (key: number, change: Partial<Draft>) => { setList(l => l.map(d => (d.key === key ? { ...d, ...change } : d))); setError(null); };
  // Typing a different name over a library exercise drops the link, as in the app.
  const rename = (d: Draft, value: string) => patch(d.key, { name: value, ...(d.libraryId && value.trim() !== d.libraryName ? { libraryId: undefined, libraryName: undefined } : {}) });
  const move = (i: number, by: -1 | 1) => setList(l => { const next = [...l]; const j = i + by; if (j < 0 || j >= next.length) return l; [next[i], next[j]] = [next[j], next[i]]; return next; });
  const full = list.length >= MAX_TEMPLATE_EXERCISES;

  const problems = (d: Draft) => ({
    name: d.name.trim() ? null : 'tr.wo.err.exName',
    sets: whole(d.sets, 1, 10) == null ? 'tr.wo.err.sets' : null,
    count: whole(d.count, 1, d.by === 'reps' ? 1000 : 7200) == null ? (d.by === 'reps' ? 'tr.wo.err.reps' : 'tr.wo.err.seconds') : null,
  } as Record<'name' | 'sets' | 'count', MessageKey | null>);
  const nameError = name.trim() ? null : 'tr.wo.err.name';
  const minutesError = minutes.trim() && whole(minutes, 1, 600) == null ? 'tr.wo.err.duration' : null;

  async function save() {
    if (!token || lock.current) return;
    setChecked(true);
    if (nameError || minutesError || list.some(d => Object.values(problems(d)).some(Boolean))) return setError(t('tr.wo.err.fix'));
    const body = {
      name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}), activityType: type,
      ...(minutes.trim() ? { estimatedDuration: Number(minutes) } : {}),
      exercises: list.map(d => ({
        exerciseName: d.name.trim(), ...(d.libraryId ? { libraryId: d.libraryId } : {}), ...(d.muscle ? { muscleGroup: d.muscle } : {}),
        sets: Number(d.sets), ...(d.by === 'reps' ? { reps: Number(d.count) } : { duration: Number(d.count) }),
        ...(d.instructions.trim() ? { instructions: d.instructions.trim() } : {}), tracksWeight: d.weight,
      })),
    };
    lock.current = true; setBusy(true); setError(null);
    try {
      if (template) await trainerWorkouts.update(token, template.id, body); else await trainerWorkouts.create(token, body);
      onDone({ tone: 'success', text: t('tr.wo.saved') });
    } catch (err) {
      if (err instanceof ApiError) setError(t(errorCode(err) === 'too_many_plans' ? 'tr.wo.err.tooMany' : errorCode(err) === 'not_found' ? 'tr.wo.notFound' : 'tr.wo.err.refused'));
      // No answer: it may have been saved, and saving a new one again would make a second copy. Back to the list.
      else onDone({ tone: 'warning', text: t('tr.unsure') });
    } finally { lock.current = false; setBusy(false); }
  }
  async function remove() {
    if (!token || !template || lock.current) return;
    lock.current = true; setBusy(true);
    try { await trainerWorkouts.remove(token, template.id); onDone({ tone: 'success', text: t('tr.wo.deleted') }); }
    catch (err) { onDone(err instanceof ApiError ? { tone: 'error', text: t(errorCode(err) === 'not_found' ? 'tr.wo.notFound' : 'tr.err.generic') } : { tone: 'warning', text: t('tr.unsure') }); }
    finally { lock.current = false; setBusy(false); }
  }

  return (
    <div className="space-y-5" data-testid="tr-wo-editor">
      {back}
      <PageHeader title={t(template ? 'tr.wo.editTitle' : 'tr.wo.newTitle')} description={template ? t('tr.wo.editNote') : undefined}
        actions={template && <Button variant="secondary" className="min-h-11" onClick={() => setDeleting(true)} data-testid="tr-wo-delete"><Trash2 aria-hidden="true" className="h-4 w-4" />{t('tr.wo.delete')}</Button>} />
      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label={t('tr.wo.name')} required error={checked && nameError ? t(nameError) : undefined}><Input value={name} onChange={e => { setName(e.target.value); setError(null); }} maxLength={80} data-testid="tr-wo-name" /></Field>
          <Field label={t('tr.wo.type')}><Select value={type} onChange={e => setType(e.target.value)} data-testid="tr-wo-type">{WORKOUT_TYPES.map(w => <option key={w} value={w}>{t(`tr.wo.type.${w}` as MessageKey)}</option>)}</Select></Field>
          <div className="sm:col-span-2"><Field label={t('tr.wo.description')}><Textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} maxLength={500} data-testid="tr-wo-description" /></Field></div>
          <Field label={t('tr.wo.duration')} error={checked && minutesError ? t(minutesError) : undefined}><Input inputMode="numeric" value={minutes} onChange={e => { setMinutes(e.target.value); setError(null); }} maxLength={3} data-testid="tr-wo-minutes" /></Field>
        </CardContent>
      </Card>

      <h2 className="font-semibold">{t('tr.wo.exercises')}</h2>
      {list.map((d, i) => {
        const bad = checked ? problems(d) : { name: null, sets: null, count: null };
        return (
          <Card key={d.key}>
            <CardContent className="space-y-3" data-testid={`tr-wo-ex-${i}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[var(--color-fg-tertiary)]">{fmt(t('tr.wo.exercise'), { n: i + 1 })}</p>
                <div className="flex gap-1">
                  <Button variant="secondary" size="sm" className="min-h-11 min-w-11" aria-label={t('tr.wo.ex.up')} disabled={i === 0} onClick={() => move(i, -1)} data-testid={`tr-wo-ex-up-${i}`}><ArrowUp aria-hidden="true" className="h-4 w-4" /></Button>
                  <Button variant="secondary" size="sm" className="min-h-11 min-w-11" aria-label={t('tr.wo.ex.down')} disabled={i === list.length - 1} onClick={() => move(i, 1)} data-testid={`tr-wo-ex-down-${i}`}><ArrowDown aria-hidden="true" className="h-4 w-4" /></Button>
                  <Button variant="secondary" size="sm" className="min-h-11 min-w-11" aria-label={t('tr.wo.ex.remove')} disabled={list.length === 1} onClick={() => setList(l => l.filter(x => x.key !== d.key))} data-testid={`tr-wo-ex-remove-${i}`}><Trash2 aria-hidden="true" className="h-4 w-4" /></Button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('tr.wo.ex.name')} required error={bad.name ? t(bad.name) : undefined} hint={d.libraryId ? t('tr.wo.ex.linked') : undefined}>
                  <Input value={d.name} onChange={e => rename(d, e.target.value)} maxLength={80} data-testid={`tr-wo-ex-name-${i}`} data-linked={d.libraryId ? 'true' : 'false'} />
                </Field>
                <Field label={t('tr.wo.ex.muscle')}>
                  <Select value={d.muscle} onChange={e => patch(d.key, { muscle: e.target.value })} data-testid={`tr-wo-ex-muscle-${i}`}>
                    <option value="">{t('tr.wo.ex.noMuscle')}</option>
                    {[...new Set<string>([...MUSCLE_GROUPS, ...(d.muscle ? [d.muscle] : [])])].map(m => <option key={m} value={m}>{areaLabel(t, m)}</option>)}
                  </Select>
                </Field>
                <Field label={t('tr.wo.ex.by')}>
                  <Select value={d.by} onChange={e => patch(d.key, { by: e.target.value as Draft['by'], count: e.target.value === 'reps' ? '10' : '30' })} data-testid={`tr-wo-ex-by-${i}`}>
                    <option value="reps">{t('tr.wo.ex.byReps')}</option><option value="time">{t('tr.wo.ex.byTime')}</option>
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={t('tr.wo.ex.sets')} error={bad.sets ? t(bad.sets) : undefined}><Input inputMode="numeric" value={d.sets} onChange={e => patch(d.key, { sets: e.target.value })} maxLength={2} data-testid={`tr-wo-ex-sets-${i}`} /></Field>
                  <Field label={t(d.by === 'reps' ? 'tr.wo.ex.reps' : 'tr.wo.ex.seconds')} error={bad.count ? t(bad.count) : undefined}><Input inputMode="numeric" value={d.count} onChange={e => patch(d.key, { count: e.target.value })} maxLength={4} data-testid={`tr-wo-ex-count-${i}`} /></Field>
                </div>
                <div className="sm:col-span-2"><Field label={t('tr.wo.ex.instructions')}><Textarea rows={2} value={d.instructions} onChange={e => patch(d.key, { instructions: e.target.value })} maxLength={500} data-testid={`tr-wo-ex-how-${i}`} /></Field></div>
                <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" checked={d.weight} onChange={e => patch(d.key, { weight: e.target.checked })} data-testid={`tr-wo-ex-weight-${i}`} />{t('tr.wo.ex.weight')}
                </label>
              </div>
            </CardContent>
          </Card>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="min-h-11" disabled={full} onClick={() => setPicking(true)} data-testid="tr-wo-add-library"><Library aria-hidden="true" className="h-4 w-4" />{t('tr.wo.addLibrary')}</Button>
        <Button variant="secondary" className="min-h-11" disabled={full} onClick={() => setList(l => [...l, blank()])} data-testid="tr-wo-add-own"><Plus aria-hidden="true" className="h-4 w-4" />{t('tr.wo.addOwn')}</Button>
        {full && <p className="w-full text-sm text-[var(--color-fg-tertiary)]">{t('tr.wo.limit')}</p>}
      </div>
      {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-error">{error}</p>}
      <Button className="min-h-11" onClick={save} disabled={busy} data-testid="tr-wo-save">{busy && <Spinner className="h-4 w-4" />}{t('tr.wo.save')}</Button>

      {picking && (
        <LibraryPicker onClose={() => setPicking(false)} onPick={e => {
          // A first, still-empty card is replaced rather than left behind (as the app does).
          setList(l => { const picked = toDraft(fromLibrary(e)); return l.length === 1 && !l[0].name.trim() ? [picked] : l.length >= MAX_TEMPLATE_EXERCISES ? l : [...l, picked]; });
          setPicking(false); setError(null);
        }} />
      )}
      {deleting && (
        <ConfirmDialog open onClose={() => { if (!busy) setDeleting(false); }} onConfirm={remove} busy={busy}
          title={t('tr.wo.delete.title')} description={t('tr.wo.delete.body')} confirmLabel={t('tr.wo.delete')} cancelLabel={t('common.cancel')} />
      )}
    </div>
  );
}

/** The FitFlex exercise library, grouped by body area, with a search and an area filter (the app's exercise picker). */
function LibraryPicker({ onClose, onPick }: { onClose: () => void; onPick: (e: LibraryExercise) => void }) {
  const { token, t, locale } = useApp();
  const [all, setAll] = useState<LibraryExercise[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { setAll(await trainerWorkouts.library(token, locale)); } catch { setFailed(true); }
  }, [token, locale]);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const shown = (all ?? []).filter(e => (!q || e.name.toLowerCase().includes(q)) && (!area || e.targetAreas?.includes(area)));
    const groupOf = (e: LibraryExercise) => AREA_GROUPS.find(g => g.areas.includes(e.targetAreas?.[0] ?? ''))?.id ?? 'general';
    return AREA_GROUPS.map(g => ({ id: g.id, items: shown.filter(e => groupOf(e) === g.id) })).filter(g => g.items.length);
  }, [all, search, area]);

  return (
    <Dialog open onClose={onClose} title={t('tr.lib.title')} testId="tr-lib" size="lg" sheetOnMobile>
      <div className="space-y-3 px-6 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input type="search" aria-label={t('tr.lib.search')} placeholder={t('tr.lib.search')} value={search} onChange={e => setSearch(e.target.value)} data-testid="tr-lib-search" />
          <Select aria-label={t('tr.wo.ex.muscle')} value={area} onChange={e => setArea(e.target.value)} data-testid="tr-lib-area">
            <option value="">{t('tr.lib.allAreas')}</option>
            {AREA_GROUPS.flatMap(g => g.areas).map(a => <option key={a} value={a}>{areaLabel(t, a)}</option>)}
          </Select>
        </div>
        {failed ? <Alert tone="error">{t('tr.lib.failed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert>
          : all == null ? <div className="flex justify-center p-6"><Spinner className="h-6 w-6" /></div>
          : groups.length === 0 ? <p className="py-6 text-center text-sm text-[var(--color-fg-tertiary)]" data-testid="tr-lib-none">{t('tr.lib.none')}</p>
          : (
            <div className="max-h-[55vh] space-y-4 overflow-y-auto" data-testid="tr-lib-list">
              {groups.map(g => (
                <section key={g.id}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-fg-quaternary)]">{areaLabel(t, g.id)}</h3>
                  <ul className="divide-y divide-[var(--color-border-secondary)]">
                    {g.items.map(e => (
                      <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0 text-sm">
                          <p className="font-medium">{e.name}</p>
                          <p className="text-[var(--color-fg-tertiary)]">
                            {[(e.targetAreas ?? []).slice(0, 2).map(a => areaLabel(t, a)).join(', '),
                              e.defaultDuration != null && e.defaultReps == null ? fmt(t('tr.lib.lineTime'), { sets: e.defaultSets ?? 3, n: e.defaultDuration }) : fmt(t('tr.lib.line'), { sets: e.defaultSets ?? 3, n: e.defaultReps ?? 10 })].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <Button size="sm" variant="secondary" className="min-h-11" onClick={() => onPick(e)} data-testid={`tr-lib-add-${e.id}`}>{t('tr.lib.add')}</Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
      </div>
    </Dialog>
  );
}
