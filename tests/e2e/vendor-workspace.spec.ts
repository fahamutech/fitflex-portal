import { expect, test, type Page, type Route } from '@playwright/test';

// Vendor workspace (flag NEXT_PUBLIC_VENDOR_WORKSPACE): Customer enquiries, Staff, product row actions.
// Mocked API; run with playwright.vendor-workspace.config.ts (VENDOR_WORKSPACE_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.VENDOR_WORKSPACE_FLAG ?? 'true') === 'true';

const ALL = ['products', 'orders', 'customers', 'reports', 'payments', 'staff'];
const VENDOR = { id: 'usr_vendor', userType: 'vendor', displayName: 'Rehema' };
const STAFF = { id: 'usr_staff', userType: 'vendor_staff', vendorId: 'usr_vendor', displayName: 'Juma' };

type Seen = { method: string; path: string; search: string; body: any };
type State = { enquiries: any[]; staff: any[]; products: any[] };

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { permissions?: string[]; userType?: string; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined } = {}) {
  const seen: Seen[] = [];
  const state: State = {
    enquiries: [
      { id: 'enq_1', buyerId: 'usr_b1', vendorId: 'usr_vendor', productId: 'prd_1', subject: 'Is the whey vanilla in stock?', status: 'open', updatedAt: '2026-11-30T09:00:00.000Z', messages: [{ senderRole: 'customer', message: 'Do you have the 1kg vanilla?', at: '2026-11-30T09:00:00.000Z' }] },
      { id: 'enq_2', buyerId: 'usr_b2', vendorId: 'usr_vendor', productId: null, subject: null, status: 'resolved', updatedAt: '2026-11-20T09:00:00.000Z', messages: [{ senderRole: 'customer', message: 'Delivery to Mbezi?', at: '2026-11-20T08:00:00.000Z' }, { senderRole: 'vendor', message: 'Yes, next day.', at: '2026-11-20T09:00:00.000Z' }] },
    ],
    staff: [{ id: 'stf_1', displayName: 'Juma Desk', email: 'juma@example.com', phone: '+255712000009', vendorRole: 'orders_manager', vendorPermissions: ['orders'], accountStatus: 'active', createdAt: '2026-10-01T00:00:00.000Z' }],
    products: [{ id: 'prd_1', vendorId: 'usr_vendor', name: 'Whey Protein', category: 'supplements_nutrition', priceTzs: 85000, stock: 10, status: 'active', approvalStatus: 'approved', images: [], variants: [] }],
  };
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    const hit: Seen = { method: req.method(), path: url.pathname, search: url.search, body };
    seen.push(hit);
    const custom = opts.override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/vendor/me') return route.fulfill({ json: { vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', userType: opts.userType ?? 'vendor', vendorRole: null, permissions: opts.permissions ?? ALL, approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true, stockLedger: false, customers: true } } });
    if (path === '/shop/categories') return route.fulfill({ json: { categories: [] } });
    if (path === '/vendor/enquiries' && method === 'GET') {
      const q = (url.searchParams.get('search') || '').toLowerCase();
      return route.fulfill({ json: state.enquiries.filter(e => !q || JSON.stringify(e).toLowerCase().includes(q)) });
    }
    const reply = path.match(/^\/vendor\/enquiries\/(\w+)\/reply$/);
    if (reply) {
      await new Promise(r => setTimeout(r, 300));
      const e = state.enquiries.find(x => x.id === reply[1]);
      if (!e) return route.fulfill({ status: 404, json: { error: 'enquiry_not_found' } });
      e.messages = [...e.messages, { senderRole: 'vendor', message: body.message, at: new Date().toISOString() }]; e.status = 'open';
      return route.fulfill({ json: e });
    }
    const resolve = path.match(/^\/vendor\/enquiries\/(\w+)\/resolve$/);
    if (resolve) { const e = state.enquiries.find(x => x.id === resolve[1]); e.status = 'resolved'; return route.fulfill({ json: e }); }
    if (path === '/vendor/staff' && method === 'GET') return route.fulfill({ json: state.staff });
    if (path === '/vendor/staff' && method === 'POST') {
      if (state.staff.some(s => s.email === body.email)) return route.fulfill({ status: 409, json: { error: 'duplicate_staff_email' } });
      const row = { id: `stf_${state.staff.length + 1}`, displayName: body.name, email: body.email, phone: body.phone, vendorRole: body.role, vendorPermissions: body.permissions, accountStatus: 'active', createdAt: new Date().toISOString() };
      state.staff = [...state.staff, row];
      return route.fulfill({ status: 201, json: row });
    }
    const off = path.match(/^\/vendor\/staff\/(\w+)\/disable$/);
    if (off) { const s = state.staff.find(x => x.id === off[1]); s.accountStatus = 'suspended'; return route.fulfill({ json: s }); }
    if (path === '/vendor/products' && method === 'GET') return route.fulfill({ json: state.products });
    if (path === '/vendor/products/prd_1' && method === 'PUT') { state.products[0] = { ...state.products[0], ...body }; return route.fulfill({ json: state.products[0] }); }
    if (path === '/vendor/products/prd_1/duplicate') { await new Promise(r => setTimeout(r, 300)); const copy = { ...state.products[0], id: `prd_${state.products.length + 1}`, name: 'Whey Protein Copy', approvalStatus: 'pending' }; state.products = [...state.products, copy]; return route.fulfill({ status: 201, json: copy }); }
    if (path === '/vendor/products/prd_1' && method === 'DELETE') {
      if (!state.products.some(p => p.id === 'prd_1')) return route.fulfill({ status: 404, json: { error: 'product_not_found' } });
      state.products = state.products.filter(p => p.id !== 'prd_1'); return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, state, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_VENDOR_WORKSPACE=true');

  test('vendor reads an enquiry, replies once and marks it resolved', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/enquiries/');
    await expect(page.getByTestId('enq-list')).toContainText('Is the whey vanilla in stock?');
    await expect(page.getByTestId('enq-list')).toContainText('Customer enquiry'); // no subject
    await page.getByTestId('enq-search').fill('vanilla');
    await expect.poll(() => api.seen.some(s => s.path === '/vendor/enquiries' && s.search.includes('search=vanilla'))).toBe(true);
    await expect(page.getByTestId('enq-open-enq_2')).toHaveCount(0);

    await page.getByTestId('enq-open-enq_1').click();
    await expect(page).toHaveURL(/id=enq_1/);
    await expect(page.getByTestId('enq-messages')).toContainText('Do you have the 1kg vanilla?');
    await page.getByTestId('enq-send').click();
    await expect(page.getByTestId('enq-thread')).toContainText('Write a reply first.');
    await page.getByTestId('enq-reply').fill('Yes, 12 in stock.');
    await page.getByTestId('enq-send').dblclick();
    await expect(page.getByTestId('enq-notice')).toContainText('Reply sent.');
    await expect(page.getByTestId('enq-messages')).toContainText('Yes, 12 in stock.');
    expect(api.calls('POST', '/vendor/enquiries/enq_1/reply')).toHaveLength(1);
    await expect(page.getByTestId('enq-reply')).toHaveValue('');

    await page.getByTestId('enq-resolve').click();
    await expect(page.getByTestId('enq-status')).toContainText('Resolved');
    await expect(page.getByTestId('enq-resolve')).toHaveCount(0);
    await page.reload(); // the open conversation survives a refresh
    await expect(page.getByTestId('enq-subject')).toHaveText('Is the whey vanilla in stock?');
  });

  test('a reply with no answer is not sent again and the vendor is told to check', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { override: (s, route) => (s.path.endsWith('/reply') ? route.abort('connectionreset') : undefined) });
    await page.goto('/vendor/enquiries/?id=enq_1');
    await page.getByTestId('enq-reply').fill('Yes, 12 in stock.');
    await page.getByTestId('enq-send').click();
    await expect(page.getByTestId('enq-notice')).toContainText('could not confirm the reply');
    expect(api.calls('POST', '/vendor/enquiries/enq_1/reply')).toHaveLength(1);
    await expect(page.getByTestId('enq-reply')).toHaveValue('Yes, 12 in stock.'); // nothing typed is lost
  });

  test('a refusal on an enquiry is explained', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, { override: (s, route) => (s.path.endsWith('/reply') ? route.fulfill({ status: 403, json: { error: 'not_your_enquiry' } }) : undefined) });
    await page.goto('/vendor/enquiries/?id=enq_1');
    await page.getByTestId('enq-reply').fill('Hello');
    await page.getByTestId('enq-send').click();
    await expect(page.getByTestId('enq-thread')).toContainText('belongs to another shop');
  });

  test('staff without the customers permission cannot open enquiries', async ({ page }) => {
    await signIn(page, STAFF);
    const api = await mockApi(page, { permissions: ['orders'], userType: 'vendor_staff' });
    await page.goto('/vendor/enquiries/');
    await expect(page.locator('a[href^="/vendor/orders"]').first()).toBeAttached();
    await expect(page.getByTestId('enq-list')).toHaveCount(0);
    await expect(page.locator('a[href^="/vendor/enquiries"]')).toHaveCount(0);
    expect(api.calls('GET', '/vendor/enquiries')).toHaveLength(0);
  });

  test('the owner adds a staff member and turns one off', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/staff/');
    await expect(page.getByTestId('staff-row-stf_1')).toContainText('Juma Desk');
    await expect(page.getByTestId('staff-row-stf_1')).toContainText('Orders manager');
    await expect(page.getByTestId('vendor-staff-in-app')).toHaveCount(0);

    await page.getByTestId('staff-add').click();
    await page.getByTestId('staff-submit').click();
    await expect(page.getByTestId('staff-form')).toContainText('Fill in every field.');
    expect(api.calls('POST', '/vendor/staff')).toHaveLength(0);
    await page.getByTestId('staff-name').fill('Neema Stock');
    await page.getByTestId('staff-email').fill('juma@example.com');
    await page.getByTestId('staff-phone').fill('+255712000010');
    await page.getByTestId('staff-password').fill('start-here-2026');
    await page.getByTestId('staff-perm-orders').check();
    await page.getByTestId('staff-submit').click();
    await expect(page.getByTestId('staff-form')).toContainText('already uses this email');
    await page.getByTestId('staff-email').fill('neema@example.com');
    await page.getByTestId('staff-submit').click();
    await expect(page.getByTestId('staff-notice')).toContainText('Neema Stock was added.');
    await expect(page.getByTestId('staff-list')).toContainText('neema@example.com');
    const sent = api.calls('POST', '/vendor/staff');
    expect(sent[sent.length - 1].body).toEqual({ name: 'Neema Stock', email: 'neema@example.com', phone: '+255712000010', password: 'start-here-2026', role: 'inventory_manager', permissions: ['products', 'orders'] });

    await page.getByTestId('staff-off-stf_1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off', exact: true }).click();
    await expect(page.getByTestId('staff-row-stf_1')).toContainText('Turned off');
    await expect(page.getByTestId('staff-off-stf_1')).toHaveCount(0);
    expect(api.calls('POST', '/vendor/staff/stf_1/disable')).toHaveLength(1);
  });

  test('staff with the staff permission see the list but cannot add or turn off', async ({ page }) => {
    await signIn(page, STAFF);
    await mockApi(page, { permissions: ['staff'], userType: 'vendor_staff' });
    await page.goto('/vendor/staff/');
    await expect(page.getByTestId('staff-row-stf_1')).toContainText('Juma Desk');
    await expect(page.getByTestId('staff-owner-only')).toBeVisible();
    await expect(page.getByTestId('staff-add')).toHaveCount(0);
    await expect(page.getByTestId('staff-off-stf_1')).toHaveCount(0);
  });

  test('pausing, duplicating and deleting a product', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/products/');
    const act = (id: string) => page.getByTestId(id).locator('visible=true').first();
    await expect(act('pause-prd_1')).toBeVisible();

    await act('pause-prd_1').click();
    await expect(page.getByTestId('product-notice')).toContainText('Whey Protein is paused');
    expect(api.calls('PUT', '/vendor/products/prd_1')[0].body).toEqual({ status: 'paused' });
    await expect(act('pause-prd_1')).toHaveText('Put on sale');
    await act('pause-prd_1').click();
    await expect(page.getByTestId('product-notice')).toContainText('back on sale');
    expect(api.calls('PUT', '/vendor/products/prd_1')[1].body).toEqual({ status: 'active' });

    await act('duplicate-prd_1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Duplicate', exact: true }).dblclick();
    await expect(page.getByTestId('product-notice')).toContainText('A copy of Whey Protein was created.');
    expect(api.calls('POST', '/vendor/products/prd_1/duplicate')).toHaveLength(1);
    await expect(page.getByText('Whey Protein Copy').locator('visible=true').first()).toBeVisible();

    await act('delete-prd_1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByTestId('product-notice')).toContainText('Whey Protein was deleted.');
    await expect(page.getByTestId('delete-prd_1')).toHaveCount(0);
    expect(api.calls('DELETE', '/vendor/products/prd_1')).toHaveLength(1);
  });

  test('a product locked by a flash sale says why it cannot be paused', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, { override: (s, route) => (s.method === 'PUT' && s.path === '/vendor/products/prd_1' ? route.fulfill({ status: 409, json: { error: 'sale_conflict' } }) : undefined) });
    await page.goto('/vendor/products/');
    await page.getByTestId('pause-prd_1').locator('visible=true').first().click();
    await expect(page.getByTestId('product-notice')).toContainText('in a flash sale');
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_VENDOR_WORKSPACE=false');

  test('the vendor area is as before: no links, no row actions, no requests', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/products/');
    await expect(page.getByText('Whey Protein').locator('visible=true').first()).toBeVisible();
    for (const id of ['pause-prd_1', 'duplicate-prd_1', 'delete-prd_1']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.locator('a[href^="/vendor/enquiries"], a[href^="/vendor/staff"]')).toHaveCount(0);
    await expect(page.getByTestId('vendor-staff-in-app').first()).toBeAttached();

    await page.goto('/vendor/enquiries/');
    await expect(page.getByText('Not available here yet')).toBeVisible();
    await page.goto('/vendor/staff/');
    await expect(page.getByText('Not available here yet')).toBeVisible();
    expect(api.seen.filter(s => s.path === '/vendor/enquiries' || s.path === '/vendor/staff')).toHaveLength(0);
  });
});
