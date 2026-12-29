'use client';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, ErrorState, PageHeader, SkeletonTable, useToast } from '@/components/shared';
import { type Area, errorCode } from '@/lib/gym-directory';
import { ACTIVITY_KINDS, Activity, Contact, LinkedGym, Relationship, relationError, relationsApi } from '@/lib/partner-relationships';
import { ActivityDialog, AssignDialog, CloseDialog, ContactDialog, EditDialog, EraseDialog, FollowUpDialog, LinkGymDialog, StageDialog, UnlinkDialog } from './dialogs';
import { Milestones, StatusBadges, conversionText, joinedDate, officerText, placeText, useText } from './parts';

type Open = { is: 'activity' | 'follow' | 'stage' | 'edit' | 'close' | 'assign' | 'contact' | 'link' } | { is: 'fix'; activity: Activity } | { is: 'contactEdit'; contact: Contact } | { is: 'unlink'; gym: LinkedGym } | { is: 'erase'; what: 'note' | 'contact'; id: string };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });

function Section({ title, action, children, testId }: { title: string; action?: ReactNode; children: ReactNode; testId: string }) {
  return <Card className="p-5" data-testid={testId}><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{title}</h2>{action}</div>{children}</Card>;
}
function historyTitle(tx: ReturnType<typeof useText>, a: Activity): string {
  const name = a.data.officer?.name ?? tx('prel.officer.unnamed');
  if (a.kind === 'stage_change') return tx('prel.h.stage_change', { from: tx(`prel.stage.${a.data.from}`), to: tx(`prel.stage.${a.data.to}`) });
  if (a.kind === 'disposition_change') return tx('prel.h.disposition_change', { from: tx(`prel.status.${a.data.from}`), to: tx(`prel.status.${a.data.to}`) });
  if (a.kind === 'assignment') return a.data.officer ? tx('prel.h.assignment', { name }) : tx('prel.h.assignment.none');
  if (a.kind === 'follow_up') return tx(`prel.h.follow_up.${a.data.change}`);
  if (a.kind === 'correction') return tx('prel.h.correction', { kind: tx(`prel.kind.${a.data.kind}`) });
  return tx((ACTIVITY_KINDS as readonly string[]).includes(a.kind) ? `prel.kind.${a.kind}` : `prel.h.${a.kind}`);
}

export function RelationshipDetail({ id, areas, onBack }: { id: string; areas: Area[]; onBack: () => void }) {
  const { token, t } = useApp(); const tx = useText(); const toast = useToast();
  const [r, setR] = useState<Relationship | null>(null); const [failed, setFailed] = useState<string | null>(null); const [open, setOpen] = useState<Open | null>(null); const [busy, setBusy] = useState(''); const [page, setPage] = useState(1);
  const load = useCallback(() => { if (token) { setFailed(null); relationsApi.get(token, id, page).then(setR).catch(e => setFailed(relationError(tx, e))); } }, [token, id, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const back = <Button type="button" variant="secondary" size="sm" onClick={onBack} data-testid="prel-back"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{tx('prel.back')}</Button>;
  if (failed && !r) return <div className="space-y-4">{back}<ErrorState title={failed} onRetry={load} retryLabel={t('common.tryAgain')} pageHeading /></div>;
  if (!r || !token) return <div className="space-y-4">{back}<SkeletonTable rows={6} columns={2} /></div>;

  /** A change answers the fresh record, with the newest history. Someone else's change in between: show theirs, then let the person decide. */
  const saved = (next: Relationship) => { setPage(1); setR(next); };
  const close = () => { setOpen(null); };
  async function quick(key: string, run: () => Promise<Relationship>, done: string) {
    setBusy(key);
    try { saved(await run()); toast.success(done); } catch (e) { toast.error(relationError(tx, e)); if (errorCode(e) === 'version_conflict' || errorCode(e) === 'relationship_not_found') load(); } finally { setBusy(''); }
  }
  const closed = !!r.closedAt; const work = r.can.work && !closed; const name = r.name ?? tx('prel.noName'); const shared = { r, token, onSaved: saved, onClose: close, onStale: load };
  const tasks = r.followUps.filter(f => f.status === 'open');
  const act = (is: 'activity' | 'follow' | 'stage' | 'edit' | 'close' | 'assign', label: string, primary = false) => <Button type="button" variant={primary ? 'primary' : 'secondary'} onClick={() => setOpen({ is })} data-testid={`prel-do-${is}`}>{tx(label)}</Button>;

  return (
    <div className="space-y-5" data-testid="prel-detail">
      {back}
      <PageHeader title={<span className="[overflow-wrap:anywhere]">{name}</span>} description={`${tx(`prel.type.${r.partnerType}`)}. ${placeText(tx, r)}. ${tx('prel.officer.one', { name: officerText(tx, r) })}`} />
      <StatusBadges r={r} />
      {r.can.take && <Alert tone="info"><div className="flex flex-wrap items-center justify-between gap-3"><span>{tx('prel.take.about')}</span><Button type="button" size="sm" loading={busy === 'take'} onClick={() => quick('take', () => relationsApi.act(token, r.id, 'assign', { version: r.version }), tx('prel.take.done'))} data-testid="prel-take">{tx('prel.take')}</Button></div></Alert>}
      {closed && <Alert tone="warning">{tx('prel.closed.about', { status: tx(`prel.status.${r.disposition}`) })}{r.closeReason && ` ${tx('prel.closed.reason', { reason: tx(`prel.no.${r.closeReason}`) })}`}{r.closeNote && <p className="[overflow-wrap:anywhere]">{r.closeNote}</p>}</Alert>}
      {r.disposition === 'on_hold' && <Alert tone="warning">{tx('prel.hold.about', { date: joinedDate(r.reviewOn) ?? '' })}</Alert>}
      <div className="flex flex-wrap gap-2">
        {work && <>{act('activity', 'prel.do.activity', true)}{act('follow', 'prel.do.followUp')}{r.disposition === 'open' && (r.stage !== 'converted' || r.can.manage) && act('stage', 'prel.do.stage')}{act('edit', 'prel.do.edit')}{act('close', 'prel.do.close')}</>}
        {closed && r.can.manage && act('close', 'prel.do.reopen')}
        {r.can.manage && !closed && act('assign', 'prel.do.assign')}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Section title={tx('prel.sec.next')} testId="prel-next">
            {!tasks.length ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.follow.none')}</p> : <ul className="divide-y divide-[var(--color-border-secondary)]">{tasks.map((f) => {
              const label = `${tx(`prel.kind.${f.kind}`)}, ${joinedDate(f.dueOn) ?? f.dueOn}`;
              return (
                <li key={f.id} className="space-y-1.5 py-3 text-sm" data-testid="prel-task-row"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{label}</span>{f.overdue && <Badge tone="danger">{tx('prel.work.when.overdue')}</Badge>}</div>{f.note && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{f.note}</p>}
                  {work && <div className="flex flex-wrap gap-2">{(['done', 'cancelled'] as const).map(status => { const k = status === 'done' ? 'done' : 'cancel'; return <Button key={status} type="button" size="sm" variant="secondary" loading={busy === `${f.id}${status}`} aria-label={tx(`prel.follow.${k}Named`, { name: label })} onClick={() => quick(`${f.id}${status}`, () => relationsApi.child(token, r.id, 'follow-ups', f.id, 'close', { status }), tx('prel.saved'))}>{tx(`prel.follow.${k}`)}</Button>; })}</div>}</li>
              );
            })}</ul>}
          </Section>
          {(r.partnerType === 'gym' || r.gyms.length > 0) && <Section title={tx('prel.sec.gyms')} testId="prel-gyms" action={work && <Button type="button" size="sm" variant="secondary" onClick={() => setOpen({ is: 'link' })} data-testid="prel-do-link">{tx('prel.gym.link')}</Button>}>
            {!r.gyms.length ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.gym.none')}</p> : <>
              <p className="text-sm font-medium" data-testid="prel-conversion">{conversionText(tx, r.conversion)}</p><p className="mb-3 text-sm text-[var(--color-fg-tertiary)]">{tx('prel.conversion.explain')}</p>
              {r.gyms.map(g => (
                <details key={g.id} open={r.gyms.length === 1} className="border-t border-[var(--color-border-secondary)] py-2" data-testid="prel-gym">
                  <summary className="min-h-11 cursor-pointer py-2"><span className="font-semibold [overflow-wrap:anywhere]">{g.name}</span> <Badge tone={g.activated ? 'success' : 'gray'}>{tx(g.activated ? 'prel.gym.activated' : 'prel.gym.notActivated')}</Badge><span className="block text-sm text-[var(--color-fg-tertiary)]">{placeText(tx, g)}</span></summary>
                  <Milestones items={g.milestones} name={g.name} />
                  {work && <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.gym.unlinkNamed', { name: g.name })} onClick={() => setOpen({ is: 'unlink', gym: g })}>{tx('prel.gym.unlink')}</Button>}
                </details>
              ))}</>}
          </Section>}
        </div>
        <div className="space-y-5">
          <Section title={tx('prel.sec.contacts')} testId="prel-contacts" action={work && <Button type="button" size="sm" variant="secondary" onClick={() => setOpen({ is: 'contact' })} data-testid="prel-do-contact">{tx('prel.contact.add')}</Button>}>
            {r.contactsHidden ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.contact.hidden')}</p> : !r.contacts.length ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.contact.none')}</p> : <ul className="divide-y divide-[var(--color-border-secondary)]">{r.contacts.map(c => (
              <li key={c.id} className="space-y-1 py-3 text-sm" data-testid="prel-contact-row">
                {c.erased ? <span className="text-[var(--color-fg-tertiary)]">{tx('prel.contact.erased')} ({tx(`prel.role.${c.role}`)})</span> : <>
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold [overflow-wrap:anywhere]">{c.name}</span><span className="text-[var(--color-fg-tertiary)]">{tx(`prel.role.${c.role}`)}</span>{c.mayContact === 'no' && <Badge tone="danger">{tx('prel.may.no')}</Badge>}</div>
                  <div className="flex flex-wrap gap-x-4 [overflow-wrap:anywhere]">{c.phone && (c.mayContact === 'no' ? <span>{c.phone}</span> : <a className="inline-flex min-h-11 items-center underline" href={`tel:${c.phone}`}>{c.phone}</a>)}{c.email && <span className="inline-flex min-h-11 items-center">{c.email}</span>}</div>
                  <p className="text-[var(--color-fg-tertiary)]">{tx('prel.contact.from', { source: tx(`prel.contact.from.${c.source}`) })}</p>
                  <div className="flex flex-wrap gap-2">{work && <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.contact.editNamed', { name: c.name ?? '' })} onClick={() => setOpen({ is: 'contactEdit', contact: c })}>{tx('prel.contact.edit')}</Button>}{r.can.manage && <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.contact.eraseNamed', { name: c.name ?? '' })} onClick={() => setOpen({ is: 'erase', what: 'contact', id: c.id })}>{tx('prel.contact.erase')}</Button>}</div></>}
              </li>))}</ul>}
          </Section>
          <Section title={tx('prel.sec.about')} testId="prel-about"><dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">{([
            [tx('prel.about.source'), [tx(`prel.source.${r.source}`), r.sourceRef].filter(Boolean).join('. ')], [tx('prel.about.opened'), tx('prel.about.by', { date: joinedDate(r.openedAt) ?? '', name: r.openedBy?.name ?? tx('prel.officer.unnamed') })], [tx('prel.field.response'), tx(`prel.answer.${r.responseStatus}`)],
            [tx('prel.about.places'), r.knownBranches], [tx('prel.field.priorityReason'), r.priorityReason], [tx('prel.about.converted'), joinedDate(r.convertedAt)], [tx('prel.about.accounts'), r.accounts.map(a => a.name ?? tx('prel.noName')).join(', ')],
          ] as [string, ReactNode][]).filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-[var(--color-fg-tertiary)]">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}</dl></Section>
          <Section title={tx('prel.sec.history')} testId="prel-history">
            <ol className="divide-y divide-[var(--color-border-secondary)]">{r.activities.map(a => (
              <li key={a.id} className="space-y-1 py-3 text-sm" data-testid="prel-entry">
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{historyTitle(tx, a)}</span>{a.channel && <span className="text-[var(--color-fg-tertiary)]">{tx(`prel.channel.${a.channel}`)}</span>}{a.responseStatus && <Badge tone={a.responseStatus === 'refused' ? 'danger' : 'info'}>{tx(`prel.answer.${a.responseStatus}`)}</Badge>}{a.correctedBy && <Badge tone="gray">{tx('prel.h.corrected')}</Badge>}</div>
                {a.note ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{a.note}</p> : (a.noteErased || a.noteHidden) && <p className="italic text-[var(--color-fg-tertiary)]">{tx(a.noteErased ? 'prel.h.erased' : 'prel.h.hidden')}</p>}
                <p className="text-[var(--color-fg-tertiary)]">{tx('prel.h.by', { when: when(a.at), name: a.by?.name ?? tx('prel.officer.unnamed') })}</p>
                <div className="flex flex-wrap gap-2">{work && !a.correctedBy && [...ACTIVITY_KINDS, 'correction'].includes(a.kind) && <Button type="button" size="sm" variant="secondary" aria-label={`${tx('prel.fix')}: ${historyTitle(tx, a)}, ${when(a.at)}`} onClick={() => setOpen({ is: 'fix', activity: a })}>{tx('prel.fix')}</Button>}{r.can.manage && a.note && <Button type="button" size="sm" variant="secondary" aria-label={`${tx('prel.erase.note')}: ${historyTitle(tx, a)}, ${when(a.at)}`} onClick={() => setOpen({ is: 'erase', what: 'note', id: a.id })}>{tx('prel.erase.note')}</Button>}</div>
              </li>))}</ol>
            {(page > 1 || r.moreActivities) && <div className="mt-3 flex gap-2"><Button type="button" size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{tx('prel.h.newer')}</Button><Button type="button" size="sm" variant="secondary" disabled={!r.moreActivities} onClick={() => setPage(p => p + 1)}>{tx('prel.h.older')}</Button></div>}
          </Section>
        </div>
      </div>

      {open?.is === 'activity' && <ActivityDialog {...shared} />}
      {open?.is === 'fix' && <ActivityDialog {...shared} fix={open.activity} />}
      {open?.is === 'follow' && <FollowUpDialog {...shared} />}
      {open?.is === 'stage' && <StageDialog {...shared} />}
      {open?.is === 'edit' && <EditDialog {...shared} areas={areas} />}
      {open?.is === 'close' && <CloseDialog {...shared} />}
      {open?.is === 'assign' && <AssignDialog {...shared} />}
      {open?.is === 'contact' && <ContactDialog {...shared} />}
      {open?.is === 'contactEdit' && <ContactDialog {...shared} contact={r.contacts.find(c => c.id === open.contact.id) ?? open.contact} />}
      {open?.is === 'link' && <LinkGymDialog {...shared} />}
      {open?.is === 'unlink' && <UnlinkDialog {...shared} gym={open.gym} />}
      {open?.is === 'erase' && <EraseDialog what={open.what} onClose={close} run={async () => saved(await relationsApi.child(token, r.id, open.what === 'note' ? 'activities' : 'contacts', open.id, open.what === 'note' ? 'erase-note' : 'erase'))} />}
    </div>
  );
}
