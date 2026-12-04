'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import Link from 'next/link';
import {
  isPlainId, MAX_ASSIGN_DATES, SHARE_KEYS, trainerPeople, trainerWorkouts,
  type AssignedGoal, type ClientOverview, type ClientSummary, type GoalPeriod, type GoalType, type TrainerClient, type WorkoutTemplate,
} from '@/lib/trainer';
import { addDays, dayMonth, eatDay, eatToday, errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, PageHeader, Select, Spinner, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { TrainerTrainingPlans } from '@/components/trainer-training-plans';
import { useApp } from '../../providers';

type T = (key: MessageKey) => string;
type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
const num = (n: number | null | undefined) => new Intl.NumberFormat('en-US').format(Number(n ?? 0));
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const REFUSALS: Record<string, MessageKey> = {
  not_pending: 'tr.cl.err.notPending', not_active: 'tr.cl.err.notActive', not_found: 'tr.cl.err.notFound',
  invalid_target: 'tr.goal.err.targetRefused', title_required: 'tr.goal.err.title', invalid_end_date: 'tr.goal.err.dates', invalid_start_date: 'tr.goal.err.dates',
  too_many_goals: 'tr.goal.err.tooMany', challenge_not_linkable: 'tr.goal.err.challenge', challenges_not_shared: 'tr.goal.err.notShared',
  invalid_dates: 'tr.as.err.days', date_in_past: 'tr.as.err.past', plan_not_found: 'tr.as.err.plan', already_started: 'tr.as.err.started',
};
const refusalText = (t: T, err: ApiError) => t(REFUSALS[errorCode(err) ?? ''] ?? 'tr.err.generic');

const nameOf = (c: TrainerClient | null | undefined, t: T) => c?.member?.displayName || t('tr.member');
const sharedList = (c: TrainerClient, t: T) => {
  const on = SHARE_KEYS.filter(k => c.permissions?.[k]);
  return on.length ? on.map(k => t(`tr.cl.share.${k}` as MessageKey)).join(', ') : t('tr.cl.sharesNothing');
};
function attentionText(t: T, a: ClientSummary['attention'][number]) {
  if (a.code === 'inactive') return a.value == null ? t('tr.cl.att.noWorkouts') : fmt(t('tr.cl.att.inactive'), { n: a.value });
  const key = `tr.cl.att.${a.code}` as MessageKey;
  const text = t(key);
  return text === key ? a.code : fmt(text, { n: a.value ?? 0 });
}
function weekLine(t: T, s: ClientSummary) {
  const w = s.week ?? {};
  const parts = [
    w.workouts != null ? fmt(t('tr.cl.week.workouts'), { n: w.workouts }) : null,
    w.steps != null ? fmt(t('tr.cl.week.steps'), { n: num(w.steps) }) : null,
    w.distanceKm != null ? fmt(t('tr.cl.week.km'), { n: w.distanceKm }) : null,
    w.activeMinutes != null ? fmt(t('tr.cl.week.minutes'), { n: num(w.activeMinutes) }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('tr.cl.week.nothing');
}
function goalLine(t: T, g: { type: GoalType; period: GoalPeriod; target: number; startDate?: string | null; endDate?: string | null }, locale: 'en' | 'sw') {
  const when = g.period === 'custom' ? fmt(t('tr.goal.per.custom'), { from: dayMonth(g.startDate, locale), to: dayMonth(g.endDate, locale) }) : t(`tr.goal.per.${g.period}` as MessageKey);
  return fmt(t('tr.goal.line'), { target: num(g.target), unit: t(`tr.goal.unit.${g.type}` as MessageKey), when });
}

function Summary({ s }: { s: ClientSummary }) {
  const { t } = useApp();
  return (
    <div className="space-y-1 text-sm">
      <p><span className="text-xs uppercase tracking-wide text-[var(--color-fg-quaternary)]">{t('tr.cl.week')}</span> <span data-testid="tr-cl-week">{weekLine(t, s)}</span></p>
      {s.goal && <p className="text-[var(--color-fg-tertiary)]">{fmt(t('tr.goal.line'), { target: fmt(t('tr.cl.progress'), { current: num(s.goal.current), target: num(s.goal.target) }), unit: t(`tr.goal.unit.${s.goal.type}` as MessageKey), when: s.goal.period === 'custom' ? '' : t(`tr.goal.per.${s.goal.period}` as MessageKey) }).trim()}</p>}
      {s.streak && <p className="text-[var(--color-fg-tertiary)]">{fmt(t('tr.cl.streak'), { n: s.streak.current, best: s.streak.best })}</p>}
      {s.plannedNext7Days != null && <p className="text-[var(--color-fg-tertiary)]">{fmt(t('tr.cl.planned'), { n: s.plannedNext7Days })}</p>}
      {s.attention?.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {s.attention.map(a => <span key={a.code} data-testid={`tr-cl-att-${a.code}`}><Badge tone={a.kind === 'positive' ? 'success' : 'warning'}>{attentionText(t, a)}</Badge></span>)}
        </div>
      )}
    </div>
  );
}

/**
 * A trainer's clients (the app's Clients tab and client page): answer connection requests, see what each client
 * shares, open one (?id=<connectionId>), set / retarget / remove goals, and end the connection. Only what the member
 * shares comes back from the server; nothing else is asked for. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerClientsPage() {
  const { token, t } = useApp();
  const [rows, setRows] = useState<TrainerClient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [declining, setDeclining] = useState<TrainerClient | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    const sync = () => { const id = new URLSearchParams(window.location.search).get('id'); setOpenId(isPlainId(id) ? id : null); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const open = (id: string | null) => { history.pushState(null, '', id ? `?id=${encodeURIComponent(id)}` : window.location.pathname); setOpenId(id); if (id) setNotice(null); };

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setRows(await trainerPeople.clients(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (openId) return <ClientPage id={openId} onBack={async (n) => { open(null); if (n) setNotice(n); await load(); }} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.cl.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!rows) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  async function decide(c: TrainerClient, accept: boolean) {
    if (!token || lock.current) return;
    lock.current = true; setBusy(true); setNotice(null);
    try {
      await trainerPeople.decide(token, c.id, accept);
      setNotice({ tone: 'success', text: accept ? fmt(t('tr.cl.accepted'), { name: nameOf(c, t) }) : t('tr.cl.declined') });
    } catch (err) {
      setNotice(err instanceof ApiError ? { tone: 'error', text: refusalText(t, err) } : { tone: 'warning', text: t('tr.unsure') });
    } finally { setDeclining(null); await load(); lock.current = false; setBusy(false); }
  }

  const requests = rows.filter(r => r.status === 'pending');
  const active = rows.filter(r => r.status === 'active');
  return (
    <div className="space-y-6" data-testid="tr-clients">
      <PageHeader title={t('tr.cl.title')} description={t('tr.cl.subtitle')} />
      {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {requests.length > 0 && (
        <section className="space-y-3" data-testid="tr-cl-requests">
          <h2 className="font-semibold">{t('tr.cl.requests')}</h2>
          {requests.map(c => (
            <Card key={c.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3" data-testid={`tr-cl-request-${c.id}`}>
                <div className="min-w-0">
                  <p className="font-medium">{nameOf(c, t)}</p>
                  <p className="text-sm text-[var(--color-fg-tertiary)]">{fmt(t('tr.cl.willShare'), { list: sharedList(c, t) })}</p>
                </div>
                <div className="flex gap-2">
                  <Button className="min-h-11" disabled={busy} onClick={() => decide(c, true)} data-testid={`tr-cl-accept-${c.id}`}>{t('tr.cl.accept')}</Button>
                  <Button variant="secondary" className="min-h-11" disabled={busy} onClick={() => setDeclining(c)} data-testid={`tr-cl-decline-${c.id}`}>{t('tr.cl.decline')}</Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      )}
      <section className="space-y-3">
        <h2 className="font-semibold">{t('tr.cl.connected')}</h2>
        {active.length === 0 ? <div data-testid="tr-cl-empty"><EmptyState title={t('tr.cl.none')} body={t('tr.cl.noneBody')} /></div> : active.map(c => (
          <Card key={c.id}>
            <CardContent className="space-y-2" data-testid={`tr-cl-${c.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{nameOf(c, t)}</p>
                <Button variant="secondary" size="sm" className="min-h-11" onClick={() => open(c.id)} data-testid={`tr-cl-open-${c.id}`}>{t('tr.cl.open')}</Button>
              </div>
              <p className="text-xs text-[var(--color-fg-quaternary)]">{fmt(t('tr.cl.canSee'), { list: sharedList(c, t) })}</p>
              {c.summary && <Summary s={c.summary} />}
            </CardContent>
          </Card>
        ))}
      </section>
      {declining && (
        <ConfirmDialog open onClose={() => { if (!busy) setDeclining(null); }} onConfirm={() => decide(declining, false)} busy={busy}
          title={t('tr.cl.decline.title')} description={fmt(t('tr.cl.decline.body'), { name: nameOf(declining, t) })} confirmLabel={t('tr.cl.decline')} cancelLabel={t('common.cancel')} />
      )}
    </div>
  );
}

function ClientPage({ id, onBack }: { id: string; onBack: (notice?: Notice) => void }) {
  const { token, t, locale } = useApp();
  const [data, setData] = useState<ClientOverview | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'failed'>('loading');
  const [notice, setNotice] = useState<Notice | null>(null);
  type Workout = NonNullable<ClientOverview['workouts']>[number];
  const [dialog, setDialog] = useState<null | { kind: 'end' } | { kind: 'add' } | { kind: 'assign' } | { kind: 'unassign'; workout: Workout } | { kind: 'retarget' | 'archive'; goal: AssignedGoal }>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = useCallback(async () => {
    if (!token) return;
    try { setData(await trainerPeople.client(token, id)); setState('ready'); }
    catch (err) { setState(['not_found', 'not_active'].includes(errorCode(err) ?? '') ? 'gone' : 'failed'); }
  }, [token, id]);
  useEffect(() => { void load(); }, [load]);

  const back = <Button variant="link" className="h-auto min-h-11 px-0 text-sm font-semibold" onClick={() => onBack()} data-testid="tr-cl-back"><ArrowLeft aria-hidden="true" className="h-4 w-4" />{t('tr.cl.back')}</Button>;
  if (state === 'loading') return <div className="space-y-4">{back}<div className="flex min-h-[30vh] items-center justify-center"><Spinner className="h-6 w-6" /></div></div>;
  if (state === 'gone') return <div className="space-y-4" data-testid="tr-cl-gone">{back}<Alert tone="warning">{t('tr.cl.err.notActive')}</Alert></div>;
  if (state === 'failed' || !data) return <div className="space-y-4" data-testid="tr-failed">{back}<Alert tone="error">{t('tr.cl.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;

  const name = nameOf(data.client, t);
  /** One request for a click; a lost answer is not sent again: the page reloads and says so. */
  async function send(work: (tok: string) => Promise<unknown>, done: string, after?: () => void) {
    if (!token || lock.current) return null;
    lock.current = true; setBusy(true); setNotice(null);
    try { await work(token); setDialog(null); setNotice({ tone: 'success', text: done }); after?.(); await load(); return null; }
    catch (err) {
      if (err instanceof ApiError) return refusalText(t, err);
      setDialog(null); setNotice({ tone: 'warning', text: t('tr.unsure') }); await load(); return null;
    } finally { lock.current = false; setBusy(false); }
  }
  async function end() {
    if (!token || lock.current) return;
    lock.current = true; setBusy(true);
    try { await trainerPeople.end(token, id); onBack({ tone: 'success', text: t('tr.cl.ended') }); }
    catch (err) { onBack(err instanceof ApiError ? { tone: 'error', text: refusalText(t, err) } : { tone: 'warning', text: t('tr.unsure') }); }
    finally { lock.current = false; setBusy(false); }
  }
  async function simple(work: (tok: string) => Promise<unknown>, done: string) {
    const refused = await send(work, done);
    if (refused) { setDialog(null); setNotice({ tone: 'error', text: refused }); await load(); }
  }

  const days = data.activity?.days ?? [];
  const has = (k: 'steps' | 'distanceKm' | 'activeMinutes') => days.some(d => d[k] != null);
  return (
    <div className="space-y-6" data-testid="tr-client">
      {back}
      <PageHeader title={name} description={fmt(t('tr.cl.canSee'), { list: sharedList(data.client, t) })}
        actions={<Button variant="secondary" className="min-h-11" onClick={() => setDialog({ kind: 'end' })} data-testid="tr-cl-end">{t('tr.cl.end')}</Button>} />
      {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <Card><CardContent><Summary s={data.summary} /></CardContent></Card>
      <TrainerTrainingPlans clientId={id} name={name} onNotice={setNotice} />

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t('tr.goal.section')}</h2>
          <Button size="sm" className="min-h-11" onClick={() => setDialog({ kind: 'add' })} data-testid="tr-goal-add"><Plus aria-hidden="true" className="h-4 w-4" />{t('tr.goal.add')}</Button>
        </CardHeader>
        <CardContent className="space-y-3" data-testid="tr-goals">
          {data.assignedGoals.length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]">{t('tr.goal.none')}</p> : data.assignedGoals.map(g => (
            <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-secondary)] pb-3 last:border-0 last:pb-0" data-testid={`tr-goal-${g.id}`}>
              <div className="min-w-0 text-sm">
                <p className="font-medium">{g.title || goalLine(t, g, locale)}</p>
                {g.title && <p className="text-[var(--color-fg-tertiary)]">{goalLine(t, g, locale)}</p>}
                <p className="flex flex-wrap items-center gap-2 text-[var(--color-fg-tertiary)]">
                  {g.progress && <span>{fmt(t('tr.cl.progress'), { current: num(g.progress.current), target: num(g.progress.target) })}</span>}
                  {g.progress?.completed && <Badge tone="success">{t('tr.cl.done')}</Badge>}
                  {g.status === 'paused' && <Badge tone="gray">{t('tr.goal.paused')}</Badge>}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setDialog({ kind: 'retarget', goal: g })} data-testid={`tr-goal-retarget-${g.id}`}>{t('tr.goal.retarget')}</Button>
                <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setDialog({ kind: 'archive', goal: g })} data-testid={`tr-goal-archive-${g.id}`}>{t('tr.goal.archive')}</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {data.goals && data.goals.length > 0 && (
        <Card>
          <CardHeader><h2 className="font-semibold">{t('tr.cl.ownGoals')}</h2></CardHeader>
          <CardContent className="space-y-2 text-sm" data-testid="tr-own-goals">
            {data.goals.filter(g => g.source !== 'trainer').map(g => (
              <p key={g.id} className="flex flex-wrap items-center gap-2">
                <span>{g.title || `${t(`tr.goal.kind.${g.type}` as MessageKey)}${g.period === 'custom' ? '' : `, ${t(`tr.goal.per.${g.period}` as MessageKey)}`}`}</span>
                <span className="text-[var(--color-fg-tertiary)]">{fmt(t('tr.cl.progress'), { current: num(g.current), target: num(g.target) })}</span>
                {g.completed && <Badge tone="success">{t('tr.cl.done')}</Badge>}
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {data.challenges && data.challenges.length > 0 && (
        <Card>
          <CardHeader><h2 className="font-semibold">{t('tr.cl.challenges')}</h2></CardHeader>
          <CardContent className="space-y-2 text-sm" data-testid="tr-cl-challenges">
            {data.challenges.map(c => (
              <p key={c.id} className="flex flex-wrap items-center gap-2"><span>{c.name}</span><span className="text-[var(--color-fg-tertiary)]">{fmt(t('tr.cl.progress'), { current: num(c.progress), target: num(c.target) })}</span>{c.completed && <Badge tone="success">{t('tr.cl.done')}</Badge>}</p>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t('tr.cl.workouts')}</h2>
          <Button size="sm" className="min-h-11" onClick={() => setDialog({ kind: 'assign' })} data-testid="tr-assign-open"><Plus aria-hidden="true" className="h-4 w-4" />{t('tr.as.open')}</Button>
        </CardHeader>
        <CardContent className="space-y-2 text-sm" data-testid="tr-cl-workouts">
          {(data.workouts ?? []).length === 0 ? <p className="text-[var(--color-fg-quaternary)]">{t('tr.cl.workouts.none')}</p> : (data.workouts ?? []).slice(0, 30).map(w => {
            const statusKey = `tr.cl.workouts.status.${w.status}` as MessageKey;
            // The server refuses once the member has started; without shared history the status is unknown, so only the date is used.
            const removable = w.assignedByYou && (w.status ? w.status === 'planned' : w.scheduledDate >= eatToday());
            return (
              <div key={w.id} className="flex flex-wrap items-center justify-between gap-2" data-testid={`tr-workout-${w.id}`}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{w.name}</span>
                  <span className="text-[var(--color-fg-tertiary)]">{eatDay(w.scheduledDate, locale)}</span>
                  {w.assignedByYou && <Badge tone="brand">{t('tr.cl.workouts.byYou')}</Badge>}
                  {w.status && <Badge tone={w.status === 'completed' ? 'success' : 'gray'}>{t(statusKey) === statusKey ? w.status : t(statusKey)}</Badge>}
                  {w.setsTotal ? <span className="text-[var(--color-fg-tertiary)]">{fmt(t('tr.cl.workouts.sets'), { done: w.setsCompleted ?? 0, total: w.setsTotal })}</span> : null}
                </p>
                {removable && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setDialog({ kind: 'unassign', workout: w })} data-testid={`tr-unassign-${w.id}`}>{t('tr.as.cancel')}</Button>}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {days.length > 0 && (
        <Card>
          <CardHeader><h2 className="font-semibold">{t('tr.cl.activity')}</h2></CardHeader>
          <CardContent className="p-0">
            <Table aria-label={t('tr.cl.activity')} wrapperClassName="rounded-none border-0" data-testid="tr-cl-activity">
              <THead><Tr><Th>{t('tr.cl.activity.date')}</Th>{has('steps') && <Th className="!text-right">{t('tr.cl.activity.steps')}</Th>}{has('distanceKm') && <Th className="!text-right">{t('tr.cl.activity.km')}</Th>}{has('activeMinutes') && <Th className="!text-right">{t('tr.cl.activity.minutes')}</Th>}</Tr></THead>
              <TBody>
                {[...days].reverse().map(d => (
                  <Tr key={d.date}><Td className="whitespace-nowrap">{dayMonth(d.date, locale)}</Td>{has('steps') && <Td className="text-right tabular-nums">{num(d.steps)}</Td>}{has('distanceKm') && <Td className="text-right tabular-nums">{d.distanceKm ?? 0}</Td>}{has('activeMinutes') && <Td className="text-right tabular-nums">{num(d.activeMinutes)}</Td>}</Tr>
                ))}
              </TBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {dialog?.kind === 'end' && (
        <ConfirmDialog open onClose={() => { if (!busy) setDialog(null); }} onConfirm={end} busy={busy}
          title={fmt(t('tr.cl.end.title'), { name })} description={fmt(t('tr.cl.end.body'), { name })} confirmLabel={t('tr.cl.end')} cancelLabel={t('common.cancel')} />
      )}
      {dialog?.kind === 'archive' && (
        <ConfirmDialog open onClose={() => { if (!busy) setDialog(null); }} busy={busy}
          onConfirm={() => simple(tok => trainerPeople.updateGoal(tok, id, dialog.goal.id, { status: 'archived' }), t('tr.goal.archived'))}
          title={t('tr.goal.archive.title')} description={t('tr.goal.archive.body')} confirmLabel={t('tr.goal.archive')} cancelLabel={t('common.cancel')} />
      )}
      {dialog?.kind === 'unassign' && (
        <ConfirmDialog open onClose={() => { if (!busy) setDialog(null); }} busy={busy}
          onConfirm={() => simple(tok => trainerWorkouts.cancelAssigned(tok, dialog.workout.id), t('tr.as.cancelled'))}
          title={t('tr.as.cancel.title')} description={fmt(t('tr.as.cancel.body'), { workout: dialog.workout.name, date: eatDay(dialog.workout.scheduledDate, locale), name })} confirmLabel={t('tr.as.cancel')} cancelLabel={t('common.cancel')} />
      )}
      {dialog?.kind === 'assign' && (
        <AssignForm name={name} busy={busy} onClose={() => { if (!busy) setDialog(null); }}
          onSave={(planId, dates) => send(tok => trainerWorkouts.assign(tok, id, planId, dates), fmt(t('tr.as.done'), { name }))} />
      )}
      {dialog?.kind === 'retarget' && (
        <Retarget goal={dialog.goal} busy={busy} onClose={() => { if (!busy) setDialog(null); }}
          onSave={target => send(tok => trainerPeople.updateGoal(tok, id, dialog.goal.id, { target }), t('tr.goal.retargeted'))} />
      )}
      {dialog?.kind === 'add' && (
        <GoalForm name={name} challenges={data.goalChallenges ?? []} busy={busy} onClose={() => { if (!busy) setDialog(null); }}
          onSave={body => send(tok => trainerPeople.setGoal(tok, id, body), fmt(t('tr.goal.saved'), { name }))} />
      )}
    </div>
  );
}

/** A target as typed: a positive number; whole when `whole`. Returns the number or an error key. */
function readTarget(raw: string, whole: boolean): number | MessageKey {
  const text = raw.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(text) || Number(text) <= 0) return 'tr.goal.err.target';
  if (whole && !/^\d+$/.test(text)) return 'tr.goal.err.whole';
  return Number(text);
}

function Retarget({ goal, busy, onClose, onSave }: { goal: AssignedGoal; busy: boolean; onClose: () => void; onSave: (target: number) => Promise<string | null> }) {
  const { t } = useApp();
  const [value, setValue] = useState(String(goal.target));
  const [error, setError] = useState<string | null>(null);
  async function save() {
    const target = readTarget(value, goal.type !== 'distance_km');
    if (typeof target !== 'number') return setError(t(target));
    setError(await onSave(target));
  }
  return (
    <Dialog open onClose={onClose} title={t('tr.goal.retarget.title')} testId="tr-goal-retarget" size="sm">
      <div className="space-y-3 px-6 py-4">
        <Field label={t(goal.type === 'custom' ? 'tr.goal.targetTimes' : 'tr.goal.target')}><Input inputMode="decimal" value={value} onChange={e => { setValue(e.target.value); setError(null); }} maxLength={9} data-testid="tr-goal-target" /></Field>
        {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-goal-error">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="secondary" className="min-h-11" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button className="min-h-11" onClick={save} disabled={busy} data-testid="tr-goal-retarget-save">{busy && <Spinner className="h-4 w-4" />}{t('tr.goal.retarget.save')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

const KINDS: GoalType[] = ['workouts', 'steps', 'active_minutes', 'distance_km', 'custom'];
const WHENS: GoalPeriod[] = ['week', 'day', 'month', 'custom'];

/** Set a goal (the app's goal sheet): a measured goal, a coaching goal the trainer describes, or one tied to a challenge. */
function GoalForm({ name, challenges, busy, onClose, onSave }: {
  name: string; challenges: NonNullable<ClientOverview['goalChallenges']>; busy: boolean; onClose: () => void; onSave: (body: Record<string, unknown>) => Promise<string | null>;
}) {
  const { t } = useApp();
  const [kind, setKind] = useState<GoalType | 'challenge'>('workouts');
  const [form, setForm] = useState({ title: '', target: '', when: 'week' as GoalPeriod, from: eatToday(), to: '', challengeId: challenges[0]?.id ?? '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => { setForm(f => ({ ...f, [k]: e.target.value })); setError(null); };

  async function save() {
    let body: Record<string, unknown>;
    if (kind === 'challenge') {
      // The challenge gives the measure and the dates; a target is optional.
      const target = form.target.trim() ? readTarget(form.target, false) : null;
      if (typeof target === 'string') return setError(t(target));
      body = { challengeId: form.challengeId, ...(target != null ? { target } : {}) };
    } else {
      const target = readTarget(form.target, kind !== 'distance_km');
      if (typeof target !== 'number') return setError(t(target));
      const title = form.title.trim();
      if (kind === 'custom' && !title) return setError(t('tr.goal.err.title'));
      if (form.when === 'custom') {
        const span = (Date.parse(form.to) - Date.parse(form.from)) / 86_400_000;
        if (!DAY_RE.test(form.from) || !DAY_RE.test(form.to) || !(span >= 0 && span < 366)) return setError(t('tr.goal.err.dates'));
      }
      body = { type: kind, target, period: form.when, ...(form.when === 'custom' ? { startDate: form.from, endDate: form.to } : {}), ...(kind === 'custom' ? { title } : {}) };
    }
    setError(await onSave(body));
  }

  return (
    <Dialog open onClose={onClose} title={fmt(t('tr.goal.add.title'), { name })} testId="tr-goal-form" sheetOnMobile>
      <div className="grid gap-4 px-6 py-4 sm:grid-cols-2">
        <Field label={t('tr.goal.kind')}>
          <Select value={kind} onChange={e => { setKind(e.target.value as GoalType | 'challenge'); setError(null); }} data-testid="tr-goal-kind">
            {KINDS.map(k => <option key={k} value={k}>{t(`tr.goal.kind.${k}` as MessageKey)}</option>)}
            {challenges.length > 0 && <option value="challenge">{t('tr.goal.kind.challenge')}</option>}
          </Select>
        </Field>
        {kind === 'challenge' ? (
          <Field label={t('tr.goal.challenge')}><Select value={form.challengeId} onChange={set('challengeId')} data-testid="tr-goal-challenge">{challenges.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        ) : (
          <Field label={t('tr.goal.when')}><Select value={form.when} onChange={set('when')} data-testid="tr-goal-when">{WHENS.map(w => <option key={w} value={w}>{t(`tr.goal.when.${w}` as MessageKey)}</option>)}</Select></Field>
        )}
        {kind === 'custom' && <div className="sm:col-span-2"><Field label={t('tr.goal.titleField')} hint={t('tr.goal.titleHint')} required><Input value={form.title} onChange={set('title')} maxLength={120} data-testid="tr-goal-title" /></Field></div>}
        <Field label={t(kind === 'custom' ? 'tr.goal.targetTimes' : 'tr.goal.target')} required={kind !== 'challenge'}><Input inputMode="decimal" value={form.target} onChange={set('target')} maxLength={9} data-testid="tr-goal-target" /></Field>
        {kind !== 'challenge' && form.when === 'custom' && (
          <>
            <Field label={t('tr.goal.from')}><Input type="date" value={form.from} onChange={set('from')} data-testid="tr-goal-from" /></Field>
            <Field label={t('tr.goal.to')}><Input type="date" value={form.to} onChange={set('to')} data-testid="tr-goal-to" /></Field>
          </>
        )}
        {error && <p className="text-sm text-[var(--color-error-700)] sm:col-span-2" role="alert" data-testid="tr-goal-error">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="secondary" className="min-h-11" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button className="min-h-11" onClick={save} disabled={busy} data-testid="tr-goal-save">{busy && <Spinner className="h-4 w-4" />}{t('tr.goal.save')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

/** Assign a saved workout on chosen days (the app's assign sheet): today and the next 13 days, up to 12 of them. */
function AssignForm({ name, busy, onClose, onSave }: { name: string; busy: boolean; onClose: () => void; onSave: (planId: string, dates: string[]) => Promise<string | null> }) {
  const { token, t, locale } = useApp();
  const [plans, setPlans] = useState<WorkoutTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [planId, setPlanId] = useState('');
  const [dates, setDates] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const today = eatToday();
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { const rows = await trainerWorkouts.templates(token); setPlans(rows); setPlanId(p => p || rows[0]?.id || ''); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  const toggle = (d: string) => { setDates(l => (l.includes(d) ? l.filter(x => x !== d) : [...l, d])); setError(null); };
  async function save() {
    if (!planId || dates.length < 1 || dates.length > MAX_ASSIGN_DATES) return setError(t('tr.as.err.days'));
    setError(await onSave(planId, [...dates].sort()));
  }
  return (
    <Dialog open onClose={onClose} title={fmt(t('tr.as.title'), { name })} testId="tr-assign" sheetOnMobile>
      <div className="space-y-4 px-6 py-4">
        {failed ? <Alert tone="error">{t('tr.wo.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert>
          : plans == null ? <div className="flex justify-center p-6"><Spinner className="h-6 w-6" /></div>
          : plans.length === 0 ? <p className="text-sm" data-testid="tr-assign-none">{t('tr.as.noTemplates')} <Link className="underline" href="/trainer/workouts/?new=1">{t('tr.as.write')}</Link></p>
          : (
            <>
              <Field label={t('tr.as.pick')}><Select value={planId} onChange={e => setPlanId(e.target.value)} data-testid="tr-assign-plan">{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">{t('tr.as.days')}</legend>
                <div className="flex flex-wrap gap-2">
                  {days.map(d => (
                    <button key={d} type="button" aria-pressed={dates.includes(d)} onClick={() => toggle(d)} data-testid={`tr-assign-day-${d}`}
                      className={`min-h-11 rounded-full border px-3 text-sm ${dates.includes(d) ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-50)] font-medium text-[var(--color-brand-700)]' : 'border-[var(--color-border-secondary)]'}`}>
                      {d === today ? t('tr.as.today') : dayMonth(d, locale)}
                    </button>
                  ))}
                </div>
              </fieldset>
            </>
          )}
        {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-assign-error">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="secondary" className="min-h-11" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button className="min-h-11" onClick={save} disabled={busy || !plans?.length} data-testid="tr-assign-save">{busy && <Spinner className="h-4 w-4" />}{dates.length > 1 ? fmt(t('tr.as.saveMany'), { n: dates.length }) : t('tr.as.save')}</Button>
      </DialogFooter>
    </Dialog>
  );
}
