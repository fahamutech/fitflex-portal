'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, FilterChip, Input, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr, useToast } from '@/components/shared';
import { Dialog } from '@/components/dialog';
import { isOff } from '@/lib/gym-directory';
import { DemandPage, DemandPeople, DemandRow, INTERESTS, MemberReport, REPORT_STATUSES, ReportStatus, ReportsPage, demandApi, demandErrorKey } from '@/lib/gym-demand';
import { joinedDate, useText } from './parts';

const interestText = (tx: ReturnType<typeof useText>, g: DemandRow) => INTERESTS.filter(i => g.interests[i]).sort((a, b) => g.interests[b] - g.interests[a]).map(i => `${tx(`gm.interest.${i}`)} (${g.interests[i]})`).join(', ') || '–';
const range = (d: { page: number; limit: number; total: number }) => ({ from: (d.page - 1) * d.limit + 1, to: Math.min(d.page * d.limit, d.total), total: d.total, page: d.page, pages: Math.ceil(d.total / d.limit) });

/** Who asked for one gym. The server records each time this is opened. */
function WhoAsked({ gym, onClose }: { gym: DemandRow; onClose: () => void }) {
  const { token, t } = useApp(); const tx = useText();
  const [page, setPage] = useState(1); const [data, setData] = useState<DemandPeople | null>(null); const [failed, setFailed] = useState(false); const asked = useRef(0);
  const load = useCallback(() => { if (!token) return; const n = ++asked.current; setFailed(false); demandApi.people(token, gym.id, page).then(r => { if (n === asked.current) setData(r); }).catch(() => { if (n === asked.current) setFailed(true); }); }, [token, gym.id, page]);
  useEffect(() => { load(); }, [load]);
  return (
    <Dialog open onClose={onClose} title={tx('gm.people.title', { name: gym.name })} description={tx('gm.people.about')} sheetOnMobile focusTitle testId="gm-people">
      <div className="space-y-3">
        {failed ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : !data ? <SkeletonTable rows={3} columns={2} /> : !data.people.length ? <EmptyState title={tx('gm.people.none')} /> : <>
          <ul className="divide-y divide-[var(--color-border-secondary)]">{data.people.map(p => (
            <li key={p.id} className="space-y-1 py-3 text-sm" data-testid="gm-person">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold [overflow-wrap:anywhere]">{p.name ?? tx('gm.people.noName')}</span><span className="text-[var(--color-fg-tertiary)]">{tx('gm.people.asked', { date: joinedDate(p.askedAt) ?? '' })}</span></div>
              {!!p.interests.length && <div>{p.interests.map(i => tx(`gm.interest.${i}`)).join(', ')}</div>}
              {p.notify && <Badge tone="info">{tx('gm.people.notify')}</Badge>}
            </li>))}</ul>
          <Pager {...range(data)} onPage={setPage} testId="gm-people-pager" /></>}
      </div>
    </Dialog>
  );
}

function Wanted({ onOpen, onOff }: { onOpen: (id: string) => void; onOff: () => void }) {
  const { token, t } = useApp(); const tx = useText();
  const [who, setWho] = useState<DemandRow | null>(null); const [page, setPage] = useState(1); const [data, setData] = useState<DemandPage | null>(null); const [failed, setFailed] = useState(false); const asked = useRef(0);
  const load = useCallback(() => { if (!token) return; const n = ++asked.current; setFailed(false); demandApi.wanted(token, '', page).then(r => { if (n === asked.current) setData(r); }).catch(e => { if (n !== asked.current) return; if (isOff(e)) onOff(); else setFailed(true); }); }, [token, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const name = (g: DemandRow) => <><div className="flex flex-wrap items-center gap-1.5">{g.stage === 'listed' ? <button type="button" className="text-left font-semibold text-[var(--color-brand-700)] underline [overflow-wrap:anywhere]" onClick={() => onOpen(g.id)}>{g.name}</button> : <span className="font-semibold [overflow-wrap:anywhere]">{g.name}</span>}
    {g.stage !== 'listed' ? <Badge tone={g.stage === 'live' ? 'success' : 'warning'}>{tx(`gm.stage.${g.stage}`)}</Badge> : g.claimed && <Badge tone="info">{tx('gm.claimed')}</Badge>}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{[g.area.district, g.area.region].filter(Boolean).join(', ')}</div></>;
  const count = (g: DemandRow) => <button type="button" className="min-h-6 min-w-6 text-left font-semibold tabular-nums text-[var(--color-brand-700)] underline" aria-label={`${g.requests}. ${tx('gm.people.open', { name: g.name })}`} onClick={() => setWho(g)} data-testid="gm-who">{g.requests}</button>;
  return (
    <Card className="space-y-4 p-5" data-testid="gm-wanted"><div><h2 className="font-semibold">{tx('gm.wanted')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gm.wanted.about')}</p></div>
      {failed ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : !data ? <SkeletonTable rows={4} columns={4} /> : !data.gyms.length ? <EmptyState title={tx('gm.wanted.none')} /> : <>
        <p className="text-sm" role="status">{tx('gm.wanted.total', { requests: data.requests, gyms: data.total })}</p>
        <div className="hidden md:block"><Table aria-label={tx('gm.wanted')}><THead><Tr><Th>{tx('gm.col.gym')}</Th><Th>{tx('gm.col.requests')}</Th><Th>{tx('gm.col.know')}</Th><Th>{tx('gm.col.interests')}</Th></Tr></THead>
          <TBody>{data.gyms.map(g => <Tr key={g.id} data-testid="gm-row"><Td>{name(g)}</Td><Td>{count(g)}</Td><Td className="tabular-nums">{g.wantToKnow}</Td><Td>{interestText(tx, g)}</Td></Tr>)}</TBody></Table></div>
        <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.gyms.map(g => <li key={g.id} className="space-y-1 py-4 text-sm" data-testid="gm-card">{name(g)}<div>{tx('gm.col.requests')}: {count(g)}</div><div>{tx('gm.col.know')}: {g.wantToKnow}</div><div>{tx('gm.col.interests')}: {interestText(tx, g)}</div></li>)}</ul>
        <Pager {...range(data)} onPage={setPage} testId="gm-pager" /></>}
      {who && <WhoAsked gym={who} onClose={() => setWho(null)} />}
    </Card>
  );
}

function ReportRow({ report, onOpen, onClosed }: { report: MemberReport; onOpen: (id: string) => void; onClosed: () => void }) {
  const { token } = useApp(); const tx = useText(); const toast = useToast();
  const [note, setNote] = useState(''); const [busy, setBusy] = useState<'done' | 'dismissed' | null>(null); const [error, setError] = useState<string | null>(null);
  async function close(status: 'done' | 'dismissed') {
    if (!token) return;
    setBusy(status); setError(null);
    try { await demandApi.close(token, report.id, status, note); toast.success(tx('gm.closed')); onClosed(); } catch (e) { setError(tx(demandErrorKey(e))); setBusy(null); }
  }
  return (
    <li className="space-y-2 py-4 text-sm" data-testid="gm-report">
      <div className="flex flex-wrap items-center gap-2"><button type="button" className="text-left font-semibold text-[var(--color-brand-700)] underline [overflow-wrap:anywhere]" onClick={() => onOpen(report.gym.id)}>{report.gym.name}</button><Badge tone="warning">{tx(`gm.kind.${report.kind}`)}</Badge><span className="text-[var(--color-fg-tertiary)]">{joinedDate(report.createdAt)}</span></div>
      {report.message && <p className="[overflow-wrap:anywhere]">{report.message}</p>}
      {report.status === 'open' ? <div className="flex flex-wrap items-end gap-3"><div className="w-full sm:w-72"><Field label={tx('gm.note')}><Input maxLength={500} value={note} onChange={e => setNote(e.target.value)} data-testid="gm-note" /></Field></div>
        <Button type="button" size="sm" variant="secondary" loading={busy === 'done'} disabled={!!busy} onClick={() => close('done')} data-testid="gm-done">{tx('gm.status.done')}</Button><Button type="button" size="sm" variant="secondary" loading={busy === 'dismissed'} disabled={!!busy} onClick={() => close('dismissed')} data-testid="gm-dismiss">{tx('gm.status.dismissed')}</Button></div>
        : <p className="text-[var(--color-fg-tertiary)]">{tx('gm.closedBy', { who: report.handledBy ?? tx('gd.team.unknown'), when: joinedDate(report.handledAt) ?? '' })}{report.staffNote && ` · ${report.staffNote}`}</p>}
      {error && <Alert tone="error">{error}</Alert>}
    </li>
  );
}

function Reports({ onOpen, onOff }: { onOpen: (id: string) => void; onOff: () => void }) {
  const { token, t } = useApp(); const tx = useText();
  const [status, setStatus] = useState<ReportStatus>('open'); const [page, setPage] = useState(1); const [data, setData] = useState<ReportsPage | null>(null); const [failed, setFailed] = useState(false); const asked = useRef(0);
  const load = useCallback(() => { if (!token) return; const n = ++asked.current; setFailed(false); demandApi.reports(token, status, page).then(r => { if (n === asked.current) setData(r); }).catch(e => { if (n !== asked.current) return; if (isOff(e)) onOff(); else setFailed(true); }); }, [token, status, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return (
    <Card className="space-y-4 p-5" data-testid="gm-reports"><div><h2 className="font-semibold">{tx('gm.reports')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gm.reports.about')}</p></div>
      <div role="group" aria-label={tx('gm.reports')} className="flex flex-wrap gap-2">{REPORT_STATUSES.map(s => <FilterChip key={s} selected={status === s} count={data?.counts[s]} onClick={() => { setStatus(s); setPage(1); }} data-testid={`gm-view-${s}`}>{tx(`gm.status.${s}`)}</FilterChip>)}</div>
      {failed ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : !data ? <SkeletonTable rows={3} columns={2} /> : !data.reports.length ? <EmptyState title={tx('gm.reports.none')} /> : <>
        <ul className="divide-y divide-[var(--color-border-secondary)]">{data.reports.map(r => <ReportRow key={r.id} report={r} onOpen={onOpen} onClosed={load} />)}</ul>
        <Pager {...range(data)} onPage={setPage} testId="gm-reports-pager" /></>}
    </Card>
  );
}

/** What members say: the gyms they want on FitFlex, and mistakes they saw on a listing. */
export function FromMembers({ onOpen }: { onOpen: (id: string) => void }) {
  const tx = useText(); const [off, setOff] = useState(false);
  if (off) return <EmptyState title={tx('gd.off.title')} body={tx('gm.off')} />;
  return <div className="space-y-5"><Reports onOpen={onOpen} onOff={() => setOff(true)} /><Wanted onOpen={onOpen} onOff={() => setOff(true)} /></div>;
}
