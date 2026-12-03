'use client';
import { PARTNER_ACCOUNT } from '@/lib/flags';
import { EmptyState, PageHeader, Spinner } from '@/components/shared';
import { PartnerAccount } from '@/components/partner-account';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

/** Vendor and vendor staff: their own details and sign-in contacts (the app's Edit details and Mobile number and email). Flag NEXT_PUBLIC_PARTNER_ACCOUNT. */
export default function VendorAccountPage() {
  const { token, t } = useApp();
  const vendor = useVendor();
  if (!PARTNER_ACCOUNT) return <EmptyState title={t('pa.off.title')} body={t('pa.off.body')} />;
  if (!token || vendor.status !== 'ready') return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pa.title')} description={t('pa.subtitle')} />
      <PartnerAccount />
    </div>
  );
}
