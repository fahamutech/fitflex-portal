// FitFlex Rewards · the last step of partner onboarding: set up the first reward campaign (playwright.loyalty-campaigns.config.ts).
// Synthetic people and gyms on an isolated database, against the REAL backend.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
let S: { gymNew: string; newOwner: string; newManager: string; newRedeemer: string };
const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const owner = (): Claims => ({ sub: S.newOwner, userType: 'gym_operator', gymIds: [S.gymNew] });
const staff = (sub: string, scope: string): Claims => ({ sub, userType: 'gym_staff', aclPermissions: ['checkins', scope], gymId: S.gymNew, gymIds: [S.gymNew] });
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => {
    if (sessionStorage.getItem('e2e-signed')) return;
    sessionStorage.setItem('e2e-signed', '1'); localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l);
  }, [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: 'E2E Person', email: 'p@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const shot = async (page: Page, file: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); };
const card = (page: Page) => page.getByTestId('pc-setup');
const rewardsCalls = (page: Page) => { const calls: string[] = []; page.on('request', r => { if (r.url().includes('/loyalty/')) calls.push(r.url()); }); return calls; };

test.describe('flag off', () => {
  test.skip(flagOn, 'runs with LOYALTY_CAMPAIGNS_FLAG=false');
  test('no step on the verification page and nothing requested', async ({ page }) => {
    const calls = rewardsCalls(page);
    await signIn(page, { sub: 'e2e_owner', userType: 'gym_operator' });
    await page.goto('/owner/verification');
    await page.waitForTimeout(1500);
    await expect(card(page)).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(() => {
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-campaigns-seed.mjs')], { env: process.env, encoding: 'utf8', timeout: 180_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });

  test('a new partner is invited on the dashboard, can say not now, and the step stays in verification', async ({ page }) => {
    await signIn(page, owner());
    await page.goto('/dashboard');
    await expect(card(page)).toContainText('Next: set up your first reward campaign');
    await expect(card(page)).toContainText('only after FitFlex approves it');
    await shot(page, 'first-01-dashboard');
    await page.getByTestId('pc-setup-not-now').click();
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Sinza New Partner', { exact: false }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(card(page)).toHaveCount(0);
    await page.goto('/owner/verification');
    await expect(card(page)).toHaveAttribute('data-step', 'start');
    await expect(page.getByTestId('pc-setup-not-now')).toHaveCount(0);
    await shot(page, 'first-02-verification');
  });

  test('nothing is created by looking; the button opens the builder', async ({ page }) => {
    await signIn(page, owner());
    await page.goto('/owner/verification');
    await page.getByTestId('pc-setup-go').click();
    await expect(page.getByTestId('pc-step-title')).toHaveText('Start');
    expect((await api('GET', `/owner/loyalty/gyms/${S.gymNew}/campaign-overview`, owner())).body.overview.campaigns).toEqual([]);
  });

  test('staff: a campaign manager sees it, someone who only gives rewards does not and asks for nothing', async ({ browser }) => {
    for (const [who, scope, sees] of [[S.newManager, 'loyalty_manage', true], [S.newRedeemer, 'loyalty_redeem', false]] as const) {
      const ctx = await browser.newContext(); const page = await ctx.newPage(); const calls = rewardsCalls(page);
      await signIn(page, staff(who, scope));
      await page.goto('/dashboard');
      await expect(page.getByText('Sinza New Partner', { exact: false }).first()).toBeVisible();
      if (sees) await expect(card(page)).toBeVisible();
      else { await page.waitForTimeout(1500); await expect(card(page)).toHaveCount(0); expect(calls).toEqual([]); }
      await ctx.close();
    }
  });

  test('Swahili on a phone, and what an unapproved and a switched-off gym are told', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await signIn(page, owner(), 'sw');
    await page.goto('/dashboard');
    await expect(card(page)).toContainText('Hatua inayofuata');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await shot(page, 'first-03-sw-phone');
    // The server's own word for the gym's state, replaced here to see both screens.
    let state = 'opens_on_approval';
    await page.route('**/campaign-settings', async route => {
      const r = await route.fetch(); const j = await r.json();
      Object.assign(j.settings.enablement, { enabled: false, state });
      await route.fulfill({ response: r, json: j });
    });
    await page.evaluate(() => localStorage.setItem('locale', 'en'));
    await page.goto('/owner/verification');
    await expect(card(page)).toHaveAttribute('data-step', 'later');
    await expect(page.getByTestId('pc-setup-go')).toHaveCount(0);
    await shot(page, 'first-04-before-approval');
    await page.goto('/owner/campaigns');
    await expect(page.getByText('Rewards opens when your gym is approved')).toBeVisible();
    state = 'turned_off';
    await page.goto('/owner/verification'); await page.waitForTimeout(1500);
    await expect(card(page)).toHaveCount(0);
    await page.goto('/owner/campaigns');
    await expect(page.getByText('Reward campaigns are switched off for this gym')).toBeVisible();
  });

  test('a saved draft is offered to finish; a campaign sent to FitFlex ends the step', async ({ page }) => {
    const bi = (en: string, sw: string) => ({ en, sw }); const day = (n: number) => new Date(Date.now() + 3 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const made = await api('POST', `/owner/loyalty/gyms/${S.gymNew}/campaigns`, owner(), {
      name: bi('Visit 6 times', 'Tembelea mara 6'), description: bi('A stamp per visit', 'Muhuri kwa kila ziara'), rewardName: bi('Water bottle', 'Chupa ya maji'), rewardDescription: bi('One bottle', 'Chupa moja'),
      terms: bi('One reward per member.', 'Zawadi moja kwa kila mwanachama.'), eligibleCategories: ['direct'], stampsRequired: 6, rewardValidityDays: 30, inventoryTotal: 20, estimatedCostTzs: 5000, startsAt: day(10), endsAt: day(70) });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const { id, version } = made.body.campaign;
    await signIn(page, owner());
    await page.goto('/dashboard');
    await expect(card(page)).toHaveAttribute('data-step', 'resume');
    await page.getByTestId('pc-setup-go').click();
    await expect(page).toHaveURL(new RegExp(`c=${id}.*edit=1`));
    await expect(page.getByTestId('pc-step-title')).toBeVisible();
    const sent = await api('POST', `/owner/loyalty/gyms/${S.gymNew}/campaigns/${id}/submit`, owner(), { version });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    await page.goto('/dashboard');
    await expect(page.getByText('Sinza New Partner', { exact: false }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(card(page)).toHaveCount(0);
  });
});
