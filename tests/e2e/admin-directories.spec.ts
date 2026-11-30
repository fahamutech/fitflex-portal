// Phase 2B S6: the six directory pages (members, gyms, owners, trainers, vendors, products).
// A failed list is an error with a retry, never an empty list; loading draws a skeleton; products
// can be searched and paged; long dialog forms have headings. Mock-driven.
import { expect, Page, test } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
type Json = Record<string, unknown>;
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

const PAGES: Array<{ name: string; path: string; list: string; title: string; emptyText: string }> = [
  { name: 'members', path: '/admin/members/', list: '/admin/members', title: 'The member list could not be loaded', emptyText: 'No members found.' },
  { name: 'gyms', path: '/admin/gyms/', list: '/admin/gyms', title: 'The gym list could not be loaded', emptyText: 'No gyms found.' },
  { name: 'owners', path: '/admin/owners/', list: '/admin/gym-owners', title: 'The gym owner list could not be loaded', emptyText: 'No gym owners found.' },
  { name: 'trainers', path: '/admin/trainers/', list: '/admin/trainers', title: 'The trainer list could not be loaded', emptyText: 'No trainers found.' },
  { name: 'vendors', path: '/admin/vendors/', list: '/admin/vendors', title: 'Vendor records could not be loaded.', emptyText: 'No vendors' },
  { name: 'products', path: '/admin/products/', list: '/admin/products', title: 'Product listings could not be loaded.', emptyText: 'No product' },
];

for (const p of PAGES) {
  test(`${p.name}: a failed list shows an error with a retry, not an empty list; retry loads it`, async ({ page }) => {
    let fail = true;
    let listCalls = 0;
    await open(page, (path) => {
      if (path === p.list) { listCalls += 1; return fail ? { status: 500, json: { error: 'boom' } } : { json: [] }; }
      return undefined;
    }, p.path);
    const error = page.getByTestId(`${p.name}-load-error`);
    await expect(error).toContainText(p.title);
    await expect(error).toContainText('Nothing is shown rather than an empty list.');
    await expect(page.getByText('API 500')).toHaveCount(0);
    await expect(page.getByText(p.emptyText)).toHaveCount(0);
    expect(listCalls).toBeGreaterThan(0);
    fail = false;
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(error).toHaveCount(0);
  });
}

test('members: a skeleton shows while the list loads', async ({ page }) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
  await page.route(`${API}/**`, async route => {
    if (new URL(route.request().url()).pathname === '/admin/members') await gate;
    return route.fulfill({ json: [] });
  });
  await page.goto('/admin/members/');
  await expect(page.getByTestId('members-loading')).toBeVisible();
  await expect(page.getByTestId('members-loading')).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(page.getByTestId('members-loading')).toHaveCount(0);
  await expect(page.getByText('No members found.')).toBeVisible();
});

test.describe('products', () => {
  const product = (i: number, over: Json = {}) => ({
    id: `prd-${i}`, vendorId: 'ven-1', name: i === 9 ? 'Whey Protein 1kg' : `Sample Product ${String(i).padStart(2, '0')}`,
    description: '', priceTzs: 10000, stock: 5, status: 'active', images: [], variants: [], ...over,
  });
  const rows = Array.from({ length: 30 }, (_, i) => product(i + 1));

  test.beforeEach(async ({ page }) => {
    await open(page, (path) => {
      if (path === '/admin/products') return { json: rows };
      if (path === '/admin/vendors') return { json: [{ id: 'ven-1', displayName: 'Sample Seller', vendorProfile: { businessName: 'Sample Seller' } }] };
      return undefined;
    }, '/admin/products/');
    await expect(page.getByTestId('products-search')).toBeVisible();
  });

  test('25 listings a page, with a pager', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(25);
    await expect(page.getByTestId('products-pager')).toContainText('1–25 of 30');
    await page.getByTestId('products-pager').getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(5);
    await expect(page.getByTestId('products-pager')).toContainText('26–30 of 30');
  });

  test('search by name narrows the listings; no match says so', async ({ page }) => {
    await page.getByTestId('products-search').fill('whey');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Whey Protein 1kg']);
    await expect(page.getByTestId('products-pager')).toHaveCount(0);
    await page.getByTestId('products-search').fill('zzz');
    await expect(page.getByTestId('products-no-match')).toContainText('No listings match your search.');
  });
});

test.describe('dialog forms have headings', () => {
  test('gym form: five groups, fields unchanged', async ({ page }) => {
    await open(page, () => undefined, '/admin/gyms/');
    await page.getByRole('button', { name: 'Create gym' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(['Basics', 'Listing', 'Prices and commission', 'People', 'Map and photos']);
    for (const label of ['Name', 'Location', 'Status', 'Rate per day (TSh)', 'Commission %']) await expect(dialog.getByText(label, { exact: true }).first()).toBeVisible();
  });

  test('trainer form: four groups', async ({ page }) => {
    await open(page, () => undefined, '/admin/trainers/');
    await page.getByRole('button', { name: /Add trainer|New trainer|Create trainer/ }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { level: 3 })).toHaveText(['Profile', 'Skills and price', 'Gyms and availability', 'Status and listing']);
  });
});
