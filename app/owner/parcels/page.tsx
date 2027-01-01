'use client';
import { GymParcels } from '@/components/gym-parcels';
import { GYM_PARCELS } from '@/lib/flags';
import NotFound from '../../not-found';

// Shop orders collected at the gym. Without NEXT_PUBLIC_GYM_PARCELS=true at build time this is the not-found page and makes no request.
export default function OwnerParcelsPage() {
  if (!GYM_PARCELS) return <NotFound />;
  return <GymParcels />;
}
