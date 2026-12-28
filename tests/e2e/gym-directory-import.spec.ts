// Many gyms from one file (gym directory Phase 8): "Add from a file" in /admin/gym-directory. A REAL local backend on an
// isolated test database. All gyms are made up.
import { expect, test } from '@playwright/test';
import { REP, STAFF, act, add, digits, flagOn, get, name, named, noSidewaysScroll, offline, shot, signIn } from './gym-directory.helpers';

test.beforeEach(({ context }) => offline(context));
test.skip(!flagOn, 'needs the real backend');
const file = (fileName: string, ...lines: string[]) => ({ name: fileName, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });

test('a file is checked, corrected, added as drafts and undone; what someone touched stays', async ({ page }) => {
  await add('Kijitonyama');
  await signIn(page, STAFF); await page.goto('/admin/gym-directory?section=import');
  await page.getByTestId('gi-check').click();
  await expect(page.getByTestId('gi-upload').getByText('This is needed.')).toHaveCount(2);
  await page.getByTestId('gi-source').fill('The gym association’s list');
  await page.getByTestId('gi-file').setInputFiles(file('bad.csv', 'region', 'Arusha')); await page.getByTestId('gi-check').click();
  await expect(page.getByText('The file has no “name” column.')).toBeVisible();
  const own = String((Number(digits) + 577_215) % 1e6).padStart(6, '0');
  await page.getByTestId('gi-file').setInputFiles(file('gyms.csv', 'Gym name,Region,Phone,Price', `${name('Sinza')},Dar es Salaam,0766 ${own},50000`, `${name('Tandale')},Dar es Salaam,,`, `${name('Nowhere')},Atlantis,,`, `${name('Kijitonyama')},,,`));
  await page.getByTestId('gi-check').click();
  await expect(page.getByText('These columns were not used: Price')).toBeVisible();
  await expect(page.getByTestId('gi-row')).toHaveCount(4);
  await expect(page.getByTestId('gi-row').filter({ hasText: 'Atlantis' })).toContainText('region: is not a place we know there');
  await expect(page.getByTestId('gi-row').filter({ hasText: name('Kijitonyama') })).toContainText('Looks like');
  expect(await named('Sinza')).toHaveLength(0);
  await shot(page, '70-file-checked');
  await page.getByTestId('gi-add').click();
  await expect(page.getByTestId('gi-status')).toHaveText('Added');
  await expect(page.getByTestId('gi-view-added')).toContainText('2');
  const [sinza] = await named('Sinza'); const [tandale] = await named('Tandale');
  expect(await get(sinza.id)).toMatchObject({ listingVisibility: 'draft', ownershipStatus: 'unclaimed' });
  // Someone checks one of them; the undo leaves it alone.
  expect((await act(tandale.id, 'verified', {})).status).toBe(200);
  await page.getByTestId('gi-undo').click(); await page.getByTestId('gi-undo-dialog-confirm').click();
  await expect(page.getByTestId('gd-reason')).toHaveAttribute('aria-invalid', 'true');
  await page.getByTestId('gd-reason').fill('An old list'); await page.getByTestId('gi-undo-dialog-confirm').click();
  await expect(page.getByText('Undone: 1 archived, 1 kept')).toBeVisible();
  expect((await get(sinza.id)).archivedAt).toBeTruthy(); expect((await get(tandale.id)).archivedAt).toBeNull();
  await page.getByTestId('gi-back').click();
  await expect(page.getByTestId('gi-file-row').first()).toContainText('gyms.csv');
  await page.setViewportSize({ width: 320, height: 568 }); await noSidewaysScroll(page);
});

test('field staff do not have it', async ({ page }) => {
  await signIn(page, REP); await page.goto('/admin/gym-directory?section=import');
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Add from a file' })).toHaveCount(0); await expect(page.getByTestId('gi-upload')).toHaveCount(0);
});
