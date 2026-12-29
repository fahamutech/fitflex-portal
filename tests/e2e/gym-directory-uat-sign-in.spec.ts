// One-time test sign-in links (app/uat-sign-in; backend scripts/uat-staff.mjs + POST /auth/uat/redeem).
// The e2e portal is a development build, so links work here. The e2e backend is not a UAT backend (its redeem route
// answers 404 outside FITFLEX_ENV=uat; the backend specs cover the one-time rules), so this spec answers the two UAT
// routes itself, with a session signed by the REAL local backend's secret: everything after sign-in is the real backend
// on its isolated test database. The person is made up.
import { expect, test, type Page, type Route } from '@playwright/test';
import { backendRequire, flagOn, sql } from './gym-directory.helpers';

test.skip(!flagOn, 'needs the real backend');

const PERSON = { id: 'uat_gd_rep_e2e', displayName: 'UAT Link Tester', email: 'uat-rep-e2e@example.test' };
const CODE = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v';
const sign = (claims: object) =>
  backendRequire()('jsonwebtoken').sign(claims, process.env.GD_JWT_SECRET!, { expiresIn: '8h', issuer: 'fitflex' }) as string;
const staffClaims = { sub: PERSON.id, userType: 'admin', email: PERSON.email, portalUser: true, aclPermissions: ['directory'] };
const stored = (page: Page) => page.evaluate(() => ({ token: localStorage.getItem('token'), user: localStorage.getItem('user') }));

/** Stand in for the UAT backend's two routes; records what the page sent. */
async function uatRoutes(page: Page, answer: (code: string) => { status: number; body: object }) {
  const seen = { redeem: [] as { code: string; url: string; referer?: string }[], signOut: [] as { auth?: string }[] };
  await page.route('**/auth/uat/redeem', async (route: Route) => {
    const req = route.request();
    const code = JSON.parse(req.postData() || '{}').code;
    seen.redeem.push({ code, url: req.url(), referer: req.headers()['referer'] });
    const a = answer(code);
    await route.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) });
  });
  await page.route('**/auth/uat/sign-out', async (route: Route) => {
    seen.signOut.push({ auth: route.request().headers()['authorization'] });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ended":true}' });
  });
  return seen;
}

/**
 * Open a second link in the same tab the way a person does: as a new page load. Going from one /uat-sign-in/#… address
 * to another changes only the part after #, which loads nothing, and a reload after it can lose the new link: the page
 * wipes the link from the address a moment after it has shown its result, and that late clean-up can land between the
 * two steps. The reload then opens /uat-sign-in/ with no link at all and the page correctly says "missing".
 */
async function openLink(page: Page, url: string) {
  await page.goto('about:blank');
  await page.goto(url);
}

test.beforeAll(async () => {
  await sql(
    `insert into "User" (id, "userType", "displayName", email, "portalUser", "aclPermissions", "accountStatus", "approvalStatus", "updatedAt")
     values ($1, 'admin', $2, $3, true, '{directory}', 'active', 'approved', now()) on conflict (id) do nothing`,
    [PERSON.id, PERSON.displayName, PERSON.email]);
});

test('a one-time link signs the test person in, opens the directory and leaves no link anywhere', async ({ page }) => {
  const token = sign(staffClaims);
  const seen = await uatRoutes(page, () => ({ status: 200, body: { token, expiresInSeconds: 28800, user: { id: PERSON.id, userType: 'admin', email: PERSON.email, displayName: PERSON.displayName, portalUser: true, aclPermissions: ['directory'] } } }));
  await page.goto(`/uat-sign-in/#c=${CODE}`);
  await expect(page).toHaveURL(/\/admin\/gym-directory\/?$/);
  await expect(page.getByRole('button', { name: 'Quick add' })).toBeVisible();
  // The code went once, in the POST body: not in the address, not as a referrer.
  expect(seen.redeem).toHaveLength(1);
  expect(seen.redeem[0].code).toBe(CODE);
  expect(seen.redeem[0].url).not.toContain(CODE);
  expect(seen.redeem[0].referer ?? '').not.toContain(CODE);
  const s = await stored(page);
  expect(s.token).toBe(token);
  expect(JSON.parse(s.user!)).toMatchObject({ id: PERSON.id, displayName: PERSON.displayName, aclPermissions: ['directory'], portalUser: true });
  expect(page.url()).not.toContain(CODE);
  await page.goBack();
  expect(page.url()).not.toContain(CODE);
});

test('a used, expired or replaced link signs nobody in', async ({ page }) => {
  await uatRoutes(page, () => ({ status: 401, body: { error: 'link_used_expired_or_replaced' } }));
  await page.goto(`/uat-sign-in/#c=${CODE}`);
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'refused');
  await expect(page.getByTestId('uat-sign-in').getByRole('alert')).toContainText('already used, has expired, or a newer link replaced it');
  expect(page.url()).not.toContain(CODE);
  expect((await stored(page)).token).toBeNull();
});

test('an incomplete link, an old session link, or a backend that is not UAT signs nobody in', async ({ page }) => {
  const seen = await uatRoutes(page, () => ({ status: 404, body: { error: 'not_found' } }));
  await page.goto('/uat-sign-in/#c=abc');
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'missing');
  await openLink(page, `/uat-sign-in/#t=${sign(staffClaims)}`);
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'missing');
  expect(seen.redeem).toHaveLength(0);
  await openLink(page, `/uat-sign-in/#c=${CODE}`);
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'not_available');
  expect((await stored(page)).token).toBeNull();
});

test('signing out a UAT test person also ends the session on the server', async ({ page }) => {
  const token = sign(staffClaims);
  const seen = await uatRoutes(page, () => ({ status: 200, body: { token, user: { id: PERSON.id, userType: 'admin', email: PERSON.email, displayName: PERSON.displayName, portalUser: true, aclPermissions: ['directory'] } } }));
  await page.goto(`/uat-sign-in/#c=${CODE}`);
  await expect(page).toHaveURL(/\/admin\/gym-directory\/?$/);
  await page.getByRole('button', { name: /sign out/i }).first().click();
  await expect.poll(() => seen.signOut.length).toBe(1);
  expect(seen.signOut[0].auth).toBe(`Bearer ${token}`);
  expect((await stored(page)).token).toBeNull();
});

test('signing out with no network still clears this device; the server session then ends by revoke or 8-hour expiry', async ({ page }) => {
  const token = sign(staffClaims);
  await uatRoutes(page, () => ({ status: 200, body: { token, user: { id: PERSON.id, userType: 'admin', email: PERSON.email, displayName: PERSON.displayName, portalUser: true, aclPermissions: ['directory'] } } }));
  await page.goto(`/uat-sign-in/#c=${CODE}`);
  await expect(page).toHaveURL(/\/admin\/gym-directory\/?$/);
  // The network drops just as the tester signs out: the server call fails.
  await page.unroute('**/auth/uat/sign-out');
  let attempted = 0;
  await page.route('**/auth/uat/sign-out', (route) => { attempted += 1; return route.abort('internetdisconnected'); });
  await page.getByRole('button', { name: /sign out/i }).first().click();
  await expect.poll(() => attempted).toBe(1);
  // This device is signed out regardless (no error shown, nothing kept) ...
  await expect.poll(async () => (await stored(page)).token).toBeNull();
  expect((await stored(page)).user).toBeNull();
  // ... and the portal does not retry: the operator's revoke (or the 8-hour expiry) ends the server session.
  await page.waitForTimeout(500);
  expect(attempted).toBe(1);
});
