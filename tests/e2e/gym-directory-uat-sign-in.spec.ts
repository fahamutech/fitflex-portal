// Test sign-in links (app/uat-sign-in; backend scripts/uat-staff.mjs). The e2e portal is a development build, so links work.
// A REAL local backend on an isolated test database. The person here is made up.
import { expect, test, type Page } from '@playwright/test';
import { backendRequire, flagOn, sql } from './gym-directory.helpers';

test.skip(!flagOn, 'needs the real backend');

const PERSON = { id: 'e2e_gd_uat_link', displayName: 'UAT Link Tester', email: 'uat-link@example.test' };
const sign = (claims: object, secret = process.env.GD_JWT_SECRET!) =>
  backendRequire()('jsonwebtoken').sign(claims, secret, { expiresIn: '1h', issuer: 'fitflex' }) as string;
const staffClaims = { sub: PERSON.id, userType: 'admin', email: PERSON.email, portalUser: true, aclPermissions: ['directory'] };
const stored = (page: Page) => page.evaluate(() => ({ token: localStorage.getItem('token'), user: localStorage.getItem('user') }));

test.beforeAll(async () => {
  await sql(
    `insert into "User" (id, "userType", "displayName", email, "portalUser", "aclPermissions", "accountStatus", "approvalStatus", "updatedAt")
     values ($1, 'admin', $2, $3, true, '{directory}', 'active', 'approved', now()) on conflict (id) do nothing`,
    [PERSON.id, PERSON.displayName, PERSON.email]);
});

test('a link signs the test person in, opens the directory and leaves no link in the address bar or history', async ({ page }) => {
  const token = sign(staffClaims);
  await page.goto(`/uat-sign-in/#t=${token}`);
  await expect(page).toHaveURL(/\/admin\/gym-directory\/?$/);
  await expect(page.getByRole('button', { name: 'Quick add' })).toBeVisible();
  const s = await stored(page);
  expect(s.token).toBe(token);
  expect(JSON.parse(s.user!)).toMatchObject({ id: PERSON.id, displayName: PERSON.displayName, aclPermissions: ['directory'], portalUser: true });
  expect(page.url()).not.toContain('#t=');
  await page.goBack();
  expect(page.url()).not.toContain('#t=');
});

test('a link the backend does not accept signs nobody in', async ({ page }) => {
  await page.goto(`/uat-sign-in/#t=${sign(staffClaims, 'not-the-backend-secret')}`);
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'refused');
  await expect(page.getByTestId('uat-sign-in').getByRole('alert')).toContainText('expired, or a newer link replaced it');
  expect(page.url()).not.toContain('#t=');
  expect((await stored(page)).token).toBeNull();
});

test('an incomplete link, or one that is not for staff, signs nobody in', async ({ page }) => {
  await page.goto('/uat-sign-in/#t=abc');
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'missing');
  await page.goto(`/uat-sign-in/#t=${sign({ sub: PERSON.id, userType: 'member' })}`);
  await page.reload();
  await expect(page.getByTestId('uat-sign-in')).toHaveAttribute('data-state', 'missing');
  expect((await stored(page)).token).toBeNull();
});
