import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace, slice 4C part 1 (/trainer/gyms, /trainer/passes; flag NEXT_PUBLIC_TRAINER_PORTAL): how a trainer
// gets in at each gym, asking to join a gym, their passes, taking back an unpaid request. No payment is made here.
// Mocked API; run with playwright.trainer-portal.config.ts (TRAINER_PORTAL_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };

type Seen = { method: string; path: string; body: any };
function world() {
  const passes: any[] = [
    { id: 'sub_act', kind: 'trainer_pass', type: 'trainer_pass', plan: 'weekly', status: 'active', startedAt: '2026-12-01T08:00:00Z', expiresAt: '2026-12-08T08:00:00Z', homeGymId: 'gym-pass', gym: { id: 'gym-pass', name: 'Masaki Fitness', location: 'Masaki' }, paymentRequest: null },
    { id: 'sub_wait', kind: 'member_plan', type: 'direct_sub', plan: 'daily', status: 'payment_pending', startedAt: '2026-12-03T08:00:00Z', expiresAt: '2026-12-04T08:00:00Z', homeGymId: 'gym-plan', gym: { id: 'gym-plan', name: 'Kariakoo Gym', location: 'Kariakoo' }, paymentRequest: { id: 'pay_1', amountTzs: 5000, status: 'pending' } },
    { id: 'sub_old', kind: 'trainer_pass', type: 'trainer_pass', plan: 'daily', status: 'expired', startedAt: '2026-11-01T08:00:00Z', expiresAt: '2026-11-02T08:00:00Z', homeGymId: 'gym-pass', gym: { id: 'gym-pass', name: 'Masaki Fitness', location: 'Masaki' }, paymentRequest: null },
    { id: 'sub_gone', kind: 'trainer_pass', type: 'trainer_pass', plan: 'daily', status: 'payment_cancelled', startedAt: '2026-10-01T08:00:00Z', homeGymId: 'gym-pass', gym: null, paymentRequest: null },
  ];
  const gyms = () => [
    { id: 'gym-home', name: 'Mikocheni Fitness', location: 'Mikocheni', verified: true, trainerAccess: { access: 'home', options: [] }, currentPass: null },
    { id: 'gym-pass', name: 'Masaki Fitness', location: 'Masaki', trainerAccess: { access: 'trainer_pass', options: [{ kind: 'trainer_pass', period: 'daily', feeTzs: 8000 }, { kind: 'trainer_pass', period: 'weekly', feeTzs: 40000 }] }, currentPass: passes.find(p => p.id === 'sub_act') },
    { id: 'gym-plan', name: 'Kariakoo Gym', location: 'Kariakoo', trainerAccess: { access: 'member_plan', options: [{ kind: 'member_plan', period: 'daily', feeTzs: 5000 }] }, currentPass: passes.find(p => p.id === 'sub_wait' && p.status === 'payment_pending') ?? null },
    { id: 'gym-none', name: 'Upanga Studio', location: 'Upanga', trainerAccess: { access: 'unavailable', options: [] }, currentPass: null },
  ];
  return { passes, gyms, pendingGymIds: ['gym-none'] as string[] };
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
    const hit: Seen = { method: req.method(), path: url.pathname, body };
    seen.push(hit);
    const custom = override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/trainer/gyms' && method === 'GET') return route.fulfill({ json: w.gyms() });
    if (path === '/trainer/me') return route.fulfill({ json: { id: 'trn_1', userId: 'usr_tr', displayName: 'Coach B', gymIds: ['gym-home'], pendingGymIds: w.pendingGymIds, availability: [] } });
    const join = path.match(/^\/trainer\/gyms\/([^/]+)\/apply(\/cancel)?$/);
    if (join && method === 'POST') {
      if (join[2]) { if (!w.pendingGymIds.includes(join[1])) return route.fulfill({ status: 400, json: { error: 'no_pending_request_for_gym' } }); w.pendingGymIds = w.pendingGymIds.filter(x => x !== join[1]); return route.fulfill({ json: {} }); }
      if (w.pendingGymIds.includes(join[1])) return route.fulfill({ status: 409, json: { error: 'application_already_pending' } });
      w.pendingGymIds = [...w.pendingGymIds, join[1]];
      return route.fulfill({ status: 201, json: {} });
    }
    if (path === '/trainer/passes' && method === 'GET') return route.fulfill({ json: w.passes });
    const cancel = path.match(/^\/trainer\/passes\/([^/]+)\/cancel$/);
    if (cancel && method === 'POST') {
      const p = w.passes.find(x => x.id === cancel[1]);
      if (!p) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      if (p.status !== 'payment_pending') return route.fulfill({ status: 409, json: { error: 'not_cancellable' } });
      p.status = 'payment_cancelled'; p.paymentRequest = null;
      return route.fulfill({ json: { subscription: p } });
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string | RegExp) => seen.filter(s => s.method === method && (typeof path === 'string' ? s.path === path : path.test(s.path))) };
}
const confirm = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true });

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true');

  test('gyms: how to get in at each one, prices, the pass held there, search and filters', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/gyms/');
    await expect(page.getByTestId('tr-gym-gym-home')).toContainText('Your gym: free');
    await expect(page.getByTestId('tr-gym-gym-home')).toContainText('Verified');
    await expect(page.getByTestId('tr-gym-gym-pass')).toContainText('Trainer pass from TSh 8,000');
    await expect(page.getByTestId('tr-gym-gym-plan')).toContainText('Member plan from TSh 5,000');
    await expect(page.getByTestId('tr-gym-gym-none')).toContainText('No pass on sale');
    await expect(page.getByTestId('tr-gym-gym-none')).toContainText('waiting for the gym owner'); // a request already made
    await page.getByTestId('tr-gym-toggle-gym-pass').click();
    await expect(page.getByTestId('tr-gym-detail-gym-pass')).toContainText('You need one to train clients here.');
    await expect(page.getByTestId('tr-gym-detail-gym-pass')).toContainText('40,000');
    await expect(page.getByTestId('tr-gym-pass-gym-pass')).toContainText('active pass here until');
    await page.getByTestId('tr-gym-toggle-gym-home').click();
    await expect(page.getByTestId('tr-gym-join-gym-home')).toHaveCount(0); // already their gym: nothing to ask
    await page.getByTestId('tr-gy-filter-member_plan').click();
    await expect(page.getByTestId('tr-gym-gym-plan')).toBeVisible();
    await expect(page.getByTestId('tr-gym-gym-pass')).toHaveCount(0);
    await page.getByTestId('tr-gy-filter-all').click();
    await page.getByTestId('tr-gy-search').fill('masaki');
    await expect(page.getByTestId('tr-gym-gym-pass')).toBeVisible();
    await expect(page.getByTestId('tr-gym-gym-plan')).toHaveCount(0);
    await page.getByTestId('tr-gy-search').fill('zzz');
    await expect(page.getByTestId('tr-gy-none')).toBeVisible();
    expect(api.seen.filter(s => s.method !== 'GET')).toHaveLength(0); // looking changes nothing
  });

  test('ask to join a gym once; take the request back after a confirmation', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/gyms/');
    await page.getByTestId('tr-gym-toggle-gym-plan').click();
    await page.getByTestId('tr-gym-join-gym-plan').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('Your request was sent to Kariakoo Gym.');
    await expect(page.getByTestId('tr-gym-unjoin-gym-plan')).toBeVisible();
    expect(api.calls('POST', '/trainer/gyms/gym-plan/apply')).toHaveLength(1);

    await page.getByTestId('tr-gym-unjoin-gym-plan').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    expect(api.calls('POST', '/trainer/gyms/gym-plan/apply/cancel')).toHaveLength(0);
    await page.getByTestId('tr-gym-unjoin-gym-plan').click();
    await confirm(page, 'Take back request').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('was taken back');
    await expect(page.getByTestId('tr-gym-join-gym-plan')).toBeVisible();
    expect(api.calls('POST', '/trainer/gyms/gym-plan/apply/cancel')).toHaveLength(1);
  });

  test('joining: an unverified trainer is told why, and a lost answer is not sent again', async ({ page }) => {
    await signIn(page);
    let mode: 'refuse' | 'drop' = 'refuse';
    const api = await mockApi(page, world(), (s, route) => (s.method === 'POST' && s.path.endsWith('/apply') ? (mode === 'refuse' ? route.fulfill({ status: 403, json: { error: 'verification_required' } }) : route.abort()) : undefined));
    await page.goto('/trainer/gyms/');
    await page.getByTestId('tr-gym-toggle-gym-pass').click();
    await page.getByTestId('tr-gym-join-gym-pass').click();
    await expect(page.getByTestId('tr-notice')).toContainText('Only a verified trainer can ask to join a gym.');
    mode = 'drop';
    await page.getByTestId('tr-gym-join-gym-pass').click();
    await expect(page.getByTestId('tr-notice')).toHaveAttribute('data-tone', 'warning');
    expect(api.calls('POST', '/trainer/gyms/gym-pass/apply')).toHaveLength(2); // one per click, none resent
  });

  test('passes: active, waiting and earlier; an unpaid request is taken back once', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/passes/');
    await expect(page.getByTestId('tr-ps-active')).toContainText('Masaki Fitness');
    await expect(page.getByTestId('tr-pass-sub_act')).toContainText('Trainer pass · Week · Until');
    await expect(page.getByTestId('tr-pass-sub_wait')).toContainText('Member plan · Day · TSh 5,000');
    await expect(page.getByTestId('tr-pass-sub_old')).toContainText('Ended');
    await expect(page.getByTestId('tr-pass-sub_gone')).toContainText('Cancelled');
    await expect(page.getByTestId('tr-pass-withdraw-sub_act')).toHaveCount(0); // only an unpaid request can be taken back
    await page.getByTestId('tr-pass-withdraw-sub_wait').click();
    await expect(page.getByRole('alertdialog')).toContainText('Member plan at Kariakoo Gym. It is still waiting for payment.');
    await confirm(page, 'Take back request').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The request was taken back.');
    await expect(page.getByTestId('tr-ps-pending')).toHaveCount(0);
    await expect(page.getByTestId('tr-ps-history')).toContainText('Kariakoo Gym');
    expect(api.calls('POST', '/trainer/passes/sub_wait/cancel')).toHaveLength(1);
    for (const href of ['/trainer/gyms', '/trainer/passes']) await expect(page.locator(`a[href^="${href}"]`).first()).toBeAttached();
  });

  test('passes: a payment in progress blocks taking back, and an empty list points to the gyms', async ({ page }) => {
    await signIn(page);
    const w = world();
    await mockApi(page, w, (s, route) => (s.path.endsWith('/cancel') ? route.fulfill({ status: 409, json: { error: 'payment_in_progress' } }) : undefined));
    await page.goto('/trainer/passes/');
    await page.getByTestId('tr-pass-withdraw-sub_wait').click();
    await confirm(page, 'Take back request').click();
    await expect(page.getByTestId('tr-notice')).toContainText('A payment for this pass is in progress.');
    await expect(page.getByTestId('tr-pass-sub_wait')).toContainText('Waiting for payment');
    w.passes.length = 0;
    await page.reload();
    await expect(page.getByTestId('tr-ps-none')).toContainText('You have no passes');
    await expect(page.locator('a[href^="/trainer/gyms"]').first()).toBeAttached();
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=false');

  test('the gyms and passes pages are closed and ask the server for nothing', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    for (const path of ['/trainer/gyms/', '/trainer/passes/']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      for (const id of ['tr-gyms', 'tr-passes']) await expect(page.getByTestId(id)).toHaveCount(0);
    }
    expect(api.seen.filter(s => s.path.startsWith('/trainer/'))).toHaveLength(0);
  });
});
