'use client';
// Commercial Management Centre → Revenue → Intelligence (P5b). EVERYTHING HERE IS TEST DATA.
// Usage distributions, segments and simulations come from the TEST usage ledger or from an isolated observation run (synthetic
// or masked non-production data; production observation is not authorised). Simulations write nothing and oblige nobody;
// draft simulation plans carry no price and never become real plans; message meters stay non-billable until the provider
// evidence is recorded; nothing is ever deleted. Approving or resuming a run, setting a retention policy, placing or releasing a
// legal hold, approving an archival manifest, resuming capture and replaying dead letters are requests a different person approves.
import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { useApp } from '../../../app/providers';
import {
  intelApi, IntelFilters, OBSERVATION_SOURCES, MetricRow, ObservationRun, DraftPlan, AllowanceResult, AllowanceExtras, PlanFit, AdoptionMeter, CandidateRow, RemovalPreview, ObservationRemoval,
} from '@/lib/partner-intelligence';
import { Alert, Badge, Button, Field, Input, Select, Stat, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { dayTime, Loadable, Tc } from './common';
import { FinanceDialog, muted, Table, title, useRev, why } from './sections-revenue';

const SECTIONS = ['metrics', 'segments', 'adoption', 'candidates', 'allowance', 'plans', 'providers', 'accounting', 'exports', 'observation', 'retention', 'monitoring'] as const;
type Section = typeof SECTIONS[number];
const PARTNER_TYPES = ['gym', 'trainer', 'vendor'] as const;
const TIERS = ['basic', 'growth', 'pro'] as const;
const isoDay = (d: Date) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
// A picked day starts at 00:00 in Tanzania (EAT, UTC+3), not at UTC midnight (03:00 EAT).
const eatDayStart = (day: string) => new Date(`${day}T00:00:00+03:00`).toISOString();
const num = (v: number | null | undefined, locale: string, digits = 2) => (v == null ? '—' : v.toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { maximumFractionDigits: digits }));
const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 1000) / 10} %`);
const tzsOf = (v: number | null | undefined, locale: string) => (v == null ? '—' : `TZS ${num(v, locale)}`);

export function IntelligenceView() {
  const { token, tc } = useRev();
  const [section, setSection] = useState<Section>('metrics');
  const [f, setF] = useState<IntelFilters>({ dataset: 'ledger', from: isoDay(new Date(Date.now() - 29 * 86_400_000)), to: isoDay(new Date()) });
  if (!token) return null;
  const set = (k: keyof IntelFilters, v: string) => setF(x => ({ ...x, [k]: v || undefined }));
  const filtered = !['plans', 'observation', 'retention', 'monitoring'].includes(section);
  return (
    <div className="space-y-5">
      <Alert tone="info"><span data-testid="int-note">{tc('int.note')}</span></Alert>
      <Tabs idBase="int" label={tc('int.sections')} value={section} onChange={v => setSection(v as Section)} items={SECTIONS.map(k => ({ key: k, label: tc(`int.section.${k}`) }))} />
      {filtered && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="int-filters">
          <Field label={tc('int.f.dataset')}><Input value={f.dataset ?? ''} onChange={e => set('dataset', e.target.value)} placeholder="ledger | run:obr_…" data-testid="int-f-dataset" /></Field>
          <Field label={tc('int.f.from')}><Input type="date" value={f.from ?? ''} onChange={e => set('from', e.target.value)} data-testid="int-f-from" /></Field>
          <Field label={tc('int.f.to')}><Input type="date" value={f.to ?? ''} onChange={e => set('to', e.target.value)} data-testid="int-f-to" /></Field>
          <Field label={tc('int.f.partnerType')}>
            <Select value={f.partnerType ?? ''} onChange={e => set('partnerType', e.target.value)} data-testid="int-f-type"><option value="">{tc('int.f.all')}</option>{PARTNER_TYPES.map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}</Select>
          </Field>
          <Field label={tc('int.f.meter')}><Input value={f.meterKey ?? ''} onChange={e => set('meterKey', e.target.value)} placeholder="comms.sms" data-testid="int-f-meter" /></Field>
        </div>
      )}
      <div key={section} data-testid={`int-view-${section}`}>
        {section === 'metrics' && <MetricsSection f={f} />}
        {section === 'segments' && <SegmentsSection f={f} />}
        {section === 'adoption' && <AdoptionSection f={f} />}
        {section === 'candidates' && <CandidatesSection f={f} />}
        {section === 'allowance' && <AllowanceSection f={f} />}
        {section === 'plans' && <PlansSection f={f} />}
        {section === 'providers' && <ProvidersSection f={f} />}
        {section === 'accounting' && <AccountingSection f={f} />}
        {section === 'exports' && <ExportsSection f={f} />}
        {section === 'observation' && <ObservationSection />}
        {section === 'retention' && <RetentionSection />}
        {section === 'monitoring' && <MonitoringSection />}
      </div>
    </div>
  );
}

const Provenance = ({ p, tc }: { p: { dataset: string; environment: string | null }; tc: Tc }) => (
  <p className={muted} data-testid="int-provenance">{tc('int.provenance', { dataset: p.dataset, environment: p.environment ?? '—' })}</p>
);

// ── Metrics ─────────────────────────────────────────────────────────────────
function MetricsSection({ f }: { f: IntelFilters }) {
  const { token, tc, locale } = useRev();
  return (
    <Loadable tc={tc} testId="int-metrics" deps={[token, JSON.stringify(f)]} load={() => intelApi.metrics(token!, f)}>
      {m => (
        <section className="space-y-3">
          <Provenance p={m.provenance} tc={tc} />
          <Table<MetricRow & { id: string }> tc={tc} testId="int-metrics" empty={tc('int.none')} rows={m.rows.map(r => ({ ...r, id: r.meterKey }))} columns={[
            { key: 'i:int.col.meter', cell: r => <span className="font-mono text-xs">{r.meterKey}</span> },
            { key: 'i:int.col.state', cell: r => (r.state === 'measured' ? <Badge tone="success">{tc('int.state.measured')}</Badge> : <span title={r.reason}><Badge tone="gray">{tc('int.state.unavailable')}</Badge></span>) },
            { key: 'i:int.col.accounts', right: true, cell: r => (r.values ? `${r.values.accountsWithUsage}${r.values.accountsInScope != null ? ` / ${r.values.accountsInScope}` : ''}` : '—') },
            { key: 'i:int.col.zero', right: true, cell: r => pct(r.values?.zeroUsageShare) },
            { key: 'i:int.col.total', right: true, cell: r => num(r.values?.total, locale) },
            { key: 'i:int.col.average', right: true, cell: r => num(r.values?.average, locale) },
            { key: 'i:int.col.median', right: true, cell: r => num(r.values?.median, locale) },
            { key: 'i:P75', right: true, cell: r => num(r.values?.p75, locale) },
            { key: 'i:P90', right: true, cell: r => num(r.values?.p90, locale) },
            { key: 'i:P95', right: true, cell: r => num(r.values?.p95, locale) },
            { key: 'i:int.col.max', right: true, cell: r => num(r.values?.max, locale) },
            { key: 'i:int.col.top10', right: true, cell: r => pct(r.values?.top10PercentShare) },
          ]} />
          <details className="text-sm"><summary className="cursor-pointer">{tc('int.definitions')}</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">{Object.entries(m.definitions).map(([k, v]) => <li key={k}><strong>{k}</strong>: {v}</li>)}</ul>
            <ul className="mt-2 list-disc space-y-1 pl-5">{m.assumptions.map(a => <li key={a}>{a}</li>)}</ul>
          </details>
        </section>
      )}
    </Loadable>
  );
}

// ── Adoption and partner activity (P5b.1): account level only ────────────────
const STATE_BADGE = (state: string, reason: string | undefined, tc: Tc) => (state === 'measured' ? <Badge tone="success">{tc('int.state.measured')}</Badge>
  : <span title={reason}><Badge tone={state === 'excluded' ? 'warning' : 'gray'}>{tc(`int.state.${state}`)}</Badge></span>);
function AdoptionSection({ f }: { f: IntelFilters }) {
  const { token, tc, locale } = useRev();
  return (
    <Loadable tc={tc} testId="int-adoption" deps={[token, JSON.stringify(f)]} load={() => intelApi.adoption(token!, f)}>
      {d => (
        <section className="space-y-4">
          <Provenance p={d.provenance} tc={tc} />
          <p className={muted}>{tc('int.adoption.note')}</p>
          {d.rows.map(t => (
            <div key={t.partnerType} className="space-y-2" data-testid={`int-adoption-${t.partnerType}`}>
              <h4 className={title}>{tc(`com.pt.${t.partnerType}`)}</h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label={tc('int.adoption.eligible')} value={<span data-testid={`int-adoption-eligible-${t.partnerType}`}>{t.eligibleAccounts ?? '—'}</span>} />
                <Stat label={tc('int.adoption.active')} value={<span data-testid={`int-adoption-active-${t.partnerType}`}>{t.activeAccounts}</span>} sub={pct(t.activeShareOfEligible)} />
              </div>
              <Table<AdoptionMeter & { id: string }> tc={tc} testId={`int-adoption-meters-${t.partnerType}`} empty={tc('int.none')} rows={t.meters.map(r => ({ ...r, id: r.meterKey }))} columns={[
                { key: 'i:int.col.meter', cell: r => <span className="font-mono text-xs">{r.meterKey}</span> },
                { key: 'i:int.col.state', cell: r => STATE_BADGE(r.state, r.reason, tc) },
                { key: 'i:int.adoption.adopting', right: true, cell: r => r.adoptingAccounts ?? '—' },
                { key: 'i:int.adoption.ofEligible', right: true, cell: r => pct(r.shareOfEligible) },
                { key: 'i:int.adoption.ofActive', right: true, cell: r => pct(r.shareOfActive) },
                { key: 'i:int.adoption.eligibleMedian', right: true, cell: r => num(r.allEligibleDistribution?.median, locale) },
                { key: 'i:int.adoption.activeMedian', right: true, cell: r => num(r.activeAccountDistribution?.median, locale) },
                { key: 'i:int.adoption.activeP90', right: true, cell: r => num(r.activeAccountDistribution?.p90, locale) },
              ]} />
            </div>
          ))}
          <details className="text-sm"><summary className="cursor-pointer">{tc('int.definitions')}</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">{Object.entries(d.definitions).map(([k, v]) => <li key={k}><strong>{k}</strong>: {v}</li>)}</ul>
            <ul className="mt-2 list-disc space-y-1 pl-5">{d.assumptions.map(a => <li key={a}>{a}</li>)}</ul>
          </details>
        </section>
      )}
    </Loadable>
  );
}

// ── Upgrade candidates (P5b.1): counts only, protected accounts apart ────────
function CandidatesSection({ f }: { f: IntelFilters }) {
  const { token, tc } = useRev();
  return (
    <Loadable tc={tc} testId="int-candidates" deps={[token, JSON.stringify(f)]} load={() => intelApi.upgradeCandidates(token!, f)}>
      {d => (
        <section className="space-y-3">
          <Provenance p={d.provenance} tc={tc} />
          <Alert tone="info"><span data-testid="int-candidates-note">{tc('int.candidates.note')}</span></Alert>
          <Table<CandidateRow & { id: string }> tc={tc} testId="int-candidates" empty={tc('int.none')} rows={d.rows.map(r => ({ ...r, id: r.partnerType }))} columns={[
            { key: 'i:int.candidates.type', cell: r => tc(`com.pt.${r.partnerType}`) },
            { key: 'i:int.candidates.seen', right: true, cell: r => (r.state === 'measured' ? r.accountsSeen : tc('int.candidates.noPlans')) },
            { key: 'i:int.candidates.fit', cell: r => (r.smallestFittingTier ? Object.entries(r.smallestFittingTier).map(([k, n]) => `${tc(`int.tier.${k}`)}: ${n}`).join(' · ') : '—') },
            { key: 'i:int.candidates.above', right: true, cell: r => r.exceedEveryDraftTier ?? '—' },
            { key: 'i:int.candidates.count', right: true, cell: r => <span data-testid={`int-candidates-count-${r.partnerType}`}>{r.upgradeCandidates ?? '—'}</span> },
            { key: 'i:int.candidates.protected', right: true, cell: r => <span data-testid={`int-candidates-protected-${r.partnerType}`}>{r.protectedExcluded ?? '—'}</span> },
          ]} />
          <details className="text-sm"><summary className="cursor-pointer">{tc('int.definitions')}</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">{Object.entries(d.definitions).map(([k, v]) => <li key={k}><strong>{k}</strong>: {v}</li>)}</ul>
            <ul className="mt-2 list-disc space-y-1 pl-5">{d.notes.map(a => <li key={a}>{a}</li>)}</ul>
          </details>
        </section>
      )}
    </Loadable>
  );
}

// ── Segments ────────────────────────────────────────────────────────────────
function SegmentsSection({ f }: { f: IntelFilters }) {
  const { token, tc, locale } = useRev();
  if (!f.meterKey) return <Alert tone="info"><span data-testid="int-segments-need-meter">{tc('int.segments.needMeter')}</span></Alert>;
  return (
    <Loadable tc={tc} testId="int-segments" deps={[token, JSON.stringify(f)]} load={() => intelApi.segments(token!, f)}>
      {s => (
        <section className="space-y-3">
          <Provenance p={s.provenance} tc={tc} />
          <p className={muted}>{tc('int.segments.bands', { low: s.bands.low, middle: s.bands.middle, high: s.bands.high })}</p>
          <Table tc={tc} testId="int-segments" empty={tc('int.none')} rows={s.rows.map((r, i) => ({ ...r, id: String(i) }))} columns={[
            { key: 'i:int.col.partnerType', cell: r => tc(`com.pt.${r.partnerType}`) },
            { key: 'i:int.col.usageBand', cell: r => tc(`int.band.${r.usageBand}`) },
            { key: 'i:int.col.sizeBand', cell: r => (r.sizeBand ? tc(`int.size.${r.sizeBand}`) : '—') },
            { key: 'i:int.col.accounts', right: true, cell: r => r.accounts },
            { key: 'i:int.col.total', right: true, cell: r => num(r.total, locale) },
            { key: 'i:int.col.share', right: true, cell: r => pct(r.shareOfUsage) },
          ]} />
          <ul className={`${muted} list-disc pl-5`}>{s.notes.map(n => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
    </Loadable>
  );
}

// ── Allowance simulator ─────────────────────────────────────────────────────
function AllowanceSection({ f }: { f: IntelFilters }) {
  const { token, tc, locale } = useRev();
  const [v, setV] = useState({ includedAllowance: '', overageRateTzs: '', packQuantity: '', packPriceTzs: '', unitCostTzs: '',
    discountPercent: '', complimentaryUnits: '', deliveryFailureRatePercent: '', testTaxRateBps: '', adoptionPercent: '' });
  const [exempt, setExempt] = useState(false);
  const [out, setOut] = useState<(AllowanceResult & { result: AllowanceExtras; assumptions?: string[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const numOrUndef = (s: string) => (s.trim() === '' ? undefined : Number(s));
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const body: Record<string, unknown> = { ...f, overageExempt: exempt };
      for (const k of Object.keys(v) as (keyof typeof v)[]) body[k] = numOrUndef(v[k]);
      setOut(await intelApi.simulateAllowance(token!, body));
    } catch (e) { setError(why(tc, e)); } finally { setBusy(false); }
  };
  const field = (k: keyof typeof v) => <Field key={k} label={tc(`int.sim.${k}`)}><Input inputMode="decimal" value={v[k]} onChange={e => setV(x => ({ ...x, [k]: e.target.value }))} data-testid={`int-sim-${k}`} /></Field>;
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('int.sim.note')}</p>
      {!f.meterKey && <Alert tone="info">{tc('int.segments.needMeter')}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{(Object.keys(v) as (keyof typeof v)[]).map(field)}</div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={exempt} onChange={e => setExempt(e.target.checked)} data-testid="int-sim-exempt" /> {tc('int.sim.exempt')}</label>
      <Button size="sm" loading={busy} disabled={!f.meterKey || v.includedAllowance === ''} onClick={() => void run()} data-testid="int-sim-run">{tc('int.sim.run')}</Button>
      {error && <Alert tone="error"><span data-testid="int-sim-error">{error}</span></Alert>}
      {out && (
        <div className="space-y-2" data-testid="int-sim-result">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={tc('int.sim.within')} value={<span data-testid="int-sim-within">{out.result.withinAllowance}</span>} sub={tc('int.sim.of', { count: out.result.accountsWithUsage })} />
            <Stat label={tc('int.sim.exceeding')} value={<span data-testid="int-sim-exceeding">{out.result.exceedingAllowance}</span>} sub={pct(out.result.exceedingShare)} />
            <Stat label={tc('int.sim.excess')} value={num(out.result.simulatedExcessUnits, locale)} sub={tzsOf(out.result.simulatedExcessAmountTzs, locale)} />
            <Stat label={tc('int.sim.cost')} value={tzsOf(out.result.estimatedDeliveryCostTzs, locale)} sub={out.result.packsToCoverExcess != null ? tc('int.sim.packs', { count: out.result.packsToCoverExcess }) : undefined} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={tc('int.sim.complimentaryCost')} value={tzsOf(out.result.complimentaryCostTzs, locale)} />
            <Stat label={tc('int.sim.failedCost')} value={<span data-testid="int-sim-failed">{tzsOf(out.result.failedDeliveryCostTzs, locale)}</span>} />
            <Stat label={tc('int.sim.testTax')} value={tzsOf(out.result.testTaxTzs, locale)} sub={tc('int.sim.testTaxNote')} />
            {out.result.atAdoption && <Stat label={tc('int.sim.atAdoption', { pct: out.result.atAdoption.adoptionPercent })} value={<span data-testid="int-sim-adoption">{tzsOf(out.result.atAdoption.simulatedExcessAmountTzs, locale)}</span>} sub={tc('int.sim.of', { count: out.result.atAdoption.accounts })} />}
          </div>
          {!!out.assumptions?.length && <ul className={`${muted} list-disc pl-5`} data-testid="int-sim-assumptions">{out.assumptions.map(a => <li key={a}>{a}</li>)}</ul>}
          <p className={muted}>{tc('int.sim.noObligation')}</p>
        </div>
      )}
    </section>
  );
}

// ── Draft simulation plans ──────────────────────────────────────────────────
function PlansSection({ f }: { f: IntelFilters }) {
  const { token, tc, can, locale } = useRev();
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState<null | { id?: string; partnerType: string; tier: string; name: string; allowances: string; note: string }>(null);
  const [error, setError] = useState<string | null>(null);
  const [fit, setFit] = useState<PlanFit[] | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const save = async () => {
    setError(null);
    const allowances: Record<string, number> = {};
    for (const line of form!.allowances.split('\n').map(l => l.trim()).filter(Boolean)) {
      const [k, q] = line.split('=').map(x => x.trim());
      if (!k || !/^\d+$/.test(q ?? '')) { setError(tc('int.plans.badLine', { line })); return; }
      allowances[k] = Number(q);
    }
    try { await intelApi.saveDraftPlan(token!, { id: form!.id, partnerType: form!.partnerType, tier: form!.tier, name: form!.name, allowances, note: form!.note || undefined }); setForm(null); setTick(n => n + 1); } catch (e) { setError(why(tc, e)); }
  };
  const simulate = async () => {
    setError(null);
    const p: Record<string, number> = {};
    for (const [id, v] of Object.entries(prices)) if (/^\d+$/.test(v)) p[id] = Number(v);
    try { setFit((await intelApi.simulatePlans(token!, { from: f.from, to: f.to, dataset: f.dataset, prices: p })).rows); } catch (e) { setError(why(tc, e)); }
  };
  return (
    <Loadable tc={tc} testId="int-plans" deps={[token, tick]} load={() => intelApi.draftPlans(token!)}>
      {d => (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 className={title}>{tc('int.section.plans')}</h3>
            {can.configure && <Button size="sm" onClick={() => setForm({ partnerType: 'gym', tier: 'basic', name: '', allowances: '', note: '' })} data-testid="int-plan-new"><Plus className="h-4 w-4" />{tc('int.plans.new')}</Button>}
          </div>
          <Alert tone="warning"><span data-testid="int-plans-note">{tc('int.plans.note')}</span></Alert>
          {error && <Alert tone="error"><span data-testid="int-plans-error">{error}</span></Alert>}
          <Table<DraftPlan> tc={tc} testId="int-plans" empty={tc('int.none')} rows={d.rows} columns={[
            { key: 'i:int.col.partnerType', cell: r => tc(`com.pt.${r.partnerType}`) },
            { key: 'i:int.col.tier', cell: r => tc(`int.tier.${r.tier}`) },
            { key: 'i:int.col.name', cell: r => r.name },
            { key: 'i:int.col.allowances', cell: r => <span className="font-mono text-xs">{Object.entries(r.allowances).map(([k, q]) => `${k}=${q}`).join(', ') || '—'}</span> },
            { key: 'i:int.col.price', cell: () => <span className={muted}>{tc('int.plans.noPrice')}</span> },
            { key: 'i:int.col.priceInput', cell: r => <Input className="w-28" inputMode="numeric" aria-label={tc('int.col.priceInput')} value={prices[r.id] ?? ''} onChange={e => setPrices(x => ({ ...x, [r.id]: e.target.value }))} data-testid={`int-plan-price-${r.id}`} /> },
            ...(can.configure ? [{ key: '_act', cell: (r: DraftPlan) => (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setForm({ id: r.id, partnerType: r.partnerType, tier: r.tier, name: r.name, allowances: Object.entries(r.allowances).map(([k, q]) => `${k}=${q}`).join('\n'), note: r.note ?? '' })}>{tc('int.plans.edit')}</Button>
                <Button size="sm" variant="secondary" onClick={() => void intelApi.archiveDraftPlan(token!, r.id).then(() => setTick(n => n + 1), e => setError(why(tc, e)))} data-testid={`int-plan-archive-${r.id}`}>{tc('int.plans.archive')}</Button>
              </div>) }] : []),
          ]} />
          <Button size="sm" variant="secondary" disabled={!d.rows.length} onClick={() => void simulate()} data-testid="int-plans-simulate">{tc('int.plans.simulate')}</Button>
          {fit && (
            <Table tc={tc} testId="int-plans-fit" empty={tc('int.none')} rows={fit.map(r => ({ ...r, id: r.plan.id }))} columns={[
              { key: 'i:int.col.name', cell: r => `${r.plan.name} (${tc(`com.pt.${r.plan.partnerType}`)})` },
              { key: 'i:int.col.accounts', right: true, cell: r => r.accountsSeen },
              { key: 'i:int.plans.fit', right: true, cell: r => r.fitWithinAllowances },
              { key: 'i:int.plans.exceed', right: true, cell: r => r.exceedSomeAllowance },
              { key: 'i:int.plans.revenue', right: true, cell: r => tzsOf(r.simulatedRevenueTzs, locale) },
            ]} />
          )}
          {form && (
            <Dialog open onClose={() => setForm(null)} title={form.id ? tc('int.plans.edit') : tc('int.plans.new')} size="lg" testId="int-plan-dialog">
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={tc('int.col.partnerType')}><Select value={form.partnerType} onChange={e => setForm({ ...form, partnerType: e.target.value })} data-testid="int-plan-type">{PARTNER_TYPES.map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}</Select></Field>
                  <Field label={tc('int.col.tier')}><Select value={form.tier} onChange={e => setForm({ ...form, tier: e.target.value })} data-testid="int-plan-tier">{TIERS.map(t => <option key={t} value={t}>{tc(`int.tier.${t}`)}</option>)}</Select></Field>
                </div>
                <Field label={tc('int.col.name')} required><Input maxLength={80} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="int-plan-name" /></Field>
                <Field label={tc('int.col.allowances')} hint={tc('int.plans.allowanceHint')}><Textarea rows={4} value={form.allowances} onChange={e => setForm({ ...form, allowances: e.target.value })} data-testid="int-plan-allowances" /></Field>
                <Field label={tc('int.plans.noteLabel')}><Input maxLength={300} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></Field>
                <p className={muted}>{tc('int.plans.noPriceHint')}</p>
                <DialogFooter>
                  <Button type="button" variant="secondary" onClick={() => setForm(null)}>{tc('com.cancel')}</Button>
                  <Button disabled={form.name.trim().length < 2} onClick={() => void save()} data-testid="int-plan-save">{tc('int.plans.save')}</Button>
                </DialogFooter>
              </div>
            </Dialog>
          )}
        </section>
      )}
    </Loadable>
  );
}

// ── Provider validation ─────────────────────────────────────────────────────
function ProvidersSection({ f }: { f: IntelFilters }) {
  const { token, tc, locale } = useRev();
  return (
    <Loadable tc={tc} testId="int-providers" deps={[token, JSON.stringify(f)]} load={() => intelApi.providers(token!, f)}>
      {p => (
        <section className="space-y-3">
          <Alert tone="warning"><span data-testid="int-providers-blocked">{tc('int.providers.blocked')}</span></Alert>
          <Table tc={tc} testId="int-providers" empty={tc('int.none')} rows={p.rows.map(r => ({ ...r, id: r.meterKey }))} columns={[
            { key: 'i:int.col.meter', cell: r => <span className="font-mono text-xs">{r.meterKey}</span> },
            { key: 'i:int.providers.logical', right: true, cell: r => r.logicalMessages },
            { key: 'i:int.providers.segments', right: true, cell: r => num(r.billedSegmentsEstimated, locale) },
            { key: 'i:int.providers.accepted', right: true, cell: r => r.accepted },
            { key: 'i:int.providers.delivered', right: true, cell: r => r.delivered },
            { key: 'i:int.providers.failed', right: true, cell: r => r.failed },
            { key: 'i:int.providers.billedNonBillable', right: true, cell: r => num(r.billedButNonBillable, locale) },
            { key: 'i:int.providers.estimated', right: true, cell: r => tzsOf(r.estimatedCostTzs, locale) },
            { key: 'i:int.providers.actual', right: true, cell: r => tzsOf(r.actualCostTzs, locale) },
            { key: 'i:int.providers.tariff', cell: r => <Badge tone={r.tariff === 'verified' ? 'success' : 'warning'}>{tc(`int.tariff.${r.tariff}`)}</Badge> },
            { key: 'i:int.providers.publication', cell: () => <Badge tone="danger" dot>{tc('int.providers.blockedBadge')}</Badge> },
          ]} />
          {p.rows.map(r => (
            <div key={r.meterKey} className="text-sm"><strong className="font-mono text-xs">{r.meterKey}</strong> — {tc('int.providers.evidence')}
              <ul className="list-disc pl-5">{r.evidenceNeeded.map(e => <li key={e}>{e}</li>)}</ul>
            </div>
          ))}
        </section>
      )}
    </Loadable>
  );
}

// ── Accounting separation ───────────────────────────────────────────────────
function AccountingSection({ f }: { f: IntelFilters }) {
  const { token, tc, locale } = useRev();
  return (
    <Loadable tc={tc} testId="int-accounting" deps={[token, JSON.stringify(f)]} load={() => intelApi.accounting(token!, f)}>
      {a => (
        <section className="space-y-3">
          <p className={muted}>{tc('int.accounting.note')}</p>
          <Table tc={tc} testId="int-accounting" empty={tc('int.none')} rows={Object.entries(a.rows).map(([k, r]) => ({ ...r, id: k }))} columns={[
            { key: 'i:int.col.line', cell: r => tc(`int.acct.${r.id}`) },
            { key: 'i:int.col.value', right: true, cell: r => (r.state === 'measured' ? tzsOf(r.value, locale) : '—') },
            { key: 'i:int.col.state', cell: r => <Badge tone={r.state === 'measured' ? 'success' : r.state === 'pending' ? 'warning' : 'gray'}>{tc(`int.state.${r.state}`)}</Badge> },
            { key: 'i:int.col.definition', cell: r => <span className={muted}>{r.reason ? `${r.definition} ${r.reason}` : r.definition}</span> },
          ]} />
        </section>
      )}
    </Loadable>
  );
}

// ── Exports ─────────────────────────────────────────────────────────────────
function ExportsSection({ f }: { f: IntelFilters }) {
  const { token, tc } = useRev();
  const [error, setError] = useState<string | null>(null);
  const download = async (report: string) => {
    setError(null);
    try {
      const { name, blob } = await intelApi.exportCsv(token!, report, f);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError(why(tc, e)); }
  };
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('int.exports.note')}</p>
      {error && <Alert tone="error"><span data-testid="int-export-error">{error}</span></Alert>}
      <div className="flex flex-wrap gap-2">
        {['metrics', 'segments', 'adoption', 'accounting', 'provider_validation'].map(r => (
          <Button key={r} size="sm" variant="secondary" onClick={() => void download(r)} data-testid={`int-export-${r}`}><Download className="h-4 w-4" />{tc(`int.export.${r}`)}</Button>
        ))}
      </div>
    </section>
  );
}

// ── Observation runs ────────────────────────────────────────────────────────
const RUN_TONE: Record<string, 'success' | 'warning' | 'gray' | 'danger' | 'info'> = { draft: 'gray', approved: 'success', paused: 'warning', killed: 'danger', completed: 'info' };
function ObservationSection() {
  const { token, tc, can, locale } = useRev();
  const { hasPermission } = useApp();
  const stopper = can.configure || hasPermission('partner_billing');
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<null | { name: string; sources: string[]; partnerTypes: string[]; accountIds: string; startsAt: string; endsAt: string; samplingBps: string }>(null);
  const [dialog, setDialog] = useState<null | { approve: string } | { resume: string } | { kill: string } | { remove: string }>(null);
  const [preview, setPreview] = useState<RemovalPreview | null>(null);
  const [killReason, setKillReason] = useState('');
  const [detail, setDetail] = useState<null | { id: string; text: string }>(null);
  const done = (m: string) => { setNotice(m); setError(null); setTick(n => n + 1); };
  const act = (p: Promise<unknown>, m: string) => p.then(() => done(m), e => setError(why(tc, e)));
  const create = async () => {
    const accountIds = form!.accountIds.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    try {
      await intelApi.createRun(token!, { name: form!.name, sources: form!.sources, partnerTypes: form!.partnerTypes, accountIds: accountIds.length ? accountIds : undefined,
        startsAt: eatDayStart(form!.startsAt), endsAt: eatDayStart(form!.endsAt), samplingBps: Number(form!.samplingBps) || 10000 });
      setForm(null); done(tc('int.obs.created'));
    } catch (e) { setError(why(tc, e)); }
  };
  const show = async (id: string, kind: 'reconciliation' | 'removal') => {
    try {
      if (kind === 'reconciliation') {
        const r = await intelApi.reconciliation(token!, id);
        setPreview(null);
        setDetail({ id, text: r.rows.map(x => `${x.meterKey}: ${tc('int.obs.recon', { source: x.sourceRowsReadWindow, observed: x.observedRecords })}`).join('\n') || tc('int.none') });
      } else {
        setDetail(null);
        setPreview(await intelApi.removalPreview(token!, id));
      }
    } catch (e) { setError(why(tc, e)); }
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  return (
    <Loadable tc={tc} testId="int-obs" deps={[token, tick]} load={() => intelApi.runs(token!)}>
      {d => (
        <section className="space-y-3">
          <Alert tone="warning"><span data-testid="int-obs-note">{tc('int.obs.note', { environment: d.environment.allowed && d.environment.here ? d.environment.here : tc('int.obs.noEnvironment') })}</span></Alert>
          {notice && <Alert tone="success"><span data-testid="int-obs-notice">{notice}</span></Alert>}
          {error && <Alert tone="error"><span data-testid="int-obs-error">{error}</span></Alert>}
          {can.configure && <Button size="sm" onClick={() => setForm({ name: '', sources: ['comms.sms'], partnerTypes: ['gym'], accountIds: '', startsAt: isoDay(new Date()), endsAt: isoDay(new Date(Date.now() + 14 * 86_400_000)), samplingBps: '10000' })} data-testid="int-obs-new"><Plus className="h-4 w-4" />{tc('int.obs.new')}</Button>}
          <Table<ObservationRun> tc={tc} testId="int-obs-runs" empty={tc('int.none')} rows={d.rows} columns={[
            { key: 'i:int.col.name', cell: r => <><span className="font-medium">{r.name}</span><div className={muted}>{r.environment} · {r.sources.join(', ')}</div></> },
            { key: 'i:int.col.state', cell: r => <Badge tone={RUN_TONE[r.status] ?? 'gray'} dot>{tc(`int.run.${r.status}`)}</Badge> },
            { key: 'i:int.obs.window', cell: r => `${dayTime(r.startsAt, locale)} → ${dayTime(r.endsAt, locale)}` },
            { key: 'i:int.obs.records', right: true, cell: r => r.records },
            { key: 'i:int.obs.key', cell: r => (r.keyDestroyedAt ? tc('int.obs.keyDestroyed') : r.approvedBy ? tc('int.obs.keyHeld') : '—') },
            { key: '_act', cell: r => (
              <div className="flex flex-wrap gap-2">
                {r.status === 'draft' && can.configure && <Button size="sm" onClick={() => setDialog({ approve: r.id })} data-testid={`int-obs-approve-${r.id}`}>{tc('int.obs.approve')}</Button>}
                {r.status === 'approved' && can.configure && <Button size="sm" onClick={() => void act(intelApi.collect(token!, r.id), tc('int.obs.collected'))} data-testid={`int-obs-collect-${r.id}`}>{tc('int.obs.collect')}</Button>}
                {r.status === 'approved' && stopper && <Button size="sm" variant="secondary" onClick={() => void act(intelApi.pauseRun(token!, r.id), tc('int.obs.paused'))} data-testid={`int-obs-pause-${r.id}`}>{tc('int.obs.pause')}</Button>}
                {r.status === 'paused' && can.configure && <Button size="sm" variant="secondary" onClick={() => setDialog({ resume: r.id })} data-testid={`int-obs-resume-${r.id}`}>{tc('int.obs.resume')}</Button>}
                {['approved', 'paused'].includes(r.status) && stopper && <Button size="sm" variant="secondary" onClick={() => void act(intelApi.completeRun(token!, r.id), tc('int.obs.completed'))}>{tc('int.obs.complete')}</Button>}
                {['draft', 'approved', 'paused'].includes(r.status) && stopper && <Button size="sm" variant="destructive" onClick={() => { setKillReason(''); setDialog({ kill: r.id }); }} data-testid={`int-obs-kill-${r.id}`}>{tc('int.obs.kill')}</Button>}
                <Button size="sm" variant="ghost" onClick={() => void show(r.id, 'reconciliation')}>{tc('int.obs.reconcile')}</Button>
                <Button size="sm" variant="ghost" onClick={() => void show(r.id, 'removal')} data-testid={`int-obs-removal-${r.id}`}>{tc('int.obs.removalPreview')}</Button>
              </div>) },
          ]} />
          {detail && <Alert tone="info"><pre className="whitespace-pre-wrap text-xs" data-testid="int-obs-detail">{detail.text}</pre></Alert>}
          {preview && (
            <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="int-rm-preview">
              <p className="text-sm" data-testid="int-rm-counts">{tc('int.obs.removal', { records: preview.records, aggregates: preview.aggregates, key: preview.keyHeld ? tc('int.obs.keyHeld') : tc('int.obs.keyDestroyed') })}</p>
              {preview.blockers.length > 0 && (
                <ul className="list-disc pl-5 text-sm" data-testid="int-rm-blockers">{preview.blockers.map(b => <li key={b} data-testid={`int-rm-blocker-${b}`}>{tc(`int.rm.blocker.${b}`)}</li>)}</ul>
              )}
              {preview.legalHolds.length > 0 && <p className="text-sm">{tc('int.rm.holds', { count: preview.legalHolds.length })}</p>}
              {preview.pendingRequestId && <p className="text-sm" data-testid="int-rm-pending">{tc('int.rm.pending')}</p>}
              <p className={muted}>{tc('int.rm.keeps')}</p>
              <p className={muted}>{tc('int.rm.manifest')}</p>
              {preview.eligible && can.configure && <Button size="sm" variant="destructive" onClick={() => setDialog({ remove: preview.runId })} data-testid="int-rm-request">{tc('int.rm.request')}</Button>}
            </div>
          )}
          <RemovalsList tick={tick} />
          {dialog && 'remove' in dialog && <FinanceDialog title={tc('rev.kind.observation_removal')} kind="observation_removal" payload={() => ({ runId: dialog.remove })} note={tc('int.rm.requestNote')} onClose={() => setDialog(null)} onSent={() => { setDialog(null); setPreview(null); done(tc('rev.sent')); }} />}
          {dialog && 'approve' in dialog && <FinanceDialog title={tc('rev.kind.observation_run_approve')} kind="observation_run_approve" payload={() => ({ runId: dialog.approve })} note={tc('int.obs.approveNote')} onClose={() => setDialog(null)} onSent={() => { setDialog(null); done(tc('rev.sent')); }} />}
          {dialog && 'resume' in dialog && <FinanceDialog title={tc('rev.kind.observation_run_resume')} kind="observation_run_resume" payload={() => ({ runId: dialog.resume })} onClose={() => setDialog(null)} onSent={() => { setDialog(null); done(tc('rev.sent')); }} />}
          {dialog && 'kill' in dialog && (
            <Dialog open onClose={() => setDialog(null)} title={tc('int.obs.kill')} testId="int-obs-kill-dialog">
              <div className="space-y-3">
                <p className="text-sm">{tc('int.obs.killNote')}</p>
                <Field label={tc('com.reason')} required><Textarea rows={2} maxLength={300} value={killReason} onChange={e => setKillReason(e.target.value)} data-testid="int-obs-kill-reason" /></Field>
                <DialogFooter>
                  <Button variant="secondary" onClick={() => setDialog(null)}>{tc('com.cancel')}</Button>
                  <Button variant="destructive" disabled={killReason.trim().length < 5} onClick={() => { const id = dialog.kill; setDialog(null); void act(intelApi.killRun(token!, id, killReason.trim()), tc('int.obs.killed')); }} data-testid="int-obs-kill-confirm">{tc('int.obs.kill')}</Button>
                </DialogFooter>
              </div>
            </Dialog>
          )}
          {form && (
            <Dialog open onClose={() => setForm(null)} title={tc('int.obs.new')} size="lg" testId="int-obs-dialog">
              <div className="space-y-3">
                <p className={muted}>{tc('int.obs.formNote')}</p>
                <Field label={tc('int.col.name')} required><Input maxLength={80} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="int-obs-name" /></Field>
                <fieldset className="space-y-1"><legend className="text-sm font-medium">{tc('int.obs.sources')}</legend>
                  {OBSERVATION_SOURCES.map(s => <label key={s} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sources.includes(s)} onChange={() => setForm({ ...form, sources: toggle(form.sources, s) })} /> <span className="font-mono text-xs">{s}</span></label>)}
                </fieldset>
                <fieldset className="space-y-1"><legend className="text-sm font-medium">{tc('int.obs.partnerTypes')}</legend>
                  {PARTNER_TYPES.map(p => <label key={p} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.partnerTypes.includes(p)} onChange={() => setForm({ ...form, partnerTypes: toggle(form.partnerTypes, p) })} /> {tc(`com.pt.${p}`)}</label>)}
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={tc('int.obs.starts')}><Input type="date" value={form.startsAt} onChange={e => setForm({ ...form, startsAt: e.target.value })} /></Field>
                  <Field label={tc('int.obs.ends')} hint={tc('int.obs.endsHint')}><Input type="date" value={form.endsAt} onChange={e => setForm({ ...form, endsAt: e.target.value })} /></Field>
                  <Field label={tc('int.obs.sampling')} hint={tc('int.obs.samplingHint')}><Input inputMode="numeric" value={form.samplingBps} onChange={e => setForm({ ...form, samplingBps: e.target.value })} /></Field>
                </div>
                <Field label={tc('int.obs.cohort')} hint={tc('int.obs.cohortHint')}><Textarea rows={2} value={form.accountIds} onChange={e => setForm({ ...form, accountIds: e.target.value })} /></Field>
                <DialogFooter>
                  <Button variant="secondary" onClick={() => setForm(null)}>{tc('com.cancel')}</Button>
                  <Button disabled={form.name.trim().length < 3 || !form.sources.length || !form.partnerTypes.length} onClick={() => void create()} data-testid="int-obs-create">{tc('int.obs.create')}</Button>
                </DialogFooter>
              </div>
            </Dialog>
          )}
        </section>
      )}
    </Loadable>
  );
}

// ── Completed observation removals (P5b.1): evidence and re-verification ─────
function RemovalsList({ tick }: { tick: number }) {
  const { token, tc, locale } = useRev();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const verify = async (id: string) => {
    setError(null);
    try { const r = await intelApi.verifyRemoval(token!, id); setChecked(x => ({ ...x, [id]: r.verified })); } catch (e) { setError(why(tc, e)); }
  };
  return (
    <Loadable tc={tc} testId="int-rm" deps={[token, tick]} load={() => intelApi.removals(token!)}>
      {d => (
        <section className="space-y-2">
          <h4 className={title}>{tc('int.rm.title')}</h4>
          <p className={muted} data-testid="int-rm-switch">{d.removalOn ? tc('int.rm.on') : tc('int.rm.off')}</p>
          {error && <Alert tone="error"><span data-testid="int-rm-error">{error}</span></Alert>}
          <Table<ObservationRemoval> tc={tc} testId="int-rm-list" empty={tc('int.none')} rows={d.rows} columns={[
            { key: 'i:int.rm.run', cell: r => <span className="font-mono text-xs">{r.runId}</span> },
            { key: 'i:int.col.state', cell: r => <Badge tone={r.status === 'completed' ? 'success' : 'warning'}>{tc(`int.rm.status.${r.status}`)}</Badge> },
            { key: 'i:int.rm.removed', right: true, cell: r => `${r.removedRecords ?? '—'} / ${r.removedAggregates ?? '—'}` },
            { key: 'i:int.rm.checksum', cell: r => <span className="font-mono text-xs" title={tc('int.rm.manifest')}>{r.manifestSha256 ? `${r.manifestSha256.slice(0, 12)}…` : '—'}</span> },
            { key: 'i:int.rm.when', cell: r => (r.completedAt ? dayTime(r.completedAt, locale) : '—') },
            { key: '_act', cell: r => (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => void verify(r.id)} data-testid={`int-rm-verify-${r.id}`}>{tc('int.rm.verify')}</Button>
                {checked[r.id] !== undefined && <Badge tone={checked[r.id] ? 'success' : 'danger'}><span data-testid={`int-rm-verified-${r.id}`}>{checked[r.id] ? tc('int.rm.verified') : tc('int.rm.notVerified')}</span></Badge>}
              </div>) },
          ]} />
        </section>
      )}
    </Loadable>
  );
}

// ── Retention (nothing is ever deleted) ─────────────────────────────────────
const HOLD_REASONS = ['litigation', 'regulator', 'audit', 'dispute', 'other'] as const;
function RetentionSection() {
  const { token, tc, can, locale } = useRev();
  const [tick, setTick] = useState(0);
  const [basis, setBasis] = useState<'retain' | 'archive'>('retain');
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'policy' | 'hold' | { release: string } | { manifest: string }>(null);
  const [policy, setPolicy] = useState({ category: '', retainDays: '', archiveAfterDays: '', legalBasisRef: '' });
  const [hold, setHold] = useState({ category: '', billingAccountId: '', reasonCode: 'audit', reference: '' });
  const sent = () => { setDialog(null); setNotice(tc('rev.sent')); setTick(n => n + 1); };
  const intOrNull = (s: string) => (s.trim() === '' ? null : Number(s));
  return (
    <Loadable tc={tc} testId="int-ret" deps={[token, tick, basis]} load={async () => ({ o: await intelApi.retention(token!), p: await intelApi.retentionPreview(token!, basis) })}>
      {({ o, p }) => (
        <section className="space-y-3">
          <Alert tone="warning"><span data-testid="int-ret-note">{tc('int.ret.note')}</span></Alert>
          {notice && <Alert tone="success"><span data-testid="int-ret-notice">{notice}</span></Alert>}
          <div className="flex flex-wrap items-end gap-3">
            <Field label={tc('int.ret.basis')}><Select value={basis} onChange={e => setBasis(e.target.value as 'retain' | 'archive')} data-testid="int-ret-basis"><option value="retain">{tc('int.ret.basis.retain')}</option><option value="archive">{tc('int.ret.basis.archive')}</option></Select></Field>
            {can.adjust && <Button size="sm" variant="secondary" onClick={() => { setPolicy({ category: o.categories.find(c => !c.financial)?.key ?? '', retainDays: '', archiveAfterDays: '', legalBasisRef: '' }); setDialog('policy'); }} data-testid="int-ret-policy">{tc('int.ret.setPolicy')}</Button>}
            {can.adjust && <Button size="sm" variant="secondary" onClick={() => { setHold({ category: '', billingAccountId: '', reasonCode: 'audit', reference: '' }); setDialog('hold'); }} data-testid="int-ret-hold">{tc('int.ret.placeHold')}</Button>}
          </div>
          <Table tc={tc} testId="int-ret-preview" empty={tc('int.none')} rows={p.categories.map(c => ({ ...c, id: c.category }))} columns={[
            { key: 'i:int.col.category', cell: r => <>{r.label}{r.financial && <div className={muted}>{tc('int.ret.financial')}</div>}</> },
            { key: 'i:int.ret.policy', cell: r => { const c = o.categories.find(x => x.key === r.category)?.current; return c ? tc('int.ret.policyText', { retain: c.retainDays ?? '—', archive: c.archiveAfterDays ?? '—' }) : tc('int.ret.noPolicy'); } },
            { key: 'i:int.ret.older', right: true, cell: r => r.olderThanCutoff ?? '—' },
            { key: 'i:int.ret.held', right: true, cell: r => r.underLegalHold ?? '—' },
            { key: 'i:int.ret.eligible', right: true, cell: r => <span data-testid={`int-ret-eligible-${r.category}`}>{r.eligible}</span> },
            { key: 'i:int.col.state', cell: r => (r.reason ? <Badge tone="gray">{tc(`int.ret.reason.${r.reason}`)}</Badge> : '—') },
            ...(can.adjust ? [{ key: '_act', cell: (r: { category: string; financial: boolean; eligible: number }) => (!r.financial && basis === 'archive' && r.eligible > 0 ? <Button size="sm" variant="secondary" onClick={() => setDialog({ manifest: r.category })}>{tc('int.ret.manifest')}</Button> : null) }] : []),
          ]} />
          <h3 className={title}>{tc('int.ret.holds')}</h3>
          <Table tc={tc} testId="int-ret-holds" empty={tc('int.none')} rows={o.legalHolds} columns={[
            { key: 'i:int.col.category', cell: r => r.category ?? tc('int.ret.allCategories') },
            { key: 'i:int.ret.account', cell: r => <span className="font-mono text-xs">{r.billingAccountId ?? '—'}</span> },
            { key: 'i:int.ret.reasonCode', cell: r => tc(`int.hold.${r.reasonCode}`) },
            { key: 'i:int.col.when', cell: r => dayTime(r.placedAt, locale) },
            { key: 'i:int.col.state', cell: r => (r.releasedAt ? <Badge tone="gray">{tc('int.ret.released')}</Badge> : <Badge tone="warning">{tc('int.ret.active')}</Badge>) },
            ...(can.adjust ? [{ key: '_act', cell: (r: { id: string; releasedAt: string | null }) => (!r.releasedAt ? <Button size="sm" variant="secondary" onClick={() => setDialog({ release: r.id })}>{tc('int.ret.release')}</Button> : null) }] : []),
          ]} />
          <h3 className={title}>{tc('int.ret.manifests')}</h3>
          <Table tc={tc} testId="int-ret-manifests" empty={tc('int.none')} rows={o.manifests} columns={[
            { key: 'i:int.col.category', cell: r => r.category },
            { key: 'i:int.ret.eligible', right: true, cell: r => r.eligibleCount },
            { key: 'i:int.ret.held', right: true, cell: r => r.heldCount },
            { key: 'i:int.ret.checksum', cell: r => <span className="font-mono text-xs">{r.checksum.slice(0, 16)}…</span> },
            { key: 'i:int.col.when', cell: r => dayTime(r.createdAt, locale) },
          ]} />
          {dialog === 'policy' && (
            <FinanceDialog title={tc('rev.kind.retention_policy_set')} kind="retention_policy_set" note={tc('int.ret.policyNote')} valid={!!policy.category && policy.legalBasisRef.trim().length >= 3}
              payload={() => ({ category: policy.category, retainDays: intOrNull(policy.retainDays), archiveAfterDays: intOrNull(policy.archiveAfterDays), legalBasisRef: policy.legalBasisRef.trim() })} onClose={() => setDialog(null)} onSent={sent}>
              <Field label={tc('int.col.category')}><Select value={policy.category} onChange={e => setPolicy({ ...policy, category: e.target.value })} data-testid="int-ret-policy-category">{o.categories.filter(c => !c.financial).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tc('int.ret.retainDays')} hint={tc('int.ret.daysHint')}><Input inputMode="numeric" value={policy.retainDays} onChange={e => setPolicy({ ...policy, retainDays: e.target.value })} data-testid="int-ret-policy-retain" /></Field>
                <Field label={tc('int.ret.archiveDays')} hint={tc('int.ret.daysHint')}><Input inputMode="numeric" value={policy.archiveAfterDays} onChange={e => setPolicy({ ...policy, archiveAfterDays: e.target.value })} /></Field>
              </div>
              <Field label={tc('int.ret.legalBasis')} required><Input maxLength={200} value={policy.legalBasisRef} onChange={e => setPolicy({ ...policy, legalBasisRef: e.target.value })} data-testid="int-ret-policy-basis" /></Field>
            </FinanceDialog>
          )}
          {dialog === 'hold' && (
            <FinanceDialog title={tc('rev.kind.legal_hold_place')} kind="legal_hold_place" payload={() => ({ category: hold.category || undefined, billingAccountId: hold.billingAccountId.trim() || undefined, reasonCode: hold.reasonCode, reference: hold.reference.trim() || undefined })} onClose={() => setDialog(null)} onSent={sent}>
              <Field label={tc('int.col.category')}><Select value={hold.category} onChange={e => setHold({ ...hold, category: e.target.value })}><option value="">{tc('int.ret.allCategories')}</option>{o.categories.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>
              <Field label={tc('int.ret.account')}><Input value={hold.billingAccountId} onChange={e => setHold({ ...hold, billingAccountId: e.target.value })} placeholder="pba_…" /></Field>
              <Field label={tc('int.ret.reasonCode')}><Select value={hold.reasonCode} onChange={e => setHold({ ...hold, reasonCode: e.target.value })}>{HOLD_REASONS.map(h => <option key={h} value={h}>{tc(`int.hold.${h}`)}</option>)}</Select></Field>
              <Field label={tc('int.ret.reference')}><Input maxLength={120} value={hold.reference} onChange={e => setHold({ ...hold, reference: e.target.value })} /></Field>
            </FinanceDialog>
          )}
          {dialog && typeof dialog === 'object' && 'release' in dialog && <FinanceDialog title={tc('rev.kind.legal_hold_release')} kind="legal_hold_release" payload={() => ({ holdId: dialog.release })} onClose={() => setDialog(null)} onSent={sent} />}
          {dialog && typeof dialog === 'object' && 'manifest' in dialog && <FinanceDialog title={tc('rev.kind.retention_archive_approve')} kind="retention_archive_approve" note={tc('int.ret.manifestNote')} payload={() => ({ category: dialog.manifest })} onClose={() => setDialog(null)} onSent={sent} />}
        </section>
      )}
    </Loadable>
  );
}

// ── Capture monitoring: kill switch, dead letters, late-review alerts ───────
function MonitoringSection() {
  const { token, tc, can, locale } = useRev();
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'kill' | 'resume' | 'replay'>(null);
  const [reason, setReason] = useState('');
  const [thresholds, setThresholds] = useState('');
  const done = (m: string) => { setNotice(m); setError(null); setTick(n => n + 1); };
  return (
    <Loadable tc={tc} testId="int-mon" deps={[token, tick]} load={async () => ({ c: await intelApi.capture(token!), a: await intelApi.alerts(token!) })}>
      {({ c, a }) => (
        <section className="space-y-4">
          {notice && <Alert tone="success"><span data-testid="int-mon-notice">{notice}</span></Alert>}
          {error && <Alert tone="error"><span data-testid="int-mon-error">{error}</span></Alert>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="int-mon-capture">
            <Stat label={tc('int.mon.capture')} value={<span data-testid="int-mon-capture-state">{c.killed ? tc('int.mon.killed') : c.captureEnabled ? tc('int.mon.on') : tc('int.mon.off')}</span>} sub={c.killed && c.killReason ? c.killReason : undefined} />
            <Stat label={tc('int.mon.server')} value={c.serverSwitchesOn ? tc('int.mon.on') : tc('int.mon.off')} />
            <Stat label={tc('int.mon.dead')} value={<span data-testid="int-mon-dead">{c.deadLetters.length}</span>} />
            <Stat label={tc('int.mon.alerts')} value={<span data-testid="int-mon-alerts">{a.rows.length}</span>} sub={tc('int.mon.notSent')} />
          </div>
          <p className={muted}>{tc('int.mon.lagNote')}</p>
          <div className="flex flex-wrap gap-2">
            {!c.killed && can.operate && <Button size="sm" variant="destructive" onClick={() => { setReason(''); setDialog('kill'); }} data-testid="int-mon-kill">{tc('int.mon.kill')}</Button>}
            {c.killed && can.adjust && <Button size="sm" variant="secondary" onClick={() => setDialog('resume')} data-testid="int-mon-resume">{tc('int.mon.resume')}</Button>}
            {c.deadLetters.length > 0 && can.adjust && <Button size="sm" variant="secondary" onClick={() => setDialog('replay')} data-testid="int-mon-replay">{tc('int.mon.replay')}</Button>}
          </div>
          <h3 className={title}>{tc('int.mon.switchLog')}</h3>
          <Table tc={tc} testId="int-mon-log" empty={tc('int.none')} rows={c.switchLog.map((l, i) => ({ ...l, id: String(i) }))} columns={[
            { key: 'i:int.col.when', cell: r => dayTime(r.changedAt, locale) },
            { key: 'i:int.mon.capture', cell: r => (r.killed ? tc('int.mon.killed') : r.enabled ? tc('int.mon.on') : tc('int.mon.off')) },
            { key: 'i:int.mon.by', cell: r => r.changedBy },
          ]} />
          <h3 className={title}>{tc('int.mon.deadLetters')}</h3>
          <Table tc={tc} testId="int-mon-dead-letters" empty={tc('int.none')} rows={c.deadLetters.map(d => ({ ...d, id: String(d.id) }))} columns={[
            { key: 'i:int.mon.source', cell: r => <span className="font-mono text-xs">{r.source}</span> },
            { key: 'i:int.mon.attempts', right: true, cell: r => r.attempts },
            { key: 'i:int.mon.lastError', cell: r => <span className={muted}>{r.lastError ?? '—'}</span> },
            { key: 'i:int.col.when', cell: r => (r.gaveUpAt ? dayTime(r.gaveUpAt, locale) : '—') },
          ]} />
          <h3 className={title}>{tc('int.mon.lateReviews')}</h3>
          <p className={muted}>{tc('int.mon.thresholdsNow', { list: a.thresholds.late_review_age.join(', ') || tc('int.mon.none') })}</p>
          {can.operate && (
            <div className="flex flex-wrap items-end gap-2">
              <Field label={tc('int.mon.thresholds')} hint={tc('int.mon.thresholdsHint')}><Input value={thresholds} onChange={e => setThresholds(e.target.value)} placeholder="3, 7, 14" data-testid="int-mon-thresholds" /></Field>
              <Button size="sm" variant="secondary" onClick={() => void intelApi.setMonitor(token!, thresholds.split(/[\s,]+/).filter(Boolean).map(Number)).then(() => done(tc('int.mon.saved')), e => setError(why(tc, e)))} data-testid="int-mon-thresholds-save">{tc('int.mon.save')}</Button>
            </div>
          )}
          <Table tc={tc} testId="int-mon-alert-list" empty={tc('int.none')} rows={a.rows} columns={[
            { key: 'i:int.ret.account', cell: r => (r.partner ? r.partner.name : '—') },
            { key: 'i:int.mon.age', right: true, cell: r => tc('int.mon.days', { count: r.ageDays }) },
            { key: 'i:int.mon.threshold', right: true, cell: r => tc('int.mon.days', { count: r.thresholdDays }) },
            { key: 'i:int.col.when', cell: r => dayTime(r.raisedAt, locale) },
            ...(can.operate ? [{ key: '_act', cell: (r: { id: string; acknowledgedAt: string | null }) => (!r.acknowledgedAt ? <Button size="sm" variant="secondary" onClick={() => void intelApi.acknowledgeAlert(token!, r.id).then(() => done(tc('int.mon.acknowledged')), e => setError(why(tc, e)))}>{tc('int.mon.acknowledge')}</Button> : null) }] : []),
          ]} />
          {dialog === 'kill' && (
            <Dialog open onClose={() => setDialog(null)} title={tc('int.mon.kill')} testId="int-mon-kill-dialog">
              <div className="space-y-3">
                <p className="text-sm">{tc('int.mon.killNote')}</p>
                <Field label={tc('com.reason')} required><Textarea rows={2} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} data-testid="int-mon-kill-reason" /></Field>
                <DialogFooter>
                  <Button variant="secondary" onClick={() => setDialog(null)}>{tc('com.cancel')}</Button>
                  <Button variant="destructive" disabled={reason.trim().length < 5} onClick={() => { setDialog(null); void intelApi.killCapture(token!, reason.trim()).then(r => done(tc('int.mon.killedAt', { at: r.capture.boundaryAt ? dayTime(r.capture.boundaryAt, locale) : '—' })), e => setError(why(tc, e))); }} data-testid="int-mon-kill-confirm">{tc('int.mon.kill')}</Button>
                </DialogFooter>
              </div>
            </Dialog>
          )}
          {dialog === 'resume' && <FinanceDialog title={tc('rev.kind.usage_capture_resume')} kind="usage_capture_resume" note={tc('int.mon.resumeNote')} payload={() => ({})} onClose={() => setDialog(null)} onSent={() => { setDialog(null); done(tc('rev.sent')); }} />}
          {dialog === 'replay' && <FinanceDialog title={tc('rev.kind.usage_outbox_replay')} kind="usage_outbox_replay" note={tc('int.mon.replayNote', { count: c.deadLetters.length })} payload={() => ({ outboxIds: c.deadLetters.slice(0, 500).map(d => d.id) })} onClose={() => setDialog(null)} onSent={() => { setDialog(null); done(tc('rev.sent')); }} />}
        </section>
      )}
    </Loadable>
  );
}

// ── Finance-only billing-account lookup (BL-50) ─────────────────────────────
export function LookupView() {
  const { token, tc } = useRev();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Awaited<ReturnType<typeof intelApi.lookup>>['rows'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!token) return null;
  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { setRows((await intelApi.lookup(token, q.trim())).rows); } catch (err) { setError(why(tc, err)); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-3">
      <Alert tone="info"><span data-testid="lkp-note">{tc('lkp.note')}</span></Alert>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <Field label={tc('lkp.query')} hint={tc('lkp.queryHint')}><Input minLength={3} maxLength={80} value={q} onChange={e => setQ(e.target.value)} data-testid="lkp-q" /></Field>
        <Button type="submit" size="sm" loading={busy} disabled={q.trim().length < 3} data-testid="lkp-search">{tc('lkp.search')}</Button>
      </form>
      {error && <Alert tone="error"><span data-testid="lkp-error">{error}</span></Alert>}
      {rows && (
        <Table tc={tc} testId="lkp-results" empty={tc('int.none')} rows={rows.map(r => ({ ...r, id: r.billingAccountId }))} columns={[
          { key: 'i:lkp.account', cell: r => <span className="font-mono text-xs">{r.billingAccountId}</span> },
          { key: 'i:lkp.business', cell: r => r.businessName ?? '—' },
          { key: 'i:int.col.partnerType', cell: r => tc(`com.pt.${r.partnerType}`) },
          { key: 'i:int.col.state', cell: r => r.status },
          { key: 'i:lkp.currency', cell: r => r.currency },
          { key: 'i:lkp.tax', cell: r => r.taxJurisdiction ?? '—' },
          { key: 'i:lkp.email', cell: r => r.billingEmail ?? '—' },
        ]} />
      )}
    </section>
  );
}
