import { expect, test, type Page, type Route } from '@playwright/test';

// Owner members page (/owner/members, flag NEXT_PUBLIC_OWNER_MEMBERS). Mocked API; run with
// playwright.owner-members.config.ts (OWNER_MEMBERS_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.OWNER_MEMBERS_FLAG ?? 'true') === 'true';

const amina = { id: 'm-1', publicId: 'FM001', displayName: 'Amina Said', phone: '+255712000001', photoUrl: null, memberType: 'direct', tier: 'premium', status: 'active', lastCheckinAt: '2026-11-28T06:30:00.000Z', startDate: '2026-11-01T00:00:00.000Z', expiresAt: '2026-12-01T00:00:00.000Z', daysLeft: 1 };
const juma = { id: 'm-2', publicId: 'FM002', displayName: 'Juma Ali', phone: '+255712000002', photoUrl: null, memberType: 'fitflex', tier: null, status: 'active', lastCheckinAt: null, startDate: null, expiresAt: null, daysLeft: null };

type Seen = { method: string; path: string; search: string; body: any };
type State = { planStatus: string; tier: string; name: string; expiresAt: string; payments: any[]; checkedIn: boolean; staff: any[]; trainers: any[] };

function detail(s: State) {
  return {
    id: 'm-1', publicId: 'FM001', displayName: s.name, email: 'amina@example.com', phone: '+255712000001', photoUrl: null,
    memberType: 'direct', status: s.planStatus === 'suspended' ? 'suspended' : s.checkedIn ? 'checked_in' : 'active', accountStatus: 'active', joinedAt: '2026-01-10T00:00:00.000Z',
    checkInSummary: { visits: s.checkedIn ? 5 : 4, lastCheckinAt: '2026-11-28T06:30:00.000Z', streakDays: 2 },
    plan: { tier: s.tier, startDate: '2026-11-01T00:00:00.000Z', expiresAt: s.expiresAt, daysLeft: 1, status: s.planStatus },
    recentCheckins: [], paymentHistory: s.payments,
  };
}

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => {
    localStorage.setItem('token', 'owner-e2e-token');
    localStorage.setItem('user', JSON.stringify(u));
  }, user);
}
const OWNER = { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1', email: 'owner@example.com' };

/** Mocks the API. `override` answers first; returning undefined falls through to the defaults. */
async function mockApi(page: Page, opts: { gyms?: any[]; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined } = {}) {
  const seen: Seen[] = [];
  const state: State = { planStatus: 'active', tier: 'premium', name: 'Amina Said', expiresAt: '2026-12-01T00:00:00.000Z', payments: [{ id: 'pay-1', amountTzs: 180000, tier: 'premium', status: 'approved', requestedAt: '2026-11-01T08:00:00.000Z' }], checkedIn: false, staff: [{ id: 'st-1', displayName: 'Neema Desk', email: 'neema@example.com', accountStatus: 'active', gymIds: ['gym-1'], aclPermissions: ['members', 'checkins'] }], trainers: [{ id: 'tr-1', displayName: 'Coach Baraka', verified: true }] };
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
    if (path === '/owner/gyms') return route.fulfill({ json: opts.gyms ?? [{ id: 'gym-1', name: 'Mikocheni Fitness' }] });
    if (path === '/owner/members' && method === 'GET') {
      const q = url.searchParams;
      let members = [{ ...amina, displayName: state.name }, juma];
      if (q.get('memberType')) members = members.filter(m => m.memberType === q.get('memberType'));
      if (q.get('search')) members = members.filter(m => m.displayName.toLowerCase().includes(q.get('search')!.toLowerCase()));
      return route.fulfill({ json: { members, stats: { totalMembers: 2, activeToday: state.checkedIn ? 1 : 0, expiringSoon: 1 } } });
    }
    if (path === '/owner/members/m-1' && method === 'GET') return route.fulfill({ json: detail(state) });
    if (path === '/owner/members/m-1' && method === 'PATCH') { state.name = body.displayName; state.tier = body.tier || state.tier; return route.fulfill({ json: { member: { id: 'm-1', displayName: state.name, phone: body.phone ?? null } } }); }
    if (path === '/owner/members/m-2' && method === 'GET') return route.fulfill({ json: { ...detail(state), id: 'm-2', publicId: 'FM002', displayName: 'Juma Ali', memberType: 'fitflex', plan: null, paymentHistory: [] } });
    if (path === '/owner/members/m-1/checkins') return route.fulfill({ json: { items: [{ id: 'ci-1', timestamp: '2026-11-28T06:30:00.000Z', gymId: 'gym-1', gymName: 'Mikocheni Fitness' }], total: 1, nextCursor: null } });
    if (path === '/owner/members/m-2/checkins') return route.fulfill({ json: { items: [], total: 0, nextCursor: null } });
    if (path === '/owner/members/m-1/checkin-summary') return route.fulfill({ json: { period: url.searchParams.get('period'), visits: 31, lastCheckinAt: '2026-11-28T06:30:00.000Z', streakDays: 2 } });
    if (path === '/owner/members/m-1/checkin') { const again = state.checkedIn; state.checkedIn = true; return route.fulfill({ json: { ok: true, checkin: { id: 'ci-2', timestamp: new Date().toISOString(), gymId: body?.gymId ?? 'gym-1', gymName: 'Mikocheni Fitness' }, ...(again ? { idempotent: true } : {}) } }); }
    if (path === '/owner/members/m-1/renew') {
      await new Promise(r => setTimeout(r, 400)); // long enough for an impatient second click
      state.expiresAt = `${body.endDate}T00:00:00.000Z`; state.tier = body.tier;
      if (body.paidAmount) state.payments = [{ id: `pay-${state.payments.length + 1}`, amountTzs: body.paidAmount, tier: body.tier, status: 'approved', requestedAt: new Date().toISOString() }, ...state.payments];
      return route.fulfill({ json: { subscription: {}, payment: null } });
    }
    if (path === '/owner/members/m-1/suspend') { state.planStatus = body.suspend ? 'suspended' : 'active'; return route.fulfill({ json: { member: { id: 'm-1', membershipStatus: state.planStatus } } }); }
    if (path === '/owner/staff' && method === 'GET') return route.fulfill({ json: state.staff });
    if (path === '/owner/staff/st-1' && method === 'PUT') { state.staff = state.staff.map(s => (s.id === 'st-1' ? { ...s, ...body } : s)); return route.fulfill({ json: state.staff[0] }); }
    if (path === '/owner/staff/st-1/remove') {
      if (!state.staff.some(s => s.id === 'st-1')) return route.fulfill({ status: 404, json: { error: 'staff_not_found' } });
      state.staff = state.staff.filter(s => s.id !== 'st-1'); return route.fulfill({ json: { ok: true } });
    }
    if (path === '/owner/trainers' && method === 'GET') return route.fulfill({ json: state.trainers });
    if (path === '/owner/trainers/tr-1/remove') { state.trainers = []; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: [] });
  });
  return { seen, state, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_OWNER_MEMBERS=true');

  test('owner finds a member with search and filters and opens the record', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/members');
    await expect(page.getByTestId('om-table')).toContainText('Amina Said');
    await expect(page.getByTestId('om-table')).toContainText('Juma Ali');
    await expect(page.getByTestId('om-stats')).toContainText('Expiring soon');

    await page.getByTestId('om-type').selectOption('direct');
    await expect(page.getByTestId('om-row-m-2')).toHaveCount(0);
    await page.getByTestId('om-search').fill('amina');
    await expect.poll(() => api.seen.some(s => s.path === '/owner/members' && s.search.includes('search=amina') && s.search.includes('memberType=direct'))).toBe(true);

    await page.getByTestId('om-open-m-1').click();
    await expect(page).toHaveURL(/member=m-1/);
    await expect(page.getByTestId('om-name')).toHaveText('Amina Said');
    await expect(page.getByTestId('om-plan')).toContainText('Premium');
    await expect(page.getByTestId('om-visits')).toContainText('Mikocheni Fitness');
    await expect(page.getByTestId('om-payments')).toContainText('TSh 180,000');
    await page.getByTestId('om-period').selectOption('year');
    await expect(page.getByTestId('om-visit-count')).toHaveText('31');

    await page.reload(); // the open record survives a refresh
    await expect(page.getByTestId('om-name')).toHaveText('Amina Said');
    await page.getByTestId('om-back').click();
    await expect(page.getByTestId('om-table')).toBeVisible();
  });

  test('checking in twice records one visit and says so', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-checkin').click();
    await page.getByTestId('om-checkin-submit').click();
    await expect(page.getByTestId('om-notice')).toContainText('Amina Said is checked in.');
    await expect(page.getByTestId('om-status')).toContainText('Checked in today');

    await page.getByTestId('om-checkin').click();
    await page.getByTestId('om-checkin-submit').click();
    await expect(page.getByTestId('om-notice')).toContainText('already checked in today');
    expect(api.calls('POST', '/owner/members/m-1/checkin')).toHaveLength(2);
  });

  test('with two gyms the check-in names the gym', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness' }, { id: 'gym-2', name: 'Masaki Fitness' }] });
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-checkin').click();
    await page.getByTestId('om-checkin-gym').selectOption('gym-2');
    await page.getByTestId('om-checkin-submit').click();
    await expect(page.getByTestId('om-notice')).toBeVisible();
    expect(api.calls('POST', '/owner/members/m-1/checkin')[0].body).toEqual({ gymId: 'gym-2' });
  });

  test('renewing sends one request even when the button is pressed twice', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-renew').click();
    await page.getByTestId('om-renew-amount').fill('abc');
    await page.getByTestId('om-renew-submit').click();
    await expect(page.getByTestId('om-renew-dialog')).toContainText('Enter a whole amount');
    expect(api.calls('POST', '/owner/members/m-1/renew')).toHaveLength(0);

    await page.getByTestId('om-renew-amount').fill('200000');
    await page.getByTestId('om-renew-unit').selectOption('W');
    await page.getByTestId('om-renew-submit').dblclick();
    await expect(page.getByTestId('om-notice')).toContainText('Membership renewed until');
    const sent = api.calls('POST', '/owner/members/m-1/renew');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ tier: 'premium', durationUnit: 'W', paidAmount: 200000 });
    expect(sent[0].body.clientRef).toBeTruthy();
    expect(sent[0].body.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(page.getByTestId('om-payments')).toContainText('TSh 200,000');
  });

  test('a renewal with no answer is not resent and the owner is told to check', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { override: (s, route) => (s.path === '/owner/members/m-1/renew' ? route.abort('connectionreset') : undefined) });
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-renew').click();
    await page.getByTestId('om-renew-submit').click();
    await expect(page.getByTestId('om-notice')).toContainText('could not confirm the renewal');
    expect(api.calls('POST', '/owner/members/m-1/renew')).toHaveLength(1);
    await expect(page.getByTestId('om-name')).toHaveText('Amina Said'); // the record was read again
  });

  test('editing and pausing a member', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-edit').click();
    await page.getByTestId('om-edit-name').fill('');
    await page.getByTestId('om-edit-submit').click();
    await expect(page.getByTestId('om-edit-dialog')).toContainText('Enter a name.');
    await page.getByTestId('om-edit-name').fill('Amina S. Said');
    await page.getByTestId('om-edit-submit').click();
    await expect(page.getByTestId('om-name')).toHaveText('Amina S. Said');
    expect(api.calls('PATCH', '/owner/members/m-1')[0].body).toMatchObject({ displayName: 'Amina S. Said', tier: 'premium' });

    await page.getByTestId('om-pause').click();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByTestId('om-status')).toContainText('Paused');
    expect(api.calls('POST', '/owner/members/m-1/suspend')[0].body).toEqual({ suspend: true });
    await expect(page.getByTestId('om-pause')).toHaveText('Resume membership');
    await page.getByTestId('om-pause').click();
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(page.getByTestId('om-status')).not.toContainText('Paused');
    expect(api.calls('POST', '/owner/members/m-1/suspend')[1].body).toEqual({ suspend: false });
  });

  test('a refusal from the server is explained and nothing changes', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { override: (s, route) => (s.path === '/owner/members/m-1/checkin' ? route.fulfill({ status: 409, json: { error: 'membership_expired' } }) : undefined) });
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-checkin').click();
    await page.getByTestId('om-checkin-submit').click();
    await expect(page.getByTestId('om-checkin-dialog')).toContainText('This membership has ended. Renew it first.');
    await expect(page.getByTestId('om-notice')).toHaveCount(0);
  });

  test('a FitFlex pass visitor has no desk actions', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page);
    await page.goto('/owner/members?member=m-2');
    await expect(page.getByTestId('om-name')).toHaveText('Juma Ali');
    await expect(page.getByTestId('om-pass-note')).toBeVisible();
    for (const id of ['om-checkin', 'om-renew', 'om-edit', 'om-pause']) await expect(page.getByTestId(id)).toHaveCount(0);
  });

  test('a member of another gym is refused', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { override: (s, route) => (s.path.startsWith('/owner/members/m-9') ? route.fulfill({ status: 403, json: { error: 'not_your_member' } }) : undefined) });
    await page.goto('/owner/members?member=m-9');
    await expect(page.getByTestId('om-record-error')).toContainText('not a member of your gym');
    await expect(page.getByTestId('om-name')).toHaveCount(0);
  });

  test('staff without the check-ins permission cannot check in; staff without members sees no page link', async ({ page }) => {
    await signIn(page, { id: 'staff-1', userType: 'gym_staff', gymId: 'gym-1', email: 'desk@example.com', aclPermissions: ['members'] });
    await mockApi(page);
    await page.goto('/owner/members?member=m-1');
    await expect(page.getByTestId('om-renew')).toBeVisible();
    await expect(page.getByTestId('om-checkin')).toHaveCount(0);
    await expect(page.locator('a[href^="/owner/members"]').first()).toBeAttached();
  });

  test('staff without the members permission: no link, and the server refusal is shown', async ({ page }) => {
    await signIn(page, { id: 'staff-2', userType: 'gym_staff', gymId: 'gym-1', email: 'door@example.com', aclPermissions: ['checkins'] });
    await mockApi(page, { override: (s, route) => (s.path === '/owner/members' ? route.fulfill({ status: 403, json: { error: 'forbidden' } }) : undefined) });
    await page.goto('/owner/members');
    await expect(page.getByTestId('om-list-error')).toBeVisible();
    await expect(page.getByTestId('om-table')).toHaveCount(0);
    await expect(page.locator('a[href^="/owner/members"]')).toHaveCount(0);
  });

  test('owner of two gyms switches gym on Manage gym', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness', location: 'Mikocheni' }, { id: 'gym-2', name: 'Masaki Fitness', location: 'Masaki' }] });
    await page.goto('/owner/manage');
    await expect(page.getByTestId('manage-gym-select')).toHaveValue('gym-1');
    await page.getByTestId('manage-gym-select').selectOption('gym-2');
    await expect.poll(() => api.seen.some(s => s.path === '/owner/members' && s.search.includes('gymId=gym-2')) && api.seen.some(s => s.path === '/owner/trainers' && s.search.includes('gymId=gym-2'))).toBe(true);
    await expect(page.getByLabel('Gym name')).toHaveValue('Masaki Fitness');
    await expect(page.getByTestId('manage-gym-select')).toHaveValue('gym-2');
    // The pick is remembered: coming back to the page opens the same gym.
    await page.reload();
    await expect(page.getByTestId('manage-gym-select')).toHaveValue('gym-2');
    await expect(page.getByLabel('Gym name')).toHaveValue('Masaki Fitness');
  });

  test('a remembered gym the user no longer has falls back to the first gym', async ({ page }) => {
    await signIn(page, OWNER);
    await page.addInitScript(() => localStorage.setItem('fitflex.operatorGymId', 'gym-gone'));
    await mockApi(page, { gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness', location: 'Mikocheni' }, { id: 'gym-2', name: 'Masaki Fitness', location: 'Masaki' }] });
    await page.goto('/owner/manage');
    await expect(page.getByTestId('manage-gym-select')).toHaveValue('gym-1');
    await expect(page.getByLabel('Gym name')).toHaveValue('Mikocheni Fitness');
  });

  test('owner changes a staff member\'s permissions, then removes them', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/manage');
    await page.getByTestId('owner-staff-edit-st-1').click();
    await expect(page.getByTestId('owner-staff-scope-members')).toBeChecked();
    await page.getByTestId('owner-staff-scope-members').uncheck();
    await page.getByTestId('owner-staff-scope-payments').check();
    await page.getByTestId('owner-staff-edit-name').fill('Neema Front Desk');
    await page.getByTestId('owner-staff-edit-submit').click();
    await expect(page.getByTestId('owner-staff-st-1')).toContainText('Neema Front Desk');
    expect(api.calls('PUT', '/owner/staff/st-1')[0].body).toEqual({ displayName: 'Neema Front Desk', aclPermissions: ['checkins', 'payments'], gymIds: ['gym-1'] });

    await page.getByTestId('owner-staff-remove-st-1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByTestId('owner-staff-st-1')).toHaveCount(0);
    expect(api.calls('POST', '/owner/staff/st-1/remove')).toHaveLength(1);
  });

  test('owner removes a trainer from the gym', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/manage');
    await expect(page.getByTestId('owner-trainer-list')).toContainText('Coach Baraka');
    await page.getByTestId('owner-trainer-remove-tr-1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByTestId('owner-trainer-list')).not.toContainText('Coach Baraka');
    expect(api.calls('POST', '/owner/trainers/tr-1/remove')).toHaveLength(1);
  });

  // FBS-1.0b refusals get their own words instead of the generic "That did not work".
  test('a staff member shared with another owner: the edit refusal says why', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { override: (s, route) => (s.path === '/owner/staff/st-1' && s.method === 'PUT' ? route.fulfill({ status: 409, json: { error: 'staff_shared_with_other_owner' } }) : undefined) });
    await page.goto('/owner/manage');
    await page.getByTestId('owner-staff-edit-st-1').click();
    await page.getByTestId('owner-staff-scope-payments').check();
    await page.getByTestId('owner-staff-edit-submit').click();
    await expect(page.getByTestId('owner-staff-edit-dialog')).toContainText('Neema Desk also works at a gym owned by someone else.');
  });

  test('a trainer no longer at the owner\'s gyms: the removal refusal says so', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { override: (s, route) => (s.path === '/owner/trainers/tr-1/remove' ? route.fulfill({ status: 403, json: { error: 'trainer_not_at_your_gym' } }) : undefined) });
    await page.goto('/owner/manage');
    await page.getByTestId('owner-trainer-remove-tr-1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('This trainer no longer works at any of your gyms.');
  });

  test('a check-in at a gym that is not the owner\'s: the refusal says so', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { override: (s, route) => (s.path === '/owner/members/m-1/checkin' ? route.fulfill({ status: 403, json: { error: 'not_your_gym' } }) : undefined) });
    await page.goto('/owner/members?member=m-1');
    await page.getByTestId('om-checkin').click();
    await page.getByTestId('om-checkin-submit').click();
    await expect(page.getByTestId('om-checkin-dialog')).toContainText('This gym is not one of yours.');
  });

  test('adding back released staff says the typed PIN was not used; an email in use says so', async ({ page }) => {
    await signIn(page, OWNER);
    let answer: 'reinstated' | 'in_use' = 'reinstated';
    const api = await mockApi(page, { override: (s, route) => {
      if (s.path !== '/owner/staff' || s.method !== 'POST') return undefined;
      return answer === 'reinstated'
        ? route.fulfill({ status: 201, json: { staff: { id: 'st-9', displayName: 'Rehema Desk', email: 'rehema@example.com', reinstated: true } } })
        : route.fulfill({ status: 409, json: { error: 'email_already_in_use' } });
    } });
    await page.goto('/owner/manage');
    const staffForm = page.locator('form').filter({ has: page.getByLabel('Staff PIN') });
    await staffForm.locator('input').nth(0).fill('Rehema Desk');
    await staffForm.locator('input[type="email"]').fill('rehema@example.com');
    await page.getByLabel('Staff PIN').fill('4321');
    await page.getByRole('button', { name: 'Add staff' }).click();
    await expect(page.getByText('Rehema Desk was added back on the FitFlex account they already had.')).toBeVisible();
    expect(api.calls('POST', '/owner/staff')).toHaveLength(1);

    answer = 'in_use';
    await staffForm.locator('input').nth(0).fill('Someone Else');
    await staffForm.locator('input[type="email"]').fill('taken@example.com');
    await page.getByLabel('Staff PIN').fill('1234');
    await page.getByRole('button', { name: 'Add staff' }).click();
    await expect(page.getByText('This email already belongs to a staff account that can\'t be added to your gym.')).toBeVisible();
  });

  test('gym staff see no staff or trainer controls on Manage gym', async ({ page }) => {
    await signIn(page, { id: 'staff-1', userType: 'gym_staff', gymId: 'gym-1', email: 'desk@example.com', aclPermissions: ['members', 'trainers', 'gyms'] });
    await mockApi(page);
    await page.goto('/owner/manage');
    await expect(page.getByText('Coach Baraka')).toBeVisible();
    await expect(page.getByTestId('owner-trainer-remove-tr-1')).toHaveCount(0);
    await expect(page.getByTestId('owner-staff-edit-st-1')).toHaveCount(0);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_OWNER_MEMBERS=false');

  test('the page says it is not available, asks the server nothing and has no link', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/members?member=m-1');
    await expect(page.getByText('Members are not available here yet')).toBeVisible();
    expect(api.seen.filter(s => s.path.startsWith('/owner/members'))).toHaveLength(0);
    await expect(page.locator('a[href^="/owner/members"]')).toHaveCount(0);
  });

  test('Manage gym: no staff or trainer controls, but an owner of several gyms can still switch gym', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness' }, { id: 'gym-2', name: 'Masaki Fitness' }] });
    await page.goto('/owner/manage');
    await expect(page.getByText('Coach Baraka')).toBeVisible();
    for (const id of ['owner-staff-edit-st-1', 'owner-staff-remove-st-1', 'owner-trainer-remove-tr-1']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByTestId('manage-gym-select')).toHaveValue('gym-1');
    await page.getByTestId('manage-gym-select').selectOption('gym-2');
    await expect.poll(() => api.seen.some(s => s.path === '/owner/members' && s.search.includes('gymId=gym-2'))).toBe(true);
    await expect(page.getByLabel('Gym name')).toHaveValue('Masaki Fitness');
  });

  test('Manage gym: an owner of one gym sees no gym selector', async ({ page }) => {
    await signIn(page, OWNER);
    await mockApi(page, { gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness' }] });
    await page.goto('/owner/manage');
    await expect(page.getByText('Coach Baraka')).toBeVisible();
    await expect(page.getByTestId('manage-gym-select')).toHaveCount(0);
  });
});
