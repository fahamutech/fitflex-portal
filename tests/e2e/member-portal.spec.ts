import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n';

// Member portal (/m): slice 1 sign-in, Today, Pass and paying by mobile money, check-in QR; slice 2 Gyms, Trainers, Orders; slice 3 Activity, Challenges, Events, Me. The API is mocked. Run twice:
//   npx playwright test --config playwright.member-portal.config.ts                        (flag on)
//   MEMBER_PORTAL_FLAG=false npx playwright test --config playwright.member-portal.config.ts (flag off)
const FLAG_ON = (process.env.MEMBER_PORTAL_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const TOKEN = 'MEMBERTOKEN-abc';
const QR = 'usr_m1.29384756.SIGSIGSIGSIGSIG1';
const en = messages.en;
const sw = messages.sw;

const PASSES = [
  { id: 'basic', key: 'basic', label: 'Basic', price: 60000, visitCap: 16 },
  { id: 'pro', key: 'pro', label: 'Pro', price: 150000, visitCap: 18 },
  { id: 'premium', key: 'premium', label: 'Premium', price: 250000, visitCap: 20 },
];
const USER = { id: 'usr_m1', userType: 'member', name: 'Neema Mushi', phone: '0754123678', publicId: 'FF-4821' };
const ACTIVE = { id: 'sub1', tier: 'pro', type: 'platform_pass', status: 'active', expiresAt: '2030-11-18T21:00:00.000Z' };
const PAY = { id: 'pay_1', tier: 'basic', amountTzs: 60000, status: 'pending', requestedAt: '2026-11-03T08:00:00.000Z', provider: 'admin_approved', reference: null };

const GYMS = [
  { id: 'g1', name: 'Kijiweni Strength Club', tier: 'standard', location: 'Sinza', verified: true, rating: 4.6, reviewCount: 82,
    operatingHours: { default: { open: '05:30', close: '22:00' } }, amenities: ['Lockers'], coordinates: { lat: -6.78, lng: 39.22 } },
  { id: 'g2', name: 'Msasani Bay Fitness', tier: 'premium', location: 'Msasani' },
];
const TRAINERS = [
  { id: 't1', displayName: 'Coach Daudi', specialties: ['Strength'], hourlyRateTzs: 35000, gyms: [{ id: 'g1', name: 'Kijiweni Strength Club' }], gymIds: ['g1'], bookable: true },
  { id: 't2', displayName: 'Coach Rehema', specialties: ['HIIT'], hourlyRateTzs: 30000, gyms: [{ id: 'g2', name: 'Msasani Bay Fitness' }], gymIds: ['g2'], bookable: true },
];
const ORDERS = [
  { id: 'ord_ready001', items: [{ productId: 'p1', name: 'Whey protein 1 kg', qty: 1 }], totalTzs: 85000, status: 'ready_for_pickup', deliveryMethod: 'gym_pickup', pickupGymId: 'g1', paymentStatus: 'paid', createdAt: '2026-11-01T08:00:00.000Z' },
  { id: 'ord_onway002', items: [{ productId: 'p2', name: 'Resistance bands', qty: 2 }], totalTzs: 42000, status: 'dispatched', deliveryMethod: 'gym_pickup', pickupGymId: 'g1', paymentStatus: 'paid', createdAt: '2026-11-02T08:00:00.000Z' },
  { id: 'ord_done003', items: [{ productId: 'p3', name: 'Lifting gloves', qty: 1 }], totalTzs: 20000, status: 'delivered', deliveryMethod: 'gym_pickup', pickupGymId: 'g1', paymentStatus: 'paid', createdAt: '2026-10-10T08:00:00.000Z' },
];
const CHALLENGES = [
  { id: 'ch_open', name: 'Run 50 km in November', type: 'distance_km', target: 50, startDate: '2030-11-01', endDate: '2030-11-30', mode: 'individual', phase: 'upcoming', joined: false, leaderboardOptIn: false, participantCount: 412, teams: [], creator: null },
  { id: 'ch_mine', name: '12 gym visits', type: 'gym_attendance', target: 12, startDate: '2026-10-20', endDate: '2030-11-20', mode: 'individual', phase: 'active', joined: true, leaderboardOptIn: false, participantCount: 1038, teams: [], creator: null },
];
const EVENT = { id: 'ev1', title: 'Coastline 10K', startsAt: '2030-11-22T03:30:00.000Z', availability: 'open', venue: { name: 'Coco Beach', city: 'Dar es Salaam' }, fromPriceTzs: 0, distancesM: [5000, 10000], organizer: { name: 'Dar Runners' } };
type Json = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Json => ({ status, body });
interface Mock { [route: string]: Json | ((n: number, body: any) => Json) }
interface Req { method: string; path: string; auth: string | null; body: any; headers: Record<string, string> }

function base(): Mock {
  return {
    'GET /auth/options': ok({ pinLogin: true }),
    'POST /auth/pin/login': ok({ token: TOKEN, user: USER }),
    'GET /me': ok({ user: USER, subscription: null, pendingPayment: null, visitsUsed: 0, visitCap: null }),
    'GET /passes': ok(PASSES),
    'GET /me/upgrade-options': ok({ options: [{ tier: 'premium', label: 'Premium', monthlyPrice: 250000, visits: 20, differenceTzs: 100000 }] }),
    'GET /payments/options': ok({ enabled: true, provider: 'azampay', environment: 'production' }),
    'GET /me/payments': ok([]),
    'GET /me/checkins': ok([{ id: 'c1', timestamp: '2026-11-02T06:10:00.000Z', gym: { id: 'g1', name: 'Kijiweni Strength Club' } }]),
    'GET /me/qr': ok({ token: QR, expiresAt: new Date(Date.now() + 60_000).toISOString(), rotatesEverySeconds: 60 }),
    'POST /me/subscribe': ok({ subscription: { id: 'sub2' }, paymentRequest: PAY }, 202),
    'POST /me/payments/pay_1/mobile-money': ok({ state: 'in_progress', paymentRequest: PAY }, 202),
    'POST /me/payments/pay_1/mobile-money/refresh': n => ok({ state: n < 2 ? 'in_progress' : 'completed', paymentRequest: PAY }),
    'GET /gyms': ok(GYMS),
    'GET /me/favorites/gyms': ok({ favoriteGymIds: ['g2'] }),
    'PUT /me/favorites/gyms/g1': ok({ ok: true }),
    'GET /trainers': ok(TRAINERS),
    'GET /trainers/t1/schedule': ok({ days: [{ date: '2030-01-10', weekday: 'thu', slots: [{ slot: '06:00', status: 'booked' }, { slot: '17:30', status: 'available' }] }] }),
    'POST /me/trainer-bookings/quote': ok({ summary: { trainerId: 't1', gymId: 'g1', slots: [{ date: '2030-01-10', slot: '17:30' }], currency: 'TZS', pricePerSession: 35000, discountPct: 10, subtotal: 35000, discount: 3500, total: 31500 } }),
    'POST /me/trainer-bookings': ok({ bookings: [{ id: 'b1' }], paymentRequest: { ...PAY, id: 'pay_t1', amountTzs: 31500 } }, 201),
    'POST /me/payments/pay_t1/mobile-money': ok({ state: 'in_progress' }, 202),
    'POST /me/payments/pay_t1/mobile-money/refresh': ok({ state: 'completed' }),
    'GET /me/trainer-bookings': ok([]),
    'GET /me/shop-orders': ok(ORDERS),
    'GET /me/activities': ok([
      { id: 'act_run', type: 'running', source: 'fitflex', startedAt: new Date(Date.now() - 86400_000).toISOString(), durationMinutes: 48, movingSeconds: 2856, distanceKm: 8.2, hasRoute: true },
      { id: 'act_wk', type: 'strength', source: 'manual', startedAt: new Date(Date.now() - 2 * 86400_000).toISOString(), durationMinutes: 52 },
    ]),
    'GET /me/activities/act_run/route': ok({ route: { activityId: 'act_run', segments: [[[-6.75, 39.27, null, 0, 5], [-6.76, 39.28, null, 60000, 5], [-6.77, 39.27, null, 120000, 5]]] } }),
    'DELETE /me/activities/act_run': ok({ ok: true }),
    'GET /me/challenges': ok({ challenges: CHALLENGES }),
    'POST /challenges/ch_open/join': ok({ ok: true }),
    'GET /challenges/ch_mine/leaderboard': ok({ individuals: [{ rank: 1, name: 'Neema K.', progress: 12, fraction: 1, completed: true }], you: { optedIn: false, rank: 3, of: 10, progress: 7 }, teamStandings: [] }),
    'GET /me/communication-preferences': ok({ preferences: { inAppMarketing: true, pushMarketing: false, smsMarketing: false, whatsappMarketing: false, smsAvailable: true, whatsappAvailable: false } }),
    'PUT /me/communication-preferences': ok({ ok: true }),
    'POST /me/profile': ok({ ok: true }),
    'DELETE /me': ok({ ok: true }),
    'GET /events/options': ok({ discovery: true, registration: true, payment: 'provider', consentTextVersion: 'v3' }),
    'GET /events': ok({ items: [EVENT] }),
    'GET /events/ev1': ok({ ...EVENT, categories: [{ id: 'c10', name: '10K', distanceM: 10000, availability: 'open', ticketTypes: [{ id: 'tt10', name: 'Standard', priceTzs: 35000, availability: 'open' }] },
      { id: 'c5', name: '5K', distanceM: 5000, availability: 'open', ticketTypes: [{ id: 'tt5', name: 'Fun run', priceTzs: 0, availability: 'open' }] }] }),
    'POST /me/event-orders/quote': (_n, b) => ok({ valid: true, quote: { currency: 'TZS', subtotalTzs: b.lines[0].ticketTypeId === 'tt5' ? 0 : 35000, discountTzs: 0, feesTzs: 0, totalTzs: b.lines[0].ticketTypeId === 'tt5' ? 0 : 35000 },
      participants: [{ index: 0, ok: true, problems: [] }], problems: [], fields: { phone: 'required', dateOfBirth: 'off' }, consentText: { version: 'v3', self: { en: 'I agree to take part.', sw: 'Ninakubali kushiriki.' } } }),
    'POST /me/event-orders': (_n, b) => ok({ order: b.lines[0].ticketTypeId === 'tt5' ? { id: 'eo_free', reference: 'EV-2', status: 'awaiting_payment', totalTzs: 0 } : { id: 'eo1', reference: 'EV-1', status: 'awaiting_payment', totalTzs: 35000 } }, 201),
    'POST /me/event-orders/eo_free/payment': ok({ next: { payment: 'none', paymentRequestId: null }, order: { id: 'eo_free', status: 'confirmed', totalTzs: 0 } }, 201),
    'POST /me/event-orders/eo1/payment': ok({ next: { payment: 'provider', paymentRequestId: 'pay_ev1' }, order: { id: 'eo1', status: 'awaiting_payment', totalTzs: 35000 } }, 201),
    'POST /me/payments/pay_ev1/mobile-money': ok({ state: 'in_progress' }, 202),
    'POST /me/payments/pay_ev1/mobile-money/refresh': ok({ state: 'completed' }),
    'GET /me/event-orders': ok({ items: [], nextCursor: null }),
    'GET /me/event-tickets': ok({ items: [{ registrationId: 'reg1', displayCode: 'K7Q2', state: 'active', event: EVENT, category: { name: '10K' } }] }),
    'GET /me/event-registrations/reg1/ticket': ok({ ticket: { displayCode: 'K7Q2', state: 'active' }, qrPayload: 'FFEV1:TICKETTOKEN' }),
  };
}

async function setup(page: Page, over: Mock = {}, signedIn = true) {
  const m = { ...base(), ...over };
  const reqs: Req[] = [];
  const counts: Record<string, number> = {};
  const urls: string[] = [];
  page.on('framenavigated', f => urls.push(f.url()));
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    let body: any = null;
    try { body = req.postData() ? JSON.parse(req.postData()!) : null; } catch { /* not json */ }
    const key = `${req.method()} ${path}`;
    reqs.push({ method: req.method(), path, auth: req.headers()['authorization'] ?? null, body, headers: req.headers() });
    counts[key] = (counts[key] ?? 0) + 1;
    const v = m[key];
    const r = !v ? ok({ error: 'not_found' }, 404) : typeof v === 'function' ? v(counts[key], body) : v;
    await route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(r.body) });
  });
  if (signedIn) {
    await page.addInitScript(([t, u]) => { localStorage.setItem('ff_member_session', JSON.stringify({ token: t, user: u })); }, [TOKEN, USER] as const);
  }
  return { reqs, urls, count: (k: string) => counts[k] ?? 0 };
}

test.describe('member portal, flag off', () => {
  test.skip(FLAG_ON, 'flag-off build only');
  test('every page shows "not available yet" and makes no request', async ({ page }) => {
    const h = await setup(page);
    for (const p of ['/m/', '/m/signin/', '/m/pass/', '/m/check-in/', '/m/gyms/', '/m/trainers/', '/m/orders/', '/m/activity/', '/m/challenges/', '/m/events/', '/m/me/', '/m/payment-return/?paymentRequestId=pay_1&result=success']) {
      await page.goto(p);
      await expect(page.getByTestId('member-flag-off')).toBeVisible();
    }
    expect(h.reqs).toHaveLength(0);
  });
});

test.describe('member portal, flag on', () => {
  test.skip(!FLAG_ON, 'flag-on build only');

  test('signed out: /m sends to sign-in; PIN sign-in opens Today and stores only the member session', async ({ page }) => {
    const h = await setup(page, {}, false);
    await page.goto('/m/');
    // The first spec on a fresh dev server: the sign-in page may still be compiling.
    await expect(page).toHaveURL(/\/m\/signin\/$/, { timeout: 30_000 });
    await page.getByTestId('member-signin-identifier').fill('0754123678');
    await page.getByTestId('member-signin-pin').fill('4821');
    await page.getByTestId('member-signin-submit').click();
    await expect(page.getByTestId('member-today-page')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Hello, Neema' })).toBeVisible();
    const login = h.reqs.find(r => r.path === '/auth/pin/login')!;
    expect(login.body).toEqual({ phone: '0754123678', pin: '4821' });
    expect(h.reqs.find(r => r.path === '/me')!.auth).toBe(`Bearer ${TOKEN}`);
    // The staff portal session keys are never written, and no PIN or token goes in an address.
    const stored = await page.evaluate(() => ({ token: localStorage.getItem('token'), user: localStorage.getItem('user') }));
    expect(stored).toEqual({ token: null, user: null });
    for (const u of h.urls) { expect(u).not.toContain('4821'); expect(u).not.toContain(TOKEN); }
  });

  test('a wrong PIN shows the message; a staff account is turned away', async ({ page }) => {
    await setup(page, {
      'POST /auth/pin/login': n => n === 1 ? ok({ error: 'invalid_credentials' }, 401) : ok({ token: 'STAFF', user: { id: 'a1', userType: 'admin' } }),
    }, false);
    await page.goto('/m/signin/');
    await page.getByTestId('member-signin-identifier').fill('0754123678');
    await page.getByTestId('member-signin-pin').fill('1111');
    await page.getByTestId('member-signin-submit').click();
    await expect(page.getByTestId('member-signin-error')).toHaveText(en['web.checkin.err.wrong_pin']);
    await page.getByTestId('member-signin-pin').fill('2222');
    await page.getByTestId('member-signin-submit').click();
    await expect(page.getByTestId('member-signin-error')).toHaveText(en['member.signin.notMember']);
    expect(await page.evaluate(() => localStorage.getItem('ff_member_session'))).toBeNull();
  });

  test('no pass: choose Basic, pay by mobile money, confirmed only when the server says completed', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-basic').check();
    await page.getByTestId('member-pass-continue').click();
    await expect(page.getByTestId('member-pay-phone')).toHaveValue('0754123678');
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toBeVisible();
    await expect(page.getByTestId('member-pay-done')).toBeVisible({ timeout: 20_000 });
    expect(h.reqs.find(r => r.path === '/me/subscribe')!.body).toEqual({ type: 'platform_pass', tier: 'basic' });
    // The wallet is preselected from the number (075 → M-Pesa) and sent as `network`.
    expect(h.reqs.find(r => r.path === '/me/payments/pay_1/mobile-money')!.body).toEqual({ phone: '0754123678', network: 'Mpesa' });
    expect(h.count('POST /me/payments/pay_1/mobile-money/refresh')).toBeGreaterThanOrEqual(2);
  });

  test('a failed payment says no money was taken and retries the same request', async ({ page }) => {
    const h = await setup(page, { 'POST /me/payments/pay_1/mobile-money/refresh': ok({ state: 'failed', paymentRequest: PAY }) });
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-basic').check();
    await page.getByTestId('member-pass-continue').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-failed')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: en['member.pay.tryAgain'] }).click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toBeVisible();
    expect(h.count('POST /me/subscribe')).toBe(1);
    expect(h.count('POST /me/payments/pay_1/mobile-money')).toBe(2);
  });

  test('active pass: shows visits and offers moving up for the difference', async ({ page }) => {
    await setup(page, { 'GET /me': ok({ user: USER, subscription: ACTIVE, pendingPayment: null, visitsUsed: 11, visitCap: 18 }) });
    await page.goto('/m/pass/');
    await expect(page.getByTestId('member-pass-current')).toContainText('11 of 18 visits used');
    await expect(page.getByTestId('member-pass-choose')).toContainText(en['member.pass.upgradeTitle']);
    await expect(page.getByTestId('member-pass-option-premium')).toBeVisible();
    await expect(page.getByTestId('member-pass-option-basic')).toHaveCount(0);
  });

  test('a pass that opens every gym level: visits at each level on Today, Pass and Gyms', async ({ page }) => {
    const all = (n: [number, number, number, number]) => ['standard', 'midtier', 'premium', 'luxury_executive'].map((level, i) => ({ level, visits: n[i] }));
    const lv = (level: string, left: number, after: [number, number, number, number]) => ({ level, listed: true, left, max: left, after: { standard: after[0], midtier: after[1], premium: after[2], luxury_executive: after[3] } });
    await setup(page, {
      'GET /me': ok({ user: USER, subscription: { ...ACTIVE, tier: 'basic' }, pendingPayment: null, visitsUsed: 0, visitCap: 16,
        passVisits: { visitsMade: 0, levels: [lv('standard', 16, [15, 7, 3, 1]), lv('midtier', 8, [14, 7, 3, 1]), lv('premium', 4, [12, 6, 3, 1]), lv('luxury_executive', 1, [8, 4, 2, 0])] } }),
      'GET /passes': ok([{ ...PASSES[0], gymAccess: 'luxury_executive', visitsByLevel: all([16, 8, 4, 1]) }]),
      'GET /me/upgrade-options': ok({ options: [{ tier: 'pro', label: 'Pro', monthlyPrice: 150000, visits: 30, differenceTzs: 90000, visitsByLevel: all([30, 20, 10, 3]) }] }),
    });
    const LEFT = 'You have left: Luxury 1 time, or Premium 4 times, or Mid-tier 8 times, or Standard 16 times.';
    await page.goto('/m/');
    await expect(page.getByTestId('member-today-levels')).toHaveText(LEFT);
    await page.goto('/m/pass/');
    await expect(page.getByTestId('member-pass-levels')).toHaveText(LEFT);
    await expect(page.getByTestId('member-pass-choose')).toContainText('Enter any FitFlex gym. Each month: Luxury up to 3 times, or Premium up to 10 times, or Mid-tier up to 20 times, or Standard every day, or mix them.');
    await page.goto('/m/gyms/');
    await page.getByTestId('member-gym-g1').click();
    await expect(page.getByTestId('member-gym-visits')).toHaveText('With your pass you can come 16 times this month.');
    await expect(page.getByTestId('member-gym-drop')).toHaveText('If you check in here, your Premium visits drop from 4 to 3.');
  });

  test('wallet: guessed from the number, a pick wins over later typing, and the choice is sent as network', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-basic').check();
    await page.getByTestId('member-pass-continue').click();
    await expect(page.getByTestId('member-pay-wallet-Mpesa')).toBeChecked();
    await page.getByTestId('member-pay-phone').fill('0684123678');
    await expect(page.getByTestId('member-pay-wallet-Airtel')).toBeChecked();
    await page.getByTestId('member-pay-wallet-Azampesa').check();
    await page.getByTestId('member-pay-phone').fill('0714123678');
    await expect(page.getByTestId('member-pay-wallet-Azampesa')).toBeChecked();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toBeVisible();
    expect(h.reqs.find(r => r.path === '/me/payments/pay_1/mobile-money')!.body).toEqual({ phone: '0714123678', network: 'Azampesa' });
  });

  test('wallet: a number that names no wallet asks for one before sending; network_required from the server shows beside the choice', async ({ page }) => {
    const h = await setup(page, { 'POST /me/payments/pay_1/mobile-money': ok({ error: 'network_required' }, 400) });
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-basic').check();
    await page.getByTestId('member-pass-continue').click();
    await page.getByTestId('member-pay-phone').fill('0734123678');
    for (const w of ['Mpesa', 'Tigo', 'Airtel', 'Halopesa', 'Azampesa']) await expect(page.getByTestId(`member-pay-wallet-${w}`)).not.toBeChecked();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-wallet-error')).toHaveText(en['member.err.network_required']);
    expect(h.count('POST /me/subscribe')).toBe(0);
    await page.getByTestId('member-pay-wallet-Tigo').check();
    await expect(page.getByTestId('member-pay-wallet-error')).toHaveCount(0);
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-wallet-error')).toHaveText(en['member.err.network_required']);
    await expect(page.getByTestId('member-pay-error')).toHaveCount(0);
    expect(h.reqs.find(r => r.path === '/me/payments/pay_1/mobile-money')!.body).toEqual({ phone: '0734123678', network: 'Tigo' });
  });

  test('a prompt that ran out (state none) offers to send it again on the same request', async ({ page }) => {
    const h = await setup(page, { 'POST /me/payments/pay_1/mobile-money/refresh': n => ok({ state: n < 2 ? 'none' : 'completed', paymentRequest: PAY }) });
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-basic').check();
    await page.getByTestId('member-pass-continue').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-expired')).toContainText(en['member.pay.expiredTitle'], { timeout: 15_000 });
    await page.getByTestId('member-pay-send-again').click();
    await expect(page.getByTestId('member-pay-done')).toBeVisible({ timeout: 15_000 });
    expect(h.count('POST /me/subscribe')).toBe(1);
    expect(h.count('POST /me/payments/pay_1/mobile-money')).toBe(2);
  });

  test('a held payment (no_open_attempt) says the team is checking it and offers no second prompt', async ({ page }) => {
    const h = await setup(page, { 'POST /me/payments/pay_1/mobile-money/refresh': ok({ state: 'held', reason: 'no_open_attempt', paymentRequest: PAY }) });
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-basic').check();
    await page.getByTestId('member-pass-continue').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-held')).toContainText(en['member.pay.heldBody'], { timeout: 15_000 });
    await expect(page.getByTestId('member-pay-send-again')).toHaveCount(0);
    expect(h.count('POST /me/payments/pay_1/mobile-money')).toBe(1);
  });

  test('a pending AzamPay request whose prompt is out can be continued', async ({ page }) => {
    const prompted = { ...PAY, provider: 'azampay', reference: 'AZM-TXN-1' };
    const h = await setup(page, { 'GET /me': ok({ user: USER, subscription: null, pendingPayment: prompted, visitsUsed: 0, visitCap: null }) });
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-pay-existing').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toBeVisible();
    expect(h.count('POST /me/subscribe')).toBe(0);
    expect(h.count('POST /me/payments/pay_1/mobile-money')).toBe(1);
  });

  test('a pending request with a typed transaction ID (from before paying by hand ended) waits for the team', async ({ page }) => {
    await setup(page, { 'GET /me': ok({ user: USER, subscription: null, pendingPayment: { ...PAY, memberReference: 'QGH7XK2L9P' }, visitsUsed: 0, visitCap: null }) });
    await page.goto('/m/pass/');
    await expect(page.getByTestId('member-pass-pending')).toContainText(en['member.pay.pendingManual']);
    await expect(page.getByTestId('member-pass-pay-existing')).toHaveCount(0);
  });

  test('the options answer has no manual block: a stale one is ignored and the pass is paid by the phone prompt', async ({ page }) => {
    const h = await setup(page, { 'GET /payments/options': ok({ enabled: true, provider: 'azampay', environment: 'production', manual: { enabled: true, lipaNamba: '5123456', accountName: 'FITFLEX AFRICA', referenceRequired: true, payerPhoneRequired: true } }) });
    await page.goto('/m/pass/');
    await page.getByTestId('member-pass-option-pro').check();
    await page.getByTestId('member-pass-continue').click();
    await expect(page.getByTestId('member-pay-mobile')).toBeVisible();
    await expect(page.getByTestId('member-pay-manual')).toHaveCount(0);
    await expect(page.getByTestId('member-pay-mobile')).not.toContainText('5123456');
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toBeVisible();
    expect(h.reqs.find(r => r.path === '/me/subscribe')!.body).toEqual({ type: 'platform_pass', tier: 'pro' });
  });

  test('check-in QR is drawn in the page (no image service) and the token never appears in an address', async ({ page }) => {
    const h = await setup(page, { 'GET /me': ok({ user: USER, subscription: ACTIVE, pendingPayment: null, visitsUsed: 1, visitCap: 18 }) });
    const external: string[] = [];
    page.on('request', r => { if (!r.url().startsWith('http://localhost')) external.push(r.url()); });
    await page.goto('/m/check-in/');
    await expect(page.getByTestId('member-qr').locator('svg')).toBeVisible();
    await expect(page.getByTestId('member-qr')).toContainText('FF-4821');
    expect(external).toEqual([]);
    for (const u of h.urls) expect(u).not.toContain(QR);
  });

  test('a 401 ends only the member session and returns to sign-in', async ({ page }) => {
    await setup(page, { 'GET /me': ok({ error: 'unauthorized' }, 401) });
    await page.addInitScript(() => { localStorage.setItem('token', 'STAFF-TOKEN'); localStorage.setItem('user', '{"id":"a1","userType":"admin"}'); });
    await page.goto('/m/');
    await expect(page).toHaveURL(/\/m\/signin\/$/);
    const s = await page.evaluate(() => ({ member: localStorage.getItem('ff_member_session'), staff: localStorage.getItem('token') }));
    expect(s).toEqual({ member: null, staff: 'STAFF-TOKEN' });
  });

  test('gym passes are off in a build without NEXT_PUBLIC_GYM_CUSTOM_PASSES: no nav item, no request', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/gym-passes/');
    await expect(page.getByTestId('member-gym-passes-off')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gym passes', exact: true })).toHaveCount(0);
    expect(h.reqs.filter(r => r.path.includes('gym-pass'))).toEqual([]);
  });

  test('Swahili: the language switch translates the member pages', async ({ page }) => {
    await setup(page);
    await page.goto('/m/');
    await page.getByTestId('member-lang-toggle').click();
    await expect(page.getByRole('link', { name: sw['member.nav.pass'], exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Habari, Neema' })).toBeVisible();
  });

  test('gyms: search, pass coverage from the pass level, save a favourite', async ({ page }) => {
    const h = await setup(page, { 'GET /me': ok({ user: USER, subscription: { ...ACTIVE, tier: 'basic' }, pendingPayment: null, visitsUsed: 1, visitCap: 16 }),
      'GET /passes': ok(PASSES.map(p => ({ ...p, gymAccess: p.key === 'basic' ? 'standard' : 'premium' }))) });
    await page.goto('/m/gyms/');
    await expect(page.getByTestId('member-gym-g1')).toContainText(en['member.gyms.covered']);
    await expect(page.getByTestId('member-gym-g2')).toContainText(en['member.gyms.notCovered']);
    await page.getByTestId('member-gyms-filter-covered').click();
    await expect(page.getByTestId('member-gym-g2')).toHaveCount(0);
    await page.getByTestId('member-gyms-filter-covered').click();
    await page.getByTestId('member-gyms-search').fill('msasani');
    await expect(page.getByTestId('member-gym-g1')).toHaveCount(0);
    await page.getByTestId('member-gyms-search').fill('');
    await page.getByTestId('member-gym-g1').click();
    await expect(page.getByTestId('member-gym-detail')).toContainText('05:30 – 22:00');
    await page.getByTestId('member-gym-fav').click();
    await expect.poll(() => h.count('PUT /me/favorites/gyms/g1')).toBe(1);
  });

  test('trainers: pick a time, see the quote with the pass discount, book and pay by mobile money', async ({ page }) => {
    const h = await setup(page, { 'GET /payments/options': ok({ enabled: true, environment: 'production', mobileMoney: { products: ['FITFLEX_PASS', 'TRAINER_SERVICE'] } }) });
    await page.goto('/m/trainers/');
    await page.getByTestId('member-trainer-t1').click();
    await expect(page.getByLabel('06:00, booked')).toBeVisible();
    await page.getByTestId('member-slot-17:30').click();
    await expect(page.getByTestId('member-trainer-quote')).toContainText('31,500');
    await page.getByTestId('member-trainer-book').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-done')).toContainText(en['member.trainers.bookedTitle'], { timeout: 15_000 });
    expect(h.reqs.find(r => r.method === 'POST' && r.path === '/me/trainer-bookings')!.body).toEqual({ trainerId: 't1', gymId: 'g1', slots: [{ date: '2030-01-10', slot: '17:30' }] });
  });

  test('trainers: specialties stored as codes read as names, and one filter finds both forms', async ({ page }) => {
    await setup(page, { 'GET /trainers': ok([
      { ...TRAINERS[0], specialties: ['weight_training', 'crossfit'] }, { ...TRAINERS[1], specialties: ['Weight Training'] }, { ...TRAINERS[1], id: 't3', displayName: 'Coach Juma', specialties: ['yoga'] },
    ]) });
    await page.goto('/m/trainers/');
    await expect(page.getByTestId('member-trainer-t1')).toContainText('Weight Training, CrossFit');
    const filters = page.getByRole('group', { name: en['member.trainers.title'] });
    await expect(filters.getByRole('button')).toHaveText([en['member.trainers.all'], 'Weight Training', 'CrossFit', 'Yoga']);
    await filters.getByRole('button', { name: 'Weight Training' }).click();
    await expect(page.getByTestId('member-trainer-t1')).toBeVisible();
    await expect(page.getByTestId('member-trainer-t2')).toBeVisible();
    await expect(page.getByTestId('member-trainer-t3')).toHaveCount(0);
  });

  test('trainers: when trainer sessions are not payable by mobile money, nothing is booked on the web', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/trainers/');
    await page.getByTestId('member-trainer-t1').click();
    await page.getByTestId('member-slot-17:30').click();
    await expect(page.getByTestId('member-trainer-in-app')).toBeVisible();
    await expect(page.getByTestId('member-trainer-book')).toHaveCount(0);
    expect(h.count('POST /me/trainer-bookings')).toBe(0);
  });

  test('orders: ready for pickup shows the gym and order number; collected ones are in the second tab', async ({ page }) => {
    await setup(page);
    await page.goto('/m/orders/');
    const ready = page.getByTestId('member-order-ord_ready001');
    await expect(ready).toContainText('Kijiweni Strength Club');
    await expect(ready).toContainText(en['member.orders.collectHint']);
    await expect(page.getByTestId('member-order-ord_onway002')).toContainText(en['member.orders.step.onWay']);
    await expect(page.getByTestId('member-order-ord_done003')).toHaveCount(0);
    await page.getByTestId('member-orders-tab-past').click();
    await expect(page.getByTestId('member-order-ord_done003')).toBeVisible();
  });

  test('today lists a ready pickup under coming up', async ({ page }) => {
    await setup(page);
    await page.goto('/m/');
    await expect(page.getByTestId('member-today-next')).toContainText('Whey protein 1 kg');
  });

  test('activity: totals, run detail with its route drawn, delete after confirming', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/activity/');
    await page.getByTestId('member-activity-period-90').click();
    await expect(page.getByTestId('member-activity-stats')).toContainText('8.2 km');
    await page.getByTestId('member-activity-act_run').click();
    await expect(page.getByTestId('member-activity-route').locator('path')).toHaveCount(1);
    await expect(page.getByTestId('member-activity-detail')).toContainText('5:48');
    await page.getByTestId('member-activity-delete').click();
    expect(h.count('DELETE /me/activities/act_run')).toBe(0);
    await page.getByTestId('member-activity-delete-yes').click();
    await expect(page.getByTestId('member-activity-act_run')).toHaveCount(0);
    expect(h.count('DELETE /me/activities/act_run')).toBe(1);
  });

  test('challenges: join an open one off the leaderboard; a joined one shows where you would place', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/challenges/');
    await expect(page.getByTestId('member-challenge-leaderboard')).toContainText('You\'re not on the leaderboard. You would be 3 of 10.');
    await page.getByTestId('member-challenges-tab-open').click();
    await page.getByTestId('member-challenge-ch_open').click();
    await page.getByTestId('member-challenge-optin').uncheck();
    await page.getByTestId('member-challenge-join').click();
    await expect.poll(() => h.count('POST /challenges/ch_open/join')).toBe(1);
    expect(h.reqs.find(r => r.path === '/challenges/ch_open/join')!.body).toEqual({ leaderboardOptIn: false });
  });

  test('me: save the profile, switch an offer channel off, delete only after typing the word', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/me/');
    await page.getByTestId('member-me-email').fill('neema@example.com');
    await page.getByTestId('member-me-save').click();
    await expect(page.getByTestId('member-me-saved')).toBeVisible();
    expect(h.reqs.find(r => r.path === '/me/profile')!.body).toEqual({ displayName: 'Neema Mushi', email: 'neema@example.com' });
    await page.getByTestId('member-me-pref-smsMarketing').check();
    await expect.poll(() => h.reqs.find(r => r.method === 'PUT' && r.path === '/me/communication-preferences')?.body).toEqual({ smsMarketing: true });
    await expect(page.getByTestId('member-me-pref-whatsappMarketing')).toHaveCount(0);
    await expect(page.getByTestId('member-me-delete-button')).toBeDisabled();
    await page.getByTestId('member-me-delete-type').fill('delete');
    await page.getByTestId('member-me-delete-button').click();
    await expect(page).toHaveURL(/\/m\/signin\/$/);
    expect(h.count('DELETE /me')).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('ff_member_session'))).toBeNull();
  });

  test('events: register for a paid race, pay by mobile money; the order carries an idempotency key', async ({ page }) => {
    const h = await setup(page, { 'GET /payments/options': ok({ enabled: true, environment: 'production', mobileMoney: { products: ['FITFLEX_PASS', 'EVENT_ORDER'] } }) });
    await page.goto('/m/events/');
    await page.getByTestId('member-event-ev1').click();
    await page.getByTestId('member-event-ticket-tt10').check();
    await expect(page.getByTestId('member-event-first')).toHaveValue('Neema');
    await page.getByTestId('member-event-quote').click();
    // Server texts come as { en, sw }.
    await expect(page.getByTestId('member-event-consent')).toHaveText('I agree to take part.');
    await expect(page.getByTestId('member-event-register')).toBeDisabled();
    await page.getByTestId('member-event-terms').check();
    await page.getByTestId('member-event-register').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-done')).toContainText(en['member.events.registeredTitle'], { timeout: 15_000 });
    const place = h.reqs.find(r => r.method === 'POST' && r.path === '/me/event-orders')!;
    expect(place.headers['idempotency-key']).toMatch(/^m-/);
    expect(place.body).toMatchObject({ eventId: 'ev1', acceptedTerms: true, consentTextVersion: 'v3', expectedTotalTzs: 35000,
      participants: [{ ticketTypeId: 'tt10', firstName: 'Neema', lastName: 'Mushi', consentBasis: 'self' }] });
  });

  test('events: a held, unpaid place can be paid later: the payment already started is used, and an expired hold is not offered', async ({ page }) => {
    const order = (id: string, hours: number) => ({ id, reference: `EV-${id}`, status: 'awaiting_payment', totalTzs: 35000, holdExpiresAt: new Date(Date.now() + hours * 3600_000).toISOString(), event: { ...EVENT, title: `Race ${id}` } });
    const pays = { enabled: true, environment: 'production', mobileMoney: { products: ['FITFLEX_PASS', 'EVENT_ORDER'] } };
    const h = await setup(page, {
      'GET /payments/options': ok(pays),
      'GET /me/event-orders': ok({ items: [order('eo1', 1), order('eo_new', 1), order('eo_old', -1)], nextCursor: null }),
      'GET /me/event-orders/eo1': ok({ order: order('eo1', 1), next: { payment: 'provider', paymentRequestId: 'pay_ev1' } }),
      'GET /me/event-orders/eo_new': ok({ order: order('eo_new', 1), next: { payment: 'provider', paymentRequestId: null } }),
      'POST /me/event-orders/eo_new/payment': ok({ next: { payment: 'provider', paymentRequestId: 'pay_ev1' }, order: order('eo_new', 1) }, 201),
    });
    await page.goto('/m/events/');
    await expect(page.getByTestId('member-events-unpaid')).toContainText('Race eo1');
    await expect(page.getByTestId('member-event-pay-eo_old')).toHaveCount(0);
    await page.getByTestId('member-event-pay-eo1').click();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-done')).toBeVisible({ timeout: 15_000 });
    expect(h.count('POST /me/event-orders/eo1/payment')).toBe(0);
    // "Done" goes back to the events, not to the finished payment.
    await page.getByTestId('member-pay-done').getByRole('link').click();
    await expect(page.getByTestId('member-events-list')).toBeVisible();
    // An order whose payment was never started gets one.
    await page.goto('/m/events/');
    await page.getByTestId('member-event-pay-eo_new').click();
    await expect(page.getByTestId('member-pay-send')).toBeVisible();
    expect(h.count('POST /me/event-orders/eo_new/payment')).toBe(1);
  });

  test('events: a free race is confirmed by the payment step at once; tickets show the QR drawn in the page', async ({ page }) => {
    const h = await setup(page);
    await page.goto('/m/events/');
    await page.getByTestId('member-event-ev1').click();
    await page.getByTestId('member-event-ticket-tt5').check();
    await page.getByTestId('member-event-quote').click();
    await page.getByTestId('member-event-terms').check();
    await page.getByTestId('member-event-register').click();
    await expect(page.getByTestId('member-event-done')).toContainText(en['member.events.registeredTitle']);
    expect(h.count('POST /me/event-orders/eo_free/payment')).toBe(1);
    expect(h.count('POST /me/event-orders/eo1/payment')).toBe(0);
    await page.getByTestId('member-events-tab-tickets').click();
    await page.getByTestId('member-event-show-reg1').click();
    await expect(page.getByTestId('member-event-qr').locator('svg')).toBeVisible();
  });

  test('events: a class shows its sessions with time and places left, and the ticket says when the person is checked in', async ({ page }) => {
    const spin = { ...EVENT, id: 'ev2', title: 'Sunrise spinning', type: 'indoor_cycling', distancesM: [] };
    await setup(page, {
      'GET /events/options': ok({ discovery: true, registration: true, payment: 'provider', consentTextVersion: 'v3', moreTypes: ['meetup', 'indoor_cycling'] }),
      'GET /events': ok({ items: [spin] }),
      'GET /events/ev2': ok({ ...spin, categories: [{ id: 's1', name: 'Early session', distanceM: null, startsAt: '2030-11-22T03:30:00.000Z', remaining: 4, availability: 'open', ticketTypes: [{ id: 'tt1', name: 'Entry', priceTzs: 0, availability: 'open' }] }] }),
      'GET /me/event-tickets': ok({ items: [{ registrationId: 'reg2', displayCode: 'B3T9', state: 'active', event: spin, category: { name: 'Early session' }, doorCheckIn: true, kit: { state: 'collected' } }] }),
    });
    await page.goto('/m/events/');
    await expect(page.getByTestId('member-event-ev2')).toContainText('Indoor cycling');
    await page.getByTestId('member-event-ev2').click();
    await expect(page.getByTestId('member-event-detail')).toContainText('Choose a session and ticket');
    await expect(page.getByTestId('member-event-detail')).toContainText('4 left');
    await expect(page.getByTestId('member-event-detail')).not.toContainText(' km');
    await page.getByTestId('member-events-tab-tickets').click();
    await expect(page.getByTestId('member-event-door-reg2')).toHaveText('You\'re checked in');
  });

  test('events: nothing is registered on the web while the server\'s event payments are off', async ({ page }) => {
    const h = await setup(page, { 'GET /events/options': ok({ discovery: true, registration: true, payment: 'none' }) });
    await page.goto('/m/events/');
    await page.getByTestId('member-event-ev1').click();
    await page.getByTestId('member-event-ticket-tt10').check();
    await page.getByTestId('member-event-quote').click();
    await expect(page.getByTestId('member-event-pay-not-open')).toBeVisible();
    expect(h.count('POST /me/event-orders')).toBe(0);
  });

  test('events: server module off shows one notice and asks nothing else', async ({ page }) => {
    const h = await setup(page, { 'GET /events/options': ok({ discovery: false, registration: false }) });
    await page.goto('/m/events/');
    await expect(page.getByTestId('member-events-off')).toBeVisible();
    expect(h.count('GET /events')).toBe(0);
  });

  // ── Review fixes (security, contract and Swahili audits) ─────────────────────────────────────────────────────────
  test('session: kept in this tab only unless "keep me signed in"; a sign-out in another tab ends it here', async ({ page, context }) => {
    await setup(page, {}, false);
    await page.goto('/m/signin/');
    await page.getByTestId('member-signin-identifier').fill('0754123678');
    await page.getByTestId('member-signin-pin').fill('4821');
    await page.getByTestId('member-signin-submit').click();
    await expect(page.getByTestId('member-today-page')).toBeVisible();
    expect(await page.evaluate(() => ({ local: localStorage.getItem('ff_member_session'), tab: !!sessionStorage.getItem('ff_member_session') }))).toEqual({ local: null, tab: true });
    // Signed in to keep: a second tab shares it, and signing out there ends this tab too.
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/m/signin/');
    await page.getByTestId('member-signin-identifier').fill('0754123678');
    await page.getByTestId('member-signin-pin').fill('4821');
    await page.getByTestId('member-signin-keep').check();
    await page.getByTestId('member-signin-submit').click();
    await expect(page.getByTestId('member-today-page')).toBeVisible();
    expect(await page.evaluate(() => !!localStorage.getItem('ff_member_session'))).toBe(true);
    const other = await context.newPage();
    await setup(other, {}, false);
    await other.goto('/m/me/');
    await other.getByTestId('member-me-sign-out').click();
    await expect(page).toHaveURL(/\/m\/signin\/$/);
  });

  test('session: a session idle for over 30 minutes is ended', async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => { localStorage.setItem('ff_member_last_active', String(Date.now() - 31 * 60_000)); });
    await page.goto('/m/');
    await expect(page).toHaveURL(/\/m\/signin\/$/);
  });

  test('session: a deleted account (404 user_not_found) or a suspended one ends the session', async ({ page }) => {
    await setup(page, { 'GET /me': ok({ error: 'user_not_found' }, 404) });
    await page.goto('/m/');
    await expect(page).toHaveURL(/\/m\/signin\/$/);
    expect(await page.evaluate(() => localStorage.getItem('ff_member_session'))).toBeNull();
  });

  test('sign-in: a person whose sign-in opened their trainer role is switched to their member role', async ({ page }) => {
    const h = await setup(page, {
      'POST /auth/pin/login': ok({ token: 'TRAINER-TOKEN', user: { id: 'usr_t1', userType: 'trainer' }, personas: [{ id: 'usr_t1', userType: 'trainer' }, { id: 'usr_m1', userType: 'member', accountStatus: 'active' }] }),
      'POST /auth/switch-persona': ok({ token: TOKEN, user: USER }),
    }, false);
    await page.goto('/m/signin/');
    await page.getByTestId('member-signin-identifier').fill('0754123678');
    await page.getByTestId('member-signin-pin').fill('4821');
    await page.getByTestId('member-signin-submit').click();
    await expect(page.getByTestId('member-today-page')).toBeVisible();
    const sw = h.reqs.find(r => r.path === '/auth/switch-persona')!;
    expect(sw.body).toEqual({ personaId: 'usr_m1' });
    expect(sw.auth).toBe('Bearer TRAINER-TOKEN');
    expect(await page.evaluate(() => sessionStorage.getItem('ff_member_session'))).not.toContain('TRAINER-TOKEN');
  });

  test('portal sign-in (/login): a member with no business role is taken to their member area', async ({ page }) => {
    const h = await setup(page, {}, false);
    await page.goto('/login/');
    await expect(page.getByTestId('pin-method-btn')).toHaveText(en['login.pinHeading'], { timeout: 30_000 });
    // The page speaks to members too, not only partners.
    await expect(page.getByRole('heading', { level: 1, name: en['member.login.heading'] })).toBeVisible();
    await expect(page.getByText(en['member.login.newHere'])).toBeVisible();
    // Someone new goes to the web app, which asks who they are first, in the language of this page. Nothing is created here.
    await expect(page.getByTestId('login-create-account-link')).toHaveText(en['member.login.create']);
    await expect(page.getByTestId('login-create-account-link')).toHaveAttribute('href', 'https://app.fitflex.africa/?lang=en#/role');
    await expect(page.getByText(en['member.login.partnerAccounts'])).toBeVisible();
    await page.getByTestId('pin-method-btn').click();
    await page.getByTestId('pin-identifier-input').fill('0754123678');
    await page.getByTestId('pin-input').fill('4821');
    await page.getByTestId('pin-submit').click();
    await expect(page.getByTestId('member-today-page')).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/m\/$/);
    expect(h.reqs.filter(r => r.path === '/auth/pin/login')).toHaveLength(1);
    // Only the member session is stored: the staff portal keys stay empty.
    const stored = await page.evaluate(() => ({ member: sessionStorage.getItem('ff_member_session'), token: localStorage.getItem('token'), user: localStorage.getItem('user') }));
    expect(stored.member).toContain(TOKEN);
    expect(stored.token).toBeNull();
    expect(stored.user).toBeNull();
  });

  // Google and email sign-in end in the same call (api.portalSession); email is the one that can be driven without Google.
  const firebaseLogin = async (page: Page, at = '/login/') => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const idToken = [b64({ alg: 'RS256', typ: 'JWT' }), b64({ iss: 'https://securetoken.google.com/fitflex-test', aud: 'fitflex-test', auth_time: now, user_id: 'fb_m1', sub: 'fb_m1', iat: now, exp: now + 3600, email: 'neema@example.com' }), 'sig'].join('.');
    await page.route('https://identitytoolkit.googleapis.com/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('accounts:signInWithPassword')) {
        // The app keeps an email member's PIN in this form.
        return route.request().postDataJSON().password === 'fitflex-pin:4821'
          ? route.fulfill({ json: { localId: 'fb_m1', email: 'neema@example.com', idToken, refreshToken: 'r1', expiresIn: '3600', registered: true } })
          : route.fulfill({ status: 400, json: { error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' } } });
      }
      if (path.endsWith('accounts:lookup')) return route.fulfill({ json: { users: [{ localId: 'fb_m1', email: 'neema@example.com', emailVerified: false }] } });
      return route.fulfill({ status: 404, json: { error: { message: `unmocked ${path}` } } });
    });
    await page.goto(at);
    await page.getByTestId('email-method-btn').click({ timeout: 30_000 });
    await page.getByTestId('email-input').fill('neema@example.com');
    await page.getByTestId('password-input').fill('4821');
    await page.getByTestId('email-submit').click();
  };
  const profiles = (member: Json) => (_n: number, b: any): Json =>
    b.requestedRole === 'admin' ? ok({ error: 'admin_self_registration_not_allowed' }, 403) : b.requestedRole === 'member' ? member : ok({ error: 'profile_not_found' }, 404);

  test('portal sign-in (/login): a member who registered by email or Google opens their member area; nothing is created', async ({ page }) => {
    const h = await setup(page, {
      'POST /auth/firebase/session': profiles(ok({ token: TOKEN, user: USER })),
      'GET /b2b/me/organizations': ok({ organizations: [] }),
    }, false);
    await firebaseLogin(page);
    await expect(page.getByTestId('member-today-page')).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/m\/$/);
    // Every request but the admin check asks for an existing profile only.
    const asked = h.reqs.filter(r => r.path === '/auth/firebase/session').map(r => r.body);
    expect(asked.filter(b => b.requestedRole !== 'admin').every(b => b.existingOnly === true)).toBe(true);
    const stored = await page.evaluate(() => ({ member: sessionStorage.getItem('ff_member_session'), token: localStorage.getItem('token'), user: localStorage.getItem('user') }));
    expect(stored.member).toContain(TOKEN);
    expect(stored.token).toBeNull();
    expect(stored.user).toBeNull();
  });

  test('portal sign-in (/login): someone who looks after an organisation still opens it, and no account at all points to Create account', async ({ page }) => {
    const h = await setup(page, {
      'POST /auth/firebase/session': profiles(ok({ error: 'profile_not_found' }, 404)),
    }, false);
    await firebaseLogin(page);
    await expect(page.getByText(en['member.login.noAccount'])).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('login-create-account-link')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('ff_member_session'))).toBeNull();
    expect(h.count('GET /b2b/me/organizations')).toBe(0);

    await setup(page, {
      'POST /auth/firebase/session': profiles(ok({ token: 'ORG-TOKEN', user: USER })),
      'GET /b2b/me/organizations': ok({ organizations: [{ id: 'org1', role: 'finance' }] }),
    }, false);
    await firebaseLogin(page);
    // /org opens the organisation's first page for the role (Insights here).
    await expect(page).toHaveURL(/\/org\//, { timeout: 30_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('ff_member_session'))).toBeNull();
  });

  const NO_ORGANIZER = { 'GET /organizer/me': ok({ error: 'forbidden' }, 403) };
  const ORGANIZER = { id: 'per_org_1', userType: 'event_organizer', displayName: 'Dar Runners' };
  const pinIn = async (page: Page) => {
    await page.getByTestId('pin-method-btn').click({ timeout: 30_000 });
    await page.getByTestId('pin-identifier-input').fill('0754123678');
    await page.getByTestId('pin-input').fill('4821');
    await page.getByTestId('pin-submit').click();
  };

  test('organizer entry: opened signed out, the request form explains itself, and signing in as a plain member lands on it', async ({ page }) => {
    const h = await setup(page, {
      ...NO_ORGANIZER,
      'POST /me/organizer': ok({ organizer: { id: 'org_1', name: 'Dar Runners', status: 'draft' }, kycCaseId: 'kyc_1', personaId: 'per_org_1' }, 201),
      'POST /auth/switch-persona': ok({ token: 'ORGANIZER-TOKEN', user: ORGANIZER }),
    }, false);
    // Before: this address sent them to the plain sign-in page, and signing in to the member area, never to the form.
    await page.goto('/organizer/onboarding/');
    await expect(page).toHaveURL(/\/login\/\?for=organizer$/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1, name: en['login.organizer.heading'] })).toBeVisible();
    await expect(page.getByTestId('login-organizer-new')).toHaveText(en['login.organizer.newHere']);
    // Someone with no account registers in another tab, so this page is still here to come back to.
    await expect(page.getByTestId('login-create-account-link')).toHaveAttribute('target', '_blank');
    // They register as a member: the question who they are is skipped.
    await expect(page.getByTestId('login-create-account-link')).toHaveAttribute('href', 'https://app.fitflex.africa/?lang=en#/auth/signup');
    await expect(page.getByTestId('hr-method-btn')).toHaveCount(0);
    await pinIn(page);
    await expect(page.getByTestId('organizer-intro')).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/organizer\/onboarding\/$/);
    // Nothing of a gym owner's menu shows to a member.
    await expect(page.locator('a[href^="/dashboard"], a[href^="/scan"]')).toHaveCount(0);
    await page.getByTestId('intro-name').fill('Dar Runners');
    await page.getByTestId('intro-phone').fill('0712 345 678');
    await page.getByTestId('intro-submit').click();
    await expect.poll(() => h.reqs.find(r => r.path === '/auth/switch-persona')?.body).toEqual({ personaId: 'per_org_1' });
    const sent = h.reqs.find(r => r.path === '/me/organizer')!;
    expect(sent.body).toEqual({ name: 'Dar Runners', timezone: 'Africa/Dar_es_Salaam', contactPhone: '0712 345 678' });
    expect(sent.auth).toBe(`Bearer ${TOKEN}`);
  });

  test('organizer entry: a member who registered with Google or email lands on the request form too', async ({ page }) => {
    await setup(page, {
      ...NO_ORGANIZER,
      'POST /auth/firebase/session': profiles(ok({ token: TOKEN, user: USER })),
      'GET /b2b/me/organizations': ok({ organizations: [] }),
    }, false);
    await firebaseLogin(page, '/login/?for=organizer');
    await expect(page.getByTestId('organizer-intro')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('ff_member_session'))).toBeNull();
  });

  test('organizer entry: someone who looks after an organisation gets the form, not their organisation page', async ({ page }) => {
    await setup(page, {
      ...NO_ORGANIZER,
      'POST /auth/firebase/session': profiles(ok({ token: 'ORG-TOKEN', user: USER })),
      'GET /b2b/me/organizations': ok({ organizations: [{ id: 'org1', role: 'finance' }] }),
    }, false);
    await firebaseLogin(page, '/login/?for=organizer');
    await expect(page.getByTestId('organizer-intro')).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/organizer\/onboarding\/$/);
  });

  test('organizer entry: a member who leaves the form goes to their member area, with the member session only', async ({ page }) => {
    await setup(page, NO_ORGANIZER, false);
    const portalKeys = () => page.evaluate(() => ({ member: sessionStorage.getItem('ff_member_session'), token: localStorage.getItem('token'), user: localStorage.getItem('user') }));
    await page.goto('/login/?for=organizer');
    await pinIn(page);
    await page.getByTestId('onboarding-member-area').click({ timeout: 30_000 });
    await expect(page.getByTestId('member-today-page')).toBeVisible({ timeout: 30_000 });
    expect(await portalKeys()).toEqual({ member: expect.stringContaining(TOKEN), token: null, user: null });
    // Typing another portal address does the same.
    await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
    await page.goto('/login/?for=organizer');
    await pinIn(page);
    await expect(page.getByTestId('organizer-intro')).toBeVisible({ timeout: 30_000 });
    await page.goto('/dashboard/');
    await expect(page.getByTestId('member-today-page')).toBeVisible({ timeout: 30_000 });
    expect(await portalKeys()).toEqual({ member: expect.stringContaining(TOKEN), token: null, user: null });
  });

  test('portal sign-in (/login): an organizer signs back in with number and PIN, from their member role', async ({ page }) => {
    const h = await setup(page, {
      'POST /auth/pin/login': ok({ token: TOKEN, user: USER, personas: [{ id: 'usr_m1', userType: 'member' }, { id: 'per_org_1', userType: 'event_organizer', accountStatus: 'active', approvalStatus: 'approved' }] }),
      'POST /auth/switch-persona': ok({ token: 'ORGANIZER-TOKEN', user: ORGANIZER }),
    }, false);
    await page.goto('/login/');
    await pinIn(page);
    await expect(page).toHaveURL(/\/organizer\/$/, { timeout: 30_000 });
    expect(h.reqs.find(r => r.path === '/auth/switch-persona')!.body).toEqual({ personaId: 'per_org_1' });
    expect(await page.evaluate(() => sessionStorage.getItem('ff_member_session'))).toBeNull();
  });

  const GYM_OWNER = { id: 'per_own_1', userType: 'gym_operator', displayName: 'Asha' };
  test('gym claim entry: a member with no gym role signs in, opens a gym owner role on their say-so, and can look for their gym', async ({ page }) => {
    const h = await setup(page, {
      ...NO_ORGANIZER,
      'POST /me/gym-owner': n => (n === 1 ? ok({ error: 'persona_identifier_in_use' }, 409) : ok({ personaId: 'per_own_1', created: true })),
      'POST /auth/switch-persona': ok({ token: 'OWNER-TOKEN', user: GYM_OWNER }),
      'GET /owner/gym-claims': ok({ claims: [] }),
    }, false);
    // Opened signed out: the sign-in page says what it is for, and comes back here.
    await page.goto('/owner/claim-gym/');
    await expect(page).toHaveURL(/\/login\/\?for=gym$/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1, name: en['login.gym.heading'] })).toBeVisible();
    await expect(page.getByTestId('login-gym-new')).toHaveText(en['login.gym.newHere']);
    await expect(page.getByTestId('login-create-account-link')).toHaveAttribute('target', '_blank');
    // They register as a member: the question who they are is skipped.
    await expect(page.getByTestId('login-create-account-link')).toHaveAttribute('href', 'https://app.fitflex.africa/?lang=en#/auth/signup');
    await expect(page.getByTestId('hr-method-btn')).toHaveCount(0);
    await pinIn(page);
    await expect(page.getByTestId('gc-start')).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/owner\/claim-gym\/$/);
    // Nothing is opened until they press the button, and nothing of a gym owner's menu shows to a member.
    expect(h.count('POST /me/gym-owner')).toBe(0);
    await expect(page.locator('a[href^="/dashboard"], a[href^="/scan"]')).toHaveCount(0);
    await page.getByTestId('gc-start-go').click();
    await expect(page.getByText(en['gc.err.persona_identifier_in_use'])).toBeVisible();
    await page.getByTestId('gc-start-go').click();
    await expect(page.getByTestId('gc-search')).toBeVisible({ timeout: 30_000 });
    expect(h.reqs.find(r => r.path === '/me/gym-owner')!.auth).toBe(`Bearer ${TOKEN}`);
    expect(h.reqs.find(r => r.path === '/auth/switch-persona')!.body).toEqual({ personaId: 'per_own_1' });
    await expect.poll(() => h.reqs.find(r => r.path === '/owner/gym-claims')?.auth).toBe('Bearer OWNER-TOKEN');
  });

  test('gym claim entry: found on the sign-in page in both languages; Google or email lands there too, and a member can go back to their own pages', async ({ page }) => {
    await setup(page, {
      ...NO_ORGANIZER,
      'POST /auth/firebase/session': profiles(ok({ token: TOKEN, user: USER })),
      'GET /b2b/me/organizations': ok({ organizations: [] }),
    }, false);
    await page.goto('/login/');
    await page.getByTestId('login-gym-link').click({ timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1, name: en['login.gym.heading'] })).toBeVisible();
    await page.getByRole('button', { name: /Swahili/i }).click();
    await expect(page.getByRole('heading', { level: 1, name: sw['login.gym.heading'] })).toBeVisible();
    await page.getByTestId('login-gym-back').click();
    await expect(page.getByTestId('login-gym-link')).toContainText(sw['login.gymLink']);
    await firebaseLogin(page, '/login/?for=gym');
    await page.getByTestId('gc-start-member').click({ timeout: 30_000 });
    await expect(page.getByTestId('member-today-page')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  });

  test('portal sign-in (/login): partners and companies find where to start, in both languages', async ({ page }) => {
    await setup(page, {}, false);
    await page.goto('/login/');
    const partners = page.getByTestId('login-partners');
    await expect(partners.getByRole('heading', { name: en['login.partners.title'] })).toBeVisible({ timeout: 30_000 });
    // A company asks on the website; there is no HR sign-up to press.
    await expect(partners.getByTestId('login-company-link')).toHaveAttribute('href', 'https://www.fitflex.africa/business/#talk');
    await page.getByRole('button', { name: /Swahili/i }).click();
    await expect(partners.getByTestId('login-company-link')).toHaveAttribute('href', 'https://www.fitflex.africa/sw/business/#talk');
    await partners.getByTestId('login-organizer-link').click();
    await expect(page.getByRole('heading', { level: 1, name: sw['login.organizer.heading'] })).toBeVisible();
    await page.getByTestId('login-organizer-back').click();
    await expect(page.getByRole('heading', { level: 1, name: sw['member.login.heading'] })).toBeVisible();
  });

  test('portal sign-in (/login): a trainer who is also a member opens the member role; a business role still opens the portal', async ({ page }) => {
    const h = await setup(page, {
      'POST /auth/pin/login': n => n === 1
        ? ok({ token: 'TRAINER-TOKEN', user: { id: 'usr_t1', userType: 'trainer' }, personas: [{ id: 'usr_t1', userType: 'trainer' }, { id: 'usr_m1', userType: 'member', accountStatus: 'active' }] })
        : ok({ token: 'ADMIN-TOKEN', user: { id: 'a1', userType: 'admin', portalUser: true } }),
      'POST /auth/switch-persona': ok({ token: TOKEN, user: USER }),
    }, false);
    await page.goto('/login/');
    await page.getByTestId('pin-method-btn').click({ timeout: 30_000 });
    await page.getByTestId('pin-identifier-input').fill('0754123678');
    await page.getByTestId('pin-input').fill('4821');
    await page.getByTestId('pin-submit').click();
    await expect(page.getByTestId('member-today-page')).toBeVisible({ timeout: 30_000 });
    expect(h.reqs.find(r => r.path === '/auth/switch-persona')!.body).toEqual({ personaId: 'usr_m1' });
    // An admin signing in on /login goes to the admin area, and no member session is kept.
    await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
    await page.goto('/login/');
    await page.getByTestId('pin-method-btn').click({ timeout: 30_000 });
    await page.getByTestId('pin-identifier-input').fill('0754000000');
    await page.getByTestId('pin-input').fill('1234');
    await page.getByTestId('pin-submit').click();
    await expect(page).toHaveURL(/\/admin/, { timeout: 30_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('ff_member_session') ?? localStorage.getItem('ff_member_session'))).toBeNull();
  });

  test('pass: a gym plan is not the FitFlex Pass; an unlimited tier says unlimited', async ({ page }) => {
    await setup(page, {
      'GET /me': ok({ user: USER, subscription: { id: 'sub_gym', tier: null, type: 'direct_sub', status: 'active' }, pendingPayment: null, visitsUsed: 3, visitCap: null,
        entitlements: { fitflexPass: null, gymSubscriptions: [{ id: 'sub_gym', type: 'direct_sub', status: 'active' }] } }),
      'GET /passes': ok([...PASSES, { id: 'executive', key: 'executive', label: 'Executive', price: 400000, visitCap: null, visits: -1 }]),
    });
    await page.goto('/m/pass/');
    await expect(page.getByTestId('member-pass-current')).toContainText(en['member.pass.none']);
    await expect(page.getByTestId('member-pass-option-executive').locator('xpath=ancestor::label')).toContainText(en['member.pass.planUnlimited']);
    await expect(page.getByTestId('member-pass-choose')).not.toContainText('-1');
  });

  test('prices say TSh and Swahili times use the 12-hour clock with the part of the day', async ({ page }) => {
    await setup(page, { 'GET /payments/options': ok({ enabled: true, environment: 'production', mobileMoney: { products: ['FITFLEX_PASS', 'TRAINER_SERVICE'] } }) });
    await page.goto('/m/trainers/');
    await page.getByTestId('member-trainer-t1').click();
    await page.getByTestId('member-slot-17:30').click();
    await expect(page.getByTestId('member-trainer-quote')).toContainText('TSh 31,500');
    await page.getByTestId('member-lang-toggle').click();
    await expect(page.getByTestId('member-slot-17:30')).toHaveText('5:30 jioni');
  });

  test('challenges: team standings render from the server field; gym vs gym offers your own gyms', async ({ page }) => {
    const h = await setup(page, {
      'GET /me/challenges': ok({ challenges: [
        { ...CHALLENGES[1], mode: 'teams', teams: [{ id: 'tm1', name: 'Sinza Squad' }] },
        { id: 'ch_gvg', name: 'Gym vs gym', type: 'gym_attendance', target: 8, startDate: '2026-10-20', endDate: '2030-11-20', mode: 'gym_vs_gym', phase: 'active', joined: false, leaderboardOptIn: false, participantCount: 30, teams: [], creator: null },
      ] }),
      'GET /challenges/ch_mine/leaderboard': ok({ individuals: [], you: { optedIn: true, rank: 1, of: 3, progress: 5 }, teams: [{ rank: 1, teamId: 'tm1', name: 'Sinza Squad', members: 3, averageCompletion: 0.42, total: 15 }], hiddenTeams: 0 }),
      'GET /me/gym-sharing': ok({ gyms: [{ gym: { id: 'g1', name: 'Kijiweni Strength Club' }, reasons: ['visited'] }] }),
      'POST /challenges/ch_gvg/join': ok({ ok: true }),
    });
    await page.goto('/m/challenges/');
    await expect(page.getByTestId('member-challenge-teams')).toContainText('Sinza Squad');
    await expect(page.getByTestId('member-challenge-teams')).toContainText('42%');
    await page.getByTestId('member-challenges-tab-open').click();
    await page.getByTestId('member-challenge-ch_gvg').click();
    await expect(page.getByTestId('member-challenge-gym')).toHaveValue('g1');
    await page.getByTestId('member-challenge-join').click();
    await expect.poll(() => h.reqs.find(r => r.path === '/challenges/ch_gvg/join')?.body).toEqual({ leaderboardOptIn: true, gymId: 'g1' });
  });

  test('events: the terms and refund rules are shown before registering; waitlist only when the server has it on, with consent', async ({ page }) => {
    const soldOutEvent = { ...EVENT, terms: { en: 'Run at your own risk.', sw: 'Kimbia kwa hatari yako.' }, refundPolicy: { preset: null, text: { en: 'No refunds after 7 days.', sw: null }, generated: null },
      categories: [{ id: 'c10', name: '10K', distanceM: 10000, availability: 'sold_out', ticketTypes: [{ id: 'tt10', name: 'Standard', priceTzs: 35000, availability: 'sold_out', waitlist: { state: 'open' } }] }] };
    let h = await setup(page, { 'GET /events/ev1': ok(soldOutEvent), 'GET /events/options': ok({ discovery: true, registration: true, payment: 'provider', waitlist: { enabled: false } }) });
    await page.goto('/m/events/');
    await page.getByTestId('member-event-ev1').click();
    await page.getByTestId('member-event-ticket-tt10').check();
    await expect(page.getByTestId('member-event-waitlist')).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    h = await setup(page, { 'GET /events/ev1': ok(soldOutEvent), 'GET /events/options': ok({ discovery: true, registration: true, payment: 'provider', waitlist: { enabled: true }, consentTextVersion: 'v3' }),
      'POST /me/events/ev1/waitlist': ok({ entry: { id: 'w1', position: 4 } }, 201), 'POST /me/event-orders/quote': ok({ error: 'sold_out' }, 409) });
    await page.reload();
    await page.getByTestId('member-event-ev1').click();
    await page.getByTestId('member-event-ticket-tt10').check();
    await page.getByText(en['member.events.readTerms']).click();
    await expect(page.getByTestId('member-event-terms-text')).toHaveText('Run at your own risk.');
    await expect(page.getByTestId('member-event-refund-text')).toHaveText('No refunds after 7 days.');
    await expect(page.getByTestId('member-event-waitlist')).toBeDisabled();
    await page.getByTestId('member-event-terms').check();
    await page.getByTestId('member-event-waitlist').click();
    await expect(page.getByTestId('member-event-done')).toContainText('4');
    expect(h.reqs.find(r => r.path === '/me/events/ev1/waitlist')!.body.consent).toEqual({ accepted: true, textVersion: 'v3' });
  });

  test('events: fields the event asks for (email, gender) appear after the first price check and stay', async ({ page }) => {
    await setup(page, { 'POST /me/event-orders/quote': ok({ valid: false, quote: { currency: 'TZS', subtotalTzs: 35000, discountTzs: 0, feesTzs: 0, totalTzs: 35000 },
      participants: [{ index: 0, ok: false, problems: [{ field: 'gender', code: 'required' }] }], problems: [], fields: { phone: 'required', email: 'required', gender: 'required' },
      consentText: { version: 'v3', self: { en: 'I agree.', sw: 'Ninakubali.' } } }) });
    await page.goto('/m/events/');
    await page.getByTestId('member-event-ev1').click();
    await page.getByTestId('member-event-ticket-tt10').check();
    await page.getByTestId('member-event-quote').click();
    await expect(page.getByTestId('member-event-gender')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: en['member.events.gender'] })).toBeVisible();
    await page.getByTestId('member-event-email').fill('neema@example.com');
    await expect(page.getByTestId('member-event-gender')).toBeVisible();
  });

  test('activity: no delete for a record from a trainer or a gym', async ({ page }) => {
    await setup(page, { 'GET /me/activities': ok([{ id: 'act_tr', type: 'strength', source: 'trainer', startedAt: new Date().toISOString(), durationMinutes: 40 }]) }); // "now", not an hour ago: an hour ago is last week between 00:00 and 01:00 on a Monday
    await page.goto('/m/activity/');
    await page.getByTestId('member-activity-period-week').click();
    await page.getByTestId('member-activity-act_tr').click();
    await expect(page.getByTestId('member-activity-detail')).toBeVisible();
    await expect(page.getByTestId('member-activity-delete')).toHaveCount(0);
  });

  // ── Three ways to pay (fitflex-functions#361): mobile money, bank checkout, AzamPay's payment page ─────────────────
  const THREE = { enabled: true, provider: 'azampay', environment: 'production', methods: ['mobile_money', 'bank', 'page'],
    bank: { providers: ['CRDB', 'NMB'], maxAmountTzs: 5000000 }, page: { returnTo: ['app', 'web'], languages: ['en', 'sw'] } };
  const CHECKOUT = 'https://checkout.azampay.test/pay/abc123';
  const toPay = async (page: Page, tier = 'basic') => {
    await page.goto('/m/pass/');
    await page.getByTestId(`member-pass-option-${tier}`).check();
    await page.getByTestId('member-pass-continue').click();
  };

  test('ways to pay: an older server (no methods) and a mobile-money-only server show no choice and behave as before', async ({ page }) => {
    const h = await setup(page);
    await toPay(page);
    await expect(page.getByTestId('member-pay-mobile')).toBeVisible();
    await expect(page.getByTestId('member-pay-methods')).toHaveCount(0);
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-done')).toBeVisible({ timeout: 20_000 });
    // The older server has only the mobile-money refresh: the new one is never asked.
    expect(h.count('POST /me/payments/pay_1/mobile-money/refresh')).toBeGreaterThanOrEqual(2);
    expect(h.count('POST /me/payments/pay_1/refresh')).toBe(0);

    await setup(page, { 'GET /payments/options': ok({ enabled: true, provider: 'azampay', environment: 'production', methods: ['mobile_money'] }) });
    await toPay(page);
    await expect(page.getByTestId('member-pay-wallets')).toBeVisible();
    await expect(page.getByTestId('member-pay-methods')).toHaveCount(0);
  });

  test('ways to pay: all three are offered; bank is hidden over its limit and the page when "web" is not a return target', async ({ page }) => {
    await setup(page, { 'GET /payments/options': ok(THREE) });
    await toPay(page);
    for (const m of ['mobile_money', 'bank', 'page']) await expect(page.getByTestId(`member-pay-method-${m}`)).toBeVisible();
    await expect(page.getByTestId('member-pay-method-mobile_money')).toBeChecked();
    await expect(page.getByTestId('member-pay-wallets')).toBeVisible();

    // Basic is TSh 60,000: over a 50,000 bank limit, and the page can only return to the app.
    await setup(page, { 'GET /payments/options': ok({ ...THREE, bank: { providers: ['CRDB', 'NMB'], maxAmountTzs: 50000 }, page: { returnTo: ['app'], languages: ['en'] } }) });
    await toPay(page);
    await expect(page.getByTestId('member-pay-mobile')).toBeVisible();
    await expect(page.getByTestId('member-pay-methods')).toHaveCount(0);

    await setup(page, { 'GET /payments/options': ok({ ...THREE, bank: { providers: ['CRDB', 'NMB'], maxAmountTzs: 50000 } }) });
    await toPay(page);
    await expect(page.getByTestId('member-pay-method-page')).toBeVisible();
    await expect(page.getByTestId('member-pay-method-bank')).toHaveCount(0);
  });

  test('bank: the steps for the chosen bank, details checked before anything is sent, then paid and confirmed by the server', async ({ page }) => {
    const h = await setup(page, { 'GET /payments/options': ok(THREE),
      'POST /me/payments/pay_1/bank': ok({ state: 'in_progress', method: 'bank', paymentRequest: PAY }, 202),
      'POST /me/payments/pay_1/refresh': n => ok({ state: n < 2 ? 'in_progress' : 'completed', paymentRequest: PAY }) });
    await toPay(page);
    await page.getByTestId('member-pay-method-bank').check();
    await expect(page.getByTestId('member-pay-wallets')).toHaveCount(0);
    await expect(page.getByTestId('member-pay-bank-steps')).toHaveCount(0);
    await page.getByTestId('member-pay-bank-CRDB').check();
    await expect(page.getByTestId('member-pay-bank-steps')).toContainText('*150*03#');
    await expect(page.getByTestId('member-pay-bank-steps')).toContainText(en['member.pay.bank.steps.CRDB.5']);
    await page.getByTestId('member-pay-bank-NMB').check();
    await expect(page.getByTestId('member-pay-bank-steps')).toContainText('*150*66#');
    await expect(page.getByTestId('member-pay-bank-steps').locator('li')).toHaveCount(4);
    await expect(page.getByTestId('member-pay-otp')).toHaveAttribute('autocomplete', 'one-time-code');

    // A bad account number and a bad code are refused here: no payment request is made for a typo.
    await page.getByTestId('member-pay-account').fill('12');
    await page.getByTestId('member-pay-otp').fill('123456');
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-error')).toHaveText(en['member.err.invalid_account_number']);
    await page.getByTestId('member-pay-account').fill('0150123456789');
    await page.getByTestId('member-pay-otp').fill('12');
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-error')).toHaveText(en['member.err.invalid_otp']);
    expect(h.count('POST /me/subscribe')).toBe(0);
    expect(h.count('POST /me/payments/pay_1/bank')).toBe(0);

    await page.getByTestId('member-pay-otp').fill('482913');
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toContainText(en['member.pay.confirmTitle']);
    await expect(page.getByTestId('member-pay-done')).toBeVisible({ timeout: 20_000 });
    expect(h.reqs.find(r => r.path === '/me/payments/pay_1/bank')!.body).toEqual({ bank: 'NMB', accountNumber: '0150123456789', phone: '0754123678', otp: '482913' });
    expect(h.count('POST /me/payments/pay_1/refresh')).toBeGreaterThanOrEqual(2);
    expect(h.count('POST /me/payments/pay_1/mobile-money/refresh')).toBe(0);
    // The one-time code went in that one request body and nowhere else: no storage, no address.
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(kept).not.toContain('482913');
    for (const u of h.urls) expect(u).not.toContain('482913');
    expect(h.reqs.filter(r => JSON.stringify(r.body ?? '').includes('482913'))).toHaveLength(1);
  });

  test('bank: refusals are explained and the one-time code is cleared after every try', async ({ page }) => {
    const answers: Json[] = [ok({ error: 'provider_rejected' }, 422), ok({ error: 'amount_over_bank_limit', maxTzs: 5000000 }, 409), ok({ error: 'invalid_bank', allowed: ['CRDB', 'NMB'] }, 400), ok({ error: 'too_many_attempts' }, 429)];
    const h = await setup(page, { 'GET /payments/options': ok(THREE), 'POST /me/payments/pay_1/bank': n => answers[n - 1] });
    await toPay(page);
    await page.getByTestId('member-pay-method-bank').check();
    await page.getByTestId('member-pay-bank-CRDB').check();
    await page.getByTestId('member-pay-account').fill('0150123456789');
    for (const key of ['member.err.provider_rejected', 'member.err.amount_over_bank_limit', 'member.err.invalid_bank', 'member.err.too_many_attempts'] as const) {
      await page.getByTestId('member-pay-otp').fill('777111');
      await page.getByTestId('member-pay-send').click();
      await expect(page.getByTestId('member-pay-error')).toHaveText(en[key]);
      await expect(page.getByTestId('member-pay-otp')).toHaveValue('');
      await expect(page.getByTestId('member-pay-send')).toBeDisabled();
    }
    // The same payment request is reused for every try.
    expect(h.count('POST /me/subscribe')).toBe(1);
    expect(h.count('POST /me/payments/pay_1/bank')).toBe(4);
  });

  test('payment page: asks for the "web" return and the page language, then goes to the https address the server answered', async ({ page }) => {
    const h = await setup(page, { 'GET /payments/options': ok(THREE),
      'POST /me/payments/pay_1/checkout-page': ok({ state: 'in_progress', method: 'page', checkoutUrl: CHECKOUT, paymentRequest: PAY }, 202),
      'POST /me/payments/pay_1/refresh': ok({ state: 'in_progress', checkoutUrl: CHECKOUT, paymentRequest: PAY }) });
    await page.route('https://checkout.azampay.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>AzamPay test page</h1>' }));
    await toPay(page);
    await page.getByTestId('member-pay-method-page').check();
    await expect(page.getByTestId('member-pay-phone')).toHaveCount(0);
    await expect(page.getByTestId('member-pay-page-intro')).toContainText('TSh 60,000');
    await page.getByTestId('member-pay-send').click();
    await page.waitForURL(CHECKOUT);
    expect(h.reqs.find(r => r.path === '/me/payments/pay_1/checkout-page')!.body).toEqual({ returnTo: 'web', language: 'en' });
  });

  test('payment page: an address that is not https is never opened; a refusal offers another way', async ({ page }) => {
    const answers: Json[] = [ok({ state: 'in_progress', method: 'page', checkoutUrl: 'javascript:alert(1)' }, 202), ok({ state: 'in_progress', method: 'page', checkoutUrl: 'http://checkout.azampay.test/pay' }, 202), ok({ error: 'return_not_configured' }, 409)];
    const h = await setup(page, { 'GET /payments/options': ok({ ...THREE, page: { returnTo: ['web'], languages: ['sw'] } }), 'POST /me/payments/pay_1/checkout-page': n => answers[n - 1] });
    await toPay(page);
    await page.getByTestId('member-pay-method-page').check();
    for (const key of ['member.err.provider_unavailable', 'member.err.provider_unavailable', 'member.err.method_unavailable'] as const) {
      await page.getByTestId('member-pay-send').click();
      await expect(page.getByTestId('member-pay-error')).toHaveText(en[key]);
      await expect(page).toHaveURL(/\/m\/pass\/$/);
    }
    // English is not one of this server's page languages: none is sent (the server's default applies).
    expect(h.reqs.find(r => r.path === '/me/payments/pay_1/checkout-page')!.body).toEqual({ returnTo: 'web' });
  });

  test('payment page open already: waiting shows a link to open it again', async ({ page }) => {
    await setup(page, { 'GET /payments/options': ok(THREE),
      'POST /me/payments/pay_1/mobile-money': ok({ state: 'in_progress', alreadyRequested: true, method: 'page', checkoutUrl: CHECKOUT, paymentRequest: PAY }),
      'POST /me/payments/pay_1/refresh': ok({ state: 'in_progress', checkoutUrl: CHECKOUT, paymentRequest: PAY }) });
    await toPay(page);
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-waiting')).toContainText(en['member.pay.confirmTitle']);
    await expect(page.getByTestId('member-pay-page-link')).toHaveAttribute('href', CHECKOUT);
    await expect(page).toHaveURL(/\/m\/pass\/$/);
  });

  test('return page: "success" in the address proves nothing; the server answer decides (confirmed)', async ({ page }) => {
    const h = await setup(page, { 'POST /me/payments/pay_1/refresh': ok({ state: 'completed', paymentRequest: { ...PAY, status: 'approved' } }) });
    await page.goto('/m/payment-return/?paymentRequestId=pay_1&result=success');
    await expect(page.getByTestId('member-return-completed')).toContainText(en['member.return.doneBody']);
    await expect(page.getByRole('heading', { name: en['member.pay.doneTitle'] })).toBeFocused();
    expect(h.count('POST /me/payments/pay_1/refresh')).toBe(1);
  });

  test('return page: "success" with a payment the server calls failed shows failed and a way to pay again', async ({ page }) => {
    await setup(page, { 'POST /me/payments/pay_1/refresh': ok({ state: 'failed', paymentRequest: { ...PAY, productType: 'SHOP_ORDER' } }) });
    await page.goto('/m/payment-return/?paymentRequestId=pay_1&result=success');
    await expect(page.getByTestId('member-return-failed')).toContainText(en['member.pay.failedTitle']);
    await expect(page.getByTestId('member-return-completed')).toHaveCount(0);
    await expect(page.getByTestId('member-return-pay-again')).toHaveAttribute('href', '/m/orders/');
  });

  test('return page: still being confirmed, then "check again" finds it confirmed; a "failed" hint offers paying again', async ({ page }) => {
    let paid = false;
    const h = await setup(page, { 'POST /me/payments/pay_1/refresh': () => ok({ state: paid ? 'completed' : 'in_progress', paymentRequest: PAY }) });
    await page.goto('/m/payment-return/?paymentRequestId=pay_1&result=failed');
    await expect(page.getByTestId('member-return-confirming')).toContainText(en['member.return.confirmingFailedHint']);
    await expect(page.getByTestId('member-return-pay-again')).toHaveAttribute('href', '/m/pass/');
    paid = true;
    await page.getByTestId('member-return-check').click();
    await expect(page.getByTestId('member-return-completed')).toBeVisible();
    expect(h.count('POST /me/payments/pay_1/refresh')).toBeGreaterThanOrEqual(2);
  });

  test('return page: held says the team is checking; an attempt that ran out offers paying again', async ({ page }) => {
    await setup(page, { 'POST /me/payments/pay_1/refresh': ok({ state: 'held', reason: 'amount_mismatch', paymentRequest: PAY }) });
    await page.goto('/m/payment-return/?paymentRequestId=pay_1&result=success');
    await expect(page.getByTestId('member-return-held')).toContainText(en['member.return.heldBody']);
    await expect(page.getByTestId('member-return-pay-again')).toHaveCount(0);

    await setup(page, { 'POST /me/payments/pay_1/refresh': ok({ state: 'none', paymentRequest: { ...PAY, productType: 'EVENT_ORDER' } }) });
    await page.goto('/m/payment-return/?paymentRequestId=pay_1');
    await expect(page.getByTestId('member-return-not_done')).toContainText(en['member.pay.notDoneTitle']);
    await expect(page.getByTestId('member-return-pay-again')).toHaveAttribute('href', '/m/events/');
  });

  test('return page: someone else\'s or an unknown request, a malformed id and a missing id all get the same neutral answer; nothing from the address is shown', async ({ page }) => {
    const h = await setup(page, { 'POST /me/payments/pay_other/refresh': ok({ error: 'not_found' }, 404) });
    await page.goto('/m/payment-return/?paymentRequestId=pay_other&result=success');
    await expect(page.getByTestId('member-return-not-found')).toContainText(en['member.return.notFoundTitle']);
    await expect(page.getByTestId('member-payment-return-page')).not.toContainText('pay_other');
    expect(h.count('POST /me/payments/pay_other/refresh')).toBe(1);

    const before = h.reqs.length;
    await page.goto(`/m/payment-return/?paymentRequestId=${encodeURIComponent('../../admin/users?x=<img src=x onerror=alert(1)>')}&result=${encodeURIComponent('<script>alert(2)</script>')}`);
    await expect(page.getByTestId('member-return-not-found')).toBeVisible();
    await expect(page.getByTestId('member-payment-return-page')).not.toContainText('alert');
    await expect(page.getByTestId('member-payment-return-page')).not.toContainText('admin');
    await page.goto('/m/payment-return/');
    await expect(page.getByTestId('member-return-not-found')).toBeVisible();
    // Neither of the two made a payment call at all.
    expect(h.reqs.slice(before).filter(r => r.path.includes('/payments/'))).toHaveLength(0);
  });

  test('return page: needs the signed-in member (signed out goes to sign-in and asks the server nothing)', async ({ page }) => {
    const h = await setup(page, {}, false);
    await page.goto('/m/payment-return/?paymentRequestId=pay_1&result=success');
    await expect(page).toHaveURL(/\/m\/signin\/$/);
    expect(h.reqs.filter(r => r.path.includes('/payments/'))).toHaveLength(0);
  });

  test('orders: "Pay now" on an unpaid order only while the server lists shop orders, and it pays that order\'s request', async ({ page }) => {
    const unpaid = { id: 'ord_new004', items: [{ productId: 'p4', name: 'Shaker bottle', qty: 1 }], totalTzs: 15000, status: 'pending', deliveryMethod: 'gym_pickup', pickupGymId: 'g1', paymentStatus: 'pending', paymentRequestId: 'pay_shop1', createdAt: '2026-11-03T08:00:00.000Z' };
    const rows = [...ORDERS, unpaid, { ...unpaid, id: 'ord_old005', paymentRequestId: null }];
    // Not listed (an older server, or the shop switch off): no button.
    await setup(page, { 'GET /me/shop-orders': ok(rows) });
    await page.goto('/m/orders/');
    await expect(page.getByTestId('member-order-ord_new004')).toBeVisible();
    await expect(page.getByTestId('member-order-pay-ord_new004')).toHaveCount(0);

    const h = await setup(page, { 'GET /me/shop-orders': ok(rows),
      'GET /payments/options': ok({ ...THREE, mobileMoney: { products: ['FITFLEX_PASS', 'SHOP_ORDER'] } }),
      'POST /me/payments/pay_shop1/mobile-money': ok({ state: 'in_progress', method: 'mobile_money' }, 202),
      'POST /me/payments/pay_shop1/refresh': ok({ state: 'completed' }) });
    await page.goto('/m/orders/');
    await expect(page.getByTestId('member-order-pay-ord_old005')).toHaveCount(0);
    await expect(page.getByTestId('member-order-pay-ord_ready001')).toHaveCount(0);
    await page.getByTestId('member-order-pay-ord_new004').click();
    await expect(page.getByTestId('member-pay-summary')).toContainText('TSh 15,000');
    await expect(page.getByTestId('member-pay-methods')).toBeVisible();
    await page.getByTestId('member-pay-send').click();
    await expect(page.getByTestId('member-pay-done')).toContainText(en['member.orders.paidTitle'], { timeout: 15_000 });
    expect(h.reqs.find(r => r.path === '/me/payments/pay_shop1/mobile-money')!.body).toEqual({ phone: '0754123678', network: 'Mpesa' });
  });
});
