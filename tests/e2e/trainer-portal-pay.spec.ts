import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace, slice 4C part 2 (flags NEXT_PUBLIC_TRAINER_PORTAL + NEXT_PUBLIC_TRAINER_PAY): asking for a trainer
// pass or a gym member plan, and paying a trainer pass by mobile money. Mocked API: no payment provider is reached and
// the phone numbers are made up. Run with playwright.trainer-portal.config.ts
// (TRAINER_PORTAL_FLAG=true | false; TRAINER_PAY_FLAG=false serves the workspace without buying and paying).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const PAY_ON = FLAG_ON && (process.env.TRAINER_PAY_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };

type Seen = { method: string; path: string; body: any };
type World = { passes: any[]; payable: boolean; environment: string; refresh: string[]; phone: string };
const world = (extra: Partial<World> = {}): World => ({ passes: [], payable: true, environment: 'sandbox', refresh: ['completed'], phone: '0754000111', ...extra });
const waitingPass = () => ({ id: 'sub_wait', kind: 'trainer_pass', type: 'trainer_pass', plan: 'weekly', status: 'payment_pending', homeGymId: 'gym-pass', gym: { id: 'gym-pass', name: 'Masaki Fitness' }, paymentRequest: { id: 'pay_1', amountTzs: 40000, status: 'pending' } });
const waitingPlan = () => ({ id: 'sub_plan', kind: 'member_plan', type: 'direct_sub', plan: 'daily', status: 'payment_pending', homeGymId: 'gym-plan', gym: { id: 'gym-plan', name: 'Kariakoo Gym' }, paymentRequest: { id: 'pay_2', amountTzs: 5000, status: 'pending' } });

async function signIn(page: Page) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, TRAINER);
}

async function mockApi(page: Page, w: World, override?: (seen: Seen, route: Route) => Promise<unknown> | undefined) {
  const seen: Seen[] = [];
  const held = (gymId: string) => w.passes.find(p => p.homeGymId === gymId && ['active', 'payment_pending'].includes(p.status)) ?? null;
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
    if (path === '/trainer/gyms' && method === 'GET') return route.fulfill({ json: [
      { id: 'gym-home', name: 'Mikocheni Fitness', trainerAccess: { access: 'home', options: [] }, currentPass: null },
      { id: 'gym-pass', name: 'Masaki Fitness', trainerAccess: { access: 'trainer_pass', options: [{ kind: 'trainer_pass', period: 'daily', feeTzs: 8000 }, { kind: 'trainer_pass', period: 'weekly', feeTzs: 40000 }] }, currentPass: held('gym-pass') },
      { id: 'gym-plan', name: 'Kariakoo Gym', trainerAccess: { access: 'member_plan', options: [{ kind: 'member_plan', period: 'daily', feeTzs: 5000 }] }, currentPass: held('gym-plan') },
    ] });
    if (path === '/trainer/me') return route.fulfill({ json: { id: 'trn_1', userId: 'usr_tr', displayName: 'Coach B', phone: w.phone, gymIds: ['gym-home'], pendingGymIds: [], availability: [] } });
    if (path === '/trainer/passes' && method === 'GET') return route.fulfill({ json: w.passes });
    if (path === '/payments/options') return route.fulfill({ json: { enabled: true, provider: 'azampay', environment: w.environment, methods: ['mobile_money'], ...(w.payable ? { mobileMoney: { products: ['TRAINER_GYM_PASS'] } } : { mobileMoney: { products: [] } }) } });
    if (path === '/trainer/gyms/gym-pass/trainer-pass' && method === 'POST') {
      if (held('gym-pass')) return route.fulfill({ status: 409, json: { error: 'trainer_pass_pending' } });
      const fee = body.period === 'weekly' ? 40000 : 8000;
      const p = { ...waitingPass(), plan: body.period, paymentRequest: { id: 'pay_1', amountTzs: fee, status: 'pending' } };
      w.passes.unshift(p);
      return route.fulfill({ status: 202, json: { subscription: { id: p.id }, paymentRequest: p.paymentRequest } });
    }
    if (path === '/trainer/gyms/gym-plan/member-plan' && method === 'POST') {
      if (held('gym-plan')) return route.fulfill({ status: 409, json: { error: 'plan_already_held' } });
      const p = waitingPlan(); w.passes.unshift(p);
      return route.fulfill({ status: 202, json: { subscription: { id: p.id }, paymentRequest: p.paymentRequest } });
    }
    if (path === '/me/payments/pay_1/mobile-money' && method === 'POST') return route.fulfill({ json: { state: 'in_progress', method: 'mobile_money' } });
    if (path === '/me/payments/pay_1/refresh' && method === 'POST') {
      const state = w.refresh.length > 1 ? w.refresh.shift()! : w.refresh[0];
      if (state === 'completed') { const p = w.passes.find(x => x.paymentRequest?.id === 'pay_1'); if (p) { p.status = 'active'; p.expiresAt = '2026-12-11T08:00:00Z'; p.paymentRequest = null; } }
      return route.fulfill({ json: { state } });
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string | RegExp) => seen.filter(s => s.method === method && (typeof path === 'string' ? s.path === path : path.test(s.path))) };
}
const confirm = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true });

test.describe('buying and paying on', () => {
  test.skip(!PAY_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true and NEXT_PUBLIC_TRAINER_PAY=true');

  test('ask for a trainer pass once, pay it by mobile money, and it is active only when the server says so', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, world({ refresh: ['in_progress', 'completed'] }));
    await page.goto('/trainer/gyms/');
    await page.getByTestId('tr-gym-toggle-gym-home').click();
    await expect(page.getByTestId('tr-buy-gym-home')).toHaveCount(0); // their own gym: nothing to buy
    await page.getByTestId('tr-gym-toggle-gym-pass').click();
    await page.getByTestId('tr-buy-period-gym-pass').selectOption('weekly');
    await page.getByTestId('tr-buy-ask-gym-pass').click();
    await expect(page.getByRole('alertdialog')).toContainText('Week at Masaki Fitness, TSh 40,000.');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    expect(api.calls('POST', /trainer-pass$/)).toHaveLength(0);
    await page.getByTestId('tr-buy-ask-gym-pass').click();
    await confirm(page, 'Ask for it').dblclick();
    const asked = api.calls('POST', '/trainer/gyms/gym-pass/trainer-pass');
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toEqual({ period: 'weekly' });

    // The payment dialog: the amount is the one on the server's request; the wallet is guessed from the number.
    await expect(page.getByTestId('tr-pay-summary')).toContainText('Trainer pass at Masaki Fitness · TSh 40,000');
    await expect(page.getByTestId('tr-pay-sandbox')).toContainText('Test mode');
    await expect(page.getByTestId('tr-pay-phone')).toHaveValue('0754000111');
    await expect(page.getByTestId('tr-pay-wallet')).toHaveValue('Mpesa');
    await page.getByTestId('tr-pay-phone').fill('0684000222');
    await expect(page.getByTestId('tr-pay-wallet')).toHaveValue('Airtel');
    await page.getByTestId('tr-pay-wallet').selectOption('Azampesa'); // a pick wins over the guess
    await page.getByTestId('tr-pay-phone').fill('0754000333');
    await expect(page.getByTestId('tr-pay-wallet')).toHaveValue('Azampesa');
    await page.getByTestId('tr-pay-send').dblclick();
    await expect(page.getByTestId('tr-pay-waiting')).toContainText('TSh 40,000 to 0754000333');
    const prompts = api.calls('POST', '/me/payments/pay_1/mobile-money');
    expect(prompts).toHaveLength(1);
    expect(prompts[0].body).toEqual({ phone: '0754000333', network: 'Azampesa' });
    await page.getByTestId('tr-pay-check').click(); // still in progress
    await expect(page.getByTestId('tr-pay-waiting')).toBeVisible();
    await page.getByTestId('tr-pay-check').click();
    await expect(page.getByTestId('tr-pay-done')).toContainText('Your trainer pass at Masaki Fitness is active.');
    await page.getByTestId('tr-pay-close').click();
    await expect(page.getByTestId('tr-gym-pass-gym-pass')).toContainText('active pass here until');
    await expect(page.getByTestId('tr-buy-gym-pass')).toHaveCount(0); // holding a pass: nothing more to buy here
    expect(api.calls('POST', '/me/payments/pay_1/mobile-money')).toHaveLength(1);
  });

  test('a member plan is asked for but not paid from a trainer account; a second request is refused', async ({ page }) => {
    await signIn(page);
    const w = world();
    const api = await mockApi(page, w);
    await page.goto('/trainer/gyms/');
    await page.getByTestId('tr-gym-toggle-gym-plan').click();
    await expect(page.getByTestId('tr-buy-gym-plan')).toContainText('cannot be paid from a trainer account by mobile money');
    await page.getByTestId('tr-buy-ask-gym-plan').click();
    await confirm(page, 'Ask for it').click();
    await expect(page.getByTestId('tr-notice')).toContainText('it starts once FitFlex has confirmed the payment');
    await expect(page.getByTestId('tr-pay')).toHaveCount(0);
    expect(api.calls('POST', '/trainer/gyms/gym-plan/member-plan')[0].body).toEqual({ plan: 'daily' });
    expect(api.calls('POST', /\/me\/payments\//)).toHaveLength(0);

    // Asked for elsewhere meanwhile (the app): the server refuses the second request and the page says why.
    await page.getByTestId('tr-gym-toggle-gym-pass').click();
    w.passes.unshift(waitingPass());
    await page.getByTestId('tr-buy-ask-gym-pass').click();
    await confirm(page, 'Ask for it').click();
    await expect(page.getByTestId('tr-notice')).toContainText('already have a request waiting for payment at this gym');
    await expect(page.getByTestId('tr-pay')).toHaveCount(0);

    await page.goto('/trainer/passes/');
    await expect(page.getByTestId('tr-pass-pay-sub_wait')).toBeVisible();
    await expect(page.getByTestId('tr-pass-pay-sub_plan')).toHaveCount(0);
    await expect(page.getByTestId('tr-pass-sub_plan')).toContainText('cannot be paid from a trainer account');
  });

  test('pay now from My passes: refusals are explained, a failed or timed-out payment can be tried again', async ({ page }) => {
    await signIn(page);
    let refuse: string | null = 'invalid_phone';
    const w = world({ passes: [waitingPass()], refresh: ['failed', 'none', 'held'], phone: '' });
    const api = await mockApi(page, w, (s, route) => (refuse && s.path.endsWith('/mobile-money') ? route.fulfill({ status: refuse === 'too_many_attempts' ? 429 : 400, json: { error: refuse } }) : undefined));
    await page.goto('/trainer/passes/');
    await page.getByTestId('tr-pass-pay-sub_wait').click();
    await page.getByTestId('tr-pay-send').click();
    await expect(page.getByTestId('tr-pay-error')).toContainText('phone number'); // empty: no request made
    expect(api.calls('POST', /mobile-money$/)).toHaveLength(0);
    await page.getByTestId('tr-pay-phone').fill('0999');
    await page.getByTestId('tr-pay-send').click();
    await expect(page.getByTestId('tr-pay-error')).toContainText('Choose the wallet'); // not guessable: asked for
    await page.getByTestId('tr-pay-wallet').selectOption('Tigo');
    await page.getByTestId('tr-pay-send').click();
    await expect(page.getByTestId('tr-pay-error')).toContainText('doesn\'t look right'); // the server's refusal
    refuse = 'too_many_attempts';
    await page.getByTestId('tr-pay-send').click();
    await expect(page.getByTestId('tr-pay-error')).toContainText('Too many tries');
    refuse = null;
    await page.getByTestId('tr-pay-phone').fill('0714000444');
    await page.getByTestId('tr-pay-send').click();
    await page.getByTestId('tr-pay-check').click();
    await expect(page.getByTestId('tr-pay-failed')).toContainText('Payment didn\'t go through');
    await page.getByTestId('tr-pay-again').click();
    await page.getByTestId('tr-pay-send').click();
    await page.getByTestId('tr-pay-check').click();
    await expect(page.getByTestId('tr-pay-expired')).toContainText('was not completed'); // declined or timed out: the server does not say which
    await page.getByTestId('tr-pay-again').click();
    await page.getByTestId('tr-pay-send').click();
    await page.getByTestId('tr-pay-check').click();
    await expect(page.getByTestId('tr-pay-held')).toContainText('checking this payment');
    await page.getByTestId('tr-pay-close').click();
    await expect(page.getByTestId('tr-pass-sub_wait')).toContainText('Waiting for payment'); // nothing was marked paid by the page
    expect(api.calls('POST', '/me/payments/pay_1/mobile-money').filter(c => c.body.phone === '0714000444')).toHaveLength(3); // one per attempt
  });

  test('a lost answer when sending the prompt is not sent again: the server is asked where the payment stands', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, world({ passes: [waitingPass()], refresh: ['completed'] }), (s, route) => (s.path.endsWith('/mobile-money') ? route.abort() : undefined));
    await page.goto('/trainer/passes/');
    await page.getByTestId('tr-pass-pay-sub_wait').click();
    await page.getByTestId('tr-pay-send').click();
    await expect(page.getByTestId('tr-pay-body')).toContainText('could not confirm that the payment request reached your phone');
    await expect(page.getByTestId('tr-pay-send')).toHaveCount(0);
    await page.getByTestId('tr-pay-check').click();
    await expect(page.getByTestId('tr-pay-done')).toBeVisible();
    expect(api.calls('POST', '/me/payments/pay_1/mobile-money')).toHaveLength(1);
    await page.getByTestId('tr-pay-close').click();
    await expect(page.getByTestId('tr-pass-sub_wait')).toContainText('Active');
  });

  test('when the server does not let a trainer pay this way, no Pay now is offered and asking still works', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, world({ passes: [], payable: false, environment: 'production' }));
    await page.goto('/trainer/gyms/');
    await page.getByTestId('tr-gym-toggle-gym-pass').click();
    await page.getByTestId('tr-buy-ask-gym-pass').click();
    await confirm(page, 'Ask for it').click();
    await expect(page.getByTestId('tr-notice')).toContainText('It starts once its payment is confirmed.');
    await expect(page.getByTestId('tr-pay')).toHaveCount(0);
    expect(api.calls('POST', '/trainer/gyms/gym-pass/trainer-pass')[0].body).toEqual({ period: 'daily' });
    await page.goto('/trainer/passes/');
    await expect(page.getByTestId('tr-pass-sub_wait')).toBeVisible();
    await expect(page.getByTestId('tr-pass-pay-sub_wait')).toHaveCount(0);
    expect(api.calls('POST', /\/me\/payments\//)).toHaveLength(0);
  });
});

test.describe('buying and paying off', () => {
  test.skip(!FLAG_ON || PAY_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true and NEXT_PUBLIC_TRAINER_PAY=false');

  test('the workspace shows prices and passes but offers no buying or paying, and never asks for payment options', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, world({ passes: [waitingPass(), waitingPlan()] }));
    await page.goto('/trainer/gyms/');
    await page.getByTestId('tr-gym-toggle-gym-pass').click();
    await expect(page.getByTestId('tr-gym-detail-gym-pass')).toContainText('8,000');
    await page.getByTestId('tr-gym-toggle-gym-plan').click();
    await expect(page.locator('[data-testid^="tr-buy-"]')).toHaveCount(0);
    await page.goto('/trainer/passes/');
    await expect(page.getByTestId('tr-pass-sub_wait')).toBeVisible();
    await expect(page.locator('[data-testid^="tr-pass-pay-"]')).toHaveCount(0);
    await expect(page.getByTestId('tr-pass-withdraw-sub_wait')).toBeVisible(); // taking back still works
    expect(api.seen.filter(s => s.path === '/payments/options' || s.path.startsWith('/me/payments'))).toHaveLength(0);
    expect(api.seen.filter(s => s.method !== 'GET')).toHaveLength(0);
  });
});
