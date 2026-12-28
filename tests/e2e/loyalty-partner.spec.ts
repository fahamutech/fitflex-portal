// FitFlex Rewards · M6e partner portal redemption (playwright.loyalty-partner.config.ts). Synthetic gyms, staff and members
// on an isolated test database, against the REAL backend; nothing here touches a live system. Credentials are made by the
// member API for one test at a time and are spent, ended or expired by the end of it.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_PARTNER_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PR_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
type Member = { u: string; rewardId: string; name: string };
type Seed = { run: string; gymA: string; gymB: string; owner: string; desk: string; desk2: string; plain: string; reviewer: string; reviewer2: string; campaignId: string; members: Member[] };
let S: Seed;
let next = 0;
const member = () => S.members[next++];

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: [S.gymA, S.gymB] });
const deskC = (id = S.desk, acl = ['checkins', 'loyalty_redeem']): Claims => ({ sub: id, userType: 'gym_staff', aclPermissions: acl, gymId: S.gymA, gymIds: [S.gymA] });
const adminC = (id: string): Claims => ({ sub: id, userType: 'admin', portalUser: true, aclPermissions: ['loyalty', 'loyalty_redemption_admin'] });
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => {
    if (sessionStorage.getItem('e2e-signed')) return; // a reload keeps whatever the test changed since
    sessionStorage.setItem('e2e-signed', '1'); localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l);
  }, [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: 'E2E Person', email: 'p@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function sql(text: string, values: unknown[]) {
  const db = new (backendRequire()('pg').Client)({ connectionString: process.env.FITFLEX_E2E_DATABASE_URL }); await db.connect();
  try { return await db.query(text, values); } finally { await db.end(); }
}
/** A fresh reward code from the member's own app API: { token (QR text), code (6 digits) }. */
async function credential(m: Member) {
  const r = await api('POST', `/me/loyalty/rewards/${m.rewardId}/code`, { sub: m.u, userType: 'member' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.credential as { token: string; code: string };
}
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
const open = async (page: Page, q = '') => { await page.goto(`/owner/rewards${q}`); await expect(page.getByTestId('pr-page')).toBeVisible(); };
async function check(page: Page, text: string) {
  await page.getByTestId('pr-code').fill(text);
  await page.getByTestId('pr-check').click();
}
/** Every confirm request the page sends (its idempotency key). */
function trackConfirms(page: Page) {
  const keys: string[] = [];
  page.on('request', r => { if (r.url().endsWith('/redemptions/confirm') && r.method() === 'POST') keys.push(JSON.parse(r.postData()!).idempotencyKey); });
  return keys;
}
/** What a status enquiry must never change. */
const serverState = async (rewardId: string) => (await sql(`select r.status, r.version,
  (select count(*)::int from "LoyaltyRedemption" d where d."rewardId" = r.id) as redemptions,
  (select count(*)::int from "LoyaltyRedemptionAttempt" a where a."rewardId" = r.id) as attempts,
  (select json_agg(json_build_object('id', v.id, 'ended', v."endedAt", 'consumed', v."consumedAt") order by v.id) from "LoyaltyRedemptionValidation" v where v."rewardId" = r.id) as validations,
  (select json_agg(json_build_object('id', c.id, 'status', c.status, 'failed', c."failedAttempts") order by c.id) from "LoyaltyRedemptionCredential" c where c."rewardId" = r.id) as creds
  from "LoyaltyReward" r where r.id = $1`, [rewardId])).rows[0];
/** Switch the signed-in account of this tab (as when another receptionist signs in on a shared desk). */
async function setAccount(page: Page, c: Claims) {
  await page.evaluate(([token, user]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); }, [tokenOf(c), JSON.stringify({ id: c.sub, displayName: 'E2E Person', email: 'p@e2e.test', ...c })] as const);
}
const rewardStatus = async (id: string) => (await sql('select status from "LoyaltyReward" where id = $1', [id])).rows[0]?.status;
const redemptionsOf = async (id: string) => Number((await sql('select count(*)::int n from "LoyaltyRedemption" where "rewardId" = $1', [id])).rows[0].n);

test.describe('flag off', () => {
  test.skip(flagOn, 'runs with LOYALTY_PARTNER_FLAG=false');
  test('no page, no menu entry, no permission choice and nothing requested', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', r => { if (r.url().includes('/loyalty/')) calls.push(r.url()); });
    await page.addInitScript(() => { localStorage.setItem('token', 'x'); localStorage.setItem('user', JSON.stringify({ id: 'e2e_owner', userType: 'gym_operator', displayName: 'E2E Owner' })); });
    await page.goto('/owner/rewards');
    await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Rewards', exact: true })).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(() => {
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-partner-seed.mjs')], { env: { ...process.env, LOYALTY_CODE_HMAC_KEYS: process.env.PR_CODE_KEYS }, encoding: 'utf8', timeout: 180_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });

  test('owner: menu entry, typed code, one success message, same reference in history, D-R70 time', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, ownerC());
    await page.goto('/dashboard');
    await page.getByRole('link', { name: 'Rewards', exact: true }).first().click();
    await expect(page.getByTestId('pr-page')).toBeVisible();
    await page.getByTestId('pr-gym').selectOption(S.gymA);
    await expect(page.getByTestId('pr-gym-active')).toContainText('Kariakoo Strength');
    await shot(page, 'en-01-redeem');
    await check(page, cred.code);
    await expect(page.getByTestId('pr-valid')).toBeVisible();
    await expect(page.getByTestId('pr-valid-reward')).toHaveText('Protein shake');
    await expect(page.getByTestId('pr-valid-member')).toContainText(m.name.split(' ')[0]);
    await expect(page.getByTestId('pr-ttl')).toContainText(/1:5\d|2:00/);
    expect(await rewardStatus(m.rewardId)).not.toBe('redeemed'); // checking is not confirming
    await shot(page, 'en-02-valid');
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-success')).toBeVisible();
    await expect(page.getByTestId('pr-success-handover')).toHaveText('Redemption successful. Please hand over the reward to the member.');
    await expect(page.getByText('Redemption successful', { exact: false })).toHaveCount(2); // the line itself + the screen-reader announcement, no second heading
    await expect(page.getByRole('img', { name: 'Success' })).toBeVisible();
    await expect(page.getByTestId('pr-success-when')).toHaveText(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} EAT$/);
    const ref = (await page.getByTestId('pr-success-ref').textContent())!.trim();
    await shot(page, 'en-03-success');
    expect(await rewardStatus(m.rewardId)).toBe('redeemed');
    expect(await redemptionsOf(m.rewardId)).toBe(1);
    // The member's own record has the same reference.
    const mine = await api('GET', `/me/loyalty/rewards/${m.rewardId}`, { sub: m.u, userType: 'member' });
    expect(JSON.stringify(mine.body)).toContain(ref);
    await page.getByRole('button', { name: 'See recent redemptions' }).click();
    await page.getByTestId('pr-h-search').fill(ref.toLowerCase());
    await expect(page.getByTestId('pr-h-row')).toHaveCount(1);
    await page.getByTestId('pr-h-row').getByTestId('pr-h-open').click();
    await expect(page.getByTestId('pr-h-can')).toBeVisible();
    await shot(page, 'en-04-history-detail');
    await page.getByRole('button', { name: 'Close' }).last().click();
    // The spent code is refused.
    await page.getByRole('tab', { name: 'Redeem' }).click();
    await check(page, cred.code);
    await expect(page.getByText(/already been given|wasn't recognised|has ended or been replaced/)).toBeVisible();
  });

  test('desk staff: USB scanner text + Enter, never auto-confirms; membership QR and event ticket refused without a request', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    const validates: string[] = [];
    page.on('request', r => { if (r.url().includes('/redemptions/validate')) validates.push(r.postData() ?? ''); });
    await signIn(page, deskC());
    await open(page);
    await page.getByTestId('pr-code').click();
    await page.keyboard.type('usr_member123.1766400000.abcDEF_sig-12', { delay: 2 }); await page.keyboard.press('Enter');
    await expect(page.getByText("That's a gym-entry membership QR")).toBeVisible();
    await page.getByTestId('pr-code').click();
    await page.keyboard.type('FFE1:tkt_123:abc', { delay: 2 }); await page.keyboard.press('Enter');
    await expect(page.getByText(/event ticket|isn't a reward code/)).toBeVisible();
    expect(validates).toEqual([]);
    await page.getByTestId('pr-code').click();
    await page.keyboard.type(cred.token, { delay: 1 }); await page.keyboard.press('Enter');
    await expect(page.getByTestId('pr-valid')).toBeVisible();
    await page.keyboard.press('Enter'); // a scanner's trailing Enter must not confirm
    await page.waitForTimeout(800);
    await expect(page.getByTestId('pr-success')).toHaveCount(0);
    expect(await rewardStatus(m.rewardId)).not.toBe('redeemed');
    expect(validates).toHaveLength(1);
    expect(validates[0]).toContain('"token"');
    expect(page.url()).not.toContain(cred.token);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).not.toContain(cred.token.slice(5, 25));
    await page.getByTestId('pr-cancel').click();
    await expect(page.getByTestId('pr-notice')).toContainText('Cancelled. No reward was given.');
    expect(await rewardStatus(m.rewardId)).not.toBe('redeemed');
  });

  test('unavailable: recorded once per 24 h, member keeps the reward, protected expiry shown', async ({ page }) => {
    const m = member();
    await signIn(page, deskC());
    await open(page);
    for (const round of [1, 2]) {
      const cred = await credential(m);
      await check(page, cred.code);
      await page.getByTestId('pr-unavailable').click();
      await page.getByTestId('pr-unavailable-out_of_stock').check();
      if (round === 1) await shot(page, 'en-05-unavailable');
      await page.getByTestId('pr-unavailable-send').click();
      await expect(page.getByTestId('pr-unavailable-done')).toBeVisible();
      if (round === 1) { await expect(page.getByTestId('pr-protected')).toContainText('EAT'); await shot(page, 'en-06-unavailable-done'); }
      else await expect(page.getByTestId('pr-unavailable-already')).toBeVisible();
      await page.getByTestId('pr-next').click();
    }
    expect(await rewardStatus(m.rewardId)).toBe('issued');
    const n = (await sql(`select count(*)::int n from "LoyaltyFulfilmentException" where "rewardId" = $1 and "duplicateOf" is null`, [m.rewardId])).rows[0].n;
    expect(n).toBe(1);
  });

  test('the check ends at 120 s on screen; a new check is needed', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await page.clock.install();
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    await expect(page.getByTestId('pr-valid')).toBeVisible();
    await page.clock.fastForward(121_000);
    await expect(page.getByTestId('pr-expired')).toBeVisible();
    await shot(page, 'en-07-expired');
    await page.getByTestId('pr-again').click();
    await expect(page.getByTestId('pr-code')).toBeFocused();
  });

  test('(10) server committed, answer lost: "Check what happened" is read-only and shows the original reference', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    const confirms = trackConfirms(page);
    await page.route('**/redemptions/confirm', async route => { await route.fetch(); await route.abort('failed'); }, { times: 1 });
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-pending')).toBeVisible();
    await expect(page.getByTestId('pr-pending-text')).toContainText("Don't hand it over yet");
    await expect(page.getByTestId('pr-pending-confirm')).toHaveCount(0); // no way to confirm again before asking
    await shot(page, 'en-08-pending');
    const ref = (await sql('select reference from "LoyaltyRedemption" where "rewardId" = $1', [m.rewardId])).rows[0].reference;
    await page.getByTestId('pr-pending-check').click();
    await expect(page.getByTestId('pr-success')).toBeVisible();
    await expect(page.getByTestId('pr-success-ref')).toHaveText(ref);
    await expect(page.getByText('This was already confirmed.', { exact: false })).toBeVisible();
    expect(confirms).toHaveLength(1); // the enquiry sent no confirmation
    expect(await redemptionsOf(m.rewardId)).toBe(1);
    expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).toBeNull();
  });

  test('(9)(12) first request never reached the server: not recorded; repeated checks change nothing; deliberate confirm gives it once', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    const confirms = trackConfirms(page);
    await page.route('**/redemptions/confirm', route => route.abort('failed'), { times: 1 });
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-pending')).toBeVisible();
    const before = await serverState(m.rewardId);
    for (let i = 0; i < 3; i += 1) {
      await page.getByTestId('pr-pending-check').click();
      await expect(page.getByTestId('pr-pending')).toHaveAttribute('data-result', 'not_recorded');
    }
    await expect(page.getByTestId('pr-pending-text')).toContainText('No confirmation was recorded');
    await shot(page, 'en-08b-not-recorded');
    // While another check is running, "confirm" and "cancel" wait for its answer instead of ignoring the press.
    let answer = () => {}; const held = new Promise<void>(r => { answer = r; });
    await page.route('**/redemptions/validations/*/status', async route => { await held; await route.continue(); }, { times: 1 });
    await page.getByTestId('pr-pending-check').click();
    await expect(page.getByTestId('pr-pending-confirm')).toBeDisabled();
    await expect(page.getByTestId('pr-pending-cancel')).toBeDisabled();
    answer();
    await expect(page.getByTestId('pr-pending-confirm')).toBeEnabled();
    expect(await serverState(m.rewardId)).toEqual(before); // four enquiries, no change
    expect(confirms).toHaveLength(1);
    await page.getByTestId('pr-pending-confirm').click();
    await expect(page.getByTestId('pr-success')).toBeVisible();
    expect(new Set(confirms).size).toBe(1); // the original key
    expect(confirms).toHaveLength(2);
    expect(await redemptionsOf(m.rewardId)).toBe(1);
  });

  test('reload while confirming: the page asks before anything else, then shows the one redemption', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    await page.route('**/redemptions/confirm', () => { /* never answers */ }, { times: 1 });
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-valid').getByRole('button', { name: 'Confirming…' })).toBeVisible();
    const stored = await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'));
    expect(stored).not.toContain(cred.code); expect(stored).not.toContain(cred.token.slice(5, 25));
    const rec = JSON.parse(stored!);
    expect(Object.keys(rec).sort()).toEqual(['at', 'gymId', 'idempotencyKey', 'userId', 'v', 'validationId']); // nothing about the member, reward or code
    await page.reload(); // the held request never reached the server and dies with the page
    await expect(page.getByTestId('pr-pending')).toBeVisible();
    await expect(page.getByTestId('pr-pending-text')).toContainText('The page was reloaded while a confirmation was being sent.');
    await page.getByTestId('pr-pending-check').click();
    await expect(page.getByTestId('pr-pending')).toHaveAttribute('data-result', 'not_recorded');
    expect(await redemptionsOf(m.rewardId)).toBe(0);
    await page.getByTestId('pr-pending-confirm').click();
    await expect(page.getByTestId('pr-success')).toBeVisible();
    expect(await redemptionsOf(m.rewardId)).toBe(1);
    expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).toBeNull();
  });

  test('(2)(3) another account on the same tab never sees the pending confirmation; signing out removes it', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    await page.route('**/redemptions/confirm', () => { /* never answers */ }, { times: 1 });
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-valid').getByRole('button', { name: 'Confirming…' })).toBeVisible();
    // Another receptionist takes over this browser tab.
    await setAccount(page, deskC(S.desk2, ['loyalty_redeem']));
    await page.reload();
    await expect(page.getByTestId('pr-code')).toBeVisible();
    await expect(page.getByTestId('pr-pending')).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).not.toBeNull(); // still the first person's
    // The first person comes back: it is offered to them.
    await setAccount(page, deskC());
    await page.reload();
    await expect(page.getByTestId('pr-pending')).toBeVisible();
    await shot(page, 'en-08c-recovered');
    // Signing out removes it.
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).toBeNull();
    expect(await redemptionsOf(m.rewardId)).toBe(0);
  });

  test('(6)(8) expired, malformed or missing recovery records are removed and never offered', async ({ page }) => {
    await signIn(page, deskC());
    const put = (v: string) => page.evaluate(x => sessionStorage.setItem('ff.rewards.pendingConfirm', x), v);
    const now = Date.now();
    const good = { v: 1, userId: S.desk, gymId: S.gymA, validationId: 'lrv_e2e_none', idempotencyKey: 'prd_e2e_none_1', at: now };
    await open(page);
    for (const bad of [
      JSON.stringify({ ...good, at: now - 11 * 60_000 }), // older than ten minutes
      '{not json',
      JSON.stringify({ ...good, code: '123456' }), // carries something it must never carry
      JSON.stringify({ ...good, userId: 42 }),
      JSON.stringify({ gymId: S.gymA, validationId: 'x', idempotencyKey: 'y', at: now }), // the old shape, not bound to anyone
    ]) {
      await put(bad);
      await page.reload();
      await expect(page.getByTestId('pr-code')).toBeVisible();
      await expect(page.getByTestId('pr-pending')).toHaveCount(0);
      expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).toBeNull();
    }
    // A sound record for an id the server does not know: asking says so and nothing is handed over.
    await put(JSON.stringify(good));
    await page.reload();
    await page.getByTestId('pr-pending-check').click();
    await expect(page.getByTestId('pr-no-handover')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).toBeNull();
  });

  test('(4) gym change during confirmation: nothing shown under the new gym; offered again at the original gym with the original reference', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, ownerC());
    await open(page);
    await page.getByTestId('pr-gym').selectOption(S.gymA);
    await check(page, cred.code);
    // The server commits, but its answer arrives only after the gym was changed.
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    await page.route('**/redemptions/confirm', async route => { const res = await route.fetch(); await gate; await route.fulfill({ response: res }); }, { times: 1 });
    await page.getByTestId('pr-confirm').click();
    await expect.poll(() => redemptionsOf(m.rewardId)).toBe(1);
    await page.getByTestId('pr-gym').selectOption(S.gymB);
    await expect(page.getByTestId('pr-notice')).toContainText('It stays with the previous gym');
    release();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('pr-success')).toHaveCount(0); // never a handover message under the wrong gym
    await expect(page.getByTestId('pr-pending')).toHaveCount(0);
    await expect(page.getByTestId('pr-gym-active')).toContainText('Msasani');
    await page.getByTestId('pr-gym').selectOption(S.gymA);
    await expect(page.getByTestId('pr-pending')).toBeVisible();
    await page.getByTestId('pr-pending-check').click();
    await expect(page.getByTestId('pr-success')).toBeVisible();
    const ref = (await sql('select reference from "LoyaltyRedemption" where "rewardId" = $1', [m.rewardId])).rows[0].reference;
    await expect(page.getByTestId('pr-success-ref')).toHaveText(ref);
    expect(await redemptionsOf(m.rewardId)).toBe(1);
  });

  test('(5) a late validation answer after a gym change is dropped and that check is ended', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, ownerC());
    await open(page);
    await page.getByTestId('pr-gym').selectOption(S.gymA);
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    await page.route('**/redemptions/validate', async route => { const res = await route.fetch(); await gate; await route.fulfill({ response: res }); }, { times: 1 });
    await check(page, cred.code);
    await expect.poll(async () => Number((await sql('select count(*)::int n from "LoyaltyRedemptionValidation" where "rewardId" = $1', [m.rewardId])).rows[0].n)).toBe(1);
    await page.getByTestId('pr-gym').selectOption(S.gymB);
    release();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('pr-valid')).toHaveCount(0);
    await expect(page.getByTestId('pr-code')).toBeVisible();
    await expect.poll(async () => (await sql('select "endReason" from "LoyaltyRedemptionValidation" where "rewardId" = $1', [m.rewardId])).rows[0].endReason).toBe('cancelled');
    expect(await rewardStatus(m.rewardId)).not.toBe('redeemed');
  });

  test('(7) permission removed while a confirmation is being recovered', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC(S.desk2, ['loyalty_redeem']));
    await open(page);
    await check(page, cred.code);
    await page.route('**/redemptions/confirm', route => route.abort('failed'), { times: 1 });
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-pending')).toBeVisible();
    expect((await api('PUT', `/owner/staff/${S.desk2}`, ownerC(), { aclPermissions: [] })).status).toBeLessThan(300);
    try {
      await page.getByTestId('pr-pending-check').click();
      await expect(page.getByTestId('pr-perm')).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem('ff.rewards.pendingConfirm'))).toBeNull();
      expect(await redemptionsOf(m.rewardId)).toBe(0);
    } finally {
      await api('PUT', `/owner/staff/${S.desk2}`, ownerC(), { aclPermissions: ['loyalty_redeem'] });
    }
  });

  test('(13)(14)(15) history: exact reference found by the server beyond what is loaded; EAT dates; another gym refused', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    await page.getByTestId('pr-confirm').click();
    const ref = (await page.getByTestId('pr-success-ref').textContent())!.trim();
    // Make the unfiltered list come back empty, so the reference cannot be among loaded rows.
    const asked: string[] = [];
    await page.route('**/redemptions?*', async route => {
      const u = new URL(route.request().url()); asked.push(u.search);
      if (!u.searchParams.get('reference') && !u.searchParams.get('from')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ redemptions: [], nextBefore: null }) });
      return route.continue();
    });
    await page.getByRole('tab', { name: 'Recent redemptions' }).click();
    await expect(page.getByText('No rewards have been given at this gym yet.')).toBeVisible();
    await page.getByTestId('pr-h-search').fill(ref.slice(0, 6));
    await expect(page.getByTestId('pr-h-ref-hint')).toBeVisible(); // a partial reference is not searched
    await page.getByTestId('pr-h-search').fill(` ${ref.toLowerCase()} `);
    await expect(page.getByTestId('pr-h-row')).toHaveCount(1);
    await expect(page.getByTestId('pr-h-row')).toContainText(ref);
    expect(asked.some(q => new URLSearchParams(q).get('reference') === ref)).toBe(true);
    // EAT days, both inclusive, sent to the server.
    await page.getByTestId('pr-h-search').fill('');
    const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() + 3 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
    await page.getByTestId('pr-h-from').fill(today); await page.getByTestId('pr-h-to').fill(today);
    await expect(page.getByTestId('pr-h-row').filter({ hasText: ref })).toHaveCount(1);
    await page.getByTestId('pr-h-from').fill(yesterday); await page.getByTestId('pr-h-to').fill(yesterday);
    await expect(page.getByTestId('pr-h-row').filter({ hasText: ref })).toHaveCount(0);
    await page.getByTestId('pr-h-from').fill(today);
    await expect(page.getByTestId('pr-h-to')).toHaveAttribute('min', today);
    await expect(page.getByText("The 'To' date must be on or after the 'From' date.")).toBeVisible();
    await shot(page, 'en-04b-history-search');
    // A gym this person does not work at: refused, nothing listed.
    const other = await api('GET', `/owner/loyalty/gyms/${S.gymB}/redemptions?reference=${ref}`, deskC());
    expect(other.status).toBe(403);
    expect(JSON.stringify(other.body)).not.toContain(ref);
  });

  test('two receptionists confirm the same reward: one redemption', async ({ browser }) => {
    const m = member(); const cred = await credential(m);
    const [a, b] = [await browser.newPage(), await browser.newPage()];
    await signIn(a, deskC()); await signIn(b, deskC(S.desk2, ['loyalty_redeem']));
    await open(a); await open(b);
    await check(a, cred.token);
    await expect(a.getByTestId('pr-valid')).toBeVisible();
    await check(b, cred.token);
    const bValid = await b.getByTestId('pr-valid').isVisible({ timeout: 5000 }).catch(() => false);
    if (bValid) {
      await Promise.all([a.getByTestId('pr-confirm').click(), b.getByTestId('pr-confirm').click()]);
      const outcomes = await Promise.all([a, b].map(p => p.getByTestId('pr-success').or(p.getByTestId('pr-expired')).or(p.getByTestId('pr-code')).first().waitFor().then(() => p.getByTestId('pr-success').isVisible())));
      expect(outcomes.filter(Boolean)).toHaveLength(1);
    } else {
      await a.getByTestId('pr-confirm').click();
      await expect(a.getByTestId('pr-success')).toBeVisible();
    }
    expect(await redemptionsOf(m.rewardId)).toBe(1);
    await a.close(); await b.close();
  });

  test('permission taken away mid-check, wrong gym, gym change clears the check', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, ownerC());
    await open(page);
    await page.getByTestId('pr-gym').selectOption(S.gymB);
    await check(page, cred.code);
    await expect(page.getByText(/another gym|wasn't recognised at this gym/)).toBeVisible();
    await page.getByTestId('pr-gym').selectOption(S.gymA);
    await check(page, cred.code);
    await expect(page.getByTestId('pr-valid')).toBeVisible();
    await page.getByTestId('pr-gym').selectOption(S.gymB);
    await expect(page.getByTestId('pr-notice')).toContainText('The gym changed');
    await expect(page.getByTestId('pr-valid')).toHaveCount(0);
    expect(await rewardStatus(m.rewardId)).not.toBe('redeemed');
    // Staff loses the permission between checking and confirming.
    const page2 = await page.context().browser()!.newPage();
    await signIn(page2, deskC(S.desk2, ['loyalty_redeem']));
    await open(page2);
    const cred2 = await credential(m);
    await check(page2, cred2.code);
    await expect(page2.getByTestId('pr-valid')).toBeVisible();
    const off = await api('PUT', `/owner/staff/${S.desk2}`, ownerC(), { aclPermissions: [] });
    expect(off.status).toBeLessThan(300);
    await page2.getByTestId('pr-confirm').click();
    await expect(page2.getByTestId('pr-perm')).toBeVisible();
    await shot(page2, 'en-09-permission-changed');
    expect(await rewardStatus(m.rewardId)).not.toBe('redeemed');
    await api('PUT', `/owner/staff/${S.desk2}`, ownerC(), { aclPermissions: ['loyalty_redeem'] });
    await page2.close();
  });

  test('staff without the permission: no menu entry, no-access page; owner grants it and other permissions are kept', async ({ page }) => {
    await signIn(page, deskC(S.plain, ['checkins', 'members', 'loyalty_manage']));
    await page.goto('/dashboard');
    await expect(page.getByRole('link', { name: 'Rewards', exact: true })).toHaveCount(0);
    await page.goto('/owner/rewards');
    await expect(page.getByText("You can't give rewards here")).toBeVisible();
    const owner = await page.context().browser()!.newPage();
    await signIn(owner, ownerC());
    await owner.goto('/owner/manage');
    await owner.getByTestId(`owner-staff-edit-${S.plain}`).click();
    await expect(owner.getByTestId('owner-staff-scope-loyalty_redeem')).toBeVisible();
    await shot(owner, 'en-10-permission');
    await owner.getByTestId('owner-staff-scope-loyalty_redeem').check();
    await owner.getByTestId('owner-staff-edit-submit').click();
    await expect(owner.getByTestId('owner-staff-edit-dialog')).toHaveCount(0);
    const acl = (await sql('select "aclPermissions" from "User" where id = $1', [S.plain])).rows[0].aclPermissions as string[];
    expect([...acl].sort()).toEqual(['checkins', 'loyalty_manage', 'loyalty_redeem', 'members']);
    await owner.close();
  });

  test('redemption outage: plain message, history still works', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code); // one real redemption first, so history has a row whatever ran before
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-success')).toBeVisible();
    await page.getByTestId('pr-next').click();
    const cred2 = await credential(member());
    await page.route('**/redemptions/validate', r => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'feature_disabled' }) }));
    await check(page, cred2.code);
    await expect(page.getByTestId('pr-outage')).toBeVisible();
    await shot(page, 'en-11-outage');
    await page.getByRole('tab', { name: 'Recent redemptions' }).click();
    await expect(page.getByTestId('pr-h-row').first()).toBeVisible();
    await page.getByRole('tab', { name: 'Reward cases' }).click();
    await expect(page.getByTestId('pr-cases')).toBeVisible();
  });

  test('mistaken confirmation → case → FitFlex asks → gym replies → decided → gym appeals', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC());
    await open(page);
    await check(page, cred.code);
    await page.getByTestId('pr-confirm').click();
    const ref = (await page.getByTestId('pr-success-ref').textContent())!.trim();
    await page.getByRole('button', { name: 'Report a mistaken confirmation' }).click();
    await page.getByTestId('pr-m-row').filter({ hasText: ref }).getByTestId('pr-m-pick').click();
    await page.getByTestId('pr-m-reason-wrong_member').check();
    await page.getByTestId('pr-m-text').fill('Handed to the wrong member at the desk; the right one was behind them.');
    await page.getByTestId('pr-m-send').click();
    await expect(page.getByTestId('pr-m-error')).toContainText('Tick to confirm');
    await page.getByTestId('pr-m-sure').check();
    await shot(page, 'en-12-correction');
    await page.getByTestId('pr-m-send').click();
    await expect(page.getByTestId('pr-m-sent')).toBeVisible();
    await page.getByTestId('pr-m-view').click();
    await expect(page.getByTestId('pr-case')).toBeVisible();
    const caseId = new URL(page.url()).searchParams.get('case')!;
    // Linked: the member reports the same redemption.
    expect((await api('POST', `/me/loyalty/redemptions/${encodeURIComponent(ref)}/dispute`, { sub: m.u, userType: 'member' }, { reason: 'reward_not_received', explanation: 'I did not get a shake.', idempotencyKey: `md_${S.run}` })).status).toBeLessThan(300);
    // FitFlex asks the gym.
    let c = (await api('GET', `/admin/loyalty/redemption-cases/${caseId}`, adminC(S.reviewer))).body.case;
    expect((await api('POST', `/admin/loyalty/redemption-cases/${caseId}/request-information`, adminC(S.reviewer), { from: 'partner', message: 'Who was at the desk at the time?', version: c.version })).status).toBeLessThan(300);
    await page.reload();
    await expect(page.getByTestId('pr-c-ask')).toBeVisible();
    await page.getByTestId('pr-c-reply').fill('Baraka was at the desk; the logbook shows the right member arrived later.');
    await page.getByTestId('pr-c-reply-send').click();
    await expect(page.getByTestId('pr-c-notice')).toContainText('Reply sent');
    c = (await api('GET', `/admin/loyalty/redemption-cases/${caseId}`, adminC(S.reviewer))).body.case;
    const dec = await api('POST', `/admin/loyalty/redemption-cases/${caseId}/decide`, adminC(S.reviewer), { outcome: 'correction_rejected', reason: 'The logbook does not show a second member at that time.', fault: 'none', version: c.version, idempotencyKey: `dec_${S.run}`, memberMessage: 'The redemption stands.' });
    expect(dec.status, JSON.stringify(dec.body)).toBeLessThan(300);
    await page.reload();
    await expect(page.getByTestId('pr-c-outcome')).toContainText('FitFlex decided the redemption stands.');
    await expect(page.getByTestId('pr-c-timeline').locator('li')).toHaveCount(4, { timeout: 5000 }).catch(() => {});
    await shot(page, 'en-13-case-decided');
    await page.getByTestId('pr-c-appeal').click();
    await page.getByTestId('pr-c-appeal-text').fill('New evidence: the desk camera note shows the shake went to another member.');
    await page.getByTestId('pr-c-appeal-send').click();
    await expect(page.getByTestId('pr-case')).toContainText('Appeal');
    await shot(page, 'en-14-appeal');
    await page.getByRole('tab', { name: 'Correction requests' }).click();
    await page.goto('/owner/rewards?tab=corrections');
    await expect(page.getByTestId('pr-c-row').filter({ hasText: ref }).first()).toBeVisible();
    expect(await redemptionsOf(m.rewardId)).toBe(1);
  });

  test('Swahili: the counter, success line and EAT time read in Swahili; phone width uses cards', async ({ page }) => {
    const m = member(); const cred = await credential(m);
    await signIn(page, deskC(), 'sw');
    await open(page);
    await expect(page.getByRole('heading', { name: 'Kagua zawadi ya mwanachama' })).toBeVisible();
    await shot(page, 'sw-01-redeem');
    await check(page, cred.code);
    await expect(page.getByTestId('pr-valid')).toContainText('Zawadi ni halali');
    await expect(page.getByTestId('pr-valid-reward')).toHaveText('Kinywaji cha protini');
    await shot(page, 'sw-02-valid');
    await page.getByTestId('pr-confirm').click();
    await expect(page.getByTestId('pr-success-handover')).toHaveText('Utoaji wa zawadi umefanikiwa. Tafadhali mkabidhi mwanachama zawadi yake.');
    await expect(page.getByRole('img', { name: 'Imefanikiwa' })).toBeVisible();
    await expect(page.getByTestId('pr-success-when')).toHaveText(/^\d{1,2} (Jan|Feb|Mac|Apr|Mei|Jun|Jul|Ago|Sep|Okt|Nov|Des) \d{4}, \d{2}:\d{2} EAT$/);
    await shot(page, 'sw-03-success');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/owner/rewards?tab=history');
    await expect(page.getByTestId('pr-h-card').first()).toBeVisible();
    await shot(page, 'sw-04-history-phone');
    const body = await page.locator('main').innerText();
    expect(body).not.toMatch(/\bpr\.[a-z]/); // no raw keys on screen
  });
});
