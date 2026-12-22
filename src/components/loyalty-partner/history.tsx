'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, KeyValueList, ListSearch, Radio, Select, SkeletonTable, Table, TBody, Td, Textarea, Th, THead, Tr } from '@/components/shared';
import { Dialog } from '@/components/dialog';
import { CORRECTION_REASONS, eatStamp, errorCode, errorKey, newKey, normaliseReference, partnerApi, pick, type PartnerCase, type Redemption } from '@/lib/loyalty-partner';
import { useTx } from './text';

const who = (p: Redemption['member']) => (typeof p === 'string' ? p : p?.displayName) || '—';
const rewardOf = (r: Redemption, locale: string) => pick(r.rewardName ?? r.reward?.name, locale) || '—';
const canCorrect = (r: Redemption) => r.status !== 'corrected' && !!r.correctionWindowEndsAt && Date.parse(r.correctionWindowEndsAt) > Date.now();
type Filters = { status: string; reference: string | null; from: string; to: string };
/** D-R72: keyset pages of the gym's redemptions, every filter applied by the server over the whole history (EAT days). */
function useRedemptions(gymId: string, f: Filters, ready: boolean) {
  const { token } = useApp();
  const [rows, setRows] = useState<Redemption[] | null>(null); const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'invalid'>('loading'); const asked = useRef(0);
  const load = useCallback(async (before: string | null, append: boolean) => {
    if (!token) return;
    const n = ++asked.current; setState('loading');
    try {
      const r = await partnerApi.history(token, gymId, { limit: 25, before, status: f.status || null, reference: f.reference, from: f.from || null, to: f.to || null });
      if (n !== asked.current) return;
      setRows(old => (append && old ? [...old, ...r.redemptions] : r.redemptions)); setNext(r.nextBefore); setState('ok');
    } catch (e) { if (n === asked.current) setState(errorCode(e) === 'validation_failed' ? 'invalid' : 'failed'); }
  }, [token, gymId, f.status, f.reference, f.from, f.to]);
  useEffect(() => { if (!ready) { asked.current += 1; return; } setRows(null); load(null, false); }, [load, ready]);
  return { rows, next, state, more: () => next && load(next, true), reload: () => load(null, false) };
}

export function History({ gymId, onCorrect }: { gymId: string; onCorrect: (r: Redemption) => void }) {
  const { locale } = useApp(); const tx = useTx();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  // An exact reference goes to the server; a partial one waits (with a hint) rather than filtering only what is loaded.
  const reference = normaliseReference(q);
  const refPartial = !!q.trim() && !reference;
  const badRange = !!from && !!to && from > to;
  const f = useMemo(() => ({ status, reference, from, to }), [status, reference, from, to]);
  const { rows, next, state, more, reload } = useRedemptions(gymId, f, !refPartial && !badRange);
  const [open, setOpen] = useState<Redemption | null>(null);
  const shown = rows ?? [];
  const filtered = !!(q || status || from || to);
  const badge = (r: Redemption) => (r.status === 'corrected' ? <Badge tone="warning">{tx('pr.h.corrected')}</Badge> : <Badge tone="success">{tx('pr.h.effective')}</Badge>);
  const openBtn = (r: Redemption) => <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(r)} aria-label={tx('pr.h.detail', { ref: r.reference })} data-testid="pr-h-open">{tx('pr.h.view')}</Button>;

  return (
    <Card className="p-5" data-testid="pr-history">
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <div className="sm:max-w-xs"><ListSearch label={tx('pr.h.search')} value={q} onChange={setQ} testId="pr-h-search" />
          {refPartial && <p className="mt-1 text-sm text-[var(--color-fg-secondary)]" data-testid="pr-h-ref-hint">{tx('pr.h.refHint')}</p>}</div>
        <div className="w-full sm:w-40"><Field label={tx('pr.h.status')}><Select value={status} onChange={e => setStatus(e.target.value)} data-testid="pr-h-status">
          <option value="">{tx('pr.h.all')}</option><option value="effective">{tx('pr.h.effective')}</option><option value="corrected">{tx('pr.h.corrected')}</option></Select></Field></div>
        <div className="w-full sm:w-44"><Field label={tx('pr.h.from')}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} data-testid="pr-h-from" /></Field></div>
        <div className="w-full sm:w-44"><Field label={tx('pr.h.to')} error={badRange ? tx('pr.h.badRange') : undefined}><Input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} data-testid="pr-h-to" /></Field></div>
        {filtered && <Button type="button" variant="ghost" onClick={() => { setQ(''); setStatus(''); setFrom(''); setTo(''); }}>{tx('pr.h.clear')}</Button>}
      </div>
      {state === 'invalid' && <Alert tone="warning"><span data-testid="pr-h-invalid">{tx('pr.h.badFilter')}</span></Alert>}
      {state === 'failed' && <Alert tone="error"><span data-testid="pr-h-failed">{tx('pr.h.unavailable')}</span> <Button type="button" size="sm" variant="link" onClick={reload}>{tx('pr.pending.retry')}</Button></Alert>}
      <div aria-busy={state === 'loading'}>
        {!rows ? (state === 'failed' || state === 'invalid' ? null : <SkeletonTable rows={5} columns={5} />) : !shown.length ? (
          <EmptyState title={filtered ? tx('pr.h.none') : tx('pr.h.empty')} />
        ) : <>
          <div className="hidden md:block"><Table aria-label={tx('pr.h.table')}>
            <THead><Tr><Th>{tx('pr.h.col.reference')}</Th><Th>{tx('pr.h.col.when')}</Th><Th>{tx('pr.h.col.reward')}</Th><Th>{tx('pr.h.col.member')}</Th><Th>{tx('pr.h.col.by')}</Th><Th>{tx('pr.h.col.status')}</Th><Th><span className="sr-only">{tx('pr.h.view')}</span></Th></Tr></THead>
            <TBody>{shown.map(r => <Tr key={r.reference} data-testid="pr-h-row">
              <Td className="font-semibold tabular-nums">{r.reference}</Td><Td className="whitespace-nowrap">{eatStamp(r.confirmedAt, locale)}</Td><Td>{rewardOf(r, locale)}</Td>
              <Td>{who(r.member)}</Td><Td>{who(r.confirmedBy)}</Td><Td>{badge(r)}</Td><Td>{openBtn(r)}</Td></Tr>)}</TBody>
          </Table></div>
          <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{shown.map(r => (
            <li key={r.reference} className="space-y-1 py-3" data-testid="pr-h-card">
              <div className="flex items-center justify-between gap-2"><span className="font-semibold tabular-nums">{r.reference}</span>{badge(r)}</div>
              <div className="text-sm">{rewardOf(r, locale)} · {who(r.member)}</div>
              <div className="text-sm text-[var(--color-fg-tertiary)]">{eatStamp(r.confirmedAt, locale)}</div>{openBtn(r)}</li>))}</ul>
        </>}
        {next && rows && <Button type="button" variant="secondary" className="mt-4" loading={state === 'loading'} onClick={() => more()} data-testid="pr-h-more">{tx('pr.h.more')}</Button>}
      </div>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open ? tx('pr.h.detail', { ref: open.reference }) : ''} testId="pr-h-detail">
        {open && <div className="space-y-3">
          <KeyValueList items={[
            { label: tx('pr.h.col.when'), value: eatStamp(open.confirmedAt, locale) },
            { label: tx('pr.h.col.reward'), value: rewardOf(open, locale) },
            { label: tx('pr.h.col.member'), value: who(open.member) },
            { label: tx('pr.h.col.by'), value: who(open.confirmedBy) },
            { label: tx('pr.h.col.status'), value: badge(open) },
          ]} />
          {open.status === 'corrected' ? <p className="text-sm">{tx('pr.h.correctedOn', { date: eatStamp(open.correctedAt, locale) })}</p>
            : canCorrect(open) ? <>
              <p className="text-sm" data-testid="pr-h-can">{tx('pr.h.canCorrect', { time: eatStamp(open.correctionWindowEndsAt, locale) })}</p>
              <Button type="button" onClick={() => { const r = open; setOpen(null); onCorrect(r); }} data-testid="pr-h-ask">{tx('pr.h.ask')}</Button>
            </> : <p className="text-sm" data-testid="pr-h-closed">{tx('pr.h.closed')}</p>}
          <div className="flex justify-end"><Button type="button" variant="ghost" onClick={() => setOpen(null)}>{tx('pr.h.close')}</Button></div>
        </div>}
      </Dialog>
    </Card>
  );
}

/** M6E.5/M6E.7 "Report a mistaken confirmation": pick a recent redemption still in its window, then the M6b request. */
export function Mistake({ gymId, preset, onViewCase }: { gymId: string; preset: Redemption | null; onViewCase: (id: string) => void }) {
  const { locale } = useApp(); const tx = useTx();
  const f = useMemo(() => ({ status: 'effective', reference: null, from: '', to: '' }), []);
  const { rows, state } = useRedemptions(gymId, f, true);
  const [picked, setPicked] = useState<Redemption | null>(preset);
  useEffect(() => { setPicked(preset); }, [preset]);
  const eligible = (rows ?? []).filter(canCorrect);
  return (
    <Card className="p-5" data-testid="pr-mistake">
      <p className="mb-4 text-sm">{tx('pr.m.intro')}</p>
      {picked ? <CorrectionForm gymId={gymId} r={picked} onBack={() => setPicked(null)} onViewCase={onViewCase} /> : <>
        <h2 className="mb-2 font-semibold">{tx('pr.m.pick')}</h2>
        {state === 'failed' && <Alert tone="error">{tx('pr.h.unavailable')}</Alert>}
        {!rows ? (state === 'failed' ? null : <SkeletonTable rows={3} columns={3} />) : !eligible.length ? <p className="text-sm" data-testid="pr-m-none">{tx('pr.m.noneToCorrect')}</p> : (
          <ul className="divide-y divide-[var(--color-border-secondary)]">{eligible.map(r => (
            <li key={r.reference} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid="pr-m-row">
              <div><div className="font-semibold tabular-nums">{r.reference}</div><div className="text-sm">{rewardOf(r, locale)} · {who(r.member)} · {eatStamp(r.confirmedAt, locale)}</div>
                <div className="text-sm text-[var(--color-fg-tertiary)]">{tx('pr.h.canCorrect', { time: eatStamp(r.correctionWindowEndsAt, locale) })}</div></div>
              <Button type="button" size="sm" onClick={() => setPicked(r)} aria-label={`${tx('pr.h.ask')} ${r.reference}`} data-testid="pr-m-pick">{tx('pr.h.ask')}</Button>
            </li>))}</ul>)}
      </>}
    </Card>
  );
}

function CorrectionForm({ gymId, r, onBack, onViewCase }: { gymId: string; r: Redemption; onBack: () => void; onViewCase: (id: string) => void }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [reason, setReason] = useState(''); const [text, setText] = useState(''); const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [sending, setSending] = useState(false); const [sent, setSent] = useState<PartnerCase | null>(null);
  const key = useRef(newKey('pcr'));
  const send = async () => {
    if (!reason) return setErr(tx('pr.m.reason'));
    if (text.trim().length < 3) return setErr(tx('pr.m.explainHint'));
    if (!sure) return setErr(tx('pr.m.confirmNeeded'));
    if (!token) return;
    setSending(true); setErr(null);
    try { setSent(await partnerApi.correction(token, gymId, r.reference, { reason, explanation: text.trim(), idempotencyKey: key.current })); }
    catch (e) { setErr(tx(errorKey(e))); } finally { setSending(false); }
  };
  if (sent) return (
    <div role="status" data-testid="pr-m-sent"><h2 className="font-semibold">{tx('pr.m.sent.title')}</h2>
      <p className="text-sm">{tx('pr.m.sent.body', { id: sent.reference ?? sent.id })}</p>
      <Button type="button" className="mt-3" onClick={() => onViewCase(sent.id)} data-testid="pr-m-view">{tx('pr.m.viewCase')}</Button></div>
  );
  return (
    <div className="space-y-3" data-testid="pr-m-form">
      <p className="text-sm"><span className="font-semibold tabular-nums">{r.reference}</span> · {rewardOf(r, locale)} · {who(r.member)} · {eatStamp(r.confirmedAt, locale)}</p>
      <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">{tx('pr.m.reason')}</legend>
        {CORRECTION_REASONS.map(x => <Radio key={x} name="pr-m-reason" value={x} checked={reason === x} onChange={() => setReason(x)} label={tx(`pr.m.reason.${x}`)} data-testid={`pr-m-reason-${x}`} />)}</fieldset>
      <div className="max-w-lg"><Field label={tx('pr.m.explain')} hint={tx('pr.m.explainHint')}><Textarea rows={4} maxLength={1000} value={text} onChange={e => setText(e.target.value)} data-testid="pr-m-text" /></Field></div>
      <Checkbox checked={sure} onChange={e => setSure(e.target.checked)} label={tx('pr.m.confirm')} data-testid="pr-m-sure" />
      {err && <Alert tone="error"><span data-testid="pr-m-error">{err}</span></Alert>}
      <div className="flex flex-wrap gap-2"><Button type="button" loading={sending} onClick={send} data-testid="pr-m-send">{tx('pr.m.send')}</Button>
        <Button type="button" variant="ghost" disabled={sending} onClick={onBack}>{tx('pr.un.back')}</Button></div>
    </div>
  );
}
