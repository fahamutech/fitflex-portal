'use client';
import { PARTNER_COMMERCIAL_CENTRE } from '@/lib/flags';
import { EmptyState, PageHeader, Spinner } from '@/components/shared';
import { PartnerCommercialCentre } from '@/components/partner-centre';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

/** A vendor's Plans & billing; vendor staff see what the business's plan includes, never money. Flag NEXT_PUBLIC_PARTNER_COMMERCIAL_CENTRE. */
export default function VendorBillingPage() {
  const { token, t, user } = useApp();
  const vendor = useVendor();
  if (!PARTNER_COMMERCIAL_CENTRE) return <EmptyState title={t('pcc.off.title')} body={t('pcc.off.body')} />;
  if (!token || vendor.status !== 'ready') return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pcc.title')} description={user?.userType === 'vendor_staff' ? t('pcc.subtitle.staff') : t('pcc.subtitle')} />
      <PartnerCommercialCentre />
    </div>
  );
}
