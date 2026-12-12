'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useApp } from '../../providers';
import { api, ModerationCounts, ModerationEntityType, ModerationRow, ModerationStatus } from '@/lib/api';
import { ENTITY_TYPES, STATUS_KEY, STATUS_TAB_ORDER, STATUS_TONE, TYPE_KEY, dateTime, errorKey } from '@/lib/moderation';
import { Alert, Badge, Button, Card, CardContent, EmptyState, PageHeader, SkeletonTable, Table, TBody, Td, Th, THead, Tr, tabListKeys } from '@/components/shared';
import { ModerationEntityView } from '@/components/moderation-entity';

const PAGE = 25;

/**
 * Listing moderation: gyms, trainers, vendors and products by moderation status,
 * and one listing at a time (?type=&item=) to see why it can or can't be listed
 * and to decide. The open listing lives in the URL, so it survives a refresh.
 */
export default function ModerationPage() {
  const { token, user, t } = useApp();
  const [type, setType] = useState<ModerationEntityType>('gym');
  const [status, setStatus] = useState<ModerationStatus>('pending');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<ModerationRow[] | null>(null);
  const [counts, setCounts] = useState<ModerationCounts | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const sync = () => {
      const sp = new URLSearchParams(window.location.search);
      const ty = sp.get('type') as ModerationEntityType | null;
      if (ty && ENTITY_TYPES.includes(ty)) setType(ty);
      setOpenId(sp.get('item'));
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const open = (id: string | null) => {
    history.pushState(null, '', id ? `?type=${type}&item=${encodeURIComponent(id)}` : window.location.pathname);
    setOpenId(id);
  };

  const load = useCallback(async (cursor = 0) => {
    if (!token) return;
    const mine = ++seq.current;                       // a slower, older answer must not overwrite a newer one
    setError(null);
    try {
      const out = await api.moderationQueue(token, { entityType: type, status, q: q.trim() || undefined, cursor: cursor || undefined, limit: PAGE });
      if (mine !== seq.current) return;
      setRows(prev => (cursor && prev ? [...prev, ...out.items] : out.items));
      setCounts(out.counts);
      setNext(out.nextCursor);
    } catch (err) {
      if (mine !== seq.current) return;
      setError(t(errorKey(err)));
      setRows([]);
    }
  }, [token, type, status, q, t]);

  useEffect(() => { setRows(null); const h = setTimeout(() => load(0), q ? 250 : 0); return () => clearTimeout(h); }, [load, q]);

  if (!token || user?.userType !== 'admin') return null;

  if (openId) {
    return <ModerationEntityView entityType={type} entityId={openId} onBack={() => { open(null); load(0); }} onChanged={() => load(0)} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('mod.title')}
        description={t('mod.description')}
        actions={<Button variant="secondary" size="sm" onClick={() => load(0)}><RefreshCw className="h-4 w-4" />{t('mod.refresh')}</Button>}
      />
      {error && <Alert tone="error"><span className="flex flex-wrap items-center justify-between gap-2">{error}<Button size="sm" variant="secondary" onClick={() => load(0)} data-testid="moderation-retry">{t('pro.retry')}</Button></span></Alert>}

      <div role="tablist" onKeyDown={tabListKeys} aria-label="Listing type" className="flex flex-wrap gap-1 border-b border-[var(--color-border-secondary)]">
        {ENTITY_TYPES.map(ty => (
          <button key={ty} role="tab" aria-selected={type === ty} onClick={() => { setType(ty); setRows(null); }} data-testid={`moderation-type-${ty}`}
            className={`-mb-px min-h-10 border-b-2 px-4 py-2 text-sm ${type === ty ? 'border-[var(--color-brand-600)] font-semibold text-[var(--color-fg-primary)]' : 'border-transparent text-[var(--color-fg-tertiary)]'}`}>
            {t(TYPE_KEY[ty])}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" onKeyDown={tabListKeys} aria-label="Moderation status" className="flex max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
          {STATUS_TAB_ORDER.map(s => (
            <button key={s} role="tab" aria-selected={status === s} onClick={() => { setStatus(s); setRows(null); }} data-testid={`moderation-tab-${s}`}
              className={`flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${status === s ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
              {t(STATUS_KEY[s])}
              <span className="rounded-full bg-[var(--color-bg-tertiary)] px-1.5 text-xs tabular-nums">{counts ? (counts[s] ?? 0) : '·'}</span>
            </button>
          ))}
        </div>
        <input className="ui-input w-full sm:w-64" type="search" aria-label={t('mod.search')} placeholder={t('mod.search')} value={q} onChange={e => setQ(e.target.value)} data-testid="moderation-search" />
      </div>

      <Card>
        <CardContent className="p-0">
          {rows == null ? <div className="p-4" aria-busy="true" data-testid="moderation-loading"><SkeletonTable rows={5} columns={3} /></div> : rows.length === 0 ? (error ? null : <div className="p-4" data-testid="moderation-empty">
              <EmptyState icon={<ShieldCheck />} title={status === 'pending' ? t('mod.empty.pending') : t('mod.empty.other')} />
            </div>
          ) : (
            <Table aria-label={t('mod.title')} wrapperClassName="rounded-none border-0" className="min-w-[640px]" data-testid="moderation-table">
              <THead>
                <Tr>
                  <Th>{t('mod.col.name')}</Th>
                  <Th>{t('mod.col.status')}</Th>
                  <Th>{t('mod.col.decision')}</Th>
                </Tr>
              </THead>
              <TBody>
                {rows.map(r => (
                  <Tr key={r.id} className="cursor-pointer hover:bg-[var(--color-bg-secondary)]" onClick={() => open(r.id)} data-testid={`moderation-row-${r.id}`}>
                    <Td className="max-w-[18rem] [overflow-wrap:anywhere]">
                      <Button variant="link" className="h-auto px-0 text-left font-medium text-[var(--color-fg-primary)]" onClick={e => { e.stopPropagation(); open(r.id); }}>{r.name}</Button>
                      {r.subtitle && <p className="text-xs text-[var(--color-fg-quaternary)]">{r.subtitle}</p>}
                    </Td>
                    <Td><Badge tone={STATUS_TONE[r.moderationStatus]} dot>{t(STATUS_KEY[r.moderationStatus])}</Badge></Td>
                    <Td className="text-xs !text-[var(--color-fg-tertiary)]">
                      {r.decidedAt ? <>{dateTime(r.decidedAt)}{r.reason && <p className="mt-0.5 max-w-xs truncate text-[var(--color-fg-secondary)]" title={r.reason}>{r.reason}</p>}</> : '—'}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {next != null && <div className="flex justify-center"><Button variant="secondary" size="sm" onClick={() => load(next)} data-testid="moderation-more">{t('mod.more')}</Button></div>}
    </div>
  );
}
