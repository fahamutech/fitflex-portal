'use client';
import { PARTNER_COMMERCIAL_CENTRE } from '@/lib/flags';
import { EmptyState, PageHeader } from '@/components/shared';
import { PartnerCommercialCentre } from '@/components/partner-centre';
import { useApp } from '../../providers';

/**
 * Gym owner (and, read-only, gym staff): Plans & billing. Flag NEXT_PUBLIC_PARTNER_COMMERCIAL_CENTRE; the server switch
 * PARTNER_COMMERCIAL_CENTRE decides again on every call. Staff see what the gym's plan includes, never money.
 */
export default function OwnerBillingPage() {
  const { token, t, user } = useApp();
  if (!PARTNER_COMMERCIAL_CENTRE) return <EmptyState title={t('pcc.off.title')} body={t('pcc.off.body')} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pcc.title')} description={user?.userType === 'gym_staff' ? t('pcc.subtitle.staff') : t('pcc.subtitle')} />
      {token && <PartnerCommercialCentre />}
    </div>
  );
}
