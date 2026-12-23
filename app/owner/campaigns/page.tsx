'use client';
import { PartnerCampaigns } from '@/components/loyalty-campaigns';
import { LOYALTY_CAMPAIGNS } from '@/lib/flags';
import NotFound from '../../not-found';

// FitFlex Rewards · M7-2 partner campaign builder. Without NEXT_PUBLIC_LOYALTY_CAMPAIGNS=true at build time the page is the
// portal's not-found page and makes no request. Gym staff without `loyalty_manage` (redeem-only staff included) see the
// no-access state, also on a direct URL; the server checks the permission and the gym again on every call.
export default function OwnerCampaignsPage() {
  if (!LOYALTY_CAMPAIGNS) return <NotFound />;
  return <PartnerCampaigns />;
}
