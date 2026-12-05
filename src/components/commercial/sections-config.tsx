'use client';
// Commercial Management Centre: Overview, Plans and the Feature registry.
import { useState } from 'react';
import { CheckCircle2, CircleAlert, Plus } from 'lucide-react';
import { commercialApi, Entitlements, Feature, Overview, PartnerType, Plan, PlanVersion } from '@/lib/partner-commercial';
import { Alert, Badge, Button, Card, CardContent, Checkbox, EmptyState, Field, Input, Select, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { day, Loadable, refusal, RequestDialog, row, StateBadge, tableHead, td, th, tzs, useCom } from './common';
import { FeatureChangeDialog } from './extras';

const PARTNER_TYPES: PartnerType[] = ['gym', 'trainer', 'vendor'];

/* ── Overview ─────────────────────────────────────────────────────────────── */

export function OverviewSection({ overview, reload, go }: { overview: Overview; reload: () => void; go: (tab: string) => void }) {
  const { tc, locale, canPrepare } = useCom();
  const [launch, setLaunch] = useState(false);
  const [date, setDate] = useState('');
  const [sent, setSent] = useState(false);
  const c = overview.counts;
  const tiles: [string, number, string][] = [
    ['com.ov.pending', c.pendingRequests, 'approvals'], ['com.ov.plans', c.plans, 'plans'], ['com.ov.drafts', c.draftVersions, 'plans'],
    ['com.ov.features', c.features, 'features'], ['com.ov.subs', c.subscriptionsInForce, 'partners'], ['com.ov.cohorts', c.cohorts, 'cohorts'],
    ['com.ov.arrangements', c.arrangements, 'arrangements'], ['com.ov.overrides', c.overridesInForce, 'overrides'],
  ];
  const detailOf = (check: Overview['beforeEnforcement'][number]) => {
    const d = (check.detail ?? {}) as { coOwnedGyms?: number; designated?: number };
    return tc(`com.check.${check.check}.todo`, { n: (d.coOwnedGyms ?? 0) - (d.designated ?? 0), total: d.coOwnedGyms ?? 0 });
  };
  return (
    <div className="space-y-6">
      {sent && <Alert tone="success"><span data-testid="com-sent">{tc('com.sent')}</span></Alert>}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="com-overview-tiles">
        {tiles.map(([key, n, tab]) => (
          <li key={key}>
            <button type="button" onClick={() => go(tab)} data-testid={`com-tile-${key.split('.').pop()}`}
              className="flex w-full min-h-[5.5rem] flex-col gap-1 rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] px-4 py-3.5 text-left transition-shadow hover:shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2">
              <span className="text-[1.75rem] font-extrabold leading-[2.125rem] tracking-tight tabular-nums text-[var(--color-fg-primary)]">{n}</span>
              <span className="text-sm font-semibold text-[var(--color-fg-secondary)]">{tc(key)}</span>
            </button>
          </li>
        ))}
      </ul>
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-fg-primary)]">{tc('com.ov.launch')}</h2>
            <p className="mt-0.5 text-sm text-[var(--color-fg-tertiary)]" data-testid="com-launch-date">{overview.commercialLaunchDate ? day(overview.commercialLaunchDate, locale) : tc('com.ov.launchNone')}</p>
          </div>
          {canPrepare && <Button variant="secondary" size="sm" onClick={() => setLaunch(true)} data-testid="com-launch-set">{tc('com.ov.launchSet')}</Button>}
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <h2 className="text-base font-semibold text-[var(--color-fg-primary)]">{tc('com.ov.before')}</h2>
          <p className="mt-0.5 text-sm text-[var(--color-fg-tertiary)]">{tc('com.ov.beforeHint')}</p>
          <ul className="mt-4 space-y-3" data-testid="com-before-enforcement">
            {overview.beforeEnforcement.map(check => (
              <li key={check.check} className="flex items-start gap-3" data-testid={`com-check-${check.check}`}>
                {check.ok ? <CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-success-600)]" /> : <CircleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-warning-600)]" />}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--color-fg-primary)]">{tc(`com.check.${check.check}`)} <Badge tone={check.ok ? 'success' : 'warning'}>{tc(check.ok ? 'com.check.ok' : 'com.check.todo')}</Badge></p>
                  {!check.ok && <p className="mt-0.5 text-sm text-[var(--color-fg-tertiary)]">{detailOf(check)}</p>}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {launch && (
        <RequestDialog title={tc('com.launch.title')} kind="launch_date_set" note={tc('com.launch.hint')} valid={Boolean(date)}
          payload={() => ({ date: new Date(`${date}T00:00:00+03:00`).toISOString() })} onClose={() => setLaunch(false)}
          onSent={() => { setLaunch(false); setSent(true); reload(); }}>
          <Field label={tc('com.launch.date')} required><Input type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="com-launch-field" /></Field>
        </RequestDialog>
      )}
    </div>
  );
}

/* ── Plans ────────────────────────────────────────────────────────────────── */

type PlansData = { plans: Plan[]; billingPeriods: string[]; features: Feature[] };

export function PlansSection() {
  const { token, tc, canPrepare } = useCom();
  const [type, setType] = useState<PartnerType>('gym');
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: 'plan' } | { kind: 'draft'; plan: Plan; version: PlanVersion | null; copyFrom: PlanVersion | null }
    | { kind: 'publish'; plan: Plan; version: PlanVersion } | { kind: 'retireVersion'; plan: Plan; version: PlanVersion }
    | { kind: 'retirePlan'; plan: Plan } | { kind: 'makeDefault'; plan: Plan } | { kind: 'compare'; plan: Plan; a: PlanVersion } | { kind: 'view'; plan: Plan; version: PlanVersion } | null>(null);
  if (!token) return null;
  return (
    <Loadable<PlansData> tc={tc} testId="com-plans" deps={[token]}
      load={async () => { const [p, f] = await Promise.all([commercialApi.plans(token), commercialApi.features(token)]); return { plans: p.plans, billingPeriods: p.billingPeriods, features: f.features }; }}>
      {(data, reload) => {
        const done = (text: string) => { setDialog(null); setNotice(text); reload(); };
        const plans = data.plans.filter(p => p.partnerType === type);
        return (
          <div className="space-y-4">
            {!canPrepare && <Alert tone="info">{tc('com.readOnly')}</Alert>}
            {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Tabs idBase="com-plan-type" label={tc('com.plans.field.partnerType')} value={type} onChange={setType}
                items={PARTNER_TYPES.map(p => ({ key: p, label: tc(`com.pt.${p}`), count: data.plans.filter(x => x.partnerType === p && x.status === 'active').length }))} />
              {canPrepare && <Button size="sm" onClick={() => setDialog({ kind: 'plan' })} data-testid="com-plan-new"><Plus className="h-4 w-4" />{tc('com.plans.new')}</Button>}
            </div>
            {!plans.length && <EmptyState title={tc('com.plans.empty')} />}
            {plans.map(plan => (
              <Card key={plan.id} data-testid={`com-plan-${plan.key}`}>
                <CardContent className="space-y-3 p-0">
                  <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-[var(--color-fg-primary)]">{plan.name} <span className="font-mono text-xs font-normal text-[var(--color-fg-tertiary)]">{plan.key}</span></h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-fg-tertiary)]">
                        {plan.isDefault && <Badge tone="brand">{tc('com.plans.default')}</Badge>}
                        {plan.purpose === 'simulation' && <Badge tone="warning">{tc('com.plans.simulation')}</Badge>}
                        {plan.status === 'retired' && <StateBadge state="retired" tc={tc} />}
                        <span>{tc('com.plans.rank', { n: plan.rank })}</span>
                        <span data-testid={`com-plan-current-${plan.key}`}>{plan.currentVersion ? tc('com.plans.current', { n: plan.currentVersion }) : tc('com.plans.noCurrent')}</span>
                        {plan.pendingRequestId && <Badge tone="warning">{tc('com.plans.underReview')}</Badge>}
                      </div>
                    </div>
                    {canPrepare && plan.status === 'active' && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'draft', plan, version: null, copyFrom: plan.versions.find(v => v.status === 'approved') ?? null })} data-testid={`com-draft-new-${plan.key}`}>{tc('com.plans.newDraft')}</Button>
                        {!plan.isDefault && plan.purpose !== 'simulation' && plan.currentVersion !== null && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'makeDefault', plan })} data-testid={`com-plan-default-${plan.key}`}>{tc('com.plans.makeDefault')}</Button>}
                        {!plan.isDefault && !plan.pendingRequestId && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'retirePlan', plan })} data-testid={`com-plan-retire-${plan.key}`}>{tc('com.plans.retire')}</Button>}
                      </div>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className={tableHead}>
                        <tr>
                          {(['version', 'price', 'trial', 'status', 'dates'] as const).map(c => <th key={c} scope="col" className={th}>{tc(`com.plans.col.${c}`)}</th>)}
                          <th scope="col" className={th} />
                        </tr>
                      </thead>
                      <tbody>
                        {plan.versions.map(v => (
                          <VersionRow key={v.id} plan={plan} v={v} canPrepare={canPrepare} open={setDialog} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            ))}
            {dialog?.kind === 'plan' && <PlanDialog defaultType={type} onClose={() => setDialog(null)} onSaved={() => done(tc('com.saved'))} />}
            {dialog?.kind === 'draft' && <DraftDialog plan={dialog.plan} version={dialog.version} copyFrom={dialog.copyFrom} features={data.features} periods={data.billingPeriods} onClose={() => setDialog(null)} onSaved={() => done(tc('com.saved'))} />}
            {dialog?.kind === 'view' && <DraftDialog plan={dialog.plan} version={dialog.version} copyFrom={null} features={data.features} periods={data.billingPeriods} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} readOnly />}
            {dialog?.kind === 'publish' && (
              <RequestDialog title={tc('com.plans.submit.title', { n: dialog.version.version, plan: dialog.plan.name })} kind="plan_version_publish" effectiveField
                payload={() => ({ versionId: dialog.version.id })} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />
            )}
            {dialog?.kind === 'retireVersion' && (
              <RequestDialog title={`${tc('com.plans.retireVersion')}: ${dialog.plan.name} v${dialog.version.version}`} kind="plan_version_retire" note={tc('com.warn.subscribers_keep_this_version')}
                payload={() => ({ versionId: dialog.version.id })} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />
            )}
            {dialog?.kind === 'retirePlan' && (
              <RequestDialog title={`${tc('com.plans.retire')}: ${dialog.plan.name}`} kind="plan_retire" payload={() => ({ planId: dialog.plan.id })} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />
            )}
            {dialog?.kind === 'makeDefault' && (
              <RequestDialog title={tc('com.plans.makeDefault.title', { plan: dialog.plan.name, type: tc(`com.pt.${dialog.plan.partnerType}`) })} kind="default_plan_set" note={tc('com.plans.makeDefault.note')}
                payload={() => ({ planId: dialog.plan.id })} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />
            )}
            {dialog?.kind === 'compare' && <CompareDialog plan={dialog.plan} first={dialog.a} onClose={() => setDialog(null)} />}
          </div>
        );
      }}
    </Loadable>
  );
}

function VersionRow({ plan, v, canPrepare, open }: { plan: Plan; v: PlanVersion; canPrepare: boolean; open: (d: never) => void }) {
  const { tc, locale } = useCom();
  const set = open as (d: unknown) => void;
  const errors = v.issues?.errors.length ?? 0;
  const wildcard = v.entitlements.features['*'] === true;
  return (
    <tr className={row} data-testid={`com-version-${plan.key}-${v.version}`}>
      <td className={`${td} font-medium tabular-nums`}>v{v.version}</td>
      <td className={`${td} tabular-nums`}>{v.priceTzs > 0 ? `${tzs(v.priceTzs, locale)} · ${tc(`com.period.${v.billingPeriod}`)}` : tc('com.plans.free')}</td>
      <td className={`${td} tabular-nums`}>{tc('com.plans.days', { trial: v.trialDays, grace: v.graceDays })}</td>
      <td className={td}>
        <StateBadge state={v.status} tc={tc} />
        {v.pendingRequestId && <div className="mt-1"><Badge tone="warning">{tc('com.plans.underReview')}</Badge></div>}
        {v.status === 'draft' && errors > 0 && <div className="mt-1 text-xs text-[var(--color-error-700)]" data-testid={`com-version-issues-${plan.key}-${v.version}`}>{tc('com.plans.issues', { n: errors })}</div>}
        {wildcard && <div className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{tc('com.plans.wildcard')}</div>}
      </td>
      <td className={`${td} text-xs`}>{v.effectiveFrom ? (v.effectiveTo ? tc('com.plans.fromTo', { from: day(v.effectiveFrom, locale), to: day(v.effectiveTo, locale) }) : tc('com.plans.from', { from: day(v.effectiveFrom, locale) })) : '—'}</td>
      <td className={`${td} text-right`}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => set({ kind: 'view', plan, version: v })} data-testid={`com-version-view-${plan.key}-${v.version}`}>{tc('com.plans.view')}</Button>
          {plan.versions.length > 1 && <Button size="sm" variant="ghost" onClick={() => set({ kind: 'compare', plan, a: v })} data-testid={`com-version-compare-${plan.key}-${v.version}`}>{tc('com.plans.compare')}</Button>}
          {canPrepare && v.status === 'draft' && !v.pendingRequestId && (
            <>
              <Button size="sm" variant="secondary" onClick={() => set({ kind: 'draft', plan, version: v, copyFrom: null })} data-testid={`com-version-edit-${plan.key}-${v.version}`}>{tc('com.plans.edit')}</Button>
              <Button size="sm" disabled={errors > 0 || plan.purpose === 'simulation'} title={plan.purpose === 'simulation' ? tc('com.plans.simulationHint') : undefined} onClick={() => set({ kind: 'publish', plan, version: v })} data-testid={`com-version-submit-${plan.key}-${v.version}`}>{tc('com.plans.submit')}</Button>
            </>
          )}
          {canPrepare && v.status === 'approved' && !v.pendingRequestId && !plan.isDefault && (
            <Button size="sm" variant="ghost" onClick={() => set({ kind: 'retireVersion', plan, version: v })} data-testid={`com-version-retire-${plan.key}-${v.version}`}>{tc('com.plans.retireVersion')}</Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function PlanDialog({ defaultType, onClose, onSaved }: { defaultType: PartnerType; onClose: () => void; onSaved: () => void }) {
  const { token, tc } = useCom();
  const [f, setF] = useState({ partnerType: defaultType as string, key: '', name: '', nameSw: '', rank: '10' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await commercialApi.createPlan(token, { partnerType: f.partnerType, key: f.key.trim(), name: f.name.trim(), nameSw: f.nameSw.trim() || null, rank: Number(f.rank) });
      onSaved();
    } catch (err) { setError(refusal(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('com.plans.new')} size="md" testId="com-plan-dialog">
      <form onSubmit={save} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="com-form-error">{error}</span></Alert>}
        <Field label={tc('com.plans.field.partnerType')} required>
          <Select value={f.partnerType} onChange={e => setF({ ...f, partnerType: e.target.value })} data-testid="com-plan-type">
            {PARTNER_TYPES.map(p => <option key={p} value={p}>{tc(`com.pt.${p}`)}</option>)}
          </Select>
        </Field>
        <Field label={tc('com.plans.field.key')} hint={tc('com.plans.field.keyHint')} required><Input value={f.key} onChange={e => setF({ ...f, key: e.target.value })} pattern="[a-z0-9_]{2,40}" data-testid="com-plan-key" /></Field>
        <Field label={tc('com.plans.field.name')} required><Input value={f.name} maxLength={60} onChange={e => setF({ ...f, name: e.target.value })} data-testid="com-plan-name" /></Field>
        <Field label={tc('com.plans.field.nameSw')}><Input value={f.nameSw} maxLength={60} onChange={e => setF({ ...f, nameSw: e.target.value })} /></Field>
        <Field label={tc('com.plans.field.rank')} hint={tc('com.plans.field.rankHint')}><Input type="number" min={0} max={1000} value={f.rank} onChange={e => setF({ ...f, rank: e.target.value })} data-testid="com-plan-rank" /></Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={!f.key.trim() || !f.name.trim()} data-testid="com-plan-save">{tc('com.save')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/** A draft version: commercial fields and, feature by feature, what the plan includes. Read-only for other versions. */
function DraftDialog({ plan, version, copyFrom, features, periods, onClose, onSaved, readOnly = false }: {
  plan: Plan; version: PlanVersion | null; copyFrom: PlanVersion | null; features: Feature[]; periods: string[]; onClose: () => void; onSaved: () => void; readOnly?: boolean;
}) {
  const { token, tc } = useCom();
  const base = version ?? copyFrom;
  const [price, setPrice] = useState(String(base?.priceTzs ?? 0));
  const [period, setPeriod] = useState(base?.billingPeriod ?? '');
  const [trial, setTrial] = useState(String(base?.trialDays ?? 0));
  const [grace, setGrace] = useState(String(base?.graceDays ?? 0));
  // "*" (everything) is kept as it is when a version carrying it is copied; it is never added here.
  const [ent, setEnt] = useState<Entitlements>(() => ({ features: { ...(base?.entitlements.features ?? {}) }, limits: { ...(base?.entitlements.limits ?? {}) } }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = features.filter(f => f.partnerTypes.includes(plan.partnerType) && f.status === 'active');
  const setFeature = (key: string, v: string) => setEnt((e) => {
    const next = { ...e.features };
    if (v === '') delete next[key]; else next[key] = v === 'on';
    return { ...e, features: next };
  });
  const setLimit = (key: string, v: string) => setEnt((e) => {
    const next = { ...e.limits };
    if (v.trim() === '' || !Number.isInteger(Number(v))) delete next[key]; else next[key] = Number(v);
    return { ...e, limits: next };
  });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || readOnly) return;
    setBusy(true); setError(null);
    const body = { priceTzs: Number(price), billingPeriod: period || null, trialDays: Number(trial), graceDays: Number(grace), entitlements: ent };
    try {
      if (version) await commercialApi.updateDraft(token, version.id, body); else await commercialApi.createDraft(token, plan.id, body);
      onSaved();
    } catch (err) { setError(refusal(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('com.plans.draft.title', { plan: plan.name })} size="xl" testId="com-draft-dialog">
      <form onSubmit={save} className="space-y-5">
        {error && <Alert tone="error"><span data-testid="com-form-error">{error}</span></Alert>}
        <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={tc('com.plans.draft.price')} hint={tc('com.plans.draft.priceHint')}><Input type="number" min={0} step={1} value={price} onChange={e => setPrice(e.target.value)} data-testid="com-draft-price" /></Field>
          <Field label={tc('com.plans.draft.period')}>
            <Select value={period} onChange={e => setPeriod(e.target.value)} data-testid="com-draft-period">
              <option value="">{tc('com.plans.draft.periodNone')}</option>
              {periods.map(p => <option key={p} value={p}>{tc(`com.period.${p}`)}</option>)}
            </Select>
          </Field>
          <Field label={tc('com.plans.draft.trial')}><Input type="number" min={0} value={trial} onChange={e => setTrial(e.target.value)} data-testid="com-draft-trial" /></Field>
          <Field label={tc('com.plans.draft.grace')}><Input type="number" min={0} value={grace} onChange={e => setGrace(e.target.value)} data-testid="com-draft-grace" /></Field>
        </fieldset>
        <fieldset disabled={readOnly}>
          <legend className="text-sm font-semibold text-[var(--color-fg-primary)]">{tc('com.plans.draft.entitlements')}</legend>
          <p className="mt-0.5 text-xs text-[var(--color-fg-tertiary)]">{tc('com.plans.draft.entitlementsHint')}</p>
          {ent.features['*'] === true && <Alert tone="warning" className="mt-2">{tc('com.warn.wildcard_in_use')}</Alert>}
          <ul className="mt-3 divide-y divide-[var(--color-border-secondary)] rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)]">
            {mine.map(f => (
              <li key={f.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <label htmlFor={`com-ent-${f.key}`} className="min-w-0 text-sm">
                  <span className="font-medium text-[var(--color-fg-primary)]">{f.nameEn}</span>{' '}
                  <span className="font-mono text-xs text-[var(--color-fg-tertiary)]">{f.key}</span>
                  {f.availability !== 'implemented' && <span className="ml-2"><Badge tone="warning">{tc('com.plans.draft.planned')}</Badge></span>}
                </label>
                {f.entitlementType === 'boolean' ? (
                  <Select id={`com-ent-${f.key}`} size="sm" className="w-44" value={f.key in ent.features ? (ent.features[f.key] ? 'on' : 'off') : ''} onChange={e => setFeature(f.key, e.target.value)} data-testid={`com-ent-${f.key}`}>
                    <option value="">{tc('com.plans.draft.notSet')}</option>
                    <option value="on">{tc('com.plans.draft.on')}</option>
                    <option value="off">{tc('com.plans.draft.off')}</option>
                  </Select>
                ) : (
                  <Input id={`com-ent-${f.key}`} size="sm" className="w-44" type="number" min={-1} step={1} placeholder={tc('com.plans.draft.notSet')} title={tc('com.plans.draft.limitHint')}
                    value={f.key in ent.limits ? String(ent.limits[f.key]) : ''} onChange={e => setLimit(f.key, e.target.value)} data-testid={`com-ent-${f.key}`} />
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[var(--color-fg-tertiary)]">{tc('com.plans.draft.limitHint')}</p>
        </fieldset>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc(readOnly ? 'com.close' : 'com.cancel')}</Button>
          {!readOnly && <Button type="submit" loading={busy} data-testid="com-draft-save">{tc('com.save')}</Button>}
        </DialogFooter>
      </form>
    </Dialog>
  );
}

function CompareDialog({ plan, first, onClose }: { plan: Plan; first: PlanVersion; onClose: () => void }) {
  const { token, tc } = useCom();
  const others = plan.versions.filter(v => v.id !== first.id);
  const [other, setOther] = useState(others[0]?.id ?? '');
  if (!token) return null;
  const show = (v: unknown) => (v === null || v === undefined ? '—' : v === true ? tc('com.yes') : v === false ? tc('com.no') : v === -1 ? tc('com.unlimited') : String(v));
  return (
    <Dialog open onClose={onClose} title={tc('com.plans.compare.title')} size="lg" testId="com-compare-dialog">
      <div className="space-y-4">
        <Field label={`v${first.version} ↔`}>
          <Select value={other} onChange={e => setOther(e.target.value)} data-testid="com-compare-other">
            {others.map(v => <option key={v.id} value={v.id}>v{v.version} ({v.status})</option>)}
          </Select>
        </Field>
        {other && (
          <Loadable tc={tc} deps={[first.id, other]} load={() => commercialApi.compare(token, first.id, other)}>
            {cmp => (!cmp.fields.length && !cmp.entitlements.length ? <p className="text-sm" data-testid="com-compare-same">{tc('com.plans.compare.same')}</p> : (
              <table className="w-full text-sm" data-testid="com-compare-table">
                <thead className={tableHead}><tr><th scope="col" className={th} /><th scope="col" className={th}>v{cmp.a.version}</th><th scope="col" className={th}>v{cmp.b.version}</th></tr></thead>
                <tbody>
                  {cmp.fields.map(f => <tr key={f.field} className={row}><th scope="row" className={`${td} text-left font-medium`}>{f.field}</th><td className={td}>{show(f.a)}</td><td className={td}>{show(f.b)}</td></tr>)}
                  {cmp.entitlements.map(f => <tr key={`${f.kind}:${f.key}`} className={row}><th scope="row" className={`${td} text-left font-medium`}>{f.name ?? f.key}</th><td className={td}>{show(f.a)}</td><td className={td}>{show(f.b)}</td></tr>)}
                </tbody>
              </table>
            ))}
          </Loadable>
        )}
        <DialogFooter><Button variant="secondary" onClick={onClose}>{tc('com.close')}</Button></DialogFooter>
      </div>
    </Dialog>
  );
}

/* ── Feature registry ─────────────────────────────────────────────────────── */

export function FeaturesSection() {
  const { token, tc, canPrepare } = useCom();
  const [editing, setEditing] = useState<Feature | 'new' | null>(null);
  const [changing, setChanging] = useState<Feature | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-features" deps={[token]} load={() => commercialApi.features(token)}>
      {(data, reload) => (
        <div className="space-y-4">
          {!canPrepare && <Alert tone="info">{tc('com.readOnly')}</Alert>}
          {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.feat.plannedNote')}</p>
            {canPrepare && <Button size="sm" onClick={() => setEditing('new')} data-testid="com-feature-new"><Plus className="h-4 w-4" />{tc('com.feat.new')}</Button>}
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm" data-testid="com-features-table">
                <thead className={tableHead}>
                  <tr>{(['feature', 'for', 'type', 'default', 'availability'] as const).map(c => <th key={c} scope="col" className={th}>{tc(`com.feat.col.${c}`)}</th>)}<th scope="col" className={th} /></tr>
                </thead>
                <tbody>
                  {data.features.map(f => (
                    <tr key={f.key} className={row} data-testid={`com-feature-${f.key}`}>
                      <td className={td}>
                        <div className="font-medium text-[var(--color-fg-primary)]">{f.nameEn} {f.status === 'retired' && <StateBadge state="retired" tc={tc} />} {f.neverGated && <Badge tone="gray">{tc('com.feat.neverGated')}</Badge>}</div>
                        <div className="font-mono text-xs text-[var(--color-fg-tertiary)]">{f.key}</div>
                        {f.description && <div className="mt-0.5 text-xs text-[var(--color-fg-tertiary)]">{f.description}</div>}
                      </td>
                      <td className={td}>{f.partnerTypes.map(p => tc(`com.pt.${p}`)).join(', ')}</td>
                      <td className={td}>{f.entitlementType === 'boolean' ? tc('com.feat.type.boolean') : tc('com.feat.type.limit', { unit: f.unit ?? '' })}{f.limitKind && <div className="text-xs text-[var(--color-fg-tertiary)]">{tc(`com.feat.limitKind.${f.limitKind}`)}</div>}</td>
                      <td className={td}>{tc(f.defaultAccess === 'included' ? 'com.yes' : 'com.no')}</td>
                      <td className={td}>
                        <Badge tone={f.availability === 'implemented' ? (f.availableNow ? 'success' : 'info') : 'warning'}>{tc(f.availability === 'implemented' ? 'com.feat.implemented' : 'com.feat.planned')}</Badge>
                        {f.availability === 'implemented' && !f.availableNow && f.releaseFlag && <div className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{tc('com.feat.switchOff', { flag: f.releaseFlag })}</div>}
                      </td>
                      <td className={`${td} text-right`}>{canPrepare && (
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button size="sm" variant="secondary" onClick={() => setEditing(f)} data-testid={`com-feature-edit-${f.key}`} aria-label={`${tc('com.feat.edit')}: ${f.nameEn}`}>{tc('com.feat.edit')}</Button>
                          <Button size="sm" variant="ghost" onClick={() => setChanging(f)} data-testid={`com-feature-change-${f.key}`} aria-label={`${tc('com.feat.change')}: ${f.nameEn}`}>{tc('com.feat.change')}</Button>
                        </div>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          {editing && <FeatureDialog feature={editing === 'new' ? null : editing} categories={data.categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice(tc('com.saved')); reload(); }} />}
          {changing && <FeatureChangeDialog feature={changing} onClose={() => setChanging(null)} onSent={() => { setChanging(null); setNotice(tc('com.sent')); reload(); }} />}
        </div>
      )}
    </Loadable>
  );
}

function FeatureDialog({ feature, categories, onClose, onSaved }: { feature: Feature | null; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const { token, tc } = useCom();
  const [f, setF] = useState({
    key: feature?.key ?? '', nameEn: feature?.nameEn ?? '', nameSw: feature?.nameSw ?? '', description: feature?.description ?? '', category: feature?.category ?? categories[0],
    entitlementType: feature?.entitlementType ?? 'boolean', unit: feature?.unit ?? '', partnerTypes: feature?.partnerTypes ?? (['gym'] as PartnerType[]),
    defaultAccess: feature?.defaultAccess ?? 'excluded', availability: feature?.availability ?? 'planned', status: feature?.status ?? 'active', dependsOn: (feature?.dependsOn ?? []).join(', '), reason: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true); setError(null);
    const body: Record<string, unknown> = {
      nameEn: f.nameEn.trim(), nameSw: f.nameSw.trim() || null, description: f.description.trim() || null, category: f.category, partnerTypes: f.partnerTypes,
      unit: f.entitlementType === 'limit' ? f.unit.trim() || null : null, reason: f.reason.trim() || undefined,
      // What a feature grants (covered by "everything", built, retired, who it applies to once made) is changed by an approved request.
      ...(feature ? {} : { dependsOn: f.dependsOn.split(',').map(s => s.trim()).filter(Boolean) }),
    };
    if (feature) delete body.partnerTypes;
    try {
      if (feature) await commercialApi.updateFeature(token, feature.key, body);
      else await commercialApi.createFeature(token, { ...body, key: f.key.trim(), entitlementType: f.entitlementType });
      onSaved();
    } catch (err) { setError(refusal(tc, err)); setBusy(false); }
  };
  const toggle = (p: PartnerType) => setF(x => ({ ...x, partnerTypes: x.partnerTypes.includes(p) ? x.partnerTypes.filter(y => y !== p) : [...x.partnerTypes, p] }));
  return (
    <Dialog open onClose={onClose} title={feature ? `${tc('com.feat.edit')}: ${feature.nameEn}` : tc('com.feat.new')} size="lg" testId="com-feature-dialog">
      <form onSubmit={save} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="com-form-error">{error}</span></Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('com.feat.field.key')} hint={tc('com.feat.field.keyHint')} required><Input value={f.key} disabled={Boolean(feature)} onChange={e => setF({ ...f, key: e.target.value })} data-testid="com-feature-key" /></Field>
          <Field label={tc('com.feat.field.type')} required>
            <Select value={f.entitlementType} disabled={Boolean(feature)} onChange={e => setF({ ...f, entitlementType: e.target.value as 'boolean' | 'limit' })} data-testid="com-feature-type">
              <option value="boolean">{tc('com.feat.type.boolean')}</option>
              <option value="limit">{tc('com.feat.type.limit', { unit: '…' })}</option>
            </Select>
          </Field>
          <Field label={tc('com.feat.field.nameEn')} required><Input value={f.nameEn} maxLength={80} onChange={e => setF({ ...f, nameEn: e.target.value })} data-testid="com-feature-name" /></Field>
          <Field label={tc('com.feat.field.nameSw')}><Input value={f.nameSw} maxLength={80} onChange={e => setF({ ...f, nameSw: e.target.value })} /></Field>
          <Field label={tc('com.feat.field.category')}>
            <Select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{categories.map(c => <option key={c} value={c}>{c}</option>)}</Select>
          </Field>
          {f.entitlementType === 'limit' && <Field label={tc('com.feat.field.unit')}><Input value={f.unit} maxLength={30} onChange={e => setF({ ...f, unit: e.target.value })} /></Field>}
        </div>
        {!feature && (
          <fieldset>
            <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.feat.field.partnerTypes')}</legend>
            <div className="mt-2 flex flex-wrap gap-4">
              {PARTNER_TYPES.map(p => <Checkbox key={p} checked={f.partnerTypes.includes(p)} onChange={() => toggle(p)} label={tc(`com.pt.${p}`)} />)}
            </div>
          </fieldset>
        )}
        <Field label={tc('com.feat.field.description')}><Textarea rows={2} maxLength={300} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
        {!feature && <Field label={tc('com.feat.field.dependsOn')}><Input value={f.dependsOn} onChange={e => setF({ ...f, dependsOn: e.target.value })} /></Field>}
        <p className="text-xs text-[var(--color-fg-tertiary)]">{tc(feature ? 'com.feat.change.note' : 'com.feat.newNote')}</p>
        {feature && <Field label={tc('com.reason')} hint={tc('com.reasonHint')}><Input value={f.reason} maxLength={500} onChange={e => setF({ ...f, reason: e.target.value })} data-testid="com-feature-reason" /></Field>}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={!f.nameEn.trim() || !f.partnerTypes.length || (!feature && !f.key.trim())} data-testid="com-feature-save">{tc('com.save')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
