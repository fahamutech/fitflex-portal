// FitFlex Rewards · M7-2 partner campaign builder (playwright.loyalty-campaigns.config.ts). Synthetic gyms and people on an
// isolated test database, against the REAL backend (release-candidate M7-1A..1D routes); nothing here touches a live system.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
type Seed = { run: string; gymA: string; gymB: string; gymOff: string; owner: string; manager: string; redeemer: string; plain: string; offOwner: string; reviewer: string; reviewer2: string };
let S: Seed;
const C: { main?: string; passOnly?: string; directOnly?: string } = {};

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: [S.gymA, S.gymB] });
const managerC = (): Claims => ({ sub: S.manager, userType: 'gym_staff', aclPermissions: ['checkins', 'loyalty_manage'], gymId: S.gymA, gymIds: [S.gymA, S.gymB] });
const redeemerC = (): Claims => ({ sub: S.redeemer, userType: 'gym_staff', aclPermissions: ['checkins', 'loyalty_redeem'], gymId: S.gymA, gymIds: [S.gymA] });
const plainC = (): Claims => ({ sub: S.plain, userType: 'gym_staff', aclPermissions: ['checkins', 'members'], gymId: S.gymA, gymIds: [S.gymA] });
const adminC = (): Claims => ({ sub: S.reviewer, userType: 'admin', portalUser: true, aclPermissions: ['loyalty'] });
const admin2C = (): Claims => ({ sub: S.reviewer2, userType: 'admin', portalUser: true, aclPermissions: ['loyalty'] });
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
const open = async (page: Page, q = '') => { await page.goto(`/owner/campaigns${q}`); await expect(page.getByTestId('pc-page')).toBeVisible(); };
async function pickGym(page: Page, gymId: string) {
  const sel = page.getByTestId('pc-gym');
  if (await sel.count()) await sel.selectOption(gymId);
}
/** No raw key, placeholder or broken number anywhere on the screen. */
async function noRawText(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\[SW-PENDING\]|\bpc\.[a-z]+[.\w]*|\bundefined\b|\bNaN\b|\{[a-z]+\}/);
}
const bi = (en: string, sw: string) => ({ en, sw });
const eat = (days: number) => new Date(Date.now() + 3 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const draftBody = (cats: string[], extra: object = {}) => ({
  name: bi('Pass visitors club', 'Klabu ya wageni wa Pass'), description: bi('A stamp per visit', 'Muhuri mmoja kwa kila ziara'), rewardName: bi('Water bottle', 'Chupa ya maji'),
  rewardDescription: bi('One bottle', 'Chupa moja'), terms: bi('One reward per member.', 'Zawadi moja kwa kila mwanachama.'), eligibleCategories: cats,
  stampsRequired: 6, rewardValidityDays: 30, inventoryTotal: 20, estimatedCostTzs: 5000, startsAt: eat(10), endsAt: eat(70), ...extra,
});

test.describe('flag off', () => {
  test.skip(flagOn, 'runs with LOYALTY_CAMPAIGNS_FLAG=false');
  test('no page, no menu entry and nothing requested', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', r => { if (r.url().includes('/loyalty/')) calls.push(r.url()); });
    await page.addInitScript(() => { localStorage.setItem('token', 'x'); localStorage.setItem('user', JSON.stringify({ id: 'e2e_owner', userType: 'gym_operator', displayName: 'E2E Owner' })); });
    await page.goto('/owner/campaigns');
    await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reward campaigns', exact: true })).toHaveCount(0);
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

  test('access: staff without permission, redeem-only staff and a gym that is not enabled (direct URLs too)', async ({ page, browser }) => {
    for (const c of [plainC(), redeemerC()]) {
      const ctx = await browser.newContext(); const p = await ctx.newPage();
      const calls: string[] = [];
      p.on('request', r => { if (r.url().startsWith(API) && r.url().includes('/loyalty/')) calls.push(r.url()); });
      await signIn(p, c);
      await p.goto('/owner/campaigns?new=1');
      await expect(p.getByText("You can't manage reward campaigns")).toBeVisible();
      await p.goto('/owner/campaigns?c=lcp_anything&edit=1');
      await expect(p.getByText("You can't manage reward campaigns")).toBeVisible();
      await expect(p.getByRole('link', { name: 'Reward campaigns', exact: true })).toHaveCount(0);
      expect(calls, 'no campaign request from a person without the permission').toEqual([]);
      if (c.sub === S.redeemer) await shot(p, 'en-00-redeem-only-no-access');
      await ctx.close();
    }
    // the server refuses them too (the screen is not the only gate)
    expect((await api('GET', `/owner/loyalty/gyms/${S.gymA}/campaign-settings`, redeemerC())).status).toBe(403);
    expect((await api('POST', `/owner/loyalty/gyms/${S.gymA}/campaigns`, plainC(), draftBody(['direct']))).status).toBe(403);
    // an owner whose gym is not switched on
    await signIn(page, { sub: S.offOwner, userType: 'gym_operator', gymIds: [S.gymOff] });
    await open(page);
    await expect(page.getByText('Reward campaigns are not switched on for this gym yet')).toBeVisible();
    await noRawText(page);
  });

  test('manager: first-campaign guide, example, combined audience, welcome stamps, cost planner, bilingual preview, send to owner', async ({ page }) => {
    await signIn(page, managerC());
    await page.goto('/dashboard');
    await page.getByRole('link', { name: 'Reward campaigns', exact: true }).first().click();
    await expect(page.getByTestId('pc-page')).toBeVisible();
    await pickGym(page, S.gymA);
    await expect(page.getByTestId('pc-first')).toBeVisible();
    await expect(page.getByTestId('pc-role')).toContainText('You are a manager');
    await noRawText(page);
    await shot(page, 'en-01-dashboard-empty');
    await page.getByTestId('pc-new').click();
    // 1 start
    await expect(page.getByTestId('pc-step-title')).toHaveText('Start');
    await expect(page.getByTestId('pc-step-title')).toBeFocused();
    await page.getByTestId('pc-objective').selectOption('attendance');
    await page.getByLabel(/Reward regular visitors/).check();
    await expect(page.getByText('Example used: Reward regular visitors.', { exact: false })).toBeVisible();
    await shot(page, 'en-02-start');
    await page.getByTestId('pc-next').click();
    // 2 basics
    await page.getByTestId('pc-name-en').fill('Visit 10 times');
    await page.getByTestId('pc-name-sw').fill('Tembelea mara 10');
    await page.getByTestId('pc-desc-en').fill('Get a stamp every time you visit. Collect 10 stamps for a free towel.');
    await page.getByTestId('pc-desc-sw').fill('Pata muhuri kila unapotembelea. Kusanya mihuri 10 upate taulo bure.');
    await shot(page, 'en-03-basics');
    await page.getByTestId('pc-next').click();
    // 3 who can join — the example chose "both"
    await expect(page.getByLabel(/^Both/)).toBeChecked();
    await expect(page.getByTestId('pc-who-rules')).toContainText('Your members can join while their membership is active.');
    await expect(page.getByTestId('pc-who-rules')).toContainText('A FitFlex Pass visitor can join after 1 visit(s) to your gym in the last 30 days.');
    await page.getByTestId('pc-pass-more').click();
    await page.getByTestId('pc-pass-visits').selectOption('2');
    await expect(page.getByTestId('pc-who-rules')).toContainText('after 2 visit(s)');
    await page.getByTestId('pc-welcome').selectOption('1');
    await expect(page.getByText('Example: with 2 welcome stamps')).toBeVisible();
    await shot(page, 'en-04-who');
    await page.getByTestId('pc-next').click();
    // 4 stamps and reward
    await expect(page.getByTestId('pc-stamps')).toHaveValue('10');
    await page.getByTestId('pc-reward-en').fill('FitFlex towel');
    await page.getByTestId('pc-reward-sw').fill('Taulo ya FitFlex');
    await page.getByTestId('pc-reward-desc-en').fill('One FitFlex gym towel');
    await page.getByTestId('pc-reward-desc-sw').fill('Taulo moja ya gym ya FitFlex');
    await page.getByTestId('pc-terms-en').fill('Collect your reward at reception during opening hours.');
    await page.getByTestId('pc-terms-sw').fill('Chukua zawadi yako mapokezi wakati wa saa za kazi.');
    await shot(page, 'en-05-reward');
    await page.getByTestId('pc-next').click();
    // 5 rewards, dates and the cost planner
    await page.getByTestId('pc-inventory').fill('40');
    await page.getByTestId('pc-cost').fill('8000');
    await expect(page.getByTestId('pc-calc-max')).toHaveText('TZS 320,000');
    await expect(page.getByTestId('pc-calc-expected')).toHaveText('TZS 160,000');
    await page.getByRole('button', { name: '25%' }).click();
    await expect(page.getByTestId('pc-calc-expected')).toHaveText('TZS 80,000');
    await expect(page.getByText('It is not a FitFlex charge, invoice or payment.', { exact: false })).toBeVisible();
    await shot(page, 'en-06-dates-cost');
    const lastTyped = await page.getByTestId('pc-end').inputValue();
    // 6 preview (saves first)
    await page.getByTestId('pc-next').click();
    await expect(page.getByTestId('pc-preview')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('edit')).toBe('1');
    C.main = new URL(page.url()).searchParams.get('c')!;
    await expect(page.getByTestId('pc-check')).toHaveAttribute('data-valid', 'true');
    await expect(page.getByTestId('pc-pv-name')).toHaveText('Visit 10 times');
    await expect(page.locator('[data-id="E3_direct_member"]')).toHaveAttribute('data-eligible', 'true');
    await expect(page.locator('[data-id="E1_pass_visits_in_window"]')).toHaveAttribute('data-eligible', 'true');
    await expect(page.locator('[data-id="E5_old_visits_only"]')).toHaveAttribute('data-eligible', 'false');
    await expect(page.locator('[data-id="E5_old_visits_only"]')).toContainText('not enough recent visits');
    await expect(page.locator('[data-id="E5b_old_visits_plus_one_new"]')).toHaveAttribute('data-eligible', 'false'); // D-R102: one new visit is not enough
    await expect(page.getByTestId('pc-preview')).not.toContainText('8000');
    await expect(page.getByTestId('pc-preview')).not.toContainText('8,000');
    await noRawText(page);
    await shot(page, 'en-07-preview-en');
    await page.getByRole('button', { name: 'Swahili', exact: true }).click();
    await expect(page.getByTestId('pc-pv-name')).toHaveText('Tembelea mara 10');
    await shot(page, 'en-08-preview-sw');
    // the server has exactly what was typed
    const d = (await api('GET', `/owner/loyalty/gyms/${S.gymA}/campaigns/${C.main}`, ownerC())).body.campaign;
    expect(d.openTerms).toMatchObject({ objective: 'attendance', eligibleCategories: ['direct', 'platform_pass'], passVisitsRequired: 2, passWindowDays: 30, welcomeCredits: 1, stampsRequired: 10, estimatedCostTzs: 8000 });
    expect(d.inventoryTotal).toBe(40);
    expect(new Date(+new Date(d.endsAt) - 1 + 3 * 3_600_000).toISOString().slice(0, 10), 'the last day typed is the last day stored').toBe(lastTyped);
    // continue to review → send to the owner
    await page.getByTestId('pc-done').click();
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'draft');
    await expect(page.getByTestId('pc-submit')).toHaveCount(0); // owners only
    await page.getByTestId('pc-ho-note').fill('Ready when you are');
    await page.getByTestId('pc-ho-send').click();
    await expect(page.getByTestId('pc-d-msg')).toHaveText('Sent to the owner. They will find it in their notices.');
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'with_owner');
    await expect(page.getByTestId('pc-ho-waiting')).toBeVisible();
    await shot(page, 'en-09-manager-handover');
  });

  test('owner: notice, review, return for changes; manager fixes and sends again; owner submits to FitFlex', async ({ page, browser }) => {
    await signIn(page, ownerC());
    await open(page);
    await pickGym(page, S.gymA);
    await expect(page.getByTestId('pc-role')).toContainText('You are the owner');
    const notice = page.locator('[data-testid="pc-notice"][data-kind="handover_ready"]').first();
    await expect(notice).toContainText('Neema E2E Manager sent a campaign for you to review');
    await shot(page, 'en-10-owner-dashboard-notice');
    await notice.getByRole('button', { name: 'Open campaign' }).click();
    await expect(page.getByTestId('pc-ho-from')).toContainText('Neema E2E Manager prepared this campaign for you.');
    await expect(page.getByTestId('pc-ho-from')).toContainText('Ready when you are');
    await expect(page.getByTestId('pc-return')).toBeDisabled();
    await page.getByTestId('pc-return-reason').fill('Please make the towel reward 8 visits');
    await shot(page, 'en-11-owner-review');
    await page.getByTestId('pc-return').click();
    await expect(page.getByTestId('pc-d-msg')).toHaveText('Sent back to the manager.');

    // the manager sees it, changes the draft and sends it again
    const mctx = await browser.newContext(); const m = await mctx.newPage();
    await signIn(m, managerC());
    await open(m);
    await pickGym(m, S.gymA);
    await expect(m.locator('[data-testid="pc-notice"][data-kind="handover_returned"]').first()).toBeVisible();
    await open(m, `?g=${S.gymA}&c=${C.main}`);
    await expect(m.getByTestId('pc-ho-returned')).toContainText('Please make the towel reward 8 visits');
    await shot(m, 'en-12-manager-returned');
    await m.getByTestId('pc-edit').click();
    await m.getByRole('button', { name: /^4\. Stamps and reward$/ }).click();
    await m.getByTestId('pc-stamps').fill('8');
    await m.getByTestId('pc-save').click();
    await expect(m.getByTestId('pc-msg')).toHaveText('Draft saved');
    await m.getByRole('button', { name: /^6\. Preview$/ }).click();
    await expect(m.getByTestId('pc-check')).toHaveAttribute('data-valid', 'true');
    await m.getByTestId('pc-done').click();
    await m.getByTestId('pc-ho-send').click();
    await expect(m.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'with_owner');
    await mctx.close();

    // the owner submits
    await open(page, `?g=${S.gymA}&c=${C.main}`);
    await page.getByTestId('pc-submit').click();
    await expect(page.getByText('You cannot change it while FitFlex is reviewing it.', { exact: false })).toBeVisible();
    await shot(page, 'en-13-owner-submit-confirm');
    await page.getByTestId('pc-submit-confirm').click();
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'with_fitflex');
    await expect(page.getByTestId('pc-pending')).toBeVisible();
    await expect(page.getByTestId('pc-actions')).toHaveCount(0); // nothing to change while FitFlex reviews it
    await noRawText(page);
    await shot(page, 'en-14-with-fitflex');
  });

  test('approval tracking: FitFlex asks for changes, the owner fixes and resubmits, FitFlex approves', async ({ page }) => {
    const cur = async () => (await api('GET', `/admin/loyalty/campaigns/${C.main}`, adminC())).body.campaign;
    let c = await cur();
    const rej = await api('POST', `/admin/loyalty/campaigns/${C.main}/reject`, adminC(), { version: c.version, reasonCategory: 'information_unclear', reason: 'Two small changes', requiredChanges: [{ field: 'terms', message: 'Say which reception desk' }] });
    expect(rej.status, JSON.stringify(rej.body)).toBe(200);
    await signIn(page, ownerC());
    await open(page, `?g=${S.gymA}&c=${C.main}`);
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'changes_requested');
    await expect(page.getByTestId('pc-changes')).toContainText('Say which reception desk');
    // D-R129: the change names its field in words and leads straight to it in the editor
    const asked = page.getByTestId('pc-changes-item').first();
    await expect(asked).toHaveAttribute('data-field', 'terms');
    await noRawText(page);
    await shot(page, 'en-15-changes-requested');
    await page.getByTestId('pc-changes-goto').first().click();
    await expect(page.getByTestId('pc-asked').first()).toContainText('Say which reception desk');
    await expect(page.getByTestId('pc-terms-en')).toBeVisible(); // the editor opened on the step that holds the field
    await shot(page, 'en-15b-changes-goto-field');
    await page.getByTestId('pc-terms-en').fill('Collect your reward at the main reception desk during opening hours.');
    await page.getByTestId('pc-terms-sw').fill('Chukua zawadi yako kwenye dawati kuu la mapokezi wakati wa saa za kazi.');
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-msg')).toHaveText('Draft saved');
    await page.getByRole('button', { name: /^6\. Preview$/ }).click();
    await page.getByTestId('pc-done').click();
    await page.getByTestId('pc-submit').click();
    await page.getByTestId('pc-submit-confirm').click();
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'with_fitflex');
    c = await cur();
    // F-1 / D-R112 (functions#490): a reviewer who asked for changes never becomes the author of the editable copy, so the
    // same independent reviewer may approve the corrected submission (genuine self-approval stays refused in the backend specs).
    const ok = await api('POST', `/admin/loyalty/campaigns/${C.main}/approve`, adminC(), { version: c.version, passExposureAcknowledged: true, passExposureNote: 'Pilot exposure reviewed (synthetic)' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    await page.reload();
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'approved');
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByTestId('pc-history')).toContainText('FitFlex Team');
    await shot(page, 'en-16-approved-history');
    await open(page);
    await pickGym(page, S.gymA);
    await expect(page.locator(`[data-testid="pc-row"][data-id="${C.main}"]`)).toContainText('Approved, starts soon');
    await shot(page, 'en-17-dashboard-approved');
  });

  test('direct-only and Pass-only campaigns: who can join is explained and the preview matches', async ({ page }) => {
    await signIn(page, ownerC());
    await open(page);
    await pickGym(page, S.gymB);
    await page.getByTestId('pc-new').click();
    await page.getByLabel(/Welcome back/).check();
    await page.getByTestId('pc-next').click();
    for (const [k, v] of [['pc-name-en', 'Welcome back'], ['pc-name-sw', 'Karibu tena'], ['pc-desc-en', 'Come back four times'], ['pc-desc-sw', 'Rudi mara nne']]) await page.getByTestId(k).fill(v);
    await page.getByTestId('pc-next').click();
    await expect(page.getByLabel(/^My gym members/)).toBeChecked();
    await expect(page.getByTestId('pc-who-rules')).not.toContainText('FitFlex Pass visitor can join');
    await expect(page.getByTestId('pc-welcome-off')).toHaveCount(0);
    await page.getByTestId('pc-next').click();
    for (const [k, v] of [['pc-reward-en', 'Protein shake'], ['pc-reward-sw', 'Kinywaji cha protini'], ['pc-reward-desc-en', 'One shake'], ['pc-reward-desc-sw', 'Kinywaji kimoja'],
      ['pc-terms-en', 'One per member.'], ['pc-terms-sw', 'Moja kwa kila mwanachama.']]) await page.getByTestId(k).fill(v);
    await page.getByTestId('pc-next').click();
    await page.getByTestId('pc-cost').fill('6000');
    await page.getByTestId('pc-next').click();
    await expect(page.getByTestId('pc-preview')).toBeVisible();
    C.directOnly = new URL(page.url()).searchParams.get('c')!;
    await expect(page.locator('[data-id="E3_direct_member"]')).toHaveAttribute('data-eligible', 'true');
    await expect(page.locator('[data-id="E1_pass_visits_in_window"]')).toHaveAttribute('data-eligible', 'false');
    await expect(page.locator('[data-id="E1_pass_visits_in_window"]')).toContainText('this kind of membership is not included');
    await shot(page, 'en-18-direct-only-preview');
    // Pass-only, made through the API, previewed in the portal
    const p = await api('POST', `/owner/loyalty/gyms/${S.gymB}/campaigns`, ownerC(), draftBody(['platform_pass'], { passVisitsRequired: 2, passWindowDays: 14 }));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    C.passOnly = p.body.campaign.id;
    await open(page, `?g=${S.gymB}&c=${C.passOnly}`);
    await page.getByRole('tab', { name: 'Preview' }).click();
    await expect(page.locator('[data-id="E1_pass_visits_in_window"]')).toHaveAttribute('data-eligible', 'true');
    await expect(page.locator('[data-id="E3_direct_member"]')).toHaveAttribute('data-eligible', 'false');
    await expect(page.getByTestId('pc-preview')).toContainText('A FitFlex Pass visitor can join after 2 visit(s) to your gym in the last 14 days.');
    await shot(page, 'en-19-pass-only-preview');
  });

  test('draft recovery after a refresh, and two people editing the same draft', async ({ page, browser }) => {
    await signIn(page, ownerC());
    const endBefore = (await api('GET', `/owner/loyalty/gyms/${S.gymB}/campaigns/${C.directOnly}`, ownerC())).body.campaign.endsAt;
    await open(page, `?g=${S.gymB}&c=${C.directOnly}&edit=1`);
    await page.getByRole('button', { name: /^2\. Basics$/ }).click();
    await page.getByTestId('pc-name-en').fill('Welcome back, friend');
    await expect(page.getByTestId('pc-save-state')).toHaveText('You have changes that are not saved yet.');
    await page.waitForTimeout(700); // the browser copy is written after a short pause
    await page.reload();
    await expect(page.getByTestId('pc-recover')).toBeVisible();
    await shot(page, 'en-20-recovery');
    await page.getByTestId('pc-recover-use').click();
    await page.getByRole('button', { name: /^2\. Basics$/ }).click();
    await expect(page.getByTestId('pc-name-en')).toHaveValue('Welcome back, friend');
    // the manager saves the same draft in the meantime
    const cur = (await api('GET', `/owner/loyalty/gyms/${S.gymB}/campaigns/${C.directOnly}`, managerC())).body.campaign;
    const other = await api('PUT', `/owner/loyalty/gyms/${S.gymB}/campaigns/${C.directOnly}/draft`, managerC(), { version: cur.version, stampsRequired: 5 });
    expect(other.status, JSON.stringify(other.body)).toBe(200);
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-conflict')).toBeVisible();
    await shot(page, 'en-21-conflict');
    await page.getByTestId('pc-conflict-load').click();
    await expect(page.getByTestId('pc-recover')).toBeVisible(); // my changes are still offered
    await page.getByTestId('pc-recover-use').click();
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-msg')).toHaveText('Draft saved');
    const after = (await api('GET', `/owner/loyalty/gyms/${S.gymB}/campaigns/${C.directOnly}`, ownerC())).body.campaign.openTerms;
    expect(after.name.en).toBe('Welcome back, friend');
    // saving without touching the dates keeps the same last day (the end date must not creep forward on each save)
    expect((await api('GET', `/owner/loyalty/gyms/${S.gymB}/campaigns/${C.directOnly}`, ownerC())).body.campaign.endsAt).toBe(endBefore);
    void browser;
  });

  test('API failure and retry: the dashboard and a save', async ({ page }) => {
    await signIn(page, ownerC());
    let fail = true;
    await page.route('**/campaign-overview', r => (fail ? r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"loyalty_unavailable"}' }) : r.continue()));
    await open(page);
    await pickGym(page, S.gymB);
    await expect(page.getByTestId('pc-dash-error')).toHaveText('Something went wrong. Please try again.');
    await shot(page, 'en-22-api-failure');
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('pc-dashboard')).toBeVisible();
    await open(page, `?g=${S.gymB}&c=${C.directOnly}&edit=1`);
    await page.getByRole('button', { name: /^2\. Basics$/ }).click();
    await page.getByTestId('pc-desc-en').fill('Come back four times this season');
    await page.route('**/draft', r => r.abort('internetdisconnected'));
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-msg')).toHaveText('Your changes were not saved. They are kept in this browser, so you can try again.');
    await page.unroute('**/draft');
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-msg')).toHaveText('Draft saved');
  });

  test('D-R114: phone and tablet widths (320–768), 200% text, compact progress and step picker, banner never over the actions, Swahili screens', async ({ page }) => {
    await signIn(page, ownerC(), 'sw');
    const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    /** The fixed environment strip never covers Back / Continue (bounding boxes do not overlap). */
    const actionsClear = async () => {
      const banner = await page.getByTestId('env-banner').boundingBox();
      const bar = await page.getByTestId('pc-actions').boundingBox();
      return !banner || !bar || bar.y + bar.height <= banner.y + 0.5;
    };
    for (const [w, h] of [[320, 640], [360, 740], [390, 844], [430, 932], [768, 1024]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await open(page);
      await pickGym(page, S.gymA);
      await expect(page.getByTestId('pc-dashboard')).toBeVisible();
      expect(await noSideways(), `${w}: dashboard, no sideways scrolling`).toBe(true);
      await noRawText(page);
      await shot(page, `sw-${w}-dashboard`);
      await open(page, `?g=${S.gymB}&c=${C.directOnly}&edit=1`);
      await expect(page.getByTestId('pc-step-title')).toBeVisible();
      await page.waitForLoadState('networkidle');
      const narrow = w < 640;
      await expect(page.getByTestId('pc-steps-compact')).toBeVisible({ visible: narrow });
      await expect(page.getByTestId('pc-steps')).toBeVisible({ visible: !narrow });
      // an existing draft opens on step 2; walk 1 → 5 so every move is a real step change
      for (const [i, step] of (['start', 'basics', 'who', 'reward', 'dates'] as const).entries()) {
        if (narrow) {
          await page.getByTestId('pc-step-select').selectOption(step);
          await expect(page.getByTestId('pc-step-of')).toContainText(`Hatua ${i + 1} kati ya 6`);
          await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(i + 1));
        } else {
          await page.getByRole('button', { name: new RegExp(`^${i + 1}\\. `) }).click();
        }
        await expect(page.getByTestId('pc-step-title')).toBeFocused();
        expect(await noSideways(), `${w} ${step}`).toBe(true);
        expect(await actionsClear(), `${w} ${step}: the environment strip is not over the actions`).toBe(true);
        await noRawText(page);
        await shot(page, `sw-${w}-step-${i + 1}`);
      }
      // Back / Continue work from the bar
      await page.getByTestId('pc-prev').click();
      await expect(page.getByTestId('pc-step-title')).toHaveText('Mihuri na zawadi');
      await page.getByTestId('pc-next').click();
      await expect(page.getByTestId('pc-step-title')).toHaveText('Zawadi na tarehe');
      // a focused field is scrolled clear of the sticky bar (on-screen keyboard)
      if (narrow) {
        await page.getByTestId('pc-step-select').selectOption('basics');
        const field = page.getByTestId('pc-name-en');
        await field.focus();
        const fb = await field.boundingBox(); const bar = await page.getByTestId('pc-actions').boundingBox();
        expect(!fb || !bar || fb.y + fb.height <= bar.y + 1, `${w}: focused field above the action bar`).toBe(true);
      }
      // 200% text: still no sideways scrolling, actions still reachable and clear of the strip
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await page.waitForTimeout(200);
      expect(await noSideways(), `${w} at 200% text`).toBe(true);
      await expect(page.getByTestId('pc-next')).toBeVisible();
      expect(await actionsClear(), `${w} at 200%: strip clear of the actions`).toBe(true);
      await shot(page, `sw-${w}-text-200`);
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    }
    // Save and exit: keeps the change and returns to the campaigns
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, `?g=${S.gymB}&c=${C.directOnly}&edit=1`);
    await page.getByTestId('pc-step-select').selectOption('basics');
    const nameField = page.getByTestId('pc-name-en');
    const kept = `Direct only ${Date.now() % 100000}`;
    await nameField.fill(kept);
    await page.getByTestId('pc-save-exit').click();
    await expect(page.getByTestId('pc-detail')).toBeVisible();   // an existing draft returns to its own page
    await shot(page, 'sw-360-save-and-exit');
    const saved = (await api('GET', `/owner/loyalty/gyms/${S.gymB}/campaigns/${C.directOnly}`, ownerC())).body.campaign;
    expect(JSON.stringify(saved.openTerms ?? saved.currentTerms)).toContain(kept);
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, `?g=${S.gymB}&c=${C.directOnly}&edit=1`);
    // every form control has a name a screen reader can read
    for (const step of ['1', '2', '3', '4', '5']) {
      await page.getByRole('button', { name: new RegExp(`^${step}\\. `) }).click();
      const unnamed = await page.evaluate(() => [...document.querySelectorAll('[data-testid="pc-builder"] input, [data-testid="pc-builder"] select, [data-testid="pc-builder"] textarea')]
        .filter(el => !(el as HTMLInputElement).labels?.length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')).map(el => el.outerHTML.slice(0, 80)));
      expect(unnamed, `step ${step}`).toEqual([]);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByTestId('pc-step-title')).toBeFocused();
    }
    // the current step is announced; the next button is reachable by keyboard
    await expect(page.locator('[aria-current="step"]')).toHaveCount(1);
    await page.getByTestId('pc-next').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('pc-step-title')).toHaveText('Hakiki');
    await noRawText(page);
  });

  test('M7-3 item 26: the owner gives and removes "Manage reward campaigns"; other permissions are kept; removal applies at the next call', async ({ page, browser }) => {
    await signIn(page, ownerC());
    await page.goto('/owner/manage');
    await page.getByTestId(`owner-staff-edit-${S.plain}`).click();
    const box = page.getByTestId('owner-staff-scope-loyalty_manage');
    await expect(box).toBeVisible();
    await expect(box).not.toBeChecked();
    await expect(page.getByTestId('owner-staff-loyalty-note')).toBeVisible();
    await shot(page, 'en-20-permission-grant');
    await box.check();
    await page.getByTestId('owner-staff-edit-submit').click();
    await expect(page.getByTestId('owner-staff-edit-dialog')).toHaveCount(0);
    const granted = (await api('GET', '/owner/staff', ownerC())).body as { id: string; aclPermissions: string[] }[] | { staff: { id: string; aclPermissions: string[] }[] };
    const rows = Array.isArray(granted) ? granted : granted.staff;
    expect([...rows.find(r => r.id === S.plain)!.aclPermissions].sort(), 'other permissions are kept').toEqual(['checkins', 'loyalty_manage', 'members']);
    // after signing in again the person has the menu entry and the campaigns page
    const withManage = { ...plainC(), aclPermissions: ['checkins', 'members', 'loyalty_manage'] };
    const ctx = await browser.newContext(); const staff = await ctx.newPage();
    await signIn(staff, withManage);
    await staff.goto('/owner/campaigns');
    await expect(staff.getByTestId('pc-page')).toBeVisible();
    await expect(staff.getByRole('link', { name: 'Reward campaigns', exact: true })).toBeVisible();
    expect((await api('GET', `/owner/loyalty/gyms/${S.gymA}/campaign-settings`, withManage)).status).toBe(200);
    // the owner removes it; the still-open session is refused at its next call (the server reads the account, not the token)
    await page.getByTestId(`owner-staff-edit-${S.plain}`).click();
    await page.getByTestId('owner-staff-scope-loyalty_manage').uncheck();
    await page.getByTestId('owner-staff-edit-submit').click();
    await expect(page.getByTestId('owner-staff-edit-dialog')).toHaveCount(0);
    expect((await api('GET', `/owner/loyalty/gyms/${S.gymA}/campaign-settings`, withManage)).status).toBe(403);
    await staff.reload();
    await expect(staff.getByTestId('pc-dashboard')).toHaveCount(0);
    await shot(staff, 'en-21-permission-removed');
    await ctx.close();
    // a manager cannot change staff permissions (owner-only page and route)
    expect((await api('PUT', `/owner/staff/${S.plain}`, managerC(), { aclPermissions: ['checkins', 'members', 'loyalty_manage'] })).status).toBeGreaterThanOrEqual(401);
  });

  test('partner cost privacy: the member preview and member-facing answers carry no cost or inventory figure', async () => {
    const pv = await api('POST', `/owner/loyalty/gyms/${S.gymA}/campaigns/${C.main}/member-preview`, ownerC(), {});
    expect(pv.status).toBe(200);
    const txt = JSON.stringify(pv.body);
    expect(txt).not.toMatch(/estimatedCost|costTzs|inventoryTotal|committed|available|8000/i); // a rule name such as inventory.limited_places carries no figure
    expect(txt).not.toMatch(/"(inventory|cost)[A-Za-z]*":\s*\d/);
    // a member (not of this gym's staff) cannot read the campaign at all through the partner API
    const member = await api('GET', `/owner/loyalty/gyms/${S.gymA}/campaign-settings`, { sub: 'usr_e2e_member', userType: 'member' });
    expect([401, 403]).toContain(member.status);
  });
});
