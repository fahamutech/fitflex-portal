'use client';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Field, Input, Radio } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { AreaFields } from '@/components/gym-directory/area-fields';
import { todayHere } from '@/components/gym-directory/parts';
import { type Area, errorBody, errorCode } from '@/lib/gym-directory';
import { ACTIVITY_KINDS, Activity, CHANNELS, CONTACT_ROLES, CONTACT_SOURCES, Contact, DECLINE_REASONS, Found, InboxGym, PARTNER_TYPES, PRIORITIES, RESPONSES, Relationship, Row, SOURCES, STAGES, Stage, TASK_KINDS, relationError, relationsApi } from '@/lib/partner-relationships';
import { ActDialog, Note, Pick, Text, conversionText, joinedDate, placeText, useText } from './parts';

type Saved = (r: Relationship) => void;
type Props = { r: Relationship; token: string; onSaved: Saved; onClose: () => void; onStale?: () => void };
/** One id for one form: pressing Save twice, or again after a lost connection, never records it twice. */
const useRequestId = () => useState(() => crypto.randomUUID())[0];
const need = (tx: ReturnType<typeof useText>, tried: boolean, ok: boolean) => (tried && !ok ? tx('prel.needed') : undefined);
const branches = (v: string) => (v.trim() ? Number(v) : null);

// ── Add a business ──────────────────────────────────────────────────────────
export function AddDialog({ gym, areas, token, onSaved, onOpen, onUseGym, onClose }: { gym?: InboxGym; areas: Area[]; token: string; onSaved: Saved; onOpen: (id: string) => void; onUseGym: (id: string) => void; onClose: () => void }) {
  const { t } = useApp(); const tx = useText(); const requestId = useRequestId();
  const [v, setV] = useState({ partnerType: 'gym', name: '', areaText: '', priority: 'normal', knownBranches: '', source: gym?.source ?? '', sourceRef: '' }); const set = (patch: Partial<typeof v>) => setV(x => ({ ...x, ...patch }));
  const [place, setPlace] = useState({ adminRegionId: '', adminDistrictId: '', adminWardId: '' }); const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false); const [error, setError] = useState<string | null>(null);
  const ready = (gym || v.name.trim()) && v.source && (v.source !== 'other' || v.sourceRef.trim());
  async function save(notDuplicate = false) {
    setTried(true); if (!ready) { setTimeout(() => document.querySelector<HTMLElement>('[data-testid="prel-add"] [aria-invalid="true"]')?.focus(), 0); return; }
    setBusy(true); setError(null);
    try {
      onSaved(await relationsApi.create(token, { requestId, partnerType: gym ? 'gym' : v.partnerType, source: v.source, sourceRef: v.sourceRef, priority: v.priority, knownBranches: branches(v.knownBranches), notDuplicate,
        ...(gym ? { gymId: gym.id } : { name: v.name, areaText: v.areaText, adminRegionId: place.adminRegionId || null, adminDistrictId: place.adminDistrictId || null }) }));
    } catch (e) { if (errorCode(e) === 'possible_duplicate') setFound(errorBody(e).matches as Found); else setError(relationError(tx, e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={found ? tx('prel.add.found') : gym ? tx('prel.add.gym', { name: gym.name }) : tx('prel.add.title')} description={found ? tx('prel.add.found.body') : gym ? undefined : tx('prel.add.body')} testId="prel-add" size="lg" sheetOnMobile>
      {found ? (
        <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="prel-found">
          {found.relationships.map((m, i) => <li key={m.id ?? `r${i}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div className="min-w-0"><div className="font-semibold [overflow-wrap:anywhere]">{m.name ?? tx('prel.noName')}</div><div className="text-[var(--color-fg-tertiary)]">{tx('prel.add.found.rel', { name: m.officer ?? tx('prel.officer.none') })}</div></div>
            {m.id && <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.openNamed', { name: m.name ?? '' })} onClick={() => onOpen(m.id!)}>{tx('prel.open')}</Button>}</li>)}
          {found.gyms.map(g => <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div className="min-w-0"><div className="font-semibold [overflow-wrap:anywhere]">{g.name}</div><div className="text-[var(--color-fg-tertiary)]">{g.linked ? tx('prel.add.found.gymLinked', { name: g.officer ?? tx('prel.officer.none') }) : tx('prel.add.found.gym')}{(g.address || g.region) && `. ${[g.address, g.region].filter(Boolean).join(', ')}`}</div></div>
            {g.linked ? g.relationshipId && <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.openNamed', { name: g.name })} onClick={() => onOpen(g.relationshipId!)}>{tx('prel.open')}</Button> : <Button type="button" size="sm" variant="secondary" onClick={() => onUseGym(g.id)}>{tx('prel.add.found.useGym')}</Button>}</li>)}
        </ul>
      ) : (
        <div className="space-y-4">
          {!gym && <>
            <Pick label={tx('prel.field.type')} value={v.partnerType} onChange={partnerType => set({ partnerType })} options={PARTNER_TYPES} name={o => tx(`prel.type.${o}`)} testId="prel-type" />
            <Text label={tx('prel.field.name')} value={v.name} onChange={name => set({ name })} required tried={tried} max={160} testId="prel-name" />
            <div className="grid gap-4 sm:grid-cols-2"><AreaFields areas={areas} value={place} onChange={setPlace} wards={false} testId="prel-add" /></div>
            <Text label={tx('prel.field.areaText')} value={v.areaText} onChange={areaText => set({ areaText })} testId="prel-area-text" />
          </>}
          <Pick label={tx('prel.field.source')} hint={tx('prel.field.source.hint')} value={v.source} onChange={source => set({ source })} options={SOURCES} name={o => tx(`prel.source.${o}`)} empty={tx('prel.choose')} required error={need(tx, tried, !!v.source)} testId="prel-source" />
          <Text label={tx('prel.field.sourceRef')} hint={tx('prel.field.sourceRef.hint')} value={v.sourceRef} onChange={sourceRef => set({ sourceRef })} required={v.source === 'other'} tried={tried} testId="prel-source-ref" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Pick label={tx('prel.field.priority')} value={v.priority} onChange={priority => set({ priority })} options={PRIORITIES} name={o => tx(`prel.priority.${o}`)} testId="prel-priority" />
            <Text label={tx('prel.field.knownBranches')} hint={tx('prel.field.knownBranches.hint')} value={v.knownBranches} onChange={x => set({ knownBranches: x.replace(/\D/g, '') })} max={3} inputMode="numeric" testId="prel-branches" />
          </div>
        </div>
      )}
      {error && <div className="mt-4"><Alert tone="error">{error}</Alert></div>}
      <DialogFooter className="flex-wrap">
        <Button type="button" variant="secondary" onClick={found ? () => setFound(null) : onClose} disabled={busy}>{found ? tx('prel.back') : t('common.cancel')}</Button>
        <Button type="button" onClick={() => save(!!found)} loading={busy} data-testid="prel-add-confirm">{found ? tx('prel.add.found.anyway') : tx('prel.save')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

// ── The relationship itself ─────────────────────────────────────────────────
export function EditDialog({ r, areas, token, onSaved, onClose, onStale }: Props & { areas: Area[] }) {
  const tx = useText(); const [v, setV] = useState({ name: r.ownName ?? '', areaText: r.areaText ?? '', priority: r.priority as string, priorityReason: r.priorityReason ?? '', knownBranches: r.knownBranches ? String(r.knownBranches) : '' }); const set = (patch: Partial<typeof v>) => setV(x => ({ ...x, ...patch }));
  const [place, setPlace] = useState({ adminRegionId: r.adminRegionId ?? '', adminDistrictId: r.adminDistrictId ?? '', adminWardId: '' });
  return (
    <ActDialog testId="prel-edit" size="lg" title={tx('prel.edit.title')} confirm={tx('prel.save')} done={tx('prel.saved')} onClose={onClose} onStale={onStale} ready={r.gyms.length > 0 || !!v.name.trim()}
      run={async () => onSaved(await relationsApi.edit(token, r.id, { version: r.version, ...v, knownBranches: branches(v.knownBranches), adminRegionId: place.adminRegionId || null, adminDistrictId: place.adminDistrictId || null }))}>
      {tried => <>
        <Text label={tx('prel.field.name')} hint={r.gyms.length ? tx('prel.edit.gymName') : undefined} value={v.name} onChange={name => set({ name })} required={!r.gyms.length} tried={tried} max={160} testId="prel-name" />
        <div className="grid gap-4 sm:grid-cols-2"><AreaFields areas={areas} value={place} onChange={setPlace} wards={false} testId="prel-edit" /></div>
        <Text label={tx('prel.field.areaText')} value={v.areaText} onChange={areaText => set({ areaText })} testId="prel-area-text" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Pick label={tx('prel.field.priority')} value={v.priority} onChange={priority => set({ priority })} options={PRIORITIES} name={o => tx(`prel.priority.${o}`)} testId="prel-priority" />
          <Text label={tx('prel.field.knownBranches')} hint={tx('prel.field.knownBranches.hint')} value={v.knownBranches} onChange={x => set({ knownBranches: x.replace(/\D/g, '') })} max={3} inputMode="numeric" testId="prel-branches" />
        </div>
        <Text label={tx('prel.field.priorityReason')} value={v.priorityReason} onChange={priorityReason => set({ priorityReason })} max={300} testId="prel-priority-reason" />
      </>}
    </ActDialog>
  );
}
export function StageDialog({ r, token, onSaved, onClose, onStale }: Props) {
  const tx = useText(); const [to, setTo] = useState<Stage | ''>(''); const [reason, setReason] = useState('');
  const needsReason = !!to && to !== 'converted' && STAGES.indexOf(to) - STAGES.indexOf(r.stage) !== 1;
  const choices = STAGES.filter(s => s !== r.stage && (s !== 'converted' || r.can.convert) && (r.stage !== 'converted' || r.can.manage));
  return (
    <ActDialog testId="prel-stage" title={tx('prel.stage.title')} body={tx('prel.stage.body')} confirm={tx('prel.save')} done={tx('prel.saved')} onClose={onClose} onStale={onStale} ready={!!to && (!needsReason || !!reason.trim())}
      run={async () => onSaved(await relationsApi.act(token, r.id, 'stage', { version: r.version, stage: to, reason }))}>
      {tried => <>
        <fieldset className="flex flex-col"><legend className="sr-only">{tx('prel.field.stage')}</legend>{choices.map(s => <Radio key={s} name="prel-stage" value={s} label={tx(`prel.stage.${s}`)} checked={to === s} invalid={tried && !to} onChange={() => setTo(s)} />)}</fieldset>
        {!r.can.convert && r.stage !== 'converted' && <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.stage.convertWait', { state: conversionText(tx, r.conversion) })}</p>}
        <Note label={tx('prel.field.reason')} hint={tx('prel.stage.reason.hint')} value={reason} onChange={setReason} required={needsReason} tried={tried} max={500} testId="prel-reason" />
      </>}
    </ActDialog>
  );
}
export function CloseDialog({ r, token, onSaved, onClose, onStale }: Props) {
  const tx = useText(); const reopening = !!r.closedAt; const [to, setTo] = useState(reopening ? 'open' : ''); const [reviewOn, setReviewOn] = useState(''); const [closeReason, setCloseReason] = useState(''); const [closeNote, setNote] = useState('');
  const noteNeeded = reopening || to === 'disqualified' || (to === 'declined' && closeReason === 'other'); const dayOk = to !== 'on_hold' || (!!reviewOn && reviewOn >= todayHere());
  const choices = r.disposition === 'on_hold' ? ['open', 'on_hold', 'declined', 'disqualified'] : ['on_hold', 'declined', 'disqualified']; const label = { open: 'open', on_hold: 'hold', declined: 'declined', disqualified: 'disqualified' } as Record<string, string>;
  return (
    <ActDialog testId="prel-close" title={tx(reopening ? 'prel.reopen.title' : 'prel.close.title')} body={reopening ? tx('prel.reopen.body') : undefined} confirm={reopening ? tx('prel.do.reopen') : tx('prel.save')} done={tx('prel.saved')} onClose={onClose} onStale={onStale} ready={!!to && dayOk && (to !== 'declined' || !!closeReason) && (!noteNeeded || !!closeNote.trim())}
      run={async () => onSaved(await relationsApi.act(token, r.id, 'disposition', { version: r.version, disposition: to, closeNote, ...(to === 'on_hold' ? { reviewOn } : {}), ...(to === 'declined' ? { closeReason } : {}) }))}>
      {tried => <>
        {!reopening && <fieldset className="flex flex-col"><legend className="sr-only">{tx('prel.field.status')}</legend>{choices.map(d => <Radio key={d} name="prel-close" value={d} label={tx(`prel.close.${label[d]}`)} description={tx(`prel.close.${label[d]}.hint`)} checked={to === d} invalid={tried && !to} onChange={() => setTo(d)} />)}</fieldset>}
        {to === 'on_hold' && <Field label={tx('prel.field.reviewOn')} required error={need(tx, tried, dayOk)}><Input type="date" min={todayHere()} value={reviewOn} onChange={e => setReviewOn(e.target.value)} data-testid="prel-review-on" /></Field>}
        {to === 'declined' && <Pick label={tx('prel.field.closeReason')} value={closeReason} onChange={setCloseReason} options={DECLINE_REASONS} name={o => tx(`prel.no.${o}`)} empty={tx('prel.choose')} required error={need(tx, tried, !!closeReason)} testId="prel-close-reason" />}
        {to && <Note label={tx('prel.field.closeNote')} value={closeNote} onChange={setNote} required={noteNeeded} tried={tried} max={500} testId="prel-close-note" />}
      </>}
    </ActDialog>
  );
}
export function AssignDialog({ r, token, onSaved, onClose, onStale }: Props) {
  const tx = useText(); const [people, setPeople] = useState<{ id: string; name: string | null }[] | null>(null); const [failed, setFailed] = useState<string | null>(null); const [to, setTo] = useState('');
  useEffect(() => { relationsApi.officers(token).then(setPeople).catch(e => setFailed(relationError(tx, e))); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ActDialog testId="prel-assign" title={tx('prel.assign.title')} body={tx('prel.assign.body')} confirm={tx('prel.save')} done={tx('prel.saved')} onClose={onClose} onStale={onStale} ready={!!to} run={async () => onSaved(await relationsApi.act(token, r.id, 'assign', { version: r.version, officerId: to === 'nobody' ? null : to }))}>
      {tried => <>{failed && <Alert tone="error">{failed}</Alert>}
        <Pick label={tx('prel.field.officer')} value={to} onChange={setTo} options={[...(people ?? []).map(p => p.id).filter(id => id !== r.officer?.id), ...(r.officer ? ['nobody'] : [])]} name={id => (id === 'nobody' ? tx('prel.assign.nobody') : people?.find(p => p.id === id)?.name ?? tx('prel.officer.unnamed'))} empty={tx('prel.choose')} required error={need(tx, tried, !!to)} testId="prel-officer" /></>}
    </ActDialog>
  );
}

// ── Work ────────────────────────────────────────────────────────────────────
/** A local date and time, as the field wants it. The portal's staff work in Tanzania; the server refuses the future. */
const nowHere = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 16);
const fromHere = (v: string) => new Date(`${v}:00+03:00`).toISOString();
/** Record what was done, or (with `fix`) correct an earlier entry. */
export function ActivityDialog({ r, token, onSaved, onClose, onStale, fix }: Props & { fix?: Activity }) {
  const tx = useText(); const requestId = useRequestId(); const opened = useRef(nowHere());
  const [v, setV] = useState({ kind: fix ? fix.data.kind ?? fix.kind : 'call', channel: fix?.channel ?? '', at: opened.current, responseStatus: fix?.responseStatus ?? '', contactId: fix?.contactId ?? '', note: '', followUpId: '' }); const set = (patch: Partial<typeof v>) => setV(x => ({ ...x, ...patch }));
  const open = r.followUps.filter(f => f.status === 'open'); const people = r.contacts.filter(c => !c.erased); const plain = v.kind === 'note';
  const noteOk = !(plain || fix) || !!v.note.trim(); const channelOk = v.kind !== 'message' || !!v.channel; const whoOk = v.responseStatus !== 'refused' || !!v.contactId || !people.length;
  const body = () => ({ requestId, note: v.note, ...(plain ? {} : { channel: v.channel || undefined, responseStatus: v.responseStatus || (fix ? '' : undefined), contactId: v.contactId || (fix ? null : undefined) }) });
  return (
    <ActDialog testId="prel-activity" title={tx(fix ? 'prel.fix.title' : 'prel.act.title')} body={tx(fix ? 'prel.fix.body' : 'prel.act.body')} confirm={tx('prel.save')} done={tx('prel.act.saved')} onClose={onClose} onStale={onStale} ready={noteOk && channelOk && whoOk && !!v.at}
      run={async () => onSaved(fix ? await relationsApi.child(token, r.id, 'activities', fix.id, 'correct', body())
        : await relationsApi.act(token, r.id, 'activities', { ...body(), kind: v.kind, ...(v.at === opened.current ? {} : { at: fromHere(v.at) }), followUpId: v.followUpId || undefined }))}>
      {tried => <>
        {!fix && <div className="grid gap-4 sm:grid-cols-2">
          <Pick label={tx('prel.field.kind')} value={v.kind} onChange={kind => set({ kind, channel: '' })} options={ACTIVITY_KINDS} name={o => tx(`prel.kind.${o}`)} testId="prel-kind" />
          <Field label={tx('prel.field.at')} required error={need(tx, tried, !!v.at)}><Input type="datetime-local" max={nowHere()} value={v.at} onChange={e => set({ at: e.target.value })} data-testid="prel-at" /></Field>
        </div>}
        {!plain && <>
          {(v.kind === 'message' || v.kind === 'meeting' || v.kind === 'demo') && <Pick label={tx('prel.field.channel')} value={v.channel} onChange={channel => set({ channel })} options={CHANNELS} name={o => tx(`prel.channel.${o}`)} empty={tx('prel.choose')} required={v.kind === 'message'} error={need(tx, tried, channelOk)} testId="prel-channel" />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Pick label={tx('prel.field.contactId')} value={v.contactId} onChange={contactId => set({ contactId })} options={people.map(c => c.id)} name={id => { const c = people.find(x => x.id === id); return c ? `${c.name} (${tx(`prel.role.${c.role}`)})` : ''; }} empty={tx('prel.act.anyone')} required={v.responseStatus === 'refused' && people.length > 0} error={need(tx, tried, whoOk)} testId="prel-contact" />
            <Pick label={tx('prel.field.answer')} value={v.responseStatus} onChange={responseStatus => set({ responseStatus })} options={RESPONSES} name={o => tx(`prel.answer.${o}`)} empty={tx('prel.act.noAnswer')} testId="prel-answer" />
          </div>
          {v.responseStatus === 'refused' && v.contactId && <Alert tone="warning">{tx('prel.act.refused')}</Alert>}
        </>}
        <Note label={tx(fix ? 'prel.field.reason' : 'prel.field.note')} hint={tx('prel.field.note.hint')} value={v.note} onChange={note => set({ note })} required={plain || !!fix} tried={tried} testId="prel-note" />
        {!fix && open.length > 0 && <Pick label={tx('prel.act.whichFollowUp')} value={v.followUpId} onChange={followUpId => set({ followUpId })} options={open.map(f => f.id)} name={id => { const f = open.find(x => x.id === id); return f ? `${tx(`prel.kind.${f.kind}`)}, ${joinedDate(f.dueOn) ?? f.dueOn}` : ''; }} empty={tx('prel.act.whichFollowUp.no')} testId="prel-which" />}
      </>}
    </ActDialog>
  );
}
export function FollowUpDialog({ r, token, onSaved, onClose, onStale }: Props) {
  const tx = useText(); const requestId = useRequestId(); const [kind, setKind] = useState('call'); const [dueOn, setDueOn] = useState(''); const [note, setNote] = useState(''); const ok = !!dueOn && dueOn >= todayHere();
  return (
    <ActDialog testId="prel-follow" title={tx('prel.follow.title')} confirm={tx('prel.save')} done={tx('prel.follow.saved')} onClose={onClose} onStale={onStale} ready={ok} run={async () => onSaved(await relationsApi.act(token, r.id, 'follow-ups', { requestId, kind, dueOn, note }))}>
      {tried => <>
        <div className="grid gap-4 sm:grid-cols-2"><Pick label={tx('prel.field.task')} value={kind} onChange={setKind} options={TASK_KINDS} name={o => tx(`prel.kind.${o}`)} testId="prel-task" />
          <Field label={tx('prel.field.dueOn')} required error={need(tx, tried, ok)}><Input type="date" min={todayHere()} value={dueOn} onChange={e => setDueOn(e.target.value)} data-testid="prel-due" /></Field></div>
        <Note label={tx('prel.field.note')} hint={tx('prel.field.note.hint')} value={note} onChange={setNote} testId="prel-note" />
      </>}
    </ActDialog>
  );
}
export function ContactDialog({ r, contact, token, onSaved, onClose, onStale }: Props & { contact?: Contact }) {
  const tx = useText(); const requestId = useRequestId();
  const [v, setV] = useState({ role: contact?.role ?? 'owner', name: contact?.name ?? '', phone: contact?.phone ?? '', email: contact?.email ?? '', preferredLanguage: contact?.preferredLanguage ?? '', mayContact: contact?.mayContact ?? 'unknown', mayContactBasis: contact?.mayContactBasis ?? '', source: contact?.source ?? '' }); const set = (patch: Partial<typeof v>) => setV(x => ({ ...x, ...patch }));
  return (
    <ActDialog testId="prel-person" title={tx('prel.contact.title')} body={tx('prel.contact.body')} confirm={tx('prel.save')} done={tx('prel.saved')} onClose={onClose} onStale={onStale} ready={!!v.name.trim() && !!v.source && (v.mayContact !== 'yes' || !!v.mayContactBasis.trim())}
      run={async () => onSaved(contact ? await relationsApi.editContact(token, r.id, contact.id, { version: contact.version, ...v }) : await relationsApi.act(token, r.id, 'contacts', { requestId, ...v }))}>
      {tried => <>
        <div className="grid gap-4 sm:grid-cols-2">
          <Text label={tx('prel.field.name.person')} value={v.name} onChange={name => set({ name })} required tried={tried} max={160} testId="prel-person-name" />
          <Pick label={tx('prel.field.role')} value={v.role} onChange={role => set({ role })} options={CONTACT_ROLES} name={o => tx(`prel.role.${o}`)} testId="prel-person-role" />
          <Text label={tx('prel.field.phone')} type="tel" inputMode="tel" value={v.phone} onChange={phone => set({ phone })} max={30} testId="prel-person-phone" />
          <Text label={tx('prel.field.email')} type="email" inputMode="email" value={v.email} onChange={email => set({ email })} testId="prel-person-email" />
        </div>
        {!contact && <Pick label={tx('prel.contact.source')} hint={tx('prel.contact.source.hint')} required error={need(tx, tried, !!v.source)} value={v.source} onChange={source => set({ source })} options={CONTACT_SOURCES} name={o => tx(`prel.contact.from.${o}`)} empty={tx('prel.contact.choose')} testId="prel-person-source" />}
        <Pick label={tx('prel.field.language')} value={v.preferredLanguage} onChange={preferredLanguage => set({ preferredLanguage })} options={['sw', 'en']} name={o => tx(`prel.lang.${o}`)} empty={tx('prel.act.noAnswer')} testId="prel-person-lang" />
        <Pick label={tx('prel.field.mayContact')} value={v.mayContact} onChange={x => set({ mayContact: x as Contact['mayContact'] })} options={contact?.mayContact === 'no' ? ['yes', 'no'] : ['unknown', 'yes', 'no']} name={o => tx(`prel.may.${o}`)} testId="prel-person-may" />
        {v.mayContact === 'yes' && <Text label={tx('prel.field.mayContactBasis')} value={v.mayContactBasis} onChange={mayContactBasis => set({ mayContactBasis })} required tried={tried} testId="prel-person-basis" />}
      </>}
    </ActDialog>
  );
}
/** Remove something for good, after a clear yes. */
export function EraseDialog({ what, run, onClose }: { what: 'note' | 'contact'; run: () => Promise<void>; onClose: () => void }) {
  const tx = useText(); const key = what === 'note' ? 'prel.erase.note' : 'prel.contact.erase';
  return <ActDialog testId="prel-erase" tone="destructive" title={tx(`${key}.title`)} body={tx(`${key}.body`)} confirm={tx(key)} done={tx('prel.saved')} onClose={onClose} ready run={run} />;
}

// ── Gyms ────────────────────────────────────────────────────────────────────
/** Type a few letters, then pick one. `find` answers the matches. */
function Search<T extends { id: string }>({ label, none, find, value, onPick, show, tried, testId }: { label: string; none: string; find: (q: string) => Promise<T[]>; value: string; onPick: (id: string) => void; show: (x: T) => { title: string; about: string }; tried: boolean; testId: string }) {
  const tx = useText(); const [q, setQ] = useState(''); const [rows, setRows] = useState<T[] | null>(null); const [failed, setFailed] = useState<string | null>(null); const asked = useRef(0);
  useEffect(() => {
    const n = ++asked.current;
    const wait = setTimeout(() => { find(q.trim()).then(r => { if (n === asked.current) { setRows(r); setFailed(null); } }).catch(e => { if (n === asked.current) setFailed(relationError(tx, e)); }); }, 250);
    return () => clearTimeout(wait);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (<>
    <Field label={label} error={tried && !value ? tx('prel.needed') : undefined}><Input type="search" value={q} onChange={e => { setQ(e.target.value); onPick(''); }} data-testid={testId} /></Field>
    {failed ? <Alert tone="error">{failed}</Alert> : rows && (rows.length ? <fieldset className="flex max-h-72 flex-col overflow-y-auto"><legend className="sr-only">{label}</legend>{rows.map(x => { const s = show(x); return <Radio key={x.id} name={testId} value={x.id} label={s.title} description={s.about} checked={value === x.id} onChange={() => onPick(x.id)} />; })}</fieldset> : <p role="status" className="text-sm text-[var(--color-fg-tertiary)]">{none}</p>)}
  </>);
}
export function LinkGymDialog({ r, token, onSaved, onClose, onStale }: Props) {
  const tx = useText(); const [gymId, setGymId] = useState('');
  return (
    <ActDialog testId="prel-link" title={tx('prel.gym.link.title')} body={tx('prel.gym.link.body')} confirm={tx('prel.gym.link')} done={tx('prel.inbox.linked')} onClose={onClose} onStale={onStale} ready={!!gymId} run={async () => onSaved(await relationsApi.act(token, r.id, 'links', { gymId }))}>
      {tried => <Search<InboxGym> label={tx('prel.gym.link.search')} none={tx('prel.gym.link.none')} testId="prel-link-search" find={q => relationsApi.inbox(token, { q }).then(p => p.gyms)} value={gymId} onPick={setGymId} show={g => ({ title: g.name, about: `${tx(`prel.inbox.is.${g.kind}`)}. ${placeText(tx, g)}` })} tried={tried} />}
    </ActDialog>
  );
}
/** From the inbox: put this gym under a relationship that is already there. */
export function LinkToDialog({ gym, token, onSaved, onClose }: { gym: { id: string; name: string }; token: string; onSaved: Saved; onClose: () => void }) {
  const tx = useText(); const [id, setId] = useState('');
  return (
    <ActDialog testId="prel-link-to" title={gym.name} body={tx('prel.inbox.link')} confirm={tx('prel.gym.link')} done={tx('prel.inbox.linked')} onClose={onClose} ready={!!id} run={async () => onSaved(await relationsApi.act(token, id, 'links', { gymId: gym.id }))}>
      {tried => <Search<Row> label={tx('prel.inbox.pick')} none={tx('prel.inbox.pick.none')} testId="prel-link-to-search" find={q => relationsApi.list(token, { q, partnerType: 'gym' }).then(p => p.relationships.filter(x => x.officer))} value={id} onPick={setId} show={x => ({ title: x.name ?? tx('prel.noName'), about: `${tx(`prel.stage.${x.stage}`)}. ${placeText(tx, x)}` })} tried={tried} />}
    </ActDialog>
  );
}
export function UnlinkDialog({ r, gym, token, onSaved, onClose, onStale }: Props & { gym: { linkId: string; name: string } }) {
  const tx = useText(); const [reason, setReason] = useState('');
  return (
    <ActDialog testId="prel-unlink" title={tx('prel.gym.unlink.title', { name: gym.name })} body={tx('prel.gym.unlink.body')} confirm={tx('prel.gym.unlink')} done={tx('prel.gym.unlinked')} onClose={onClose} onStale={onStale} ready={!!reason.trim()} run={async () => onSaved(await relationsApi.child(token, r.id, 'links', gym.linkId, 'end', { reason }))}>
      {tried => <Note label={tx('prel.field.reason')} value={reason} onChange={setReason} required tried={tried} max={500} testId="prel-reason" />}
    </ActDialog>
  );
}
