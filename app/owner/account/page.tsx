'use client';
import { PARTNER_ACCOUNT } from '@/lib/flags';
import { EmptyState, PageHeader } from '@/components/shared';
import { PartnerAccount } from '@/components/partner-account';
import { useApp } from '../../providers';

/** Gym owner and gym staff: their own details and sign-in contacts (the app's Edit details and Mobile number and email). Flag NEXT_PUBLIC_PARTNER_ACCOUNT. */
export default function OwnerAccountPage() {
  const { token, t } = useApp();
  if (!PARTNER_ACCOUNT) return <EmptyState title={t('pa.off.title')} body={t('pa.off.body')} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pa.title')} description={t('pa.subtitle')} />
      {token && <PartnerAccount />}
    </div>
  );
}
