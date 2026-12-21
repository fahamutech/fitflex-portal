'use client';
import { LoyaltyCases } from '@/components/loyalty-cases';
import { LOYALTY_REDEMPTION_CASES } from '@/lib/flags';
import NotFound from '../../not-found';

// FitFlex Rewards · M6b reward cases for FitFlex staff. Without NEXT_PUBLIC_LOYALTY_REDEMPTION_CASES=true at build time the
// page is the portal's not-found page and makes no request. Staff without `loyalty` are sent away by the Shell first.
export default function AdminLoyaltyCasesPage() {
  if (!LOYALTY_REDEMPTION_CASES) return <NotFound />;
  return <LoyaltyCases />;
}
