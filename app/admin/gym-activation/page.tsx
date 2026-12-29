'use client';
import { GymActivation } from '@/components/gym-activation';
import { GYM_ACTIVATION } from '@/lib/flags';
import NotFound from '../../not-found';

// A claimed listing becomes a partner gym (gym directory Phase 5). Without NEXT_PUBLIC_GYM_ACTIVATION=true at build time this
// is the not-found page and makes no request. Portal staff without `gyms` are sent away by the Shell before this renders.
export default function AdminGymActivationPage() {
  if (!GYM_ACTIVATION) return <NotFound />;
  return <GymActivation />;
}
