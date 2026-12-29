'use client';
import { GrowthCentre } from '@/components/growth';
import { ACQUISITION_GATEWAY } from '@/lib/flags';
import NotFound from '../../not-found';

// Growth & acquisition for FitFlex staff (initiative IOS). Without NEXT_PUBLIC_ACQUISITION_GATEWAY=true at build time the
// page is the portal's not-found page and makes no request. Portal staff without `growth` are sent away by the Shell
// before this renders; the page checks the permission again, and the server decides in the end.
export default function AdminGrowthPage() {
  if (!ACQUISITION_GATEWAY) return <NotFound />;
  return <GrowthCentre />;
}
