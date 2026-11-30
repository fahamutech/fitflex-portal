// Phase 2B S5: search and paging on the settlement lists and the B2B billing organisations list, the
// headed sections of B2B billing, and the portal's own confirm dialog for ending an agreement.
// Mock-driven; nothing here changes what a money action sends.
import { expect, Page, test } from '@playwright/test';
import { ADMIN, AGING, API, B2BMock, BILLING_DASH, setupB2B } from './helpers/b2b-mock';

type Json = Record<string, unknown>;

const gymStatement = (i: number, over: Json = {}) => ({
  id: `st-${i}`, runId: 'run-1', mode: 'live', gymId: `gym-${i}`, gymName: i === 7 ? 'Mikocheni Fitness' : `Sample Gym ${String(i).padStart(2, '0')}`,
  periodStartDate: '2026-10-01', periodEndDate: '2026-10-31', memberCycleCount: 1, qualifyingVisitCount: 2, heldVisitCount: 0,
  preliminaryTzs: 10000, networkAdjustmentTzs: 0, adjustmentsTzs: 0, carryForwardTzs: 0, finalNetTzs: 10000,
  status: 'draft', holdReason: null, submittedBy: null, ...over,
});

async function asAdmin(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
}

test.describe('gym settlements list', () => {
  const rows = [...Array.from({ length: 30 }, (_, i) => gymStatement(i + 1)), gymStatement(40, { status: 'approved', gymName: 'Approved Gym' })];

  test.beforeEach(async ({ page }) => {
    await asAdmin(page);
    await page.route(`${API}/**`, route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/admin/settlements/statements') return route.fulfill({ json: url.searchParams.get('mode') === 'shadow' ? [] : rows });
      if (url.pathname === '/admin/settlements/clawbacks') return route.fulfill({ json: { raised: [], pending: [], skipped: [] } });
      return route.fulfill({ json: [] });
    });
    await page.goto('/admin/settlements');
    await expect(page.getByTestId('settlement-table')).toBeVisible();
  });

  test('25 rows a page; the footer counts and totals every draft, not only the page', async ({ page }) => {
    await expect(page.getByTestId('settlement-table').locator('tbody tr')).toHaveCount(25);
    await expect(page.getByTestId('settlement-pager')).toContainText('1–25 of 30');
    await expect(page.getByTestId('settlement-table').locator('tfoot')).toContainText('30 statements');
    await expect(page.getByTestId('settlement-total')).toHaveText('TSh 300,000');
    await page.getByTestId('settlement-pager').getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByTestId('settlement-table').locator('tbody tr')).toHaveCount(5);
    await expect(page.getByTestId('settlement-pager')).toContainText('26–30 of 30');
    await expect(page.getByTestId('settlement-total')).toHaveText('TSh 300,000');
  });

  test('search by gym name narrows rows and total; no match says so; a tab change goes back to page 1', async ({ page }) => {
    await page.getByTestId('settlement-search').fill('mikocheni');
    await expect(page.getByTestId('settlement-table').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('settlement-total')).toHaveText('TSh 10,000');
    await expect(page.getByTestId('settlement-pager')).toHaveCount(0);
    await page.getByTestId('settlement-search').fill('no such gym');
    await expect(page.getByTestId('settlement-no-match')).toContainText('No statements match your search.');
    await page.getByTestId('settlement-search').fill('');
    await page.getByTestId('settlement-pager').getByRole('button', { name: 'Next page' }).click();
    await page.getByTestId('settlement-tab-approved').click();
    await expect(page.getByTestId('settlement-table').locator('tbody tr')).toHaveCount(1);
    await page.getByTestId('settlement-tab-draft').click();
    await expect(page.getByTestId('settlement-pager')).toContainText('1–25 of 30');
  });

  test('status tabs are still tabs, at least 36px tall, and a row still opens its statement', async ({ page }) => {
    const tab = page.getByTestId('settlement-tab-draft');
    await expect(tab).toHaveAttribute('role', 'tab');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(36);
    await page.getByTestId('settlement-row-st-1').click();
    await expect(page).toHaveURL(/statement=st-1/);
  });
});

test.describe('trainer settlements list', () => {
  test('search by trainer name and paging', async ({ page }) => {
    await asAdmin(page);
    const statements = Array.from({ length: 27 }, (_, i) => ({
      id: `ts-${i + 1}`, kind: 'trainer', status: 'draft', periodStartDate: '2026-11-16', periodEndDate: '2026-11-22',
      trainer: { id: `tr-${i + 1}`, displayName: i === 3 ? 'Neema Coach' : `Sample Trainer ${i + 1}` }, sessionCount: 1, grossTzs: 20000, commissionTzs: 3000, finalNetTzs: 17000,
    }));
    await page.route(`${API}/**`, route => {
      const url = new URL(route.request().url());
      if (/settlements/.test(url.pathname) && route.request().method() === 'GET') return route.fulfill({ json: { statements } });
      return route.fulfill({ json: [] });
    });
    await page.goto('/admin/trainer-settlements');
    const table = page.getByTestId('trainer-settlement-table');
    await expect(table.locator('tbody tr')).toHaveCount(25);
    await expect(page.getByTestId('trainer-settlement-pager')).toContainText('1–25 of 27');
    await page.getByTestId('trainer-settlement-search').fill('neema');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('trainer-settlement-total')).toHaveText('TSh 17,000');
    await page.getByTestId('trainer-settlement-search').fill('zzz');
    await expect(page.getByTestId('trainer-settlement-no-match')).toBeVisible();
  });
});

test.describe('B2B billing', () => {
  let mock: B2BMock;
  const org = (i: number) => ({ organizationId: `org-x${i}`, name: `Sample Org ${String(i).padStart(2, '0')}`, status: 'active', invoicedTzs: 1000, creditNotesTzs: 0, collectedTzs: 0, outstandingTzs: 1000, overdueTzs: 0, creditTzs: 0, aging: AGING });

  test('sections have headings and jump links; organisations come before collections', async ({ page }) => {
    mock = await setupB2B(page, ADMIN);
    await page.goto('/admin/b2b-billing');
    await expect(page.getByTestId('billing-organizations')).toBeVisible();
    for (const name of ['Totals', 'Organisations', 'Overdue by age']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByTestId('billing-jump').getByRole('link')).toHaveText(['Totals', 'Organisations', 'Overdue by age', 'Collections', 'Month']);
    const orgsY = (await page.getByTestId('billing-organizations').boundingBox())!.y;
    const collectionsY = (await page.getByTestId('collections').boundingBox())!.y;
    expect(orgsY).toBeLessThan(collectionsY);
    // Each jump link points at something on the page.
    for (const href of await page.getByTestId('billing-jump').getByRole('link').evaluateAll(as => as.map(a => a.getAttribute('href')!))) {
      await expect(page.locator(href)).toHaveCount(1);
    }
  });

  test('organisations: search and 25 a page', async ({ page }) => {
    mock = await setupB2B(page, ADMIN, [['GET', /^\/admin\/b2b\/billing$/, () => ({ ...BILLING_DASH, organizations: [...BILLING_DASH.organizations, ...Array.from({ length: 29 }, (_, i) => org(i + 1))] })]]);
    await page.goto('/admin/b2b-billing');
    const table = page.getByTestId('billing-organizations');
    await expect(table.locator('tbody tr')).toHaveCount(25);
    await expect(page.getByTestId('billing-org-pager')).toContainText('1–25 of 30');
    await page.getByTestId('billing-org-search').fill('safari');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await page.getByTestId('billing-org-search').fill('zzz');
    await expect(page.getByTestId('billing-org-no-match')).toContainText('No organisations match your search.');
  });

  test('End agreement asks in the portal dialog: Keep sends nothing, End sends the same request as before', async ({ page }) => {
    mock = await setupB2B(page, ADMIN, [
      ['GET', /^\/admin\/b2b\/organizations\/([^/]+)\/agreements$/, () => {
        const a = { id: 'agr-1', organizationId: 'org-1', reference: 'AGR-0001', contractReference: null, status: 'active', effectiveFrom: '2026-01-01', effectiveTo: null, prepaidTermsDays: 0, usageTermsDays: 14, platformFeeTzs: 0, vatRateBps: null, passRates: {}, createdBy: 'admin-2', updatedAt: '2026-10-18T08:00:00.000Z' };
        return { agreements: [a], inForce: a };
      }],
    ]);
    let nativeDialogs = 0;
    page.on('dialog', d => { nativeDialogs += 1; void d.dismiss(); });
    await page.goto('/admin/b2b-billing');
    await page.getByTestId('billing-organizations').getByRole('button', { name: 'Safari Cover' }).click();
    await page.getByRole('button', { name: 'Agreement and account' }).click();

    await page.getByTestId('agreement-end-agr-1').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('End this agreement today?');
    await expect(dialog).toContainText('Invoices already issued keep its terms.');
    await dialog.getByRole('button', { name: 'Keep agreement' }).click();
    await expect(dialog).toHaveCount(0);
    expect(mock.writes(/agreements\/agr-1\/end$/)).toHaveLength(0);

    await page.getByTestId('agreement-end-agr-1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'End agreement' }).click();
    await expect.poll(() => mock.writes(/agreements\/agr-1\/end$/).length).toBe(1);
    expect(nativeDialogs).toBe(0);
  });
});
