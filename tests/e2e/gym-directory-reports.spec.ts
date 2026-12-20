// Gym directory reporting (Scope A), on a computer: profile completeness on the list, the listing and the dashboard; the new
// list filters; the team report with its definitions; resolved duplicates; and CSV exports for supervisors only.
// A REAL local backend on an isolated test database. All gyms and people here are made up.
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { API, REP, STAFF, act, add, agreed, flagOn, name, offline, open, shot, signIn } from './gym-directory.helpers';

test.skip(!flagOn, 'needs the real backend');
test.beforeEach(({ context }) => offline(context));

// Phone numbers of this file's own, so the other files' counts by phone are not disturbed.
const mine = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const FULL = (n: number) => ({
  location: `Plot ${n}, Mikocheni B`, publicPhone: `0784 ${mine.slice(0, 3)} ${mine.slice(3)}${n}`, description: 'A training floor, classes and a sauna.', amenities: ['showers'],
  operatingHours: { mon: { open: '06:00', close: '21:00' } }, coordinates: { lat: -6.75 - n / 1000, lng: 39.25 + n / 1000 }, checkedToday: true,
});

test('completeness shows on the list, on the listing and on the dashboard; filters narrow the list', async ({ page }) => {
  const bare = await add('Cpl Bare profile');
  const rich = await add('Cpl Rich profile', FULL(4));
  await signIn(page); await page.goto('/admin/gym-directory?section=list');
  await page.getByTestId('gd-search').fill(name('Cpl'));
  await expect(page.getByTestId('gd-row')).toHaveCount(2);
  const bareRow = page.getByTestId('gd-row').filter({ hasText: name('Cpl Bare profile') });
  await expect(bareRow.getByTestId('gd-completeness')).toContainText('5%');
  await expect(bareRow.getByTestId('gd-completeness')).toContainText('Little information');
  await expect(bareRow.getByTestId('gd-completeness')).toContainText('Missing: Map pin');
  await expect(page.getByTestId('gd-row').filter({ hasText: name('Cpl Rich profile') }).getByTestId('gd-completeness')).toContainText('85%');
  // Filter: missing a map pin.
  await page.getByTestId('gd-missing-filter').selectOption('gps');
  await expect(page.getByTestId('gd-row')).toHaveCount(1);
  await expect(page.getByTestId('gd-row').first()).toContainText(name('Cpl Bare profile'));
  await page.getByTestId('gd-missing-filter').selectOption('');
  await page.getByTestId('gd-completeness-filter').selectOption('nearly');
  await expect(page.getByTestId('gd-row')).toHaveCount(1);
  await expect(page.getByTestId('gd-row').first()).toContainText(name('Cpl Rich profile'));
  await page.getByTestId('gd-completeness-filter').selectOption('');
  // Added from tomorrow: nothing.
  const tomorrow = new Date(Date.now() + 3 * 3600e3 + 86400e3).toISOString().slice(0, 10);
  await page.getByTestId('gd-added-from').fill(tomorrow);
  await expect(page.getByText('No listing matches')).toBeVisible();
  await shot(page, 'a1-list-filters');
  // The listing page says what is missing and that it does not decide publishing.
  await open(page, bare.id);
  const card = page.getByTestId('gd-profile-completeness');
  await expect(card).toContainText('5%'); await expect(card).toContainText('Map pin (20%)'); await expect(card).toContainText('does not decide publishing');
  // A rich profile with no owner answer still cannot be published.
  await open(page, rich.id);
  await expect(page.getByTestId('gd-why-not')).not.toHaveText('It can be published.');
  // The dashboard.
  await page.goto('/admin/gym-directory?section=overview');
  await expect(page.getByTestId('gd-count-completeness-avg')).toBeVisible();
  await page.getByTestId('gd-count-completeness-minimal').click();
  await expect(page.getByTestId('gd-completeness-filter')).toHaveValue('minimal');
});

test('team report: a supervisor sees each person\'s part, with the definitions; a representative sees no Reports tab', async ({ page }) => {
  const one = await add('Team one', FULL(5));
  expect((await agreed(one.id)).status).toBe(200);
  expect((await act(one.id, 'visibility', { listingVisibility: 'published', reason: 'ready' })).status).toBe(200);
  await signIn(page); await page.goto('/admin/gym-directory?section=reports');
  await expect(page.getByTestId('gd-team')).toBeVisible();
  await expect(page.getByText('Tanzania time')).toBeVisible();
  const row = page.getByTestId('gd-team-row').first();
  await expect(row).toBeVisible();
  await expect(page.getByTestId('gd-team-total')).toContainText('All staff (unique records)');
  await page.getByTestId('gd-team-defs').locator('summary').click();
  await expect(page.getByTestId('gd-team-defs')).toContainText('A gym checked twice counts once.');
  // A range longer than a year is refused with a plain sentence.
  await page.getByTestId('gd-team-from').fill('2024-01-01'); await page.getByTestId('gd-team-to').fill('2026-12-01');
  await page.getByTestId('gd-team-show').click();
  await expect(page.getByText('Choose at most 366 days.')).toBeVisible();
  await shot(page, 'a2-team-report');

  const rep = await page.context().browser()!.newContext(); const repPage = await rep.newPage();
  await offline(rep); await signIn(repPage, REP); await repPage.goto('/admin/gym-directory?section=list');
  await expect(repPage.getByRole('tab', { name: 'Team report' })).toHaveCount(0);
  await expect(repPage.getByTestId('gd-export-list')).toHaveCount(0);
  await rep.close();
});

test('exports: a CSV of every matching record, with the about block, nothing private; the server refuses a representative', async ({ page }) => {
  await add('Export one', { internalNotes: 'PRIVATE NOTE' });
  await add('=Export formula');
  await signIn(page); await page.goto('/admin/gym-directory?section=list');
  await page.getByTestId('gd-search').fill(name('Export'));
  await expect(page.getByTestId('gd-row')).toHaveCount(2);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('gd-export-list').click()]);
  const text = await readFile((await file.path())!, 'utf8');
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text).toContain('FitFlex gym directory export,directory');
  expect(text).toContain('Records,2');
  expect(text).toContain(name('Export one'));
  expect(text).not.toContain('PRIVATE NOTE');
  expect(file.suggestedFilename()).toMatch(/^fitflex-gym-directory-directory-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect(page.getByText(`Saved ${file.suggestedFilename()}`)).toBeVisible();
  // Backend authorization, not only a hidden button.
  const jwt = (await import('node:module')).createRequire(`${process.env.FITFLEX_FUNCTIONS_DIR}/package.json`)('jsonwebtoken');
  const repToken = jwt.sign(REP, process.env.GD_JWT_SECRET!, { expiresIn: '1h', issuer: 'fitflex' });
  for (const kind of ['directory', 'incomplete', 'team']) expect((await fetch(`${API}/admin/gym-directory/exports/${kind}`, { headers: { authorization: `Bearer ${repToken}` } })).status).toBe(403);
  const staffToken = jwt.sign(STAFF, process.env.GD_JWT_SECRET!, { expiresIn: '1h', issuer: 'fitflex' });
  expect((await fetch(`${API}/admin/gym-directory/exports/team`, { headers: { authorization: `Bearer ${staffToken}` } })).status).toBe(200);
});

test('duplicates: settled ones are listed under Resolved, with who, when and why', async ({ page }) => {
  const kept = await add('Resolved kept'); const dup = await add('Resolved dup');
  expect((await act(dup.id, 'merge', { intoGymId: kept.id, reason: 'same gym, two visits' })).status).toBe(200);
  await signIn(page); await page.goto('/admin/gym-directory?section=list');
  await page.getByTestId('gd-pairs-open').click();
  await page.getByRole('tab', { name: 'Resolved' }).click();
  const row = page.getByTestId('gd-resolved-row').filter({ hasText: name('Resolved dup') }).first();
  await expect(row).toContainText('Merged'); await expect(row).toContainText(name('Resolved kept')); await expect(row).toContainText('same gym, two visits');
  await shot(page, 'a3-resolved');
});
