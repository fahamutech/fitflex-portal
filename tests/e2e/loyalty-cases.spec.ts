// FitFlex Rewards · M6b reward cases for FitFlex staff (playwright.loyalty-cases.config.ts). Synthetic data on an isolated
// test database; nothing here touches a live system.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CASES_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.LC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[] };
type Seed = { run: string; gymId: string; staff: string; admins: Record<'viewer' | 'decider' | 'decider2' | 'linked', string>; cases: { a: { id: string; reference: string; rewardId: string }; b: { id: string; reference: string }; c: { id: string; reference: string } } };
let S: Seed;

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const admin = (id: string, acl: string[]): Claims => ({ sub: id, userType: 'admin', portalUser: true, aclPermissions: acl });
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l); },
    [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: 'E2E Staff', email: 's@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
}
async function sql(text: string, values: unknown[]) {
  const db = new (backendRequire()('pg').Client)({ connectionString: process.env.FITFLEX_E2E_DATABASE_URL }); await db.connect();
  try { return await db.query(text, values); } finally { await db.end(); }
}
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
const openCase = async (page: Page, id: string) => { await page.goto(`/admin/loyalty-cases?case=${id}`); await expect(page.getByTestId('lc-case')).toBeVisible(); };

test.describe('flag off', () => {
  test.skip(flagOn, 'runs with LOYALTY_CASES_FLAG=false');
  test('the page is not found, the menu has no entry and nothing is requested', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', r => { if (r.url().includes('/loyalty/')) calls.push(r.url()); });
    await signIn(page, admin('e2e_lc_off', ['loyalty', 'loyalty_redemption_admin']));
    await page.goto('/admin/loyalty-cases');
    await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByRole('link', { name: 'Reward cases' })).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(() => {
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-cases-seed.mjs')], { env: { ...process.env, LOYALTY_CODE_HMAC_KEYS: process.env.LC_CODE_KEYS }, encoding: 'utf8', timeout: 120_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });

  test('queue: menu entry, views, search, filters; a viewer sees evidence but cannot decide', async ({ page }) => {
    await signIn(page, admin(S.admins.viewer, ['loyalty']));
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Trust and content' }).click(); // the menu group starts closed
    await page.getByRole('link', { name: 'Reward cases' }).click();
    await expect(page.getByTestId('lc-queue')).toBeVisible();
    await page.getByTestId('lc-search').fill(S.cases.a.reference.toLowerCase());
    await expect(page.getByTestId('lc-row')).toHaveCount(1);
    await shot(page, '01-queue-search');
    await page.getByTestId('lc-search').fill('');
    await page.getByTestId('lc-view-resolved').click();
    await expect(page.getByTestId('lc-row').filter({ hasText: S.cases.c.reference })).toBeVisible();
    await page.getByTestId('lc-view-active').click();
    await page.getByTestId('lc-origin').selectOption('partner');
    await expect(page.getByTestId('lc-row').filter({ hasText: S.cases.a.reference })).toBeVisible();
    await expect(page.getByTestId('lc-row').filter({ hasText: S.cases.b.reference })).toHaveCount(0);
    await page.getByTestId('lc-row').filter({ hasText: S.cases.a.reference }).getByTestId('lc-open').click();
    await expect(page.getByTestId('lc-case')).toBeVisible();
    await expect(page.getByTestId('lc-submission')).toHaveCount(2);
    await expect(page.getByText('Gave the towel to the wrong Amina at the desk.')).toBeVisible();
    await expect(page.getByText('I was not at the gym that afternoon.')).toBeVisible();
    await expect(page.getByTestId('lc-decide-open')).toBeDisabled();
    await expect(page.getByTestId('lc-cannot-decide')).toContainText('does not have the permission');
    const html = await page.content();
    expect(html).not.toMatch(/codeHash|tokenHash|hmac/i);
    await shot(page, '02-case-viewer');
    await page.getByTestId('lc-back').click();
    await expect(page.getByTestId('lc-queue')).toBeVisible();
  });

  test('case work: assign, note, ask the member for information, escalate (request kept); a gym-linked admin is told why they cannot decide', async ({ page, browser }) => {
    await signIn(page, admin(S.admins.decider, ['loyalty', 'loyalty_redemption_admin']));
    await openCase(page, S.cases.b.id);
    await page.getByTestId('lc-assign-me').click();
    await expect(page.getByTestId('lc-unassign')).toBeVisible();
    await page.getByTestId('lc-note-input').fill('Called the desk; they will check the stock sheet.');
    await page.getByTestId('lc-note-add').click();
    await expect(page.getByTestId('lc-note')).toContainText('stock sheet');
    await page.getByTestId('lc-ask-open').click();
    await page.getByTestId('lc-ask-confirm').click();
    await expect(page.getByTestId('lc-ask').getByText('Required').first()).toBeVisible();
    await page.getByTestId('lc-ask').getByLabel('The member').check();
    await page.getByTestId('lc-ask-message').fill('Which day and time were you at the gym?');
    await page.getByTestId('lc-ask-confirm').click();
    await expect(page.getByTestId('lc-ask')).toHaveCount(0);
    await expect(page.getByText('Waiting for information').first()).toBeVisible();
    await shot(page, '03-case-waiting');
    // A4: escalating keeps the outstanding request on screen (and for the member).
    await page.getByTestId('lc-escalate-open').click();
    await page.getByTestId('lc-escalate-reason').fill('Needs a supervisor to check the stock sheet');
    await page.getByTestId('lc-escalate-confirm').click();
    await expect(page.getByTestId('lc-escalate')).toHaveCount(0);
    await expect(page.getByTestId('lc-info-outstanding')).toContainText('The member');
    const other = await browser.newContext({ timezoneId: 'Africa/Dar_es_Salaam' }); const p2 = await other.newPage();
    await signIn(p2, admin(S.admins.linked, ['loyalty', 'loyalty_redemption_admin']));
    await openCase(p2, S.cases.b.id);
    await expect(p2.getByTestId('lc-cannot-decide')).toContainText('linked to this gym');
    await expect(p2.getByTestId('lc-decide-open')).toBeDisabled();
    await other.close();
  });

  test('decision: a concurrent change is caught and reloaded; then approval restores the reward atomically', async ({ page }) => {
    const me = admin(S.admins.decider, ['loyalty', 'loyalty_redemption_admin']);
    await signIn(page, me);
    await openCase(page, S.cases.a.id);
    await page.getByTestId('lc-decide-open').click();
    await page.getByTestId('lc-outcome-correction_approved').check();
    await expect(page.getByTestId('lc-decide').getByText(/does not take back anything the gym handed over/)).toBeVisible();
    await page.getByTestId('lc-decide-fault').selectOption('partner');
    await page.getByTestId('lc-decide-reason').fill('Desk log and member statement agree: wrong member was given the towel.');
    await page.getByTestId('lc-decide-member-message').fill('We restored your towel reward.');
    await shot(page, '04-decide-dialog');
    // Someone else changes the case meanwhile.
    const v = (await api('GET', `/admin/loyalty/redemption-cases/${S.cases.a.id}`, me)).body.case.version;
    expect((await api('POST', `/admin/loyalty/redemption-cases/${S.cases.a.id}/assign`, admin(S.admins.decider2, ['loyalty', 'loyalty_redemption_admin']), { assigneeId: 'me', version: v })).status).toBe(200);
    await page.getByTestId('lc-decide-confirm').click();
    await expect(page.getByTestId('lc-decide-error')).toContainText('changed this case');
    expect((await sql('select status from "LoyaltyReward" where id = $1', [S.cases.a.rewardId])).rows[0].status).toBe('redeemed');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.reload();
    await expect(page.getByText('Halima Reviewer').first()).toBeVisible();
    await page.getByTestId('lc-decide-open').click();
    await page.getByTestId('lc-outcome-correction_approved').check();
    await page.getByTestId('lc-decide-fault').selectOption('partner');
    await page.getByTestId('lc-decide-reason').fill('Desk log and member statement agree: wrong member was given the towel.');
    await page.getByTestId('lc-decide-confirm').click();
    await expect(page.getByTestId('lc-decide')).toHaveCount(0);
    await expect(page.getByText('Approved: reward restored').first()).toBeVisible();
    await expect(page.getByText('Available to use')).toBeVisible();
    const rows = await sql('select r.status as reward, d.status as redemption, (select count(*) from "LoyaltyRedemptionCorrection" k where k."rewardId" = r.id)::int as corrections from "LoyaltyReward" r join "LoyaltyRedemption" d on d."rewardId" = r.id where r.id = $1', [S.cases.a.rewardId]);
    expect(rows.rows[0]).toEqual({ reward: 'issued', redemption: 'corrected', corrections: 1 });
    await expect(page.getByTestId('lc-decide-open')).toHaveCount(0);
    await shot(page, '05-case-decided');
  });

  test('appeal: exceptional appeal of a rejected case; the original decider cannot decide it, another reviewer can', async ({ page, browser }) => {
    await signIn(page, admin(S.admins.viewer, ['loyalty']));
    await openCase(page, S.cases.c.id);
    await expect(page.getByText('Rejected').first()).toBeVisible();
    await page.getByTestId('lc-appeal-open').click();
    await page.getByTestId('lc-appeal-explanation').fill('Member sent a photo of a different towel; reviewing again.');
    await page.getByTestId('lc-appeal-confirm').click();
    await expect(page.getByText('Appeal').first()).toBeVisible();
    await expect(page.getByTestId('lc-case')).toContainText('Exceptional');
    const appealUrl = page.url();
    const first = await browser.newContext({ timezoneId: 'Africa/Dar_es_Salaam' }); const p1 = await first.newPage();
    await signIn(p1, admin(S.admins.decider, ['loyalty', 'loyalty_redemption_admin']));
    await p1.goto(appealUrl);
    await expect(p1.getByTestId('lc-cannot-decide')).toContainText('decided the original case');
    await first.close();
    const second = await browser.newContext({ timezoneId: 'Africa/Dar_es_Salaam' }); const p2 = await second.newPage();
    await signIn(p2, admin(S.admins.decider2, ['loyalty', 'loyalty_redemption_admin']));
    await p2.goto(appealUrl);
    await p2.getByTestId('lc-decide-open').click();
    await expect(p2.getByTestId('lc-outcome-correction_approved')).toHaveCount(0);
    await p2.getByTestId('lc-outcome-appeal_rejected').check();
    await p2.getByTestId('lc-decide-fault').selectOption('member');
    await p2.getByTestId('lc-decide-reason').fill('Photo shows the reward described in the terms.');
    await p2.getByTestId('lc-decide-confirm').click();
    await expect(p2.getByText('Appeal rejected').first()).toBeVisible();
    await shot(p2, '06-appeal-decided');
    await second.close();
  });

  test('Swahili drafts (no placeholders, no English fallback) and a phone-sized screen', async ({ page }) => {
    // A3: every key has a Swahili draft that is neither a placeholder nor the English text.
    const { loyaltyCaseMessages: m } = await import('../../src/lib/i18n-loyalty-cases');
    for (const [k, en] of Object.entries(m.en)) {
      const sw = (m.sw as Record<string, string>)[k];
      expect(sw, k).toBeTruthy();
      expect(sw, k).not.toMatch(/\[SW|pending review|PENDING/i);
      if (en.split(' ').length > 2) expect(sw, `English fallback: ${k}`).not.toBe(en);
    }
    await signIn(page, admin(S.admins.viewer, ['loyalty']), 'sw');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/loyalty-cases');
    await expect(page.getByRole('heading', { name: 'Kesi za zawadi', exact: true })).toBeVisible();
    // The Rewards screen itself (the shared dev-environment banner is outside this module).
    await expect(page.locator('main').getByText(/\[SW|pending review/)).toHaveCount(0);
    await expect(page.getByTestId('lc-card').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await shot(page, '07-queue-sw-phone');
  });
});
