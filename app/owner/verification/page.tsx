'use client';
import { PARTNER_VERIFICATION } from '@/lib/flags';
import { Alert, EmptyState, PageHeader } from '@/components/shared';
import { PartnerVerification } from '@/components/partner-verification';
import { FirstCampaignCard } from '@/components/loyalty-campaigns/first-campaign';
import { useApp } from '../../providers';

/** Gym owner: their own verification record (the app's Verification centre). Gym staff have none. Flag NEXT_PUBLIC_PARTNER_VERIFICATION. */
export default function OwnerVerificationPage() {
  const { token, user, t } = useApp();
  if (!PARTNER_VERIFICATION) return <EmptyState title={t('pv.off.title')} body={t('pv.off.body')} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pv.title')} description={t('pv.subtitle')} />
      {!token ? null : user?.userType !== 'gym_operator'
        ? <div data-testid="pv-owner-only"><Alert tone="info">{t('pv.ownerOnly')}</Alert></div>
        : <><FirstCampaignCard onboarding /><PartnerVerification kind="gym" /></>}
    </div>
  );
}
