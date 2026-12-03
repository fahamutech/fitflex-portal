'use client';
import { PARTNER_INBOX } from '@/lib/flags';
import { EmptyState, PageHeader, Spinner } from '@/components/shared';
import { PartnerInbox } from '@/components/partner-inbox';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

/** Vendor and vendor staff: their own notifications (the app's inbox). Flag NEXT_PUBLIC_PARTNER_INBOX. */
export default function VendorNotificationsPage() {
  const { token, t } = useApp();
  const vendor = useVendor();
  if (!PARTNER_INBOX) return <EmptyState title={t('pin.off.title')} body={t('pin.off.body')} />;
  if (!token || vendor.status !== 'ready') return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pin.title')} description={t('pin.subtitle')} />
      <PartnerInbox side="vendor" />
    </div>
  );
}
