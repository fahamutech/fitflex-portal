// Gym directory consent and merge safety (Scope B), on a computer: answers that conflict after a merge, settling them by a new
// answer, corrections, merged records kept traceable, and photo permission withdrawn on its own. A REAL local backend on an
// isolated test database. All gyms and people here are made up.
import { expect, test } from '@playwright/test';
import { API, REP, STAFF, act, add, agreed, flagOn, jpeg, name, offline, open, shot, signIn } from './gym-directory.helpers';
import { createRequire } from 'node:module';
import path from 'node:path';

test.skip(!flagOn, 'needs the real backend');
test.beforeEach(({ context }) => offline(context));

const tokenOf = () => createRequire(path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'package.json'))('jsonwebtoken').sign(STAFF, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
async function photo(id: string, description: string) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ description, permission: 'supplied_by_gym', permissionNote: 'Manager, 2 Dec', peopleConfirmed: 'true' })) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(await jpeg(800, 600, true))], { type: 'image/jpeg' }), 'p.jpg');
  const r = await fetch(`${API}/admin/gym-directory/records/${id}/photos`, { method: 'POST', headers: { authorization: `Bearer ${tokenOf()}` }, body: form });
  expect(r.status).toBe(201);
}
const merge = async (from: string, into: string) => expect((await act(from, 'merge', { intoGymId: into, reason: 'same gym' })).status).toBe(200);

test('a yes on one record and a no on a record merged into it conflict: shown, not publishable, settled only by a new answer', async ({ page }) => {
  const kept = await add('Kept yes'); const dup = await add('Duplicate no');
  expect((await agreed(kept.id)).status).toBe(200);
  expect((await agreed(dup.id, 'declined')).status).toBe(200);
  await merge(dup.id, kept.id);
  await signIn(page); await open(page, kept.id);
  await expect(page.getByTestId('gd-permission-status')).toHaveText('Answers conflict');
  const conflict = page.getByTestId('gd-permission-conflict');
  await expect(conflict).toContainText('This record'); await expect(conflict).toContainText(name('Duplicate no'));
  await expect(page.getByTestId('gd-why-not')).toContainText('do not agree');
  await expect(page.getByTestId('gd-permission-history')).toContainText(`On merged record ${name('Duplicate no')}`);
  await expect(page.getByTestId('gd-merged-records')).toContainText(name('Duplicate no'));
  await expect(page.getByTestId('gd-merged-records')).toContainText('Owner: Said no');
  await shot(page, 'b1-conflict');
  // The server refuses to publish it, whoever asks.
  expect((await act(kept.id, 'visibility', { listingVisibility: 'published', reason: 'r' })).status).toBe(409);
  // A new answer on the kept record settles it; the earlier answers stay.
  await page.getByTestId('gd-permission-open').click();
  await page.getByLabel('The owner agreed').check();
  await expect(page.getByTestId('gd-permission').getByText('This new answer settles the conflict')).toBeVisible();
  await page.getByTestId('gd-said-by').fill('Asha Mushi, owner'); await page.getByTestId('gd-said-how').selectOption('visit');
  await page.getByTestId('gd-permission-confirm').click();
  await expect(page.getByTestId('gd-permission-status')).toHaveText('Agreed');
  await expect(page.getByTestId('gd-permission-conflict')).toHaveCount(0);
  await expect(page.getByTestId('gd-permission-history').locator('li')).toHaveCount(3);
  await expect(page.getByTestId('gd-why-not')).toHaveText('It can be published.');
});

test('the list has a view for conflicting answers', async ({ page }) => {
  const kept = await add('Listed kept'); const dup = await add('Listed dup');
  await agreed(kept.id, 'declined'); await agreed(dup.id); await merge(dup.id, kept.id);
  await signIn(page); await page.goto('/admin/gym-directory?section=list&view=permission_conflict');
  await expect(page.getByTestId('gd-row').filter({ hasText: name('Listed kept') }).first()).toBeVisible();
});

test('on a merged record only a no can be recorded, and it counts for the gym it was merged into', async ({ page }) => {
  const kept = await add('Into'); const dup = await add('Merged away');
  await agreed(kept.id); await merge(dup.id, kept.id);
  expect((await act(kept.id, 'visibility', { listingVisibility: 'published', reason: 'ready' })).status).toBe(200);
  await signIn(page, REP); await open(page, dup.id);
  await page.getByTestId('gd-permission-open').click();
  await expect(page.getByLabel('The owner agreed')).toHaveCount(0);
  await page.getByLabel('The owner said no').check();
  await page.getByTestId('gd-said-by').fill('Juma, manager'); await page.getByTestId('gd-said-how').selectOption('phone');
  await page.getByTestId('gd-permission-confirm').click();
  await expect(page.getByTestId('gd-permission-status')).toHaveText('Said no');
  // The gym it was merged into is taken down at once.
  await signIn(page, STAFF); await open(page, kept.id);
  await expect(page.getByTestId('gd-permission-status')).toHaveText('Answers conflict');
  await expect(page.getByTestId('gd-visibility')).not.toHaveText('Unpublish');
});

test('a correction is a new answer naming the earlier one, with a note; nothing is changed', async ({ page }) => {
  const l = await add('Corrected'); await agreed(l.id);
  await signIn(page); await open(page, l.id);
  await page.getByTestId('gd-permission-open').click();
  await page.getByLabel('The owner said no').check();
  await page.getByTestId('gd-said-by').fill('Asha Mushi, owner'); await page.getByTestId('gd-said-how').selectOption('phone');
  await page.getByTestId('gd-said-corrects').selectOption({ index: 1 });
  await page.getByTestId('gd-permission-confirm').click();
  await expect(page.getByTestId('gd-permission').getByText('This is needed')).toBeVisible();
  await page.getByTestId('gd-said-note').fill('Recorded on the wrong gym');
  await page.getByTestId('gd-permission-confirm').click();
  const history = page.getByTestId('gd-permission-history');
  await expect(history.locator('li')).toHaveCount(2);
  await expect(history.locator('li').first()).toContainText('Correction');
  await expect(history).toContainText('The owner agreed');
});

test('photo permission withdrawn: hidden at once, never fetched, out of the count and preview; only a supervisor puts it back', async ({ page }) => {
  const l = await add('Photos'); await photo(l.id, 'Weights room'); await photo(l.id, 'Front door');
  await signIn(page, REP); await open(page, l.id);
  await expect(page.getByTestId('gd-photos')).toContainText('2 of 5 added');
  const first = page.getByTestId('gd-photo-item').first();
  await first.getByTestId('gd-photo-withdraw-open').click();
  await page.getByTestId('gd-photo-withdraw-who').fill('Juma, manager'); await page.getByTestId('gd-photo-withdraw-how').selectOption('message');
  await page.getByTestId('gd-photo-withdraw').getByRole('textbox').last().fill('The owner asked us to take it down');
  await page.getByTestId('gd-photo-withdraw-confirm').click();
  await expect(first.getByTestId('gd-photo-withdrawn')).toBeVisible();
  await expect(first).toContainText('Juma, manager withdrew permission');
  await expect(page.getByTestId('gd-photos')).toContainText('1 of 5 added');
  await expect(first.getByRole('button', { name: /Put back/ })).toHaveCount(0);
  await shot(page, 'b2-photo-withdrawn');
  // Opened again: the withdrawn picture is never asked for.
  const asked: string[] = []; page.on('request', r => { if (r.url().includes('/file')) asked.push(r.url()); });
  await page.reload(); await expect(page.getByTestId('gd-editor')).toBeVisible();
  await expect(page.getByTestId('gd-photo-withdrawn')).toHaveCount(1);
  await page.getByTestId('gd-preview-open').click();
  await expect(page.getByTestId('gd-preview').locator('img')).toHaveCount(1);
  await page.keyboard.press('Escape');
  const withdrawnId = (await (await fetch(`${API}/admin/gym-directory/records/${l.id}`, { headers: { authorization: `Bearer ${tokenOf()}` } })).json()).listing.photos.find((p: { withdrawn: unknown }) => p.withdrawn).id;
  expect(asked.some(u => u.includes(withdrawnId))).toBe(false);
  // A supervisor puts it back, saying again who allowed it.
  await signIn(page, STAFF); await open(page, l.id);
  await page.getByRole('button', { name: 'Put back Weights room' }).click();
  await page.getByTestId('gd-photo-reinstate').getByLabel('The gym supplied it').check();
  await page.getByTestId('gd-photo-reinstate-note').fill('Owner agreed again, 14 Dec');
  await page.getByTestId('gd-photo-reinstate').getByRole('textbox').last().fill('Permission given again');
  await page.getByTestId('gd-photo-reinstate-confirm').click();
  await expect(page.getByTestId('gd-photo-withdrawn')).toHaveCount(0);
  await expect(page.getByTestId('gd-photos')).toContainText('2 of 5 added');
});
