'use client';
// Commercial Management Centre → Revenue → Usage (P4c Usage Management Centre). EVERYTHING HERE IS TEST DATA.
// Nothing is charged for real, nothing is topped up, refunded or restricted. Usage becomes ordinary test charges on
// the consolidated draft invoice when a month is closed. Meter versions, rates, allowances, overage authorisations,
// budgets and dispute decisions are requests a different person approves (Financial approvals).
// Selectors come from the registry (meters, plans, add-ons, cohorts, arrangements): no free-typed keys.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { commercialApi, Cohort, Plan } from '@/lib/partner-commercial';
import { addOnApi, Catalogue } from '@/lib/partner-addons';
import { billingApi } from '@/lib/partner-billing';
import { usageApi, Preview, Registry, UsageEvent } from '@/lib/partner-usage';
import { Alert, Badge, Button, Field, Input, Select, Stat, Tabs } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { day, dayTime, Loadable, tzs, Tc } from './common';
import { amountOf, FinanceDialog, muted, PickedPartner, partnerCell, State, Table, title, useRev, why } from './sections-revenue';
import type { PartnerRow } from '@/lib/partner-commercial';
import { useApp } from '../../../app/providers';

/** BL-49: pick the partner when you may search partners (plans or commercial permission); otherwise type the account, as before. */
function useCanSearchPartners() {
  const { hasPermission } = useApp();
  return hasPermission('partner_plans') || hasPermission('partner_commercial') || hasPermission('partner_commercial_approve');
}

const SECTIONS = ['overview', 'meters', 'versions', 'rates', 'allowances', 'ledger', 'packs', 'spending', 'periods', 'preview', 'reconciliation', 'disputes', 'approvals', 'audit'] as const;
type Section = typeof SECTIONS[number];
const USAGE_KINDS = ['usage_meter_version_publish', 'usage_meter_version_retire', 'usage_rate_set', 'usage_allowance_set', 'usage_allowance_end', 'usage_overage_authorize', 'usage_budget_set', 'usage_correction'];
const qty = (n: number, locale: string) => n.toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { maximumFractionDigits: 3 });
const meterName = (r: Registry | null, id: string | null) => (id ? r?.meters.find(m => m.id === id)?.name ?? id : '—');
const ImplBadge = ({ status, tc }: { status: string | undefined; tc: Tc }) => <Badge tone={status === 'implemented' ? 'success' : status === 'unreliable' ? 'danger' : 'gray'}>{tc(`usg.impl.${status ?? 'none'}`)}</Badge>;

export function UsageView() {
  const { token, tc } = useRev();
  const [section, setSection] = useState<Section>('overview');
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = (message: string | null = null) => { setNotice(message); setError(null); setTick(n => n + 1); };
  if (!token) return null;
  return (
    <div className="space-y-5">
      <Alert tone="info"><span data-testid="usg-note">{tc('usg.note')}</span></Alert>
      {notice && <Alert tone="success"><span data-testid="usg-notice">{notice}</span></Alert>}
      {error && <Alert tone="error"><span data-testid="usg-error">{error}</span></Alert>}
      <Tabs idBase="usg" label={tc('usg.sections')} value={section} onChange={v => setSection(v as Section)} items={SECTIONS.map(k => ({ key: k, label: tc(`usg.section.${k}`) }))} />
      <Loadable tc={tc} testId="usg" deps={[token, tick, section]} load={async () => ({ registry: await usageApi.registry(token), overview: await usageApi.overview(token) })}>
        {({ registry, overview }) => (
          <div className="space-y-6">
            {section === 'overview' && <OverviewSection overview={overview} registry={registry} />}
            {section === 'meters' && <MetersSection registry={registry} onDone={refresh} onError={setError} />}
            {section === 'versions' && <VersionsSection registry={registry} onDone={refresh} />}
            {section === 'rates' && <RatesSection registry={registry} onDone={refresh} />}
            {section === 'allowances' && <AllowancesSection registry={registry} onDone={refresh} />}
            {section === 'ledger' && <LedgerSection registry={registry} onDone={refresh} />}
            {section === 'packs' && <PacksSection registry={registry} />}
            {section === 'spending' && <SpendingSection registry={registry} onDone={refresh} />}
            {section === 'periods' && <PeriodsSection onDone={refresh} onError={setError} tick={tick} />}
            {section === 'preview' && <PreviewSection registry={registry} />}
            {section === 'reconciliation' && <ReconciliationSection registry={registry} onDone={refresh} onError={setError} tick={tick} />}
            {section === 'disputes' && <DisputesSection onDone={refresh} />}
            {section === 'approvals' && <ApprovalsSection tick={tick} />}
            {section === 'audit' && <AuditSection />}
          </div>
        )}
      </Loadable>
    </div>
  );
}

function OverviewSection({ overview, registry }: { overview: Awaited<ReturnType<typeof usageApi.overview>>; registry: Registry }) {
  const { token, tc, locale } = useRev();
  return (
    <section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="usg-overview">
        <Stat label={tc('usg.ov.meters')} value={<span data-testid="usg-ov-meters">{overview.meters}</span>} sub={tc('usg.ov.billable', { count: overview.billableMeters })} />
        <Stat label={tc('usg.ov.events')} value={overview.events} sub={tc('usg.ov.periods', { count: overview.openPeriods })} />
        <Stat label={tc('usg.ov.exceptions')} value={<span data-testid="usg-ov-exceptions">{overview.openExceptions}</span>} sub={tc('usg.ov.disputes', { count: overview.openDisputes })} />
        <Stat label={tc('usg.ov.enforcement')} value={tc('rev.off')} sub={tc(overview.adapters ? 'usg.ov.adaptersOn' : 'usg.ov.adaptersOff')} />
      </div>
      <Loadable tc={tc} testId="usg-report" deps={[token]} load={() => usageApi.report(token!)}>
        {rep => (
          <div className="space-y-3" data-testid="usg-figures">
            <h3 className={title}>{tc('usg.figures')}</h3>
            <p className={muted}>{tc('usg.figuresNote')}</p>
            <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {([
                ['attempted', qty(rep.consumption.attempted, locale)], ['verified', qty(rep.consumption.verified, locale)], ['nonBillable', qty(rep.consumption.nonBillable, locale)],
                ['late', qty(rep.consumption.late, locale)], ['corrected', qty(rep.consumption.corrected, locale)], ['disputed', qty(rep.consumption.disputed, locale)],
                ['includedAllowance', qty(rep.funding.includedAllowance, locale)], ['prepaidPack', qty(rep.funding.prepaidPack, locale)], ['authorisedOverage', qty(rep.funding.authorisedOverage, locale)],
                ['unfundedExceptions', qty(rep.funding.unfundedExceptions, locale)], ['packsRemaining', qty(rep.packs.remaining, locale)], ['packsReserved', qty(rep.packs.reserved, locale)], ['packsExpired', qty(rep.packs.expired, locale)],
                ['ratedUninvoiced', tzs(rep.money.ratedUninvoicedTzs, locale)], ['held', tzs(rep.money.heldTzs, locale)], ['invoiced', tzs(rep.money.invoicedTzs, locale)], ['collected', tzs(rep.money.collectedTzs, locale)],
                ['providerCost', rep.providerCostTzs == null ? tc('usg.unknown') : tzs(rep.providerCostTzs, locale)], ['estimatedMargin', rep.estimatedMarginTzs == null ? tc('usg.unknown') : tzs(rep.estimatedMarginTzs, locale)],
              ] as const).map(([k, v]) => (
                <div key={k} className="rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3" data-testid={`usg-fig-${k}`}>
                  <dt className={muted}>{tc(`usg.fig.${k}`)}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd>
                  <p className={muted}>{rep.definitions[k] ?? ''}</p>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Loadable>
      <p className={muted}>{tc('usg.models', { built: registry.ratingModels.built.join(', '), designed: registry.ratingModels.designed.join(', ') })}</p>
    </section>
  );
}

function MetersSection({ registry, onDone, onError }: { registry: Registry; onDone: (m: string) => void; onError: (m: string) => void }) {
  const { token, tc, can } = useRev();
  const [form, setForm] = useState<null | { key: string; name: string; partnerTypes: string[]; unit: string; sourceSystem: string; sourceEventType: string }>(null);
  const save = async () => { try { await usageApi.createMeter(token!, form!); setForm(null); onDone(tc('usg.meter.created')); } catch (err) { onError(why(tc, err)); } };
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className={title}>{tc('usg.section.meters')}</h3>
        {can.configure && <Button size="sm" onClick={() => setForm({ key: '', name: '', partnerTypes: ['gym'], unit: '', sourceSystem: '', sourceEventType: '' })} data-testid="usg-meter-new"><Plus className="h-4 w-4" />{tc('usg.meter.new')}</Button>}
      </div>
      <p className={muted}>{tc('usg.meter.note', { sources: registry.essentialSources.join(', ') })}</p>
      <Table tc={tc} testId="usg-meters" empty={tc('usg.none')} rows={registry.meters} columns={[
        { key: 'meter', cell: m => <><span className="font-medium">{m.name}</span><div className={muted}>{m.key} · {m.partnerTypes.map(t => tc(`com.pt.${t}`)).join(', ')} · {m.unit}</div></> },
        { key: 'source', cell: m => <>{m.sourceSystem}<div className={muted}>{m.sourceEventType}</div></> },
        { key: 'status', cell: m => <><ImplBadge status={m.currentVersion?.implementationStatus} tc={tc} /><div className={muted}>{m.currentVersion ? tc(`usg.completion.${m.currentVersion.completionRule}`) : tc('usg.noVersion')}</div></> },
        { key: 'billable', cell: m => <Badge tone={m.billable ? 'warning' : 'gray'}>{tc(m.billable ? 'usg.billable' : 'usg.notBillable')}</Badge> },
        { key: 'rate', right: true, cell: m => { const r = m.rates.find(x => x.inForce); return r ? `TZS ${r.unitPriceTzs}` : <span className={muted}>{tc('usg.noRate')}</span>; } },
      ]} />
      {form && (
        <Dialog open onClose={() => setForm(null)} title={tc('usg.meter.new')} size="lg" testId="usg-meter-dialog">
          <div className="space-y-3">
            <Field label={tc('usg.f.key')} hint={tc('usg.f.keyHint')} required><Input value={form.key} onChange={e => setForm({ ...form, key: e.target.value })} data-testid="usg-meter-key" /></Field>
            <Field label={tc('usg.f.name')} required><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="usg-meter-name" /></Field>
            <Field label={tc('rev.filter.partnerType')}><Select value={form.partnerTypes[0]} onChange={e => setForm({ ...form, partnerTypes: [e.target.value] })}>{['gym', 'trainer', 'vendor'].map(t => <option key={t} value={t}>{tc(`com.pt.${t}`)}</option>)}</Select></Field>
            <Field label={tc('usg.f.unit')} required><Input value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} data-testid="usg-meter-unit" /></Field>
            <Field label={tc('usg.f.sourceSystem')} required><Input value={form.sourceSystem} onChange={e => setForm({ ...form, sourceSystem: e.target.value })} data-testid="usg-meter-source" /></Field>
            <Field label={tc('usg.f.sourceEvent')} required><Input value={form.sourceEventType} onChange={e => setForm({ ...form, sourceEventType: e.target.value })} data-testid="usg-meter-event" /></Field>
          </div>
          <DialogFooter><Button variant="secondary" onClick={() => setForm(null)}>{tc('com.cancel')}</Button><Button onClick={() => void save()} data-testid="usg-meter-save">{tc('com.save')}</Button></DialogFooter>
        </Dialog>
      )}
    </section>
  );
}

function VersionsSection({ registry, onDone }: { registry: Registry; onDone: (m: string) => void }) {
  const { token, tc, can, locale } = useRev();
  const [meterId, setMeterId] = useState(registry.meters[0]?.id ?? '');
  const [draft, setDraft] = useState<null | { implementationStatus: string; completionRule: string; reconciliationPolicy: string; billable: boolean; quantityPrecision: number }>(null);
  const [publish, setPublish] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const meter = registry.meters.find(m => m.id === meterId);
  const saveDraft = async () => { try { setErr(null); await usageApi.saveDraft(token!, meterId, draft!); setDraft(null); onDone(tc('usg.version.saved')); } catch (e) { setErr(why(tc, e)); } };
  return (
    <section className="space-y-3">
      <MeterSelect registry={registry} value={meterId} onChange={setMeterId} />
      {err && <Alert tone="error"><span data-testid="usg-version-error">{err}</span></Alert>}
      {meter && <>
        <div className="flex justify-end">{can.configure && <Button size="sm" onClick={() => setDraft({ implementationStatus: meter.currentVersion?.implementationStatus ?? 'implemented', completionRule: meter.currentVersion?.completionRule ?? 'completed', reconciliationPolicy: meter.currentVersion?.reconciliationPolicy ?? 'internal_record', billable: false, quantityPrecision: 0 })} data-testid="usg-version-new"><Plus className="h-4 w-4" />{tc('usg.version.new')}</Button>}</div>
        <Table tc={tc} testId="usg-versions" empty={tc('usg.none')} rows={meter.versions} columns={[
          { key: 'version', cell: v => <>v{v.version} <State value={v.status} tc={tc} />{v.inForce && <Badge tone="success">{tc('usg.inForce')}</Badge>}</> },
          { key: 'status', cell: v => <><ImplBadge status={v.implementationStatus} tc={tc} /><div className={muted}>{tc(`usg.completion.${v.completionRule}`)} · {tc(`usg.recon.${v.reconciliationPolicy}`)}</div></> },
          { key: 'billable', cell: v => tc(v.billable ? 'usg.billable' : 'usg.notBillable') },
          { key: 'from', cell: v => `${day(v.effectiveFrom, locale)}${v.effectiveTo ? ` – ${day(v.effectiveTo, locale)}` : ''}` },
          { key: '_a', right: true, cell: v => can.configure && v.status === 'draft' && <Button size="sm" onClick={() => setPublish(v.id)} data-testid={`usg-version-publish-${v.id}`}>{tc('usg.version.publish')}</Button> },
        ]} />
      </>}
      {draft && (
        <Dialog open onClose={() => setDraft(null)} title={tc('usg.version.new')} size="lg" testId="usg-version-dialog">
          <div className="space-y-3">
            <Field label={tc('usg.f.impl')}><Select value={draft.implementationStatus} onChange={e => setDraft({ ...draft, implementationStatus: e.target.value })} data-testid="usg-version-impl">{['implemented', 'synthetic', 'unreliable', 'planned'].map(s => <option key={s} value={s}>{tc(`usg.impl.${s}`)}</option>)}</Select></Field>
            <Field label={tc('usg.f.completion')}><Select value={draft.completionRule} onChange={e => setDraft({ ...draft, completionRule: e.target.value })}>{['accepted', 'delivered', 'completed'].map(s => <option key={s} value={s}>{tc(`usg.completion.${s}`)}</option>)}</Select></Field>
            <Field label={tc('usg.f.reconPolicy')}><Select value={draft.reconciliationPolicy} onChange={e => setDraft({ ...draft, reconciliationPolicy: e.target.value })}>{['provider_confirmation', 'internal_record', 'none'].map(s => <option key={s} value={s}>{tc(`usg.recon.${s}`)}</option>)}</Select></Field>
            <Field label={tc('usg.f.precision')}><Select value={String(draft.quantityPrecision)} onChange={e => setDraft({ ...draft, quantityPrecision: Number(e.target.value) })}>{[0, 1, 2, 3].map(s => <option key={s} value={s}>{s}</option>)}</Select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.billable} onChange={e => setDraft({ ...draft, billable: e.target.checked })} data-testid="usg-version-billable" />{tc('usg.f.billable')}</label>
            <p className={muted}>{tc('usg.f.billableHint')}</p>
          </div>
          <DialogFooter><Button variant="secondary" onClick={() => setDraft(null)}>{tc('com.cancel')}</Button><Button onClick={() => void saveDraft()} data-testid="usg-version-save">{tc('com.save')}</Button></DialogFooter>
        </Dialog>
      )}
      {publish && <FinanceDialog title={tc('usg.version.publish')} kind="usage_meter_version_publish" payload={() => ({ versionId: publish })} onClose={() => setPublish(null)} onSent={() => { setPublish(null); onDone(tc('rev.sent')); }} />}
    </section>
  );
}

function MeterSelect({ registry, value, onChange, all = false, testId = 'usg-meter-select' }: { registry: Registry; value: string; onChange: (v: string) => void; all?: boolean; testId?: string }) {
  const { tc } = useRev();
  return <Field label={tc('usg.col.meter')}><Select value={value} onChange={e => onChange(e.target.value)} data-testid={testId}>{all && <option value="">{tc('rev.all')}</option>}{registry.meters.map(m => <option key={m.id} value={m.id}>{m.name} ({m.key})</option>)}</Select></Field>;
}

function RatesSection({ registry, onDone }: { registry: Registry; onDone: (m: string) => void }) {
  const { tc, can, locale } = useRev();
  const [meterId, setMeterId] = useState(registry.meters.find(m => m.billable)?.id ?? registry.meters[0]?.id ?? '');
  const [price, setPrice] = useState<string | null>(null);
  const meter = registry.meters.find(m => m.id === meterId);
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.rate.note')}</p>
      <MeterSelect registry={registry} value={meterId} onChange={setMeterId} />
      {meter && <Table tc={tc} testId="usg-rates" empty={tc('usg.noRate')} rows={meter.rates} columns={[
        { key: 'version', cell: r => <>v{r.version}{r.inForce && <> <Badge tone="success">{tc('usg.inForce')}</Badge></>}</> },
        { key: 'model', cell: r => tc(`usg.model.${r.model}`) },
        { key: 'price', right: true, cell: r => tzs(r.unitPriceTzs, locale) },
        { key: 'from', cell: r => `${dayTime(r.effectiveFrom, locale)}${r.effectiveTo ? ` – ${dayTime(r.effectiveTo, locale)}` : ''}` },
      ]} />}
      {can.configure && meter && <Button size="sm" onClick={() => setPrice('')} data-testid="usg-rate-new">{tc('usg.rate.set')}</Button>}
      {price !== null && meter && (
        <FinanceDialog title={tc('usg.rate.set')} kind="usage_rate_set" valid={amountOf(price) >= 0 && price !== ''} payload={() => ({ meterId: meter.id, unitPriceTzs: amountOf(price) })} onClose={() => setPrice(null)} onSent={() => { setPrice(null); onDone(tc('rev.sent')); }} note={tc('usg.rate.dialogNote')}>
          <Field label={tc('usg.f.unitPrice')} hint={tc('rev.amountHint')} required><Input inputMode="numeric" value={price} onChange={e => setPrice(e.target.value)} data-testid="usg-rate-price" /></Field>
        </FinanceDialog>
      )}
    </section>
  );
}

function AllowancesSection({ registry, onDone }: { registry: Registry; onDone: (m: string) => void }) {
  const { token, tc, can, locale } = useRev();
  const [meterId, setMeterId] = useState(registry.meters[0]?.id ?? '');
  const [form, setForm] = useState<null | { sourceType: string; sourceId: string; quantity: string; unlimited: boolean; period: string; priority: string }>(null);
  const [end, setEnd] = useState<string | null>(null);
  const meter = registry.meters.find(m => m.id === meterId);
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.allow.note')}</p>
      <MeterSelect registry={registry} value={meterId} onChange={setMeterId} />
      {meter && <Table tc={tc} testId="usg-allowances" empty={tc('usg.allow.none')} rows={meter.allowances} columns={[
        { key: 'source', cell: a => <>{tc(`usg.src.${a.sourceType}`)}<div className={muted}>{a.sourceId}</div></> },
        { key: 'quantity', right: true, cell: a => (a.unlimited ? tc('usg.unlimited') : qty(a.quantity, locale)) },
        { key: 'period', cell: a => tc(`usg.allowPeriod.${a.period}`) },
        { key: 'from', cell: a => `${day(a.effectiveFrom, locale)}${a.effectiveTo ? ` – ${day(a.effectiveTo, locale)}` : ''}` },
        { key: '_a', right: true, cell: a => can.configure && a.status === 'approved' && <Button size="sm" variant="ghost" onClick={() => setEnd(a.id)} data-testid={`usg-allow-end-${a.id}`}>{tc('usg.allow.end')}</Button> },
      ]} />}
      {can.configure && meter && <Button size="sm" onClick={() => setForm({ sourceType: 'plan_version', sourceId: '', quantity: '', unlimited: false, period: 'usage_period', priority: '100' })} data-testid="usg-allow-new">{tc('usg.allow.new')}</Button>}
      {form && meter && (
        <Loadable tc={tc} deps={[token]} load={async () => ({ plans: (await commercialApi.plans(token!).catch(() => ({ plans: [] as Plan[] }))).plans, cohorts: (await commercialApi.cohorts(token!).catch(() => ({ cohorts: [] as Cohort[] }))).cohorts, catalogue: await addOnApi.catalogue(token!).catch(() => ({ addOns: [] } as unknown as Catalogue)) })}>
          {({ plans, cohorts, catalogue }) => {
            const choices = form.sourceType === 'plan_version' ? plans.filter(p => meter.partnerTypes.includes(p.partnerType)).flatMap(p => (p.versions ?? []).filter(v => v.status === 'approved').map(v => ({ id: v.id, label: `${p.name} v${v.version}` })))
              : form.sourceType === 'addon_version' ? catalogue.addOns.flatMap(a => (a.versions ?? []).filter(v => v.status === 'approved').map(v => ({ id: v.id, label: `${a.name} v${v.version}` })))
                : form.sourceType === 'cohort' ? cohorts.map(c => ({ id: c.id, label: c.name })) : [];
            return (
              <FinanceDialog title={tc('usg.allow.new')} kind="usage_allowance_set" valid={Boolean(form.sourceId) && (form.unlimited || amountOf(form.quantity) > 0)}
                payload={() => ({ meterId: meter.id, sourceType: form.sourceType, sourceId: form.sourceId, quantity: form.unlimited ? -1 : amountOf(form.quantity), period: form.period, priority: Number(form.priority) || 100 })}
                onClose={() => setForm(null)} onSent={() => { setForm(null); onDone(tc('rev.sent')); }}>
                <Field label={tc('usg.f.sourceType')}><Select value={form.sourceType} onChange={e => setForm({ ...form, sourceType: e.target.value, sourceId: '' })} data-testid="usg-allow-type">{registry.allowanceSources.map(s => <option key={s} value={s}>{tc(`usg.src.${s}`)}</option>)}</Select></Field>
                {choices.length || !['arrangement', 'account'].includes(form.sourceType)
                  ? <Field label={tc('usg.f.source')}><Select value={form.sourceId} onChange={e => setForm({ ...form, sourceId: e.target.value })} data-testid="usg-allow-source"><option value="">{tc('rev.choose')}</option>{choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
                  : <Field label={tc('usg.f.sourceId')} hint={tc('usg.f.sourceIdHint')}><Input value={form.sourceId} onChange={e => setForm({ ...form, sourceId: e.target.value })} data-testid="usg-allow-source-id" /></Field>}
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.unlimited} onChange={e => setForm({ ...form, unlimited: e.target.checked })} />{tc('usg.unlimited')}</label>
                {!form.unlimited && <Field label={tc('usg.f.quantity')} required><Input inputMode="numeric" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} data-testid="usg-allow-qty" /></Field>}
                <Field label={tc('usg.col.period')}><Select value={form.period} onChange={e => setForm({ ...form, period: e.target.value })}>{registry.allowancePeriods.map(s => <option key={s} value={s}>{tc(`usg.allowPeriod.${s}`)}</option>)}</Select></Field>
                <Field label={tc('usg.f.priority')} hint={tc('usg.f.priorityHint')}><Input inputMode="numeric" value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })} /></Field>
              </FinanceDialog>
            );
          }}
        </Loadable>
      )}
      {end && <FinanceDialog title={tc('usg.allow.end')} kind="usage_allowance_end" payload={() => ({ allowanceId: end })} onClose={() => setEnd(null)} onSent={() => { setEnd(null); onDone(tc('rev.sent')); }} />}
    </section>
  );
}

function LedgerSection({ registry, onDone }: { registry: Registry; onDone: (m: string) => void }) {
  const { token, tc, locale, can } = useRev();
  const [f, setF] = useState({ meterId: '', status: '', from: '', to: '' });
  const [dispute, setDispute] = useState<UsageEvent | null>(null);
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.ledger.note')}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MeterSelect registry={registry} value={f.meterId} onChange={v => setF({ ...f, meterId: v })} all testId="usg-ledger-meter" />
        <Field label={tc('rev.col.status')}><Select value={f.status} onChange={e => setF({ ...f, status: e.target.value })} data-testid="usg-ledger-status"><option value="">{tc('rev.all')}</option>{['attempted', 'pending_confirmation', 'verified', 'non_billable'].map(s => <option key={s} value={s}>{tc(`usg.ev.${s}`)}</option>)}</Select></Field>
        <Field label={tc('rev.filter.from')}><Input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
        <Field label={tc('rev.filter.to')}><Input type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
      </div>
      <Loadable tc={tc} testId="usg-ledger" deps={[token, JSON.stringify(f)]} load={() => usageApi.ledger(token!, { ...f, limit: '200' })}>
        {data => <Table tc={tc} testId="usg-ledger-table" empty={tc('usg.none')} rows={data.rows} columns={[
          { key: 'partner', cell: e => partnerCell(e.partner, tc) },
          { key: 'meter', cell: e => <>{meterName(registry, e.meterId)}<div className={muted}>{e.sourceSystem} · {e.sourceEventId}</div></> },
          { key: 'quantity', right: true, cell: e => `${qty(e.quantity, locale)} ${e.unit}` },
          { key: 'date', cell: e => <>{dayTime(e.occurredAt, locale)}{e.late && <div><Badge tone="warning">{tc('usg.late', { month: e.belongsToMonth ?? '' })}</Badge></div>}</> },
          { key: 'stage', cell: e => <><Badge tone={e.stage === 'non_billable' ? 'gray' : e.stage === 'disputed' ? 'warning' : 'info'}>{tc(`usg.stage.${e.stage}`)}</Badge>{e.nonBillableReason && <div className={muted}>{e.nonBillableReason}</div>}</> },
          { key: 'funding', cell: e => e.allocations.map(a => <div key={a.id} className="text-xs">{tc(`usg.fund.${a.funding}`)} {qty(a.quantity, locale)}</div>) },
          { key: 'amount', right: true, cell: e => (e.ratings.length ? e.ratings.map(r => <div key={r.id}>{tzs(r.amountTzs, locale)} <span className={muted}>{tc(`usg.rating.${r.status}`)}</span></div>) : '—') },
          { key: '_a', right: true, cell: e => can.operate && e.status === 'verified' && !e.correctsEventId && <Button size="sm" variant="ghost" onClick={() => setDispute(e)} data-testid={`usg-dispute-${e.id}`}>{tc('usg.dispute.raise')}</Button> },
        ]} />}
      </Loadable>
      {dispute && <DisputeDialog event={dispute} onClose={() => setDispute(null)} onDone={() => { setDispute(null); onDone(tc('usg.dispute.raised')); }} />}
    </section>
  );
}

function DisputeDialog({ event, onClose, onDone }: { event: UsageEvent; onClose: () => void; onDone: () => void }) {
  const { token, tc } = useRev();
  const [reason, setReason] = useState('not_sent');
  const [qtyText, setQty] = useState(String(event.quantity));
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const send = async () => { try { await usageApi.raiseDispute(token!, { eventId: event.id, disputedQty: Number(qtyText), reason, note }); onDone(); } catch (e) { setErr(why(tc, e)); } };
  return (
    <Dialog open onClose={onClose} title={tc('usg.dispute.raise')} testId="usg-dispute-dialog">
      <div className="space-y-3">
        {err && <Alert tone="error">{err}</Alert>}
        <p className={muted}>{tc('usg.dispute.note')}</p>
        <Field label={tc('rev.col.reason')}><Select value={reason} onChange={e => setReason(e.target.value)} data-testid="usg-dispute-reason">{['not_sent', 'not_received', 'duplicate', 'wrong_account', 'wrong_quantity', 'not_authorised', 'other'].map(r => <option key={r} value={r}>{tc(`usg.why.${r}`)}</option>)}</Select></Field>
        <Field label={tc('usg.f.quantity')}><Input inputMode="decimal" value={qtyText} onChange={e => setQty(e.target.value)} data-testid="usg-dispute-qty" /></Field>
        <Field label={tc('usg.f.note')}><Input value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></Field>
      </div>
      <DialogFooter><Button variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button onClick={() => void send()} data-testid="usg-dispute-send">{tc('com.send')}</Button></DialogFooter>
    </Dialog>
  );
}

function PacksSection({ registry }: { registry: Registry }) {
  const { token, tc, locale } = useRev();
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.packs.note')}</p>
      <Loadable tc={tc} testId="usg-packs" deps={[token]} load={() => usageApi.packs(token!, { limit: '200' })}>
        {data => <Table tc={tc} testId="usg-packs-table" empty={tc('usg.packs.none')} rows={data.rows} columns={[
          { key: 'partner', cell: p => partnerCell(p.partner, tc) },
          { key: 'meter', cell: p => p.meterIds.map(id => meterName(registry, id)).join(', ') },
          { key: 'balance', right: true, cell: p => <><span className="font-semibold">{qty(p.remainingQty, locale)}</span><div className={muted}>{tc('usg.packs.detail', { bought: qty(p.purchasedQty + p.complimentaryQty, locale), used: qty(p.consumedQty, locale), held: qty(p.reservedQty, locale), expired: qty(p.expiredQty, locale) })}</div></> },
          { key: 'source', cell: p => tc(`usg.packSource.${p.source}`) },
          { key: 'from', cell: p => `${day(p.activatesAt, locale)}${p.expiresAt ? ` – ${day(p.expiresAt, locale)}` : ''}` },
          { key: 'status', cell: p => <State value={p.status === 'exhausted' ? 'expired' : p.status} tc={tc} /> },
        ]} />}
      </Loadable>
    </section>
  );
}

function SpendingSection({ registry, onDone }: { registry: Registry; onDone: (m: string) => void }) {
  const { tc } = useRev();
  const [form, setForm] = useState<null | 'budget' | 'overage'>(null);
  // BL-49: the partner is picked from the registry, never typed; the server finds (or opens) its billing account.
  const canSearch = useCanSearchPartners();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [v, setV] = useState({ billingAccountId: '', meterId: '', amount: '', exposure: '', expiresAt: '', reference: '' });
  const who = () => (partner ? { subjectType: partner.subjectType, subjectId: partner.subjectId } : { billingAccountId: v.billingAccountId.trim() });
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.spend.note')}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setForm('overage')} data-testid="usg-overage-new">{tc('usg.spend.overage')}</Button>
        <Button size="sm" variant="secondary" onClick={() => setForm('budget')} data-testid="usg-budget-new">{tc('usg.spend.budget')}</Button>
      </div>
      {form && (
        <FinanceDialog title={tc(form === 'overage' ? 'usg.spend.overage' : 'usg.spend.budget')} kind={form === 'overage' ? 'usage_overage_authorize' : 'usage_budget_set'}
          valid={(partner ? true : Boolean(v.billingAccountId.trim())) && amountOf(v.amount) > 0 && (form === 'budget' || (v.reference.trim().length >= 5 && Boolean(v.expiresAt)))}
          payload={() => (form === 'overage'
            ? { ...who(), meterId: v.meterId || null, capTzs: amountOf(v.amount), expiresAt: new Date(`${v.expiresAt}T23:59:59+03:00`).toISOString(), partnerReference: v.reference.trim() }
            : { ...who(), meterId: v.meterId || null, monthlyBudgetTzs: amountOf(v.amount), maxPostpaidExposureTzs: v.exposure ? amountOf(v.exposure) : null })}
          onClose={() => setForm(null)} onSent={() => { setForm(null); onDone(tc('rev.sent')); }} note={tc(form === 'overage' ? 'usg.spend.overageNote' : 'usg.spend.budgetNote')}>
          {canSearch
            ? <Field label={tc('usg.f.partner')} hint={tc('usg.f.partnerHint')} required><div data-testid="usg-spend-partner"><PickedPartner partner={partner} onPick={setPartner} onClear={() => setPartner(null)} tc={tc} /></div></Field>
            : <Field label={tc('usg.f.account')} hint={tc('usg.f.accountHint')} required><Input value={v.billingAccountId} onChange={e => setV({ ...v, billingAccountId: e.target.value })} data-testid="usg-spend-account" /></Field>}
          <MeterSelect registry={registry} value={v.meterId} onChange={m => setV({ ...v, meterId: m })} all testId="usg-spend-meter" />
          <Field label={tc(form === 'overage' ? 'usg.f.cap' : 'usg.f.budget')} hint={tc('rev.amountHint')} required><Input inputMode="numeric" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value })} data-testid="usg-spend-amount" /></Field>
          {form === 'budget' && <Field label={tc('usg.f.exposure')}><Input inputMode="numeric" value={v.exposure} onChange={e => setV({ ...v, exposure: e.target.value })} /></Field>}
          {form === 'overage' && <>
            <Field label={tc('usg.f.expires')} required><Input type="date" value={v.expiresAt} onChange={e => setV({ ...v, expiresAt: e.target.value })} data-testid="usg-spend-expires" /></Field>
            <Field label={tc('usg.f.partnerRef')} hint={tc('usg.f.partnerRefHint')} required><Input value={v.reference} onChange={e => setV({ ...v, reference: e.target.value })} data-testid="usg-spend-ref" /></Field>
          </>}
        </FinanceDialog>
      )}
    </section>
  );
}

function PeriodsSection({ onDone, onError, tick }: { onDone: (m: string) => void; onError: (m: string) => void; tick: number }) {
  const { token, tc, can, locale } = useRev();
  const act = async (work: () => Promise<unknown>, m: string) => { try { await work(); onDone(m); } catch (e) { onError(why(tc, e)); } };
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.period.note')}</p>
      <Loadable tc={tc} testId="usg-periods" deps={[token, tick]} load={() => usageApi.periods(token!, { limit: '200' })}>
        {data => <Table tc={tc} testId="usg-periods-table" empty={tc('usg.none')} rows={data.rows} columns={[
          { key: 'partner', cell: p => partnerCell(p.partner, tc) },
          { key: 'period', cell: p => <>{p.month}<div className={muted}>{tc('usg.period.window', { date: day(p.closesAt, locale) })}</div></> },
          { key: 'status', cell: p => <Badge tone={p.status === 'closed' ? 'gray' : p.status === 'review' ? 'warning' : 'info'}>{tc(`usg.periodState.${p.status}`)}</Badge> },
          { key: 'summary', cell: p => (p.closeSummary ? tc('usg.period.summary', { charges: p.closeSummary.charges.length, held: p.closeSummary.heldRatings }) : '—') },
          { key: '_a', right: true, cell: p => can.operate && p.status !== 'closed' && <span className="flex justify-end gap-2">
            {p.status === 'open' && <Button size="sm" variant="ghost" onClick={() => void act(() => usageApi.reviewPeriod(token!, p.id), tc('usg.period.reviewed'))} data-testid={`usg-period-review-${p.id}`}>{tc('usg.period.review')}</Button>}
            <Button size="sm" onClick={() => void act(() => usageApi.closePeriod(token!, p.id), tc('usg.period.closed'))} data-testid={`usg-period-close-${p.id}`}>{tc('usg.period.close')}</Button>
          </span> },
        ]} />}
      </Loadable>
    </section>
  );
}

function PreviewSection({ registry }: { registry: Registry }) {
  const { token, tc, locale } = useRev();
  const canSearch = useCanSearchPartners();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [account, setAccount] = useState('');
  const [v, setV] = useState({ meterKey: registry.meters[0]?.key ?? '', quantity: '1' });
  const [out, setOut] = useState<Preview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => { try { setErr(null); setOut(await usageApi.preview(token!, partner ? { ...v, subjectType: partner.subjectType, subjectId: partner.subjectId } : { ...v, billingAccountId: account.trim() })); } catch (e) { setOut(null); setErr(why(tc, e)); } };
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.preview.note')}</p>
      {canSearch
        ? <Field label={tc('usg.f.partner')} hint={tc('usg.f.partnerHint')}><div data-testid="usg-preview-partner"><PickedPartner partner={partner} onPick={setPartner} onClear={() => setPartner(null)} tc={tc} /></div></Field>
        : <Field label={tc('usg.f.account')} hint={tc('usg.f.accountHint')}><Input value={account} onChange={e => setAccount(e.target.value)} data-testid="usg-preview-account" /></Field>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tc('usg.col.meter')}><Select value={v.meterKey} onChange={e => setV({ ...v, meterKey: e.target.value })} data-testid="usg-preview-meter">{registry.meters.map(m => <option key={m.key} value={m.key}>{m.name}</option>)}</Select></Field>
        <Field label={tc('usg.f.quantity')}><Input inputMode="decimal" value={v.quantity} onChange={e => setV({ ...v, quantity: e.target.value })} data-testid="usg-preview-qty" /></Field>
      </div>
      <Button size="sm" disabled={!partner && !account.trim()} onClick={() => void run()} data-testid="usg-preview-run">{tc('usg.preview.run')}</Button>
      {err && <Alert tone="error"><span data-testid="usg-preview-error">{err}</span></Alert>}
      {out && (
        <div className="space-y-2" data-testid="usg-preview-result">
          <Alert tone={out.verdict === 'within_budget' ? 'success' : 'warning'}><span data-testid="usg-preview-verdict">{tc(`usg.verdict.${out.verdict}`)}</span></Alert>
          <ul className="text-sm">{out.allocation.map((a, i) => <li key={i}>{tc(`usg.fund.${a.funding}`)}: {qty(a.quantity, locale)}</li>)}</ul>
          <p className="text-sm">{tc('usg.preview.charge', { net: tzs(out.charge.netTzs, locale), units: qty(out.charge.overageQty, locale) })}</p>
          {out.unlimitedBecause && <p className={muted}>{tc('usg.preview.freeUnlimited')}</p>}
        </div>
      )}
    </section>
  );
}

function ReconciliationSection({ registry, onDone, onError, tick }: { registry: Registry; onDone: (m: string) => void; onError: (m: string) => void; tick: number }) {
  const { token, tc, can, locale } = useRev();
  const [resolve, setResolve] = useState<string | null>(null);
  const [text, setText] = useState('');
  const runIt = async () => { try { const r = await usageApi.reconcile(token!); onDone(tc('usg.recon.ran', { count: Object.values(r.found).reduce((s, n) => s + n, 0) })); } catch (e) { onError(why(tc, e)); } };
  const close = async () => { try { await usageApi.resolveException(token!, resolve!, text); setResolve(null); setText(''); onDone(tc('usg.recon.resolved')); } catch (e) { onError(why(tc, e)); } };
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className={muted}>{tc('usg.recon.note')}</p>{can.operate && <Button size="sm" onClick={() => void runIt()} data-testid="usg-recon-run">{tc('usg.recon.run')}</Button>}</div>
      <Loadable tc={tc} testId="usg-exceptions" deps={[token, tick]} load={() => usageApi.exceptions(token!, { limit: '200' })}>
        {data => <>
          <div className="flex flex-wrap gap-2" data-testid="usg-recon-counts">{Object.entries(data.open).map(([k, n]) => <Badge key={k} tone="warning">{tc(`usg.x.${k}`)}: {n}</Badge>)}</div>
          <Table tc={tc} testId="usg-exceptions-table" empty={tc('usg.recon.empty')} rows={data.rows} columns={[
            { key: 'kind', cell: x => <>{tc(`usg.x.${x.kind}`)}<div className={muted}>{x.sourceRef ?? x.eventId ?? ''}</div></> },
            { key: 'partner', cell: x => partnerCell(x.partner, tc) },
            { key: 'meter', cell: x => meterName(registry, x.meterId) },
            { key: 'date', cell: x => dayTime(x.detectedAt, locale) },
            { key: '_a', right: true, cell: x => can.operate && x.status === 'open' && <Button size="sm" variant="ghost" onClick={() => setResolve(x.id)} data-testid={`usg-x-resolve-${x.id}`}>{tc('usg.recon.resolve')}</Button> },
          ]} />
        </>}
      </Loadable>
      {resolve && (
        <Dialog open onClose={() => setResolve(null)} title={tc('usg.recon.resolve')} testId="usg-x-dialog">
          <p className={muted}>{tc('usg.recon.resolveNote')}</p>
          <Field label={tc('com.reason')} required><Input value={text} onChange={e => setText(e.target.value)} data-testid="usg-x-text" /></Field>
          <DialogFooter><Button variant="secondary" onClick={() => setResolve(null)}>{tc('com.cancel')}</Button><Button disabled={text.trim().length < 5} onClick={() => void close()} data-testid="usg-x-save">{tc('com.save')}</Button></DialogFooter>
        </Dialog>
      )}
    </section>
  );
}

function DisputesSection({ onDone }: { onDone: (m: string) => void }) {
  const { token, tc, can, locale } = useRev();
  const [status, setStatus] = useState('open');
  const [decide, setDecide] = useState<null | { id: string; outcome: 'accept' | 'reject'; qty: string }>(null);
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.dispute.listNote')}</p>
      <Field label={tc('rev.col.status')}><Select value={status} onChange={e => setStatus(e.target.value)} data-testid="usg-dispute-status">{['open', 'resolved', 'all'].map(s => <option key={s} value={s}>{tc(`usg.disputeFilter.${s}`)}</option>)}</Select></Field>
      <Loadable tc={tc} testId="usg-disputes" deps={[token, status]} load={() => usageApi.disputes(token!, { status, limit: '200' })}>
        {data => <Table tc={tc} testId="usg-disputes-table" empty={tc('usg.dispute.none')} rows={data.rows} columns={[
          { key: 'partner', cell: d => partnerCell(d.partner, tc) },
          { key: 'reason', cell: d => <>{tc(`usg.why.${d.reason}`)}{d.note && <div className={muted}>{d.note}</div>}</> },
          { key: 'quantity', right: true, cell: d => qty(d.disputedQty, locale) },
          { key: 'status', cell: d => <Badge tone={d.status === 'accepted' ? 'success' : d.status === 'rejected' ? 'gray' : 'warning'}>{tc(`usg.disputeState.${d.status}`)}</Badge> },
          { key: 'date', cell: d => dayTime(d.createdAt, locale) },
          { key: '_a', right: true, cell: d => can.adjust && (d.status === 'open' || d.status === 'under_review') && <span className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setDecide({ id: d.id, outcome: 'accept', qty: String(d.disputedQty) })} data-testid={`usg-dispute-accept-${d.id}`}>{tc('usg.dispute.accept')}</Button>
            <Button size="sm" variant="ghost" onClick={() => setDecide({ id: d.id, outcome: 'reject', qty: '0' })} data-testid={`usg-dispute-reject-${d.id}`}>{tc('usg.dispute.reject')}</Button>
          </span> },
        ]} />}
      </Loadable>
      {decide && (
        <FinanceDialog title={tc(decide.outcome === 'accept' ? 'usg.dispute.accept' : 'usg.dispute.reject')} kind="usage_correction" payload={() => ({ disputeId: decide.id, outcome: decide.outcome, ...(decide.outcome === 'accept' ? { correctedQty: Number(decide.qty) } : {}) })}
          onClose={() => setDecide(null)} onSent={() => { setDecide(null); onDone(tc('rev.sent')); }} note={tc('usg.dispute.decideNote')}>
          {decide.outcome === 'accept' && <Field label={tc('usg.f.quantity')}><Input inputMode="decimal" value={decide.qty} onChange={e => setDecide({ ...decide, qty: e.target.value })} data-testid="usg-dispute-correct-qty" /></Field>}
        </FinanceDialog>
      )}
    </section>
  );
}

function ApprovalsSection({ tick }: { tick: number }) {
  const { token, tc, locale } = useRev();
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.approvals.note')}</p>
      <Loadable tc={tc} testId="usg-approvals" deps={[token, tick]} load={() => billingApi.requests(token!, { limit: '200' })}>
        {data => <Table tc={tc} testId="usg-approvals-table" empty={tc('usg.none')} rows={data.rows.filter(r => USAGE_KINDS.includes(r.kind))} columns={[
          { key: 'kind', cell: r => tc(`rev.kind.${r.kind}`) },
          { key: 'reason', cell: r => r.reason },
          { key: 'status', cell: r => <State value={r.status} tc={tc} /> },
          { key: 'date', cell: r => dayTime(r.requestedAt, locale) },
        ]} />}
      </Loadable>
    </section>
  );
}

function AuditSection() {
  const { token, tc, locale } = useRev();
  return (
    <section className="space-y-3">
      <p className={muted}>{tc('usg.audit.note')}</p>
      <Loadable tc={tc} testId="usg-audit" deps={[token]} load={() => billingApi.events(token!, { limit: '200' })}>
        {data => <Table tc={tc} testId="usg-audit-table" empty={tc('usg.none')} rows={data.rows.filter(e => e.kind.startsWith('usage_') || (e.refType ?? '').startsWith('usage_'))} columns={[
          { key: 'date', cell: e => dayTime(e.at, locale) },
          { key: 'event', cell: e => tc(`usg.evkind.${e.kind}`) === `usg.evkind.${e.kind}` ? e.kind : tc(`usg.evkind.${e.kind}`) },
          { key: 'record', cell: e => <span className={muted}>{e.refType} {e.refId}</span> },
        ]} />}
      </Loadable>
    </section>
  );
}

