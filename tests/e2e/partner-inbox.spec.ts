import { expect, test, type Page, type Route } from '@playwright/test';

// A partner's notification inbox (/owner/notifications, /vendor/notifications; flag NEXT_PUBLIC_PARTNER_INBOX).
// Mocked API; run with playwright.partner-inbox.config.ts (PARTNER_INBOX_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.PARTNER_INBOX_FLAG ?? 'true') === 'true';

const VENDOR = { id: 'usr_vendor', userType: 'vendor', displayName: 'Rehema' };
const OWNER = { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1', email: 'owner@example.com' };
const GYM_STAFF = { id: 'staff-1', userType: 'gym_staff', gymId: 'gym-1', email: 'desk@example.com', aclPermissions: ['checkins'] };

type Seen = { method: string; path: string; search: string; body: any };
const note = (id: string, type: string, title: string, extra: Record<string, unknown> = {}) => ({ id, type, title, body: `${title} — details.`, data: {}, createdAt: '2026-12-03T08:00:00.000Z', readAt: null, ...extra });

const VENDOR_NOTES = [
  note('n1', 'vendor_new_order', 'New order AB12CD', { data: { orderId: 'ord_1' } }),
  note('n2', 'vendor_low_stock', 'Whey Protein is running low', { data: { productId: 'prd_1', variant: 'Vanilla' } }),
  note('n3', 'vendor_customer_enquiry', 'A customer asked a question', { data: { enquiryId: 'enq_1' } }),
  note('n4', 'vendor_sale_voided', 'A sale was voided', { data: { saleId: '../../admin' }, readAt: '2026-12-02T08:00:00.000Z' }),
  note('n5', 'fitflex_announcement', 'Holiday payout dates', { readAt: '2026-12-01T08:00:00.000Z' }),
];
const GYM_NOTES = [
  note('g1', 'gym_member_joined', 'Amina Said joined your gym', { data: { memberId: 'm-1', gymId: 'gym-1' } }),
  note('g2', 'partner_media_taken_down', 'Your home photo was taken down', { data: { gymId: 'gym-2' } }),
  note('g3', 'gym_payout_paid', 'Your payout was sent', { readAt: '2026-12-01T08:00:00.000Z' }),
];

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { notes: any[]; alerts?: boolean | undefined; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined }) {
  const seen: Seen[] = [];
  const state = { notes: opts.notes.map(n => ({ ...n })), alerts: opts.alerts };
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
    if (path === '/vendor/me') return route.fulfill({ json: { vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', userType: 'vendor', vendorRole: null, permissions: ['products', 'orders', 'customers', 'payments', 'sales'], approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true, stockLedger: true, customers: true, walkInSales: true } } });
    if (path === '/owner/gyms') return route.fulfill({ json: [{ id: 'gym-1', name: 'Mikocheni Fitness' }, { id: 'gym-2', name: 'Masaki Fitness' }] });
    if (path === '/me/notifications' && method === 'GET') return route.fulfill({ json: { notifications: state.notes, unread: state.notes.filter(n => !n.readAt).length } });
    const read = method === 'POST' && path.match(/^\/me\/notifications\/(\w+)\/(read|click)$/);
    if (read) { for (const n of state.notes) if (read[1] === 'all' || n.id === read[1]) n.readAt ??= '2026-12-03T09:00:00.000Z'; return route.fulfill({ json: { ok: true } }); }
    if (path === '/me/communication-preferences' && method === 'GET') return route.fulfill({ json: { preferences: state.alerts === undefined ? {} : { gymCheckinAlerts: state.alerts } } });
    if (path === '/me/communication-preferences' && method === 'PUT') { state.alerts = body.gymCheckinAlerts; return route.fulfill({ json: { preferences: { gymCheckinAlerts: state.alerts } } }); }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, state, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}
const navLink = (page: Page, href: string) => page.locator(`a[href^="${href}"]`).first();

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_INBOX=true');

  test('a vendor reads a notification and follows it to the page it is about', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { notes: VENDOR_NOTES });
    await page.goto('/vendor/notifications/');
    await expect(page.getByTestId('pin-unread')).toHaveText('3 unread');
    await expect(navLink(page, '/vendor/notifications')).toContainText('3');
    await expect(page.getByTestId('pin-row-n1').getByText('New', { exact: true })).toBeVisible();

    await page.getByTestId('pin-open-n1').click();
    await expect(page.getByTestId('pin-unread')).toHaveText('2 unread');
    await expect(page.getByTestId('pin-row-n1').getByText('New', { exact: true })).toHaveCount(0);
    expect(api.calls('POST', '/me/notifications/n1/read')).toHaveLength(1);
    await expect(page.getByTestId('pin-go-n1')).toHaveText('See orders');

    // A message that leads nowhere has no button.
    await page.getByTestId('pin-open-n5').click();
    await expect(page.getByTestId('pin-go-n5')).toHaveCount(0);

    await page.getByTestId('pin-open-n1').click(); // opening n5 closed n1: open it again
    await page.getByTestId('pin-go-n1').click();
    await expect(page).toHaveURL(/\/vendor\/orders\/?$/);
    expect(api.calls('POST', '/me/notifications/n1/click')[0].body).toEqual({ via: 'inbox' });
  });

  test('links carry only safe ids and fall back when an id is not one', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, { notes: VENDOR_NOTES });
    await page.goto('/vendor/notifications/');
    await page.getByTestId('pin-open-n2').click();
    await expect(page.getByTestId('pin-go-n2')).toHaveText('See stock');
    await page.getByTestId('pin-go-n2').click();
    await expect(page).toHaveURL(/\/vendor\/products\/history\/\?id=prd_1&variant=Vanilla$/);

    await page.goto('/vendor/notifications/');
    await page.getByTestId('pin-open-n4').click();
    await page.getByTestId('pin-go-n4').click();
    await expect(page).toHaveURL(/\/vendor\/sales\/?$/); // the unsafe sale id is dropped

    await page.goto('/vendor/notifications/');
    await page.getByTestId('pin-open-n3').click();
    await page.getByTestId('pin-go-n3').click();
    await expect(page).toHaveURL(/\/vendor\/enquiries\/?$/);
  });

  test('mark all as read clears the count, and is put back if the server refuses', async ({ page }) => {
    await signIn(page, VENDOR);
    let refuse = true;
    const api = await mockApi(page, { notes: VENDOR_NOTES, override: (s, route) => (refuse && s.path === '/me/notifications/all/read' ? route.fulfill({ status: 500, json: { error: 'boom' } }) : undefined) });
    await page.goto('/vendor/notifications/');
    await page.getByTestId('pin-mark-all').click();
    await expect(page.getByTestId('pin-unread')).toHaveText('3 unread'); // restored
    refuse = false;
    await page.getByTestId('pin-mark-all').click();
    await expect(page.getByTestId('pin-unread')).toHaveText('All read');
    await expect(page.getByTestId('pin-mark-all')).toHaveCount(0);
    await expect(navLink(page, '/vendor/notifications')).not.toContainText('3');
    expect(api.calls('POST', '/me/notifications/all/read')).toHaveLength(2);
  });

  test('a gym owner follows gym notifications and chooses check-in notifications', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { notes: GYM_NOTES, alerts: undefined });
    await page.goto('/owner/notifications/');
    // No stored choice means on.
    await expect(page.getByTestId('pin-alerts-switch')).toBeChecked();
    await page.getByTestId('pin-alerts-switch').click();
    await expect(page.getByTestId('pin-alerts')).toContainText('You do not get a notification');
    expect(api.calls('PUT', '/me/communication-preferences')[0].body).toEqual({ gymCheckinAlerts: false });

    await page.getByTestId('pin-open-g2').click();
    await expect(page.getByTestId('pin-go-g2')).toHaveText('Open photo and logo');
    await page.getByTestId('pin-go-g2').click();
    await expect(page).toHaveURL(/\/owner\/brand-media\/\?gymId=gym-2$/);

    await page.goto('/owner/notifications/');
    await page.getByTestId('pin-open-g1').click();
    await page.getByTestId('pin-go-g1').click();
    await expect(page).toHaveURL(/\/owner\/members\/\?member=m-1$/);
  });

  test('a choice that cannot be saved is put back and said so', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { notes: [], alerts: true, override: (s, route) => (s.method === 'PUT' && s.path === '/me/communication-preferences' ? route.fulfill({ status: 500, json: { error: 'boom' } }) : undefined) });
    await page.goto('/owner/notifications/');
    await page.getByTestId('pin-alerts-switch').click();
    await expect(page.getByTestId('pin-alerts')).toContainText('could not be saved');
    await expect(page.getByTestId('pin-alerts-switch')).toBeChecked();
    await expect(page.getByText('No notifications yet')).toBeVisible();
  });

  test('gym staff have their own inbox; a failed load can be retried', async ({ page }) => {
    await signIn(page, GYM_STAFF);
    let fail = true;
    await mockApi(page, { notes: GYM_NOTES, alerts: true, override: (s, route) => (fail && s.path === '/me/notifications' && s.search.includes('limit=50') ? route.fulfill({ status: 500, json: { error: 'boom' } }) : undefined) });
    await page.goto('/owner/notifications/');
    await expect(navLink(page, '/owner/notifications')).toBeAttached();
    await expect(page.getByTestId('pin-failed')).toBeVisible();
    fail = false;
    await page.getByTestId('pin-failed').getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('pin-list')).toContainText('Amina Said joined your gym');
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_INBOX=false');

  test('the vendor page says not available; nothing is requested and there is no link', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { notes: VENDOR_NOTES });
    await page.goto('/vendor/notifications/');
    await expect(page.getByText('Notifications are not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/vendor/notifications"]')).toHaveCount(0);
    expect(api.calls('GET', '/me/notifications')).toHaveLength(0);
  });

  test('the gym page is off too', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { notes: GYM_NOTES });
    await page.goto('/owner/notifications/');
    await expect(page.getByText('Notifications are not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/owner/notifications"]')).toHaveCount(0);
    expect(api.seen.filter(s => s.path === '/me/notifications' || s.path === '/me/communication-preferences')).toHaveLength(0);
  });
});
