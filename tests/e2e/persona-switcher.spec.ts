import { expect, test, type Page } from '@playwright/test';

// Identity V2 · I2: the portal lists the Person's portal personas (from
// /me/personas) and switches the session with /auth/switch-persona. With the
// backend's V2 flags off, /me/personas is 404 and nothing appears.

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';

const persona = (id: string, userType: string, extra: Record<string, unknown> = {}) => ({
  id, userType, approvalStatus: 'approved', accountStatus: 'active', onboardingCompleted: true, portalOnly: false, ...extra,
});

async function signedInAsOwner(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('locale', 'en');
    localStorage.setItem('token', 'owner-token');
    localStorage.setItem('user', JSON.stringify({ id: 'usr_owner', userType: 'gym_operator', gymId: 'gym_1' }));
  });
}

test('lists only portal personas and switches the session', async ({ page }) => {
  test.setTimeout(60_000);
  const headers: string[] = [];
  const switched: string[] = [];
  await signedInAsOwner(page);
  await page.route(`${API}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    headers.push(request.headers()['x-fitflex-client'] ?? '');
    if (url.pathname === '/me/personas') {
      return route.fulfill({ json: { activePersonaId: 'usr_owner', personas: [
        persona('usr_owner', 'gym_operator'),
        persona('usr_hr', 'corporate_hr'),
        persona('usr_member', 'member'),
        persona('usr_trainer', 'trainer'),
        persona('usr_staff_off', 'gym_staff', { accountStatus: 'suspended' }),
        persona('usr_admin', 'admin', { portalOnly: true }),
      ] } });
    }
    if (url.pathname === '/auth/switch-persona') {
      switched.push(request.postDataJSON().personaId);
      return route.fulfill({ json: {
        token: 'hr-token', user: { id: 'usr_hr', userType: 'corporate_hr' },
        personas: [persona('usr_owner', 'gym_operator'), persona('usr_hr', 'corporate_hr')],
      } });
    }
    return route.fulfill({ json: [] });
  });

  // /scan needs no data to render the shell (the dashboard needs a fixture).
  await page.goto('/scan');
  const select = page.getByTestId('persona-select').first();
  await expect(select).toBeVisible();
  const options = await select.locator('option:not([disabled])').allTextContents();
  expect(options).toEqual(['Company HR'], 'no app-only, suspended, admin or current persona');

  await select.selectOption('usr_hr');
  // The first visit to /hr compiles the page in dev.
  await expect(page).toHaveURL(/\/hr/, { timeout: 30_000 });
  expect(switched).toEqual(['usr_hr']);
  // Polled: the first visit to /hr can still be compiling in dev.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBe('hr-token');
  expect(headers.every(h => h === 'identity-v2')).toBe(true);
});

test('an organizer login is named as one, not "Gym owner", in both menus and both languages', async ({ page }) => {
  await signedInAsOwner(page);
  await page.route(`${API}/**`, async route => {
    if (new URL(route.request().url()).pathname === '/me/personas') {
      return route.fulfill({ json: { activePersonaId: 'usr_owner', personas: [
        persona('usr_owner', 'gym_operator'), persona('usr_gym2', 'gym_operator'), persona('usr_org', 'event_organizer'), persona('usr_orgstaff', 'organizer_staff'),
        persona('usr_vendor', 'vendor', { approvalStatus: 'pending_approval' }),
      ] } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/scan');
  const menus = page.getByTestId('persona-select');
  await expect(menus).toHaveCount(2);
  const labels = (i: number) => menus.nth(i).locator('option:not([disabled])').allTextContents();
  for (const i of [0, 1]) expect(await labels(i)).toEqual(['Gym owner', 'Organizer', 'Organizer staff', 'Business · waiting for approval']);
  await page.getByTestId('locale-select').first().selectOption('sw');
  await expect.poll(async () => (await labels(0)).slice(0, 3)).toEqual(['Mmiliki wa gym', 'Mwandaaji', 'Wafanyakazi wa mwandaaji']);
  expect((await labels(1)).slice(0, 3)).toEqual(['Mmiliki wa gym', 'Mwandaaji', 'Wafanyakazi wa mwandaaji']);
});

test('with Identity V2 off (404) there is no switcher', async ({ page }) => {
  await signedInAsOwner(page);
  await page.route(`${API}/**`, async route => {
    if (new URL(route.request().url()).pathname === '/me/personas') {
      return route.fulfill({ status: 404, json: { error: 'not_found' } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/scan');
  await expect(page.getByTestId('locale-select').first()).toBeVisible();
  await expect(page.getByTestId('persona-switcher')).toHaveCount(0);
});
