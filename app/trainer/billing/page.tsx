'use client';
import { PARTNER_COMMERCIAL_CENTRE } from '@/lib/flags';
import { EmptyState, PageHeader } from '@/components/shared';
import { PartnerCommercialCentre } from '@/components/partner-centre';
import { useApp } from '../../providers';

/** A trainer's Plans & billing (the trainer is their own billing-account owner). Flag NEXT_PUBLIC_PARTNER_COMMERCIAL_CENTRE. */
export default function TrainerBillingPage() {
  const { token, t } = useApp();
  if (!PARTNER_COMMERCIAL_CENTRE) return <EmptyState title={t('pcc.off.title')} body={t('pcc.off.body')} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pcc.title')} description={t('pcc.subtitle')} />
      {token && <PartnerCommercialCentre />}
    </div>
  );
}
