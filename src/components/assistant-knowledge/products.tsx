'use client';
// Flexi · AI Assistant Management (AI-2C): the product availability register. READ-ONLY: there is no control on this
// screen that switches a feature on, confirms a product or changes a commercial setting, and the API it reads has
// no such route. "Built" and "Switched on" describe the software; "Commercial confirmation" is a separate business
// decision, so a product that is built but unconfirmed is shown as not commercially live. The filter only chooses
// which rows are shown.
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, EmptyState, ErrorState, KeyValueList, MetricCard, Segmented, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { knowledgeApi, Product, Products as ProductsData } from '@/lib/assistant-knowledge';
import { errorText, muted, Query, Tone, useAk } from './common';

const NOT_BUILT = ['PLANNED', 'UNKNOWN'];
const CONF_TONE: Record<string, Tone> = { confirmed: 'success', unconfirmed: 'warning', declined: 'danger' };
const FILTERS = ['all', 'awaiting', 'available', 'restricted', 'disabled', 'planned', 'sensitive'] as const;
type Filter = typeof FILTERS[number];

const switchedOn = (p: Product) => (p.controls.length === 0 ? null : p.controls.every(name => p.controlsNow[name] === true));
const flexi = (p: Product) => {
  const allowed = Object.entries(p.guestDecisions).filter(([, d]) => d.allowed).map(([name]) => name);
  return allowed.length === 0 ? 'none' : allowed.some(a => ['recommend', 'show'].includes(a)) ? 'full' : 'general';
};
const MATCH: Record<Filter, (p: Product) => boolean> = {
  all: () => true,
  awaiting: p => p.confirmation === 'unconfirmed',
  available: p => flexi(p) !== 'none',
  restricted: p => flexi(p) === 'none' || p.confirmationLevel.effective === 'restricted',
  disabled: p => p.classification === 'DISABLED' || switchedOn(p) === false,
  planned: p => NOT_BUILT.includes(p.classification),
  sensitive: p => p.commercial || Boolean(p.commercialRestrictions),
};

export function ProductRegister({ q }: { q: Query }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [data, setData] = useState<ProductsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.products(ak.token)); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <SkeletonTable rows={8} columns={6} />;
  const filter: Filter = (FILTERS as readonly string[]).includes(q.get('filter')) ? q.get('filter') as Filter : 'all';
  const rows = data.products.filter(MATCH[filter]);
  const count = (f: Filter) => data.products.filter(MATCH[f]).length;
  return (
    <div className="space-y-4" data-testid="ak-products">
      <Alert tone="info"><span data-testid="ak-products-readonly">{k('ak.pr.readonly')} {k('ak.pr.cannot')}</span></Alert>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div data-testid="ak-pr-total" data-value={data.products.length}><MetricCard wrapLabel label={k('ak.pr.summary.total')} value={data.products.length} /></div>
        <div data-testid="ak-pr-confirmed" data-value={count('all') - count('awaiting') - data.products.filter(p => p.confirmation === 'declined').length}><MetricCard wrapLabel label={k('ak.pr.summary.confirmed')} value={data.products.filter(p => p.confirmation === 'confirmed').length} /></div>
        <div data-testid="ak-pr-awaiting" data-value={count('awaiting')}><MetricCard wrapLabel label={k('ak.pr.summary.awaiting')} value={count('awaiting')} /></div>
      </div>
      <p className={muted} data-testid="ak-pr-legend">{k('ak.pr.legend')}</p>
      <div role="group" aria-label={k('ak.pr.filter')} data-testid="ak-pr-filters">
        <Segmented value={filter} options={FILTERS.map(f => [f, `${k(`ak.pr.f.${f}`)} (${count(f)})`])} onChange={v => { setOpen(null); q.set({ filter: v === 'all' ? null : v }); }} />
      </div>
      <p className={muted}><span data-testid="ak-pr-shown" data-value={rows.length}>{rows.length}</span> {k('ak.pr.shown')} · {k('ak.pr.env')}: <code data-testid="ak-pr-env">{data.environment}</code></p>
      {rows.length === 0 ? <EmptyState title={k('ak.pr.none')} /> : (
        <Table aria-label={k('ak.pr.table')} data-testid="ak-products-table">
          <THead><Tr>
            <Th>{k('ak.pr.col.product')}</Th><Th>{k('ak.pr.col.code')}</Th><Th>{k('ak.pr.col.enabled')}</Th><Th>{k('ak.pr.col.approved')}</Th><Th>{k('ak.pr.col.eligible')}</Th><Th>{k('ak.pr.col.flexi')}</Th><Th><span className="sr-only">{k('ak.pr.detail')}</span></Th>
          </Tr></THead>
          <TBody>
            {rows.map(p => {
              const on = switchedOn(p);
              const built = !NOT_BUILT.includes(p.classification);
              const shown = open === p.productKey;
              return (
                <Fragment key={p.productKey}>
                  <Tr data-testid="ak-product" data-key={p.productKey} data-confirmation={p.confirmation} data-built={built}>
                    <Td className="min-w-[12rem]"><span className="font-semibold text-[var(--color-fg-primary)]">{p.name}</span>{p.proposedOwner && <span className="block text-xs text-[var(--color-fg-tertiary)]">{k('ak.pr.col.owner')}: {p.proposedOwner}</span>}</Td>
                    <Td><Badge tone={built ? 'info' : 'gray'}>{built ? k('ak.pr.built.yes') : k('ak.pr.built.no')}</Badge></Td>
                    <Td>{on === null ? <Badge tone="gray">{k('ak.pr.enabled.noSwitch')}</Badge> : <Badge tone={on ? 'info' : 'gray'}>{on ? k('ak.pr.enabled.on') : k('ak.pr.enabled.off')}</Badge>}</Td>
                    <Td>
                      <Badge tone={CONF_TONE[p.confirmation] ?? 'default'}>{kx('ak.pr.conf.', p.confirmation)}</Badge>
                      <span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-product-live" data-live={p.confirmation === 'confirmed'}>{p.confirmation === 'confirmed' ? k('ak.pr.live') : k('ak.pr.notLive')} · {kx('ak.pr.lvl.', p.confirmationLevel.effective)}</span>
                    </Td>
                    <Td className="text-xs text-[var(--color-fg-tertiary)]">{p.eligibility || p.commercial ? k('ak.pr.eligible.perPerson') : k('ak.pr.eligible.na')}</Td>
                    <Td><span data-testid="ak-product-flexi" data-flexi={flexi(p)}>{kx('ak.pr.flexi.', flexi(p))}</span>{MATCH.sensitive(p) && <span className="mt-1 block"><Badge tone="warning">{k('ak.pr.sensitive')}</Badge></span>}</Td>
                    <Td><Button size="sm" variant="secondary" aria-expanded={shown} aria-controls={`ak-pr-detail-${p.productKey}`} onClick={() => setOpen(shown ? null : p.productKey)} data-testid="ak-product-open">{shown ? k('ak.pr.collapse') : k('ak.pr.expand')}</Button></Td>
                  </Tr>
                  {shown && (
                    <Tr data-testid="ak-product-detail-row">
                      <Td colSpan={7} className="bg-[var(--color-bg-secondary)]">
                        <div id={`ak-pr-detail-${p.productKey}`} className="grid grid-cols-1 gap-6 lg:grid-cols-2" data-testid="ak-product-detail">
                          <section>
                            <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.pr.business')}</h3>
                            <KeyValueList className="mt-2" items={[
                              { label: k('ak.pr.confirmation'), value: `${kx('ak.pr.conf.', p.confirmation)}${p.confirmedBy ? ` · ${p.confirmedBy}` : ''}${p.confirmedAt ? ` · ${p.confirmedAt}` : ''}` },
                              { label: k('ak.pr.level'), value: `${kx('ak.pr.lvl.', p.confirmationLevel.effective)} (${p.confirmationLevel.recorded ? k('ak.pr.level.recorded') : k('ak.pr.level.derived')})` },
                              { label: k('ak.pr.evidence'), value: p.evidence ?? k('ak.none') },
                              { label: k('ak.pr.audience'), value: p.audienceNote ?? '' },
                              { label: k('ak.pr.restrictions'), value: p.commercialRestrictions ?? k('ak.none') },
                              { label: k('ak.pr.col.owner'), value: p.proposedOwner ?? '' },
                              { label: k('ak.pr.decision'), value: p.decisionRequired ?? k('ak.none') },
                              { label: k('ak.pr.capabilities'), value: <ul>{Object.entries(p.guestDecisions).map(([name, d]) => <li key={name}>{kx('ak.cap.', name)}: {d.allowed ? k('ak.pr.allowed') : `${k('ak.pr.refused')} (${d.reasons.map(x => x.replace(/_/g, ' ')).join(', ')})`}</li>)}</ul> },
                            ]} />
                          </section>
                          <section>
                            <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.pr.tech')}</h3>
                            <KeyValueList className="mt-2" items={[
                              { label: k('ak.pr.identifier'), value: <code>{p.productKey}</code> },
                              { label: k('ak.pr.classification'), value: p.classification },
                              { label: k('ak.pr.switches'), value: p.controls.length ? <ul>{p.controls.map(name => <li key={name}><code>{name}</code>: {p.controlsNow[name] === true ? k('ak.pr.enabled.on') : k('ak.pr.enabled.off')}</li>)}</ul> : k('ak.pr.enabled.noSwitch') },
                              { label: k('ak.pr.offered'), value: p.permissions.length ? p.permissions.map(c => kx('ak.cap.', c)).join(', ') : k('ak.none') },
                              { label: k('ak.pr.service'), value: p.authoritativeService ?? '' },
                            ]} />
                          </section>
                        </div>
                      </Td>
                    </Tr>
                  )}
                </Fragment>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
