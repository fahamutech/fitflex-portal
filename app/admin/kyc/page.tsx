'use client';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useApp } from '../../providers';
import { api, KycCaseRow, KycCaseStatus, KycPartnerType } from '@/lib/api';
import { CASE_STATUS, PARTNER_TYPE_LABEL, QUEUE_TABS, day } from '@/lib/kyc';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, ListSearch, PageHeader, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr, usePagedSearch, tabListKeys } from '@/components/shared';
import { oldestFirst, waitingText } from '@/lib/waiting';
import { KycCaseView } from '@/components/kyc-case';

const TYPES: Array<KycPartnerType | 'all'> = ['all', 'gym_owner', 'trainer', 'vendor', 'corporate', 'event_organizer'];

/**
 * Partner verification: the queue of KYC/KYB cases, and one case at a time
 * (?case=<id>) to review documents, payout accounts and site visits and decide.
 */
export default function KycPage() {
  const { token, user, t } = useApp();
  const [rows, setRows] = useState<KycCaseRow[] | null>(null);
  const [tab, setTab] = useState<KycCaseStatus>('submitted');
  const [type, setType] = useState<KycPartnerType | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Phase 2B S7: the queue failed to load. Shown with a retry, never as an empty queue.
  const [loadFailed, setLoadFailed] = useState(false);

  // The open case lives in the URL so it survives a refresh and can be shared.
  useEffect(() => {
    const sync = () => setOpenId(new URLSearchParams(window.location.search).get('case'));
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const open = (id: string | null) => {
    history.pushState(null, '', id ? `?case=${encodeURIComponent(id)}` : window.location.pathname);
    setOpenId(id);
  };

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      setRows(await api.kycCases(token));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
      setRows(prev => prev ?? []);
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  // Phase 2B S7: cases still waiting on FitFlex (submitted, in review) are listed longest-waiting first;
  // the other tabs keep the server's order. Search and paging run in the browser over the loaded cases.
  const WAITING: KycCaseStatus[] = ['submitted', 'in_review'];
  const waitingTab = WAITING.includes(tab);
  const inTab = (rows ?? []).filter(r => (type === 'all' || r.partnerType === type) && r.status === tab);
  const ordered = waitingTab ? oldestFirst(inTab, r => r.submittedAt) : inTab;
  const list = usePagedSearch(ordered, r => [r.partnerName, r.legalName], 25, `${tab}:${type}`);

  if (!token || user?.userType !== 'admin') return null;

  if (openId) {
    const row = rows?.find(r => r.id === openId) ?? null;
    return <KycCaseView caseId={openId} partnerName={row?.partnerName ?? null} onBack={() => { open(null); load(); }} />;
  }

  const ofType = (rows ?? []).filter(r => type === 'all' || r.partnerType === type);
  const count = (s: KycCaseStatus) => ofType.filter(r => r.status === s).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Partner verification"
        description="KYC and KYB for gym owners, trainers, vendors, companies and event organizers. Take a submitted case into review, check its documents and payout account, then decide."
        actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" />Refresh</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {loadFailed && (
        <div data-testid="kyc-load-error">
          <ErrorState title={t('adminLoad.queueTitle')} message={t('adminLoad.listBody')} onRetry={load} retryLabel={t('common.tryAgain')} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" onKeyDown={tabListKeys} aria-label="Case status" className="flex max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
          {QUEUE_TABS.map(s => (
            <button key={s} role="tab" aria-selected={tab === s} onClick={() => setTab(s)} data-testid={`kyc-tab-${s}`}
              className={`flex min-h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${tab === s ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
              {CASE_STATUS[s].label}
              <span className="rounded-full bg-[var(--color-bg-tertiary)] px-1.5 text-xs tabular-nums">{count(s)}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--color-fg-tertiary)]">
          Partner
          <select className="ui-input w-auto py-1.5" value={type} onChange={e => setType(e.target.value as KycPartnerType | 'all')} data-testid="kyc-type-filter">
            {TYPES.map(t => <option key={t} value={t}>{t === 'all' ? 'All partners' : PARTNER_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
      </div>

      {inTab.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <ListSearch label={t('queue.search')} value={list.query} onChange={list.setQuery} testId="kyc-search" />
          {waitingTab && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="kyc-order-note">{t('wait.oldestFirst')}</p>}
        </div>
      )}

      {loadFailed && !(rows ?? []).length ? null : (
      <Card>
        <CardContent className="p-0">
          {rows == null ? <div className="p-4" aria-busy="true" data-testid="kyc-loading"><SkeletonTable rows={5} columns={5} /></div> : inTab.length === 0 ? (
            <div className="p-4"><EmptyState icon={<ShieldCheck />} title={tab === 'submitted' ? 'Nothing waiting for review' : `No ${CASE_STATUS[tab].label.toLowerCase()} cases.`}
              body={tab === 'submitted' ? 'Cases appear here when partners submit.' : undefined} /></div>
          ) : list.matching.length === 0 ? (
            <div className="p-4" data-testid="kyc-no-match"><EmptyState title={t('queue.noMatch')} /></div>
          ) : (
            <Table aria-label="Partner verification" wrapperClassName="rounded-none border-0" className="min-w-[720px]" data-testid="kyc-table">
              <THead>
                <Tr>
                  <Th>Partner</Th>
                  <Th>Type</Th>
                  <Th>Status</Th>
                  <Th>Submitted</Th>
                  {waitingTab && <Th>{t('wait.column')}</Th>}
                  <Th>Last activity</Th>
                </Tr>
              </THead>
              <TBody>
                {list.shown.map(r => (
                  <Tr key={r.id} className="cursor-pointer hover:bg-[var(--color-bg-secondary)]" onClick={() => open(r.id)} data-testid={`kyc-row-${r.id}`}>
                    <Td>
                      <Button variant="link" className="h-auto px-0 text-left font-medium text-[var(--color-fg-primary)]" onClick={e => { e.stopPropagation(); open(r.id); }}>
                        {r.partnerName || r.legalName || 'Unnamed partner'}
                      </Button>
                      {r.legalName && r.legalName !== r.partnerName && <p className="text-xs text-[var(--color-fg-quaternary)]">{r.legalName}</p>}
                    </Td>
                    <Td>{PARTNER_TYPE_LABEL[r.partnerType]} <span className="text-xs text-[var(--color-fg-quaternary)]">· Tier {r.tier}</span></Td>
                    <Td>
                      <Badge tone={CASE_STATUS[r.status].tone}>{CASE_STATUS[r.status].label}</Badge>
                      {r.round > 1 && <span className="ml-2 text-xs text-[var(--color-fg-quaternary)]">Round {r.round}</span>}
                      {!!r.documentsToReview && r.status !== 'in_review' && r.status !== 'submitted' && (
                        <span className="ml-2"><Badge tone="warning">{r.documentsToReview} to review</Badge></span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">{day(r.submittedAt)}</Td>
                    {waitingTab && <Td className="whitespace-nowrap font-medium" data-testid={`kyc-wait-${r.id}`}>{waitingText(r.submittedAt, t) || '—'}</Td>}
                    <Td className="whitespace-nowrap">{day(r.updatedAt)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
      )}
      <Pager from={list.from} to={list.to} total={list.matching.length} page={list.page} pages={list.pages} onPage={list.setPage} testId="kyc-pager" />
    </div>
  );
}
