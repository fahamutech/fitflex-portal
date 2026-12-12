'use client';
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, RefreshCw } from 'lucide-react';
import { useApp } from '../../providers';
import { api, RecoveryFilter, RecoveryRow } from '@/lib/api';
import { RECOVERY_FILTERS, RECOVERY_TONE, whenText } from '@/lib/recovery';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, ListSearch, PageHeader, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr, usePagedSearch, tabListKeys } from '@/components/shared';
import { oldestFirst, waitingText } from '@/lib/waiting';
import { RecoveryCase } from '@/components/account-recovery';
import { fill } from '@/components/communication-shared';
import type { MessageKey } from '@/lib/i18n';

/**
 * Account recovery: people who lost every verified number and email and forgot
 * their PIN ask to move their account to a new number or email. The queue,
 * and one request at a time (?id=<id>) to compare answers with the account.
 */
export default function AccountRecoveryPage() {
  const { token, user, t, locale } = useApp();
  const [rows, setRows] = useState<RecoveryRow[] | null>(null);
  const [filter, setFilter] = useState<RecoveryFilter>('open');
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // Phase 2B S7: the queue failed to load. Shown with a retry, never as an empty queue.
  const [loadFailed, setLoadFailed] = useState(false);

  // The open request lives in the URL so it survives a refresh and can be shared.
  useEffect(() => {
    const sync = () => setOpenId(new URLSearchParams(window.location.search).get('id'));
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const open = (id: string | null) => {
    history.pushState(null, '', id ? `?id=${encodeURIComponent(id)}` : window.location.pathname);
    setOpenId(id);
  };

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      setRows((await api.recoveries(token, filter)).recoveries);
      setOff(false);
      setLoadFailed(false);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404) { setOff(true); setLoadFailed(false); }
      else setLoadFailed(true);
      setRows([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, filter]);
  useEffect(() => { load(); }, [load]);

  // Phase 2B S7: open requests are listed longest-waiting first; decided ones keep the server's order.
  // Search and paging run in the browser over the loaded requests.
  const waitingTab = filter === 'open';
  const ordered = waitingTab ? oldestFirst(rows ?? [], r => r.createdAt) : (rows ?? []);
  const list = usePagedSearch(ordered, r => [r.claimedName, r.accountName], 25, filter);

  if (!token || user?.userType !== 'admin') return null;

  if (openId) return <RecoveryCase id={openId} token={token} t={t} locale={locale} onBack={() => { open(null); load(); }} />;

  const kind = (type: string) => t(type === 'email' ? 'rec.email' : 'rec.phone');

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('rec.title')}
        description={t('rec.description')}
        actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" />{t('rec.refresh')}</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {loadFailed && (
        <div data-testid="rec-load-error">
          <ErrorState title={t('rec.loadError')} message={t('adminLoad.listBody')} onRetry={load} retryLabel={t('common.tryAgain')} />
        </div>
      )}

      {off ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center" data-testid="rec-off">
            <KeyRound className="h-6 w-6 text-[var(--color-fg-quaternary)]" />
            <p className="font-medium">{t('rec.off')}</p>
            <p className="text-sm text-[var(--color-fg-quaternary)]">{t('rec.offBody')}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div role="tablist" onKeyDown={tabListKeys} aria-label={t('rec.title')} className="flex w-fit max-w-full flex-wrap gap-1 self-start rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
            {RECOVERY_FILTERS.map(f => (
              <button key={f} role="tab" aria-selected={filter === f} onClick={() => { setRows(null); setFilter(f); }} data-testid={`rec-tab-${f}`}
                className={`flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold ${filter === f ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
                {t(`rec.filter.${f}` as MessageKey)}
              </button>
            ))}
          </div>

          {(rows ?? []).length > 0 && (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <ListSearch label={t('queue.search')} value={list.query} onChange={list.setQuery} testId="rec-search" />
              {waitingTab && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="rec-order-note">{t('wait.oldestFirst')}</p>}
            </div>
          )}

          {loadFailed ? null : (
          <Card>
            <CardContent className="p-0">
              {rows == null ? <div className="p-4" aria-busy="true" data-testid="rec-loading"><SkeletonTable rows={5} columns={5} /></div> : rows.length === 0 ? (
                <div className="p-4"><EmptyState icon={<KeyRound />} title={t('rec.empty')} /></div>
              ) : list.matching.length === 0 ? (
                <div className="p-4" data-testid="rec-no-match"><EmptyState title={t('queue.noMatch')} /></div>
              ) : (
                <Table aria-label={t('rec.title')} wrapperClassName="rounded-none border-0" className="min-w-[720px]" data-testid="rec-table">
                  <THead>
                    <Tr>
                      <Th>{t('rec.col.name')}</Th>
                      <Th>{t('rec.col.asked')}</Th>
                      <Th>{t('rec.col.moveTo')}</Th>
                      <Th>{t('rec.col.wait')}</Th>
                      <Th>{t('rec.col.answers')}</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {list.shown.map(r => (
                      <Tr key={r.id} className="cursor-pointer hover:bg-[var(--color-bg-secondary)]" onClick={() => open(r.id)} data-testid={`rec-row-${r.id}`}>
                        <Td>
                          <Button variant="link" className="h-auto px-0 text-left font-medium text-inherit" onClick={e => { e.stopPropagation(); open(r.id); }}>{r.claimedName}</Button>
                          <p className="text-xs text-[var(--color-fg-quaternary)]">{t('rec.accountName')}: {r.accountName || '—'}</p>
                        </Td>
                        <Td className="text-xs tabular-nums">
                          {whenText(r.createdAt, locale)}
                          {waitingTab && waitingText(r.createdAt, t) && <span className="block font-medium text-[var(--color-fg-primary)]" data-testid={`rec-wait-${r.id}`}>{t('wait.column')}: {waitingText(r.createdAt, t)}</span>}
                        </Td>
                        <Td>{kind(r.newIdentifierType)}</Td>
                        <Td>
                          {r.status !== 'open' ? <Badge tone={RECOVERY_TONE[r.status]}>{t(`rec.status.${r.status}` as MessageKey)}</Badge>
                            : r.ready ? <Badge tone="success">{t('rec.ready')}</Badge>
                            : <span className="text-xs">{fill(t('rec.canDecideAfter'), { time: whenText(r.waitUntil, locale) })}</span>}
                        </Td>
                        <Td>
                          <Badge tone={r.answered ? 'brand' : 'gray'}>{t(r.answered ? 'rec.answered' : 'rec.notAnswered')}</Badge>
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>
          )}
          <Pager from={list.from} to={list.to} total={list.matching.length} page={list.page} pages={list.pages} onPage={list.setPage} testId="rec-pager" />
        </>
      )}
    </div>
  );
}
