'use client';
import { OwnerGymClaims } from '@/components/gym-claims/owner';
import { StartClaiming } from '@/components/gym-claims/start';
import { Alert, PageHeader } from '@/components/shared';
import { useText } from '@/components/gym-directory/parts';
import { GYM_CLAIMS } from '@/lib/flags';
import { canClaimGym } from '@/lib/gym-owner-entry';
import { useApp } from '../../providers';
import NotFound from '../../not-found';

/** Gym owner, or someone who opens that role here: say that a gym listed in the directory is theirs. Flag NEXT_PUBLIC_GYM_CLAIMS; without it this is the not-found page. */
export default function OwnerClaimGymPage() {
  const { token, user } = useApp(); const tx = useText();
  if (!GYM_CLAIMS) return <NotFound />;
  if (!token) return null;
  if (user?.userType !== 'gym_operator' && canClaimGym(user)) return <StartClaiming />;
  if (user?.userType !== 'gym_operator') return <div className="space-y-6"><PageHeader title={tx('gc.title')} /><Alert tone="info">{tx('gc.ownerOnly')}</Alert></div>;
  return <OwnerGymClaims />;
}
