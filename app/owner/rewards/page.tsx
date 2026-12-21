'use client';
import { PartnerRewards } from '@/components/loyalty-partner';
import { LOYALTY_PARTNER_REDEMPTION } from '@/lib/flags';
import NotFound from '../../not-found';

// FitFlex Rewards · M6e partner portal redemption. Without NEXT_PUBLIC_LOYALTY_PARTNER_REDEMPTION=true at build time the
// page is the portal's not-found page and makes no request. Gym staff without `loyalty_redeem` see the no-access state;
// the server checks the permission and the gym again on every call.
export default function OwnerRewardsPage() {
  if (!LOYALTY_PARTNER_REDEMPTION) return <NotFound />;
  return <PartnerRewards />;
}
