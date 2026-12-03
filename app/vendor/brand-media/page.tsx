'use client';
import { PARTNER_OWN_MEDIA } from '@/lib/flags';
import { EmptyState, PageHeader, Spinner } from '@/components/shared';
import { PartnerOwnMedia } from '@/components/partner-own-media';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

/** Vendor and vendor staff: the shop's home photo and logo (the app's page). Who may change them is the server's call. Flag NEXT_PUBLIC_PARTNER_OWN_MEDIA. */
export default function VendorBrandMediaPage() {
  const { token, t } = useApp();
  const vendor = useVendor();
  if (!PARTNER_OWN_MEDIA) return <EmptyState title={t('pom.off.title')} body={t('pom.off.body')} />;
  if (!token || vendor.status !== 'ready') return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pom.title')} description={t('pom.subtitle')} />
      <PartnerOwnMedia />
    </div>
  );
}
