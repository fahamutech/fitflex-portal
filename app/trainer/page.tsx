'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { money, specialtyNames } from '@/lib/admin-utils';
import { PARTNER_VERIFICATION, TRAINER_PORTAL, TRAINER_REGISTRATION } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { splitAvailability, trainerApi, WEEKDAYS, type TrainerMe } from '@/lib/trainer';
import { errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, CardHeader, EmptyState, Spinner } from '@/components/shared';
import { useApp } from '../providers';

/** A trainer's home in the portal (the app's trainer dashboard): where their profile stands and what members see. Flag NEXT_PUBLIC_TRAINER_PORTAL. */
export default function TrainerHomePage() {
  const { token, t } = useApp();
  const router = useRouter();
  const [me, setMe] = useState<TrainerMe | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setMe(await trainerApi.me(token)); }
    catch (err) {
      // An account that registered on the web but has not filled in its profile yet: back to that step.
      if (TRAINER_REGISTRATION && errorCode(err) === 'trainer_profile_not_found') { router.replace('/trainer/register/'); return; }
      setFailed(true);
    }
  }, [token, router]);
  useEffect(() => { void load(); }, [load]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!me) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const status = me.approvalStatus ?? 'approved';
  const { hours } = splitAvailability(me.availability);
  const weekly = WEEKDAYS.reduce((sum, d) => sum + hours[d].length, 0);
  const gyms = me.gyms ?? [];
  const pending = me.pendingGyms ?? [];
  return (
    <div className="space-y-6" data-testid="tr-home">
      <div>
        <h1 className="text-xl font-semibold text-[var(--color-fg-primary)]" data-testid="tr-hello">{fmt(t('tr.home.title'), { name: me.displayName })}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--color-fg-quaternary)]">
          {t('tr.home.subtitle')}
          <span data-testid="tr-status"><Badge tone={status === 'approved' ? 'success' : status === 'rejected' ? 'danger' : 'warning'}>{t(`tr.status.${status}` as MessageKey)}</Badge></span>
          <Badge tone={me.verified ? 'success' : 'gray'}>{t(me.verified ? 'tr.verified' : 'tr.notVerified')}</Badge>
        </p>
      </div>
      {PARTNER_VERIFICATION && !me.verified && (
        <div data-testid="tr-verify-prompt"><Alert tone="info">{t('tr.ver.next')} <Link className="underline" href="/trainer/verification/">{t('tr.ver.open')}</Link></Alert></div>
      )}
      {status === 'pending_approval' && <Alert tone="info">{t('tr.status.pendingHint')}</Alert>}
      {status === 'rejected' && <Alert tone="warning">{t('tr.status.rejectedHint')}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><h2 className="font-semibold">{t('tr.nav.profile')}</h2></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('tr.home.rate')}</p><p className="font-medium" data-testid="tr-rate">{me.hourlyRateTzs > 0 ? money(me.hourlyRateTzs, me.sessionRateCurrency ?? 'TZS') : t('tr.home.rateNone')}</p></div>
            <div><p className="text-xs text-[var(--color-fg-tertiary)]">{t('tr.home.specialties')}</p><p className="font-medium">{me.specialties?.length ? specialtyNames(me.specialties).join(', ') : t('tr.home.none')}</p></div>
            <Link href="/trainer/profile/"><Button variant="secondary" className="min-h-11" data-testid="tr-edit-profile">{t('tr.home.editProfile')}</Button></Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><h2 className="font-semibold">{t('tr.home.hours')}</h2></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p data-testid="tr-hours-summary">{weekly > 0 ? fmt(t('tr.home.hoursCount'), { n: weekly }) : t('tr.home.hoursNone')}</p>
            <Link href="/trainer/availability/"><Button variant="secondary" className="min-h-11" data-testid="tr-edit-hours">{t('tr.home.editHours')}</Button></Link>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><h2 className="font-semibold">{t('tr.home.gyms')}</h2></CardHeader>
        <CardContent className="space-y-2 text-sm" data-testid="tr-gyms">
          {gyms.length === 0 ? <p className="text-[var(--color-fg-quaternary)]">{t('tr.home.gymsNone')}</p> : <ul className="list-disc pl-5">{gyms.map(g => <li key={g.id}>{g.name}</li>)}</ul>}
          {pending.length > 0 && <p className="text-[var(--color-fg-quaternary)]">{fmt(t('tr.home.pending'), { gyms: pending.map(g => g.name).join(', ') })}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
