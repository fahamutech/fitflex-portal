import { expect, test, type Page, type Route } from '@playwright/test';

// Vendor workspace (flag NEXT_PUBLIC_VENDOR_WORKSPACE): Customer enquiries, Staff, product row actions.
// Mocked API; run with playwright.vendor-workspace.config.ts (VENDOR_WORKSPACE_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.VENDOR_WORKSPACE_FLAG ?? 'true') === 'true';

const ALL = ['products', 'orders', 'customers', 'reports', 'payments', 'staff'];
const VENDOR = { id: 'usr_vendor', userType: 'vendor', displayName: 'Rehema' };
const STAFF = { id: 'usr_staff', userType: 'vendor_staff', vendorId: 'usr_vendor', displayName: 'Juma' };

type Seen = { method: string; path: string; search: string; body: any };
type State = { enquiries: any[]; staff: any[]; products: any[]; profile: any };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAr7cBXkAAAAASUVORK5CYII=', 'base64');
const STORED_PROFILE = {
  vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', logo: '/storage/cid1/logo.webp', banner: '/storage/cid1/banner.webp', description: 'Supplements and kit.', businessCategory: 'Supplements & nutrition',
  contactNumber: '+255712000111', email: '', address: 'Mikocheni B, Dar es Salaam', businessHours: { summary: 'Mon to Sat 9:00 to 18:00' }, settlementAccount: { account: 'TEST-ACCOUNT-001' },
  productCategories: ['supplements_nutrition'], status: 'published',
};
const AREAS = [
  { id: 'tz', level: 'country', name: 'Tanzania', parentId: null }, { id: 'reg_dar', level: 'region', name: 'Dar es Salaam', parentId: 'tz' },
  { id: 'city_kin', level: 'city', name: 'Kinondoni', parentId: 'reg_dar' }, { id: 'city_ila', level: 'city', name: 'Ilala', parentId: 'reg_dar' },
];

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { permissions?: string[]; userType?: string; profile?: any; shopAreas?: boolean; tools?: Record<string, unknown>; products?: any[]; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined } = {}) {
  const seen: Seen[] = [];
  const state: State = {
    enquiries: [
      { id: 'enq_1', buyerId: 'usr_b1', vendorId: 'usr_vendor', productId: 'prd_1', subject: 'Is the whey vanilla in stock?', status: 'open', updatedAt: '2026-11-30T09:00:00.000Z', messages: [{ senderRole: 'customer', message: 'Do you have the 1kg vanilla?', at: '2026-11-30T09:00:00.000Z' }] },
      { id: 'enq_2', buyerId: 'usr_b2', vendorId: 'usr_vendor', productId: null, subject: null, status: 'resolved', updatedAt: '2026-11-20T09:00:00.000Z', messages: [{ senderRole: 'customer', message: 'Delivery to Mbezi?', at: '2026-11-20T08:00:00.000Z' }, { senderRole: 'vendor', message: 'Yes, next day.', at: '2026-11-20T09:00:00.000Z' }] },
    ],
    staff: [{ id: 'stf_1', displayName: 'Juma Desk', email: 'juma@example.com', phone: '+255712000009', vendorRole: 'orders_manager', vendorPermissions: ['orders'], accountStatus: 'active', createdAt: '2026-10-01T00:00:00.000Z' }],
    profile: opts.profile ?? {},
    products: opts.products ?? [{ id: 'prd_1', vendorId: 'usr_vendor', name: 'Whey Protein', category: 'supplements_nutrition', priceTzs: 85000, stock: 10, status: 'active', approvalStatus: 'approved', images: [], variants: [] }],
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
    if (path === '/vendor/me') return route.fulfill({ json: { vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', userType: opts.userType ?? 'vendor', vendorRole: null, permissions: opts.permissions ?? ALL, approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true, stockLedger: false, customers: true, ...(opts.shopAreas ? { merch: { shopAreas: true } } : {}), ...(opts.tools ?? {}) } } });
    if (path === '/shop/categories') return route.fulfill({ json: { categories: [{ key: 'supplements_nutrition', en: 'Supplements & nutrition', sw: 'Virutubisho' }, { key: 'equipment', en: 'Equipment', sw: 'Vifaa' }] } });
    if (path === '/shop/areas') return route.fulfill({ json: { areas: AREAS } });
    if (path === '/vendor/profile' && method === 'GET') return route.fulfill({ json: state.profile });
    if (path === '/vendor/profile' && method === 'PUT') { const { publish, ...fields } = body; state.profile = { ...state.profile, ...fields, status: publish ? 'published' : state.profile.status || 'draft' }; return route.fulfill({ json: state.profile }); }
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
    if (path === '/vendor/tax-rates') return route.fulfill({ json: { codes: [{ code: 'A', nameEn: 'Standard rate', ratePct: 18 }, { code: 'E', nameEn: 'Exempt', exempt: true, ratePct: null }] } });
    if (path === '/vendor/products' && method === 'POST') { await new Promise(r => setTimeout(r, 300)); const row = { id: `prd_${state.products.length + 1}`, vendorId: 'usr_vendor', status: 'active', approvalStatus: 'pending', ...body }; state.products = [...state.products, row]; return route.fulfill({ status: 201, json: row }); }
    const put = method === 'PUT' && path.match(/^\/vendor\/products\/(prd_\w+)$/);
    if (put && put[1] !== 'prd_1') { const i = state.products.findIndex(p => p.id === put[1]); state.products[i] = { ...state.products[i], ...body }; return route.fulfill({ json: state.products[i] }); }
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

  test('the owner fills in an empty shop profile and publishes it', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/profile/');
    await expect(page.getByTestId('profile-status')).toContainText('Not published yet');
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-save-error')).toContainText('Some details are missing');
    await expect(page.getByTestId('profile-logo')).toContainText('needed to publish');
    expect(api.calls('PUT', '/vendor/profile')).toHaveLength(0);

    await page.getByTestId('profile-logo-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByTestId('profile-logo')).toContainText('could not be read as a photo');
    await page.getByTestId('profile-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('profile-logo-img')).toBeVisible();
    await page.getByTestId('profile-banner-file').setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('profile-banner-img')).toBeVisible();
    await page.getByTestId('profile-businessName').fill('Dar Fitness Gear');
    await page.getByTestId('profile-contactNumber').fill('+255712000111');
    await page.getByTestId('profile-description').fill('Supplements and kit.');
    await page.getByTestId('profile-address').fill('Mikocheni B, Dar es Salaam');
    await page.getByTestId('profile-hours').fill('Mon to Sat 9:00 to 18:00');
    await page.getByTestId('profile-category-equipment').check();
    await page.getByTestId('profile-payout').fill('TEST-ACCOUNT-001');
    await page.getByTestId('profile-save').dblclick();
    await expect(page.getByTestId('profile-notice')).toContainText('saved and published');
    await expect(page.getByTestId('profile-status')).toContainText('Published');
    const sent = api.calls('PUT', '/vendor/profile');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({
      businessName: 'Dar Fitness Gear', description: 'Supplements and kit.', contactNumber: '+255712000111', email: '', address: 'Mikocheni B, Dar es Salaam',
      businessHours: { summary: 'Mon to Sat 9:00 to 18:00' }, businessCategory: 'Equipment', productCategories: ['equipment'], settlementAccount: { account: 'TEST-ACCOUNT-001' }, publish: true,
    });
    expect(sent[0].body.logo).toMatch(/^data:image\/jpeg;base64,/);
    expect(sent[0].body.banner).toMatch(/^data:image\/jpeg;base64,/);
    expect('cityId' in sent[0].body).toBe(false); // shop areas are off: nothing about places is sent
  });

  test('editing one detail leaves the stored photos and payout account alone', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { profile: STORED_PROFILE });
    await page.goto('/vendor/profile/');
    await expect(page.getByTestId('profile-logo-img')).toHaveAttribute('src', /\/storage\/cid1\/logo\.webp$/);
    await expect(page.getByTestId('profile-payout')).toHaveValue('TEST-ACCOUNT-001');
    await expect(page.getByTestId('profile-category-supplements_nutrition')).toBeChecked();
    await page.getByTestId('profile-address').fill('Masaki, Dar es Salaam');
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-notice')).toContainText('saved and published');
    const body = api.calls('PUT', '/vendor/profile')[0].body;
    expect(body.address).toBe('Masaki, Dar es Salaam');
    for (const key of ['logo', 'banner', 'settlementAccount']) expect(key in body).toBe(false);
    expect(body.businessCategory).toBe('Supplements & nutrition');
  });

  test('with shop areas on, "Based in" is needed and the places are sent', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { profile: STORED_PROFILE, shopAreas: true });
    await page.goto('/vendor/profile/');
    await expect(page.getByTestId('profile-based-in')).toBeVisible();
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-save-error')).toContainText('Some details are missing');
    expect(api.calls('PUT', '/vendor/profile')).toHaveLength(0);
    await page.getByTestId('profile-based-in').getByText('Kinondoni').click();
    await page.getByTestId('profile-delivers-to').getByText('Ilala').click();
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-notice')).toContainText('saved and published');
    expect(api.calls('PUT', '/vendor/profile')[0].body).toMatchObject({ cityId: 'city_kin', regionId: 'reg_dar', deliveryAreaIds: ['city_ila'] });
  });

  test('a server refusal names what is missing; no answer is not resent', async ({ page }) => {
    await signIn(page, VENDOR);
    let mode: 'refuse' | 'drop' = 'refuse';
    const api = await mockApi(page, { profile: STORED_PROFILE, override: (s, route) => {
      if (s.method !== 'PUT' || s.path !== '/vendor/profile') return undefined;
      return mode === 'refuse' ? route.fulfill({ status: 400, json: { error: 'mandatory_profile_fields_missing', missing: ['businessHours'] } }) : route.abort('connectionreset');
    } });
    await page.goto('/vendor/profile/');
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-save-error')).toContainText('Some details are missing: businessHours');
    mode = 'drop';
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-notice')).toContainText('could not confirm the profile was saved');
    expect(api.calls('PUT', '/vendor/profile')).toHaveLength(2);
    expect(api.calls('GET', '/vendor/profile').length).toBeGreaterThanOrEqual(2); // read again after the lost answer
  });

  test('staff read the shop profile but cannot change it, and do not see the payout account', async ({ page }) => {
    await signIn(page, STAFF);
    const { settlementAccount: _hidden, ...withoutMoney } = STORED_PROFILE;
    const api = await mockApi(page, { permissions: ['orders'], userType: 'vendor_staff', profile: withoutMoney });
    await page.goto('/vendor/profile/');
    await expect(page.getByTestId('profile-read-only')).toBeVisible();
    await expect(page.getByTestId('profile-businessName')).toHaveValue('Dar Fitness Gear');
    await expect(page.getByTestId('profile-businessName')).not.toBeEditable();
    await expect(page.getByTestId('profile-payout-hidden')).toBeVisible();
    for (const id of ['profile-save', 'profile-logo-pick', 'profile-payout']) await expect(page.getByTestId(id)).toHaveCount(0);
    expect(api.calls('PUT', '/vendor/profile')).toHaveLength(0);
  });

  test('adding a product: problems are marked, then it is saved once and the form turns into an edit', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { products: [] });
    await page.goto('/vendor/products/');
    await page.getByTestId('product-add').click();
    await expect(page.getByTestId('pf-title')).toHaveText('Add a product');
    await page.getByTestId('pf-price').fill('85000');
    await page.getByTestId('pf-discount').fill('90000');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-error')).toContainText('Fix the marked fields first.');
    await expect(page.getByTestId('pf-form')).toContainText('Enter a name.');
    await expect(page.getByTestId('pf-form')).toContainText('must be lower than the price');
    expect(api.calls('POST', '/vendor/products')).toHaveLength(0);

    await page.getByTestId('pf-name').fill('Whey Protein 1kg');
    await page.getByTestId('pf-description').fill('Vanilla and chocolate.');
    await page.getByTestId('pf-category').selectOption('supplements_nutrition');
    await page.getByTestId('pf-discount').fill('80000');
    await page.getByTestId('pf-stock').fill('20');
    await page.getByTestId('pf-variant-names').fill('Vanilla, Chocolate ,');
    await page.getByTestId('pf-photo-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(page.getByTestId('pf-photo-error')).toContainText('could not be read as a photo');
    await page.getByTestId('pf-photo-file').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('pf-photo-0')).toBeVisible();
    await page.getByTestId('pf-photo-file').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('pf-photo-1')).toBeVisible();
    await expect(page.getByTestId('pf-photo-add')).toHaveCount(0); // two photos, as in the app
    await page.getByTestId('pf-save').dblclick();
    await expect(page.getByTestId('pf-notice')).toContainText('Whey Protein 1kg was added');
    const sent = api.calls('POST', '/vendor/products');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({
      name: 'Whey Protein 1kg', description: 'Vanilla and chocolate.', category: 'supplements_nutrition', brand: '', sku: '', priceTzs: 85000, discountPriceTzs: 80000,
      weightKg: null, visibility: 'visible', stock: 20, variants: [{ name: 'Vanilla' }, { name: 'Chocolate' }],
    });
    expect(sent[0].body.images).toHaveLength(2);
    expect(sent[0].body.images[0]).toMatch(/^data:image\/jpeg;base64,/);
    for (const key of ['stockSeen', 'costTzs', 'reorderLevel', 'vatCode', 'targetGender', 'barcodes']) expect(key in sent[0].body).toBe(false);

    await expect(page).toHaveURL(/id=prd_1/);
    await expect(page.getByTestId('pf-title')).toHaveText('Edit product');
    await page.getByTestId('pf-brand').fill('MyoFuel');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-notice')).toContainText('was saved');
    expect(api.calls('POST', '/vendor/products')).toHaveLength(1); // never a second product
  });

  test('editing without the stock ledger: stock travels only when changed, with the count the form loaded', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { products: [{ id: 'prd_9', vendorId: 'usr_vendor', name: 'Yoga Mat', category: 'old free text', priceTzs: 40000, stock: 7, status: 'active', approvalStatus: 'approved', images: ['/storage/c1/mat.webp'], variants: [{ name: 'Blue' }] }] });
    await page.goto('/vendor/products/');
    await page.getByTestId('edit-prd_9').locator('visible=true').first().click();
    await expect(page.getByTestId('pf-name')).toHaveValue('Yoga Mat');
    await expect(page.getByTestId('pf-photo-0')).toHaveAttribute('src', /\/storage\/c1\/mat\.webp$/);
    await expect(page.getByTestId('pf-category')).toContainText('Keep "old free text"');
    await page.getByTestId('pf-name').fill('Yoga Mat 6mm');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-notice')).toContainText('Yoga Mat 6mm was saved');
    const first = api.calls('PUT', '/vendor/products/prd_9')[0].body;
    expect(first).toMatchObject({ name: 'Yoga Mat 6mm', priceTzs: 40000, discountPriceTzs: null, images: ['/storage/c1/mat.webp'], variants: [{ name: 'Blue' }] });
    for (const key of ['stock', 'stockSeen', 'category']) expect(key in first).toBe(false);

    await page.getByTestId('pf-stock').fill('5');
    await page.getByTestId('pf-save').click();
    await expect.poll(() => api.calls('PUT', '/vendor/products/prd_9').length).toBe(2);
    expect(api.calls('PUT', '/vendor/products/prd_9')[1].body).toMatchObject({ stock: 5, stockSeen: 7 });
  });

  test('with the stock ledger: variations carry their own starting stock, cost and reorder level', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { products: [], tools: { stockLedger: true, canSeeCost: true, vat: true, merch: { productTargets: true } } });
    await page.goto('/vendor/products/edit/');
    await page.getByTestId('pf-name').fill('Resistance Band');
    await page.getByTestId('pf-price').fill('15000');
    await page.getByTestId('pf-cost').fill('9000');
    await page.getByTestId('pf-reorder').fill('4');
    await page.getByTestId('pf-variant-add').click();
    await page.getByTestId('pf-variant-add').click();
    await expect(page.getByTestId('pf-stock-by-variant')).toBeVisible();
    await page.getByTestId('pf-variant-name-0').fill('Light');
    await page.getByTestId('pf-variant-stock-0').fill('6');
    await page.getByTestId('pf-variant-name-1').fill('light');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-variant-error-1')).toContainText('same name');
    expect(api.calls('POST', '/vendor/products')).toHaveLength(0);
    await page.getByTestId('pf-variant-name-1').fill('Heavy');
    await page.getByTestId('pf-variant-stock-1').fill('4');
    await page.getByTestId('pf-variant-cost-1').fill('11000');
    await page.getByTestId('pf-vat').selectOption('E');
    await page.getByTestId('pf-gender').selectOption('women');
    await page.getByTestId('pf-age-30_44').check();
    await page.getByTestId('pf-age-18_29').check();
    await page.getByTestId('pf-visible').uncheck();
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-notice')).toContainText('Resistance Band was added');
    expect(api.calls('POST', '/vendor/products')[0].body).toMatchObject({
      name: 'Resistance Band', priceTzs: 15000, stock: 10, costTzs: 9000, reorderLevel: 4, visibility: 'hidden', vatCode: 'E', targetGender: 'women', targetAgeBands: ['18_29', '30_44'],
      variants: [{ name: 'Light', stock: 6, costTzs: null, reorderLevel: null }, { name: 'Heavy', stock: 4, costTzs: 11000, reorderLevel: null }],
    });
  });

  test('with the stock ledger an edit never sends stock, and a variation holding stock cannot be renamed or removed', async ({ page }) => {
    await signIn(page, VENDOR);
    let refuse = true;
    const api = await mockApi(page, {
      tools: { stockLedger: true },
      products: [{ id: 'prd_5', vendorId: 'usr_vendor', name: 'Shaker', priceTzs: 12000, stock: 9, status: 'active', approvalStatus: 'approved', images: [], reorderLevel: 3, variants: [{ name: 'Black', stock: 9 }, { name: 'Clear', stock: 0 }] }],
      override: (s, route) => (refuse && s.method === 'PUT' && s.path === '/vendor/products/prd_5' ? route.fulfill({ status: 409, json: { error: 'variant_has_reservations', variant: 'Clear' } }) : undefined),
    });
    await page.goto('/vendor/products/edit/?id=prd_5');
    await expect(page.getByTestId('pf-stock-readonly')).toContainText('9');
    await expect(page.getByTestId('pf-stock')).toHaveCount(0);
    await expect(page.getByTestId('pf-cost')).toHaveCount(0); // not allowed to see cost
    await page.getByTestId('pf-variant-remove-0').click();
    await expect(page.getByTestId('pf-variant-error-0')).toContainText('still has stock');
    await expect(page.getByTestId('pf-variant-name-0')).toHaveValue('Black');
    await page.getByTestId('pf-variant-name-0').fill('Matte black');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-variant-error-0')).toContainText('cannot be renamed');
    expect(api.calls('PUT', '/vendor/products/prd_5')).toHaveLength(0);
    await page.getByTestId('pf-variant-name-0').fill('Black');

    await page.getByTestId('pf-variant-remove-1').click();
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-error')).toContainText('The variation Clear is in orders that are not finished yet');
    refuse = false;
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-notice')).toContainText('Shaker was saved');
    const body = api.calls('PUT', '/vendor/products/prd_5')[1].body;
    expect(body.variants).toEqual([{ name: 'Black', reorderLevel: null }]);
    for (const key of ['stock', 'stockSeen', 'costTzs']) expect(key in body).toBe(false);
    expect(body.reorderLevel).toBe(3);
  });

  test('a price locked by a flash sale is shown but not sent', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { products: [{ id: 'prd_7', vendorId: 'usr_vendor', name: 'Creatine', priceTzs: 60000, discountPriceTzs: 55000, stock: 3, status: 'active', approvalStatus: 'approved', images: [], variants: [], priceLock: { saleId: 'sale_1', startsAt: '2026-12-01T00:00:00.000Z', endsAt: '2026-12-10T00:00:00.000Z' } }] });
    await page.goto('/vendor/products/edit/?id=prd_7');
    await expect(page.getByTestId('pf-locked')).toBeVisible();
    await expect(page.getByTestId('pf-price')).not.toBeEditable();
    await page.getByTestId('pf-sku').fill('CRE-300');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-notice')).toContainText('Creatine was saved');
    const body = api.calls('PUT', '/vendor/products/prd_7')[0].body;
    expect(body.sku).toBe('CRE-300');
    for (const key of ['priceTzs', 'discountPriceTzs']) expect(key in body).toBe(false);
  });

  test('a new product with no answer is not sent again; an unknown product says so', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { products: [], override: (s, route) => (s.method === 'POST' && s.path === '/vendor/products' ? route.abort('connectionreset') : undefined) });
    await page.goto('/vendor/products/edit/');
    await page.getByTestId('pf-name').fill('Foam Roller');
    await page.getByTestId('pf-price').fill('25000');
    await page.getByTestId('pf-save').click();
    await expect(page.getByTestId('pf-notice')).toContainText('could not confirm the product was saved');
    expect(api.calls('POST', '/vendor/products')).toHaveLength(1);
    await expect(page.getByTestId('pf-name')).toHaveValue('Foam Roller'); // nothing typed is lost

    await page.goto('/vendor/products/edit/?id=prd_nope');
    await expect(page.getByTestId('pf-missing')).toBeVisible();
  });

  test('staff without the products permission cannot open the product form', async ({ page }) => {
    await signIn(page, STAFF);
    const api = await mockApi(page, { permissions: ['orders'], userType: 'vendor_staff' });
    await page.goto('/vendor/products/edit/?id=prd_1');
    await expect(page.locator('a[href^="/vendor/orders"]').first()).toBeAttached();
    await expect(page.getByTestId('pf-form')).toHaveCount(0);
    expect(api.calls('GET', '/vendor/products')).toHaveLength(0);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_VENDOR_WORKSPACE=false');

  test('the vendor area is as before: no links, no row actions, no requests', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/products/');
    await expect(page.getByText('Whey Protein').locator('visible=true').first()).toBeVisible();
    for (const id of ['pause-prd_1', 'duplicate-prd_1', 'delete-prd_1', 'edit-prd_1', 'product-add']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByText('To add or edit a product, use the FitFlex app.')).toBeVisible();
    await expect(page.locator('a[href^="/vendor/enquiries"], a[href^="/vendor/staff"]')).toHaveCount(0);
    await expect(page.getByTestId('vendor-staff-in-app').first()).toBeAttached();

    await page.goto('/vendor/enquiries/');
    await expect(page.getByText('Not available here yet')).toBeVisible();
    await page.goto('/vendor/staff/');
    await expect(page.getByText('Not available here yet')).toBeVisible();
    await page.goto('/vendor/profile/');
    await expect(page.getByText('Not available here yet')).toBeVisible();
    await page.goto('/vendor/products/edit/');
    await expect(page.getByText('Not available here yet')).toBeVisible();
    expect(api.seen.filter(s => s.path === '/vendor/enquiries' || s.path === '/vendor/staff' || s.path === '/vendor/profile')).toHaveLength(0);
  });
});
