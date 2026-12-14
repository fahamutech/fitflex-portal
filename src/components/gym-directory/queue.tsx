'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Badge, Button, Card, EmptyState, ErrorState, FilterChip, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { ListPage, ListingRow, Verification, areaText, directoryApi } from '@/lib/gym-directory';
import { CheckedDialog, joinedDate, useText } from './parts';

const VIEWS = ['due', 'never', 'overdue', 'due_soon'] as const;
const TONE: Record<Verification['status'], 'gray' | 'danger' | 'warning' | 'success'> = { never: 'gray', overdue: 'danger', due_soon: 'warning', ok: 'success' };

/** Listings whose details need checking again: never checked first, then the longest overdue. Nothing is unpublished or deleted for it. */
export function CheckQueue({ onOpen }: { onOpen: (id: string) => void }) {
  const { token, t } = useApp(); const tx = useText();
  const [view, setView] = useState<typeof VIEWS[number]>('due'); const [page, setPage] = useState(1); const [data, setData] = useState<ListPage | null>(null); const [failed, setFailed] = useState(false); const [check, setCheck] = useState<ListingRow | null>(null);
  const asked = useRef(0);
  const load = useCallback(() => { if (!token) return; const n = ++asked.current; setFailed(false); directoryApi.list(token, { view, page, sort: 'due' }).then(r => { if (n === asked.current) setData(r); }).catch(() => { if (n === asked.current) setFailed(true); }); }, [token, view, page]);
  useEffect(() => { load(); }, [load]);
  if (failed) return <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} />;
  const status = (r: ListingRow) => <Badge tone={TONE[r.verification.status]}>{tx(`gd.check.${r.verification.status}`)}</Badge>;
  const next = (r: ListingRow) => joinedDate(r.verification.nextDueAt) ?? tx('gd.check.now');
  const actions = (r: ListingRow) => <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="secondary" aria-label={tx('gd.openNamed', { name: r.name })} onClick={() => onOpen(r.id)}>{tx('gd.open')}</Button><Button type="button" size="sm" variant="secondary" aria-label={tx('gd.checked.named', { name: r.name })} onClick={() => setCheck(r)}>{tx('gd.checkedToday')}</Button></div>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.check.about', { n: data?.reverifyMonths ?? 6 })}</p>
      <div role="group" aria-label={tx('gd.views')} className="flex flex-wrap gap-2">{VIEWS.map(v => <FilterChip key={v} selected={view === v} count={data?.counts[v]} onClick={() => { setView(v); setPage(1); }} data-testid={`gd-queue-${v}`}>{tx(v === 'due' ? 'gd.view.due' : `gd.check.${v}`)}</FilterChip>)}</div>
      <Card className="p-5" data-testid="gd-queue">
        {!data ? <SkeletonTable rows={5} columns={5} /> : !data.items.length ? <EmptyState title={tx('gd.check.none')} /> : <>
          <div className="hidden md:block"><Table aria-label={tx('gd.section.check')}>
            <THead><Tr><Th>{tx('gd.col.gym')}</Th><Th>{tx('gd.col.status')}</Th><Th>{tx('gd.col.checked')}</Th><Th>{tx('gd.col.next')}</Th><Th>{tx('gd.col.checkedBy')}</Th><Th><span className="sr-only">{tx('gd.col.actions')}</span></Th></Tr></THead>
            <TBody>{data.items.map(r => <Tr key={r.id} data-testid="gd-queue-row"><Td><div className="font-semibold [overflow-wrap:anywhere]">{r.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{areaText(r.area) || tx('gd.area.none')}</div></Td><Td>{status(r)}</Td><Td>{joinedDate(r.infoVerifiedAt) ?? tx('gd.never')}</Td><Td>{next(r)}</Td><Td>{r.checkedBy ?? tx(r.infoVerifiedAt ? 'gd.h.someone' : 'gd.check.nobody')}</Td><Td>{actions(r)}</Td></Tr>)}</TBody>
          </Table></div>
          <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.items.map(r => <li key={r.id} className="space-y-1.5 py-4" data-testid="gd-queue-card"><div className="flex flex-wrap items-center gap-2 font-semibold [overflow-wrap:anywhere]">{r.name} {status(r)}</div>
            <div className="text-sm">{tx('gd.col.checked')}: {joinedDate(r.infoVerifiedAt) ?? tx('gd.never')}{r.checkedBy ? `, ${r.checkedBy}` : ''}</div><div className="text-sm">{tx('gd.col.next')}: {next(r)}</div>{actions(r)}</li>)}</ul>
          <Pager className="mt-4" from={(data.page - 1) * data.limit + 1} to={Math.min(data.page * data.limit, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.limit)} onPage={setPage} testId="gd-queue-pager" /></>}
      </Card>
      {check && token && <CheckedDialog listing={check} token={token} onDone={load} onClose={() => setCheck(null)} />}
    </div>
  );
}
