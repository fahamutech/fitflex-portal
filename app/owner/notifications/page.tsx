'use client';
import { PARTNER_INBOX } from '@/lib/flags';
import { EmptyState, PageHeader } from '@/components/shared';
import { PartnerInbox } from '@/components/partner-inbox';
import { useApp } from '../../providers';

/** Gym owner and gym staff: their own notifications (the app's inbox) and the check-in notification switch. Flag NEXT_PUBLIC_PARTNER_INBOX. */
export default function OwnerNotificationsPage() {
  const { token, t } = useApp();
  if (!PARTNER_INBOX) return <EmptyState title={t('pin.off.title')} body={t('pin.off.body')} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('pin.title')} description={t('pin.subtitle')} />
      {token && <PartnerInbox side="gym" />}
    </div>
  );
}
