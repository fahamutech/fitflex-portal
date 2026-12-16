// Test sign-in links (owner approval 2026-12-16; docs/gym-directory/40-uat-environment-plan.md). The backend script
// scripts/uat-staff.mjs prints a link per made-up test person: /uat-sign-in/#t=<session>. This page stores that session.
//
// Only in a UAT, test or development build. FITFLEX_ENV is fixed when the portal is built (config/environment.mjs), and
// those builds can never point at the live backend, so a production build never stores a link. Even if it did, the live
// backend would refuse the session: it is signed with the UAT backend's own secret.
// The session is kept only after the backend accepts it (GET /me), and the link is wiped from the address bar at once.
export const UAT_SIGN_IN_ENVS: readonly string[] = ['uat', 'test', 'development'];
export const uatSignInAllowed = (env: string) => UAT_SIGN_IN_ENVS.includes(env);

/** The session in `#t=…`, or null. */
export function tokenFromHash(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, '')).get('t');
  return t && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(t) ? t : null;
}

export type UatStaffUser = { id: string; userType: 'admin'; email?: string; portalUser: true; aclPermissions: string[]; displayName?: string };

/** Who the link is for, read from the session (the backend checks it; this only decides what to show). Staff only. */
export function staffFromToken(token: string): UatStaffUser | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const c = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
    if (typeof c.sub !== 'string' || c.userType !== 'admin' || c.portalUser !== true || !Array.isArray(c.aclPermissions)) return null;
    return { id: c.sub, userType: 'admin', email: typeof c.email === 'string' ? c.email : undefined, portalUser: true, aclPermissions: c.aclPermissions.map(String) };
  } catch {
    return null;
  }
}

/** Where a test person lands: the directory when they work on it, the admin home otherwise. */
export const landingFor = (u: UatStaffUser) => (u.aclPermissions.some(p => p === 'directory' || p === 'directory_manage') ? '/admin/gym-directory/' : '/admin/');
