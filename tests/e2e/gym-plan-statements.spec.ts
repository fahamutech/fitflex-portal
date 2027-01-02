import { expect, test, type Page } from '@playwright/test';

// What gyms are owed for their own plans sold in the app (NEXT_PUBLIC_GYM_PLAN_STATEMENTS): the staff page
// /admin/gym-plan-statements (src/components/partner-payouts.tsx, kind gymPlan), against a mocked API. Run once per build flag:
// playwright.gym-plan-statements.config.ts, GYM_PLAN_STATEMENTS_FLAG=true | false.
const FLAG_ON = (process.env.GYM_PLAN_STATEMENTS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const BASE = '/admin/gym-plan-statements';
type Json = Record<string, unknown>;

const statement = (over: Json = {}) => ({
  id: 'gps-1', gymId: 'g1', gym: { id: 'g1', name: 'Made Up Gym' }, periodStartDate: '2026-10-05', periodEndDate: '2026-10-11', saleCount: 2, soldTzs: 340000, refundedTzs: 150000,
  commissionTzs: 32300, finalNetTzs: 157700, status: 'submitted', submittedBy: 'admin-1', holdReason: null, rejectReason: null, voidReason: null, paymentReference: null, paidAt: null, destinationSnapshot: null, ...over,
});
const line = (id: string, over: Json) => ({
  id, kind: 'sale', part: 1, parts: 1, soldOn: '2026-10-06', plan: { kind: 'weekly', name: null, forTrainer: false }, buyer: 'Asha Made Up', priceTzs: 50000, commissionPct: 17,
  soldTzs: 50000, refundedTzs: 0, commissionTzs: 8500, payoutTzs: 41500, voided: false, ...over,
});
const LINES = [
  line('l1', { kind: 'refund', soldOn: '2026-09-29', plan: { kind: 'monthly', name: null, forTrainer: false }, priceTzs: 150000, soldTzs: 0, refundedTzs: 150000, commissionTzs: -25500, payoutTzs: -124500 }),
  line('l2', {}),
  line('l3', { part: 2, parts: 6, kind: 'part', plan: { kind: 'custom', name: 'Nusu mwaka', forTrainer: false }, priceTzs: 1740000, soldTzs: 290000, commissionTzs: 49300, payoutTzs: 240700 }),
];

interface State { statement: Json; payout: Json; calls: { path: string; body: Json | null }[]; paths: string[] }
async function setup(page: Page, { userId = 'admin-2', acl = null, over = {}, payout = { ok: true, destination: { provider: 'CRDB', accountName: 'Made Up Gym', accountLast4: '1234' } } }: { userId?: string; acl?: string[] | null; over?: Json; payout?: Json } = {}) {
  const state: State = { statement: statement(over), payout, calls: [], paths: [] };
  await page.addInitScript(([id, scopes]) => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id, userType: 'admin', email: `${id}@example.com`, ...(scopes ? { portalUser: true, aclPermissions: scopes } : {}) }));
  }, [userId, acl] as const);
  await page.route(`${API}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    state.paths.push(path);
    if (route.request().method() === 'POST' && path.startsWith(BASE)) {
      const body = route.request().postDataJSON() as Json | null;
      state.calls.push({ path, body });
      if (path === `${BASE}/prepare`) return route.fulfill({ status: 201, json: { periodStartDate: '2026-10-05', periodEndDate: '2026-10-11', prepared: 1, rebuilt: 0, skipped: 0, removed: 0, statements: [], carried: [{ gym: { id: 'g2', name: 'Other Gym' }, netTzs: -83000 }] } });
      const action = path.split('/').pop();
      const next: Record<string, Json> = { approve: { status: 'approved' }, payable: { status: 'payable' }, pay: { status: 'paid', paidAt: '2026-10-14T09:00:00.000Z', paymentReference: body?.paymentReference } };
      state.statement = { ...state.statement, ...(next[action ?? ''] ?? {}) };
      return route.fulfill({ json: { statement: state.statement } });
    }
    if (path === BASE) return route.fulfill({ json: { statements: [state.statement] } });
    if (path === `${BASE}/gps-1`) return route.fulfill({ json: { statement: state.statement, lines: LINES, payout: state.payout } });
    return route.fulfill({ json: [] });
  });
  return state;
}

test.describe('switched on', () => {
  test.skip(!FLAG_ON, 'needs the page');

  test('preparing a week says what is ready and which gyms owe more than they earned', async ({ page }) => {
    const state = await setup(page, { over: { status: 'draft', submittedBy: null } });
    await page.goto(`${BASE}/`);
    const row = page.getByTestId('gymPlan-settlement-row-gps-1');
    await expect(row).toContainText('Made Up Gym');
    await expect(row).toContainText('340,000');
    await expect(row).toContainText('157,700');
    await page.getByTestId('gymPlan-settlement-prepare').click();
    await expect(page.getByText('1 draft statement ready for 5 Oct – 11 Oct.')).toBeVisible();
    await expect(page.getByTestId('gymPlan-settlement-carried')).toContainText(/Other Gym \(.*83,000\)\./);
    expect(state.calls).toEqual([{ path: `${BASE}/prepare`, body: {} }]);
  });

  test('a second person approves it, and the payment made by hand is recorded', async ({ page }) => {
    const state = await setup(page);
    await page.goto(`${BASE}/?statement=gps-1`);
    await expect(page.getByTestId('gymPlan-settlement-net')).toContainText('157,700');
    await expect(page.getByTestId('gymPlan-line-l1')).toContainText('Refund after it was paid');
    await expect(page.getByTestId('gymPlan-line-l1')).toContainText('-124,500');
    await expect(page.getByTestId('gymPlan-line-l2')).toContainText('Weekly plan');
    await expect(page.getByTestId('gymPlan-line-l3')).toContainText('Nusu mwaka');
    await expect(page.getByTestId('gymPlan-line-l3')).toContainText('Month 2 of 6');
    for (const action of ['approve', 'payable']) {
      await page.getByTestId(`gymPlan-settlement-${action}`).click();
      await page.getByTestId('gymPlan-settlement-confirm').click();
      await expect(page.getByTestId('gymPlan-settlement-confirm')).toHaveCount(0);
    }
    await page.getByTestId('gymPlan-settlement-pay').click();
    await expect(page.getByTestId('gymPlan-settlement-confirm')).toBeDisabled();
    await page.getByTestId('gymPlan-settlement-input').fill('CRDB-77');
    await page.getByTestId('gymPlan-settlement-confirm').click();
    await expect(page.getByText('CRDB-77')).toBeVisible();
    expect(state.calls).toEqual([{ path: `${BASE}/gps-1/approve`, body: {} }, { path: `${BASE}/gps-1/payable`, body: {} }, { path: `${BASE}/gps-1/pay`, body: { paymentReference: 'CRDB-77' } }]);
  });

  test('whoever sent it cannot approve it, and a gym that cannot be paid says why', async ({ page }) => {
    await setup(page, { userId: 'admin-1', payout: { ok: false, reason: 'payout_owner_required' } });
    await page.goto(`${BASE}/?statement=gps-1`);
    await expect(page.getByText('You submitted this statement, so someone else has to approve it.')).toBeVisible();
    await expect(page.getByTestId('gymPlan-settlement-approve')).toHaveCount(0);
    await expect(page.getByTestId('gymPlan-settlement-not-payable')).toHaveText('This gym can’t be paid yet: it has more than one owner and none is named as payout owner.');
  });

  test('staff who may only look see no action', async ({ page }) => {
    await setup(page, { acl: ['payments'] });
    await page.goto(`${BASE}/?statement=gps-1`);
    await expect(page.getByTestId('gymPlan-settlement-net')).toContainText('157,700');
    for (const action of ['approve', 'reject', 'hold', 'void-request']) await expect(page.getByTestId(`gymPlan-settlement-${action}`)).toHaveCount(0);
  });
});

test('switched off: no page, no nav item, no request', async ({ page }) => {
  test.skip(FLAG_ON, 'needs the page to be off');
  const state = await setup(page);
  await page.goto(`${BASE}/`);
  await expect(page.getByTestId('gymPlan-settlement-prepare')).toHaveCount(0);
  await page.goto('/admin/vendor-settlements/');
  await expect(page.getByRole('heading', { name: 'Vendor payouts' })).toBeVisible();
  await expect(page.locator(`a[href^="${BASE}"]`)).toHaveCount(0);
  expect(state.paths.filter(p => p.startsWith(BASE))).toEqual([]);
});
