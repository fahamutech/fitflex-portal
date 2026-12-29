'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Info, PowerOff, RefreshCw, ShieldOff } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../../app/providers';
import type { MessageKey } from '@/lib/i18n';
import { addDays, eatToday, isYmd, ymdLabel } from '@/lib/promotions';
import { REASON_MAX } from '@/lib/admin-reason';
import { fmt } from '@/lib/vendor';
import {
  AcquisitionOverview, AppDistribution, BUILD_LABEL_MAX, DISTRIBUTION_FIELDS, DistributionEditable, DistributionField, DistributionForm, EXPIRY_TONE, GrowthCounts, HEARD_VIA, IosChannel,
  MAX_RANGE_DAYS, TEXT_MAX, changesOf, dateTimeLabel, fieldRefusal, formOf, formProblems, growthApi, iosTarget, isFeatureDisabled, isForbidden, isNothingToChange, isReasonRefusal,
  isVersionConflict, isVersionMissing, loadErrorKey, num, rangeDays, refusalKey, share,
} from '@/lib/growth';
import {
  Alert, Badge, Button, Card, CardContent, CardHeader, Checkbox, EmptyState, ErrorState, Field, Input, KeyValueList, MetricCard, PageHeader, Select, SkeletonTable,
  TabPanel, Table, Tabs, TBody, Td, Textarea, Th, THead, Tr, useToast,
} from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';

type TabKey = 'overview' | 'campaigns' | 'partners' | 'distribution';
const TABS: TabKey[] = ['overview', 'campaigns', 'partners', 'distribution'];
const PRESETS: Array<{ days: number; key: MessageKey }> = [{ days: 7, key: 'growth.range.last7' }, { days: 30, key: 'growth.range.last30' }, { days: 90, key: 'growth.range.last90' }];
const LIMITS: MessageKey[] = ['growth.limits.clicks', 'growth.limits.web', 'growth.limits.attribution', 'growth.limits.installs', 'growth.limits.revenue'];
type LoadError = { kind: 'disabled' } | { kind: 'forbidden' } | { kind: 'error'; key: MessageKey };
const loadError = (err: unknown): LoadError => (isFeatureDisabled(err) ? { kind: 'disabled' } : isForbidden(err) ? { kind: 'forbidden' } : { kind: 'error', key: loadErrorKey(err) });

// Chart series: design-system tokens, told apart by line style as well as colour.
const SERIES = [
  { key: 'visits', label: 'growth.series.visits', stroke: 'var(--color-brand-600)', dash: undefined },
  { key: 'storeClicks', label: 'growth.series.storeClicks', stroke: 'var(--color-info-600)', dash: '6 3' },
  { key: 'registrations', label: 'growth.series.registrations', stroke: 'var(--color-warning-600)', dash: '2 3' },
] as const;
const GRID = 'var(--color-border-secondary)';
const INK = 'var(--color-fg-quaternary)';

/**
 * Growth & acquisition: the join-page funnel, campaign and partner tables, and the app distribution links.
 * The tab and the date range are in the URL. Nothing is saved without a review, a reason and a confirmation.
 */
export function GrowthCentre() {
  const { token, user, t, hasPermission } = useApp();
  const [sp, setSp] = useState<URLSearchParams>(() => new URLSearchParams());
  const [synced, setSynced] = useState(false);
  const [data, setData] = useState<AcquisitionOverview | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => { setSp(new URLSearchParams(window.location.search)); setSynced(true); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const update = (mut: (q: URLSearchParams) => void) => {
    const q = new URLSearchParams(sp.toString());
    mut(q);
    const qs = q.toString();
    history.pushState(null, '', qs ? `?${qs}` : window.location.pathname);
    setSp(q);
  };

  const allowed = !!token && user?.userType === 'admin' && hasPermission('growth');
  const rawTab = sp.get('tab') as TabKey | null;
  const tab: TabKey = rawTab && TABS.includes(rawTab) ? rawTab : 'overview';
  const today = eatToday();
  const rawFrom = sp.get('from'); const rawTo = sp.get('to');
  const to = isYmd(rawTo) ? rawTo : today;
  const from = isYmd(rawFrom) ? rawFrom : addDays(to, -29);
  const badRange = from > to || rangeDays(from, to) > MAX_RANGE_DAYS;
  const needsOverview = tab !== 'distribution';

  const load = useCallback(async (live: () => boolean) => {
    if (!token) return;
    if (badRange) { setData(null); setError({ kind: 'error', key: 'growth.range.invalid' }); return; }
    setError(null);
    try {
      const out = await growthApi.overview(token, { from, to });
      if (live()) setData(out);
    } catch (err) { if (live()) { setError(loadError(err)); setData(null); } }
  }, [token, from, to, badRange]);
  useEffect(() => {
    if (!synced || !allowed || !needsOverview) return;
    let live = true;
    setData(null);
    load(() => live);
    return () => { live = false; };
  }, [load, tick, synced, allowed, needsOverview]);

  if (!token || user?.userType !== 'admin') return null;
  if (!hasPermission('growth')) {
    return <div data-testid="growth-forbidden"><EmptyState pageHeading icon={<ShieldOff className="h-6 w-6" aria-hidden />} title={t('growth.forbidden.title')} body={t('growth.forbidden.body')} /></div>;
  }

  const activePreset = PRESETS.find(p => to === today && from === addDays(today, -(p.days - 1)))?.days;

  return (
    <div className="space-y-6" data-testid="growth-page">
      <PageHeader title={t('growth.title')} description={t('growth.description')}
        actions={needsOverview ? <Button variant="secondary" size="sm" onClick={() => setTick(n => n + 1)} data-testid="growth-refresh"><RefreshCw className="h-4 w-4" aria-hidden />{t('growth.refresh')}</Button> : undefined} />

      <Tabs<TabKey> idBase="growth" label={t('growth.tabs.label')} value={tab}
        items={TABS.map(k => ({ key: k, label: t(`growth.tab.${k}` as MessageKey) }))}
        onChange={k => update(q => { if (k === 'overview') q.delete('tab'); else q.set('tab', k); })} />

      {needsOverview && (
        <>
          <Card>
            <CardContent className="space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <Field label={t('growth.range.from')}><Input type="date" value={from} max={to} onChange={e => e.target.value && update(q => { q.set('from', e.target.value); q.set('to', to); })} data-testid="growth-from" /></Field>
                <Field label={t('growth.range.to')}><Input type="date" value={to} min={from} max={today} onChange={e => e.target.value && update(q => { q.set('from', from); q.set('to', e.target.value); })} data-testid="growth-to" /></Field>
                <div className="flex flex-wrap gap-1 rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] p-1" role="group" aria-label={t('growth.range.presets')}>
                  {PRESETS.map(p => (
                    <button key={p.days} type="button" aria-pressed={activePreset === p.days} data-testid={`growth-preset-${p.days}`}
                      onClick={() => update(q => { q.set('to', today); q.set('from', addDays(today, -(p.days - 1))); })}
                      className={`min-h-10 rounded-md px-3 py-1.5 text-sm ${activePreset === p.days ? 'bg-[var(--color-bg-primary)] font-semibold shadow-sm' : 'text-[var(--color-fg-tertiary)]'}`}>{t(p.key)}</button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-[var(--color-fg-quaternary)]">{t('growth.range.note')}</p>
            </CardContent>
          </Card>

          {error?.kind === 'disabled' && <ServerOff />}
          {error?.kind === 'forbidden' && <Alert tone="warning"><span data-testid="growth-server-forbidden">{t('growth.forbidden.body')}</span></Alert>}
          {error?.kind === 'error' && (
            <Alert tone="error"><span className="flex flex-wrap items-center justify-between gap-2" data-testid="growth-error">{t(error.key)}
              <Button size="sm" variant="secondary" onClick={() => setTick(n => n + 1)} data-testid="growth-retry">{t('growth.retry')}</Button></span></Alert>
          )}
          {!data && !error && <div aria-busy="true" aria-label={t('growth.loading')} data-testid="growth-loading"><SkeletonTable rows={5} columns={6} /></div>}
        </>
      )}

      <TabPanel idBase="growth" tabKey="overview" active={tab === 'overview'} className="space-y-6">
        {data && <Overview data={data} />}
      </TabPanel>
      <TabPanel idBase="growth" tabKey="campaigns" active={tab === 'campaigns'} className="space-y-6">
        {data && (
          <>
            <LimitsNotice />
            <GroupTable trust={data.attributionTrust} smallGroupMin={data.smallGroupMin} testId="growth-campaigns" title={t('growth.campaigns.title')} hint={t('growth.campaigns.hint')} empty={t('growth.campaigns.empty')}
              rows={data.campaigns ?? []} dims={[['source', 'growth.col.source'], ['medium', 'growth.col.medium'], ['campaign', 'growth.col.campaign']]} />
          </>
        )}
      </TabPanel>
      <TabPanel idBase="growth" tabKey="partners" active={tab === 'partners'} className="space-y-6">
        {data && (
          <>
            <LimitsNotice />
            <GroupTable trust={data.attributionTrust} smallGroupMin={data.smallGroupMin} testId="growth-partners" title={t('growth.partners.title')} hint={t('growth.partners.hint')} empty={t('growth.partners.empty')}
              rows={data.partners ?? []} dims={[['partner', 'growth.col.partner'], ['ref', 'growth.col.ref']]} />
          </>
        )}
      </TabPanel>
      <TabPanel idBase="growth" tabKey="distribution" active={tab === 'distribution'} className="space-y-6">
        <Distribution />
      </TabPanel>
    </div>
  );
}

/** The server's ACQUISITION_GATEWAY switch is off (404 feature_disabled): a plain state, not an error. */
function ServerOff() {
  const { t } = useApp();
  return <div data-testid="growth-server-off"><EmptyState icon={<PowerOff className="h-6 w-6" aria-hidden />} title={t('growth.disabled.title')} body={t('growth.disabled.body')} /></div>;
}

/** What the figures cannot tell you. Always shown next to them, in the reader's language. */
function LimitsNotice() {
  const { t } = useApp();
  return (
    <div role="note" className="flex gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-secondary)] p-4 text-sm" data-testid="growth-limits">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-fg-tertiary)]" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium">{t('growth.limits.title')}</p>
        <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--color-fg-tertiary)]">
          {LIMITS.map(k => <li key={k}>{t(k)}</li>)}
        </ul>
      </div>
    </div>
  );
}

function Tile({ id, label, value, sub }: { id: string; label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-4" data-testid={`growth-tile-${id}`}>
      <p className="text-sm text-[var(--color-fg-tertiary)]">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-2xl" data-testid={`growth-value-${id}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs [overflow-wrap:anywhere] text-[var(--color-fg-quaternary)]" data-testid={`growth-sub-${id}`}>{sub}</p>}
    </div>
  );
}

function Overview({ data }: { data: AcquisitionOverview }) {
  const { t } = useApp();
  const web = data.web; const platform = web?.byPlatform; const reg = data.registrations; const f = data.attributedFunnel;
  const storeClicks = Number(web?.androidClicks || 0) + Number(web?.iosTestflightClicks || 0) + Number(web?.iosAppStoreClicks || 0);
  const ofVisits = (n: number | undefined) => fmt(t('growth.tile.shareOfVisits'), { pct: share(n, web?.visits) });
  const ofTotal = (n: number | undefined) => fmt(t('growth.reg.ofTotal'), { pct: share(n, reg?.total) });
  const trend = (data.trend ?? []).map(d => ({ day: d.day, visits: d.visits ?? 0, storeClicks: d.storeClicks ?? 0, registrations: d.registrations ?? 0 }));
  const anyTrend = trend.some(d => d.visits > 0 || d.storeClicks > 0 || d.registrations > 0);
  const steps: Array<{ key: 'registered' | 'checkedIn' | 'paid'; count: number }> = [
    { key: 'registered', count: Number(f?.registered || 0) }, { key: 'checkedIn', count: Number(f?.checkedIn || 0) }, { key: 'paid', count: Number(f?.paid || 0) },
  ];
  const heard = [...(data.heardVia ?? [])].sort((a, b) => b.count - a.count);
  const heardTotal = heard.reduce((s, h) => s + Number(h.count || 0), 0);
  const heardLabel = (v: string) => ((HEARD_VIA as readonly string[]).includes(v) ? t(`growth.heard.${v}` as MessageKey) : v.replace(/_/g, ' '));

  return (
    <>
      <LimitsNotice />

      <section aria-labelledby="growth-web-h" className="space-y-3">
        <h2 id="growth-web-h" className="font-semibold">{t('growth.web.title')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="growth-headline">
          <div data-testid="growth-card-visits"><MetricCard wrapLabel label={t('growth.tile.visits')} value={num(web?.visits)} sub={fmt(t('growth.tile.visitsSub'), { desktop: num(platform?.desktop), other: num(platform?.other) })} /></div>
          <div data-testid="growth-card-android"><MetricCard wrapLabel label={t('growth.tile.android')} value={num(platform?.android)} sub={ofVisits(platform?.android)} /></div>
          <div data-testid="growth-card-ios"><MetricCard wrapLabel label={t('growth.tile.ios')} value={num(platform?.ios)} sub={ofVisits(platform?.ios)} /></div>
          <div data-testid="growth-card-storeClicks"><MetricCard wrapLabel label={t('growth.tile.storeClicks')} value={num(storeClicks)} sub={t('growth.tile.storeClicksSub')} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-testid="growth-clicks">
          <Tile id="androidClicks" label={t('growth.tile.androidClicks')} value={num(web?.androidClicks)} />
          <Tile id="testflightClicks" label={t('growth.tile.testflightClicks')} value={num(web?.iosTestflightClicks)} />
          <Tile id="appStoreClicks" label={t('growth.tile.appStoreClicks')} value={num(web?.iosAppStoreClicks)} />
          <Tile id="partnerClicks" label={t('growth.tile.partnerClicks')} value={num(web?.partnerClicks)} />
          <Tile id="leads" label={t('growth.tile.leads')} value={num(web?.leads)} />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader><h2 className="font-semibold">{t('growth.reg.title')}</h2></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3" data-testid="growth-registrations">
              <Tile id="regTotal" label={t('growth.reg.total')} value={num(reg?.total)} />
              <Tile id="regAttributed" label={t('growth.reg.attributed')} value={num(reg?.attributed)} sub={ofTotal(reg?.attributed)} />
              <Tile id="regSelfReported" label={t('growth.reg.selfReported')} value={num(reg?.selfReported)} sub={ofTotal(reg?.selfReported)} />
              <Tile id="regUnattributed" label={t('growth.reg.unattributed')} value={num(reg?.unattributed)} sub={ofTotal(reg?.unattributed)} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><div><h2 className="font-semibold">{t('growth.funnel.title')}</h2><p className="mt-1 text-xs text-[var(--color-fg-quaternary)]">{t('growth.funnel.hint')}</p></div></CardHeader>
          <CardContent>
            {steps[0].count === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="growth-funnel-empty">{t('growth.funnel.empty')}</p> : (
              <ol className="space-y-3" data-testid="growth-funnel">
                {steps.map((s, i) => (
                  <li key={s.key} data-testid={`growth-funnel-${s.key}`}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0">{t(`growth.funnel.${s.key}` as MessageKey)}</span>
                      <span className="shrink-0 tabular-nums"><span className="font-semibold" data-testid={`growth-funnel-count-${s.key}`}>{num(s.count)}</span>
                        {i > 0 && <span className="ml-2 text-xs text-[var(--color-fg-quaternary)]" data-testid={`growth-funnel-pct-${s.key}`}>{fmt(t('growth.funnel.ofPrevious'), { pct: share(s.count, steps[i - 1].count) })}</span>}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-[var(--color-bg-tertiary)]" aria-hidden>
                      <div className="h-2 rounded-full bg-[var(--color-brand-600)]" style={{ width: `${Math.max(s.count > 0 ? 2 : 0, Math.min(100, Math.round((s.count / steps[0].count) * 100)))}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('growth.trend.title')}</h2></CardHeader>
        <CardContent>
          {!anyTrend ? <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="growth-trend-empty">{t('growth.trend.empty')}</p> : (
            <>
              <div role="img" aria-label={t('growth.trend.table')} className="h-[260px] w-full" data-testid="growth-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ left: -12, right: 8, top: 8 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="day" tickFormatter={d => String(d).slice(5)} tick={{ fontSize: 11, fill: INK }} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK }} tickLine={false} axisLine={false} />
                    <Tooltip labelFormatter={v => ymdLabel(String(v))} />
                    {SERIES.map(s => <Line key={s.key} type="monotone" name={t(s.label)} dataKey={s.key} stroke={s.stroke} strokeWidth={2} strokeDasharray={s.dash} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--color-fg-tertiary)]" aria-hidden>
                {SERIES.map(s => <li key={s.key} className="flex items-center gap-2"><svg width="22" height="8"><line x1="0" y1="4" x2="22" y2="4" stroke={s.stroke} strokeWidth="2" strokeDasharray={s.dash} /></svg>{t(s.label)}</li>)}
              </ul>
              <table className="sr-only" data-testid="growth-trend-table">
                <caption>{t('growth.trend.table')}</caption>
                <thead><tr><th>{t('growth.trend.day')}</th>{SERIES.map(s => <th key={s.key}>{t(s.label)}</th>)}</tr></thead>
                <tbody>{trend.map(d => <tr key={d.day}><td>{d.day}</td><td>{d.visits}</td><td>{d.storeClicks}</td><td>{d.registrations}</td></tr>)}</tbody>
              </table>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><h2 className="font-semibold">{t('growth.heard.title')}</h2><p className="mt-1 text-xs text-[var(--color-fg-quaternary)]">{t('growth.heard.hint')}</p></div></CardHeader>
        <CardContent>
          {heard.length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="growth-heard-empty">{t('growth.heard.empty')}</p> : (
            <ul className="space-y-2 text-sm" data-testid="growth-heard">
              {heard.map(h => (
                <li key={h.heardVia} className="flex items-baseline justify-between gap-3" data-testid={`growth-heard-${h.heardVia}`}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{heardLabel(h.heardVia)}</span>
                  <span className="shrink-0 tabular-nums"><span className="font-semibold">{num(h.count)}</span><span className="ml-2 text-xs text-[var(--color-fg-quaternary)]">{share(h.count, heardTotal)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

const MEASURES = ['visits', 'storeClicks', 'registered', 'checkedIn', 'paid'] as const;
type SortKey = string;

/**
 * Campaign or partner rows: the naming columns, the five counts and the click rate. Sorted in the browser.
 * A check-in or payment count the server withheld (null: a group under `smallGroupMin` registrations) is drawn as
 * "Not shown", never as 0, and always sorts after the rows that have a number.
 */
function GroupTable<R extends GrowthCounts>({ rows, dims, title, hint, empty, testId, trust, smallGroupMin }: {
  rows: R[]; dims: Array<[key: keyof R & string, label: MessageKey]>; title: string; hint: string; empty: string; testId: string;
  /** The server's `attributionTrust`. */
  trust?: string;
  smallGroupMin?: number;
}) {
  const { t } = useApp();
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'visits', dir: 'desc' });
  const rate = (r: R) => (Number(r.visits || 0) > 0 ? Number(r.storeClicks || 0) / Number(r.visits) : -1);
  const sorted = useMemo(() => {
    const measure = (MEASURES as readonly string[]).includes(sort.key);
    // null: a withheld count. It has no place in the order, so it goes last whichever way the column is sorted.
    const value = (r: R): number | string | null => {
      if (sort.key === 'clickRate') return rate(r);
      const v = r[sort.key as keyof R];
      if (measure) return v == null ? null : Number(v);
      return String(v ?? '');
    };
    return [...rows].sort((a, b) => {
      const x = value(a); const y = value(b);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.dir === 'asc' ? c : -c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const anyHidden = rows.some(r => r.checkedIn == null || r.paid == null);
  const knownMin = typeof smallGroupMin === 'number' && smallGroupMin > 0;
  const hiddenWhy = knownMin ? fmt(t('growth.hidden.why'), { n: smallGroupMin }) : t('growth.hidden.whySmall');
  // Everything about accounts in these tables is what each visitor's device said about itself, unless the server says otherwise.
  const clientAsserted = trust === undefined || trust === 'client_asserted';
  const head = (key: SortKey, label: string, numeric: boolean) => {
    const active = sort.key === key;
    return (
      <Th key={key} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={numeric ? '!text-right' : undefined}>
        <button type="button" title={fmt(t('growth.col.sortBy'), { column: label })} data-testid={`${testId}-sort-${key}`}
          onClick={() => setSort(s => ({ key, dir: s.key === key ? (s.dir === 'asc' ? 'desc' : 'asc') : numeric ? 'desc' : 'asc' }))}
          className="inline-flex min-h-10 items-center gap-1 font-[inherit] uppercase tracking-[inherit] hover:text-[var(--color-fg-primary)]">
          {label}{active && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
        </button>
      </Th>
    );
  };
  return (
    <Card>
      <CardContent className="p-0">
        <div className="border-b border-[var(--color-border-secondary)] px-4 py-3">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-xs text-[var(--color-fg-quaternary)]">{hint}</p>
          {clientAsserted && (
            <div role="note" data-testid={`${testId}-trust`}
              className="mt-3 flex items-start gap-2 rounded-[var(--radius-lg)] border border-[var(--color-warning-300)] bg-[var(--color-warning-50)] px-3 py-2 text-xs text-[var(--color-warning-700)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p><span className="font-semibold">{t('growth.trust.title')}.</span> {t('growth.trust.body')}</p>
            </div>
          )}
        </div>
        {rows.length === 0 ? <p className="p-10 text-center text-sm text-[var(--color-fg-quaternary)]" data-testid={`${testId}-empty`}>{empty}</p> : (
          <>
          <Table aria-label={title} wrapperClassName="rounded-none border-0" className="min-w-[860px]" data-testid={`${testId}-table`}>
            <THead><Tr>
              {dims.map(([k, label]) => head(k, t(label), false))}
              {MEASURES.map(m => head(m, t(`growth.col.${m}` as MessageKey), true))}
              {head('clickRate', t('growth.col.clickRate'), true)}
            </Tr></THead>
            <TBody>
              {sorted.map((r, i) => (
                <Tr key={`${dims.map(([k]) => String(r[k] ?? '')).join('|')}|${i}`} data-testid={`${testId}-row`}>
                  {dims.map(([k], n) => {
                    const v = r[k] as string | null;
                    return <Td key={k} className={`max-w-[16rem] [overflow-wrap:anywhere] ${n === 0 ? 'font-medium' : ''}`}>{v ? v : <span className="text-[var(--color-fg-quaternary)]">{t('growth.none')}</span>}</Td>;
                  })}
                  {MEASURES.map(m => (
                    <Td key={m} className="text-right tabular-nums" data-testid={`${testId}-cell-${m}`}>
                      {r[m] == null
                        ? <span title={hiddenWhy} data-hidden="true" className="cursor-help whitespace-nowrap text-[var(--color-fg-quaternary)] underline decoration-dotted underline-offset-4">{t('growth.hidden')}</span>
                        : num(r[m])}
                    </Td>
                  ))}
                  <Td className="text-right tabular-nums" data-testid={`${testId}-cell-clickRate`}>{share(r.storeClicks, r.visits)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          {anyHidden && (
            <p className="border-t border-[var(--color-border-secondary)] px-4 py-3 text-xs text-[var(--color-fg-tertiary)]" data-testid={`${testId}-hidden-note`}>
              {knownMin ? fmt(t('growth.hidden.note'), { n: smallGroupMin }) : t('growth.hidden.noteSmall')}
            </p>
          )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

const CHANNELS: IosChannel[] = ['testflight', 'app_store', 'none'];
const IOS_ROUTING: DistributionField[] = ['iosChannel', 'iosAvailable', 'iosTestflightUrl', 'iosAppStoreUrl'];
const ANDROID_ROUTING: DistributionField[] = ['androidUrl', 'androidAvailable'];

/** App links: what the join page uses now, the form that changes it, and who changed what before. */
function Distribution() {
  const { token, t, locale } = useApp();
  const toast = useToast();
  const [data, setData] = useState<AppDistribution | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState<DistributionForm | null>(null);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<string, MessageKey>>>({});
  const [formNote, setFormNote] = useState<MessageKey | null>(null);
  /** The field a 'growth.err.serverField' note is about, when the form has no place of its own to mark it. */
  const [noteField, setNoteField] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Set when this copy of the form can no longer be saved and must be reloaded: the message that says why. */
  const [conflict, setConflict] = useState<MessageKey | null>(null);

  useEffect(() => {
    if (!token) return;
    let live = true;
    setData(null); setError(null);
    growthApi.distribution(token).then(d => { if (live) setData(d); }).catch(err => { if (live) setError(loadError(err)); });
    return () => { live = false; };
  }, [token, tick]);

  const closeForm = () => { setForm(null); setReason(''); setChecked(false); setServerErrors({}); setFormNote(null); setConfirming(false); };
  const reload = () => { closeForm(); setConflict(null); setTick(n => n + 1); };

  if (error?.kind === 'disabled') return <ServerOff />;
  if (error?.kind === 'forbidden') return <Alert tone="warning"><span data-testid="growth-server-forbidden">{t('growth.forbidden.body')}</span></Alert>;
  if (error) return <div data-testid="growth-dist-error"><ErrorState title={t(error.key)} onRetry={() => setTick(n => n + 1)} retryLabel={t('growth.retry')} /></div>;
  if (!data) return <div aria-busy="true" aria-label={t('growth.loading')} data-testid="growth-dist-loading"><SkeletonTable rows={5} columns={2} /></div>;

  const channelLabel = (c: IosChannel | null | undefined) => t(`growth.channel.${CHANNELS.includes(c as IosChannel) ? c : 'none'}` as MessageKey);
  const link = (url: string | null | undefined, testId: string) => (url
    ? <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-[var(--color-fg-brand)] underline-offset-4 hover:underline" data-testid={testId}>{url}</a>
    : <span className="text-[var(--color-fg-quaternary)]" data-testid={testId}>{t('growth.dist.noLink')}</span>);
  const availability = (on: boolean, testId: string) => <Badge tone={on ? 'success' : 'gray'} dot><span data-testid={testId}>{t(on ? 'growth.dist.available' : 'growth.dist.unavailable')}</span></Badge>;
  const text = (v: string | null | undefined) => (v ? <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{v}</span> : <span className="text-[var(--color-fg-quaternary)]">{t('growth.dist.noText')}</span>);
  const state = data.expiry?.state ?? 'unknown';
  const days = data.expiry?.daysLeft;
  // "1 day left" has its own wording in both languages; every other count uses the {days} form.
  const oneDay = days === 1;
  const expiryLabel = oneDay && state !== 'expired' && state !== 'unknown'
    ? t('growth.expiry.left.one')
    : fmt(t(`growth.expiry.${state}` as MessageKey), { days: days ?? '—' });
  const expiryAlert: { tone: 'warning' | 'error'; key: MessageKey } | null =
    state === 'expired' ? { tone: 'error', key: 'growth.expiry.alert.expired' }
    : state === 'warn_7' ? { tone: 'error', key: 'growth.expiry.alert.warn_7' }
    : state === 'warn_14' ? { tone: 'warning', key: 'growth.expiry.alert.warn_14' }
    : state === 'unknown' && data.iosChannel === 'testflight' ? { tone: 'warning', key: 'growth.expiry.alert.unknown' }
    : null;
  const active = iosTarget(data);

  // ── The edit form ──
  const problems = form ? formProblems(form) : {};
  const changes = form ? changesOf(data, form) : {};
  const changed = Object.keys(changes) as DistributionField[];
  const reasonMissing = !reason.trim();
  const fieldError = (f: DistributionField) => {
    const k = serverErrors[f] ?? (checked ? problems[f] : undefined);
    return k ? fmt(t(k), { max: f === 'testflightBuildLabel' ? BUILD_LABEL_MAX : TEXT_MAX }) : undefined;
  };
  // Any edit clears what the server said about the last attempt: it was about values that have now changed.
  const set = <K extends keyof DistributionForm>(k: K, v: DistributionForm[K]) => { setForm(cur => (cur ? { ...cur, [k]: v } : cur)); setServerErrors(e => ({ reason: e.reason })); setFormNote(null); };
  /** A free-text field's help: where it is shown, then how much of the server's limit is used. */
  const textHint = (key: MessageKey, f: 'maintenanceEn' | 'maintenanceSw' | 'iosInstructionsEn' | 'iosInstructionsSw') => (
    <>{t(key)} <span data-testid={`growth-edit-count-${f}`}>{fmt(t('growth.edit.charCount'), { used: form ? form[f].length : 0, max: TEXT_MAX })}</span></>
  );
  const review = () => {
    setChecked(true); setServerErrors({});
    if (Object.keys(problems).length || reasonMissing) { setFormNote('growth.edit.fixErrors'); return; }
    if (!changed.length) { setFormNote('growth.edit.noChanges'); return; }
    setFormNote(null); setConfirming(true);
  };
  const save = async () => {
    if (!token || !form) return;
    setSaving(true);
    try {
      await growthApi.saveDistribution(token, changes, reason.trim(), data.version);
      toast.success(t('growth.saved'));
      closeForm();
      setTick(n => n + 1);
    } catch (err) {
      setConfirming(false);
      const refused = fieldRefusal(err);
      if (isVersionConflict(err)) setConflict('growth.err.conflict');
      else if (isVersionMissing(err)) setConflict('growth.err.versionMissing');
      else if (isNothingToChange(err)) setFormNote('growth.err.nothingToChange');
      else if (refused) {
        const key = refusalKey(refused.code, refused.field);
        if (refused.field && key) { setServerErrors({ [refused.field]: key }); setFormNote('growth.edit.fixErrors'); }
        // A field with no place of its own on the form (a tick box, or one this page does not know): name it in the note.
        else if (refused.field) { setNoteField(fieldLabel(refused.field)); setFormNote('growth.err.serverField'); }
        else setFormNote('growth.err.save');
      } else if (isReasonRefusal(err)) { setServerErrors({ reason: 'growth.err.reasonRequired' }); setFormNote('growth.edit.fixErrors'); }
      else if (isFeatureDisabled(err) || isForbidden(err)) setError(loadError(err));
      else setFormNote('growth.err.save');
    } finally { setSaving(false); }
  };

  const merged: DistributionEditable = { ...data, ...changes };
  const iosAfter = iosTarget(merged);
  const consequences: string[] = [];
  if (changed.some(f => IOS_ROUTING.includes(f))) {
    consequences.push(!iosAfter ? t('growth.confirm.iosNone') : fmt(t(iosAfter.channel === 'testflight' ? 'growth.confirm.iosTestflight' : 'growth.confirm.iosAppStore'), { url: iosAfter.url }));
  }
  if (changed.some(f => ANDROID_ROUTING.includes(f))) {
    consequences.push(merged.androidAvailable && merged.androidUrl ? fmt(t('growth.confirm.androidLink'), { url: merged.androidUrl }) : t('growth.confirm.androidNone'));
  }

  const historyValue = (field: string, v: unknown): string => {
    if (v == null || v === '') return t('growth.history.empty.value');
    if (typeof v === 'boolean') return t(v ? 'growth.history.yes' : 'growth.history.no');
    if (field === 'iosChannel') return channelLabel(v as IosChannel);
    if (field === 'lastVerifiedAt') return dateTimeLabel(String(v), locale);
    if (field === 'testflightBuildExpiresAt') return dateTimeLabel(String(v), locale, false);
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  };
  const fieldLabel = (f: string) => ((DISTRIBUTION_FIELDS as string[]).includes(f) ? t(`growth.field.${f}` as MessageKey) : f);

  return (
    <>
      {expiryAlert && <Alert tone={expiryAlert.tone}><span data-testid="growth-expiry-alert">{fmt(t(oneDay && (expiryAlert.key === 'growth.expiry.alert.warn_7' || expiryAlert.key === 'growth.expiry.alert.warn_14') ? `${expiryAlert.key}.one` as MessageKey : expiryAlert.key), { days: days ?? '—' })}</span></Alert>}
      {conflict && (
        <Alert tone="error"><span className="flex flex-wrap items-center justify-between gap-2" data-testid="growth-conflict">{t(conflict)}
          <Button size="sm" variant="secondary" onClick={reload} data-testid="growth-conflict-reload">{t('growth.err.reload')}</Button></span></Alert>
      )}

      <Card data-testid="growth-dist">
        <CardHeader>
          <div className="flex w-full flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold">{t('growth.dist.title')}</h2>
              <p className="mt-1 text-xs text-[var(--color-fg-quaternary)]" data-testid="growth-dist-version">
                {data.updatedAt
                  ? fmt(t('growth.dist.hint'), { version: data.version, when: dateTimeLabel(data.updatedAt, locale), who: data.updatedBy ?? t('growth.history.unknownActor') })
                  : fmt(t('growth.dist.hintNever'), { version: data.version })}
              </p>
            </div>
            {!form && !conflict && <Button variant="secondary" size="sm" onClick={() => { setForm(formOf(data)); setChecked(false); }} data-testid="growth-edit-open">{t('growth.edit.open')}</Button>}
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <section aria-labelledby="growth-android-h">
              <h3 id="growth-android-h" className="mb-2 text-sm font-semibold">{t('growth.dist.android')}</h3>
              <KeyValueList items={[
                { label: t('growth.dist.androidLink'), value: link(data.androidUrl, 'growth-dist-android-url') },
                { label: t('growth.dist.availability'), value: availability(!!data.androidAvailable, 'growth-dist-android-available') },
              ]} />
            </section>
            <section aria-labelledby="growth-ios-h">
              <h3 id="growth-ios-h" className="mb-2 text-sm font-semibold">{t('growth.dist.ios')}</h3>
              <KeyValueList items={[
                { label: t('growth.dist.iosChannel'), value: <Badge tone={data.iosChannel === 'none' ? 'gray' : 'brand'}><span data-testid="growth-dist-ios-channel">{channelLabel(data.iosChannel)}</span></Badge> },
                { label: t('growth.dist.iosLink'), value: link(active?.url, 'growth-dist-ios-active-url') },
                { label: t('growth.dist.availability'), value: availability(!!data.iosAvailable, 'growth-dist-ios-available') },
                { label: t('growth.dist.testflightLink'), value: link(data.iosTestflightUrl, 'growth-dist-testflight-url') },
                { label: t('growth.dist.appStoreLink'), value: link(data.iosAppStoreUrl, 'growth-dist-appstore-url') },
                { label: t('growth.dist.build'), value: data.testflightBuildLabel || '—' },
                { label: t('growth.dist.buildExpiry'), value: (
                  <span className="flex flex-wrap items-center gap-2">
                    {data.testflightBuildExpiresAt && <span>{dateTimeLabel(data.testflightBuildExpiresAt, locale, false)}</span>}
                    <Badge tone={EXPIRY_TONE[state] ?? 'gray'} dot><span data-testid="growth-expiry-badge">{expiryLabel}</span></Badge>
                  </span>
                ) },
              ]} />
            </section>
          </div>
          <KeyValueList items={[{ label: t('growth.dist.lastVerified'), value: <span data-testid="growth-dist-verified">{data.lastVerifiedAt ? dateTimeLabel(data.lastVerifiedAt, locale) : t('growth.dist.neverVerified')}</span> }]} />
          <section aria-labelledby="growth-texts-h">
            <h3 id="growth-texts-h" className="mb-2 text-sm font-semibold">{t('growth.dist.texts')}</h3>
            <KeyValueList items={[
              { label: t('growth.field.maintenanceEn'), value: text(data.maintenanceEn) },
              { label: t('growth.field.maintenanceSw'), value: text(data.maintenanceSw) },
              { label: t('growth.field.iosInstructionsEn'), value: text(data.iosInstructionsEn) },
              { label: t('growth.field.iosInstructionsSw'), value: text(data.iosInstructionsSw) },
            ]} />
          </section>
        </CardContent>
      </Card>

      {form && (
        <Card data-testid="growth-edit">
          <CardHeader><div><h2 className="font-semibold">{t('growth.edit.title')}</h2><p className="mt-1 text-xs text-[var(--color-fg-quaternary)]">{t('growth.edit.intro')}</p></div></CardHeader>
          <CardContent>
            <form className="space-y-5" noValidate onSubmit={e => { e.preventDefault(); review(); }}>
              <div className="grid gap-4 lg:grid-cols-2">
                <Field label={t('growth.edit.androidUrl')} hint={t('growth.edit.androidUrlHint')} error={fieldError('androidUrl')}>
                  <Input type="url" inputMode="url" value={form.androidUrl} onChange={e => set('androidUrl', e.target.value)} data-testid="growth-edit-androidUrl" />
                </Field>
                <Checkbox checked={form.androidAvailable} onChange={e => set('androidAvailable', e.target.checked)} label={t('growth.edit.androidAvailable')} description={t('growth.edit.androidAvailableHint')} data-testid="growth-edit-androidAvailable" />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Field label={t('growth.edit.iosChannel')} hint={t('growth.edit.iosChannelHint')} error={fieldError('iosChannel')}>
                  <Select value={form.iosChannel} onChange={e => set('iosChannel', e.target.value as IosChannel)} data-testid="growth-edit-iosChannel">
                    {CHANNELS.map(c => <option key={c} value={c}>{channelLabel(c)}</option>)}
                  </Select>
                </Field>
                <Checkbox checked={form.iosAvailable} onChange={e => set('iosAvailable', e.target.checked)} label={t('growth.edit.iosAvailable')} description={t('growth.edit.iosAvailableHint')} data-testid="growth-edit-iosAvailable" />
                <Field label={t('growth.edit.testflightUrl')} hint={t('growth.edit.testflightUrlHint')} error={fieldError('iosTestflightUrl')}>
                  <Input type="url" inputMode="url" value={form.iosTestflightUrl} onChange={e => set('iosTestflightUrl', e.target.value)} data-testid="growth-edit-iosTestflightUrl" />
                </Field>
                <Field label={t('growth.edit.appStoreUrl')} hint={t('growth.edit.appStoreUrlHint')} error={fieldError('iosAppStoreUrl')}>
                  <Input type="url" inputMode="url" value={form.iosAppStoreUrl} onChange={e => set('iosAppStoreUrl', e.target.value)} data-testid="growth-edit-iosAppStoreUrl" />
                </Field>
                <Field label={t('growth.edit.buildLabel')} hint={fmt(t('growth.edit.buildLabelHint'), { max: BUILD_LABEL_MAX })} error={fieldError('testflightBuildLabel')}>
                  <Input value={form.testflightBuildLabel} maxLength={BUILD_LABEL_MAX} onChange={e => set('testflightBuildLabel', e.target.value)} data-testid="growth-edit-buildLabel" />
                </Field>
                <Field label={t('growth.edit.buildExpires')} hint={t('growth.edit.buildExpiresHint')} error={fieldError('testflightBuildExpiresAt')}>
                  <Input type="date" value={form.testflightBuildExpiresOn} onChange={e => set('testflightBuildExpiresOn', e.target.value)} data-testid="growth-edit-buildExpires" />
                </Field>
              </div>
              <Checkbox checked={form.verifiedNow} onChange={e => set('verifiedNow', e.target.checked)} label={t('growth.edit.verifiedNow')} description={t('growth.edit.verifiedNowHint')} data-testid="growth-edit-verifiedNow" />
              <div className="grid gap-4 lg:grid-cols-2">
                <Field label={t('growth.edit.maintenanceEn')} hint={textHint('growth.edit.maintenanceHint', 'maintenanceEn')} error={fieldError('maintenanceEn')}>
                  <Textarea rows={3} maxLength={TEXT_MAX} value={form.maintenanceEn} onChange={e => set('maintenanceEn', e.target.value)} data-testid="growth-edit-maintenanceEn" />
                </Field>
                <Field label={t('growth.edit.maintenanceSw')} hint={textHint('growth.edit.maintenanceHint', 'maintenanceSw')} error={fieldError('maintenanceSw')}>
                  <Textarea rows={3} maxLength={TEXT_MAX} value={form.maintenanceSw} onChange={e => set('maintenanceSw', e.target.value)} data-testid="growth-edit-maintenanceSw" />
                </Field>
                <Field label={t('growth.edit.instructionsEn')} hint={textHint('growth.edit.instructionsHint', 'iosInstructionsEn')} error={fieldError('iosInstructionsEn')}>
                  <Textarea rows={3} maxLength={TEXT_MAX} value={form.iosInstructionsEn} onChange={e => set('iosInstructionsEn', e.target.value)} data-testid="growth-edit-instructionsEn" />
                </Field>
                <Field label={t('growth.edit.instructionsSw')} hint={textHint('growth.edit.instructionsHint', 'iosInstructionsSw')} error={fieldError('iosInstructionsSw')}>
                  <Textarea rows={3} maxLength={TEXT_MAX} value={form.iosInstructionsSw} onChange={e => set('iosInstructionsSw', e.target.value)} data-testid="growth-edit-instructionsSw" />
                </Field>
              </div>
              <Field required label={t('growth.edit.reason')} hint={t('growth.edit.reasonHint')}
                error={serverErrors.reason ? t(serverErrors.reason) : checked && reasonMissing ? t('growth.err.reasonRequired') : undefined}>
                <Textarea rows={2} maxLength={REASON_MAX} value={reason} onChange={e => { setReason(e.target.value); setServerErrors(s => ({ ...s, reason: undefined })); setFormNote(null); }} data-testid="growth-edit-reason" />
              </Field>
              {formNote && <Alert tone={formNote === 'growth.edit.noChanges' || formNote === 'growth.err.nothingToChange' ? 'info' : 'error'}><span data-testid="growth-edit-note">{fmt(t(formNote), { field: noteField })}</span></Alert>}
              <div className="flex flex-wrap gap-3">
                <Button type="submit" variant="primary" disabled={saving || !!conflict} data-testid="growth-edit-review">{t('growth.edit.review')}</Button>
                <Button type="button" variant="secondary" disabled={saving} onClick={closeForm} data-testid="growth-edit-cancel">{t('growth.edit.cancel')}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog open={confirming} tone="primary" busy={saving} onClose={() => { if (!saving) setConfirming(false); }} onConfirm={save}
        title={t('growth.confirm.title')} confirmLabel={t('growth.confirm.save')}
        description={(
          <div className="space-y-3 text-left" data-testid="growth-confirm">
            {consequences.map(c => <p key={c} className="font-medium text-[var(--color-fg-primary)] [overflow-wrap:anywhere]" data-testid="growth-confirm-consequence">{c}</p>)}
            <div>
              <p>{t('growth.confirm.changes')}</p>
              <ul className="mt-1 list-disc pl-4" data-testid="growth-confirm-fields">{changed.map(f => <li key={f}>{fieldLabel(f)}</li>)}</ul>
            </div>
            <p>{t('growth.confirm.immediate')}</p>
          </div>
        )} />

      <Card data-testid="growth-history">
        <CardHeader><h2 className="font-semibold">{t('growth.history.title')}</h2></CardHeader>
        <CardContent>
          {(data.history ?? []).length === 0 ? <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="growth-history-empty">{t('growth.history.empty')}</p> : (
            <ol className="divide-y divide-[var(--color-border-secondary)]">
              {(data.history ?? []).map((h, i) => {
                const before = h.before ?? {}; const after = h.after ?? {};
                const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
                return (
                  <li key={`${h.at}-${i}`} className="space-y-1 py-3 text-sm first:pt-0 last:pb-0" data-testid="growth-history-entry">
                    <p className="font-medium [overflow-wrap:anywhere]">{fmt(t('growth.history.by'), { who: h.actor ?? t('growth.history.unknownActor'), when: dateTimeLabel(h.at, locale) })}</p>
                    <p className="text-[var(--color-fg-tertiary)] [overflow-wrap:anywhere]">{h.reason || t('growth.history.noReason')}</p>
                    {fields.length === 0 ? <p className="text-xs text-[var(--color-fg-quaternary)]">{t('growth.history.noFields')}</p> : (
                      <ul className="space-y-0.5 text-xs text-[var(--color-fg-tertiary)]">
                        {fields.map(k => (
                          <li key={k} className="[overflow-wrap:anywhere]" data-testid="growth-history-change">
                            <span className="font-medium text-[var(--color-fg-secondary)]">{fieldLabel(k)}:</span> {historyValue(k, before[k])} → {historyValue(k, after[k])}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </CardContent>
      </Card>
    </>
  );
}
