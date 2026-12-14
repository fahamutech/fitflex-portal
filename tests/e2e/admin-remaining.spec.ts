// Phase 2B S8: the admin pages no earlier slice touched (B2B, companies, analytics, portal users,
// book-keeping, distributions, settlement settings, promotions). A failed load is an error with a retry,
// never an empty page or a spinner that never ends; loading draws a skeleton; long lists can be searched
// and paged. Mock-driven; nothing here changes what an action sends.
import { expect, Page, test } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
type Reply = { status?: number; json: unknown };

async function open(page: Page, routes: (path: string, method: string) => Reply | undefined, path: string) {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
  await page.route(`${API}/**`, route => {
    const url = new URL(route.request().url());
    const reply = routes(url.pathname, route.request().method());
    return route.fulfill({ status: reply?.status ?? 200, json: reply ? reply.json : [] });
  });
  await page.goto(path);
}

// Every request fails. Each page must say so, offer a retry that asks again, and not claim to be empty.
const FAILING: Array<{ name: string; path: string; testId: string; title: string; emptyText?: string }> = [
  { name: 'B2B organisations', path: '/admin/b2b/', testId: 'b2b-load-error', title: 'The organisation list could not be loaded', emptyText: 'No organisations yet.' },
  { name: 'benefit usage', path: '/admin/b2b/usage/', testId: 'usage-load-error', title: 'Benefit usage could not be loaded', emptyText: 'No benefit usage matches.' },
  { name: 'B2B operations', path: '/admin/b2b-ops/', testId: 'ops-load-error', title: 'Could not load operations.' },
  { name: 'B2B insights', path: '/admin/b2b-analytics/', testId: 'analytics-load-error', title: 'Could not load B2B insights.' },
  { name: 'companies', path: '/admin/corporate/', testId: 'companies-load-error', title: 'Companies could not be loaded', emptyText: 'No corporate accounts yet.' },
  { name: 'analytics', path: '/admin/analytics/', testId: 'analytics-load-error', title: 'Could not load analytics.' },
  { name: 'portal users', path: '/admin/users/', testId: 'users-load-error', title: 'Portal users could not be loaded', emptyText: 'No portal users yet.' },
  { name: 'book-keeping', path: '/admin/book-keeping/', testId: 'books-load-error', title: 'The books could not be loaded' },
  { name: 'distributions', path: '/admin/distributions/', testId: 'distributions-load-error', title: 'Distributions could not be loaded' },
  { name: 'settlement settings', path: '/admin/settlement-config/', testId: 'settlement-config-load-error', title: '' },
];

for (const p of FAILING) {
  test(`${p.name}: a failed load is an error with a retry, not an empty page`, async ({ page }) => {
    let calls = 0;
    await open(page, () => { calls += 1; return { status: 500, json: { error: 'boom' } }; }, p.path);
    const error = page.getByTestId(p.testId);
    await expect(error).toBeVisible();
    if (p.title) await expect(error).toContainText(p.title);
    await expect(page.getByText('API 500')).toHaveCount(0);
    if (p.emptyText) await expect(page.getByText(p.emptyText)).toHaveCount(0);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    // Money totals are not drawn as zeros above the error: nothing loaded is not "nothing moved".
    if (p.testId === 'books-load-error') await expect(page.getByTestId('books-summary')).toHaveCount(0);
    if (p.testId === 'distributions-load-error') await expect(page.getByTestId('distributions-summary')).toHaveCount(0);
    const before = calls;
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => calls).toBeGreaterThan(before);
  });
}

test('analytics: no access is said plainly, with no retry', async ({ page }) => {
  await open(page, () => ({ status: 403, json: { error: 'acl_forbidden' } }), '/admin/analytics/');
  await expect(page.getByText('You don’t have access to analytics.')).toBeVisible();
  await expect(page.getByTestId('analytics-load-error')).toHaveCount(0);
});

test('B2B organisations: a skeleton while loading, then search and 25 a page', async ({ page }) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const orgs = Array.from({ length: 30 }, (_, i) => ({
    id: `org-${i + 1}`, organizationType: 'employer', legalName: i === 6 ? 'Safari Cover Ltd' : `Sample Org ${String(i + 1).padStart(2, '0')}`, tradingName: null, status: 'active',
  }));
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
  await page.route(`${API}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/b2b/reference') return route.fulfill({ json: { organizationTypes: { employer: 'Employer' } } });
    if (/\/organizations$/.test(path)) { await gate; return route.fulfill({ json: { items: orgs, total: orgs.length } }); }
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/admin/b2b/');
  await expect(page.getByTestId('b2b-loading')).toHaveAttribute('aria-busy', 'true');
  release();
  const rows = page.getByTestId('b2b-list').locator('li');
  await expect(rows).toHaveCount(25);
  await expect(page.getByTestId('b2b-pager')).toContainText('1–25 of 30');
  await page.getByTestId('b2b-pager').getByRole('button', { name: 'Next page' }).click();
  await expect(rows).toHaveCount(5);
  await page.getByTestId('b2b-search').fill('safari');
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId('b2b-pager')).toHaveCount(0);
  await page.getByTestId('b2b-search').fill('zzz');
  await expect(page.getByTestId('b2b-no-match')).toContainText('Nothing matches your search.');
});

test('portal users: search by name or email and 25 a page; the form has two headings', async ({ page }) => {
  const users = Array.from({ length: 28 }, (_, i) => ({
    id: `u-${i + 1}`, email: i === 4 ? 'neema@example.com' : `staff${i + 1}@example.com`, displayName: `Sample Staff ${String(i + 1).padStart(2, '0')}`,
    aclPermissions: ['*'], accountStatus: 'active', portalUser: true, createdAt: '2026-11-01T08:00:00.000Z',
  }));
  await open(page, p => (/portal-users|\/users$/.test(p) ? { json: users } : undefined), '/admin/users/');
  const rows = page.getByRole('region', { name: 'Portal Users' }).locator('tbody tr');
  await expect(rows).toHaveCount(25);
  await expect(page.getByTestId('users-pager')).toContainText('1–25 of 28');
  await page.getByTestId('users-search').fill('neema');
  await expect(rows).toHaveCount(1);
  await page.getByTestId('users-search').fill('zzz');
  await expect(page.getByTestId('users-no-match')).toBeVisible();
  await page.getByRole('button', { name: /Add user|New user|Create user|Add staff/ }).first().click();
  await expect(page.getByRole('heading', { level: 4 })).toHaveText(['Account', 'Access']);
});

test('companies: search by name', async ({ page }) => {
  const accounts = Array.from({ length: 27 }, (_, i) => ({ id: `co-${i + 1}`, companyName: i === 2 ? 'Kilimani Works' : `Sample Company ${i + 1}`, status: 'active' }));
  await open(page, p => (/corporate/.test(p) ? { json: accounts } : undefined), '/admin/corporate/');
  await expect(page.getByTestId('companies-pager')).toContainText('1–25 of 27');
  await page.getByTestId('companies-search').fill('kilimani');
  await expect(page.getByTestId('company-co-3')).toBeVisible();
  await expect(page.getByTestId('company-co-1')).toHaveCount(0);
});

test('gym settlements: a clawbacks answer with a list missing does not crash the page', async ({ page }) => {
  await open(page, path => (path === '/admin/settlements/clawbacks' ? { json: { raised: [], pending: [{ gymId: 'g-1', gymName: 'Gym One', amountTzs: -1500 }] } } : undefined), '/admin/settlements/');
  await expect(page.getByTestId('settlement-clawbacks-pending')).toContainText('Gym One');
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.getByTestId('settlement-clawbacks-error')).toHaveCount(0);
});

test('book-keeping and distributions: the totals show once data has loaded', async ({ page }) => {
  await open(page, () => undefined, '/admin/book-keeping/');
  await expect(page.getByTestId('books-summary')).toBeVisible();
  await page.goto('/admin/distributions/');
  await expect(page.getByTestId('distributions-summary')).toBeVisible();
});
