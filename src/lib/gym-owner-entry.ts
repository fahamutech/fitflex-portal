import { GYM_CLAIMS } from '@/lib/flags';

/** Sign-in for someone whose gym is already listed: the same page, with ?for=gym, and the claim page right after it. */
export const GYM_SIGN_IN_PATH = '/login/?for=gym';
export const CLAIM_GYM_PATH = '/owner/claim-gym/';
export const isGymSignIn = (params: { get(name: string): string | null } | null | undefined) => GYM_CLAIMS && params?.get('for') === 'gym';

/** Roles that may claim a gym: a gym owner at once, the others after opening a gym owner role (the server's POST /me/gym-owner). */
const CAN_CLAIM = new Set(['gym_operator', 'member', 'trainer', 'vendor', 'event_organizer']);
export const canClaimGym = (user: { userType?: string; portalUser?: boolean } | null | undefined) =>
  !!user && CAN_CLAIM.has(user.userType ?? '') && user.portalUser !== true;
