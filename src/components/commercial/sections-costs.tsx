'use client';
// Commercial Management Centre → Revenue → Cost and margin (P5a). EVERYTHING HERE IS TEST DATA.
// No provider is called and no real tariff is assumed: every cost rate starts as a test fixture, provider statements are
// test fixtures, and the pricing simulator writes nothing and obliges nobody. Publishing or retiring a cost rate and
// resolving a reconciliation difference are requests that a different person approves. Estimates are never shown as an
// expense; invoiced, collected and recognised revenue are kept apart.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { billingApi } from '@/lib/partner-billing';
import { usageApi, Registry } from '@/lib/partner-usage';
import { costApi, COST_REQUEST_KINDS, CostProvider, CostRate, MarginRow, Simulation } from '@/lib/partner-costs';
import type { PartnerRow } from '@/lib/partner-commercial';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Field, Input, Select, Stat, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { day, dayTime, Loadable, Tc } from './common';
import { FinanceDialog, muted, PickedPartner, State, Table, title, useRev, why } from './sections-revenue';

const SECTIONS = ['overview', 'providers', 'services', 'rates', 'ledger', 'reconciliation', 'simulator', 'margin', 'approvals', 'audit'] as const;
type Section = typeof SECTIONS[number];
const money = (n: number | null | undefined, locale: string, currency = 'TZS') => (n == null ? '—' : `${currency} ${n.toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { maximumFractionDigits: 4 })}`);
const label = (tc: Tc, key: string, fallback: string) => (tc(key) === key ? fallback : tc(key));

export function CostsView() {
  const { token, tc } = useRev();
  const [section, setSection] = useState<Section>('overview');
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = (message: string | null = null) => { setNotice(message); setError(null); setTick(n => n + 1); };
  if (!token) return null;
  return (
    <div className="space-y-5">
      <Alert tone="info"><span data-testid="cst-note">{tc('cst.note')}</span></Alert>
      {notice && <Alert tone="success"><span data-testid="cst-notice">{notice}</span></Alert>}
      {error && <Alert tone="error"><span data-testid="cst-error">{error}</span></Alert>}
      <Tabs idBase="cst" label={tc('cst.sections')} value={section} onChange={v => { setSection(v as Section); setNotice(null); setError(null); }} items={SECTIONS.map(k => ({ key: k, label: tc(`cst.section.${k}`) }))} />
      <Loadable tc={tc} testId="cst" deps={[token, tick]} load={async () => ({ providers: await costApi.providers(token), registry: await usageApi.registry(token) })}>
        {({ providers, registry }) => (
          <div className="space-y-6">
            {section === 'overview' && <OverviewSection tick={tick} />}
            {section === 'providers' && <ProvidersSection providers={providers.rows} channels={providers.channels} onDone={done} onError={setError} />}
            {section === 'services' && <ServicesSection providers={providers.rows} registry={registry} onDone={done} onError={setError} />}
            {section === 'rates' && <RatesSection providers={providers.rows} onDone={done} onError={setError} tick={tick} />}
            {section === 'ledger' && <LedgerSection providers={providers.rows} />}
            {section === 'reconciliation' && <ReconciliationSection providers={providers.rows} onDone={done} onError={setError} tick={tick} />}
            {section === 'simulator' && <SimulatorSection />}
            {section === 'margin' && <MarginSection />}
            {section === 'approvals' && <ApprovalsSection onDone={done} onError={setError} tick={tick} />}
            {section === 'audit' && <AuditSection tick={tick} />}
          </div>
        )}
      </Loadable>
    </div>
  );
}

const serviceName = (providers: CostProvider[], id: string | null) => {
  for (const p of providers) for (const s of p.services) if (s.id === id) return `${p.name} · ${s.name}`;
  return id ?? '—';
};

function OverviewSection({ tick }: { tick: number }) {
  const { token, tc, can } = useRev();
  return (
    <Loadable tc={tc} testId="cst-overview" deps={[token, tick]} load={() => costApi.overview(token!)}>
      {ov => (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="cst-overview">
            <Stat label={tc('cst.ov.providers')} value={<span data-testid="cst-ov-providers">{ov.counts.providers}</span>} sub={tc('cst.ov.services', { count: ov.counts.services })} />
            <Stat label={tc('cst.ov.rates')} value={ov.counts.approvedRates} sub={tc('cst.ov.unverified', { count: ov.counts.unverifiedApprovedRates })} />
            <Stat label={tc('cst.ov.events')} value={ov.counts.costEvents} sub={tc('cst.ov.statements', { count: ov.counts.statements })} />
            <Stat label={tc('cst.ov.open')} value={<span data-testid="cst-ov-open">{ov.counts.openItems}</span>} sub={tc('cst.ov.pending', { count: ov.counts.pendingRequests })} />
          </div>
          <p className={muted}>{tc('cst.ov.notice')}</p>
          {can.operate && <EstimateButton />}
        </section>
      )}
    </Loadable>
  );
}

function EstimateButton() {
  const { token, tc } = useRev();
  const [out, setOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { const r = await costApi.runEstimates(token!); setOut(tc('cst.ov.estimated', { created: r.created, skipped: r.skippedNoRate })); } catch (e) { setOut(why(tc, e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <Button size="sm" variant="secondary" loading={busy} onClick={() => void run()} data-testid="cst-estimate-run">{tc('cst.ov.estimate')}</Button>
      <p className={muted}>{tc('cst.ov.estimateNote')}</p>
      {out && <p className="text-sm" data-testid="cst-estimate-result">{out}</p>}
    </div>
  );
}

function ProvidersSection({ providers, channels, onDone, onError }: { providers: CostProvider[]; channels: string[]; onDone: (m: string) => void; onError: (m: string) => void }) {
  const { token, tc, can } = useRev();
  const [form, setForm] = useState<null | { key: string; name: string; channel: string; note: string }>(null);
  const save = async () => { try { await costApi.createProvider(token!, form!); setForm(null); onDone(tc('cst.provider.created')); } catch (e) { onError(why(tc, e)); } };
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className={title}>{tc('cst.section.providers')}</h3>
        {can.configure && <Button size="sm" onClick={() => setForm({ key: '', name: '', channel: channels[0] ?? '', note: '' })} data-testid="cst-provider-new"><Plus className="h-4 w-4" />{tc('cst.provider.new')}</Button>}
      </div>
      <p className={muted}>{tc('cst.provider.note')}</p>
      <Table tc={tc} testId="cst-providers" empty={tc('cst.none')} rows={providers} columns={[
        { key: 'name', cell: p => <><span className="font-medium">{p.name}</span><div className={muted}>{p.key}</div></> },
        { key: 'channel', cell: p => label(tc, `cst.channel.${p.channel}`, p.channel) },
        { key: 'services', cell: p => p.services.length },
        { key: 'status', cell: p => <Badge tone="info">{tc('cst.test')}</Badge> },
      ]} />
      {form && (
        <Dialog open onClose={() => setForm(null)} title={tc('cst.provider.new')} testId="cst-provider-dialog">
          <div className="space-y-3">
            <Field label={tc('cst.f.key')} hint={tc('cst.f.keyHint')} required><Input value={form.key} onChange={e => setForm({ ...form, key: e.target.value })} data-testid="cst-provider-key" /></Field>
            <Field label={tc('cst.f.name')} required><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="cst-provider-name" /></Field>
            <Field label={tc('cst.f.channel')} required><Select value={form.channel} onChange={e => setForm({ ...form, channel: e.target.value })} data-testid="cst-provider-channel">{channels.map(c => <option key={c} value={c}>{label(tc, `cst.channel.${c}`, c)}</option>)}</Select></Field>
            <Field label={tc('cst.f.note')}><Input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setForm(null)}>{tc('com.cancel')}</Button>
            <Button type="button" disabled={!form.key || !form.name} onClick={() => void save()} data-testid="cst-provider-save">{tc('cst.save')}</Button>
          </DialogFooter>
        </Dialog>
      )}
    </section>
  );
}

function ServicesSection({ providers, registry, onDone, onError }: { providers: CostProvider[]; registry: Registry; onDone: (m: string) => void; onError: (m: string) => void }) {
  const { token, tc, can } = useRev();
  const [form, setForm] = useState<null | { providerId: string; key: string; name: string; meterId: string; unit: string; pricingCategory: string }>(null);
  const rows = providers.flatMap(p => p.services.map(s => ({ ...s, providerName: p.name })));
  const save = async () => { try { await costApi.createService(token!, { ...form!, meterId: form!.meterId || null }); setForm(null); onDone(tc('cst.service.created')); } catch (e) { onError(why(tc, e)); } };
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className={title}>{tc('cst.section.services')}</h3>
        {can.configure && providers.length > 0 && <Button size="sm" onClick={() => setForm({ providerId: providers[0].id, key: '', name: '', meterId: '', unit: '', pricingCategory: 'per_unit' })} data-testid="cst-service-new"><Plus className="h-4 w-4" />{tc('cst.service.new')}</Button>}
      </div>
      <p className={muted}>{tc('cst.service.note')}</p>
      <Table tc={tc} testId="cst-services" empty={tc('cst.none')} rows={rows} columns={[
        { key: 'name', cell: s => <><span className="font-medium">{s.name}</span><div className={muted}>{s.providerName} · {s.key}</div></> },
        { key: 'meter', cell: s => (s.meterId ? registry.meters.find(m => m.id === s.meterId)?.name ?? s.meterId : '—') },
        { key: 'unit', cell: s => `${s.unit} · ${label(tc, `cst.pricing.${s.pricingCategory}`, s.pricingCategory)}` },
        { key: 'currency', cell: s => s.currency },
      ]} />
      {form && (
        <Dialog open onClose={() => setForm(null)} title={tc('cst.service.new')} testId="cst-service-dialog">
          <div className="space-y-3">
            <Field label={tc('cst.f.provider')} required><Select value={form.providerId} onChange={e => setForm({ ...form, providerId: e.target.value })} data-testid="cst-service-provider">{providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label={tc('cst.f.key')} hint={tc('cst.f.keyHint')} required><Input value={form.key} onChange={e => setForm({ ...form, key: e.target.value })} data-testid="cst-service-key" /></Field>
            <Field label={tc('cst.f.name')} required><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="cst-service-name" /></Field>
            <Field label={tc('cst.f.meter')} hint={tc('cst.f.meterHint')}><Select value={form.meterId} onChange={e => setForm({ ...form, meterId: e.target.value })} data-testid="cst-service-meter"><option value="">{tc('cst.f.noMeter')}</option>{registry.meters.map(m => <option key={m.id} value={m.id}>{m.name} ({m.key})</option>)}</Select></Field>
            <Field label={tc('cst.f.unit')} hint={tc('cst.f.unitHint')} required><Input value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} data-testid="cst-service-unit" /></Field>
            <Field label={tc('cst.f.pricing')} required><Select value={form.pricingCategory} onChange={e => setForm({ ...form, pricingCategory: e.target.value })}>{['per_unit', 'per_message', 'per_segment', 'per_session', 'flat_period'].map(c => <option key={c} value={c}>{label(tc, `cst.pricing.${c}`, c)}</option>)}</Select></Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setForm(null)}>{tc('com.cancel')}</Button>
            <Button type="button" disabled={!form.key || !form.name || !form.unit} onClick={() => void save()} data-testid="cst-service-save">{tc('cst.save')}</Button>
          </DialogFooter>
        </Dialog>
      )}
    </section>
  );
}

function RatesSection({ providers, onDone, onError, tick }: { providers: CostProvider[]; onDone: (m: string) => void; onError: (m: string) => void; tick: number }) {
  const { token, tc, can, locale } = useRev();
  const services = providers.flatMap(p => p.services);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');
  const [draft, setDraft] = useState<null | { unitCost: string; basis: string; reference: string; note: string }>(null);
  const [publish, setPublish] = useState<CostRate | null>(null);
  const [retire, setRetire] = useState<CostRate | null>(null);
  const [from, setFrom] = useState('');
  const save = async () => {
    try { await costApi.draftRate(token!, { serviceId, unitCost: Number(draft!.unitCost), basis: draft!.basis, reference: draft!.reference || null, note: draft!.note || null }); setDraft(null); onDone(tc('cst.rate.drafted')); } catch (e) { onError(why(tc, e)); }
  };
  if (!services.length) return <p className={muted}>{tc('cst.rate.noServices')}</p>;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label={tc('cst.f.service')}><Select value={serviceId} onChange={e => setServiceId(e.target.value)} data-testid="cst-rate-service">{services.map(s => <option key={s.id} value={s.id}>{serviceName(providers, s.id)}</option>)}</Select></Field>
        {can.configure && <Button size="sm" onClick={() => setDraft({ unitCost: '', basis: 'fixture', reference: '', note: '' })} data-testid="cst-rate-new"><Plus className="h-4 w-4" />{tc('cst.rate.new')}</Button>}
      </div>
      <p className={muted}>{tc('cst.rate.note')}</p>
      <Loadable tc={tc} testId="cst-rates" deps={[token, serviceId, tick]} load={() => costApi.rates(token!, { serviceId, limit: '200' })}>
        {data => <Table tc={tc} testId="cst-rates-table" empty={tc('cst.none')} rows={data.rows} columns={[
          { key: 'version', cell: r => `v${r.version}` },
          { key: 'cost', cell: r => money(r.unitCost, locale, r.currency) },
          { key: 'status', cell: r => <Badge tone={r.status === 'approved' ? 'success' : r.status === 'draft' ? 'warning' : 'gray'}>{tc(`cst.rateState.${r.status}`)}</Badge> },
          { key: 'basis', cell: r => <>{tc(`cst.basis.${r.basis}`)}<div className={muted}>{r.tariffVerified ? tc('cst.verified') : tc('cst.unverified')}</div></> },
          { key: 'when', cell: r => (r.effectiveFrom ? `${day(r.effectiveFrom, locale)} → ${r.effectiveTo ? day(r.effectiveTo, locale) : tc('cst.open')}` : '—') },
          { key: '_a', right: true, cell: r => can.configure && (
            r.status === 'draft' ? <Button size="sm" variant="ghost" onClick={() => setPublish(r)} data-testid={`cst-rate-publish-${r.version}`}>{tc('cst.rate.publish')}</Button>
              : r.status === 'approved' ? <Button size="sm" variant="ghost" onClick={() => setRetire(r)} data-testid={`cst-rate-retire-${r.version}`}>{tc('cst.rate.retire')}</Button> : null) },
        ]} />}
      </Loadable>
      {draft && (
        <Dialog open onClose={() => setDraft(null)} title={tc('cst.rate.new')} testId="cst-rate-dialog">
          <div className="space-y-3">
            <p className={muted}>{tc('cst.rate.draftNote')}</p>
            <Field label={tc('cst.f.unitCost')} hint={tc('cst.f.unitCostHint')} required><Input inputMode="decimal" value={draft.unitCost} onChange={e => setDraft({ ...draft, unitCost: e.target.value })} data-testid="cst-rate-cost" /></Field>
            <Field label={tc('cst.f.basis')} required><Select value={draft.basis} onChange={e => setDraft({ ...draft, basis: e.target.value })} data-testid="cst-rate-basis">{['fixture', 'quote', 'contract', 'statement_derived'].map(b => <option key={b} value={b}>{tc(`cst.basis.${b}`)}</option>)}</Select></Field>
            <Field label={tc('cst.f.reference')} hint={tc('cst.f.referenceHint')}><Input value={draft.reference} onChange={e => setDraft({ ...draft, reference: e.target.value })} /></Field>
            <Field label={tc('cst.f.note')}><Input value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} /></Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDraft(null)}>{tc('com.cancel')}</Button>
            <Button type="button" disabled={!/^\d{1,9}(\.\d{1,4})?$/.test(draft.unitCost)} onClick={() => void save()} data-testid="cst-rate-save">{tc('cst.save')}</Button>
          </DialogFooter>
        </Dialog>
      )}
      {publish && (
        <FinanceDialog title={tc('rev.kind.cost_rate_publish')} kind="cost_rate_publish" note={tc('cst.rate.publishNote')}
          payload={() => ({ rateVersionId: publish.id, ...(from ? { effectiveFrom: new Date(`${from}T00:00:00+03:00`).toISOString() } : {}) })}
          onClose={() => { setPublish(null); setFrom(''); }} onSent={() => { setPublish(null); setFrom(''); onDone(tc('rev.sent')); }}>
          <p className="text-sm">{tc('cst.rate.publishWhat', { version: publish.version, cost: money(publish.unitCost, locale, publish.currency) })}</p>
          <Field label={tc('cst.f.from')} hint={tc('cst.f.fromHint')}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} data-testid="cst-rate-from" /></Field>
        </FinanceDialog>
      )}
      {retire && (
        <FinanceDialog title={tc('rev.kind.cost_rate_retire')} kind="cost_rate_retire" note={tc('cst.rate.retireNote')} payload={() => ({ rateVersionId: retire.id })}
          onClose={() => setRetire(null)} onSent={() => { setRetire(null); onDone(tc('rev.sent')); }} />
      )}
    </section>
  );
}

function LedgerSection({ providers }: { providers: CostProvider[] }) {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState({ kind: '', category: '', serviceId: '' });
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('cst.ledger.note')}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={tc('cst.f.kind')}><Select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })} data-testid="cst-ledger-kind"><option value="">{tc('cst.all')}</option>{['estimate', 'actual', 'correction'].map(k => <option key={k} value={k}>{tc(`cst.ev.${k}`)}</option>)}</Select></Field>
        <Field label={tc('cst.f.category')}><Select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}><option value="">{tc('cst.all')}</option>{['included', 'pack', 'complimentary', 'overage', 'exception', 'non_billable', 'unallocated', 'platform'].map(k => <option key={k} value={k}>{tc(`cst.cat.${k}`)}</option>)}</Select></Field>
        <Field label={tc('cst.f.service')}><Select value={f.serviceId} onChange={e => setF({ ...f, serviceId: e.target.value })}><option value="">{tc('cst.all')}</option>{providers.flatMap(p => p.services).map(s => <option key={s.id} value={s.id}>{serviceName(providers, s.id)}</option>)}</Select></Field>
      </div>
      <Loadable tc={tc} testId="cst-ledger" deps={[token, f.kind, f.category, f.serviceId]} load={() => costApi.ledger(token!, { ...f, limit: '200' })}>
        {data => <Table tc={tc} testId="cst-ledger-table" empty={tc('cst.none')} rows={data.rows} columns={[
          { key: 'date', cell: c => dayTime(c.occurredAt, locale) },
          { key: 'kind', cell: c => <Badge tone={c.kind === 'actual' ? 'success' : c.kind === 'correction' ? 'warning' : 'gray'}>{tc(`cst.ev.${c.kind}`)}</Badge> },
          { key: 'category', cell: c => tc(`cst.cat.${c.category}`) },
          { key: 'service', cell: c => <span className={muted}>{serviceName(providers, c.serviceId)}</span> },
          { key: 'amount', right: true, cell: c => <span className="tabular-nums">{money(c.amount, locale, c.currency)}<div className={muted}>{c.quantity} × {money(c.unitCost, locale, c.currency)}</div></span> },
        ]} />}
      </Loadable>
    </section>
  );
}

function ReconciliationSection({ providers, onDone, onError, tick }: { providers: CostProvider[]; onDone: (m: string) => void; onError: (m: string) => void; tick: number }) {
  const { token, tc, can, locale } = useRev();
  const [status, setStatus] = useState('open');
  const [record, setRecord] = useState(false);
  const [resolve, setResolve] = useState<null | { id: string; kind: string; hasCost: boolean }>(null);
  const [rv, setRv] = useState({ resolution: '', correction: '' });
  const reconcile = async (id: string) => {
    try { const r = await costApi.reconcile(token!, id); onDone(tc('cst.recon.done', { lines: r.lines, opened: r.opened })); } catch (e) { onError(why(tc, e)); }
  };
  return (
    <section className="space-y-4">
      <p className={muted}>{tc('cst.recon.note')}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className={title}>{tc('cst.recon.statements')}</h3>
        {can.operate && providers.length > 0 && <Button size="sm" variant="secondary" onClick={() => setRecord(true)} data-testid="cst-statement-new">{tc('cst.recon.record')}</Button>}
      </div>
      <Loadable tc={tc} testId="cst-statements" deps={[token, tick]} load={() => costApi.statements(token!, { limit: '100' })}>
        {data => <Table tc={tc} testId="cst-statements-table" empty={tc('cst.none')} rows={data.rows} columns={[
          { key: 'reference', cell: s => <><span className="font-medium">{s.reference}</span><div className={muted}>{providers.find(p => p.id === s.providerId)?.name ?? s.providerId} · {tc('cst.fixture')}</div></> },
          { key: 'period', cell: s => `${day(s.periodStart, locale)} → ${day(s.periodEnd, locale)}` },
          { key: 'total', cell: s => <>{money(s.totalCost, locale, s.currency)}<div className={muted}>{tc('cst.recon.lines', { count: s.lineCount })}</div></> },
          { key: '_a', right: true, cell: s => can.operate && <Button size="sm" variant="ghost" onClick={() => void reconcile(s.id)} data-testid={`cst-reconcile-${s.reference}`}>{tc('cst.recon.run')}</Button> },
        ]} />}
      </Loadable>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className={title}>{tc('cst.recon.items')}</h3>
        <Field label={tc('cst.f.status')}><Select value={status} onChange={e => setStatus(e.target.value)} data-testid="cst-items-status">{['open', 'resolved', 'all'].map(k => <option key={k} value={k}>{tc(`cst.itemFilter.${k}`)}</option>)}</Select></Field>
      </div>
      <Loadable tc={tc} testId="cst-items" deps={[token, status, tick]} load={() => costApi.items(token!, { status, limit: '200' })}>
        {data => (
          <div className="space-y-3">
            {Object.keys(data.openByKind).length > 0 && <div className="flex flex-wrap gap-2" data-testid="cst-items-open">{Object.entries(data.openByKind).map(([k, n]) => <Badge key={k} tone="warning">{tc(`cst.item.${k}`)}: {n}</Badge>)}</div>}
            <Table tc={tc} testId="cst-items-table" empty={tc('cst.recon.noItems')} rows={data.rows} columns={[
              { key: 'kind', cell: i => <><span className="font-medium">{tc(`cst.item.${i.kind}`)}</span><div className={muted}>{serviceName(providers, i.serviceId)}</div></> },
              { key: 'expected', cell: i => <span className="tabular-nums">{tc('cst.recon.expected')}: {i.expected ?? '—'}<div>{tc('cst.recon.actual')}: {i.actual ?? '—'}</div></span> },
              { key: 'status', cell: i => <Badge tone={i.status === 'open' ? 'warning' : 'gray'}>{tc(`cst.itemState.${i.status}`)}</Badge> },
              { key: 'date', cell: i => dayTime(i.createdAt, locale) },
              { key: '_a', right: true, cell: i => can.adjust && i.status === 'open' && <Button size="sm" variant="ghost" onClick={() => { setRv({ resolution: '', correction: '' }); setResolve({ id: i.id, kind: i.kind, hasCost: Boolean(i.costEventId) }); }} data-testid={`cst-item-resolve-${i.id}`}>{tc('cst.recon.resolve')}</Button> },
            ]} />
          </div>
        )}
      </Loadable>
      {record && <StatementDialog providers={providers} onClose={() => setRecord(false)} onDone={(m) => { setRecord(false); onDone(m); }} />}
      {resolve && (
        <FinanceDialog title={tc('rev.kind.cost_reconciliation_resolve')} kind="cost_reconciliation_resolve" note={tc('cst.recon.resolveNote')}
          valid={rv.resolution.trim().length >= 5 && (!rv.correction || /^-?\d{1,9}(\.\d{1,4})?$/.test(rv.correction))}
          payload={() => ({ itemId: resolve.id, resolution: rv.resolution.trim(), ...(rv.correction ? { correctionAmount: Number(rv.correction) } : {}) })}
          onClose={() => setResolve(null)} onSent={() => { setResolve(null); onDone(tc('rev.sent')); }}>
          <p className="text-sm">{tc(`cst.item.${resolve.kind}`)}</p>
          <Field label={tc('cst.f.resolution')} hint={tc('cst.f.resolutionHint')} required><Textarea rows={2} maxLength={500} value={rv.resolution} onChange={e => setRv({ ...rv, resolution: e.target.value })} data-testid="cst-item-resolution" /></Field>
          {resolve.hasCost && <Field label={tc('cst.f.correction')} hint={tc('cst.f.correctionHint')}><Input inputMode="decimal" value={rv.correction} onChange={e => setRv({ ...rv, correction: e.target.value })} data-testid="cst-item-correction" /></Field>}
        </FinanceDialog>
      )}
    </section>
  );
}

/** A provider statement typed in as a TEST fixture: codes, quantities and amounts only (no raw provider payloads). */
function StatementDialog({ providers, onClose, onDone }: { providers: CostProvider[]; onClose: () => void; onDone: (m: string) => void }) {
  const { token, tc } = useRev();
  const [v, setV] = useState({ providerId: providers[0]?.id ?? '', reference: '', periodStart: '', periodEnd: '', lines: '' });
  const [err, setErr] = useState<string | null>(null);
  const parse = () => v.lines.split('\n').map(l => l.trim()).filter(Boolean).map((l) => {
    const [serviceKey, quantity, amount, providerReference, sourceRef] = l.split(',').map(x => x.trim());
    return { serviceKey, quantity: Number(quantity), amount: Number(amount), ...(providerReference ? { providerReference } : {}), ...(sourceRef ? { sourceRef } : {}) };
  });
  const save = async () => {
    setErr(null);
    const lines = parse();
    if (!lines.length || lines.some(l => !l.serviceKey || !Number.isFinite(l.quantity) || !Number.isFinite(l.amount))) { setErr(tc('cst.stmt.badLines')); return; }
    try {
      await costApi.recordStatement(token!, { providerId: v.providerId, reference: v.reference.trim(), periodStart: new Date(`${v.periodStart}T00:00:00+03:00`).toISOString(), periodEnd: new Date(`${v.periodEnd}T23:59:59+03:00`).toISOString(), lines });
      onDone(tc('cst.stmt.recorded'));
    } catch (e) { setErr(why(tc, e)); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('cst.recon.record')} size="lg" testId="cst-statement-dialog">
      <div className="space-y-3">
        {err && <Alert tone="error"><span data-testid="cst-statement-error">{err}</span></Alert>}
        <p className={muted}>{tc('cst.stmt.note')}</p>
        <Field label={tc('cst.f.provider')} required><Select value={v.providerId} onChange={e => setV({ ...v, providerId: e.target.value })} data-testid="cst-statement-provider">{providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field label={tc('cst.f.statementRef')} hint={tc('cst.f.referenceHint')} required><Input value={v.reference} onChange={e => setV({ ...v, reference: e.target.value })} data-testid="cst-statement-ref" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tc('cst.f.periodStart')} required><Input type="date" value={v.periodStart} onChange={e => setV({ ...v, periodStart: e.target.value })} data-testid="cst-statement-start" /></Field>
          <Field label={tc('cst.f.periodEnd')} required><Input type="date" value={v.periodEnd} onChange={e => setV({ ...v, periodEnd: e.target.value })} data-testid="cst-statement-end" /></Field>
        </div>
        <Field label={tc('cst.f.lines')} hint={tc('cst.f.linesHint')} required><Textarea rows={5} value={v.lines} onChange={e => setV({ ...v, lines: e.target.value })} data-testid="cst-statement-lines" /></Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
        <Button type="button" disabled={!v.reference || !v.periodStart || !v.periodEnd || !v.lines.trim()} onClick={() => void save()} data-testid="cst-statement-save">{tc('cst.save')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

const SIM_FIELDS = ['subscriptionPriceTzs', 'includedAllowance', 'packQuantity', 'packPriceTzs', 'packsBought', 'complimentaryUnits', 'overageRateTzs', 'unitCostTzs', 'providerUnitsPerUse', 'expectedUses', 'deliveryFailureRatePercent', 'nonBillableUses', 'discountPercent', 'partners', 'marginWarnBelowPercent'] as const;
const SIM_REQUIRED = new Set(['unitCostTzs', 'expectedUses']);

/** Read-only: figures come from the person using it; nothing is pre-filled, saved, approved or charged. */
function SimulatorSection() {
  const { token, tc, locale } = useRev();
  const [v, setV] = useState<Record<string, string>>({});
  const [out, setOut] = useState<Simulation | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    const body: Record<string, unknown> = {};
    for (const k of SIM_FIELDS) if (v[k] !== undefined && v[k] !== '') body[k] = Number(v[k]);
    try { setErr(null); setOut(await costApi.simulate(token!, body)); } catch (e) { setOut(null); setErr(why(tc, e)); }
  };
  const p = out?.perPartner;
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('cst.sim.note')}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="cst-sim-form">
        {SIM_FIELDS.map(k => (
          <Field key={k} label={tc(`cst.sim.f.${k}`)} required={SIM_REQUIRED.has(k)}>
            <Input inputMode="decimal" value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: e.target.value })} data-testid={`cst-sim-${k}`} />
          </Field>
        ))}
      </div>
      <Button size="sm" disabled={!v.unitCostTzs || !v.expectedUses} onClick={() => void run()} data-testid="cst-sim-run">{tc('cst.sim.run')}</Button>
      {err && <Alert tone="error"><span data-testid="cst-sim-error">{err}</span></Alert>}
      {out && p && (
        <div className="space-y-3" data-testid="cst-sim-result">
          <Alert tone="info"><span data-testid="cst-sim-only">{tc('cst.sim.only')}</span></Alert>
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {([['revenue', money(p.revenue.totalNetTzs, locale)], ['cost', money(p.cost.totalTzs, locale)], ['contribution', money(p.contributionTzs, locale)], ['margin', p.marginPercent == null ? '—' : `${p.marginPercent}%`]] as const).map(([k, val]) => (
              <div key={k} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3" data-testid={`cst-sim-${k}-out`}><dt className={muted}>{tc(`cst.sim.out.${k}`)}</dt><dd className="text-lg font-semibold tabular-nums">{val}</dd></div>
            ))}
          </dl>
          <p className={muted}>{tc('cst.sim.usage', { allowance: p.usage.fromAllowance, complimentary: p.usage.fromComplimentary, packs: p.usage.fromPacks, overage: p.usage.overageUnits })}</p>
          <p className={muted}>{p.revenue.note}</p>
          {out.allPartners && <p className="text-sm">{tc('cst.sim.all', { partners: out.allPartners.partners, revenue: money(out.allPartners.revenueNetTzs, locale), contribution: money(out.allPartners.contributionTzs, locale) })}</p>}
          {out.warnings.length > 0 && <ul className="space-y-1" data-testid="cst-sim-warnings">{out.warnings.map(w => <li key={w.code}><Badge tone="warning">{tc(`cst.sim.w.${w.code}`)}</Badge></li>)}</ul>}
          {out.commercialException.required && <Alert tone="warning"><span data-testid="cst-sim-exception">{tc('cst.sim.exception')}</span></Alert>}
        </div>
      )}
    </section>
  );
}

function MarginSection() {
  const { token, tc, locale } = useRev();
  // Finding partners needs a plans or commercial permission (unchanged in P5a); finance-only staff filter by type.
  const { hasPermission } = useApp();
  const canSearch = hasPermission('partner_plans') || hasPermission('partner_commercial') || hasPermission('partner_commercial_approve');
  const thisMonth = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [partnerType, setPartnerType] = useState('');
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const f = { month, ...(partner ? { subjectType: partner.subjectType, subjectId: partner.subjectId } : partnerType ? { partnerType } : {}) };
  const rows = (list: MarginRow[], key: string) => (
    <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid={`cst-margin-${key}`}>
      {list.map(r => (
        <div key={r.key} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3" data-testid={`cst-m-${r.key}`}>
          <dt className={muted}>{label(tc, `cst.m.${r.key}`, r.key)}</dt>
          <dd className="text-lg font-semibold tabular-nums">{r.status === 'not_computed' ? tc('cst.m.notComputed') : r.key === 'contributionMarginPercent' ? (r.value == null ? '—' : `${r.value}%`) : money(r.value, locale)}</dd>
          {r.definition && <p className={muted}>{r.definition}</p>}
        </div>
      ))}
    </dl>
  );
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('cst.margin.note')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tc('cst.f.month')}><Input type="month" value={month} onChange={e => setMonth(e.target.value)} data-testid="cst-margin-month" /></Field>
        <Field label={tc('com.plans.field.partnerType')}><Select value={partnerType} disabled={Boolean(partner)} onChange={e => setPartnerType(e.target.value)} data-testid="cst-margin-type"><option value="">{tc('cst.all')}</option>{(['gym', 'trainer', 'vendor'] as const).map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}</Select></Field>
      </div>
      {canSearch
        ? <Field label={tc('usg.f.partner')} hint={tc('cst.margin.partnerHint')}><div data-testid="cst-margin-partner"><PickedPartner partner={partner} onPick={setPartner} onClear={() => setPartner(null)} tc={tc} /></div></Field>
        : <p className={muted} data-testid="cst-margin-nosearch">{tc('cst.margin.noSearch')}</p>}
      <Loadable tc={tc} testId="cst-margin" deps={[token, month, partnerType, partner?.subjectId]} load={() => costApi.margin(token!, f)}>
        {m => m.noBillingAccount ? <p className={muted} data-testid="cst-margin-none">{tc('cst.margin.noAccount')}</p> : (
          <div className="space-y-4" data-testid="cst-margin">
            <h3 className={title}>{tc('cst.margin.revenue')}</h3>{rows(m.revenue, 'revenue')}
            <h3 className={title}>{tc('cst.margin.costs')}</h3>{rows(m.costs, 'costs')}
            <h3 className={title}>{tc('cst.margin.result')}</h3>{rows(m.result, 'result')}
            <Table tc={tc} testId="cst-margin-categories" empty={tc('cst.none')} rows={Object.entries(m.costByCategory).map(([k, c]) => ({ id: k, ...c }))} columns={[
              { key: 'category', cell: r => tc(`cst.cat.${r.id}`) },
              { key: 'estimated', right: true, cell: r => <span className="tabular-nums">{money(r.estimated, locale)}</span> },
              { key: 'actual', right: true, cell: r => <span className="tabular-nums">{money(r.actual, locale)}</span> },
              { key: 'best', right: true, cell: r => <span className="tabular-nums">{money(r.best, locale)}</span> },
            ]} />
            <p className={muted}>{tc('cst.margin.cols')}</p>
            {m.unconvertedCosts.count > 0 && <Alert tone="warning">{tc('cst.margin.unconverted', { count: m.unconvertedCosts.count, currencies: m.unconvertedCosts.currencies.join(', ') })}</Alert>}
            <ul className={`${muted} list-disc pl-5`}>{m.notes.map(n => <li key={n}>{n}</li>)}</ul>
          </div>
        )}
      </Loadable>
    </section>
  );
}

function ApprovalsSection({ onDone, onError, tick }: { onDone: (m: string) => void; onError: (m: string) => void; tick: number }) {
  const { token, tc, can, locale } = useRev();
  const [status, setStatus] = useState('pending');
  const decide = async (id: string, decision: 'approve' | 'reject') => {
    try { await billingApi.decideRequest(token!, id, decision); onDone(tc(decision === 'approve' ? 'cst.approved' : 'cst.rejected')); } catch (e) { onError(why(tc, e)); }
  };
  const mayDecide = (kind: string) => (kind === 'cost_reconciliation_resolve' ? can.approveFinance : can.approveConfig);
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('cst.approvals.note')}</p>
      <Field label={tc('cst.f.status')}><Select value={status} onChange={e => setStatus(e.target.value)} data-testid="cst-approvals-status">{['pending', 'approved', 'rejected', 'all'].map(k => <option key={k} value={k}>{k === 'all' ? tc('cst.all') : tc(`rev.state.${k}`)}</option>)}</Select></Field>
      <Loadable tc={tc} testId="cst-approvals" deps={[token, status, tick]} load={() => costApi.requests(token!, { status, limit: '200' })}>
        {data => <Table tc={tc} testId="cst-approvals-table" empty={tc('cst.none')} rows={data.rows.filter(r => (COST_REQUEST_KINDS as readonly string[]).includes(r.kind))} columns={[
          { key: 'kind', cell: r => <>{tc(`rev.kind.${r.kind}`)}<div className={muted}>{(r.summary as { title?: string } | null)?.title ?? ''}</div></> },
          { key: 'reason', cell: r => r.reason },
          { key: 'status', cell: r => <State value={r.status} tc={tc} /> },
          { key: 'date', cell: r => dayTime(r.requestedAt, locale) },
          { key: '_a', right: true, cell: r => r.status === 'pending' && mayDecide(r.kind) && <span className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => void decide(r.id, 'reject')} data-testid={`cst-reject-${r.id}`}>{tc('cst.reject')}</Button>
            <Button size="sm" onClick={() => void decide(r.id, 'approve')} data-testid={`cst-approve-${r.id}`}>{tc('cst.approve')}</Button>
          </span> },
        ]} />}
      </Loadable>
    </section>
  );
}

function AuditSection({ tick }: { tick: number }) {
  const { token, tc, locale } = useRev();
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('cst.audit.note')}</p>
      <Loadable tc={tc} testId="cst-audit" deps={[token, tick]} load={() => costApi.audit(token!, { limit: '200' })}>
        {data => <Table tc={tc} testId="cst-audit-table" empty={tc('cst.none')} rows={data.rows} columns={[
          { key: 'date', cell: a => dayTime(a.at, locale) },
          { key: 'action', cell: a => label(tc, `cst.act.${a.action}`, a.action) },
          { key: 'actor', cell: a => <span className={muted}>{a.actor}</span> },
          { key: 'target', cell: a => <span className={muted}>{a.target}</span> },
        ]} />}
      </Loadable>
    </section>
  );
}
