'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, CardContent, Checkbox, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import { formatTzs, REJECTION_CATEGORIES } from '@/lib/loyalty-campaigns';
import {
  adminCampaignApi, HOLD_KINDS, type AdminCampaign, type AdminHistoryEntry, type AdminTerms, type Commitment, type RequiredChange,
} from '@/lib/loyalty-admin-campaigns';
import { fmtDay, fmtLastDay, fmtTime, pickBi, useTx, type Tx } from '../loyalty-campaigns/common';
import { explainA, Indicators } from './parts';
import { TerminationPanel } from './termination';

type Msg = { tone: 'success' | 'error' | 'warning'; text: string } | null;
/** Fields a reviewer may point a required change at (the server's REVIEW_FIELDS, shown with plain labels). */
const CHANGE_FIELDS: [string, string][] = [['name', 'ac.f.name'], ['description', 'ac.f.description'], ['rewardName', 'ac.f.reward'], ['rewardDescription', 'ac.f.rewardDescription'],
  ['terms', 'ac.f.rules'], ['eligibleCategories', 'ac.f.audience'], ['qualifyingSources', 'ac.f.attendance'], ['stampsRequired', 'ac.f.stamps'], ['welcomeCredits', 'ac.f.welcome'],
  ['passVisitsRequired', 'ac.f.passVisits'], ['passWindowDays', 'ac.f.passWindow'], ['rewardValidityDays', 'ac.f.validity'], ['endsAt', 'ac.f.end'],
  ['inventoryTotal', 'ac.f.inventory'], ['estimatedCostTzs', 'ac.f.cost']];
const reachesPass = (t: AdminTerms | null | undefined) => !!t?.eligibleCategories?.includes('platform_pass');

function Section({ title, id, children, tone }: { title: string; id: string; children: React.ReactNode; tone?: 'danger' }) {
  return (
    <section aria-labelledby={`${id}-h`}>
      <Card className={tone === 'danger' ? 'border-[var(--color-error-300)]' : ''}><CardContent className="space-y-3 p-4" data-testid={id}>
        <h2 id={`${id}-h`} className="text-base font-semibold">{title}</h2>
        {children}
      </CardContent></Card>
    </section>
  );
}
function Rows({ rows, testId }: { rows: [string, React.ReactNode][]; testId?: string }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2" data-testid={testId}>
      {rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-3 border-b border-[var(--color-border-secondary)] py-1.5"><dt>{k}</dt><dd className="text-end [overflow-wrap:anywhere]">{v}</dd></div>)}
    </dl>
  );
}

/** M7-4 items 4–27 for one campaign. Partner-visible and FitFlex-only fields are labelled apart; the server decides everything. */
export function AdminCampaignDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { token, locale, user } = useApp(); const tx = useTx();
  const [c, setC] = useState<AdminCampaign | null>(null); const [err, setErr] = useState<string | null>(null);
  const [hist, setHist] = useState<AdminHistoryEntry[] | null>(null); const [owed, setOwed] = useState<Commitment | null | undefined>(undefined);
  const [msg, setMsg] = useState<Msg>(null);
  const me = user?.id ?? '';
  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [cc, h, cm] = await Promise.all([adminCampaignApi.detail(token, id), adminCampaignApi.history(token, id), adminCampaignApi.commitments(token)]);
      // the single-campaign answer carries no gym name; the list (filtered to this gym) does — no backend change needed
      const gymName = cc.gymName ?? (await adminCampaignApi.list(token, { gymId: cc.gymId, pageSize: 1 }).catch(() => null))?.campaigns[0]?.gymName ?? null;
      setC({ ...cc, gymName }); setHist(h); setOwed(cm.find(x => x.campaignId === id) ?? null); setErr(null);
    } catch (e) { setErr(explainA(e, tx).message); }
  }, [token, id, tx]);
  useEffect(() => { void load(); }, [load]);
  const done = async (text: string, tone: 'success' | 'error' = 'success') => { setMsg({ tone, text }); await load(); window.scrollTo(0, 0); };
  if (err && !c) return <div className="space-y-3"><Button variant="ghost" onClick={onBack}>← {tx('ac.back')}</Button><Alert tone="error"><span data-testid="ac-error">{err}</span></Alert></div>;
  if (!c) return <Spinner />;

  const cur = c.currentTerms; const open = c.openTerms; const shown = open ?? cur;
  const name = pickBi(shown?.name ?? null, locale) || c.id;
  const money = (n: number | null | undefined) => (Number.isInteger(n) ? formatTzs(n as number, locale) : '—');
  const aud = (t: AdminTerms | null | undefined) => (t?.eligibleCategories ?? []).map(x => tx(`ac.aud.${x}`)).join(' + ') || '—';
  const inv = c.inventory;
  return (
    <div className="space-y-5" data-testid="ac-detail" data-id={c.id}>
      <Button variant="ghost" onClick={onBack} data-testid="ac-back">← {tx('ac.back')}</Button>
      <header className="space-y-1">
        <h1 className="text-2xl font-bold [overflow-wrap:anywhere]">{name}</h1>
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('ac.gym')}: <strong data-testid="ac-gym">{c.gymName ?? c.gymId}</strong> · {tx('ac.id')}: <code>{c.id}</code></p>
        <p className="text-sm">{tx('ac.status')}: <strong data-testid="ac-status" data-status={c.status}>{tx(`ac.st.${c.displayStatus}`)}</strong> · {tx('ac.dates', { start: fmtDay(c.startsAt, locale), end: fmtLastDay(c.endsAt, locale) })}</p>
        <Indicators c={c} />
      </header>
      {msg && <Alert tone={msg.tone}><span data-testid="ac-msg" role="status">{msg.text}</span></Alert>}
      {err && <Alert tone="error">{err}</Alert>}

      <Section title={tx('ac.sec.what')} id="ac-what">
        {open && cur && <p className="text-sm" data-testid="ac-what-proposed"><Badge tone="warning">{tx('ac.what.proposed')}</Badge></p>}
        <Rows testId="ac-what-rows" rows={[
          [tx('ac.f.objective'), shown?.objective ? tx(`pc.obj.${shown.objective}`) : '—'],
          [tx('ac.f.audience'), aud(shown)],
          [tx('ac.f.attendance'), (shown?.qualifyingSources ?? []).map(s => tx(`ac.src.${s}`)).join('; ') || '—'],
          [tx('ac.f.perDay'), shown?.maxStampsPerDay ?? '—'],
          [tx('ac.f.perMember'), shown?.rewardsPerMember ?? '—'],
          [tx('ac.f.welcome'), shown?.welcomeCredits ?? 0],
          [tx('ac.f.stamps'), shown?.stampsRequired ?? '—'],
          ...(reachesPass(shown) ? [[tx('ac.f.passVisits'), shown?.passVisitsRequired ?? '—'], [tx('ac.f.passWindow'), shown?.passWindowDays ?? '—']] as [string, React.ReactNode][] : []),
          [tx('ac.f.validity'), shown?.rewardValidityDays ?? '—'],
          [tx('ac.f.end'), fmtLastDay(shown?.proposedEndsAt ?? c.endsAt, locale)],
          [tx('ac.f.inventory'), c.inventoryTotal],
          [tx('ac.f.cost'), money(shown?.estimatedCostTzs)],
          [tx('ac.f.maxCost'), money(shown ? shown.estimatedCostTzs * c.inventoryTotal : null)],
        ]} />
        <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('ac.costNote')}</p>
      </Section>

      <Compare c={c} tx={tx} />

      {shown && <Section title={tx('ac.sec.preview')} id="ac-preview">
        <div className="grid gap-4 md:grid-cols-2">
          {(['en', 'sw'] as const).map(l => (
            <div key={l} className="space-y-1 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" lang={l} data-testid={`ac-preview-${l}`}>
              <p className="text-xs font-semibold uppercase text-[var(--color-fg-tertiary)]">{tx(`ac.lang.${l}`)}</p>
              <p className="font-semibold">{shown.name?.[l] || '—'}</p>
              <p>{shown.description?.[l] || '—'}</p>
              <p><strong>{tx('ac.f.reward')}:</strong> {shown.rewardName?.[l] || '—'} — {shown.rewardDescription?.[l] || '—'}</p>
              <p className="whitespace-pre-line"><strong>{tx('ac.f.rules')}:</strong> {shown.terms?.[l] || '—'}</p>
            </div>
          ))}
        </div>
      </Section>}

      <Section title={tx('ac.sec.stock')} id="ac-stock">
        {inv && <Rows testId="ac-stock-rows" rows={[
          [tx('pc.o.inv.total'), inv.total], [tx('pc.o.inv.committed'), inv.committed], [tx('pc.o.inv.available'), inv.available],
          [tx('pc.o.inv.reserved'), inv.reservedProgressing], [tx('pc.o.inv.issued'), inv.issuedOutstanding], [tx('pc.o.inv.review'), inv.underReview], [tx('pc.o.inv.redeemed'), inv.redeemed],
        ]} />}
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="ac-owed">
          <p className="font-semibold">{tx('ac.c.title')}</p>
          {owed && (owed.reserved + owed.issued + owed.underReview) > 0
            ? <p>{tx('ac.c.body', { n: owed.reserved + owed.issued + owed.underReview, reserved: owed.reserved, issued: owed.issued, review: owed.underReview })}{owed.estimatedPartnerCostOutstandingTzs !== null ? ` · ${money(owed.estimatedPartnerCostOutstandingTzs)}` : ''}</p>
            : <p>{tx('ac.c.none')}</p>}
        </div>
      </Section>

      {(reachesPass(cur) || reachesPass(open)) && <PassExposure c={c} tx={tx} me={me} onDone={done} />}
      {open?.status === 'pending_approval' && <Decision c={c} tx={tx} me={me} onDone={done} />}
      {['scheduled', 'active', 'paused'].includes(c.status) && !c.terminated && <Govern c={c} tx={tx} onDone={done} />}
      <TerminationPanel c={c} me={me} onDone={done} />

      <Section title={tx('ac.sec.history')} id="ac-history">
        {!hist ? <Spinner /> : !hist.length ? <p className="text-sm">{tx('ac.h.empty')}</p> : (
          <ol className="space-y-2">{[...hist].reverse().map((e, i) => (
            <li key={i} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="ac-h">
              <p className="font-medium">{e.from || e.to ? tx('ac.h.change', { from: e.from ? stateLabel(e.from, tx) : '—', to: e.to ? stateLabel(e.to, tx) : '—' }) : (e.action ?? e.entityType)}</p>
              <p className="text-xs text-[var(--color-fg-tertiary)]">{fmtTime(e.at, locale)} · {e.actorId && e.actorId === me ? tx('ac.h.by.you') : tx(`ac.h.by.${actorKind(e.actorRole)}`)}</p>
              {e.reason && <p className="mt-1 text-xs [overflow-wrap:anywhere]">{e.reason}</p>}
            </li>))}</ol>
        )}
      </Section>
    </div>
  );
}
const STATE_KEYS = ['draft', 'pending_approval', 'scheduled', 'active', 'paused', 'closing', 'completed', 'cancelled', 'rejected', 'approved', 'withdrawn', 'superseded'];
const stateLabel = (s: string, tx: Tx) => (STATE_KEYS.includes(s) ? tx(`ac.st.${s}`) : s);
const actorKind = (r: string | null) => (r === 'admin' ? 'admin' : r === 'owner' ? 'owner' : r === 'manager' ? 'manager' : r === 'member' ? 'member' : 'system');

/** D-R116 for reviewers (items 13–14): the approved terms beside the change, field by field, with what members keep. */
function Compare({ c, tx }: { c: AdminCampaign; tx: Tx }) {
  const { locale } = useApp();
  const cur = c.currentTerms; const open = c.openTerms;
  if (!open) return null;
  if (!cur) return <Section title={tx('ac.sec.compare')} id="ac-compare"><p className="text-sm" data-testid="ac-compare-first">{tx('ac.compare.first')}</p></Section>;
  const money = (n: number | null | undefined) => (Number.isInteger(n) ? formatTzs(n as number, locale) : '—');
  const aud = (t: AdminTerms) => t.eligibleCategories.map(x => tx(`ac.aud.${x}`)).join(' + ');
  const rows: [string, string, string, string][] = [
    ['reward', tx('ac.f.reward'), pickBi(cur.rewardName, locale), pickBi(open.rewardName, locale)],
    ['audience', tx('ac.f.audience'), aud(cur), aud(open)],
    ['stamps', tx('ac.f.stamps'), String(cur.stampsRequired), String(open.stampsRequired)],
    ['welcome', tx('ac.f.welcome'), String(cur.welcomeCredits ?? 0), String(open.welcomeCredits ?? 0)],
    ['passVisits', tx('ac.f.passVisits'), String(cur.passVisitsRequired ?? '—'), String(open.passVisitsRequired ?? '—')],
    ['validity', tx('ac.f.validity'), String(cur.rewardValidityDays), String(open.rewardValidityDays)],
    ['end', tx('ac.f.end'), fmtLastDay(c.endsAt, locale), fmtLastDay(open.proposedEndsAt ?? c.endsAt, locale)],
    ['rules', tx('ac.f.rules'), pickBi(cur.terms, locale), pickBi(open.terms, locale)],
    ['cost', tx('ac.f.cost'), money(cur.estimatedCostTzs), money(open.estimatedCostTzs)],
    ['maxCost', tx('ac.f.maxCost'), money(cur.estimatedCostTzs * c.inventoryTotal), money(open.estimatedCostTzs * c.inventoryTotal)],
  ];
  return (
    <Section title={tx('ac.sec.compare')} id="ac-compare">
      <div role="table" aria-label={tx('ac.sec.compare')} className="divide-y divide-[var(--color-border-secondary)] rounded-[var(--radius-md)] border border-[var(--color-border-secondary)]">
        <div role="row" className="hidden gap-3 px-3 py-2 text-xs font-semibold text-[var(--color-fg-tertiary)] sm:grid sm:grid-cols-[1.1fr_1fr_1fr_auto]">
          <span role="columnheader">{tx('ac.compare.item')}</span><span role="columnheader">{tx('ac.compare.approved')}</span><span role="columnheader">{tx('ac.compare.proposed')}</span><span role="columnheader" className="sr-only">{tx('ac.compare.changed')}</span>
        </div>
        {rows.map(([k, label, a, b]) => {
          const changed = a !== b;
          return (
            <div role="row" key={k} data-testid={`ac-cmp-${k}`} data-changed={changed ? 'yes' : 'no'} className={`grid grid-cols-1 gap-1 px-3 py-2 text-sm sm:grid-cols-[1.1fr_1fr_1fr_auto] sm:gap-3 ${changed ? 'bg-[var(--color-warning-50)]' : ''}`}>
              <span role="rowheader" className="font-medium">{label}</span>
              <span role="cell" className="[overflow-wrap:anywhere]"><span className="text-xs text-[var(--color-fg-tertiary)] sm:hidden">{tx('ac.compare.approved')}: </span>{a || '—'}</span>
              <span role="cell" className="[overflow-wrap:anywhere]"><span className="text-xs text-[var(--color-fg-tertiary)] sm:hidden">{tx('ac.compare.proposed')}: </span>{b || '—'}</span>
              <span role="cell">{changed ? <Badge tone="warning">{tx('ac.compare.changed')}</Badge> : <span className="text-xs text-[var(--color-fg-quaternary)]">{tx('ac.compare.same')}</span>}</span>
            </div>
          );
        })}
      </div>
      <p className="text-sm" data-testid="ac-compare-members">{tx('ac.compare.members', { n: c.committedCount })}</p>
    </Section>
  );
}

/** Items 15–17: approve, or send back with required changes; the internal note is FitFlex only and labelled so. */
function Decision({ c, tx, me, onDone }: { c: AdminCampaign; tx: Tx; me: string; onDone: (t: string, tone?: 'success' | 'error') => Promise<void> }) {
  const { token } = useApp();
  const open = c.openTerms!;
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState(''); const [note, setNote] = useState(''); const [ack, setAck] = useState(false); const [ackNote, setAckNote] = useState('');
  const [changes, setChanges] = useState<RequiredChange[]>([{ field: '', message: '' }]); const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const mine = [open.createdBy, open.submittedBy, c.createdBy].includes(me);
  const pass = reachesPass(open);
  const go = async () => {
    if (!token || !mode) return;
    setBusy(true); setMsg(null);
    try {
      if (mode === 'approve') {
        await adminCampaignApi.approve(token, c.id, { version: c.version, ...(reason.trim() ? { reason: reason.trim() } : {}), ...(note.trim() ? { internalNote: note.trim() } : {}),
          ...(pass ? { passExposureAcknowledged: ack, passExposureNote: ackNote.trim() } : {}) });
        await onDone(tx('ac.d.approved'));
      } else {
        const rc = changes.filter(x => x.message.trim()).map(x => ({ ...(x.field ? { field: x.field } : {}), message: x.message.trim() }));
        await adminCampaignApi.reject(token, c.id, { version: c.version, reasonCategory: category, reason: reason.trim(), requiredChanges: rc, ...(note.trim() ? { internalNote: note.trim() } : {}) });
        await onDone(tx('ac.d.rejected'));
      }
    } catch (e) { const x = explainA(e, tx); setMsg(x.message); if (x.code === 'version_conflict') await onDone(x.message, 'error'); }
    finally { setBusy(false); }
  };
  const ready = mode === 'approve' ? (!pass || (ack && ackNote.trim().length >= 3)) // D-R129: a category, a real explanation and at least one change the gym can act on.
    : !!category && reason.trim().length >= 10 && changes.some(x => x.message.trim().length >= 3) && changes.every(x => !x.message.trim() || x.message.trim().length >= 3);
  return (
    <Section title={tx('ac.sec.decide')} id="ac-decide">
      {mine && <Alert tone="warning"><span data-testid="ac-self">{tx('ac.d.self')}</span></Alert>}
      {msg && <Alert tone="error"><span data-testid="ac-decide-msg">{msg}</span></Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant={mode === 'approve' ? 'primary' : 'secondary'} onClick={() => setMode('approve')} data-testid="ac-approve-open">{tx('ac.d.approve')}</Button>
        <Button variant={mode === 'reject' ? 'primary' : 'secondary'} onClick={() => setMode('reject')} data-testid="ac-reject-open">{tx('ac.d.reject')}</Button>
      </div>
      {mode && <div className="space-y-3">
        {mode === 'reject' && <div className="w-full sm:w-80"><Field label={tx('ac.d.category')} required>
          <Select value={category} onChange={e => setCategory(e.target.value)} data-testid="ac-reject-category">
            <option value="">{tx('ac.d.category.pick')}</option>{REJECTION_CATEGORIES.map(k => <option key={k} value={k}>{tx(`ac.d.cat.${k}`)}</option>)}
          </Select>
        </Field></div>}
        <Field label={tx(mode === 'approve' ? 'ac.d.reason.gym.optional' : 'ac.d.reason.gym')} required={mode === 'reject'} hint={mode === 'reject' ? tx('ac.d.reason.hint') : undefined}>
          <Textarea rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} data-testid="ac-reason" />
        </Field>
        {mode === 'reject' && <fieldset className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3" data-testid="ac-changes">
          <legend className="px-1 text-sm font-medium">{tx('ac.d.changes')}</legend>
          <p className="text-xs text-[var(--color-fg-tertiary)]">{tx('ac.d.changes.hint')}</p>
          {changes.map((ch, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="w-full sm:w-48"><Field label={tx('ac.d.change.field')}>
                <Select value={ch.field ?? ''} onChange={e => setChanges(cs => cs.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))} data-testid={`ac-change-field-${i}`}>
                  <option value="">{tx('ac.d.change.general')}</option>{CHANGE_FIELDS.map(([f, k]) => <option key={f} value={f}>{tx(k)}</option>)}
                </Select>
              </Field></div>
              <div className="min-w-0 flex-1"><Field label={tx('ac.d.change.message')}>
                <Input maxLength={300} value={ch.message} onChange={e => setChanges(cs => cs.map((x, j) => (j === i ? { ...x, message: e.target.value } : x)))} data-testid={`ac-change-msg-${i}`} />
              </Field></div>
              {changes.length > 1 && <Button size="sm" variant="ghost" onClick={() => setChanges(cs => cs.filter((_, j) => j !== i))}>{tx('ac.d.change.remove')}</Button>}
            </div>
          ))}
          {changes.length < 10 && <Button size="sm" variant="secondary" onClick={() => setChanges(cs => [...cs, { field: '', message: '' }])} data-testid="ac-change-add">{tx('ac.d.change.add')}</Button>}
        </fieldset>}
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] p-3">
          <Badge tone="gray">{tx('ac.d.internal.badge')}</Badge>
          <Field label={tx('ac.d.internal')}><Textarea rows={2} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} data-testid="ac-internal" /></Field>
          {mode === 'approve' && pass && <>
            <Checkbox checked={ack} onChange={e => setAck(e.target.checked)} label={tx('ac.d.passAck')} data-testid="ac-pass-ack" />
            <Field label={tx('ac.d.passNote')} required><Textarea rows={2} maxLength={1000} value={ackNote} onChange={e => setAckNote(e.target.value)} data-testid="ac-pass-note" /></Field>
          </>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} disabled={!ready} onClick={() => void go()} data-testid={mode === 'approve' ? 'ac-approve-go' : 'ac-reject-go'}>{tx(mode === 'approve' ? 'ac.d.approve.go' : 'ac.d.reject.go')}</Button>
          <Button variant="secondary" onClick={() => setMode(null)}>{tx('ac.notNow')}</Button>
        </div>
      </div>}
    </Section>
  );
}

/** Items 18–19: put on hold (any kind) and lift a FitFlex hold. A gym's own pause is the gym's to resume. */
function Govern({ c, tx, onDone }: { c: AdminCampaign; tx: Tx; onDone: (t: string, tone?: 'success' | 'error') => Promise<void> }) {
  const { token, locale } = useApp();
  const [kind, setKind] = useState('admin_suspension'); const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const held = c.status === 'paused' && c.holdBy === 'admin'; // a system hold (gym not eligible) clears itself; a gym's pause is the gym's
  const act = async () => {
    if (!token) return;
    setBusy(true); setMsg(null);
    try {
      if (held) { await adminCampaignApi.lift(token, c.id, { version: c.version, reason: reason.trim() }); await onDone(tx('ac.g.lifted')); }
      else { await adminCampaignApi.suspend(token, c.id, { version: c.version, reason: reason.trim(), holdKind: kind }); await onDone(tx('ac.g.suspended')); }
      setReason('');
    } catch (e) { setMsg(explainA(e, tx).message); }
    finally { setBusy(false); }
  };
  return (
    <Section title={tx('ac.sec.govern')} id="ac-govern">
      {msg && <Alert tone="error"><span data-testid="ac-govern-msg">{msg}</span></Alert>}
      {held && <Alert tone="warning"><div data-testid="ac-held">
        <p>{tx('ac.g.current', { date: fmtDay(c.updatedAt, locale), kind: tx(`ac.hk.${c.holdKind}`) })}</p>
        {c.holdReason && <p className="text-sm">{c.holdReason}</p>}
        <p className="text-sm">{tx(c.redemptionWhileHeld === 'allowed' ? 'ac.g.redeem.allowed' : 'ac.g.redeem.blocked')}</p>
      </div></Alert>}
      {c.status === 'paused' && c.holdBy === 'owner' && <p className="text-sm" data-testid="ac-gym-pause">{tx('ac.g.gymPause', { category: c.holdReasonCategory ? tx(`pc.l.pc.${c.holdReasonCategory}`) : '—' })}</p>}
      {held && c.holdKind === 'permanent_closure' ? <p className="text-sm">{tx('ac.g.permanent')}</p> : <>
        {!held && <Field label={tx('ac.g.kind')}><Select value={kind} onChange={e => setKind(e.target.value)} data-testid="ac-hold-kind" className="max-w-md">
          {HOLD_KINDS.map(k => <option key={k} value={k}>{tx(`ac.hk.${k}`)}</option>)}
        </Select></Field>}
        <Field label={tx(held ? 'ac.g.liftReason' : 'ac.g.reason')} required><Textarea rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} data-testid="ac-hold-reason" /></Field>
        <Button variant={held ? 'primary' : 'secondary'} loading={busy} disabled={reason.trim().length < 3} onClick={() => void act()} data-testid={held ? 'ac-lift' : 'ac-suspend'}>{tx(held ? 'ac.g.lift' : 'ac.g.suspend')}</Button>
      </>}
    </Section>
  );
}

/** D-R101 (items 12–13): what the last exposure review covered, and recording a renewed review to raise the ceiling. */
function PassExposure({ c, tx, me, onDone }: { c: AdminCampaign; tx: Tx; me: string; onDone: (t: string, tone?: 'success' | 'error') => Promise<void> }) {
  const { token, locale } = useApp();
  const [ceiling, setCeiling] = useState(''); const [ack, setAck] = useState(false); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const cur = c.currentTerms;
  const reviewed = c.passExposureReviewedInventory;
  const go = async () => {
    if (!token) return;
    setBusy(true); setMsg(null);
    try { const saved = await adminCampaignApi.passExposureReview(token, c.id, { version: c.version, inventoryCeiling: Number(ceiling), passExposureAcknowledged: true, passExposureNote: note.trim() }); await onDone(tx('ac.pass.done', { n: saved.passExposureReviewedInventory ?? ceiling })); }
    catch (e) { setMsg(explainA(e, tx).message); }
    finally { setBusy(false); }
  };
  return (
    <Section title={tx('ac.sec.pass')} id="ac-pass">
      <p className="text-sm" data-testid="ac-pass-reviewed">{reviewed != null ? tx('ac.pass.reviewed', { n: reviewed }) : tx('ac.pass.none')}</p>
      {cur?.passExposureAckAt && <p className="text-xs text-[var(--color-fg-tertiary)]">{tx('ac.pass.ack', { date: fmtTime(cur.passExposureAckAt, locale), who: cur.passExposureAckBy === me ? tx('ac.t.you') : tx('ac.t.other') })}</p>}
      {cur?.passExposureNote && <p className="text-xs"><Badge tone="gray">{tx('ac.d.internal.badge')}</Badge> {tx('ac.pass.note', { note: cur.passExposureNote })}</p>}
      {reachesPass(cur) && ['scheduled', 'active', 'paused'].includes(c.status) && !c.enrolmentClosed && <div className="space-y-2 border-t border-[var(--color-border-secondary)] pt-3">
        <h3 className="font-semibold">{tx('ac.pass.raise')}</h3>
        {msg && <Alert tone="error"><span data-testid="ac-pass-msg">{msg}</span></Alert>}
        <Field label={tx('ac.pass.ceiling')} hint={tx('ac.pass.ceiling.hint', { reviewed: reviewed ?? 0, total: c.inventoryTotal })}>
          <Input type="number" inputMode="numeric" value={ceiling} onChange={e => setCeiling(e.target.value)} className="max-w-40" data-testid="ac-pass-ceiling" />
        </Field>
        <Checkbox checked={ack} onChange={e => setAck(e.target.checked)} label={tx('ac.pass.ackBox')} data-testid="ac-pass-raise-ack" />
        <Field label={tx('ac.pass.noteLabel')} required><Textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} data-testid="ac-pass-raise-note" /></Field>
        <Button variant="secondary" loading={busy} disabled={!ack || !ceiling || note.trim().length < 3} onClick={() => void go()} data-testid="ac-pass-raise-go">{tx('ac.pass.go')}</Button>
      </div>}
    </Section>
  );
}
