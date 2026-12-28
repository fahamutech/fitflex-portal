'use client';
import { AdminCampaigns } from '@/components/loyalty-admin-campaigns';
import { LOYALTY_CAMPAIGNS } from '@/lib/flags';
import NotFound from '../../not-found';

// FitFlex Rewards · M7-4 campaign governance for FitFlex staff. Without NEXT_PUBLIC_LOYALTY_CAMPAIGNS=true at build time the
// page is the portal's not-found page and makes no request. Staff without `loyalty` are sent away by the Shell first; the
// server checks `loyalty` (and self-approval, the second administrator, freshness) on every call.
export default function AdminLoyaltyCampaignsPage() {
  if (!LOYALTY_CAMPAIGNS) return <NotFound />;
  return <AdminCampaigns />;
}
