// Phase 2B S9: a guard over every admin page on a phone-width screen. With every request failing (so each
// page shows its own failure state, whatever shape its data has), no page may scroll sideways, lose its
// main heading, or show a control without an accessible name. Then, with rows in the lists that have
// them, the same pages must still fit a phone and a tablet. Mock-driven; read-only.
import { expect, Page, test } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
type Json = Record<string, unknown>;

const ROUTES = ['', 'account-recovery', 'analytics', 'approvals', 'audit', 'b2b-analytics', 'b2b-billing', 'b2b-ops', 'b2b', 'b2b/usage', 'book-keeping', 'challenges',
  'commercial', 'communications', 'corporate', 'distributions', 'event-rewards', 'events', 'exercises', 'gyms', 'hero-images', 'kpi-targets', 'kyc', 'members', 'moderation',
  'owners', 'partner-media', 'payments-held', 'payments', 'products', 'programmes', 'promotion-analytics', 'promotion-campaigns', 'promotion-limits', 'promotion-overview',
  'promotions', 'refunds', 'reviews', 'rewards', 'security-incidents', 'settings', 'settlement-config', 'settlements', 'shop-merch', 'social', 'tax-rates', 'trainer-sessions',
  'trainer-settlements', 'trainers', 'users', 'vendor-settlements', 'vendors'].map(r => `/admin/${r}${r ? '/' : ''}`);

async function asAdmin(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
}

/** What the page looks like to the three checks. Runs in the browser. */
const inspect = (page: Page) => page.evaluate(() => {
  const visible = (e: Element) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const named = (e: Element) => {
    const el = e as HTMLInputElement;
    return !!(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title')
      || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || e.closest('label')
      || (e.textContent ?? '').trim() || e.querySelector('img[alt]:not([alt=""]), .sr-only'));
  };
  const controls = [...document.querySelectorAll('main button, main a[href], main input:not([type=hidden]), main select, main textarea')].filter(visible);
  return {
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    headings: [...document.querySelectorAll('h1')].filter(visible).length,
    unnamed: controls.filter(c => !named(c)).map(c => c.outerHTML.slice(0, 120)),
  };
});

// Split in four so one slow page does not time the whole sweep out.
const QUARTER = Math.ceil(ROUTES.length / 4);
for (let part = 0; part < 4; part += 1) {
  test(`every admin page on a phone, part ${part + 1}: fits the screen, has one main heading, names its controls`, async ({ page }) => {
    test.setTimeout(240_000);
    await asAdmin(page);
    await page.route(`${API}/**`, route => route.fulfill({ status: 500, json: { error: 'boom' } }));
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ROUTES.slice(part * QUARTER, (part + 1) * QUARTER)) {
      await page.goto(route);
      await expect(page.locator('main h1').first(), `${route}: a main heading`).toBeVisible();
      await expect(page.locator('[aria-busy="true"]'), `${route}: finished loading`).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      const seen = await inspect(page);
      expect.soft(seen.sideways, `${route}: scrolls sideways`).toBeLessThanOrEqual(0);
      expect.soft(seen.headings, `${route}: main headings`).toBe(1);
      expect.soft(seen.unnamed, `${route}: controls without a name`).toEqual([]);
    }
  });
}

// Lists with rows in them: long names and many columns are what push a page past the screen edge.
const LONG = 'Kilimanjaro Community Wellness and Fitness Cooperative Society Limited';
const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i + 1));
const WITH_ROWS: Array<{ name: string; path: string; ready: string; reply: (path: string, search: URLSearchParams) => unknown }> = [
  { name: 'partner verification', path: '/admin/kyc/', ready: 'kyc-table', reply: p => (p === '/admin/kyc/cases'
    ? many(30, i => ({ id: `c-${i}`, partnerId: `p-${i}`, partnerType: 'gym_owner', partnerName: `${LONG} ${i}`, legalName: `${LONG} (legal) ${i}`, tier: 2, status: 'submitted', round: 2, documentsToReview: 3, submittedAt: '2026-11-01T08:00:00.000Z', updatedAt: '2026-11-02T08:00:00.000Z' })) : []) },
  { name: 'gym settlements', path: '/admin/settlements/', ready: 'settlement-table', reply: (p, q) => (p === '/admin/settlements/statements'
    ? (q.get('mode') === 'shadow' ? [] : many(30, i => ({ id: `st-${i}`, runId: 'run-1', mode: 'live', gymId: `g-${i}`, gymName: `${LONG} ${i}`, periodStartDate: '2026-10-01', periodEndDate: '2026-10-31', memberCycleCount: 120, qualifyingVisitCount: 2400, heldVisitCount: 12, preliminaryTzs: 123456789, networkAdjustmentTzs: -1234567, adjustmentsTzs: 0, carryForwardTzs: 0, finalNetTzs: 122222222, status: 'draft', holdReason: null, submittedBy: null })))
    : p === '/admin/settlements/clawbacks' ? { raised: [], pending: [], skipped: [] } : []) },
  { name: 'B2B organisations', path: '/admin/b2b/', ready: 'b2b-list', reply: p => (p === '/b2b/reference' ? { organizationTypes: { employer: 'Employer' } }
    : /\/organizations$/.test(p) ? { items: many(30, i => ({ id: `o-${i}`, organizationType: 'employer', legalName: `${LONG} ${i}`, tradingName: null, status: 'suspended' })), total: 30 } : { items: [], total: 0 }) },
  { name: 'companies', path: '/admin/corporate/', ready: 'companies-search', reply: p => (/corporate/.test(p) ? many(30, i => ({ id: `co-${i}`, companyName: `${LONG} ${i}`, status: 'active' })) : []) },
  { name: 'portal users', path: '/admin/users/', ready: 'users-search', reply: p => (/portal-users/.test(p)
    ? many(30, i => ({ id: `u-${i}`, email: `a.very.long.staff.address.number.${i}@a-long-company-domain.example.com`, displayName: `${LONG} ${i}`, userType: 'admin', aclPermissions: ['gyms', 'payments', 'refunds_approve', 'b2b_billing', 'kyc', 'audit'], accountStatus: 'active', portalUser: true, createdAt: '2026-11-01T08:00:00.000Z' })) : []) },
  { name: 'products', path: '/admin/products/', ready: 'products-search', reply: p => (p === '/admin/products'
    ? many(30, i => ({ id: `pr-${i}`, vendorId: 'v-1', name: `${LONG} protein ${i}`, description: LONG, priceTzs: 123456789, stock: 5, status: 'active', images: [], variants: [] }))
    : p === '/admin/vendors' ? [{ id: 'v-1', displayName: LONG, vendorProfile: { businessName: LONG } }] : []) },
];

for (const list of WITH_ROWS) {
  test(`${list.name}: with long rows, fits a phone and a tablet`, async ({ page }) => {
    await asAdmin(page);
    await page.route(`${API}/**`, route => {
      const url = new URL(route.request().url());
      return route.fulfill({ json: list.reply(url.pathname, url.searchParams) as Json });
    });
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(list.path);
      await expect(page.getByTestId(list.ready)).toBeVisible();
      const seen = await inspect(page);
      expect.soft(seen.sideways, `${list.name} at ${width}px: scrolls sideways`).toBeLessThanOrEqual(0);
      expect.soft(seen.unnamed, `${list.name} at ${width}px: controls without a name`).toEqual([]);
    }
  });
}

// The sweep above loads every page with failing requests, so it never sees a table row. These three lists
// have icon-only buttons in each row (view, edit, delete); with rows drawn, each must have a name.
const ROW_ACTIONS: Array<{ name: string; path: string; list: string; row: (i: number) => Json }> = [
  { name: 'gym owners', path: '/admin/owners/', list: '/admin/gym-owners', row: i => ({ id: `ow-${i}`, displayName: `Owner ${i}`, email: `owner${i}@example.com`, phoneNumber: null, accountStatus: 'active', gyms: [] }) },
  { name: 'gyms', path: '/admin/gyms/', list: '/admin/gyms', row: i => ({ id: `g-${i}`, name: `Gym ${i}`, address: 'Dar es Salaam', status: 'active', tier: 'standard', amenities: [], images: [], trainerIds: [] }) },
  { name: 'trainers', path: '/admin/trainers/', list: '/admin/trainers', row: i => ({ id: `t-${i}`, fullName: `Trainer ${i}`, displayName: `Trainer ${i}`, email: `trainer${i}@example.com`, status: 'active', specialties: [], gymIds: [], photos: [] }) },
];
for (const list of ROW_ACTIONS) {
  test(`${list.name}: every row button has a name`, async ({ page }) => {
    await asAdmin(page);
    await page.route(`${API}/**`, route => route.fulfill({ json: (new URL(route.request().url()).pathname === list.list ? many(3, list.row) : []) as unknown as Json }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(list.path);
    await expect(page.locator('main tbody tr')).toHaveCount(3);
    const rowButtons = page.locator('main tbody tr').first().getByRole('button');
    expect(await rowButtons.count()).toBeGreaterThanOrEqual(2);
    const seen = await inspect(page);
    expect(seen.unnamed, `${list.name}: controls without a name`).toEqual([]);
    expect(seen.sideways, `${list.name}: scrolls sideways`).toBeLessThanOrEqual(0);
  });
}

test('the shared table pager: buttons are at least 36px and named', async ({ page }) => {
  await asAdmin(page);
  await page.route(`${API}/**`, route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/admin/gym-owners' ? many(30, i => ({ id: `ow-${i}`, displayName: `Owner ${i}`, email: `owner${i}@example.com`, phoneNumber: null, accountStatus: 'active', gyms: [] })) : [] });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/owners/');
  const pager = page.getByRole('navigation', { name: 'Pagination' });
  await expect(pager).toBeVisible();
  for (const button of await pager.getByRole('button').all()) {
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(36);
    expect(box.width).toBeGreaterThanOrEqual(36);
    expect(await button.getAttribute('aria-label')).toBeTruthy();
  }
});

test('status tabs answer the arrow keys, Home and End', async ({ page }) => {
  await asAdmin(page);
  await page.route(`${API}/**`, route => route.fulfill({ json: [] }));
  await page.goto('/admin/kyc/');
  const tabs = page.getByRole('tablist', { name: 'Case status' }).getByRole('tab');
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
});
