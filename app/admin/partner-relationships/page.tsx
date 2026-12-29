'use client';
import { PartnerRelationships } from '@/components/partner-relationships';
import { PARTNER_RELATIONSHIPS } from '@/lib/flags';
import NotFound from '../../not-found';

// Partner relationships (partner growth P1). Without NEXT_PUBLIC_PARTNER_RELATIONSHIPS=true at build time this is the not-found page
// and makes no request. Portal staff without either partner permission are sent away by the Shell before this renders.
export default function AdminPartnerRelationshipsPage() {
  if (!PARTNER_RELATIONSHIPS) return <NotFound />;
  return <PartnerRelationships />;
}
