// What members say about listed gyms (gym directory Phase 6): "From members" in /admin/gym-directory. A REAL local backend on
// an isolated test database. All gyms and people are made up.
import { expect, test } from '@playwright/test';
import { REP, act, add, agreed, api, flagOn, name, noSidewaysScroll, offline, run, shot, signIn, sql, type Claims } from './gym-directory.helpers';

test.beforeEach(({ context }) => offline(context));
test.skip(!flagOn, 'needs the real backend');
let count = 0;
async function member(): Promise<Claims> {
  const id = `e2e_gm_${run}_${++count}`;
  await sql(`INSERT INTO "Person" (id, status) VALUES ($1, 'active')`, [`per_${id}`]);
  await sql(`INSERT INTO "User" (id, "userType", "displayName", "personId", "accountStatus", "updatedAt") VALUES ($1, 'member', 'Hidden Name', $2, 'active', now())`, [id, `per_${id}`]);
  return { sub: id, userType: 'member' };
}
async function published(s: string) {
  const l = await add(s); expect((await agreed(l.id)).status).toBe(200);
  expect((await act(l.id, 'visibility', { listingVisibility: 'published', reason: 'ready' })).status).toBe(200);
  return l as { id: string };
}

test('staff see how many want a gym and what is wrong with a listing, never who said so', async ({ page }) => {
  const gym = await published('Ubungo'); const [a, b] = [await member(), await member()];
  expect((await api('PUT', `/directory/gyms/${gym.id}/request`, { interests: ['classes', 'fitflex_pass'], notify: true }, a)).status).toBe(200);
  expect((await api('PUT', `/directory/gyms/${gym.id}/request`, { interests: ['classes'] }, b)).status).toBe(200);
  expect((await api('POST', `/directory/gyms/${gym.id}/report`, { kind: 'moved', message: 'It is on Shekilango Road now.' }, a)).status).toBe(200);
  await signIn(page, REP); await page.goto('/admin/gym-directory?section=members');
  const row = page.getByTestId('gm-row').filter({ hasText: name('Ubungo') });
  await expect(row.getByRole('cell').nth(1)).toHaveText('2'); await expect(row.getByRole('cell').nth(2)).toHaveText('1');
  await expect(row).toContainText('Classes (2), FitFlex Pass (1)');
  const report = page.getByTestId('gm-report').filter({ hasText: name('Ubungo') });
  await expect(report).toContainText('It has moved'); await expect(report).toContainText('It is on Shekilango Road now.');
  await expect(page.locator('main')).not.toContainText('Hidden Name');
  await shot(page, '60-from-members');
  await report.getByTestId('gm-note').fill('Address corrected'); await report.getByTestId('gm-done').click();
  await expect(report).toHaveCount(0);
  await page.getByTestId('gm-view-done').click();
  await expect(page.getByTestId('gm-report').filter({ hasText: name('Ubungo') })).toContainText('Address corrected');
  // The gym's name leads to its listing.
  await page.getByTestId('gm-report').filter({ hasText: name('Ubungo') }).getByRole('button', { name: name('Ubungo') }).click();
  await expect(page.getByTestId('gd-editor')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 }); await page.goto('/admin/gym-directory?section=members');
  await expect(page.getByTestId('gm-card').first()).toBeVisible(); await noSidewaysScroll(page);
});
