'use client';
import { PARTNER_VERIFICATION, TRAINER_PORTAL } from '@/lib/flags';
import { EmptyState, PageHeader } from '@/components/shared';
import { PartnerVerification } from '@/components/partner-verification';
import { useApp } from '../../providers';

/**
 * A trainer's own verification record (the app's Verification centre): identity and ID document, certification,
 * payout account and partner agreements, then sending it to FitFlex for review. The same component gyms and vendors
 * use; the server's checklist decides what is asked. Flags NEXT_PUBLIC_TRAINER_PORTAL + NEXT_PUBLIC_PARTNER_VERIFICATION.
 */
export default function TrainerVerificationPage() {
  const { token, t } = useApp();
  if (!TRAINER_PORTAL || !PARTNER_VERIFICATION) return <EmptyState title={t('pv.off.title')} body={t('pv.off.body')} />;
  return (
    <div className="space-y-6" data-testid="tr-verification">
      <PageHeader title={t('pv.title')} description={t('tr.ver.subtitle')} />
      {token ? <PartnerVerification kind="trainer" /> : null}
    </div>
  );
}
