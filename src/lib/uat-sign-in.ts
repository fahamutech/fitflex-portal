// Test sign-in links (owner approvals 2026-12-16; docs/gym-directory/40-uat-environment-plan.md). The backend script
// scripts/uat-staff.mjs prints one link per made-up test person: /uat-sign-in/#c=<one-time code>.
//
// The link holds a random code, never a session. This page sends the code once, in a POST body, to the UAT backend
// (POST /auth/uat/redeem), which accepts it only once and only within 15 minutes, and answers with a staff session of
// at most 8 hours. The part after "#" is never sent to any server, and the page wipes it from the address bar and the
// history before doing anything else. Nothing here logs or reports the code or the session.
//
// Only in a UAT, test or development build. FITFLEX_ENV is fixed when the portal is built (config/environment.mjs), and
// those builds can never point at the live backend; the live backend has no such route either (404 outside UAT).
import { API_BASE, FITFLEX_ENV } from './api';

export const UAT_SIGN_IN_ENVS: readonly string[] = ['uat', 'test', 'development'];
export const uatSignInAllowed = (env: string) => UAT_SIGN_IN_ENVS.includes(env);

/** The one-time code in `#c=…` (43 URL-safe characters), or null. */
export function codeFromHash(hash: string): string | null {
  const c = new URLSearchParams(hash.replace(/^#/, '')).get('c');
  return c && /^[A-Za-z0-9_-]{43}$/.test(c) ? c : null;
}

export type UatStaffUser = { id: string; userType: 'admin'; email?: string; portalUser: true; aclPermissions: string[]; displayName?: string };

/** The person the backend returned, if it is portal staff (anything else is refused). */
export function staffFromRedeem(body: unknown): UatStaffUser | null {
  const u = (body as { user?: Record<string, unknown> } | null)?.user;
  if (!u || typeof u.id !== 'string' || u.userType !== 'admin' || u.portalUser !== true || !Array.isArray(u.aclPermissions)) return null;
  return {
    id: u.id, userType: 'admin', portalUser: true, aclPermissions: u.aclPermissions.map(String),
    email: typeof u.email === 'string' ? u.email : undefined,
    displayName: typeof u.displayName === 'string' ? u.displayName : undefined,
  };
}

/** A knowledge tester (Flexi AI-3B.2): exactly one permission, and exactly one page. */
export const isKnowledgeTester = (u: { userType?: string; portalUser?: boolean; aclPermissions?: string[] } | null | undefined) => u?.userType === 'admin' && u.portalUser === true && u.aclPermissions?.length === 1 && u.aclPermissions[0] === 'knowledge_test';

/** Where a test person lands: a knowledge tester in the test workspace, the directory when they work on it, the admin home otherwise. */
export const landingFor = (u: UatStaffUser) => (isKnowledgeTester(u) ? '/assistant-tester/' : u.aclPermissions.some(p => p === 'directory' || p === 'directory_manage') ? '/admin/gym-directory/' : '/admin/');

/** A UAT test account (backend: uat_gd_<role>[_<tester>], uat_kb_tester[_<tester>], uat_kb_lead, uat_pr_<role>). Only these are signed out on the server. */
export const isUatTestAccount = (id: string | undefined | null) => !!id && /^uat_(gd_(rep|supervisor|gyms)|kb_tester|kb_lead|pr_(officer_a|officer_b|manager|kyc))(_[a-z0-9]{1,12})?$/.test(id);

/**
 * Signing out a UAT test person also ends their sessions on the UAT backend (POST /auth/uat/sign-out), so a copied
 * session stops working too. Only in UAT/test/development builds and only for these accounts; never waits, never
 * reports a failure (the browser copy is removed either way, and the operator can revoke from the Mac).
 */
export function endUatSessionOnServer(token: string | null, userJson: string | null, env: string = FITFLEX_ENV, base: string = API_BASE) {
  if (!token || !uatSignInAllowed(env)) return;
  let id: string | undefined;
  try { id = JSON.parse(userJson ?? 'null')?.id; } catch { return; }
  if (!isUatTestAccount(id)) return;
  void fetch(`${base}/auth/uat/sign-out`, {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, keepalive: true,
    cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit',
  }).catch(() => {});
}
