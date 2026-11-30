'use client';
import { CommercialCentre } from '@/components/commercial-centre';
import { PARTNER_COMMERCIAL_ADMIN } from '@/lib/flags';
import NotFound from '../../not-found';

// Commercial Management Centre (partner plans P2). Without NEXT_PUBLIC_PARTNER_COMMERCIAL=true at build time the page
// is the portal's not-found page and makes no request. Staff without partner_plans, partner_commercial or
// partner_commercial_approve are sent away by the Shell before this renders. Nothing here charges or restricts a partner.
export default function AdminCommercialPage() {
  if (!PARTNER_COMMERCIAL_ADMIN) return <NotFound />;
  return <CommercialCentre />;
}
