'use client';
import { useCallback, useEffect, useState } from 'react';
import { Megaphone, Plus, RefreshCw } from 'lucide-react';
import { useApp } from '../../providers';
import { api, GeoArea, Promotion } from '@/lib/api';
import { TYPE_KEY as ENTITY_TYPE_KEY } from '@/lib/moderation';
import { PLACEMENT_KEY, STATUS_KEY, STATUS_TONE, TABS, TAB_KEY, Tab, TYPE_KEY, dateTime, errorKey, tabOf } from '@/lib/promotions';
import { Alert, Badge, Button, Card, CardContent, ListSearch, PageHeader, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr, usePagedSearch, tabListKeys } from '@/components/shared';
import { PromotionWizard } from '@/components/promotion-wizard';
import { PromotionDetailView } from '@/components/promotion-detail';

/**
 * Promotions: every promotion by what it is right now, one at a time in detail
 * (?item=), and the create/edit wizard (?new=1, ?edit=). The view is in the URL.
 */
export default function PromotionsPage() {
  const { token, user, t, hasPermission } = useApp();
  const [rows, setRows] = useState<Promotion[] | null>(null);
  const [tab, setTab] = useState<Tab>('active');
  const [areas, setAreas] = useState<GeoArea[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<{ item: string | null; edit: string | null; creating: boolean }>({ item: null, edit: null, creating: false });

  useEffect(() => {
    const sync = () => {
      const sp = new URLSearchParams(window.location.search);
      setView({ item: sp.get('item'), edit: sp.get('edit'), creating: sp.get('new') === '1' });
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const go = (qs: string) => { history.pushState(null, '', qs ? `?${qs}` : window.location.pathname); setView({ item: new URLSearchParams(qs).get('item'), edit: new URLSearchParams(qs).get('edit'), creating: new URLSearchParams(qs).get('new') === '1' }); };

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      const all: Promotion[] = [];
      let cursor: number | undefined;
      for (let i = 0; i < 10; i += 1) {                       // 100 a page, up to 1000: far more than is run at once
        const page = await api.promotions(token, { cursor });
        all.push(...page.items);
        if (page.nextCursor == null) break;
        cursor = page.nextCursor;
      }
      setRows(all);
    } catch (err) {
      setError(t(errorKey(err)));
      setRows([]);
    }
  }, [token, t]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (token) api.geoAreas(token).then(r => setAreas(r.areas)).catch(() => setAreas([])); }, [token]);

  // Phase 2B S8: search by name and 25 a page, in the browser over the promotions already loaded.
  const inTab = (rows ?? []).filter(r => tabOf(r) === tab);
  const list = usePagedSearch(inTab, r => [r.entity?.name, r.label], 25, tab);

  if (!token || user?.userType !== 'admin') return null;

  if (view.creating || view.edit) {
    return <PromotionWizard editId={view.edit} onClose={() => go(view.edit ? `item=${view.edit}` : '')} onSaved={id => { load(); go(`item=${id}`); }} />;
  }
  if (view.item) {
    return <PromotionDetailView id={view.item} areas={areas} onBack={() => { go(''); load(); }} onEdit={id => go(`edit=${encodeURIComponent(id)}`)} onChanged={load} />;
  }

  const counts = (s: Tab) => (rows ?? []).filter(r => tabOf(r) === s).length;
  const shown = inTab;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pro.title')}
        description={t('pro.description')}
        actions={(
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" />{t('mod.refresh')}</Button>
            {hasPermission('promotions') && <Button size="sm" onClick={() => go('new=1')} data-testid="promotion-new"><Plus className="h-4 w-4" />{t('pro.new')}</Button>}
          </div>
        )}
      />
      {error && <Alert tone="error"><span className="flex flex-wrap items-center justify-between gap-2">{error}<Button size="sm" variant="secondary" onClick={load} data-testid="promotion-retry">{t('pro.retry')}</Button></span></Alert>}
      <div role="tablist" aria-label={t('pro.title')} onKeyDown={tabListKeys} className="flex w-fit max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
        {TABS.map(s => (
          <button key={s} role="tab" aria-selected={tab === s} onClick={() => setTab(s)} data-testid={`promotion-tab-${s}`}
            className={`flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${tab === s ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
            {t(TAB_KEY[s])}<span className="rounded-full bg-[var(--color-bg-tertiary)] px-1.5 text-xs tabular-nums">{rows ? counts(s) : '·'}</span>
          </button>
        ))}
      </div>
      {shown.length > 0 && <ListSearch label={t('queue.search')} value={list.query} onChange={list.setQuery} testId="promotion-search" />}
      <Card>
        <CardContent className="p-0">
          {rows == null ? <div className="p-4" aria-busy="true" data-testid="promotion-loading"><SkeletonTable rows={5} columns={5} /></div> : shown.length === 0 ? (error ? null :
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-[var(--color-fg-quaternary)]" data-testid="promotion-empty">
              <Megaphone className="h-6 w-6" />{tab === 'requests' ? t('pro.empty.requests') : t('pro.empty.other')}
            </div>
          ) : list.matching.length === 0 ? (
            <p className="p-10 text-center text-sm text-[var(--color-fg-quaternary)]" data-testid="promotion-no-match">{t('queue.noMatch')}</p>
          ) : (
            <Table aria-label={t('pro.title')} wrapperClassName="rounded-none border-0" className="min-w-[760px]" data-testid="promotion-table">
              <THead>
                <Tr>
                  <Th>{t('pro.col.entity')}</Th>
                  <Th>{t('pro.col.type')}</Th>
                  <Th>{t('pro.col.placements')}</Th>
                  <Th>{t('pro.col.period')}</Th>
                  <Th>{t('pro.col.priority')}</Th>
                  <Th>{t('pro.col.status')}</Th>
                </Tr>
              </THead>
              <TBody>
                {list.shown.map(p => (
                  <Tr key={p.id} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') go(`item=${encodeURIComponent(p.id)}`); }} className="cursor-pointer hover:bg-[var(--color-bg-secondary)]" onClick={() => go(`item=${encodeURIComponent(p.id)}`)} data-testid={`promotion-row-${p.id}`}>
                    <Td className="max-w-[18rem] [overflow-wrap:anywhere]">
                      <span className="font-medium">{p.entity?.name ?? p.entityId}</span>
                      <p className="text-xs text-[var(--color-fg-quaternary)]">{t(ENTITY_TYPE_KEY[p.entityType])}</p>
                    </Td>
                    <Td>{t(TYPE_KEY[p.type])}{p.isCommercial && <span className="ml-2"><Badge tone="warning">{t('pro.commercial')}</Badge></span>}</Td>
                    <Td className="max-w-[14rem] text-xs">{(p.placements ?? []).map(pl => t(PLACEMENT_KEY[pl])).join(', ')}</Td>
                    <Td className="whitespace-nowrap text-xs">{dateTime(p.startsAt)}<br />→ {dateTime(p.endsAt)}</Td>
                    <Td className="tabular-nums">{p.priority}</Td>
                    <Td><Badge tone={STATUS_TONE[p.effectiveStatus]} dot>{t(STATUS_KEY[p.effectiveStatus])}</Badge></Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Pager from={list.from} to={list.to} total={list.matching.length} page={list.page} pages={list.pages} onPage={list.setPage} testId="promotion-pager" />
    </div>
  );
}
