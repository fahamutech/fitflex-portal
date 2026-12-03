'use client';
// Add-on Management Centre (P4b.1) → the tools around the catalogue: product families, the entitlement and pricing
// simulator, revenue and adoption reporting, and add-on history. EVERYTHING HERE IS TEST DATA. The simulator writes
// nothing and creates no obligation; the report never mixes invoiced with collected, nor either with shadow estimates.
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { commercialApi, Cohort, Feature, PartnerRow, Plan } from '@/lib/partner-commercial';
import { addOnApi, AddOn, AddOnReport, Catalogue, Family, Simulation } from '@/lib/partner-addons';
import { Alert, Badge, Button, Card, CardContent, Field, Input, Select, Stat } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { day, dayTime, Loadable, PartnerPicker, row, tableHead, td, th, tzs, Tc } from './common';
import { amountOf, muted, PickedPartner, Table, title, useRev, why } from './sections-revenue';

const PERIODS = ['monthly', 'quarterly', 'annual'] as const;
const value = (v: boolean | number | null | undefined, tc: Tc) => (v === null || v === undefined ? '—' : v === true ? tc('ado.sim.on') : v === false ? tc('ado.sim.offValue') : v === -1 ? tc('ado.sim.unlimited') : String(v));
const sourceText = (s: { source: string } | null, tc: Tc) => (s ? (tc(`ado.src.${s.source}`) === `ado.src.${s.source}` ? s.source : tc(`ado.src.${s.source}`)) : '—');

/** Families are classifications an administrator manages (Promote, Intelligence, Teams…). They are not products. */
export function FamiliesDialog({ families, onClose, onChanged }: { families: Family[]; onClose: () => void; onChanged: () => void }) {
  const { token, tc, can } = useRev();
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (body: Record<string, unknown>) => { setBusy(true); setError(null); try { await addOnApi.saveFamily(token!, body); setKey(''); setName(''); onChanged(); } catch (err) { setError(why(tc, err)); } finally { setBusy(false); } };
  return (
    <Dialog open onClose={onClose} title={tc('ado.fam.title')} size="lg" testId="ado-families-dialog">
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('ado.fam.note')}</p>
        <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="ado-families-list">
          {families.length === 0 && <li className="py-2 text-sm text-[var(--color-fg-tertiary)]">{tc('ado.fam.empty')}</li>}
          {families.map(f => (
            <li key={f.key} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span><span className="font-medium">{f.name}</span> <span className={muted}>{f.key}</span> {f.status === 'retired' && <Badge tone="gray">{tc('rev.state.retired')}</Badge>}</span>
              {can.configure && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ key: f.key, name: f.name, status: f.status === 'active' ? 'retired' : 'active' })}>{tc(f.status === 'active' ? 'ado.retire' : 'ado.fam.restore')}</Button>}
            </li>
          ))}
        </ul>
        {can.configure && (
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void save({ key: key.trim(), name: name.trim() }); }}>
            <Field label={tc('ado.f.name')} required><Input value={name} maxLength={80} onChange={e => setName(e.target.value)} data-testid="ado-family-name" /></Field>
            <Field label={tc('ado.f.key')} required><Input value={key} maxLength={40} onChange={e => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} data-testid="ado-family-key" /></Field>
            <Button type="submit" loading={busy} disabled={key.trim().length < 2 || !name.trim()} data-testid="ado-family-save"><Plus className="h-4 w-4" />{tc('ado.fam.add')}</Button>
          </form>
        )}
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.close')}</Button></DialogFooter>
      </div>
    </Dialog>
  );
}

export type RuleRow = { kind: string; refId: string; value: string; effect: 'allow' | 'deny' };
export type DependencyRow = { kind: 'requires' | 'incompatible'; otherAddOnId: string };
/**
 * Who may hold a version, and what it needs or excludes. Every reference is picked from the registry, the plans,
 * the cohorts, the partners or the catalogue: nobody types a key.
 */
export function RulesEditor({ addOn, catalogue, features, plans, cohorts, rules, setRules, dependencies, setDependencies }: {
  addOn: AddOn; catalogue: Catalogue; features: Feature[]; plans: Plan[]; cohorts: Cohort[];
  rules: RuleRow[]; setRules: (r: RuleRow[]) => void; dependencies: DependencyRow[]; setDependencies: (d: DependencyRow[]) => void;
}) {
  const { tc } = useRev();
  const [picking, setPicking] = useState<number | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const kinds = catalogue.allowed.eligibilityKinds;
  const patch = (i: number, p: Partial<RuleRow>) => setRules(rules.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const forType = <T extends { partnerTypes?: string[]; partnerType?: string }>(list: T[]) => list.filter(x => (x.partnerTypes ? addOn.partnerTypes.every(t => x.partnerTypes!.includes(t)) : addOn.partnerTypes.includes(x.partnerType as never)));
  const others = catalogue.addOns.filter(a => a.id !== addOn.id && a.partnerTypes.some(t => addOn.partnerTypes.includes(t)));
  return (
    <div className="space-y-4" data-testid="ado-rules">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3"><h4 className="text-sm font-semibold">{tc('ado.rules.eligibility')}</h4><Button type="button" size="sm" variant="ghost" onClick={() => setRules([...rules, { kind: 'min_plan_rank', refId: '', value: '', effect: 'allow' }])} data-testid="ado-rule-add"><Plus className="h-4 w-4" />{tc('ado.rules.add')}</Button></div>
        {rules.length === 0 && <p className={muted}>{tc('ado.rules.none')}</p>}
        {rules.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto] sm:items-end" data-testid={`ado-rule-${i}`}>
            <Field label={tc('ado.rules.kind')}><Select value={r.kind} onChange={e => patch(i, { kind: e.target.value, refId: '', value: '', ...(e.target.value === 'requires_feature' ? { effect: 'allow' } : {}) })} data-testid={`ado-rule-kind-${i}`}>{kinds.map(k => <option key={k} value={k}>{tc(`ado.rules.k.${k}`)}</option>)}</Select></Field>
            {r.kind === 'plan' && <Field label={tc('rev.col.plan')}><Select value={r.refId} onChange={e => patch(i, { refId: e.target.value })} data-testid={`ado-rule-ref-${i}`}><option value="">{tc('rev.choose')}</option>{forType(plans).filter(p => p.status === 'active').map(p => <option key={p.id} value={p.id}>{p.name} ({p.key})</option>)}</Select></Field>}
            {r.kind === 'cohort' && <Field label={tc('com.arr.field.cohort')}><Select value={r.refId} onChange={e => patch(i, { refId: e.target.value })} data-testid={`ado-rule-ref-${i}`}><option value="">{tc('rev.choose')}</option>{cohorts.filter(c => c.status === 'active').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
            {r.kind === 'requires_feature' && <Field label={tc('ado.f.feature')}><Select value={r.refId} onChange={e => patch(i, { refId: e.target.value })} data-testid={`ado-rule-ref-${i}`}><option value="">{tc('rev.choose')}</option>{forType(features).filter(f => f.status === 'active' && f.entitlementType === 'boolean').map(f => <option key={f.key} value={f.key}>{f.nameEn}</option>)}</Select></Field>}
            {(r.kind === 'min_plan_rank' || r.kind === 'max_plan_rank') && <Field label={tc('ado.rules.rank')} hint={tc('ado.rules.rankHint')}><Input inputMode="numeric" value={r.value} onChange={e => patch(i, { value: e.target.value.replace(/\D/g, '') })} data-testid={`ado-rule-value-${i}`} /></Field>}
            {r.kind === 'account' && (
              <Field label={tc('rev.col.partner')}>
                {r.refId ? <p className="flex items-center justify-between gap-2 text-sm"><span data-testid={`ado-rule-partner-${i}`}>{names[r.refId] ?? r.refId}</span><Button type="button" size="sm" variant="ghost" onClick={() => patch(i, { refId: '' })}>{tc('rev.change')}</Button></p>
                  : <Button type="button" size="sm" variant="secondary" onClick={() => setPicking(i)} data-testid={`ado-rule-pick-${i}`}>{tc('ado.rules.pickPartner')}</Button>}
              </Field>
            )}
            <Field label={tc('ado.rules.effect')}><Select value={r.effect} disabled={r.kind === 'requires_feature'} onChange={e => patch(i, { effect: e.target.value as 'allow' | 'deny' })} data-testid={`ado-rule-effect-${i}`}><option value="allow">{tc('ado.rules.allow')}</option><option value="deny">{tc('ado.rules.deny')}</option></Select></Field>
            <Button type="button" size="sm" variant="ghost" aria-label={tc('ado.rules.remove')} onClick={() => setRules(rules.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3"><h4 className="text-sm font-semibold">{tc('ado.rules.dependencies')}</h4><Button type="button" size="sm" variant="ghost" disabled={!others.length} onClick={() => setDependencies([...dependencies, { kind: 'requires', otherAddOnId: '' }])} data-testid="ado-dep-add"><Plus className="h-4 w-4" />{tc('ado.rules.add')}</Button></div>
        {dependencies.length === 0 && <p className={muted}>{tc('ado.rules.noDeps')}</p>}
        {dependencies.map((d, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
            <Field label={tc('ado.rules.kind')}><Select value={d.kind} onChange={e => setDependencies(dependencies.map((x, n) => (n === i ? { ...x, kind: e.target.value as DependencyRow['kind'] } : x)))} data-testid={`ado-dep-kind-${i}`}><option value="requires">{tc('ado.rules.requires')}</option><option value="incompatible">{tc('ado.rules.incompatible')}</option></Select></Field>
            <Field label={tc('rev.col.addon')}><Select value={d.otherAddOnId} onChange={e => setDependencies(dependencies.map((x, n) => (n === i ? { ...x, otherAddOnId: e.target.value } : x)))} data-testid={`ado-dep-ref-${i}`}><option value="">{tc('rev.choose')}</option>{others.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
            <Button type="button" size="sm" variant="ghost" aria-label={tc('ado.rules.remove')} onClick={() => setDependencies(dependencies.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
      </div>
      {picking !== null && (
        <Dialog open onClose={() => setPicking(null)} title={tc('ado.rules.pickPartner')} testId="ado-rule-partner-dialog">
          <PartnerPicker autoSearch partnerType={addOn.partnerTypes.length === 1 ? addOn.partnerTypes[0] : undefined} onPick={(p) => { void pickAccount(p); }} />
        </Dialog>
      )}
    </div>
  );
  // A rule for one partner is stored against their billing account, which the available-add-ons call makes sure exists.
  async function pickAccount(p: PartnerRow) {
    const i = picking;
    setPicking(null);
    if (i === null) return;
    patch(i, { refId: `${p.subjectType}:${p.subjectId}` });
    setNames(n => ({ ...n, [`${p.subjectType}:${p.subjectId}`]: p.name }));
  }
}

/** Entitlements and price of a proposed basket for one partner. Nothing is written and nothing is owed. */
export function SimulatorView({ catalogue, features }: { catalogue: Catalogue; features: Feature[] }) {
  const { token, tc, locale } = useRev();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [planVersionId, setPlanVersionId] = useState('');
  const [period, setPeriod] = useState('monthly');
  const [at, setAt] = useState('');
  const [items, setItems] = useState<{ addOnVersionId: string; quantity: string }[]>([]);
  const [result, setResult] = useState<Simulation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (p: PartnerRow) => { setPartner(p); setResult(null); setItems([]); setPlanVersionId(''); if (!plans) { try { setPlans((await commercialApi.plans(token!)).plans); } catch { setPlans([]); } } };
  const sellable = catalogue.addOns.filter(a => partner && a.partnerTypes.includes(partner.partnerType)).flatMap(a => (a.versions ?? []).filter(v => v.inForce).map(v => ({ a, v })));
  const planChoices = (plans ?? []).filter(p => partner && p.partnerType === partner.partnerType && p.status === 'active').flatMap(p => p.versions.filter(v => v.status !== 'retired').map(v => ({ id: v.id, label: `${p.name} v${v.version}${v.status === 'draft' ? ` (${tc('rev.state.draft')})` : ''}` })));
  const run = async () => {
    if (!partner) return;
    setBusy(true); setError(null);
    try {
      setResult(await addOnApi.simulate(token!, {
        subjectType: partner.subjectType, subjectId: partner.subjectId, ...(planVersionId ? { planVersionId } : {}), billingPeriod: period,
        ...(at ? { at: new Date(`${at}T09:00:00+03:00`).toISOString() } : {}), items: items.filter(i => i.addOnVersionId).map(i => ({ addOnVersionId: i.addOnVersionId, quantity: Math.max(1, amountOf(i.quantity)) })),
      }));
    } catch (err) { setError(why(tc, err)); } finally { setBusy(false); }
  };
  const names = new Map(features.map(f => [f.key, f.nameEn]));
  const problems = result?.items.filter(i => !i.ok) ?? [];
  return (
    <div className="space-y-5" data-testid="ado-sim">
      <Alert tone="info"><span data-testid="ado-sim-note">{tc('ado.sim.note')}</span></Alert>
      {error && <Alert tone="error">{error}</Alert>}
      <Card><CardContent className="space-y-4 p-4">
        <PickedPartner partner={partner} onPick={p => void pick(p)} onClear={() => { setPartner(null); setResult(null); }} tc={tc} />
        {partner && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={tc('ado.sim.plan')} hint={tc('ado.sim.planHint')}><Select value={planVersionId} onChange={e => setPlanVersionId(e.target.value)} data-testid="ado-sim-plan"><option value="">{tc('ado.sim.currentPlan')}</option>{planChoices.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Field>
              <Field label={tc('rev.subs.period')}><Select value={period} onChange={e => setPeriod(e.target.value)} data-testid="ado-sim-period">{PERIODS.map(p => <option key={p} value={p}>{tc(`rev.period.${p}`)}</option>)}</Select></Field>
              <Field label={tc('ado.sim.at')} hint={tc('ado.sim.atHint')}><Input type="date" value={at} onChange={e => setAt(e.target.value)} data-testid="ado-sim-at" /></Field>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3"><h4 className="text-sm font-semibold">{tc('ado.sim.basket')}</h4><Button type="button" size="sm" variant="ghost" onClick={() => setItems([...items, { addOnVersionId: '', quantity: '1' }])} data-testid="ado-sim-add"><Plus className="h-4 w-4" />{tc('ado.sim.addItem')}</Button></div>
              {items.length === 0 && <p className={muted}>{tc('ado.sim.basketEmpty')}</p>}
              {items.map((it, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
                  <Field label={tc('rev.col.addon')}><Select value={it.addOnVersionId} onChange={e => setItems(items.map((x, n) => (n === i ? { ...x, addOnVersionId: e.target.value } : x)))} data-testid={`ado-sim-item-${i}`}><option value="">{tc('rev.choose')}</option>{sellable.map(({ a, v }) => <option key={v.id} value={v.id}>{a.name} v{v.version}</option>)}</Select></Field>
                  <Field label={tc('ado.f.quantity')}><Input inputMode="numeric" value={it.quantity} onChange={e => setItems(items.map((x, n) => (n === i ? { ...x, quantity: e.target.value.replace(/\D/g, '') } : x)))} data-testid={`ado-sim-qty-${i}`} /></Field>
                  <Button type="button" size="sm" variant="ghost" aria-label={tc('ado.rules.remove')} onClick={() => setItems(items.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
            <Button onClick={() => void run()} loading={busy} data-testid="ado-sim-run">{tc('ado.sim.run')}</Button>
          </>
        )}
      </CardContent></Card>

      {result && (
        <div className="space-y-5" data-testid="ado-sim-result">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={tc('ado.sim.planNow')} value={result.plan.current?.name ?? '—'} sub={result.plan.simulated && result.plan.simulated.key !== result.plan.current?.key ? tc('ado.sim.planProposed', { plan: result.plan.simulated.name }) : tc(result.plan.current?.isDefault ? 'ado.sim.freePlan' : 'ado.sim.paidPlan')} />
            <Stat label={tc('ado.sim.recurring')} value={<span data-testid="ado-sim-recurring">{tzs(result.pricing.recurringNetTzs, locale)}</span>} sub={tc('ado.sim.beforeTax')} />
            <Stat label={tc('ado.sim.oneTime')} value={<span data-testid="ado-sim-onetime">{tzs(result.pricing.oneTimeNetTzs, locale)}</span>} sub={tc('ado.sim.beforeTax')} />
            <Stat label={tc('ado.sim.obligation')} value={<span data-testid="ado-sim-obligation">{tc('ado.sim.none')}</span>} sub={tc('ado.sim.obligationSub')} />
          </div>
          {problems.length > 0 && (
            <Alert tone="warning">
              <ul className="list-disc space-y-1 pl-5" data-testid="ado-sim-problems">
                {problems.map(p => <li key={p.index} data-testid={`ado-sim-problem-${p.problem ?? 'other'}`}><span className="font-medium">{p.addOn?.name ?? tc('ado.sim.unknownAddOn')}</span>: {tc(`ado.sim.problem.${p.problem ?? 'other'}`)} <span className={muted}>({tc(`rev.refused.${p.error}`) === `rev.refused.${p.error}` ? p.error : tc(`rev.refused.${p.error}`)})</span></li>)}
              </ul>
            </Alert>
          )}
          {result.redundantHeld.length > 0 && <Alert tone="warning"><span data-testid="ado-sim-redundant">{tc('ado.sim.redundant', { count: result.redundantHeld.length })}</span></Alert>}
          {result.protectedCommitments.length > 0 && <Alert tone="info"><span data-testid="ado-sim-protected">{tc('ado.sim.protected', { count: result.protectedCommitments.length })}</span></Alert>}
          <section className="space-y-2"><h3 className={title}>{tc('ado.sim.entitlements')}</h3>
            <Card><CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm" data-testid="ado-sim-entitlements">
                <thead className={tableHead}><tr>{(['feature', 'before', 'after', 'source'] as const).map(c => <th key={c} scope="col" className={th}>{tc(`ado.sim.col.${c}`)}</th>)}</tr></thead>
                <tbody>{result.entitlements.filter(e => e.changed || e.operationalCap !== null).map(e => (
                  <tr key={e.key} className={row} data-testid={`ado-sim-ent-${e.key}`}>
                    <th scope="row" className={`${td} text-left font-medium`}>{names.get(e.key) ?? e.name}{e.operationalCap !== null && <div className={muted}>{tc('ado.sim.cap', { cap: e.operationalCap })}</div>}</th>
                    <td className={`${td} tabular-nums`}>{value(e.before, tc)}</td>
                    <td className={`${td} tabular-nums`}>{value(e.after, tc)}{e.added ? <span className={muted}> (+{e.added})</span> : null}</td>
                    <td className={td}>{sourceText(e.sourceAfter, tc)}{e.steps.length > 0 && <div className={muted}>{e.steps.map(s => tc(`ado.sim.step.${s.method}`)).join(' → ')}</div>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </CardContent></Card>
            {result.entitlements.every(e => !e.changed) && <p className={muted}>{tc('ado.sim.noChange')}</p>}
          </section>
          <section className="space-y-2"><h3 className={title}>{tc('ado.sim.invoice')}</h3>
            <Card><CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm" data-testid="ado-sim-invoice">
                <thead className={tableHead}><tr><th scope="col" className={th}>{tc('rev.col.description')}</th><th scope="col" className={`${th} text-right`}>{tc('ado.f.quantity')}</th><th scope="col" className={`${th} text-right`}>{tc('ado.sim.net')}</th><th scope="col" className={`${th} text-right`}>{tc('ado.sim.tax')}</th><th scope="col" className={`${th} text-right`}>{tc('rev.col.total')}</th></tr></thead>
                <tbody>
                  {result.pricing.estimatedInvoice.lines.map((l, i) => <tr key={i} className={row}><td className={td}>{l.description}<div className={muted}>{tc(l.recurring ? 'ado.sim.lineRecurring' : 'ado.sim.lineOnce')}</div></td><td className={`${td} text-right tabular-nums`}>{l.quantity}</td><td className={`${td} text-right tabular-nums`}>{tzs(l.netTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(l.taxTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(l.grossTzs, locale)}</td></tr>)}
                  <tr className={row}><th scope="row" colSpan={2} className={`${td} text-left font-semibold`}>{tc('ado.sim.estimate')}</th><td className={`${td} text-right tabular-nums`}>{tzs(result.pricing.estimatedInvoice.netTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(result.pricing.estimatedInvoice.taxTzs, locale)}</td><td className={`${td} text-right font-semibold tabular-nums`} data-testid="ado-sim-total">{tzs(result.pricing.estimatedInvoice.totalTzs, locale)}</td></tr>
                </tbody>
              </table>
            </CardContent></Card>
            <p className={muted}>{result.pricing.tax ? tc('ado.sim.taxUsed', { rate: (result.pricing.tax.rateBps / 100).toString(), jurisdiction: result.pricing.tax.jurisdiction }) : tc('ado.sim.noTax')}</p>
          </section>
        </div>
      )}
    </div>
  );
}

type ReportFilters = { partnerType: string; planVersionId: string; addOnVersionId: string; cohortId: string; arrangementId: string; billingPeriod: string; status: string; from: string; to: string };
const NO_FILTERS: ReportFilters = { partnerType: '', planVersionId: '', addOnVersionId: '', cohortId: '', arrangementId: '', billingPeriod: '', status: '', from: '', to: '' };
/** Revenue by source and add-on adoption. Test figures; each one says what it counts. */
export function AddOnReportView({ catalogue }: { catalogue: Catalogue }) {
  const { token, tc, locale } = useRev();
  const [f, setF] = useState<ReportFilters>(NO_FILTERS);
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [picking, setPicking] = useState(false);
  const set = (k: keyof ReportFilters) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const query = (): Record<string, string | undefined> => ({
    partnerType: f.partnerType || undefined, planVersionId: f.planVersionId || undefined, addOnVersionId: f.addOnVersionId || undefined, cohortId: f.cohortId || undefined,
    arrangementId: f.arrangementId.trim() || undefined, billingPeriod: f.billingPeriod || undefined, status: f.status || undefined,
    from: f.from ? new Date(`${f.from}T00:00:00+03:00`).toISOString() : undefined, to: f.to ? new Date(`${f.to}T23:59:59+03:00`).toISOString() : undefined,
    ...(partner ? { subjectType: partner.subjectType, subjectId: partner.subjectId } : {}),
  });
  if (!token) return null;
  const versions = catalogue.addOns.flatMap(a => (a.versions ?? []).filter(v => v.status !== 'draft').map(v => ({ id: v.id, label: `${a.name} v${v.version}` })));
  return (
    <div className="space-y-5" data-testid="ado-report">
      <Loadable tc={tc} testId="ado-report-filters" deps={[token]} load={async () => ({ plans: (await commercialApi.plans(token).catch(() => ({ plans: [] as Plan[] }))).plans, cohorts: (await commercialApi.cohorts(token).catch(() => ({ cohorts: [] as Cohort[] }))).cohorts })}>
        {({ plans, cohorts }) => (
          <Card><CardContent className="p-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="ado-rep-filter-bar">
            <Field label={tc('rev.filter.partnerType')}><Select value={f.partnerType} onChange={set('partnerType')} data-testid="ado-rep-type"><option value="">{tc('rev.all')}</option>{(['gym', 'trainer', 'vendor'] as const).map(t => <option key={t} value={t}>{tc(`com.pt.${t}`)}</option>)}</Select></Field>
            <Field label={tc('rev.col.partner')}>{partner ? <p className="flex items-center justify-between gap-2 text-sm"><span data-testid="ado-rep-partner">{partner.name}</span><Button type="button" size="sm" variant="ghost" onClick={() => setPartner(null)}>{tc('rev.clear')}</Button></p> : <Button type="button" size="sm" variant="secondary" onClick={() => setPicking(true)} data-testid="ado-rep-pick">{tc('ado.rules.pickPartner')}</Button>}</Field>
            <Field label={tc('ado.rep.planVersion')}><Select value={f.planVersionId} onChange={set('planVersionId')} data-testid="ado-rep-plan"><option value="">{tc('rev.all')}</option>{plans.flatMap(p => p.versions.filter(v => v.status !== 'draft').map(v => <option key={v.id} value={v.id}>{p.name} v{v.version}</option>))}</Select></Field>
            <Field label={tc('ado.rep.addOnVersion')}><Select value={f.addOnVersionId} onChange={set('addOnVersionId')} data-testid="ado-rep-addon"><option value="">{tc('rev.all')}</option>{versions.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</Select></Field>
            <Field label={tc('com.arr.field.cohort')}><Select value={f.cohortId} onChange={set('cohortId')} data-testid="ado-rep-cohort"><option value="">{tc('rev.all')}</option>{cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label={tc('ado.rep.arrangement')} hint={tc('ado.rep.arrangementHint')}><Input value={f.arrangementId} onChange={set('arrangementId')} data-testid="ado-rep-arrangement" /></Field>
            <Field label={tc('rev.subs.period')}><Select value={f.billingPeriod} onChange={set('billingPeriod')} data-testid="ado-rep-period"><option value="">{tc('rev.all')}</option>{PERIODS.map(p => <option key={p} value={p}>{tc(`rev.period.${p}`)}</option>)}</Select></Field>
            <Field label={tc('ado.rep.invoiceStatus')}><Select value={f.status} onChange={set('status')} data-testid="ado-rep-status"><option value="">{tc('rev.all')}</option>{['issued', 'partially_paid', 'paid'].map(s => <option key={s} value={s}>{tc(`rev.state.${s}`)}</option>)}</Select></Field>
            <Field label={tc('rev.filter.from')}><Input type="date" value={f.from} onChange={set('from')} data-testid="ado-rep-from" /></Field>
            <Field label={tc('rev.filter.to')}><Input type="date" value={f.to} onChange={set('to')} data-testid="ado-rep-to" /></Field>
            <div className="flex items-end"><Button type="button" variant="secondary" onClick={() => { setF(NO_FILTERS); setPartner(null); }} data-testid="ado-rep-reset">{tc('rev.clear')}</Button></div>
          </div></CardContent></Card>
        )}
      </Loadable>
      {picking && <Dialog open onClose={() => setPicking(false)} title={tc('ado.rules.pickPartner')} testId="ado-rep-partner-dialog"><PartnerPicker autoSearch onPick={(p) => { setPartner(p); setPicking(false); }} /></Dialog>}
      <Loadable tc={tc} testId="ado-report-data" deps={[token, JSON.stringify(f), partner?.subjectId]} load={() => addOnApi.report(token, query())}>
        {(r: AddOnReport) => {
          const sources = [['subscription', r.revenue.subscription], ['recurringAddOn', r.revenue.recurringAddOn], ['oneTimeAddOn', r.revenue.oneTimeAddOn], ['other', r.revenue.other]] as const;
          return (
            <div className="space-y-5">
              <Alert tone="info"><span data-testid="ado-rep-note">{tc('ado.rep.note')}</span></Alert>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label={tc('ado.rep.active')} value={<span data-testid="ado-rep-active">{r.addOns.active}</span>} sub={tc('ado.rep.activeSub', { bought: r.addOns.purchased, comp: r.addOns.complimentary, promo: r.addOns.promotional })} />
                <Stat label={tc('ado.rep.mrr')} value={<span data-testid="ado-rep-mrr">{tzs(r.recurring.addOnMonthlyRecurringTzs, locale)}</span>} sub={tc('ado.rep.mrrSub')} />
                <Stat label={tc('ado.rep.attachment')} value={<span data-testid="ado-rep-attachment">{r.attachment.attachmentRatePct === null ? '—' : `${r.attachment.attachmentRatePct}%`}</span>} sub={tc('ado.rep.attachmentSub', { held: r.attachment.ofThoseHoldingABoughtAddOn, paying: r.attachment.accountsWithPaidSubscription, free: r.attachment.freePlanAccountsHoldingABoughtAddOn })} />
                <Stat label={tc('ado.rep.receivables')} value={tzs(r.outstandingReceivablesTzs, locale)} sub={tc('ado.rep.credit', { credit: tzs(r.accountCreditTzs, locale) })} />
              </div>
              <section className="space-y-2"><h3 className={title}>{tc('ado.rep.bySource')}</h3>
                <Card><CardContent className="overflow-x-auto p-0">
                  <table className="w-full text-sm" data-testid="ado-rep-revenue">
                    <thead className={tableHead}><tr>{(['source', 'invoiced', 'discount', 'collected', 'lines'] as const).map((c, i) => <th key={c} scope="col" className={`${th} ${i ? 'text-right' : ''}`}>{tc(`ado.rep.col.${c}`)}</th>)}</tr></thead>
                    <tbody>{sources.map(([k, m]) => <tr key={k} className={row} data-testid={`ado-rep-row-${k}`}><th scope="row" className={`${td} text-left font-medium`}>{tc(`ado.rep.src.${k}`)}</th><td className={`${td} text-right tabular-nums`}>{tzs(m.invoicedNetTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(m.discountTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{tzs(m.collectedGrossTzs, locale)}</td><td className={`${td} text-right tabular-nums`}>{m.lines}</td></tr>)}</tbody>
                  </table>
                </CardContent></Card>
                <p className={muted}>{tc('ado.rep.partPaid', { amount: tzs(r.partPaidCollectedTzs, locale) })} {tc('ado.rep.counts', { renewals: r.addOns.renewals, cancellations: r.addOns.cancellations, discounted: r.addOns.discountedCharges })}</p>
              </section>
              <section className="space-y-2"><h3 className={title}>{tc('ado.rep.adoption')}</h3>
                <Table tc={tc} testId="ado-rep-adoption" empty={tc('ado.rep.adoptionEmpty')} rows={r.adoption.map(a => ({ ...a, id: a.addOnId }))} columns={[
                  { key: 'addon', cell: a => <><span className="font-medium">{a.name}</span><div className={muted}>{a.key} · {a.partnerTypes.map(t => tc(`com.pt.${t}`)).join(', ')}</div></> },
                  { key: 'held', right: true, cell: a => <>{a.activeAddOns}<div className={muted}>{tc('ado.rep.units', { units: a.units })}</div></> },
                  { key: 'partners', right: true, cell: a => <>{a.partnersHolding} / {a.activePartnersOfType}</> },
                  { key: 'adoption', right: true, cell: a => (a.adoptionPct === null ? '—' : `${a.adoptionPct}%`) },
                  { key: 'how', cell: a => <span className={muted}>{tc('ado.rep.how', { bought: a.bySource.purchase, comp: a.bySource.complimentary, promo: a.bySource.promotional })}</span> },
                ]} />
              </section>
              <section className="space-y-2"><h3 className={title}>{tc('ado.rep.definitions')}</h3>
                <dl className="grid gap-2 text-sm sm:grid-cols-2" data-testid="ado-rep-definitions">{Object.entries(r.definitions).map(([k, text]) => <div key={k}><dt className="font-medium">{tc(`ado.rep.def.${k}`)}</dt><dd className={muted}>{text}</dd></div>)}</dl>
              </section>
            </div>
          );
        }}
      </Loadable>
    </div>
  );
}

/** Add-on history: every change, who made it and when. Append-only. */
export function AddOnHistoryView({ catalogue }: { catalogue: Catalogue }) {
  const { token, tc, locale } = useRev();
  const [addOnId, setAddOnId] = useState('');
  const [kind, setKind] = useState('');
  if (!token) return null;
  const KINDS = ['addon_created', 'addon_version_published', 'addon_version_retired', 'addon_ordered', 'addon_activated', 'addon_renewed', 'addon_granted', 'addon_extended', 'addon_redundant', 'addon_realigned', 'addon_quantity_reduction_scheduled', 'addon_quantity_reduced', 'addon_cancelled', 'addon_expired', 'addon_fulfilment_delivered'];
  return (
    <div className="space-y-4" data-testid="ado-history">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={tc('rev.col.addon')}><Select value={addOnId} onChange={e => setAddOnId(e.target.value)} data-testid="ado-hist-addon"><option value="">{tc('rev.all')}</option>{catalogue.addOns.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        <Field label={tc('ado.hist.kind')}><Select value={kind} onChange={e => setKind(e.target.value)} data-testid="ado-hist-kind"><option value="">{tc('rev.all')}</option>{KINDS.map(k => <option key={k} value={k}>{tc(`ado.ev.${k}`)}</option>)}</Select></Field>
      </div>
      <Loadable tc={tc} testId="ado-history-data" deps={[token, addOnId, kind]} load={() => addOnApi.events(token, { addOnId: addOnId || undefined, kind: kind || undefined, limit: '200' })}>
        {({ rows }) => (
          <Table tc={tc} testId="ado-history-table" empty={tc('ado.hist.empty')} rows={rows} columns={[
            { key: 'date', cell: e => dayTime(e.at, locale) },
            { key: 'what', cell: e => <>{tc(`ado.ev.${e.kind}`) === `ado.ev.${e.kind}` ? e.kind : tc(`ado.ev.${e.kind}`)}<div className={muted}>{e.addOnName ?? ''}</div></> },
            { key: 'who', cell: e => <span className={muted}>{e.actorId === 'system' ? tc('ado.hist.system') : e.actorId ?? '—'}</span> },
            { key: 'ref', cell: e => <span className={muted}>{e.refId ?? '—'}{typeof e.data?.keptUntil === 'string' ? ` · ${day(e.data.keptUntil, locale)}` : ''}</span> },
          ]} />
        )}
      </Loadable>
    </div>
  );
}
