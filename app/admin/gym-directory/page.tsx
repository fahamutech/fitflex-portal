'use client';
import { GymDirectory } from '@/components/gym-directory';
import { GYM_DIRECTORY } from '@/lib/flags';
import NotFound from '../../not-found';

// Gym directory for FitFlex staff (Phase 2). Without NEXT_PUBLIC_GYM_DIRECTORY=true at build time the page is the portal's
// not-found page and makes no request. Portal staff without `directory` are sent away by the Shell before this renders.
export default function AdminGymDirectoryPage() {
  if (!GYM_DIRECTORY) return <NotFound />;
  return <GymDirectory />;
}
