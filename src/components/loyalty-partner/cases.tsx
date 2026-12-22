'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, Field, KeyValueList, SkeletonTable, Table, TBody, Td, Textarea, Th, THead, Tr } from '@/components/shared';
import { eatStamp, errorKey, newKey, partnerApi, pick, type PartnerCase } from '@/lib/loyalty-partner';
import { useTx } from './text';

const tone = (c: PartnerCase) => (c.status === 'information_needed' ? 'warning' : c.status === 'resolved' ? (c.outcome === 'reward_restored' ? 'success' : 'gray') : 'info') as 'warning' | 'success' | 'gray' | 'info';

/**
 * M6E.7: this gym's reward cases on the M6b partner APIs. "Correction requests" are the cases this gym asked for (a
 * correction_request submission), as on mobile. FitFlex decides every case; there is no decision control here.
 */
export function Cases({ gymId, onlyRequests, caseId, onOpen }: { gymId: string; onlyRequests: boolean; caseId: string | null; onOpen: (id: string | null) => void }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [rows, setRows] = useState<PartnerCase[] | null>(null); const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { setRows(await partnerApi.cases(token, gymId)); } catch { setFailed(true); }
  }, [token, gymId]);
  useEffect(() => { if (!caseId) { setRows(null); load(); } }, [load, caseId]);
  if (caseId) return <CaseDetail gymId={gymId} id={caseId} onBack={() => onOpen(null)} onOpen={onOpen} />;
  const list = (rows ?? []).filter(c => !onlyRequests || c.submissions.some(s => s.kind === 'correction_request'));
  const btn = (c: PartnerCase) => <Button type="button" size="sm" variant="secondary" onClick={() => onOpen(c.id)} aria-label={tx('pr.c.title', { id: c.reference })} data-testid="pr-c-open">{tx('pr.c.view')}</Button>;
  return (
    <Card className="p-5" data-testid={onlyRequests ? 'pr-corrections' : 'pr-cases'}>
      <p className="mb-3 text-sm text-[var(--color-fg-secondary)]">{tx('pr.c.onlyFitFlex')}</p>
      {failed && <Alert tone="error"><span data-testid="pr-c-failed">{tx('pr.c.unavailable')}</span> <Button type="button" size="sm" variant="link" onClick={load}>{tx('pr.pending.retry')}</Button></Alert>}
      {!rows ? (failed ? null : <SkeletonTable rows={4} columns={4} />) : !list.length ? <EmptyState title={onlyRequests ? tx('pr.c.corrections.empty') : tx('pr.c.empty')} /> : <>
        <div className="hidden md:block"><Table aria-label={tx('pr.c.table')}>
          <THead><Tr><Th>{tx('pr.c.col.reference')}</Th><Th>{tx('pr.c.col.kind')}</Th><Th>{tx('pr.v.reward')}</Th><Th>{tx('pr.c.col.status')}</Th><Th>{tx('pr.c.col.opened')}</Th><Th><span className="sr-only">{tx('pr.c.view')}</span></Th></Tr></THead>
          <TBody>{list.map(c => <Tr key={c.id} data-testid="pr-c-row"><Td className="font-semibold tabular-nums">{c.reference}</Td><Td>{tx(`pr.c.kind.${c.kind === 'appeal' ? 'appeal' : 'standard'}`)}</Td>
            <Td>{pick(c.reward.name, locale) || '—'}</Td><Td><Badge tone={tone(c)}>{tx(`pr.c.status.${c.status}`)}</Badge></Td><Td className="whitespace-nowrap">{eatStamp(c.openedAt, locale)}</Td><Td>{btn(c)}</Td></Tr>)}</TBody>
        </Table></div>
        <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{list.map(c => (
          <li key={c.id} className="space-y-1 py-3" data-testid="pr-c-card"><div className="flex items-center justify-between gap-2"><span className="font-semibold tabular-nums">{c.reference}</span><Badge tone={tone(c)}>{tx(`pr.c.status.${c.status}`)}</Badge></div>
            <div className="text-sm">{tx(`pr.c.kind.${c.kind === 'appeal' ? 'appeal' : 'standard'}`)} · {pick(c.reward.name, locale) || '—'}</div>
            <div className="text-sm text-[var(--color-fg-tertiary)]">{eatStamp(c.openedAt, locale)}</div>{btn(c)}</li>))}</ul>
      </>}
    </Card>
  );
}

function CaseDetail({ gymId, id, onBack, onOpen }: { gymId: string; id: string; onBack: () => void; onOpen: (id: string) => void }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [c, setC] = useState<PartnerCase | null>(null); const [failed, setFailed] = useState(false);
  const [reply, setReply] = useState(''); const [appeal, setAppeal] = useState(''); const [appealOpen, setAppealOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [sending, setSending] = useState(false);
  const keys = useRef(new Map<string, string>());
  const keyOf = (what: string) => { if (!keys.current.has(what)) keys.current.set(what, newKey('pcs')); return keys.current.get(what)!; };
  const head = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { setC(await partnerApi.caseOne(token, gymId, id)); } catch { setFailed(true); }
  }, [token, gymId, id]);
  useEffect(() => { setC(null); setNotice(null); setErr(null); load(); }, [load]);
  useEffect(() => { if (c) head.current?.focus(); }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendReply = async () => {
    if (!token) return;
    if (reply.trim().length < 3) return setErr(tx('pr.m.explainHint'));
    setSending(true); setErr(null);
    try { setC(await partnerApi.answer(token, gymId, id, { explanation: reply.trim(), idempotencyKey: keyOf(`reply|${reply.trim()}`) })); setReply(''); setNotice(tx('pr.c.replied')); }
    catch (e) { setErr(tx(errorKey(e))); } finally { setSending(false); }
  };
  const sendAppeal = async () => {
    if (!token) return;
    if (appeal.trim().length < 10) return setErr(tx('pr.c.appealShort'));
    setSending(true); setErr(null);
    try { const a = await partnerApi.appeal(token, gymId, id, { explanation: appeal.trim(), idempotencyKey: keyOf(`appeal|${appeal.trim()}`) }); setAppeal(''); setAppealOpen(false); setNotice(tx('pr.c.appealSent')); if (a?.id) onOpen(a.id); else load(); }
    catch (e) { setErr(tx(errorKey(e))); } finally { setSending(false); }
  };

  if (failed) return <Card className="p-5"><Alert tone="error">{tx('pr.c.unavailable')}</Alert><Button type="button" variant="ghost" className="mt-3" onClick={onBack}>{tx('pr.c.back')}</Button></Card>;
  if (!c) return <Card className="p-5"><SkeletonTable rows={4} columns={2} /></Card>;
  const events: Array<[string, string]> = ([
    ['opened', c.openedAt] as [string, string],
    ...c.submissions.map(s => [s.kind, s.at] as [string, string]),
    ...(c.informationRequest?.at ? [['information_requested', c.informationRequest.at] as [string, string]] : []),
    ...(c.decidedAt ? [['decided', c.decidedAt] as [string, string]] : []),
  ]).filter(([, at]) => !!at).sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]));
  const known = new Set(['opened', 'correction_request', 'information_requested', 'information', 'appeal', 'decided']);

  return (
    <Card className="p-5" data-testid="pr-case">
      <Button type="button" variant="link" onClick={onBack} data-testid="pr-c-back">← {tx('pr.c.back')}</Button>
      <p className="mt-2 text-sm text-[var(--color-fg-tertiary)]">{tx(`pr.c.kind.${c.kind === 'appeal' ? 'appeal' : 'standard'}`)}</p>
      <h2 ref={head} tabIndex={-1} className="text-xl font-semibold tabular-nums outline-none">{tx('pr.c.title', { id: c.reference })}</h2>
      <div className="mt-1"><Badge tone={tone(c)}><span data-testid="pr-c-status">{tx(`pr.c.status.${c.status}`)}</span></Badge></div>
      <KeyValueList className="mt-3" items={[
        ...(pick(c.reward.name, locale) ? [{ label: tx('pr.v.reward'), value: pick(c.reward.name, locale) }] : []),
        ...(c.member.displayName ? [{ label: tx('pr.v.member'), value: c.member.displayName }] : []),
        ...(c.reward.redeemedAt ? [{ label: tx('pr.success.when'), value: eatStamp(c.reward.redeemedAt, locale) }] : []),
      ]} />
      <div role="status" aria-live="polite">{notice && <Alert tone="success" className="mt-3"><span data-testid="pr-c-notice">{notice}</span></Alert>}</div>
      {c.status !== 'resolved' && <Alert tone="info" className="mt-3">{tx('pr.c.noReverse')}</Alert>}
      {c.status === 'resolved' && c.outcome && <Alert tone={c.outcome === 'reward_restored' ? 'success' : 'info'} className="mt-3"><span data-testid="pr-c-outcome">{tx(`pr.c.outcome.${c.outcome}`)}</span></Alert>}
      {c.message && <div className="mt-3"><KeyValueList items={[{ label: tx('pr.c.message'), value: c.message }]} /></div>}

      <h3 className="mt-5 font-semibold">{tx('pr.c.timeline')}</h3>
      <ol className="mt-2 space-y-2 border-s border-[var(--color-border-secondary)] ps-4" data-testid="pr-c-timeline">
        {events.map(([k, at], i) => <li key={i}><div className="text-sm font-medium">{known.has(k) ? tx(`pr.c.ev.${k}`) : k}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{eatStamp(at, locale)}</div></li>)}
      </ol>

      {c.status === 'information_needed' && <div className="mt-5 space-y-2" data-testid="pr-c-ask">
        <h3 className="font-semibold">{tx('pr.c.ask')}</h3>
        {c.informationRequest?.message && <p className="text-sm">{c.informationRequest.message}</p>}
        <div className="max-w-lg"><Field label={tx('pr.c.reply')} hint={tx('pr.m.explainHint')}><Textarea rows={4} maxLength={1000} value={reply} onChange={e => setReply(e.target.value)} data-testid="pr-c-reply" /></Field></div>
        <Button type="button" loading={sending} onClick={sendReply} data-testid="pr-c-reply-send">{tx('pr.c.replySend')}</Button>
      </div>}

      {c.status === 'resolved' && (c.appeal.allowed ? <div className="mt-5 space-y-2" data-testid="pr-c-appeal-box">
        {c.appeal.deadline && <p className="text-sm">{tx('pr.c.appealUntil', { date: eatStamp(c.appeal.deadline, locale) })}</p>}
        {!appealOpen ? <Button type="button" variant="secondary" onClick={() => setAppealOpen(true)} data-testid="pr-c-appeal">{tx('pr.c.appeal')}</Button> : <>
          <div className="max-w-lg"><Field label={tx('pr.c.appealWhy')}><Textarea rows={4} maxLength={1000} value={appeal} onChange={e => setAppeal(e.target.value)} data-testid="pr-c-appeal-text" /></Field></div>
          <Button type="button" loading={sending} onClick={sendAppeal} data-testid="pr-c-appeal-send">{tx('pr.c.appealSend')}</Button></>}
      </div> : c.kind !== 'appeal' && !c.appeal.appealCaseIds.length ? <p className="mt-5 text-sm text-[var(--color-fg-secondary)]">{tx('pr.c.appealClosed')}</p> : null)}
      {c.appeal.appealCaseIds.map(a => <Button key={a} type="button" variant="link" className="mt-2" onClick={() => onOpen(a)} data-testid="pr-c-open-appeal">{tx('pr.c.openAppeal')}</Button>)}
      {c.appealOf && <Button type="button" variant="link" className="mt-2" onClick={() => onOpen(c.appealOf!)}>{tx('pr.c.openOriginal')}</Button>}
      {err && <Alert tone="error" className="mt-3"><span data-testid="pr-c-error">{err}</span></Alert>}
    </Card>
  );
}
