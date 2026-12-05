'use client';
// Commercial Management Centre: Monetisation Insights (shadow analytics) and Enforcement rules.
// Everything here is observation and simulation. Nothing is charged, nothing is restricted, and the
// numbers on the revenue card are estimates from prices typed for the calculation and stored nowhere.
import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { commercialApi, Cohort, Feature, ImpactResult, PartnerRow, PartnerType, Plan, RevenueResult } from '@/lib/partner-commercial';
import { Alert, Badge, Button, Card, CardContent, EmptyState, Field, Input, Select, Tabs } from '@/components/shared';
import { day, fromDateField, Loadable, PartnerPicker, refusal, RequestDialog, row, StateBadge, tableHead, td, th, tzs, useCom, windowText } from './common';

const PARTNER_TYPES: PartnerType[] = ['gym', 'trainer', 'vendor'];
const title = 'text-base font-semibold text-[var(--color-fg-primary)]';
const isoDay = (d: Date) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

type View = 'overview' | 'adoption' | 'impact' | 'revenue' | 'defaults';

export function InsightsSection() {
  const { token, tc } = useCom();
  const [view, setView] = useState<View>('overview');
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [type, setType] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!token) return null;
  const filter = { from, to, partnerType: type || undefined };
  const download = async (report: string, extra: Record<string, string | undefined> = {}) => {
    setError(null);
    try {
      const { name, blob } = await commercialApi.exportCsv(token, report, { ...filter, ...extra });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError(refusal(tc, e)); }
  };
  return (
    <div className="space-y-4">
      <Alert tone="info"><span data-testid="com-insights-note">{tc('com.ins.note')}</span></Alert>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs idBase="com-ins" label={tc('com.tab.insights')} value={view} onChange={setView}
          items={(['overview', 'adoption', 'impact', 'revenue', 'defaults'] as const).map(k => ({ key: k, label: tc(`com.ins.view.${k}`) }))} />
        {(view === 'overview' || view === 'adoption') && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label={tc('com.ins.from')}><Input type="date" size="sm" value={from} max={to} onChange={e => setFrom(e.target.value)} data-testid="com-ins-from" /></Field>
            <Field label={tc('com.ins.to')}><Input type="date" size="sm" value={to} min={from} onChange={e => setTo(e.target.value)} data-testid="com-ins-to" /></Field>
            <Field label={tc('com.plans.field.partnerType')}>
              <Select size="sm" value={type} onChange={e => setType(e.target.value)} data-testid="com-ins-type">
                <option value="">{tc('com.partners.all')}</option>
                {PARTNER_TYPES.map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}
              </Select>
            </Field>
          </div>
        )}
      </div>
      {view === 'overview' && <ShadowOverviewView filter={filter} />}
      {view === 'adoption' && <AdoptionView filter={filter} onExport={() => void download('adoption')} />}
      {view === 'impact' && <ImpactView onExport={versionId => void download('impact', { versionId })} />}
      {view === 'revenue' && <RevenueView />}
      {view === 'defaults' && <DefaultsView />}
    </div>
  );
}

function Tile({ label, value, testId, tone }: { label: string; value: number; testId: string; tone?: 'zero' }) {
  return (
    <li className="flex min-h-[5.5rem] flex-col gap-1 rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] px-4 py-3.5" data-testid={testId}>
      <span className={`text-[1.75rem] font-extrabold leading-[2.125rem] tracking-tight tabular-nums ${tone === 'zero' ? 'text-[var(--color-success-700)]' : 'text-[var(--color-fg-primary)]'}`}>{value}</span>
      <span className="text-sm font-semibold text-[var(--color-fg-secondary)]">{label}</span>
    </li>
  );
}

function ShadowOverviewView({ filter }: { filter: Record<string, string | undefined> }) {
  const { token, tc } = useCom();
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-ins-overview" deps={[token, filter.from, filter.to, filter.partnerType]} load={() => commercialApi.shadowOverview(token, filter)}>
      {(o) => {
        const t = o.totals;
        return (
          <div className="space-y-4">
            <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="com-ins-tiles">
              <Tile label={tc('com.ins.partners')} value={t.partners} testId="com-ins-partners" />
              <Tile label={tc('com.ins.active')} value={t.activePartners} testId="com-ins-active" />
              <Tile label={tc('com.ins.premium')} value={t.partnersUsingPremium} testId="com-ins-premium" />
              <Tile label={tc('com.ins.overLimits')} value={t.partnersOverBasicLimits} testId="com-ins-over" />
              <Tile label={tc('com.ins.protected')} value={t.partnersProtected} testId="com-ins-protected" />
              <Tile label={tc('com.ins.hypothetical')} value={t.hypotheticalRestrictions} testId="com-ins-hypothetical" />
              <Tile label={tc('com.ins.actual')} value={t.actualRestrictions} testId="com-ins-actual" tone="zero" />
              <Tile label={tc('com.ins.unresolved')} value={t.unresolvedObservations} testId="com-ins-unresolved" />
            </ul>
            <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="com-ins-mode">{tc('com.ins.mode', { mode: o.mode })}</p>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardContent className="overflow-x-auto p-0">
                <h3 className={`${title} px-4 pt-4`}>{tc('com.ins.byType')}</h3>
                <table className="mt-2 w-full text-sm">
                  <thead className={tableHead}><tr><th scope="col" className={th}>{tc('com.plans.field.partnerType')}</th><th scope="col" className={th}>{tc('com.ins.partners')}</th><th scope="col" className={th}>{tc('com.ins.active')}</th><th scope="col" className={th}>{tc('com.ins.wouldUpgrade')}</th></tr></thead>
                  <tbody>{o.byPartnerType.map(x => <tr key={x.partnerType} className={row}><th scope="row" className={`${td} text-left font-medium`}>{tc(`com.pt.${x.partnerType}`)}</th><td className={`${td} tabular-nums`}>{x.partners}</td><td className={`${td} tabular-nums`}>{x.active}</td><td className={`${td} tabular-nums`}>{x.wouldNeedUpgrade}</td></tr>)}</tbody>
                </table>
              </CardContent></Card>
              <Card><CardContent className="overflow-x-auto p-0">
                <h3 className={`${title} px-4 pt-4`}>{tc('com.ins.byCohort')}</h3>
                {!o.byCohort.length ? <p className="px-4 pb-4 pt-1 text-sm text-[var(--color-fg-tertiary)]">{tc('com.cohort.empty')}</p> : (
                  <table className="mt-2 w-full text-sm">
                    <thead className={tableHead}><tr><th scope="col" className={th}>{tc('com.arr.field.cohort')}</th><th scope="col" className={th}>{tc('com.ins.members')}</th><th scope="col" className={th}>{tc('com.ins.active')}</th></tr></thead>
                    <tbody>{o.byCohort.map(c => <tr key={c.cohortId} className={row}><th scope="row" className={`${td} text-left font-medium`}>{c.name} {c.protected && <Badge tone="brand">{tc('com.cohort.protected')}</Badge>}</th><td className={`${td} tabular-nums`}>{c.members}</td><td className={`${td} tabular-nums`}>{c.active}</td></tr>)}</tbody>
                  </table>
                )}
              </CardContent></Card>
            </div>
            {o.health.observationFailures && (
              <Alert tone={o.health.observationFailures.alert ? 'warning' : 'info'}>
                <span data-testid="com-ins-failures">{tc(o.health.observationFailures.alert ? 'com.ins.failuresAlert' : 'com.ins.failures', { today: o.health.observationFailures.failedToday ?? 0, month: o.health.observationFailures.failedLast30Days ?? 0, threshold: o.health.observationFailures.alertThreshold })}</span>
                {o.health.observationFailures.byDay.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{o.health.observationFailures.byDay.slice(0, 5).map(d => <li key={`${d.day}${d.featureKey}`}>{d.day} · {d.featureKey} · {d.count}</li>)}</ul>}
              </Alert>
            )}
          </div>
        );
      }}
    </Loadable>
  );
}

function AdoptionView({ filter, onExport }: { filter: Record<string, string | undefined>; onExport: () => void }) {
  const { token, tc } = useCom();
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-ins-adoption" deps={[token, filter.from, filter.to, filter.partnerType]} load={() => commercialApi.adoption(token, filter)}>
      {(a) => {
        const used = a.features.filter(f => f.availability === 'implemented');
        return (
          <div className="space-y-3">
            <div className="flex justify-end"><Button size="sm" variant="secondary" onClick={onExport} data-testid="com-ins-export-adoption"><Download className="h-4 w-4" />{tc('com.ins.export')}</Button></div>
            <Card><CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm" data-testid="com-ins-adoption-table">
                <thead className={tableHead}><tr>{(['feature', 'partners', 'uses', 'repeat', 'trend', 'limit'] as const).map(c => <th key={c} scope="col" className={th}>{tc(`com.ins.col.${c}`)}</th>)}</tr></thead>
                <tbody>
                  {used.map(f => (
                    <tr key={f.key} className={row} data-testid={`com-ins-feature-${f.key}`}>
                      <td className={td}><span className="font-medium text-[var(--color-fg-primary)]">{f.nameEn}</span> {f.neverGated && <Badge tone="gray">{tc('com.feat.neverGated')}</Badge>}<div className="font-mono text-xs text-[var(--color-fg-tertiary)]">{f.key}</div></td>
                      <td className={`${td} tabular-nums`}>{f.partners}</td>
                      <td className={`${td} tabular-nums`}>{f.uses}</td>
                      <td className={`${td} tabular-nums`}>{f.repeatPartners}</td>
                      <td className={`${td} tabular-nums text-xs`}>{f.trend.earlier} → {f.trend.later}</td>
                      <td className={`${td} text-xs`}>{f.limit ? (f.limit.highestUsePct === null ? '—' : tc('com.ins.limitUse', { pct: f.limit.highestUsePct, n: f.limit.partnersOver })) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent></Card>
          </div>
        );
      }}
    </Loadable>
  );
}

// Drafts, and approved versions still open: a version that has been replaced is not something to simulate or price.
const draftChoices = (plans: Plan[], type?: PartnerType) => plans.filter(p => (!type || p.partnerType === type) && p.status === 'active').flatMap(p => p.versions.filter(v => v.status === 'draft' || (v.status === 'approved' && !v.effectiveTo))
  .map(v => ({ id: v.id, partnerType: p.partnerType, label: `${p.name} · v${v.version} (${v.status})`, simulation: p.purpose === 'simulation' })));

function ImpactView({ onExport }: { onExport: (versionId: string) => void }) {
  const { token, tc } = useCom();
  const [versionId, setVersionId] = useState('');
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-ins-plans" deps={[token]} load={() => commercialApi.plans(token)}>
      {(p) => {
        const choices = draftChoices(p.plans);
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0 flex-1 basis-72">
                <Field label={tc('com.ins.impact.pick')} hint={tc('com.ins.impact.hint')}>
                  <Select value={versionId} onChange={e => setVersionId(e.target.value)} data-testid="com-ins-impact-version">
                    <option value="">—</option>
                    {PARTNER_TYPES.map(t => <optgroup key={t} label={tc(`com.pt.${t}`)}>{choices.filter(c => c.partnerType === t).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>)}
                  </Select>
                </Field>
              </div>
              {versionId && <Button size="sm" variant="secondary" onClick={() => onExport(versionId)} data-testid="com-ins-export-impact" className="mb-[1.375rem]"><Download className="h-4 w-4" />{tc('com.ins.export')}</Button>}
            </div>
            {versionId && (
              <Loadable<ImpactResult> tc={tc} testId="com-ins-impact" deps={[versionId]} load={() => commercialApi.impact(token, versionId)}>
                {(r) => (
                  <div className="space-y-4" data-testid="com-ins-impact-result">
                    <Alert tone="info">{tc('com.ins.impact.note')}</Alert>
                    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                      <Tile label={tc('com.ins.partners')} value={r.totals.partners} testId="com-impact-partners" />
                      <Tile label={tc('com.ins.impact.keep')} value={r.totals.keepAccess} testId="com-impact-keep" />
                      <Tile label={tc('com.ins.impact.upgrade')} value={r.totals.needUpgrade} testId="com-impact-upgrade" />
                      <Tile label={tc('com.ins.overLimits')} value={r.totals.overLimits} testId="com-impact-over" />
                      <Tile label={tc('com.ins.impact.protected')} value={r.totals.protectedCommitments} testId="com-impact-protected" />
                    </ul>
                    {r.featuresAffected.length > 0 && (
                      <Card><CardContent>
                        <h3 className={title}>{tc('com.ins.impact.features')}</h3>
                        <ul className="mt-2 flex flex-wrap gap-2">{r.featuresAffected.map(f => <li key={f.key}><Badge tone="warning">{f.nameEn}: {f.partners}</Badge></li>)}</ul>
                      </CardContent></Card>
                    )}
                    <Card><CardContent className="overflow-x-auto p-0">
                      <table className="w-full text-sm" data-testid="com-impact-table">
                        <thead className={tableHead}><tr><th scope="col" className={th}>{tc('com.partners.col.partner')}</th><th scope="col" className={th}>{tc('com.ins.impact.outcome')}</th><th scope="col" className={th}>{tc('com.ins.impact.why')}</th></tr></thead>
                        <tbody>
                          {r.partners.map(x => (
                            <tr key={x.subjectId} className={row} data-testid={`com-impact-row-${x.subjectId}`}>
                              <td className={td}><span className="font-medium">{x.name}</span>{x.cohorts.length > 0 && <div className="text-xs text-[var(--color-fg-tertiary)]">{x.cohorts.join(', ')}</div>}</td>
                              <td className={td}><Badge tone={x.status === 'keeps_access' ? 'success' : 'warning'} dot>{tc(`com.ins.impact.${x.status}`)}</Badge>{x.hasProtectedCommitment && <span className="ml-2"><Badge tone="brand">{tc('com.cohort.protected')}</Badge></span>}</td>
                              <td className={`${td} text-xs`}>{x.affected.length ? x.affected.map(a => `${a.nameEn}${a.limit !== null && a.quantity !== null ? ` (${a.quantity} / ${a.limit})` : ''}`).join('; ') : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </CardContent></Card>
                  </div>
                )}
              </Loadable>
            )}
          </div>
        );
      }}
    </Loadable>
  );
}

function RevenueView() {
  const { token, tc, locale } = useCom();
  const [type, setType] = useState<PartnerType>('gym');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [conversion, setConversion] = useState('10');
  const [result, setResult] = useState<RevenueResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-ins-rev-plans" deps={[token]} load={() => commercialApi.plans(token)}>
      {(p) => {
        const tiers = draftChoices(p.plans, type);
        const run = async (e: React.FormEvent) => {
          e.preventDefault();
          setBusy(true); setError(null);
          try {
            setResult(await commercialApi.revenue(token, { tiers: tiers.filter(t => prices[t.id] !== undefined && prices[t.id] !== '').map(t => ({ versionId: t.id, monthlyPriceTzs: Math.round(Number(prices[t.id])) })), conversionPct: Number(conversion) }));
          } catch (err) { setError(refusal(tc, err)); setResult(null); } finally { setBusy(false); }
        };
        const chosen = tiers.filter(t => prices[t.id] !== undefined && prices[t.id] !== '').length;
        return (
          <div className="space-y-4">
            <Alert tone="warning"><span data-testid="com-rev-warning">{tc('com.ins.rev.warning')}</span></Alert>
            <Card><CardContent>
              <form onSubmit={run} className="space-y-4">
                {error && <Alert tone="error"><span data-testid="com-form-error">{error}</span></Alert>}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={tc('com.plans.field.partnerType')}>
                    <Select value={type} onChange={e => { setType(e.target.value as PartnerType); setResult(null); }} data-testid="com-rev-type">{PARTNER_TYPES.map(t => <option key={t} value={t}>{tc(`com.pt.${t}`)}</option>)}</Select>
                  </Field>
                  <Field label={tc('com.ins.rev.conversion')} hint={tc('com.ins.rev.conversionHint')}><Input type="number" min={0} max={100} value={conversion} onChange={e => setConversion(e.target.value)} data-testid="com-rev-conversion" /></Field>
                </div>
                <fieldset>
                  <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.ins.rev.prices')}</legend>
                  <ul className="mt-2 divide-y divide-[var(--color-border-secondary)] rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)]">
                    {tiers.map(t => (
                      <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
                        <label htmlFor={`com-rev-${t.id}`} className="text-sm font-medium">{t.label}</label>
                        <Input id={`com-rev-${t.id}`} size="sm" className="w-44" type="number" min={0} step={1000} placeholder={tc('com.ins.rev.notIncluded')} value={prices[t.id] ?? ''} onChange={e => setPrices({ ...prices, [t.id]: e.target.value })} data-testid={`com-rev-price-${t.id}`} />
                      </li>
                    ))}
                  </ul>
                </fieldset>
                <Button type="submit" loading={busy} disabled={!chosen} data-testid="com-rev-run">{tc('com.ins.rev.run')}</Button>
              </form>
            </CardContent></Card>
            {result && (
              <Card data-testid="com-rev-result"><CardContent className="space-y-3">
                <h3 className={title}>{tc('com.ins.rev.resultTitle')} <Badge tone="warning">{tc('com.ins.rev.estimate')}</Badge></h3>
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.ins.rev.monthly')}</dt><dd className="text-xl font-bold tabular-nums" data-testid="com-rev-monthly">{tzs(result.estimatedMonthlyTzs, locale)}</dd></div>
                  <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.ins.rev.annual')}</dt><dd className="text-xl font-bold tabular-nums" data-testid="com-rev-annual">{tzs(result.estimatedAnnualTzs, locale)}</dd></div>
                  <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.ins.rev.actual')}</dt><dd className="text-xl font-bold tabular-nums text-[var(--color-success-700)]" data-testid="com-rev-actual">{tzs(result.actualRevenueTzs, locale)}</dd></div>
                </dl>
                {result.byPartnerType.map(t => (
                  <div key={t.partnerType} className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className={tableHead}><tr><th scope="col" className={th}>{tc('com.sim.plan')}</th><th scope="col" className={th}>{tc('com.ins.rev.price')}</th><th scope="col" className={th}>{tc('com.ins.rev.fitting')}</th><th scope="col" className={th}>{tc('com.ins.rev.prospects')}</th></tr></thead>
                      <tbody>
                        {t.tiers.map(x => <tr key={x.versionId} className={row}><th scope="row" className={`${td} text-left font-medium`}>{x.planName}</th><td className={`${td} tabular-nums`}>{tzs(x.monthlyPriceTzs, locale)}</td><td className={`${td} tabular-nums`}>{x.partnersFitting}</td><td className={`${td} tabular-nums`}>{x.prospects}</td></tr>)}
                      </tbody>
                    </table>
                    <p className="px-4 py-2 text-xs text-[var(--color-fg-tertiary)]">{tc('com.ins.rev.beyond', { n: t.beyondEveryTier, total: t.partners })}</p>
                  </div>
                ))}
                <ul className="list-disc pl-5 text-xs text-[var(--color-fg-tertiary)]">{(['once', 'notWillingness', 'notStored'] as const).map(k => <li key={k}>{tc(`com.ins.rev.note.${k}`)}</li>)}</ul>
              </CardContent></Card>
            )}
          </div>
        );
      }}
    </Loadable>
  );
}

function DefaultsView() {
  const { token, tc } = useCom();
  if (!token) return null;
  const show = (v: unknown) => (v === true ? tc('com.yes') : v === false ? tc('com.no') : v === -1 ? tc('com.unlimited') : v === null || v === undefined ? '—' : String(v));
  return (
    <Loadable tc={tc} testId="com-ins-defaults" deps={[token]} load={() => commercialApi.defaultPlans(token)}>
      {(d) => (
        <div className="space-y-4">
          <Alert tone={d.preserved ? 'success' : 'error'}><span data-testid="com-defaults-preserved">{tc(d.preserved ? 'com.ins.def.preserved' : 'com.ins.def.lost')}</span></Alert>
          {d.comparisons.map(c => (
            <Card key={c.partnerType} data-testid={`com-defaults-${c.partnerType}`}><CardContent className="overflow-x-auto p-0">
              <h3 className={`${title} px-4 pt-4`}>{tc(`com.pt.${c.partnerType}`)} <span className="text-xs font-normal text-[var(--color-fg-tertiary)]">{tc('com.ins.def.versions', { before: c.beforeVersion ?? '—', after: c.afterVersion ?? '—' })}</span></h3>
              <table className="mt-2 w-full text-sm">
                <thead className={tableHead}><tr><th scope="col" className={th}>{tc('com.sim.col.feature')}</th><th scope="col" className={th}>{tc('com.ins.def.before')}</th><th scope="col" className={th}>{tc('com.ins.def.after')}</th></tr></thead>
                <tbody>{c.features.map(f => <tr key={f.key} className={row}><td className={td}>{f.nameEn} {f.availability !== 'implemented' && <Badge tone="warning">{tc('com.feat.planned')}</Badge>}</td><td className={td}>{show(f.before)}</td><td className={td}>{show(f.after)}</td></tr>)}</tbody>
              </table>
            </CardContent></Card>
          ))}
        </div>
      )}
    </Loadable>
  );
}

/* ── Enforcement rules ────────────────────────────────────────────────────── */

export function RulesSection() {
  const { token, tc, locale, canPrepare } = useCom();
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'end'; id: string } | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-rules" deps={[token]} load={async () => ({ rules: await commercialApi.rules(token), features: (await commercialApi.features(token)).features })}>
      {({ rules, features }, reload) => {
        const sent = () => { setDialog(null); setNotice(tc('com.sent')); reload(); };
        return (
          <div className="space-y-4">
            <Alert tone="info"><span data-testid="com-rules-ceiling">{tc('com.rules.ceiling', { ceiling: rules.ceiling })}</span></Alert>
            {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.rules.precedence')}</p>
              {canPrepare && <Button size="sm" onClick={() => setDialog({ kind: 'new' })} data-testid="com-rule-new"><Plus className="h-4 w-4" />{tc('com.rules.new')}</Button>}
            </div>
            {!rules.items.length ? <EmptyState title={tc('com.rules.empty')} /> : (
              <Card><CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm" data-testid="com-rules-table">
                  <thead className={tableHead}><tr>{(['scope', 'mode', 'window', 'reason', 'state'] as const).map(c => <th key={c} scope="col" className={th}>{tc(`com.rules.col.${c}`)}</th>)}<th scope="col" className={th} /></tr></thead>
                  <tbody>
                    {rules.items.map(r => (
                      <tr key={r.id} className={row} data-testid={`com-rule-${r.id}`}>
                        <td className={td}><span className="font-medium">{tc(`com.rules.scope.${r.scope}`)}</span><div className="text-xs text-[var(--color-fg-tertiary)]">{[r.partnerType && tc(`com.pt.${r.partnerType}`), r.featureKey, r.cohortName, r.partnerName].filter(Boolean).join(' · ') || '—'}</div></td>
                        <td className={td}><Badge tone={r.mode === 'shadow' ? 'info' : 'gray'}>{tc(`com.rules.mode.${r.mode}`)}</Badge></td>
                        <td className={`${td} text-xs`}>{windowText(r.startsAt, r.endsAt, locale, tc)}</td>
                        <td className={`${td} text-xs`}>{r.reason}</td>
                        <td className={td}><StateBadge state={r.state} tc={tc} /></td>
                        <td className={`${td} text-right`}>{canPrepare && r.state !== 'ended' && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'end', id: r.id })} data-testid={`com-rule-end-${r.id}`}>{tc('com.sim.endArr')}</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent></Card>
            )}
            {dialog?.kind === 'new' && <RuleDialog features={features} onClose={() => setDialog(null)} onSent={sent} />}
            {dialog?.kind === 'end' && <RequestDialog title={tc('com.kind.enforcement_rule_end')} kind="enforcement_rule_end" payload={() => ({ ruleId: dialog.id })} onClose={() => setDialog(null)} onSent={sent} />}
          </div>
        );
      }}
    </Loadable>
  );
}

function RuleDialog({ features, onClose, onSent }: { features: Feature[]; onClose: () => void; onSent: () => void }) {
  const { tc, token } = useCom();
  const [cohorts, setCohorts] = useState<Cohort[] | null>(null);
  const [cohortId, setCohortId] = useState('');
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const loadCohorts = async () => { if (cohorts || !token) return; try { setCohorts((await commercialApi.cohorts(token)).cohorts.filter(c => c.status === 'active')); } catch { setCohorts([]); } };
  const [scope, setScope] = useState('global');
  const [mode, setMode] = useState('shadow');
  const [partnerType, setPartnerType] = useState('gym');
  const [featureKey, setFeatureKey] = useState('');
  const [ends, setEnds] = useState('');
  const valid = scope === 'global' || (scope === 'partner_type' && Boolean(partnerType)) || (scope === 'feature' && Boolean(featureKey)) || (scope === 'cohort' && Boolean(cohortId)) || (scope === 'account' && Boolean(partner));
  return (
    <RequestDialog title={tc('com.rules.new')} kind="enforcement_rule_set" effectiveField note={tc('com.rules.note')} valid={valid}
      payload={() => ({ scope, mode, ...(scope === 'partner_type' ? { partnerType } : {}), ...(scope === 'feature' || ((scope === 'cohort' || scope === 'account') && featureKey) ? { featureKey } : {}), ...(scope === 'cohort' ? { cohortId } : {}), ...(scope === 'account' && partner ? { subjectType: partner.subjectType, subjectId: partner.subjectId } : {}), endsAt: fromDateField(ends) })} onClose={onClose} onSent={onSent}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('com.rules.col.scope')} required>
          <Select value={scope} onChange={(e) => { setScope(e.target.value); if (e.target.value === 'cohort') void loadCohorts(); }} data-testid="com-rule-scope">{(['global', 'partner_type', 'feature', 'cohort', 'account'] as const).map(s => <option key={s} value={s}>{tc(`com.rules.scope.${s}`)}</option>)}</Select>
        </Field>
        <Field label={tc('com.rules.col.mode')} hint={tc('com.rules.modeHint')} required>
          <Select value={mode} onChange={e => setMode(e.target.value)} data-testid="com-rule-mode">{(['shadow', 'off'] as const).map(m => <option key={m} value={m}>{tc(`com.rules.mode.${m}`)}</option>)}</Select>
        </Field>
        {scope === 'partner_type' && <Field label={tc('com.plans.field.partnerType')} required><Select value={partnerType} onChange={e => setPartnerType(e.target.value)} data-testid="com-rule-type">{PARTNER_TYPES.map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}</Select></Field>}
        {scope === 'cohort' && <Field label={tc('com.arr.field.cohort')} required><Select value={cohortId} onChange={e => setCohortId(e.target.value)} data-testid="com-rule-cohort"><option value="">—</option>{(cohorts ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
        {scope === 'account' && (
          <div className="sm:col-span-2" data-testid="com-rule-partner">
            {partner ? <p className="flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3 text-sm"><span className="font-medium" data-testid="com-rule-partner-name">{partner.name}</span><Button type="button" size="sm" variant="ghost" onClick={() => setPartner(null)}>{tc('com.rules.changePartner')}</Button></p> : <PartnerPicker autoSearch onPick={setPartner} />}
          </div>
        )}
        {(scope === 'feature' || scope === 'cohort' || scope === 'account') && (
          <Field label={tc('com.ovr.feature')} required={scope === 'feature'} hint={scope === 'feature' ? undefined : tc('com.rules.featureOptional')}>
            <Select value={featureKey} onChange={e => setFeatureKey(e.target.value)} data-testid="com-rule-feature"><option value="">—</option>{features.filter(f => f.status === 'active' && f.availability === 'implemented').map(f => <option key={f.key} value={f.key}>{f.nameEn} ({f.key})</option>)}</Select>
          </Field>
        )}
        <Field label={tc('com.arr.field.endsAt')}><Input type="date" value={ends} onChange={e => setEnds(e.target.value)} /></Field>
      </div>
    </RequestDialog>
  );
}

/** The dates an arrangement can be counted from, for one partner; and asking for an activation date. */
export function DatesCard({ dates, subject, onSent }: { dates: Record<string, string | null>; subject: { subjectType: string; subjectId: string; name: string }; onSent: () => void }) {
  const { tc, locale, canPrepare } = useCom();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [evidence, setEvidence] = useState('');
  return (
    <Card data-testid="com-sim-dates"><CardContent className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className={title}>{tc('com.dates.title')}</h3>
        {canPrepare && <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="com-dates-set">{tc('com.dates.set')}</Button>}
      </div>
      <dl className="grid gap-3 sm:grid-cols-4">
        {(['registration', 'verification', 'activation', 'commercialLaunch'] as const).map(k => (
          <div key={k}><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc(`com.dates.${k}`)}</dt><dd className="text-sm font-medium" data-testid={`com-date-${k}`}>{dates[k] ? day(dates[k], locale) : tc('com.dates.unknown')}</dd></div>
        ))}
      </dl>
      <p className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.dates.note')}</p>
      {open && (
        <RequestDialog title={tc('com.dates.setTitle', { name: subject.name })} kind="commercial_date_set" note={tc('com.dates.setNote')} valid={Boolean(date)}
          payload={() => ({ subjectType: subject.subjectType, subjectId: subject.subjectId, kind: 'activation', date: fromDateField(date), evidenceRef: evidence.trim() || undefined })} onClose={() => setOpen(false)} onSent={() => { setOpen(false); onSent(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tc('com.dates.activation')} required><Input type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="com-dates-field" /></Field>
            <Field label={tc('com.cohort.add.evidence')}><Input value={evidence} maxLength={120} onChange={e => setEvidence(e.target.value)} data-testid="com-dates-evidence" /></Field>
          </div>
        </RequestDialog>
      )}
    </CardContent></Card>
  );
}
