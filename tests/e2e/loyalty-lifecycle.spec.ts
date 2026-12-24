// FitFlex Rewards · M7-3 partner campaign lifecycle (playwright.loyalty-campaigns.config.ts). Campaigns in every lifecycle
// state are seeded through the backend's own services (tests/e2e/fixtures/loyalty-lifecycle-seed.mjs) on an isolated test
// database; the screens run against the REAL backend. Nothing here touches a live system.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
type Keys = 'active' | 'revision' | 'revRejected' | 'ops' | 'suspended' | 'closed' | 'cancelled' | 'scheduled' | 'closedPaused';
/** The backend under test has the M7-5 defect contract (structured rejection feedback, one primary status). The screens also work without it. */
const NEW_CONTRACT = Boolean(process.env.FITFLEX_FUNCTIONS_DIR) && fs.existsSync(path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'db/migrations/20270504090000-loyalty-rejection-feedback.cjs'));
type Seed = { run: string; G: Record<Keys, string>; gymX: string; owner: string; manager: string; redeemer: string; both: string; plain: string; otherOwner: string;
  reviewer: string; reviewer2: string; C: Record<Keys, string> };
let S: Seed;

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const gyms = () => Object.values(S.G);
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: gyms() });
const managerC = (): Claims => ({ sub: S.manager, userType: 'gym_staff', aclPermissions: ['checkins', 'loyalty_manage'], gymId: S.G.active, gymIds: gyms() });
const otherOwnerC = (): Claims => ({ sub: S.otherOwner, userType: 'gym_operator', gymIds: [S.gymX] });
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => {
    if (sessionStorage.getItem('e2e-signed')) return;
    sessionStorage.setItem('e2e-signed', '1'); localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l);
    localStorage.setItem('fitflex.selectedGymId', '');
  }, [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: 'E2E Person', email: 'p@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
const openC = async (page: Page, k: Keys, extra = '') => { await page.goto(`/owner/campaigns?g=${S.G[k]}&c=${S.C[k]}${extra}`); await expect(page.getByTestId('pc-page')).toBeVisible(); };
async function noRawText(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\[SW-PENDING\]|\bpc\.[a-z]+[.\w]*|\bundefined\b|\bNaN\b|\{[a-z]+\}/);
}
const detail = async (k: Keys) => (await api('GET', `/owner/loyalty/gyms/${S.G[k]}/campaigns/${S.C[k]}`, ownerC())).body.campaign;

test.describe('M7-3 lifecycle, flag on', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(() => {
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-lifecycle-seed.mjs')], { env: process.env, encoding: 'utf8', timeout: 240_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });

  test('items 1–2: every state is explained in plain words; FitFlex hold reasons stay internal', async ({ page }) => {
    await signIn(page, ownerC());
    const expected: [Keys, string][] = [['active', 'pc.l.st.active'], ['scheduled', 'pc.l.st.scheduled'], ['suspended', 'pc.l.st.pausedFitflex'],
      ['closed', 'pc.l.st.activeClosed'], ['cancelled', 'pc.l.st.cancelled']];
    for (const [k, key] of expected) {
      await openC(page, k);
      await expect(page.getByTestId('pc-l-status')).toHaveAttribute('data-key', key);
      await noRawText(page);
      await shot(page, `l-en-status-${k}`);
    }
    await openC(page, 'suspended');
    await expect(page.getByText('Checking a report about visits')).toHaveCount(0); // FitFlex's reason is never sent to the gym
    await openC(page, 'closed');
    await expect(page.getByTestId('pc-l-close-cat')).toContainText('The reward supply is ending');
  });

  test('D-R131: one primary status by precedence; everything else in effect is listed under it with what members can do', async ({ page }) => {
    await signIn(page, ownerC());
    // closed by the gym only
    await openC(page, 'closed');
    await expect(page.getByTestId('pc-l-status')).toHaveAttribute('data-primary', 'enrolment_closed');
    await expect(page.getByTestId('pc-primary')).toHaveCount(2); // header badge + status heading: the same one status
    for (const b of await page.getByTestId('pc-primary').all()) await expect(b).toHaveAttribute('data-status', 'enrolment_closed');
    await expect(page.getByTestId('pc-standing-ops').locator('[data-op="enrolment"]')).toHaveAttribute('data-open', 'no');
    await expect(page.getByTestId('pc-standing-ops').locator('[data-op="earning"]')).toHaveAttribute('data-open', 'yes');
    // FitFlex hold
    await openC(page, 'suspended');
    await expect(page.getByTestId('pc-l-status')).toHaveAttribute('data-primary', 'fitflex_restricted');
    await expect(page.getByTestId('pc-standing-ops').locator('[data-op="earning"]')).toHaveAttribute('data-open', 'no');
    // closed AND paused by the gym: the pause is the primary status, the closure is listed under it, once each
    await openC(page, 'closedPaused');
    const st = page.getByTestId('pc-l-status');
    await expect(st).toHaveAttribute('data-primary', 'gym_paused');
    await expect(st).toHaveAttribute('data-restrictions', 'gym_paused,enrolment_closed');
    await expect(page.getByTestId('pc-standing-primary')).toHaveCount(1);
    await expect(page.getByTestId('pc-standing-primary')).toContainText('Paused by your gym');
    await expect(page.getByTestId('pc-standing-also').locator('[data-restriction="enrolment_closed"]')).toContainText('Enrolment closed');
    await expect(st).toContainText('Front desk is short this week');
    await expect(page.getByTestId('pc-standing-ops').locator('[data-op="enrolment"]')).toHaveAttribute('data-open', 'no');
    await expect(page.getByTestId('pc-standing-ops').locator('[data-op="earning"]')).toHaveAttribute('data-open', 'no');
    await expect(page.getByTestId('pc-standing-ops').locator('[data-op="redemption"]')).toHaveAttribute('data-open', 'yes');
    await noRawText(page);
    await shot(page, 'l-en-status-closed-and-paused');
    // the server's own answer agrees with what the screen worked out
    const c = await detail('closedPaused');
    if (NEW_CONTRACT) { expect(c.primaryStatus).toBe('gym_paused'); expect(c.restrictions).toEqual(['gym_paused', 'enrolment_closed']); }
    // the dashboard shows the same one status, with no chip repeating it
    await page.goto(`/owner/campaigns?g=${S.G.closedPaused}`);
    const rowEl = page.locator(`[data-testid="pc-row"][data-id="${S.C.closedPaused}"]`);
    await expect(rowEl.getByTestId('pc-primary')).toHaveAttribute('data-status', 'gym_paused');
    await expect(rowEl.getByText('Paused by your gym')).toHaveCount(1);
  });

  test('D-R116, items 3, 10, 11: approved terms beside the change, what members keep, a change with FitFlex', async ({ page }) => {
    await signIn(page, ownerC());
    await openC(page, 'revision');
    await expect(page.getByTestId('pc-l-rev-state')).toHaveAttribute('data-state', 'pending');
    for (const r of ['reward', 'stamps', 'end']) await expect(page.getByTestId(`pc-l-row-${r}`)).toHaveAttribute('data-changed', 'yes');
    for (const r of ['audience', 'welcome', 'validity', 'rules', 'inventory', 'committed']) await expect(page.getByTestId(`pc-l-row-${r}`)).toHaveAttribute('data-changed', 'no');
    await expect(page.getByTestId('pc-l-row-stamps')).toContainText('5');
    await expect(page.getByTestId('pc-l-row-stamps')).toContainText('6');
    await expect(page.getByTestId('pc-l-row-reward')).toContainText('Gym towel and water bottle');
    await expect(page.getByTestId('pc-l-row-stamps').getByText('Changed')).toBeVisible(); // words, not colour alone
    const protect = page.getByTestId('pc-l-protect');
    await expect(protect).toContainText('Members who already joined (1) keep the terms they joined under');
    await expect(protect).toContainText('A later last day applies to everyone');
    await expect(protect).toContainText('Members who join after FitFlex approves the change get the revised terms');
    await noRawText(page);
    await shot(page, 'l-en-compare-pending');
    // the server's own comparison agrees with the screen
    const d = await detail('revision');
    expect([...d.openChanges].sort()).toEqual(expect.arrayContaining(['rewardName', 'stampsRequired']));
  });

  test('item 6: a manager cannot take a change back; the owner can, the change is set aside and a new one can be prepared', async ({ page, browser }) => {
    const ctx = await browser.newContext(); const m = await ctx.newPage();
    await signIn(m, managerC());
    await openC(m, 'revision');
    await expect(m.getByTestId('pc-l-withdraw')).toHaveCount(0);
    await expect(m.getByText('Only the gym owner can take something back from FitFlex.')).toBeVisible();
    await ctx.close();
    await signIn(page, ownerC());
    await openC(page, 'revision');
    await page.getByTestId('pc-l-withdraw').click();
    await expect(page.getByText('Take this change back? FitFlex stops reviewing it')).toBeVisible();
    await shot(page, 'l-en-withdraw-confirm');
    await page.getByTestId('pc-l-withdraw-confirm').click();
    await expect(page.getByTestId('pc-l-msg')).toHaveText('Taken back. The approved terms stay in force. You can prepare a new change.');
    await expect(page.getByTestId('pc-l-rev-state')).toHaveCount(0);
    await expect(page.getByTestId('pc-l-revise')).toBeVisible();
    const d = await detail('revision');
    // the server sets a withdrawn revision aside (no draft copy, unlike a withdrawn new campaign)
    expect([d.openTerms, d.currentTerms.stampsRequired, d.termsVersions.at(-1).status]).toEqual([null, 5, 'withdrawn']);
  });

  test('items 5, 8: a change FitFlex sent back shows what was asked, never the internal note; a new change can be prepared', async ({ page }) => {
    await signIn(page, ownerC());
    await openC(page, 'revRejected');
    await expect(page.getByTestId('pc-l-rev-state')).toHaveAttribute('data-state', 'rejected');
    await expect(page.getByTestId('pc-l-rev-asked')).toContainText('Ask for at least 3 visits for a towel');
    await expect(page.getByText(/internal only/)).toHaveCount(0);
    // D-R129: each change names its field in words and leads to it
    const item = page.getByTestId('pc-l-rev-asked-item').first();
    await expect(item).toHaveAttribute('data-field', 'stampsRequired');
    await expect(item).not.toContainText('stampsRequired');
    if (NEW_CONTRACT) {
      await expect(page.getByTestId('pc-l-rev-asked-category')).toContainText('Reward details');
      await expect(page.getByTestId('pc-l-rev-asked-explanation')).toContainText('Two stamps is too few for this reward');
    }
    await expect(page.getByTestId('pc-l-revise')).toBeVisible();
    await noRawText(page);
    await shot(page, 'l-en-change-sent-back');
  });

  test('item 9: preparing a change from approved terms; the first save creates it; the owner sends it to FitFlex', async ({ page }) => {
    await signIn(page, ownerC());
    await openC(page, 'active');
    await page.getByTestId('pc-l-revise').click();
    await expect(page.getByTestId('pc-b-revising')).toBeVisible();
    await expect(page.locator('h1')).toHaveText('Prepare a change');
    await page.getByRole('button', { name: /^4\. / }).click();
    await page.getByTestId('pc-stamps').fill('4');
    await shot(page, 'l-en-prepare-change');
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-save-state')).toContainText(/Saved/);
    let d = await detail('active');
    expect([d.openTerms?.status, d.openTerms?.stampsRequired, d.currentTerms.stampsRequired]).toEqual(['draft', 4, 3]);
    // a second save edits the same change (no second revision)
    await page.getByTestId('pc-stamps').fill('5');
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-save-state')).toContainText(/Saved/);
    d = await detail('active');
    expect([d.openTerms?.stampsRequired, d.termsVersions.length]).toEqual([5, 2]);
    await openC(page, 'active');
    await expect(page.getByTestId('pc-l-rev-state')).toHaveAttribute('data-state', 'draft');
    await expect(page.getByTestId('pc-l-row-stamps')).toHaveAttribute('data-changed', 'yes');
    await page.getByTestId('pc-submit').click();
    await page.getByTestId('pc-submit-confirm').click();
    await expect(page.getByTestId('pc-l-rev-state')).toHaveAttribute('data-state', 'pending');
    expect((await detail('active')).openTerms.status).toBe('pending_approval');
  });

  test('closed enrolment: no change can be prepared; the scheduled campaign can be changed', async ({ page }) => {
    await signIn(page, managerC());
    await openC(page, 'closed');
    await expect(page.getByTestId('pc-l-revise')).toHaveCount(0);
    await expect(page.getByTestId('pc-l-revise-closed')).toBeVisible();
    // direct URL to the editor is refused too
    await openC(page, 'closed', '&edit=1');
    await expect(page.getByTestId('pc-stamps')).toHaveCount(0);
    await openC(page, 'scheduled');
    await expect(page.getByTestId('pc-l-revise')).toBeVisible();
    // the server refuses a change on the closed campaign whatever the screen shows
    const c = await detail('closed');
    expect((await api('POST', `/owner/loyalty/gyms/${S.G.closed}/campaigns/${S.C.closed}/revisions`, managerC(), { version: c.version, stampsRequired: 3 })).body.error).toBe('enrolment_closed');
  });

  test('another gym\'s owner cannot see or change these campaigns', async ({ page }) => {
    expect((await api('GET', `/owner/loyalty/gyms/${S.G.active}/campaigns/${S.C.active}`, otherOwnerC())).status).toBeGreaterThanOrEqual(403);
    await signIn(page, otherOwnerC());
    await page.goto(`/owner/campaigns?g=${S.G.active}&c=${S.C.active}`);
    await expect(page.getByTestId('pc-l-terms')).toHaveCount(0);
  });

  test('phone width and Swahili: the comparison stacks, nothing scrolls sideways, no raw text', async ({ page }) => {
    await signIn(page, ownerC(), 'sw');
    for (const [w, h] of [[360, 740], [768, 1024]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await openC(page, 'active');
      await expect(page.getByTestId('pc-l-compare')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: no sideways scrolling`).toBe(true);
      await noRawText(page);
      await shot(page, `l-sw-${w}-compare`);
    }
  });
});
