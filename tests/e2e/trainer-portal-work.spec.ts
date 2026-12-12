import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace part 2 (/trainer/sessions, /trainer/payouts, /trainer/reviews; flag NEXT_PUBLIC_TRAINER_PORTAL):
// the day's sessions, completing / no-show / cancelling a booking, recording a session, earnings, statements, reviews.
// Mocked API; run with playwright.trainer-portal.config.ts (TRAINER_PORTAL_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };

const eatDay = (offset = 0) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const YESTERDAY = eatDay(-1), TODAY = eatDay(0), TOMORROW = eatDay(1);
const GYM = { id: 'gym-1', name: 'Mikocheni Fitness' };
const member = (name: string) => ({ id: `usr_${name}`, displayName: name, photoUrl: null });

type Seen = { method: string; path: string; query: string; body: any };
type Booking = { id: string; date: string; slot: string; status: string; amountTzs: number; trainerPayoutTzs: number; member: any; gym: any; gymId: string; actions?: any };

function world(outcomes = true) {
  const acts = (canComplete: boolean, canMarkNoShow: boolean) => (outcomes ? { actions: { canComplete, canMarkNoShow } } : {});
  const bookings: Booking[] = [
    { id: 'bk_done', date: YESTERDAY, slot: '07:00', status: 'confirmed', amountTzs: 30000, trainerPayoutTzs: 25500, member: member('Asha'), gym: GYM, gymId: 'gym-1', ...acts(true, true) },
    { id: 'bk_next', date: TOMORROW, slot: '18:00', status: 'confirmed', amountTzs: 30000, trainerPayoutTzs: 25500, member: member('Juma'), gym: GYM, gymId: 'gym-1', ...acts(false, false) },
  ];
  const manual = [{ id: 'tss_1', source: 'manual', date: YESTERDAY, slot: '10:00', gymId: null, gym: null, locationType: 'other_location', locationLabel: 'Coco Beach', amountTzs: 15000, status: 'scheduled', member: null, customerName: 'Neema' }];
  return { bookings, manual, outcomes };
}

async function signIn(page: Page) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, TRAINER);
}

async function mockApi(page: Page, w = world(), override?: (seen: Seen, route: Route) => Promise<unknown> | undefined) {
  const seen: Seen[] = [];
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    const hit: Seen = { method: req.method(), path: url.pathname, query: url.search, body };
    seen.push(hit);
    const custom = override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    const act = path.match(/^\/trainer\/bookings\/([^/]+)\/(complete|no-show|cancel)$/);
    if (act && method === 'POST') {
      const b = w.bookings.find(x => x.id === act[1]);
      if (!b) return route.fulfill({ status: 404, json: { error: 'booking_not_found' } });
      if (b.status !== 'confirmed') return route.fulfill({ status: 409, json: { error: act[2] === 'cancel' ? 'booking_not_cancellable' : 'booking_not_confirmable' } });
      b.status = act[2] === 'complete' ? 'completed' : act[2] === 'no-show' ? 'no_show' : 'cancelled';
      if (b.actions) b.actions = { canComplete: false, canMarkNoShow: false };
      return route.fulfill({ json: act[2] === 'cancel' ? { booking: b, refund: { id: 'rf_1' } } : b });
    }
    if (path === '/trainer/sessions' && method === 'GET') {
      const day = url.searchParams.get('date') ?? TODAY;
      const rows = [
        ...w.bookings.filter(b => b.date === day && b.status !== 'cancelled').map(b => ({ id: b.id, source: 'booking', date: b.date, slot: b.slot, gymId: b.gymId, gym: b.gym, amountTzs: b.trainerPayoutTzs, status: b.status, member: b.member, customerName: null, ...(b.actions ? { actions: b.actions } : {}) })),
        ...w.manual.filter(s => s.date === day),
      ];
      return route.fulfill({ json: { date: day, sessions: rows } });
    }
    if (path === '/trainer/sessions' && method === 'POST') { w.manual.push({ id: `tss_${w.manual.length + 1}`, source: 'manual', gymId: null, gym: null, status: 'scheduled', member: null, ...body }); return route.fulfill({ status: 201, json: { session: body } }); }
    if (path === '/trainer/bookings' && method === 'GET') return route.fulfill({ json: w.bookings });
    if (path === '/trainer/earnings') return route.fulfill({ json: { totalTzs: 66000, bookingTzs: 51000, manualTzs: 15000, bookingCount: 2, manualSessionCount: 1, from: null, to: null } });
    if (path === '/trainer/schedule') return route.fulfill({ json: { trainerId: 'trn_1', days: [
      { date: TODAY, weekday: 'x', slots: [] },
      { date: TOMORROW, weekday: 'x', slots: [{ slot: '17:00', status: 'available', gymIds: [] }, { slot: '18:00', status: 'booked', gymIds: [], booking: { id: 'bk_next', status: 'confirmed', gymId: 'gym-1', member: member('Juma') } }] },
    ] } });
    if (path === '/trainer/me') return route.fulfill({ json: { id: 'trn_1', userId: 'usr_tr', displayName: 'Coach B', gymIds: ['gym-1', 'gym-2'], gyms: [GYM, { id: 'gym-2', name: 'Masaki Fitness' }], hourlyRateTzs: 30000, availability: [], approvalStatus: 'approved', verified: true } });
    if (path === '/trainer/statements') return route.fulfill({ json: { payoutReady: false, payoutBlockedBy: 'payout_account_not_verified', statements: [
      { id: 'st_paid', periodStartDate: '2026-11-16', periodEndDate: '2026-11-22', status: 'paid', sessionCount: 2, listTzs: 60000, commissionTzs: 9000, finalNetTzs: 51000, onHold: false, holdReason: null, paidAt: '2026-11-25T09:00:00Z', paymentReference: 'MP123', paidTo: { method: 'mobile_money', provider: 'mpesa', accountLast4: '0333' } },
      { id: 'st_held', periodStartDate: '2026-11-23', periodEndDate: '2026-11-29', status: 'submitted', sessionCount: 1, listTzs: 30000, commissionTzs: 4500, finalNetTzs: 25500, onHold: true, holdReason: 'check', paidAt: null, paymentReference: null, paidTo: null },
    ] } });
    if (path === '/trainer/statements/st_paid') return route.fulfill({ json: { statement: { id: 'st_paid', periodStartDate: '2026-11-16', periodEndDate: '2026-11-22', status: 'paid', sessionCount: 2, listTzs: 60000, commissionTzs: 9000, finalNetTzs: 51000, onHold: false, paidAt: '2026-11-25T09:00:00Z', paymentReference: 'MP123', paidTo: { method: 'mobile_money', provider: 'mpesa', accountLast4: '0333' } }, lines: [
      { id: 'ln_1', bookingId: 'b1', date: '2026-11-17', slot: '07:00', memberName: 'Asha', basis: 'completed', listPriceTzs: 30000, commissionTzs: 4500, payoutTzs: 25500, voided: false },
      { id: 'ln_2', bookingId: 'b2', date: '2026-11-18', slot: '07:00', memberName: null, basis: 'no_show', listPriceTzs: 30000, commissionTzs: 4500, payoutTzs: 25500, voided: false },
    ] } });
    if (path.startsWith('/trainer/statements/')) return route.fulfill({ status: 404, json: { error: 'statement_not_found' } });
    if (path === '/trainer/reviews') return route.fulfill({ json: { trainerId: 'trn_1', summary: { trainerId: 'trn_1', averageRating: 4.5, reviewCount: 2, distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 } }, reviews: [
      { id: 'rv_1', trainerId: 'trn_1', rating: 5, text: 'Great coach.', createdAt: '2026-11-20T10:00:00Z', memberName: 'Asha M.' },
      { id: 'rv_2', trainerId: 'trn_1', rating: 4, text: null, createdAt: '2026-11-10T10:00:00Z', memberName: 'Juma K.' },
    ] } });
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string | RegExp) => seen.filter(s => s.method === method && (typeof path === 'string' ? s.path === path : path.test(s.path))) };
}
const confirm = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true });
async function openDay(page: Page, steps: -1 | 1) {
  await page.goto('/trainer/sessions/');
  await expect(page.getByTestId('tr-day-empty')).toBeVisible(); // nothing today
  await page.getByTestId(steps === -1 ? 'tr-day-prev' : 'tr-day-next').click();
}

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true');

  test('the day shows bookings and recorded sessions; completing is sent once', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await openDay(page, -1);
    await expect(page.getByTestId('tr-earn-total')).toContainText('66,000');
    await expect(page.getByTestId('tr-session-bk_done')).toContainText('Asha');
    await expect(page.getByTestId('tr-session-bk_done')).toContainText('25,500'); // what the trainer receives, not the member's price
    await expect(page.getByTestId('tr-session-tss_1')).toContainText('Neema');
    await expect(page.getByTestId('tr-session-tss_1')).toContainText('Coco Beach');
    await expect(page.getByTestId('tr-session-tss_1').getByRole('button')).toHaveCount(0); // a recorded session has no actions
    await page.getByTestId('tr-complete-bk_done').click();
    await expect(page.getByRole('alertdialog')).toContainText('Asha');
    await confirm(page, 'Mark completed').dblclick();
    await expect(page.getByTestId('tr-ses-notice')).toContainText('The session was marked completed.');
    await expect(page.getByTestId('tr-session-status-bk_done')).toHaveText('Completed');
    await expect(page.getByTestId('tr-complete-bk_done')).toHaveCount(0);
    expect(api.calls('POST', /\/trainer\/bookings\//)).toHaveLength(1);
    expect(api.calls('POST', '/trainer/bookings/bk_done/complete')).toHaveLength(1);
  });

  test('no-show: recorded once; a refusal is explained; hidden when the server does not offer it', async ({ page, browser }) => {
    await signIn(page);
    let refuse = true;
    const api = await mockApi(page, world(), (s, route) => (refuse && s.path.endsWith('/no-show') ? route.fulfill({ status: 409, json: { error: 'no_show_window_passed', closedAt: '2026-12-01T07:00:00Z' } }) : undefined));
    await openDay(page, -1);
    await page.getByTestId('tr-noshow-bk_done').click();
    await expect(page.getByRole('alertdialog')).toContainText('You are paid in full and the member is not refunded.');
    await confirm(page, 'Member did not come').click();
    await expect(page.getByTestId('tr-ses-notice')).toContainText('within 48 hours');
    await expect(page.getByTestId('tr-ses-notice')).toHaveAttribute('data-tone', 'error');
    refuse = false;
    await page.getByTestId('tr-noshow-bk_done').click();
    await confirm(page, 'Member did not come').click();
    await expect(page.getByTestId('tr-session-status-bk_done')).toHaveText('No-show');
    expect(api.calls('POST', '/trainer/bookings/bk_done/no-show')).toHaveLength(2);

    // Server switch off: no `actions` on the rows. Completing follows the app's rule; no-show is not offered.
    const other = await (await browser.newContext()).newPage();
    await signIn(other);
    await mockApi(other, world(false));
    await other.goto(new URL('/trainer/sessions/', page.url()).toString());
    await other.getByTestId('tr-day-prev').click();
    await expect(other.getByTestId('tr-complete-bk_done')).toBeVisible();
    await expect(other.getByTestId('tr-noshow-bk_done')).toHaveCount(0);
    await expect(other.getByTestId('tr-cancel-bk_done')).toHaveCount(0); // already started
    await other.context().close();
  });

  test('cancel: asks first, tells of the refund, and is never sent twice when the answer is lost', async ({ page }) => {
    await signIn(page);
    let drop = true;
    const api = await mockApi(page, world(), (s, route) => (drop && s.path.endsWith('/cancel') ? route.abort() : undefined));
    await openDay(page, 1);
    await expect(page.getByTestId('tr-complete-bk_next')).toHaveCount(0); // not started
    await page.getByTestId('tr-cancel-bk_next').click();
    await expect(page.getByRole('alertdialog')).toContainText('refunded in full');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep session' }).click();
    expect(api.calls('POST', '/trainer/bookings/bk_next/cancel')).toHaveLength(0);

    await page.getByTestId('tr-cancel-bk_next').click();
    await confirm(page, 'Cancel session').click();
    await expect(page.getByTestId('tr-ses-notice')).toContainText('Check it before trying again.');
    await expect(page.getByTestId('tr-ses-notice')).toHaveAttribute('data-tone', 'warning');
    expect(api.calls('POST', '/trainer/bookings/bk_next/cancel')).toHaveLength(1); // not resent
    await expect(page.getByTestId('tr-session-status-bk_next')).toHaveText('Confirmed'); // what is stored

    drop = false;
    await page.getByTestId('tr-cancel-bk_next').click();
    await confirm(page, 'Cancel session').dblclick();
    await expect(page.getByTestId('tr-ses-notice')).toContainText('The member will be refunded in full.');
    await expect(page.getByTestId('tr-session-bk_next')).toHaveCount(0);
    expect(api.calls('POST', '/trainer/bookings/bk_next/cancel')).toHaveLength(2);
  });

  test('record a session: checked first, saved once, and not repeated when the answer is lost', async ({ page }) => {
    await signIn(page);
    let drop = false;
    const api = await mockApi(page, world(), (s, route) => (drop && s.method === 'POST' && s.path === '/trainer/sessions' ? route.abort() : undefined));
    await page.goto('/trainer/sessions/');
    await page.getByTestId('tr-record-open').click();
    await expect(page.getByTestId('tr-rec-gym')).toBeVisible(); // two gyms: choose one
    await page.getByTestId('tr-rec-save').click();
    await expect(page.getByTestId('tr-rec-error')).toContainText('name, email or phone');
    await page.getByTestId('tr-rec-name').fill(' Neema J ');
    await page.getByTestId('tr-rec-where').selectOption('other_location');
    await page.getByTestId('tr-rec-amount').fill('15k');
    await page.getByTestId('tr-rec-save').click();
    await expect(page.getByTestId('tr-rec-error')).toContainText('name of the place');
    await page.getByTestId('tr-rec-place').fill('Coco Beach');
    await page.getByTestId('tr-rec-save').click();
    await expect(page.getByTestId('tr-rec-error')).toContainText('whole number');
    expect(api.calls('POST', '/trainer/sessions')).toHaveLength(0);
    await page.getByTestId('tr-rec-amount').fill('15000');
    await page.getByTestId('tr-rec-time').fill('10:00');
    await page.getByTestId('tr-rec-save').dblclick();
    await expect(page.getByTestId('tr-ses-notice')).toContainText('The session was recorded.');
    const sent = api.calls('POST', '/trainer/sessions');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ customerName: 'Neema J', date: TODAY, slot: '10:00', amountTzs: 15000, locationType: 'other_location', locationLabel: 'Coco Beach' });
    await expect(page.getByTestId('tr-day-list')).toContainText('Neema J');

    drop = true;
    await page.getByTestId('tr-record-open').click();
    await page.getByTestId('tr-rec-phone').fill('+255712000111');
    await page.getByTestId('tr-rec-gym').selectOption('gym-2');
    await page.getByTestId('tr-rec-save').click();
    await expect(page.getByTestId('tr-ses-notice')).toHaveAttribute('data-tone', 'warning');
    await expect(page.getByTestId('tr-rec-save')).toHaveCount(0); // closed: saving again could record it twice
    const again = api.calls('POST', '/trainer/sessions');
    expect(again).toHaveLength(2);
    expect(again[1].body).toEqual({ customerPhone: '+255712000111', date: TODAY, locationType: 'my_gym', gymId: 'gym-2' });
  });

  test('all bookings split into upcoming and past, and the next three weeks open a day', async ({ page }) => {
    await signIn(page);
    await mockApi(page);
    await page.goto('/trainer/sessions/');
    await expect(page.getByTestId('tr-upcoming')).toContainText('18:00 Juma');
    await expect(page.getByTestId('tr-upcoming')).toContainText('1 booked · 1 open');
    await page.getByTestId(`tr-upcoming-${TOMORROW}`).click();
    await expect(page.getByTestId('tr-day-input')).toHaveValue(TOMORROW);
    await expect(page.getByTestId('tr-session-bk_next')).toBeVisible();
    await page.getByTestId('tr-day-today').click();
    await expect(page.getByTestId('tr-day-input')).toHaveValue(TODAY);

    await page.getByTestId('tr-tab-all').click();
    await expect(page.getByTestId('tr-session-bk_next')).toBeVisible();
    await expect(page.getByTestId('tr-session-bk_done')).toHaveCount(0);
    await page.getByTestId('tr-all-past').click();
    await expect(page.getByTestId('tr-session-bk_done')).toBeVisible();
    await expect(page.getByTestId('tr-complete-bk_done')).toBeVisible();
    await expect(page.getByTestId('tr-session-bk_next')).toHaveCount(0);
  });

  test('payouts: statements, why payment is blocked, one statement with its sessions; nothing can be changed', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/payouts/');
    await expect(page.getByTestId('tr-payout-blocked')).toContainText('you have no verified payout account');
    const paid = page.locator('[data-testid="tr-payout-row-st_paid"], [data-testid="tr-payout-card-st_paid"]').locator('visible=true').first();
    await expect(paid).toContainText('51,000');
    await expect(paid).toContainText('Paid');
    await expect(page.locator('[data-testid="tr-payout-row-st_held"], [data-testid="tr-payout-card-st_held"]').locator('visible=true').first()).toContainText('On hold');
    // Desktop: the week is a button in the row. Phone: the whole card is the button.
    if (await paid.getByRole('button').count()) await paid.getByRole('button').click(); else await paid.click();
    await expect(page).toHaveURL(/\?id=st_paid$/);
    await expect(page.getByTestId('tr-payout-net')).toContainText('51,000');
    await expect(page.getByTestId('tr-payout-paid')).toContainText('MP123');
    await expect(page.getByTestId('tr-payout-paid')).toContainText('0333');
    await expect(page.getByTestId('tr-payout-line-ln_2')).toContainText('Member did not come');
    await expect(page.getByTestId('tr-payout-blocked')).toHaveCount(0); // already paid
    await page.reload();
    await expect(page.getByTestId('tr-payout-detail')).toBeVisible(); // the open statement survives a refresh
    await page.getByTestId('tr-payout-back').click();
    await expect(page.getByTestId('tr-payouts')).toBeVisible();

    await page.goto('/trainer/payouts/?id=st_other');
    await expect(page.getByTestId('tr-payout-missing')).toBeVisible();
    await page.goto('/trainer/payouts/?id=..%2F..%2Fadmin');
    await expect(page.getByTestId('tr-payouts')).toBeVisible(); // not an id: ignored, no request made with it
    expect(api.seen.filter(s => s.path.includes('admin'))).toHaveLength(0);
    expect(api.seen.filter(s => s.method !== 'GET')).toHaveLength(0);
  });

  test('reviews are shown read-only, and the menu has the new pages', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/reviews/');
    await expect(page.getByTestId('reviews-summary')).toContainText('4.5');
    await expect(page.getByTestId('reviews-summary')).toContainText('2 reviews');
    await expect(page.getByTestId('tr-review-rv_1')).toContainText('Great coach.');
    await expect(page.getByTestId('tr-review-rv_2')).toContainText('No comment.');
    await expect(page.getByTestId('tr-reviews').getByRole('button')).toHaveCount(0);
    expect(await page.locator('a[aria-current="page"]:not([href^="/trainer/reviews"])').count()).toBe(0); // Dashboard is not marked on other pages
    for (const href of ['/trainer/sessions', '/trainer/payouts', '/trainer/reviews']) await expect(page.locator(`a[href^="${href}"]`).first()).toBeAttached();
    expect(api.seen.filter(s => s.method !== 'GET')).toHaveLength(0);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=false');

  test('the new trainer pages are closed and ask the server for nothing', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    for (const path of ['/trainer/sessions/', '/trainer/payouts/', '/trainer/reviews/']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(page.getByTestId('tr-sessions')).toHaveCount(0);
      await expect(page.getByTestId('tr-payouts')).toHaveCount(0);
      await expect(page.getByTestId('tr-reviews')).toHaveCount(0);
    }
    expect(api.seen.filter(s => s.path.startsWith('/trainer/'))).toHaveLength(0);
  });
});
