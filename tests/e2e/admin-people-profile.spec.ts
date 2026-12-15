import { expect, test, type Page } from '@playwright/test';

// Admin people profile (docs/design/admin-people-profile-scope.md in the parent repo): a "Joined" column and a
// read-only profile panel on Members, Trainers, Gym owners and Sellers.
// Owner decisions 2026-12-08: D1 a member's personal details only after "Show personal details", which reads
// GET /admin/members/:id/personal-details (logged on the server); D2 age always, full date of birth on Show.

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const admin = { id: 'admin-1', userType: 'admin', email: 'admin@example.com' };
const staff = (aclPermissions: string[]) => ({ id: 'staff-1', userType: 'admin', portalUser: true, aclPermissions, email: 'staff@example.com' });

function yearsAgo(n: number): string {
  const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y - n, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}
const DOB = yearsAgo(34);

const member = {
  id: 'mem-1', userType: 'member', displayName: 'Sample Member', email: 'member@example.com', phone: '+255700000001',
  accountStatus: 'active', createdAt: '2026-11-14T08:00:00.000Z',
  memberProfile: { fitnessGoal: 'build_muscle,stay_fit', fitnessLevel: 'beginner', preferredWorkoutTimes: ['early_morning', 'evening'], dateOfBirth: DOB, gender: 'female', heightCm: 168, weightKg: 61.5 },
};
const bareMember = { id: 'mem-2', userType: 'member', displayName: 'Bare Member', accountStatus: 'active', createdAt: '2026-10-02T08:00:00.000Z', memberProfile: null };
const trainer = {
  id: 'trn-1', userId: 'usr-trn-1', displayName: 'Coach Sample', email: 'coach@example.com', phone: '+255700000002',
  specialties: ['Strength', 'Mobility'], bio: 'Ten years coaching.', rating: 4.6, reviewCount: 12, hourlyRateTzs: 30000,
  experienceYears: 10, gymIds: [], gyms: [], status: 'active', approvalStatus: 'approved', gender: 'male', createdAt: '2026-09-01T08:00:00.000Z',
};
const owner = {
  id: 'own-1', userType: 'gym_operator', displayName: 'Owner Sample', email: 'owner@example.com', gymIds: ['gym-1'],
  gyms: [{ id: 'gym-1', name: 'Sample Gym' }], accountStatus: 'active', approvalStatus: 'approved', createdAt: '2026-08-20T08:00:00.000Z',
};
const vendor = {
  id: 'ven-1', userType: 'vendor', displayName: 'Seller Person', email: 'shop@example.com', phone: '+255700000003',
  approvalStatus: 'approved', accountStatus: 'active', kycStatus: 'approved', commissionPct: 12, productCount: 7, pendingProductCount: 1,
  createdAt: '2026-07-05T08:00:00.000Z', vendorProfile: { businessName: 'Sample Shop', businessCategory: 'Supplements', address: 'Mikocheni' },
};

async function setup(page: Page, user: Record<string, unknown>, opts: { memberDetails?: { status: number; json: unknown } } = {}) {
  const calls: string[] = [];
  await page.addInitScript((u) => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify(u));
  }, user);
  await page.route(`${API}/**`, route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    calls.push(`${req.method()} ${path}`);
    if (path === '/me/personas' || path === '/me/invitations') return route.fulfill({ status: 404, json: { error: 'not_found' } });
    if (path === '/admin/members') return route.fulfill({ json: [member, bareMember] });
    if (path === '/admin/members/mem-1/personal-details') {
      const r = opts.memberDetails ?? { status: 200, json: { memberId: 'mem-1', personalDetails: { dateOfBirth: DOB, age: 34, gender: 'female', heightCm: 168, weightKg: 61.5 } } };
      return route.fulfill({ status: r.status, json: r.json });
    }
    if (path === '/admin/trainers') return route.fulfill({ json: [trainer] });
    if (path === '/admin/gym-owners') return route.fulfill({ json: [owner] });
    if (path === '/admin/vendors') return route.fulfill({ json: [vendor] });
    if (path.endsWith('/personal-details')) return route.fulfill({ status: 404, json: { error: 'feature_disabled' } });
    if (path === '/admin/gyms') return route.fulfill({ json: [{ id: 'gym-1', name: 'Sample Gym', tier: 'standard' }] });
    return route.fulfill({ json: [] });
  });
  return calls;
}

test.describe('members', () => {
  test('Joined column, and the name opens a read-only panel with fitness details; age shows, the rest waits for Show', async ({ page }) => {
    const calls = await setup(page, admin);
    await page.goto('/admin/members');
    await expect(page.getByTestId('person-joined').first()).toHaveText('14 Nov 2026');

    const opener = page.getByRole('button', { name: 'Open profile for Sample Member', exact: true });
    await opener.click();
    const panel = page.getByTestId('member-profile-panel');
    await expect(panel.getByRole('heading', { name: 'Sample Member' })).toBeFocused();
    await expect(panel).toContainText('member@example.com');
    await expect(panel).toContainText('14 Nov 2026');
    await expect(panel.getByTestId('member-fitness-section')).toContainText('Build muscle, Stay fit');
    await expect(panel.getByTestId('member-fitness-section')).toContainText('Beginner');
    await expect(panel.getByTestId('member-fitness-section')).toContainText('Early morning, Evening');

    // D2: age before Show; no date of birth, gender, height or weight yet, and no request for them.
    const personal = panel.getByTestId('member-personal-section');
    await expect(personal).toContainText('34');
    for (const hidden of [DOB, 'Female', '168 cm', '61.5 kg']) await expect(personal).not.toContainText(hidden);
    expect(calls.filter(c => c.includes('/personal-details'))).toEqual([]);

    // D1: Show reads the logged endpoint once and shows the values.
    await personal.getByRole('button', { name: 'Show personal details' }).click();
    for (const shown of [DOB, 'Female', '168 cm', '61.5 kg']) await expect(personal).toContainText(shown);
    expect(calls.filter(c => c.includes('/personal-details'))).toEqual(['GET /admin/members/mem-1/personal-details']);
    await expect(personal.getByRole('button', { name: 'Show personal details' })).toHaveCount(0);

    // Read only: the panel's only buttons are Close (the Show button is gone).
    await expect(panel.getByRole('button')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('a member with nothing filled in reads "Not given"; a failed Show says so and offers it again', async ({ page }) => {
    await setup(page, admin, { memberDetails: { status: 500, json: { error: 'boom' } } });
    await page.goto('/admin/members');
    await page.getByRole('button', { name: 'Open profile for Bare Member', exact: true }).click();
    const panel = page.getByTestId('member-profile-panel');
    await expect(panel.getByTestId('member-fitness-section')).toContainText('Not given');
    await expect(panel.getByTestId('member-personal-section')).toContainText('Not given');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Open profile for Sample Member', exact: true }).click();
    const personal = page.getByTestId('member-profile-panel').getByTestId('member-personal-section');
    await personal.getByRole('button', { name: 'Show personal details' }).click();
    await expect(personal).toContainText("Personal details didn't load. Try again.");
    await expect(personal).not.toContainText('boom');
    await expect(personal.getByRole('button', { name: 'Show personal details' })).toBeVisible();
  });

  test('Profile does not also run the row\'s own click (payments on Members)', async ({ page }) => {
    await setup(page, admin);
    await page.goto('/admin/members');
    await page.getByRole('button', { name: 'Open profile for Sample Member', exact: true }).click();
    await expect(page.getByTestId('member-profile-panel')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });
});

test('trainers: clicking the name still opens Edit, not the profile', async ({ page }) => {
  await setup(page, admin);
  await page.goto('/admin/trainers');
  await page.getByText('Coach Sample', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit trainer' })).toBeVisible();
  await expect(page.getByTestId('trainer-profile-panel')).toHaveCount(0);
});

test('trainers: Joined column; panel shows work details and gender; date of birth stays "not available" while the partner switch is off', async ({ page }) => {
  await setup(page, admin);
  await page.goto('/admin/trainers');
  await expect(page.getByTestId('person-joined').first()).toHaveText('1 Sept 2026');
  await page.getByRole('button', { name: 'Open profile for Coach Sample', exact: true }).click();
  const panel = page.getByTestId('trainer-profile-panel');
  const work = panel.getByTestId('trainer-work-section');
  for (const text of ['Strength, Mobility', '10', 'Male', '4.6 from 12 reviews', 'Ten years coaching.']) await expect(work).toContainText(text);
  await expect(panel).toContainText('1 Sept 2026');
  await panel.getByTestId('trainer-profile-personal').getByRole('button').first().click();
  await expect(panel.getByTestId('trainer-profile-personal')).toContainText(/not available/i);
});

test('trainers: specialty codes from the app read as names in the list and the panel; typed names stay as they are', async ({ page }) => {
  await setup(page, admin);
  await page.route(`${API}/admin/trainers`, route => route.fulfill({
    json: [{ ...trainer, specialties: ['weight_training', 'crossfit', 'yoga', 'Weight Training', 'Women Only', 'HIIT'] }],
  }));
  await page.goto('/admin/trainers');
  const names = 'Weight Training, CrossFit, Yoga, Women Only, HIIT';
  await expect(page.getByRole('cell', { name: names, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open profile for Coach Sample', exact: true }).click();
  const work = page.getByTestId('trainer-work-section');
  await expect(work).toContainText(names);
  await expect(work).not.toContainText('weight_training');
});

test.describe('Edit trainer: specialties stored as codes by the app', () => {
  // Opens Edit for a trainer with these stored specialties; `saved` gets what the form sends.
  async function openEdit(page: Page, specialties: string[]) {
    const saved: string[][] = [];
    await setup(page, admin);
    await page.route(`${API}/admin/settings/specialties`, route => route.fulfill({ json: ['Yoga', 'Weight Training', 'CrossFit', 'Boxing'] }));
    await page.route(`${API}/admin/trainers`, route => {
      if (route.request().method() !== 'POST') return route.fulfill({ json: [{ ...trainer, specialties }] });
      saved.push(route.request().postDataJSON().specialties);
      return route.fulfill({ json: trainer });
    });
    await page.goto('/admin/trainers');
    await page.getByText('Coach Sample', { exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Edit trainer' })).toBeVisible();
    const chip = (name: string) => dialog.getByRole('button', { name, exact: true });
    const save = async () => {
      await dialog.getByRole('button', { name: 'Update', exact: true }).click();
      await expect.poll(() => saved.length).toBe(1);
      return saved[0];
    };
    return { chip, save };
  }

  test('clicking a specialty the trainer has removes it, and every copy of it', async ({ page }) => {
    const { chip, save } = await openEdit(page, ['weight_training', 'Weight Training', 'yoga']);
    await chip('Weight Training').click();
    expect(await save()).toEqual(['yoga']);
  });

  test('stored codes show as selected; adding one leaves the others as they were stored', async ({ page }) => {
    const { chip, save } = await openEdit(page, ['weight_training', 'crossfit']);
    for (const name of ['Weight Training', 'CrossFit']) await expect(chip(name)).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Yoga', 'Boxing']) await expect(chip(name)).toHaveAttribute('aria-pressed', 'false');
    await chip('Boxing').click();
    await expect(chip('Boxing')).toHaveAttribute('aria-pressed', 'true');
    expect(await save()).toEqual(['weight_training', 'crossfit', 'Boxing']);
  });
});

test('gym owners: Joined column and a panel with gyms', async ({ page }) => {
  await setup(page, admin);
  await page.goto('/admin/owners');
  await expect(page.getByTestId('person-joined').first()).toHaveText('20 Aug 2026');
  await page.getByRole('button', { name: 'Open profile for Owner Sample', exact: true }).click();
  const panel = page.getByTestId('owner-profile-panel');
  await expect(panel).toContainText('Sample Gym');
  await expect(panel).toContainText('owner@example.com');
  await expect(panel.getByTestId('owner-profile-personal')).toBeVisible();
});

test('sellers: Joined column and a business panel with no personal or KYC identity section', async ({ page }) => {
  await setup(page, admin);
  await page.goto('/admin/vendors');
  await expect(page.getByTestId('person-joined').first()).toHaveText('5 Jul 2026');
  await page.getByRole('button', { name: 'Open profile for Sample Shop', exact: true }).click();
  const panel = page.getByTestId('vendor-profile-panel');
  for (const text of ['Supplements', 'Mikocheni', 'shop@example.com', '12%', '7', '5 Jul 2026']) await expect(panel).toContainText(text);
  await expect(panel).not.toContainText('Personal details');
  await expect(panel).not.toContainText('Date of birth');
});

test('staff without the members scope are still sent away from Members; Show is only requested by those who open it', async ({ page }) => {
  const calls = await setup(page, staff(['trainers']));
  await page.goto('/admin/members');
  await expect(page).not.toHaveURL(/\/admin\/members/);
  expect(calls.filter(c => c.includes('/admin/members'))).toEqual([]);
});

test('phone: the panel fills the width and does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, admin);
  await page.goto('/admin/members');
  await page.getByRole('button', { name: 'Open profile for Sample Member', exact: true }).click();
  const panel = page.getByTestId('member-profile-panel');
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())!.width).toBeGreaterThanOrEqual(388);
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});
