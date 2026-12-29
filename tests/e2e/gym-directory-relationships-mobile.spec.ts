// Partner relationships on a phone, as field staff use them. Emulated phones in Chromium (small, Android, iPhone sizes): NOT a real
// device and NOT Safari. A REAL local backend on an isolated test database.
import { expect, test } from '@playwright/test';
import { flagOn, name, noEmptyTail, noSidewaysScroll, offline, shot, signIn } from './gym-directory.helpers';
import { ASHA, act, day, openOne, page0, people, prospect, save, selfRegistered, tall } from './gym-directory-relationships.helpers';

test.skip(!flagOn, 'needs the real backend');
test.beforeAll(people);
test.beforeEach(async ({ context, page }) => { await offline(context); await signIn(page, ASHA); });
const on = (s: string) => `${s} ${test.info().project.name}`;

test('every view fits the screen', async ({ page }) => {
  const phone = test.info().project.name; const r = await prospect(on('Simu Gym')); await act(r.id, 'follow-ups', { requestId: crypto.randomUUID(), kind: 'visit', dueOn: day(0), note: 'Ask for the manager at the front desk' });
  for (const view of ['work', 'inbox', 'list', 'board']) { await page.goto(`${page0}?view=${view}`); await expect(page.getByRole('tabpanel')).toBeVisible(); await page.waitForLoadState('networkidle'); await noSidewaysScroll(page); await noEmptyTail(page); await tall(page, `p1-20-${view}-${phone}`); }
  await page.goto(`${page0}?view=list`); await page.getByTestId('prel-search').fill(name(on('Simu Gym'))); await expect(page.getByTestId('prel-card')).toHaveCount(1); await page.getByTestId('prel-card').getByRole('button').click(); await expect(page.getByTestId('prel-detail')).toBeVisible(); await noSidewaysScroll(page);
});
test('after a visit: record it, plan the next step, look at the gym', async ({ page }) => {
  const phone = test.info().project.name; const g = await selfRegistered(on('Barabara Gym')); const r = await prospect(on('Barabara'), ASHA); await act(r.id, 'links', { gymId: g.id }); await openOne(page, r.id);
  await page.getByTestId('prel-do-activity').tap(); await page.getByTestId('prel-kind').selectOption('visit'); await page.getByTestId('prel-answer').selectOption('call_back'); await page.getByTestId('prel-note').fill('Owner is away until Friday'); await noSidewaysScroll(page); await shot(page, `p1-21-record-visit-${phone}`); await save(page, 'prel-activity');
  await expect(page.getByTestId('prel-history')).toContainText('Owner is away until Friday'); await page.getByTestId('prel-do-follow').tap(); await page.getByTestId('prel-due').fill(day(3)); await save(page, 'prel-follow'); await expect(page.getByTestId('prel-task-row')).toHaveCount(1);
  for (const id of ['prel-do-activity', 'prel-do-follow', 'prel-do-stage']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(36);
  await expect(page.getByTestId('prel-ms-bookable')).toBeVisible(); await noSidewaysScroll(page); await noEmptyTail(page); await tall(page, `p1-22-relationship-${phone}`);
});
