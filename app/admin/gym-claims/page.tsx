'use client';
import { GymClaimsAdmin } from '@/components/gym-claims/admin';
import { GYM_CLAIMS } from '@/lib/flags';
import NotFound from '../../not-found';

// Owner claims on directory listings (gym directory Phase 4). Without NEXT_PUBLIC_GYM_CLAIMS=true at build time this is the
// not-found page and makes no request. Portal staff without `directory_manage` are sent away by the Shell before this renders.
export default function AdminGymClaimsPage() {
  if (!GYM_CLAIMS) return <NotFound />;
  return <GymClaimsAdmin />;
}
