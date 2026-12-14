import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace (/trainer…, flag NEXT_PUBLIC_TRAINER_PORTAL): sign-in, menu, dashboard, weekly hours, profile.
// Mocked API; run with playwright.trainer-portal.config.ts (TRAINER_PORTAL_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';

const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };
const OWNER = { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1', email: 'owner@example.com' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAr7cBXkAAAAASUVORK5CYII=', 'base64');

type Seen = { method: string; path: string; body: any };
const profile = (extra: Record<string, unknown> = {}) => ({
  id: 'trn_1', userId: 'usr_tr', displayName: 'Coach B', fullName: 'Baraka Mushi', nickname: 'Coach B', phone: '+255712000333', photoUrl: '/storage/c1/a.webp', images: ['/storage/c1/a.webp'],
  specialties: ['Strength'], bio: 'Ten years coaching.', hourlyRateTzs: 30000, sessionRateCurrency: 'TZS', gymIds: ['gym-1'], gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness' }], pendingGyms: [{ id: 'gym-2', name: 'Masaki Fitness' }],
  status: 'active', approvalStatus: 'pending_approval', verified: false, socialLinks: { instagram: 'coachb' },
  availability: [{ day: 'monday', slots: ['07:00', '06:00'] }, { day: 'sat', slots: ['09:00'] }, { day: 'monday', gymId: 'gym-1', gymName: 'Mikocheni Fitness', slots: ['18:00'] }, { date: '2026-12-25', slots: ['10:00'] }],
  ...extra,
});

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { me?: any; pin?: any; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined } = {}) {
  const seen: Seen[] = [];
  const state = { me: opts.me ?? profile() };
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
    if (path === '/trainer/me' && method === 'GET') return route.fulfill({ json: state.me });
    if (path === '/trainer/me' && method === 'PUT') { state.me = { ...state.me, ...body, ...(body.displayName ? { fullName: body.displayName, displayName: body.nickname || body.displayName } : {}) }; return route.fulfill({ json: state.me }); }
    if (path === '/settings/specialties') return route.fulfill({ json: ['Strength', 'Yoga', 'Boxing'] });
    if (path === '/me/profile') return route.fulfill({ json: { ok: true } });
    if (path === '/auth/options') return route.fulfill({ json: { pinLogin: true } });
    if (path === '/auth/pin/login') return route.fulfill({ json: opts.pin ?? { token: 'tok-tr', user: TRAINER, personas: [] } });
    if (path === '/auth/switch-persona') return route.fulfill({ json: { token: 'tok-owner', user: OWNER } });
    if (path === '/owner/gyms') return route.fulfill({ json: [{ id: 'gym-1', name: 'Mikocheni Fitness' }] });
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, state, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}
async function pinSignIn(page: Page) {
  // Warm-up: `next dev` compiles a route on its first visit, and a client-side redirect into a route that is still
  // compiling can be dropped. Opening the targets once (signed out: each bounces to /login) compiles them first.
  for (const path of ['/trainer/', '/dashboard/']) await page.goto(path);
  await page.goto('/login/');
  await page.getByTestId('pin-method-btn').click();
  await page.getByTestId('pin-identifier-input').fill('baraka@example.com');
  await page.getByTestId('pin-input').fill('0000');
  await page.getByTestId('pin-submit').click();
}

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true');

  test('a trainer signs in with their PIN and lands in the trainer workspace', async ({ page }) => {
    await mockApi(page);
    await pinSignIn(page);
    await expect(page).toHaveURL(/\/trainer\/?$/);
    await expect(page.getByTestId('tr-hello')).toHaveText('Hello, Coach B');
    await expect(page.getByTestId('tr-status')).toContainText('Waiting for FitFlex approval');
    await expect(page.getByTestId('tr-rate')).toContainText('30,000');
    await expect(page.getByTestId('tr-gyms')).toContainText('Mikocheni Fitness');
    await expect(page.getByTestId('tr-gyms')).toContainText('Waiting for the gym: Masaki Fitness');
    await expect(page.getByTestId('tr-hours-summary')).toContainText('3 hours a week'); // gym-specific and dated hours are not weekly hours
    await expect(page.locator('a[href^="/trainer/availability"]').first()).toBeAttached();
  });

  test('someone who is also a gym owner lands on the gym side first', async ({ page }) => {
    const api = await mockApi(page, { pin: { token: 'tok-tr', user: TRAINER, personas: [{ id: 'usr_tr', userType: 'trainer' }, { id: 'owner-1', userType: 'gym_operator' }] } });
    await pinSignIn(page);
    await expect(page).toHaveURL(/\/dashboard\/?$/);
    expect(api.calls('POST', '/auth/switch-persona')).toHaveLength(1);
  });

  test('a trainer only sees the trainer area, and nobody else sees it', async ({ page, browser }) => {
    await signIn(page, TRAINER);
    await mockApi(page);
    await page.goto('/dashboard/');
    await expect(page).toHaveURL(/\/trainer\/?$/);
    await page.goto('/owner/manage/');
    await expect(page).toHaveURL(/\/trainer\/?$/);

    const other = await (await browser.newContext()).newPage();
    await signIn(other, OWNER);
    const api = await mockApi(other);
    await other.goto(new URL('/trainer/', page.url()).toString());
    await expect(other).toHaveURL(/\/dashboard\/?$/);
    expect(api.calls('GET', '/trainer/me')).toHaveLength(0);
    await other.context().close();
  });

  test('weekly hours: edit a day, copy it to the weekdays, and keep hours set for a gym or a date', async ({ page }) => {
    await signIn(page, TRAINER);
    const api = await mockApi(page);
    await page.goto('/trainer/availability/');
    await expect(page.getByTestId('tr-slot-06:00')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('tr-slot-18:00')).toHaveAttribute('aria-pressed', 'false'); // 18:00 is the gym's own entry
    await expect(page.getByTestId('tr-kept')).toContainText('(2)');
    await page.getByTestId('tr-slot-08:00').click();
    await page.getByTestId('tr-slot-06:00').click();
    await page.getByTestId('tr-copy-weekdays').click();
    await page.getByTestId('tr-day-saturday').click();
    await expect(page.getByTestId('tr-slot-09:00')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('tr-preset-off').click();
    await page.getByTestId('tr-day-sunday').click();
    await page.getByTestId('tr-preset-evenings').click();
    await page.getByTestId('tr-hours-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('Your weekly hours were saved.');
    const sent = api.calls('PUT', '/trainer/me');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ availability: [
      { day: 'monday', gymId: 'gym-1', gymName: 'Mikocheni Fitness', slots: ['18:00'] }, { date: '2026-12-25', slots: ['10:00'] },
      ...['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map(day => ({ day, slots: ['07:00', '08:00'] })),
      { day: 'sunday', slots: ['17:00', '18:00', '19:00', '20:00'] },
    ] });
  });

  test('profile: problems are marked, then it is saved without touching the weekly hours', async ({ page }) => {
    await signIn(page, TRAINER);
    let refuse = true;
    const api = await mockApi(page, { override: (s, route) => (refuse && s.method === 'PUT' && s.path === '/trainer/me' ? route.fulfill({ status: 400, json: { error: 'invalid_social_handle' } }) : undefined) });
    await page.goto('/trainer/profile/');
    await expect(page.getByTestId('tr-name')).toHaveValue('Baraka Mushi'); // the trainer's own name, not the nickname
    await expect(page.getByTestId('tr-specialty-Strength')).toBeChecked();
    await page.getByTestId('tr-name').fill('');
    await page.getByTestId('tr-nickname').fill('B');
    await page.getByTestId('tr-rate-input').fill('30k');
    await page.getByTestId('tr-photo-remove-0').click();
    await page.getByTestId('tr-profile-save').click();
    await expect(page.getByTestId('tr-error')).toContainText('Fix the marked fields first.');
    for (const text of ['Enter your name.', 'A nickname is 2 to 30 characters.', 'Enter a whole amount', 'Add at least one photo.']) await expect(page.getByTestId('tr-profile')).toContainText(text);
    expect(api.calls('PUT', '/trainer/me')).toHaveLength(0);

    await page.getByTestId('tr-name').fill('Baraka J. Mushi');
    await page.getByTestId('tr-nickname').fill('');
    await page.getByTestId('tr-rate-input').fill('35000');
    await page.getByTestId('tr-specialty-Yoga').check();
    await page.getByTestId('tr-photo-file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('tr-photo-0')).toBeVisible();
    await page.getByTestId('tr-profile-save').click();
    await expect(page.getByTestId('tr-error')).toContainText('social media names was not accepted');
    refuse = false;
    await page.getByTestId('tr-profile-save').click();
    await expect(page.getByTestId('tr-notice')).toContainText('Your profile was saved.');
    const body = api.calls('PUT', '/trainer/me').pop()!.body;
    expect(body).toMatchObject({ displayName: 'Baraka J. Mushi', nickname: '', phone: '+255712000333', specialties: ['Strength', 'Yoga'], hourlyRateTzs: 35000, sessionRateCurrency: 'TZS', bio: 'Ten years coaching.', socialLinks: { instagram: 'coachb', facebook: '', twitter: '' } });
    expect(body.images).toHaveLength(1);
    expect(body.images[0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(body.photoUrl).toBe(body.images[0]);
    expect('availability' in body).toBe(false);
    await expect.poll(() => api.calls('POST', '/me/profile').length).toBe(1);
    expect(api.calls('POST', '/me/profile')[0].body).toEqual({ displayName: 'Baraka J. Mushi', phone: '+255712000333' });
  });

  test('profile: specialties stored as codes by the app are ticked once, by name, and saved without copies', async ({ page }) => {
    await signIn(page, TRAINER);
    const api = await mockApi(page, {
      me: profile({ specialties: ['weight_training', 'cardio', 'Weight Training', 'zumba_gold'] }),
      override: (s, route) => (s.path === '/settings/specialties' ? route.fulfill({ json: ['Weight Training', 'Cardio', 'CrossFit'] }) : undefined),
    });
    const saved = async () => { await page.getByTestId('tr-profile-save').click(); await expect(page.getByTestId('tr-notice')).toContainText('Your profile was saved.'); return api.calls('PUT', '/trainer/me').pop()!.body.specialties; };
    // Home names them too.
    await page.goto('/trainer/');
    await expect(page.getByText('Weight Training, Cardio, Zumba Gold', { exact: true })).toBeVisible();

    await page.goto('/trainer/profile/');
    const box = page.getByTestId('tr-specialties');
    await expect(box.locator('label')).toHaveText(['Weight Training', 'Cardio', 'CrossFit', 'Zumba Gold']);
    for (const name of ['Weight Training', 'Cardio', 'Zumba Gold']) await expect(box.getByLabel(name, { exact: true })).toBeChecked();
    await expect(box.getByLabel('CrossFit', { exact: true })).not.toBeChecked();

    // Nothing touched: sent as stored.
    expect(await saved()).toEqual(['weight_training', 'cardio', 'Weight Training', 'zumba_gold']);
    // Unticking removes the code and the name; ticking again adds it once.
    await box.getByLabel('Weight Training', { exact: true }).uncheck();
    await box.getByLabel('CrossFit', { exact: true }).check();
    expect(await saved()).toEqual(['cardio', 'zumba_gold', 'CrossFit']);
    await box.getByLabel('Weight Training', { exact: true }).check();
    expect(await saved()).toEqual(['cardio', 'zumba_gold', 'CrossFit', 'Weight Training']);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=false');

  test('a trainer is refused at sign-in as before, and the trainer area is closed', async ({ page }) => {
    const api = await mockApi(page);
    await pinSignIn(page);
    await expect(page).toHaveURL(/\/login\/?$/);
    await expect(page.getByRole('alert').first()).toBeVisible();
    await page.goto('/trainer/');
    await expect(page).toHaveURL(/\/login\/?$/); // not signed in: nothing was stored
    expect(api.calls('GET', '/trainer/me')).toHaveLength(0);
  });
});
