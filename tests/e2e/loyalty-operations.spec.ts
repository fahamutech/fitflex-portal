// FitFlex Rewards · M7-3b partner campaign operations (playwright.loyalty-campaigns.config.ts): reward stock (D-R117),
// adding stock with its cost first, pause and resume, closing enrolment (D-R107/D-R110), cancelling, ended campaigns.
// Campaigns are seeded through the backend's own services on an isolated test database; screens run against the REAL
// backend. Nothing here touches a live system.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
type Keys = 'active' | 'revision' | 'revRejected' | 'ops' | 'suspended' | 'closed' | 'cancelled' | 'scheduled' | 'pass';
type Seed = { run: string; G: Record<Keys, string>; gymX: string; owner: string; manager: string; reviewer: string; C: Record<Keys, string> };
let S: Seed;

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const gyms = () => Object.values(S.G);
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: gyms() });
const managerC = (): Claims => ({ sub: S.manager, userType: 'gym_staff', aclPermissions: ['checkins', 'loyalty_manage'], gymId: S.G.active, gymIds: gyms() });
const adminC = (): Claims => ({ sub: S.reviewer, userType: 'admin', portalUser: true, aclPermissions: ['loyalty'] });
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => {
    if (sessionStorage.getItem('e2e-signed')) return;
    sessionStorage.setItem('e2e-signed', '1'); localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l);
    localStorage.setItem('fitflex.selectedGymId', '');
  }, [tokenOf(c), JSON.stringify({ id: c.sub, displayName: 'E2E Person', email: 'p@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
const manage = async (page: Page, k: Keys) => {
  await page.goto(`/owner/campaigns?g=${S.G[k]}&c=${S.C[k]}`);
  await expect(page.getByTestId('pc-page')).toBeVisible();
  await page.getByRole('tab', { name: /Stock and actions|Akiba na hatua/ }).click();
  await expect(page.getByTestId('pc-ops')).toBeVisible();
};
async function noRawText(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\[SW-PENDING\]|\bpc\.[a-z]+[.\w]*|\bundefined\b|\bNaN\b|\{[a-z]+\}/);
}
const detail = async (k: Keys) => (await api('GET', `/owner/loyalty/gyms/${S.G[k]}/campaigns/${S.C[k]}`, ownerC())).body.campaign;
const fig = (page: Page, k: string) => page.getByTestId(`pc-o-inv-${k}`).locator('dd');

test.describe('M7-3b operations, flag on', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(() => {
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-lifecycle-seed.mjs')], { env: process.env, encoding: 'utf8', timeout: 240_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });

  test('D-R117: the stock picture counts each reward once, explains itself and matches what FitFlex sees', async ({ page }) => {
    await signIn(page, ownerC());
    await manage(page, 'active');
    const want = { total: '10', committed: '3', available: '7', reserved: '2', issued: '1', review: '0', redeemed: '0' };
    for (const [k, v] of Object.entries(want)) await expect(fig(page, k), k).toHaveText(v);
    await expect(page.getByTestId('pc-o-inv-explain')).toContainText('Each reward is counted once');
    await expect(page.getByTestId('pc-o-outstanding')).toContainText('3 rewards are still owed');
    await expect(page.getByTestId('pc-o-inv-warn')).toHaveCount(0);
    await noRawText(page);
    await shot(page, 'o-en-stock');
    const partner = (await detail('active')).inventory;
    const admin = (await api('GET', `/admin/loyalty/campaigns/${S.C.active}`, adminC())).body.campaign.inventory;
    for (const k of ['total', 'committed', 'available', 'reservedProgressing', 'issuedOutstanding', 'underReview', 'redeemed']) expect(admin[k], `admin ${k}`).toBe(partner[k]);
    expect(partner.committed).toBe(partner.reservedProgressing + partner.issuedOutstanding + partner.underReview + partner.redeemed);
  });

  test('items 16–18: full stock is flagged; only the owner adds stock, after seeing the extra cost', async ({ page, browser }) => {
    const ctx = await browser.newContext(); const m = await ctx.newPage();
    await signIn(m, managerC());
    await manage(m, 'ops');
    await expect(m.getByTestId('pc-o-inv-warn')).toHaveAttribute('data-level', 'full');
    await expect(m.getByTestId('pc-o-add-owner')).toBeVisible();
    await expect(m.getByTestId('pc-o-add-input')).toHaveCount(0);
    await ctx.close();

    await signIn(page, ownerC());
    await manage(page, 'ops');
    await expect(page.getByTestId('pc-o-inv-warn')).toContainText('All the stock is committed');
    await page.getByTestId('pc-o-add-input').fill('3');
    await page.getByTestId('pc-o-add-check').click();
    await expect(page.getByTestId('pc-o-add-refusal')).toHaveAttribute('data-refusal', 'not_an_increase');
    await page.getByTestId('pc-o-add-input').fill('5');
    await page.getByTestId('pc-o-add-check').click();
    await expect(page.getByTestId('pc-o-add-preview')).toHaveAttribute('data-allowed', 'yes');
    await expect(page.getByTestId('pc-o-add-preview')).toContainText('Extra rewards: 2');
    await expect(page.getByTestId('pc-o-add-cost')).toHaveText(/16,000/);
    await shot(page, 'o-en-add-stock-preview');
    await page.getByTestId('pc-o-add-go').click();
    await expect(page.getByTestId('pc-o-inv-msg')).toHaveText('Stock added. New total: 5.');
    await expect(fig(page, 'total')).toHaveText('5');
    await expect(fig(page, 'available')).toHaveText('2');
    await expect(page.getByTestId('pc-o-inv-warn')).toHaveCount(0); // 3 of 5 is below every warning level
    expect((await detail('ops')).inventoryTotal).toBe(5);
  });

  test('D-R101: a Pass campaign cannot grow past the stock FitFlex reviewed; the server refuses it too', async ({ page }) => {
    await signIn(page, ownerC());
    await manage(page, 'pass');
    await page.getByTestId('pc-o-add-input').fill('13');
    await page.getByTestId('pc-o-add-check').click();
    await expect(page.getByTestId('pc-o-add-refusal')).toHaveAttribute('data-refusal', 'pass_exposure_review_required');
    await expect(page.getByTestId('pc-o-add-go')).toHaveCount(0);
    await shot(page, 'o-en-pass-review-needed');
    const c = await detail('pass');
    const r = await api('POST', `/owner/loyalty/gyms/${S.G.pass}/campaigns/${S.C.pass}/inventory`, ownerC(), { version: c.version, inventoryTotal: 13 });
    expect([r.status, r.body.error]).toEqual([409, 'pass_exposure_review_required']);
  });

  test('items 13–14: a manager pauses with a reason, the owner is told and resumes; a FitFlex hold cannot be lifted here', async ({ page, browser }) => {
    const ctx = await browser.newContext(); const m = await ctx.newPage();
    await signIn(m, managerC());
    await manage(m, 'ops');
    await expect(m.getByTestId('pc-o-pause-go')).toBeDisabled();
    await m.getByTestId('pc-o-pause-cat').selectOption('staffing_issue');
    await m.getByTestId('pc-o-pause-reason').fill('Two trainers are away this week');
    await shot(m, 'o-en-pause-form');
    await m.getByTestId('pc-o-pause-go').click();
    await expect(m.getByTestId('pc-o-pause-msg')).toContainText('Paused');
    await ctx.close();
    let c = await detail('ops');
    expect([c.status, c.holdBy, c.holdReasonCategory]).toEqual(['paused', 'owner', 'staffing_issue']);

    await signIn(page, ownerC());
    await page.goto(`/owner/campaigns?g=${S.G.ops}`);
    await expect(page.locator('[data-testid="pc-notice"][data-kind="manager_pause"]').first()).toBeVisible();
    await page.goto(`/owner/campaigns?g=${S.G.ops}&c=${S.C.ops}`);
    await expect(page.getByTestId('pc-l-status')).toHaveAttribute('data-key', 'pc.l.st.pausedGym');
    await expect(page.getByTestId('pc-l-status')).toContainText('Not enough staff — Two trainers are away this week');
    await page.getByRole('tab', { name: 'Stock and actions' }).click();
    await page.getByTestId('pc-o-resume').click();
    await expect(page.getByTestId('pc-o-pause-msg')).toContainText('Resumed');
    c = await detail('ops');
    expect([c.status, c.holdBy]).toEqual(['active', null]);

    await manage(page, 'suspended');
    await expect(page.getByTestId('pc-o-resume-fitflex')).toBeVisible();
    await expect(page.getByTestId('pc-o-resume')).toHaveCount(0);
    const s = await detail('suspended');
    expect((await api('POST', `/owner/loyalty/gyms/${S.G.suspended}/campaigns/${S.C.suspended}/resume`, ownerC(), { version: s.version })).body.error).toBe('admin_hold');
  });

  test('items 21–22: a campaign members joined cannot be cancelled; the screen leads to closing instead', async ({ page }) => {
    await signIn(page, ownerC());
    await manage(page, 'active');
    await page.getByTestId('pc-o-cancel-open').click();
    await expect(page.getByTestId('pc-o-cancel-preview')).toHaveAttribute('data-outcome', 'use_close_enrolment');
    await expect(page.getByTestId('pc-o-cancel-go')).toHaveCount(0);
    await shot(page, 'o-en-cancel-refused');
    await page.getByTestId('pc-o-cancel-useclose').click();
    await expect(page.getByTestId('pc-o-close-preview')).toBeVisible();
  });

  test('D-R107/D-R110: a manager sees the closure picture but is sent to the owner', async ({ page }) => {
    await signIn(page, managerC());
    await manage(page, 'ops');
    await page.getByTestId('pc-o-close-open').click();
    await expect(page.getByTestId('pc-o-card-activeEnrolments').locator('dd')).toHaveText('3');
    await expect(page.getByTestId('pc-o-close-owner')).toBeVisible();
    await expect(page.getByTestId('pc-o-close-cat')).toHaveCount(0);
  });

  test('D-R107/D-R110 items 19–20: the owner sees who is affected, pause vs close, a category, and confirms an irreversible close', async ({ page }) => {
    await signIn(page, ownerC());
    await manage(page, 'ops');
    await page.getByTestId('pc-o-close-open').click();
    const pv = page.getByTestId('pc-o-close-preview');
    await expect(pv).toHaveAttribute('data-can', 'yes');
    for (const [k, v] of [['activeEnrolments', '3'], ['zeroProgress', '2'], ['partialProgress', '1'], ['issuedOutstanding', '0'], ['underReview', '0']] as const) {
      await expect(page.getByTestId(`pc-o-card-${k}`).locator('dd'), k).toHaveText(v);
    }
    await expect(page.getByTestId('pc-o-close-deadline')).toContainText('can earn stamps until');
    for (const e of ['new_enrolments_stop_now', 'existing_cards_keep_earning_until_end_date', 'cannot_be_reopened', 'zero_progress_cards_protected', 'partial_cards_protected']) {
      await expect(page.getByTestId('pc-o-close-effects').locator(`[data-effect="${e}"]`), e).toHaveCount(1);
    }
    await expect(page.getByTestId('pc-o-close-vs')).toContainText('Pause if the problem is temporary');
    await page.getByTestId('pc-o-close-cat').selectOption('temporary_operational_constraints');
    await expect(page.getByTestId('pc-o-close-pausefirst')).toBeVisible();
    await page.getByTestId('pc-o-close-cat').selectOption('other');
    await page.getByTestId('pc-o-close-reason').fill('Too short');
    await page.getByTestId('pc-o-close-sure').check();
    await expect(page.getByTestId('pc-o-close-go')).toBeDisabled(); // "other" needs a real explanation (D-R110)
    await page.getByTestId('pc-o-close-reason').fill('We are moving to a new booking system and will not take new members');
    await page.getByTestId('pc-o-close-sure').uncheck();
    await expect(page.getByTestId('pc-o-close-go')).toBeDisabled(); // irreversible: never without the confirmation
    await page.getByTestId('pc-o-close-sure').check();
    await noRawText(page);
    await shot(page, 'o-en-close-confirm');

    // the picture went stale (someone else changed the campaign): the close is refused and the figures reload
    const c0 = await detail('ops');
    await api('POST', `/owner/loyalty/gyms/${S.G.ops}/campaigns/${S.C.ops}/pause`, ownerC(), { version: c0.version, reasonCategory: 'other', reason: 'quick check' });
    const c1 = await detail('ops');
    await api('POST', `/owner/loyalty/gyms/${S.G.ops}/campaigns/${S.C.ops}/resume`, ownerC(), { version: c1.version });
    await page.getByTestId('pc-o-close-go').click();
    await expect(page.getByTestId('pc-o-close-msg')).toHaveText('The figures changed. Check them again before closing.');
    await expect(page.getByTestId('pc-o-close-sure')).not.toBeChecked();
    expect((await detail('ops')).enrolmentClosed).toBe(false);

    await page.reload();
    await page.getByRole('tab', { name: 'Stock and actions' }).click();
    await page.getByTestId('pc-o-close-open').click();
    await page.getByTestId('pc-o-close-cat').selectOption('other');
    await page.getByTestId('pc-o-close-reason').fill('We are moving to a new booking system and will not take new members');
    await page.getByTestId('pc-o-close-sure').check();
    await page.getByTestId('pc-o-close-go').click();
    await expect(page.getByTestId('pc-o-done')).toContainText('Closed to new members. Members who already joined keep earning until');
    await page.getByRole('tab', { name: 'Where this campaign is' }).click();
    await expect(page.getByTestId('pc-l-status')).toHaveAttribute('data-key', 'pc.l.st.activeClosed');
    const c = await detail('ops');
    expect([c.enrolmentClosed, c.enrolmentCloseCategory, c.status]).toEqual([true, 'other', 'active']);
    await page.getByRole('tab', { name: 'Stock and actions' }).click();
    await expect(page.getByTestId('pc-o-add-closed')).toBeVisible();
    await expect(page.getByTestId('pc-o-close')).toHaveCount(0);
    await shot(page, 'o-en-after-close');
  });

  test('item 21, 27: a campaign nobody joined is cancelled after confirmation and moves to Ended campaigns, read-only', async ({ page }) => {
    await signIn(page, ownerC());
    await manage(page, 'scheduled');
    await page.getByTestId('pc-o-cancel-open').click();
    await expect(page.getByTestId('pc-o-cancel-preview')).toHaveAttribute('data-outcome', 'cancelled_now');
    await page.getByTestId('pc-o-cancel-reason').fill('We changed our plans for January');
    await expect(page.getByTestId('pc-o-cancel-go')).toBeDisabled();
    await page.getByTestId('pc-o-cancel-sure').check();
    await shot(page, 'o-en-cancel-confirm');
    await page.getByTestId('pc-o-cancel-go').click();
    await expect(page.getByTestId('pc-o-done')).toHaveText('Cancelled.');
    await expect(page.getByTestId('pc-o-ended')).toBeVisible();
    await page.getByRole('tab', { name: 'Where this campaign is' }).click();
    await expect(page.getByTestId('pc-l-status')).toHaveAttribute('data-key', 'pc.l.st.cancelled');
    expect((await detail('scheduled')).status).toBe('cancelled');
    await page.getByRole('tab', { name: 'Stock and actions' }).click();
    await expect(page.getByTestId('pc-o-ended')).toBeVisible();
    await expect(page.getByTestId('pc-o-pause')).toHaveCount(0);
    await expect(page.getByTestId('pc-o-cancel')).toHaveCount(0);
    await page.goto(`/owner/campaigns?g=${S.G.scheduled}`);
    await expect(page.getByTestId('pc-current-none')).toBeVisible();
    await page.getByTestId('pc-ended-list').locator('summary').click();
    await expect(page.getByTestId('pc-ended-list').getByTestId('pc-row')).toHaveCount(1);
    await shot(page, 'o-en-ended-list');
  });

  test('phone width and Swahili: stock and closure screens fit, no raw text', async ({ page }) => {
    await signIn(page, ownerC(), 'sw');
    for (const [w, h] of [[360, 740], [768, 1024]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await manage(page, 'active');
      await page.getByTestId('pc-o-close-open').click();
      await expect(page.getByTestId('pc-o-close-preview')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: no sideways scrolling`).toBe(true);
      await noRawText(page);
      await shot(page, `o-sw-${w}-manage`);
    }
  });
});
