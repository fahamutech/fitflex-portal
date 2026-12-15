import { expect, test, type Page, type Route } from '@playwright/test';

// Registering as a trainer on the web (/trainer/register; flags NEXT_PUBLIC_TRAINER_PORTAL +
// NEXT_PUBLIC_TRAINER_REGISTRATION): a code to a number or email, a PIN, the partner agreement and the profile.
// Mocked API: the numbers, codes and PINs are made up and reach no real service. Run with
// playwright.trainer-portal.config.ts (TRAINER_REGISTRATION_FLAG=false serves the workspace without registration).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const REG_ON = FLAG_ON && (process.env.TRAINER_PAY_FLAG ?? 'true') === 'true' && (process.env.TRAINER_REGISTRATION_FLAG ?? 'true') === 'true';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAr7cBXkAAAAASUVORK5CYII=', 'base64');
const NEW_USER = { id: 'usr_new', userType: 'trainer', displayName: 'Neema Abdallah', email: null };

type Seen = { method: string; path: string; query: string; body: any; auth: string | null };
type World = { options: any; profile: any | null; termsVersion: string; accepted: boolean; askDob: boolean };
const world = (extra: Partial<World> = {}): World => ({ options: { pinLogin: true, smsCodes: true, emailCodes: true }, profile: null, termsVersion: '2026-09-29', accepted: false, askDob: false, ...extra });

async function mockApi(page: Page, w: World, override?: (seen: Seen, route: Route) => Promise<unknown> | undefined) {
  const seen: Seen[] = [];
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    const hit: Seen = { method: req.method(), path: url.pathname, query: url.search, body, auth: req.headers().authorization ?? null };
    seen.push(hit);
    const custom = override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/auth/options') return route.fulfill({ json: w.options });
    if (path === '/auth/register/start') return route.fulfill({ json: { sent: true, channel: body.phone ? 'sms' : 'email', identifierType: body.phone ? 'phone' : 'email', identifierValue: body.phone ? '+255712345678' : body.email, expiresInSeconds: 600, resendAfterSeconds: 60 } });
    if (path === '/auth/register/confirm') return body.code === '123456' ? route.fulfill({ json: { verified: true, registrationToken: 'reg-token-1', expiresInSeconds: 900 } }) : route.fulfill({ status: 400, json: { error: 'code_incorrect', attemptsLeft: 4 } });
    if (path === '/auth/register/complete') return route.fulfill({ json: { token: 'tok-new', user: NEW_USER, personas: [] } });
    if (path === '/trainer/me') return w.profile ? route.fulfill({ json: w.profile }) : route.fulfill({ status: 404, json: { error: 'trainer_profile_not_found' } });
    if (path === '/me/terms' && method === 'GET') return route.fulfill({ json: { role: 'trainer', required: true, accepted: w.accepted, version: w.termsVersion, title: 'FitFlex Trainer Partner Terms', sections: [{ heading: 'Parties', text: 'You and FitFlex.' }, { heading: 'Payment', text: 'Weekly statements.' }] } });
    if (path === '/me/terms' && method === 'POST') { if (body.version !== w.termsVersion) return route.fulfill({ status: 409, json: { error: 'terms_version_outdated', version: w.termsVersion } }); w.accepted = true; return route.fulfill({ json: { accepted: true } }); }
    if (path === '/me/personal-details') return w.askDob ? route.fulfill({ json: { ask: true, required: true, dateOfBirth: null } }) : route.fulfill({ status: 404, json: { error: 'feature_disabled' } });
    if (path === '/settings/specialties') return route.fulfill({ json: ['Strength', 'Yoga', 'Boxing'] });
    if (path === '/trainer/register' && method === 'POST') { w.profile = { id: 'trn_new', userId: 'usr_new', displayName: body.nickname || body.displayName, fullName: body.displayName, hourlyRateTzs: body.hourlyRateTzs, specialties: body.specialties, gyms: [], availability: [], approvalStatus: 'approved', verified: false }; return route.fulfill({ status: 201, json: w.profile }); }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}
const signInNew = (page: Page) => page.addInitScript(u => { localStorage.setItem('token', 'tok-new'); localStorage.setItem('user', JSON.stringify(u)); }, NEW_USER);
async function verifyContact(page: Page) {
  await page.goto('/trainer/register/');
  await page.getByTestId('tr-reg-contact').fill('0712 345 678');
  await page.getByTestId('tr-reg-send').click();
  await page.getByTestId('tr-reg-code').fill('123456');
  await page.getByTestId('tr-reg-verify').click();
  await expect(page.getByTestId('tr-reg-pin-form')).toBeVisible();
}

test.describe('registration on', () => {
  test.skip(!REG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true and NEXT_PUBLIC_TRAINER_REGISTRATION=true');

  test('a new trainer registers: code, PIN, agreement, profile, and lands in the workspace', async ({ page }) => {
    const api = await mockApi(page, world());
    await page.goto('/login/');
    await page.getByTestId('login-trainer-register').click();
    await expect(page).toHaveURL(/\/trainer\/register\/?$/);
    await expect(page.getByTestId('tr-reg-step')).toHaveText('Step 1 of 3');
    await page.getByTestId('tr-reg-send').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('Enter a mobile number or an email.');
    expect(api.calls('POST', '/auth/register/start')).toHaveLength(0);
    await page.getByTestId('tr-reg-contact').fill('0712 345 678');
    await page.getByTestId('tr-reg-send').dblclick();
    await expect(page.getByTestId('tr-reg-sent')).toContainText('+255712345678');
    expect(api.calls('POST', '/auth/register/start')).toHaveLength(1);
    expect(api.calls('POST', '/auth/register/start')[0].body).toEqual({ phone: '0712 345 678', locale: 'en' });
    await expect(page.getByTestId('tr-reg-resend')).toBeDisabled(); // a new code only after the server's wait
    await page.getByTestId('tr-reg-code').fill('000000');
    await page.getByTestId('tr-reg-verify').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('Tries left: 4');
    await page.getByTestId('tr-reg-code').fill('123456');
    await page.getByTestId('tr-reg-verify').click();

    await expect(page.getByTestId('tr-reg-step')).toHaveText('Step 2 of 3');
    await page.getByTestId('tr-reg-name').fill('Neema Abdallah');
    await page.getByTestId('tr-reg-pin').fill('12a4'); // letters are not taken
    await expect(page.getByTestId('tr-reg-pin')).toHaveValue('124');
    await page.getByTestId('tr-reg-create').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('A PIN is four digits.');
    await page.getByTestId('tr-reg-pin').fill('4821');
    await page.getByTestId('tr-reg-pin2').fill('4822');
    await page.getByTestId('tr-reg-create').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('not the same');
    expect(api.calls('POST', '/auth/register/complete')).toHaveLength(0);
    await page.getByTestId('tr-reg-pin').fill('4821');
    await page.getByTestId('tr-reg-pin2').fill('4821');
    await page.getByTestId('tr-reg-create').dblclick();

    await expect(page.getByTestId('tr-reg-step')).toHaveText('Step 3 of 3');
    const made = api.calls('POST', '/auth/register/complete');
    expect(made).toHaveLength(1);
    expect(made[0].body).toEqual({ registrationToken: 'reg-token-1', role: 'trainer', pin: '4821', displayName: 'Neema Abdallah' });
    // Nothing secret is kept by the page or put in an address.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toContain('4821');
    expect(stored).not.toContain('reg-token-1');
    expect(stored).not.toContain('123456');
    expect(api.seen.some(s => /4821|reg-token-1|123456|0712/.test(s.path + s.query))).toBe(false);

    await expect(page.getByTestId('tr-reg-terms-title')).toHaveText('FitFlex Trainer Partner Terms');
    await expect(page.getByTestId('tr-reg-terms')).toContainText('Weekly statements.');
    await expect(page.getByTestId('tr-reg-terms-draft')).toHaveText('This agreement is a draft text under legal review.');
    await expect(page.getByTestId('tr-reg-pname')).toHaveValue('Neema Abdallah');
    await expect(page.getByTestId('tr-reg-dob')).toHaveCount(0); // the server does not ask for it
    await page.getByTestId('tr-reg-finish').click();
    await expect(page.getByTestId('tr-reg-form-error')).toContainText('Fix the marked fields first.');
    for (const text of ['Add at least one photo.', 'Choose one.', 'Write a few words about yourself.', 'Enter your session rate', 'You need to agree']) await expect(page.getByTestId('tr-reg-profile-form')).toContainText(text);
    expect(api.calls('POST', '/me/terms')).toHaveLength(0);
    expect(api.calls('POST', '/trainer/register')).toHaveLength(0);
    await page.getByTestId('tr-reg-nickname').fill('Coach N');
    await page.getByTestId('tr-reg-gender').selectOption('female');
    await page.getByTestId('tr-reg-rate').fill('30000');
    await page.getByTestId('tr-reg-bio').fill('Ten years coaching.');
    await page.getByTestId('tr-reg-photo-file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('tr-reg-photo-preview')).toBeVisible();
    await page.getByTestId('tr-reg-specialty-Yoga').check();
    await page.getByTestId('tr-reg-instagram').fill('coachn');
    await page.getByTestId('tr-reg-agree').check();
    await page.getByTestId('tr-reg-finish').dblclick();
    await expect(page).toHaveURL(/\/trainer\/?$/);
    await expect(page.getByTestId('tr-hello')).toContainText('Coach N');
    expect(api.calls('POST', '/me/terms')).toHaveLength(1);
    expect(api.calls('POST', '/me/terms')[0].body).toEqual({ version: '2026-09-29' });
    expect(api.calls('POST', '/me/terms')[0].auth).toBe('Bearer tok-new');
    const profile = api.calls('POST', '/trainer/register');
    expect(profile).toHaveLength(1);
    expect(profile[0].body).toMatchObject({ displayName: 'Neema Abdallah', nickname: 'Coach N', gender: 'female', bio: 'Ten years coaching.', hourlyRateTzs: 30000, specialties: ['Yoga'], socialLinks: { instagram: 'coachn', facebook: '', twitter: '' } });
    expect(profile[0].body.photoUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect('dateOfBirth' in profile[0].body).toBe(false);
  });

  test('email registration when FitFlex can only send email codes; someone already registered is sent to sign in', async ({ page }) => {
    let taken = true;
    const api = await mockApi(page, world({ options: { pinLogin: true, smsCodes: false, emailCodes: true } }), (s, route) => (taken && s.path === '/auth/register/start' ? route.fulfill({ status: 409, json: { error: 'already_registered' } }) : undefined));
    await page.goto('/trainer/register/');
    await expect(page.getByTestId('tr-reg-kind-phone')).toHaveCount(0); // only what the server can send
    await page.getByTestId('tr-reg-contact').fill('not-an-email');
    await page.getByTestId('tr-reg-send').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('Enter a mobile number or an email.');
    await page.getByTestId('tr-reg-contact').fill('neema@example.test');
    await page.getByTestId('tr-reg-send').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('Someone already signs in with this.');
    await expect(page.getByTestId('tr-reg-error').getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', /\/login\/?$/);
    taken = false;
    await page.getByTestId('tr-reg-send').click();
    await expect(page.getByTestId('tr-reg-sent')).toContainText('neema@example.test');
    expect(api.calls('POST', '/auth/register/start').pop()!.body).toEqual({ email: 'neema@example.test', locale: 'en' });
    await page.getByTestId('tr-reg-change').click();
    await expect(page.getByTestId('tr-reg-contact-form')).toBeVisible();
  });

  test('refusals: too many tries, an expired code, a registration that took too long', async ({ page }) => {
    let mode = 'limit';
    await mockApi(page, world(), (s, route) => {
      if (mode === 'limit' && s.path === '/auth/register/start') return route.fulfill({ status: 429, json: { error: 'too_many_attempts', retryAfterSeconds: 900 } });
      if (mode === 'expired' && s.path === '/auth/register/confirm') return route.fulfill({ status: 400, json: { error: 'code_not_found_or_expired' } });
      if (mode === 'late' && s.path === '/auth/register/complete') return route.fulfill({ status: 401, json: { error: 'registration_token_invalid' } });
      return undefined;
    });
    await page.goto('/trainer/register/');
    await page.getByTestId('tr-reg-contact').fill('0712345678');
    await page.getByTestId('tr-reg-send').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('Too many tries.');
    mode = 'expired';
    await page.getByTestId('tr-reg-send').click();
    await page.getByTestId('tr-reg-code').fill('123456');
    await page.getByTestId('tr-reg-verify').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('has run out');
    mode = 'late';
    await page.getByTestId('tr-reg-verify').click();
    await page.getByTestId('tr-reg-name').fill('Neema');
    await page.getByTestId('tr-reg-pin').fill('4821');
    await page.getByTestId('tr-reg-pin2').fill('4821');
    await page.getByTestId('tr-reg-create').click();
    await expect(page.getByTestId('tr-reg-error')).toContainText('That took too long.');
    await expect(page.getByTestId('tr-reg-contact-form')).toBeVisible(); // back to step 1, still on the page (a 401 here is not a sign-out)
    await expect(page).toHaveURL(/\/trainer\/register\/?$/);
  });

  test('a lost answer when creating the account is not sent again: the page points to signing in', async ({ page }) => {
    const api = await mockApi(page, world(), (s, route) => (s.path === '/auth/register/complete' ? route.abort() : undefined));
    await verifyContact(page);
    await page.getByTestId('tr-reg-name').fill('Neema');
    await page.getByTestId('tr-reg-pin').fill('4821');
    await page.getByTestId('tr-reg-pin2').fill('4821');
    await page.getByTestId('tr-reg-create').click();
    await expect(page.getByTestId('tr-reg-unsure')).toContainText('Try signing in with +255712345678');
    await expect(page.getByTestId('tr-reg-create')).toHaveCount(0);
    expect(api.calls('POST', '/auth/register/complete')).toHaveLength(1);
  });

  test('step 3 on its own: an unfinished registration is picked up, an updated agreement is shown again, the date of birth is asked when required', async ({ page }) => {
    await signInNew(page);
    const w = world({ askDob: true });
    const api = await mockApi(page, w, (s, route) => (s.path === '/trainer/register' && s.body?.dateOfBirth === '2015-01-01' ? route.fulfill({ status: 400, json: { error: 'partner_under_18' } }) : undefined));
    await page.goto('/trainer/'); // signed in, no profile yet
    await expect(page).toHaveURL(/\/trainer\/register\/?$/);
    await expect(page.getByTestId('tr-reg-step')).toHaveText('Step 3 of 3');
    await page.getByTestId('tr-reg-gender').selectOption('male');
    await page.getByTestId('tr-reg-rate').fill('25000');
    await page.getByTestId('tr-reg-bio').fill('Boxing coach.');
    await page.getByTestId('tr-reg-photo-file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await page.getByTestId('tr-reg-agree').check();
    await page.getByTestId('tr-reg-finish').click();
    await expect(page.getByTestId('tr-reg-profile-form')).toContainText('Enter your date of birth.');
    await page.getByTestId('tr-reg-dob').fill('2015-01-01');
    w.termsVersion = '2026-12-01'; // the agreement changed while the form was open
    await page.getByTestId('tr-reg-finish').click();
    await expect(page.getByTestId('tr-reg-form-error')).toContainText('The agreement was updated.');
    await expect(page.getByTestId('tr-reg-agree')).not.toBeChecked();
    expect(api.calls('POST', '/trainer/register')).toHaveLength(0); // no profile before the agreement is on record
    await page.getByTestId('tr-reg-agree').check();
    await page.getByTestId('tr-reg-finish').click();
    await expect(page.getByTestId('tr-reg-profile-form')).toContainText('You must be 18 or older');
    await page.getByTestId('tr-reg-dob').fill('1994-03-21');
    await page.getByTestId('tr-reg-finish').click();
    await expect(page).toHaveURL(/\/trainer\/?$/);
    expect(api.calls('POST', '/me/terms').map(c => c.body.version)).toEqual(['2026-09-29', '2026-12-01']);
    expect(api.calls('POST', '/trainer/register').pop()!.body.dateOfBirth).toBe('1994-03-21');
  });

  test('a trainer who already has a profile is sent to the workspace, and registration says so when no code can be sent', async ({ page, browser }) => {
    await signInNew(page);
    await mockApi(page, world({ profile: { id: 'trn_1', userId: 'usr_new', displayName: 'Coach N', gyms: [], availability: [], hourlyRateTzs: 1, approvalStatus: 'approved' } }));
    await page.goto('/trainer/register/');
    await expect(page).toHaveURL(/\/trainer\/?$/);

    const other = await (await browser.newContext()).newPage();
    const api = await mockApi(other, world({ options: { pinLogin: true, smsCodes: false, emailCodes: false } }));
    await other.goto(new URL('/trainer/register/', page.url()).toString());
    await expect(other.getByTestId('tr-reg-off')).toContainText('Registration is not available right now');
    expect(api.calls('POST', '/auth/register/start')).toHaveLength(0);
    await other.context().close();
  });
});

test.describe('registration off', () => {
  test.skip(REG_ON, 'needs NEXT_PUBLIC_TRAINER_REGISTRATION=false (or the trainer portal off)');

  test('there is no way to register: no link, the page is closed, nothing is sent', async ({ page }) => {
    const api = await mockApi(page, world());
    await page.goto('/login/');
    await expect(page.getByTestId('pin-method-btn').or(page.getByRole('heading').first()).first()).toBeVisible();
    await expect(page.getByTestId('login-trainer-register')).toHaveCount(0);
    await page.goto('/trainer/register/');
    await expect(page).toHaveURL(/\/login\/?$/);
    await expect(page.getByTestId('tr-register')).toHaveCount(0);
    expect(api.seen.filter(s => s.path.startsWith('/auth/register') || s.path === '/trainer/register' || s.path === '/me/terms')).toHaveLength(0);
  });
});
