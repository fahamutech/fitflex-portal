import { expect, test, type Page, type Route } from '@playwright/test';

// A partner's own account (/owner/account, /vendor/account; flag NEXT_PUBLIC_PARTNER_ACCOUNT).
// Mocked API; run with playwright.partner-account.config.ts (PARTNER_ACCOUNT_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.PARTNER_ACCOUNT_FLAG ?? 'true') === 'true';

const VENDOR = { id: 'usr_vendor', userType: 'vendor', displayName: 'Rehema' };
const GYM_STAFF = { id: 'staff-1', userType: 'gym_staff', gymId: 'gym-1', email: 'desk@example.com', aclPermissions: ['checkins'] };
const OWNER = { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1', email: 'owner@example.com' };

type Seen = { method: string; path: string; body: any };
type Ids = { identifiers: any[]; unverified: any[]; secondContact: any };

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { ids?: Ids | null; options?: Record<string, unknown>; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined } = {}) {
  const seen: Seen[] = [];
  const state = {
    user: { id: 'usr_vendor', displayName: 'Rehema Juma', phone: '+255712000111', email: 'rehema@example.com' },
    ids: opts.ids === undefined ? { identifiers: [{ type: 'email', value: 'rehema@example.com', verified: true }], unverified: [{ type: 'phone', value: '+255712000111' }], secondContact: { missing: 'phone' } } as Ids : opts.ids,
  };
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    const hit: Seen = { method: req.method(), path: url.pathname, body };
    seen.push(hit);
    const custom = opts.override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/vendor/me') return route.fulfill({ json: { vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', userType: 'vendor', vendorRole: null, permissions: ['products', 'orders'], approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true } } });
    if (path === '/owner/gyms') return route.fulfill({ json: [{ id: 'gym-1', name: 'Mikocheni Fitness' }] });
    if (path === '/me' && method === 'GET') return route.fulfill({ json: { user: state.user, subscription: null } });
    if (path === '/me/profile' && method === 'POST') { Object.assign(state.user, body); return route.fulfill({ json: { user: state.user } }); }
    if (path === '/auth/options') return route.fulfill({ json: { pinLogin: true, pinReset: true, recovery: true, smsCodes: true, emailCodes: true, ...(opts.options ?? {}) } });
    if (path === '/me/identifiers') return state.ids ? route.fulfill({ json: state.ids }) : route.fulfill({ status: 404, json: { error: 'not_found' } });
    if (path === '/me/identifiers/verify/request' || path === '/me/identifiers/change/request') { const v = body.phone ?? body.email; return route.fulfill({ json: { sent: true, channel: body.phone ? 'sms' : 'email', identifierType: body.phone ? 'phone' : 'email', identifierValue: v, expiresInSeconds: 600, resendAfterSeconds: 60 } }); }
    if (path === '/me/identifiers/verify/confirm' || path === '/me/identifiers/change/confirm') {
      if (body.code !== '123456') return route.fulfill({ status: 400, json: { error: 'code_incorrect', attemptsLeft: 2 } });
      const type = body.phone ? 'phone' : 'email'; const value = body.phone ?? body.email;
      if (state.ids) {
        state.ids.unverified = state.ids.unverified.filter(i => !(i.type === type && i.value === value));
        state.ids.identifiers = [...state.ids.identifiers.filter(i => !(path.includes('/change/') && i.type === type)), { type, value, verified: true }];
        state.ids.secondContact = null;
      }
      return route.fulfill({ json: { verified: true } });
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, state, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_ACCOUNT=true');

  test('a vendor edits their name and contact number', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/account/');
    await expect(page.getByTestId('pa-name')).toHaveValue('Rehema Juma');
    await page.getByTestId('pa-name').fill('');
    await page.getByTestId('pa-save').click();
    await expect(page.getByTestId('pa-root')).toContainText('Enter your name.');
    expect(api.calls('POST', '/me/profile')).toHaveLength(0);
    await page.getByTestId('pa-name').fill('Rehema J. Juma');
    await page.getByTestId('pa-phone').fill('+255712000999');
    await page.getByTestId('pa-save').click();
    await expect(page.getByTestId('pa-notice')).toContainText('Your details were saved.');
    expect(api.calls('POST', '/me/profile')[0].body).toEqual({ displayName: 'Rehema J. Juma', phone: '+255712000999' });
    await expect(page.getByTestId('pa-help')).toHaveAttribute('href', /^https:\/\/wa\.me\//);
  });

  test('proving a mobile number: a wrong code says how many tries are left, the right one verifies it', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/account/');
    await expect(page.getByTestId('pa-second')).toContainText('Add a mobile number too');
    await expect(page.getByTestId('pa-contact-email-verified')).toContainText('rehema@example.com');
    await page.getByTestId('pa-verify-phone').click();
    await expect(page.getByTestId('pa-flow-value')).toHaveValue('+255712000111');
    await expect(page.getByTestId('pa-flow-value')).not.toBeEditable();
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow-sent')).toContainText('+255712000111');
    expect(api.calls('POST', '/me/identifiers/verify/request')[0].body).toEqual({ phone: '+255712000111', locale: 'en' });
    await expect(page.getByTestId('pa-flow-resend')).toBeDisabled(); // not again for a minute

    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow')).toContainText('Enter the code.');
    await page.getByTestId('pa-flow-code').fill('000000');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow')).toContainText('Tries left: 2');
    await page.getByTestId('pa-flow-code').fill('123456');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-notice')).toContainText('+255712000111 is verified.');
    await expect(page.getByTestId('pa-contact-phone-verified')).toBeVisible();
    await expect(page.getByTestId('pa-second')).toHaveCount(0);
    expect(api.calls('POST', '/me/identifiers/verify/confirm').pop()!.body).toEqual({ phone: '+255712000111', code: '123456' });
  });

  test('replacing the email needs the PIN, then a code sent to the new email', async ({ page }) => {
    await signIn(page, VENDOR);
    // The server answers a wrong PIN with 400; a 401 is tried too, because a PIN refusal must never end the session.
    let wrongPin: 400 | 401 | null = 400;
    const api = await mockApi(page, { override: (s, route) => (wrongPin && s.path === '/me/identifiers/change/request' ? route.fulfill({ status: wrongPin, json: { error: wrongPin === 400 ? 'pin_incorrect' : 'invalid_credentials' } }) : undefined) });
    await page.goto('/vendor/account/');
    await page.getByTestId('pa-change-email').click();
    await expect(page.getByTestId('pa-flow')).toContainText('It replaces rehema@example.com');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow')).toContainText('Fill in every field.');
    await page.getByTestId('pa-flow-value').fill('rehema.new@example.com');
    await page.getByTestId('pa-flow-pin').fill('12');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow')).toContainText('Your PIN is 4 digits.');
    expect(api.calls('POST', '/me/identifiers/change/request')).toHaveLength(0);
    await page.getByTestId('pa-flow-pin').fill('0000');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow')).toContainText('That PIN is not right.');
    wrongPin = 401;
    await page.getByTestId('pa-flow-submit').click();
    await expect.poll(() => api.calls('POST', '/me/identifiers/change/request').length).toBe(2);
    await expect(page.getByTestId('pa-flow')).toContainText('That PIN is not right.');
    await expect(page).toHaveURL(/\/vendor\/account\/?$/); // still signed in, still on the page
    wrongPin = null;
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow-sent')).toContainText('rehema.new@example.com');
    expect(api.calls('POST', '/me/identifiers/change/request').pop()!.body).toEqual({ email: 'rehema.new@example.com', pin: '0000', locale: 'en' });
    await page.getByTestId('pa-flow-code').fill('123456');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-notice')).toContainText('You now sign in with rehema.new@example.com.');
    await expect(page.getByTestId('pa-contact-email-verified')).toContainText('rehema.new@example.com');
    expect(api.calls('POST', '/me/identifiers/change/confirm')[0].body).toEqual({ email: 'rehema.new@example.com', code: '123456', locale: 'en' });
  });

  test('adding the other kind, and a contact someone else already uses', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, {
      ids: { identifiers: [{ type: 'email', value: 'rehema@example.com', verified: true }], unverified: [], secondContact: { missing: 'phone' } },
      override: (s, route) => (s.path === '/me/identifiers/verify/request' && s.body?.phone === '0700000000' ? route.fulfill({ status: 409, json: { error: 'identifier_in_use' } }) : undefined),
    });
    await page.goto('/vendor/account/');
    await page.getByTestId('pa-add-phone').click();
    await page.getByTestId('pa-flow-value').fill('0700000000');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow')).toContainText('Someone else already signs in with this.');
    await page.getByTestId('pa-flow-value').fill('0712345678');
    await page.getByTestId('pa-flow-submit').click();
    await expect(page.getByTestId('pa-flow-sent')).toContainText('0712345678');
  });

  test('the page follows what the server has switched on', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, { options: { recovery: false, emailCodes: false }, ids: { identifiers: [{ type: 'phone', value: '+255712000111', verified: true }], unverified: [{ type: 'email', value: 'rehema@example.com' }], secondContact: { missing: 'email' } } });
    await page.goto('/vendor/account/');
    await expect(page.getByTestId('pa-contact-phone-verified')).toBeVisible();
    await expect(page.getByTestId('pa-change-phone')).toHaveCount(0); // replacing a contact is off
    await expect(page.getByTestId('pa-contact-email-unverified')).toContainText('Codes cannot be sent by email yet.');
    await expect(page.getByTestId('pa-verify-email')).toHaveCount(0);
  });

  test('with verified contacts off on the server, details still work and the section says so', async ({ page }) => {
    await signIn(page, GYM_STAFF);
    const api = await mockApi(page, { ids: null });
    await page.goto('/owner/account/');
    await expect(page.getByTestId('pa-contacts')).toContainText('not switched on yet');
    await page.getByTestId('pa-name').fill('Desk Staff');
    await page.getByTestId('pa-save').click();
    await expect(page.getByTestId('pa-notice')).toContainText('saved');
    expect(api.calls('POST', '/me/profile')).toHaveLength(1);
    await expect(page.locator('a[href^="/owner/account"]').first()).toBeAttached(); // staff have their own account page
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_ACCOUNT=false');

  test('the vendor page says not available; nothing is requested and there is no link', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/account/');
    await expect(page.getByText('Account details are not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/vendor/account"]')).toHaveCount(0);
    expect(api.seen.filter(s => s.path === '/me' || s.path.startsWith('/me/identifiers'))).toHaveLength(0);
  });

  test('the gym page is off too', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/account/');
    await expect(page.getByText('Account details are not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/owner/account"]')).toHaveCount(0);
    expect(api.seen.filter(s => s.path === '/me' || s.path.startsWith('/me/identifiers'))).toHaveLength(0);
  });
});
