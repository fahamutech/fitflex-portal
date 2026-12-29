import { canRequestOrganizer } from '@/lib/events';
import { EVENTS_MODULE } from '@/lib/flags';
import { adoptPinSignIn } from '@/lib/member-api';

export { canRequestOrganizer };

/** Sign-in for someone who wants to run events: the same page, with ?for=organizer, and the request form right after it. */
export const ORGANIZER_SIGN_IN_PATH = '/login/?for=organizer';
export const ORGANIZER_REQUEST_PATH = '/organizer/onboarding/';
export const isOrganizerSignIn = (params: { get(name: string): string | null } | null | undefined) =>
  EVENTS_MODULE && params?.get('for') === 'organizer';

type PortalUser = { id: string; userType: string; organizationUser?: boolean };

/**
 * A member with no business, organisation or organizer role. They hold a portal session only while they fill in the
 * organizer request; every other portal page belongs to someone else.
 */
export const isPlainMember = (user: PortalUser | null | undefined) => user?.userType === 'member' && user.organizationUser !== true;

/**
 * Leave the portal for the member area with the same sign-in. A full page load, so nothing of the portal session stays
 * in memory; the member session is written first and the portal one removed before leaving.
 */
export async function openMemberArea(token: string, user: PortalUser): Promise<void> {
  await adoptPinSignIn({ token, user });
  localStorage.removeItem('token'); localStorage.removeItem('user');
  window.location.replace('/m/');
}
