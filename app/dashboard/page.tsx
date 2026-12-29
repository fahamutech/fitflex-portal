'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  CalendarCheck,
  TrendingUp,
  Banknote,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../providers';
import { api, DashboardResponse } from '@/lib/api';
import { money } from '@/lib/admin-utils';
import { eatToday } from '@/lib/vendor';
import { period, shortDay } from '@/lib/settlements';
import { fill } from '@/components/communication-shared';
import { FirstCampaignCard } from '@/components/loyalty-campaigns/first-campaign';
import {
  MetricCard,
  Card,
  CardHeader,
  CardContent,
  Badge,
  PageHeader,
  Alert,
  Spinner,
  Button,
} from '@/components/shared';

export default function DashboardPage() {
  const { token, t } = useApp();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [gymId, setGymId] = useState('');
  const [memberType, setMemberType] = useState<'all' | 'direct' | 'fitflex'>('all');
  // The server reads these as Dar es Salaam days, so the defaults are that calendar's 1st of the month and today.
  const [periodStart, setPeriodStart] = useState(() => `${eatToday().slice(0, 7)}-01`);
  const [periodEnd, setPeriodEnd] = useState(() => eatToday());

  const load = () => {
    if (!token) return;
    setLoading(true);
    api.dashboard(token, { gymId, periodStart, periodEnd, memberType })
      .then(setData)
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [token, gymId, periodStart, periodEnd, memberType]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!token) return null;

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (error) return <Alert tone="error">{t('ownerDash.loadFailed')}</Alert>;
  if (!data)  return null;

  // What FitFlex pays this gym: absent for staff without the payments permission.
  const pay = data.settlement ?? null;
  const activeMemberType = data.memberType ?? memberType;
  const activeMemberTypeLabel =
    activeMemberType === 'direct'
      ? t('dash.memberType.direct')
      : activeMemberType === 'fitflex'
        ? t('dash.memberType.fitflex')
        : t('dash.memberType.all');

  return (
    <div className="space-y-6">

      {/* Page header */}
      <PageHeader
        title={data.gym.name}
        description={fill(t('ownerDash.tierGym'), { tier: data.gym.tier })}
        actions={
          <Button variant="secondary" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {t('admin.action.refresh')}
          </Button>
        }
      />

      <FirstCampaignCard gymId={gymId || data.gym.id} />

      {/* Gym identity strip */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Badge tone="brand" dot>{fill(t('ownerDash.tierBadge'), { tier: data.gym.tier })}</Badge>
          {pay?.rates && (
            <>
              <span className="text-sm text-[var(--color-fg-quaternary)]">·</span>
              <span className="text-sm text-[var(--color-fg-tertiary)]" data-testid="dash-rates">
                {t('dash.pay.rates')}: {money(pay.rates.dailyTzs)} {t('dash.pay.perDay')} · {money(pay.rates.weeklyTzs)} {t('dash.pay.perWeek')} · {money(pay.rates.monthlyTzs)} {t('dash.pay.perMonth')}
              </span>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('dash.periodSettings')}</h2>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1">
            <span className="text-xs font-medium text-[var(--color-fg-secondary)]">{t('dash.gym')}</span>
            <select className="ui-input" value={gymId} onChange={e => setGymId(e.target.value)}>
              <option value="">{t('dash.allGyms')}</option>
              {(data.gyms || [data.gym]).map(g => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-[var(--color-fg-secondary)]">{t('dash.periodStart')}</span>
            <input className="ui-input" type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-[var(--color-fg-secondary)]">{t('dash.periodEnd')}</span>
            <input className="ui-input" type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-[var(--color-fg-secondary)]">{t('dash.memberType')}</span>
            <select className="ui-input" value={memberType} onChange={e => setMemberType(e.target.value as 'all' | 'direct' | 'fitflex')}>
              <option value="all">{t('dash.memberType.all')}</option>
              <option value="direct">{t('dash.memberType.direct')}</option>
              <option value="fitflex">{t('dash.memberType.fitflex')}</option>
            </select>
          </label>
        </CardContent>
      </Card>

      {/* Metric grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard
          label={t('dash.today')}
          value={data.todayCount}
          icon={<CalendarCheck className="h-5 w-5" />}
          sub={t('dash.today.sub')}
        />
        <MetricCard
          label={t('dash.month')}
          value={data.monthVisits}
          icon={<Users className="h-5 w-5" />}
          sub={t('dash.month.sub')}
        />
        {pay && (
          <MetricCard
            label={t('dash.pay.latest')}
            value={<span data-testid="dash-latest">{pay.latest ? money(pay.latest.payableTzs) : t('dash.pay.none')}</span>}
            icon={<Banknote className="h-5 w-5" />}
            sub={pay.latest
              ? `${period(pay.latest)} · ${t(`dash.pay.status.${pay.latest.status}`)}${pay.latest.onHold ? ` · ${t('dash.pay.onHold')}` : ''}`
              : t('dash.pay.noneSub')}
          />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label={t('dash.periodVisits')}
          value={data.periodVisits ?? 0}
          icon={<CalendarCheck className="h-5 w-5" />}
          sub={`${data.periodStart ?? periodStart} - ${data.periodEnd ?? periodEnd}`}
        />
        <MetricCard
          label={t('dash.periodMembers')}
          value={data.periodMembers ?? 0}
          icon={<Users className="h-5 w-5" />}
          sub={activeMemberTypeLabel}
        />
        <MetricCard
          label={t('dash.directMembers')}
          value={data.directMembers ?? 0}
          icon={<Users className="h-5 w-5" />}
          sub={`${data.directVisits ?? 0} ${t('dash.visits')}`}
        />
        <MetricCard
          label={t('dash.fitflexMembers')}
          value={data.fitflexMembers ?? 0}
          icon={<TrendingUp className="h-5 w-5" />}
          sub={`${data.fitflexVisits ?? 0} ${t('dash.visits')}`}
        />
        {data.passMembers != null && (
          <MetricCard
            label={t('dash.passMembers')}
            value={<span data-testid="dash-pass-members">{data.passMembers}</span>}
            icon={<Users className="h-5 w-5" />}
            sub={<span data-testid="dash-pass-visits">{`${data.passVisits ?? 0} ${t('dash.visits')}`}</span>}
          />
        )}
      </div>

      {data.overall && (
        <Card>
          <CardHeader>
            <h2 className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('dash.overallPerformance')}</h2>
          </CardHeader>
          <CardContent className="grid gap-y-3 sm:grid-cols-3 text-sm">
            <div>
              <dt className="text-[var(--color-fg-quaternary)]">{t('dash.gyms')}</dt>
              <dd className="mt-0.5 font-medium text-[var(--color-fg-primary)]">{data.overall.gymCount}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-fg-quaternary)]">{t('dash.totalVisits')}</dt>
              <dd className="mt-0.5 font-medium text-[var(--color-fg-primary)]">{data.overall.totalVisits}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-fg-quaternary)]">{t('dash.uniqueMembers')}</dt>
              <dd className="mt-0.5 font-medium text-[var(--color-fg-primary)]">{data.overall.uniqueMembers}</dd>
            </div>
          </CardContent>
        </Card>
      )}

      {pay && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <MetricCard
              label={t('dash.pay.awaiting')}
              value={<span data-testid="dash-awaiting">{money(pay.awaitingPaymentTzs)}</span>}
              icon={<Banknote className="h-5 w-5" />}
              sub={t('dash.pay.awaitingSub')}
            />
            <MetricCard
              label={t('dash.pay.lastPaid')}
              value={pay.lastPaid ? money(pay.lastPaid.payableTzs) : t('dash.pay.noPayment')}
              icon={<TrendingUp className="h-5 w-5" />}
              sub={pay.lastPaid ? `${period(pay.lastPaid)}${pay.lastPaid.paidAt ? ` · ${shortDay(pay.lastPaid.paidAt)}` : ''}` : undefined}
            />
          </div>

          <Card>
            <CardHeader>
              <h2 className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('dash.pay.how')}</h2>
              <Link href="/owner/statements" className="text-sm font-medium text-[var(--color-brand-700)] hover:underline">{t('dash.pay.viewStatements')}</Link>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-[var(--color-fg-tertiary)]">
              {!pay.rates && <Alert tone="warning">{t('dash.pay.noRates')}</Alert>}
              <p>{t('dash.pay.howBody')}</p>
            </CardContent>
          </Card>
        </>
      )}

    </div>
  );
}
