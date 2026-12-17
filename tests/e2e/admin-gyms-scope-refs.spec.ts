import { expect, test, Page } from '@playwright/test';

// Gyms page for staff who hold the `gyms` scope but not `owners` or `trainers` (UAT 2026-12-17, UAT-GD-02).
// The owner and trainer name lists answer 403 for them: the gym list must still show. Fully mocked API.
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';

const gym = {
  id: 'gym-1', name: 'Scope Test Gym', location: 'Dar es Salaam', tier: 'standard', status: 'active', perVisitRate: 5000, ratePerDay: 5000,
  ratePerWeek: 30000, ratePerMonth: 100000, commissionRate: 10, verified: true, coordinates: { lat: -6.8, lng: 39.2 }, payoutOwnerId: null, owners: [],
  payoutOwner: { mode: 'first_owner', ownerId: null, source: null, reason: 'no_owner_account' },
};

async function setup(page: Page, refs: { status: number; json: unknown }) {
  const seen: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-gyms-only', userType: 'admin', email: 'gyms-only@example.test' }));
    localStorage.setItem('locale', 'en');
  });
  await page.route(`${API}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    seen.push(path);
    if (path === '/admin/gyms') return route.fulfill({ json: [gym] });
    if (path === '/admin/gym-owners' || path === '/admin/trainers') return route.fulfill(refs);
    return route.fulfill({ json: [] });
  });
  return { seen };
}

test('gyms scope only: owner and trainer names refused (403), the gym list still shows', async ({ page }) => {
  const { seen } = await setup(page, { status: 403, json: { error: 'acl_forbidden' } });
  await page.goto('/admin/gyms');
  await expect(page.getByText('Scope Test Gym')).toBeVisible();
  await expect(page.getByText('The gym list could not be loaded')).toHaveCount(0);
  expect(seen).toEqual(expect.arrayContaining(['/admin/gym-owners', '/admin/trainers']));
});

test('any other failure of the name lists still shows the load error, never a partial list', async ({ page }) => {
  await setup(page, { status: 500, json: { error: 'internal' } });
  await page.goto('/admin/gyms');
  await expect(page.getByText('The gym list could not be loaded')).toBeVisible();
  await expect(page.getByText('Scope Test Gym')).toHaveCount(0);
});
