'use client';
// Flexi · AI Assistant Management (AI-2C): the product availability register. READ-ONLY: there is no control on this
// screen that switches a feature on, confirms a product or changes a commercial setting, and the API it reads has
// no such route. Five separate facts per product, never merged into one "live" badge.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, ErrorState, KeyValueList, MetricCard, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { SidePanel } from '@/components/dialog';
import { knowledgeApi, Product, Products as ProductsData } from '@/lib/assistant-knowledge';
import { errorText, muted, Tone, useAk } from './common';

const NOT_IN_CODE = ['PLANNED', 'UNKNOWN'];
const CONF_TONE: Record<string, Tone> = { confirmed: 'success', unconfirmed: 'warning', declined: 'danger' };

export function ProductRegister() {
  const ak = useAk();
  const { k, kx } = ak;
  const [data, setData] = useState<ProductsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Product | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.products(ak.token)); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <SkeletonTable rows={8} columns={6} />;
  const yesNo = (value: boolean) => <Badge tone={value ? 'success' : 'gray'}>{value ? k('ak.yes') : k('ak.no')}</Badge>;
  const enabled = (p: Product) => (p.controls.length === 0 ? null : p.controls.every(name => p.controlsNow[name] === true));
  const flexi = (p: Product) => {
    const allowed = Object.entries(p.guestDecisions).filter(([, d]) => d.allowed).map(([name]) => name);
    return allowed.length === 0 ? 'none' : allowed.some(a => ['recommend', 'show'].includes(a)) ? 'full' : 'general';
  };
  const eligible = (p: Product) => (p.eligibility || p.commercial ? k('ak.pr.eligible.perPerson') : k('ak.pr.eligible.na'));
  return (
    <div className="space-y-4" data-testid="ak-products">
      <Alert tone="info"><span data-testid="ak-products-readonly">{k('ak.pr.readonly')} {k('ak.pr.cannot')}</span></Alert>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div data-testid="ak-pr-total" data-value={data.products.length}><MetricCard wrapLabel label={k('ak.pr.summary.total')} value={data.products.length} /></div>
        <div data-testid="ak-pr-confirmed" data-value={data.products.filter(p => p.confirmation === 'confirmed').length}><MetricCard wrapLabel label={k('ak.pr.summary.confirmed')} value={data.products.filter(p => p.confirmation === 'confirmed').length} /></div>
        <div data-testid="ak-pr-awaiting" data-value={data.products.filter(p => p.confirmation === 'unconfirmed').length}><MetricCard wrapLabel label={k('ak.pr.summary.awaiting')} value={data.products.filter(p => p.confirmation === 'unconfirmed').length} /></div>
      </div>
      <p className={muted}>{k('ak.pr.env')}: <code data-testid="ak-pr-env">{data.environment}</code></p>
      <Table aria-label={k('ak.pr.table')} data-testid="ak-products-table">
        <THead><Tr>
          <Th>{k('ak.pr.col.product')}</Th><Th>{k('ak.pr.col.code')}</Th><Th>{k('ak.pr.col.enabled')}</Th><Th>{k('ak.pr.col.approved')}</Th><Th>{k('ak.pr.col.eligible')}</Th><Th>{k('ak.pr.col.flexi')}</Th><Th>{k('ak.pr.col.owner')}</Th><Th><span className="sr-only">{k('ak.pr.detail')}</span></Th>
        </Tr></THead>
        <TBody>
          {data.products.map(p => {
            const on = enabled(p);
            return (
              <Tr key={p.productKey} data-testid="ak-product" data-key={p.productKey} data-confirmation={p.confirmation}>
                <Td className="min-w-[12rem]"><span className="font-semibold text-[var(--color-fg-primary)]">{p.name}</span><code className="block text-xs text-[var(--color-fg-tertiary)]">{p.productKey}</code></Td>
                <Td>{yesNo(!NOT_IN_CODE.includes(p.classification))}<span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]">{p.classification}</span></Td>
                <Td>{on === null ? <Badge tone="gray">{k('ak.pr.enabled.noSwitch')}</Badge> : <Badge tone={on ? 'success' : 'gray'}>{on ? k('ak.pr.enabled.on') : k('ak.pr.enabled.off')}</Badge>}</Td>
                <Td><Badge tone={CONF_TONE[p.confirmation] ?? 'default'}>{kx('ak.pr.conf.', p.confirmation)}</Badge><span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]">{kx('ak.pr.lvl.', p.confirmationLevel.effective)}</span></Td>
                <Td className="text-xs text-[var(--color-fg-tertiary)]">{eligible(p)}</Td>
                <Td><span data-testid="ak-product-flexi" data-flexi={flexi(p)}>{kx('ak.pr.flexi.', flexi(p))}</span></Td>
                <Td>{p.proposedOwner ?? ''}</Td>
                <Td><Button size="sm" variant="secondary" onClick={() => setOpen(p)} data-testid="ak-product-open">{k('ak.pr.detail')}</Button></Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
      <SidePanel open={Boolean(open)} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open && (
          <div className="space-y-4" data-testid="ak-product-detail">
            <Alert tone="info">{k('ak.pr.readonly')}</Alert>
            <KeyValueList items={[
              { label: k('ak.pr.identifier'), value: <code>{open.productKey}</code> },
              { label: k('ak.pr.classification'), value: open.classification },
              { label: k('ak.pr.confirmation'), value: `${kx('ak.pr.conf.', open.confirmation)}${open.confirmedBy ? ` · ${open.confirmedBy}` : ''}${open.confirmedAt ? ` · ${open.confirmedAt}` : ''}` },
              { label: k('ak.pr.level'), value: `${kx('ak.pr.lvl.', open.confirmationLevel.effective)} (${open.confirmationLevel.recorded ? k('ak.pr.level.recorded') : k('ak.pr.level.derived')})` },
              { label: k('ak.pr.evidence'), value: open.evidence ?? k('ak.none') },
              { label: k('ak.pr.switches'), value: open.controls.length ? <ul>{open.controls.map(name => <li key={name}><code>{name}</code>: {open.controlsNow[name] === true ? k('ak.pr.enabled.on') : k('ak.pr.enabled.off')}</li>)}</ul> : k('ak.pr.enabled.noSwitch') },
              { label: k('ak.pr.audience'), value: open.audienceNote ?? '' },
              { label: k('ak.pr.restrictions'), value: open.commercialRestrictions ?? k('ak.none') },
              { label: k('ak.pr.offered'), value: open.permissions.length ? open.permissions.map(c => kx('ak.cap.', c)).join(', ') : k('ak.none') },
              { label: k('ak.pr.capabilities'), value: <ul>{Object.entries(open.guestDecisions).map(([name, d]) => <li key={name}>{kx('ak.cap.', name)}: {d.allowed ? k('ak.pr.allowed') : `${k('ak.pr.refused')} (${d.reasons.join(', ')})`}</li>)}</ul> },
              { label: k('ak.pr.service'), value: open.authoritativeService ?? '' },
              { label: k('ak.pr.col.owner'), value: open.proposedOwner ?? '' },
              { label: k('ak.pr.decision'), value: open.decisionRequired ?? k('ak.none') },
            ]} />
          </div>
        )}
      </SidePanel>
    </div>
  );
}
