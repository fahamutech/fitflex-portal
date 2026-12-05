'use client';
import { PARTNER_VERIFICATION } from '@/lib/flags';
import { Alert, EmptyState, PageHeader, Spinner } from '@/components/shared';
import { PartnerVerification } from '@/components/partner-verification';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

/** Vendor business owner: their own verification record (the app's Verification centre). Staff have none. Flag NEXT_PUBLIC_PARTNER_VERIFICATION. */
export default function VendorVerificationPage() {
  const { token, user, t } = useApp();
  const vendor = useVendor();
  if (!PARTNER_VERIFICATION) return <EmptyState title={t('pv.off.title')} body={t('pv.off.body')} />;
  if (!token || vendor.status !== 'ready') return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pv.title')} description={t('pv.subtitle')} />
      {user?.userType !== 'vendor'
        ? <div data-testid="pv-owner-only"><Alert tone="info">{t('pv.ownerOnly')}</Alert></div>
        : <PartnerVerification kind="vendor" />}
    </div>
  );
}
