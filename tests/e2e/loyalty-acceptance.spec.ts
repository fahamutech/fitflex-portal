// FitFlex Rewards · Part F integrated acceptance of M7-3 (partner lifecycle) and M7-4 (FitFlex governance), on the REAL
// isolated backend (playwright.loyalty-campaigns.config.ts). Journeys with screens run in the browser; member- and
// money-side journeys have no screens before M7-5 and run through the backend's own services in
// fixtures/loyalty-acceptance-driver.mjs — every result there is labelled "service" or "HTTP". Results are written to
// PC_SHOTS/acceptance-results.json for the report. Nothing here touches a live system.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
type Keys = 'active' | 'ops' | 'closed' | 'scheduled' | 'pass';
type Seed = { G: Record<Keys, string>; gymX: string; owner: string; manager: string; otherOwner: string; C: Record<Keys, string> };
let S: Seed;
const results: { journey: number; title: string; how: string; ok: boolean; detail?: unknown }[] = [];

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: Object.values(S.G) });
const managerC = (): Claims => ({ sub: S.manager, userType: 'gym_staff', aclPermissions: ['checkins', 'loyalty_manage'], gymId: S.G.active, gymIds: Object.values(S.G) });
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
const driver = (...args: string[]) => {
  const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-acceptance-driver.mjs'), ...args],
    { env: { ...process.env, DATABASE_URL: process.env.FITFLEX_E2E_DATABASE_URL }, encoding: 'utf8', timeout: 240_000 });
  return JSON.parse(out.trim().split('\n').pop()!);
};
const manage = async (page: Page, k: Keys) => {
  await page.goto(`/owner/campaigns?g=${S.G[k]}&c=${S.C[k]}`);
  await expect(page.getByTestId('pc-page')).toBeVisible();
  await page.getByRole('tab', { name: /Stock and actions|Akiba na hatua/ }).click();
  await expect(page.getByTestId('pc-ops')).toBeVisible();
};
const detail = async (k: Keys) => (await api('GET', `/owner/loyalty/gyms/${S.G[k]}/campaigns/${S.C[k]}`, ownerC())).body.campaign;

test.describe('Part F integrated acceptance (M7-3 + M7-4)', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!flagOn, 'needs the backend');
  let moneyBefore: Record<string, string>;
  test.beforeAll(() => {
    moneyBefore = driver('snapshot').money;
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-lifecycle-seed.mjs')], { env: process.env, encoding: 'utf8', timeout: 240_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });
  test.afterAll(() => { if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'acceptance-results.json'), JSON.stringify(results, null, 2)); });

  test('service-level journeys 8–12, 18, 19, 21, 23, 24, 26, 27, 28, 30 (labelled as service level: the member screens are in the mobile app, not this portal)', () => {
    const r = driver('run');
    for (const x of r.results) results.push(x);
    const failed = r.results.filter((x: { ok: boolean }) => !x.ok);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
  });

  test('J25: a manager loses `loyalty_manage` mid-operation; the next action is refused in words, then the page is closed to them', async ({ page }) => {
    await signIn(page, managerC());
    await manage(page, 'active');
    await page.getByTestId('pc-o-pause-cat').selectOption('staffing_issue');
    await page.getByTestId('pc-o-pause-reason').fill('Short of staff this afternoon');
    driver('revoke', S.manager); // the owner removes the permission while the manager has the form open
    await page.getByTestId('pc-o-pause-go').click();
    await expect(page.getByTestId('pc-o-pause-msg')).toContainText(/permission|role/i);
    await shot(page, 'f-en-1280-j25-revoked-refused');
    expect((await detail('active')).status).toBe('active');
    const r = await api('GET', `/owner/loyalty/gyms/${S.G.active}/campaigns`, managerC());
    expect(r.status).toBe(403);
    results.push({ journey: 25, title: 'Staff permission revocation mid-operation', how: 'UI (manager) + HTTP', ok: true, detail: { nextAction: 'refused in words', apiAfter: `${r.status} ${r.body?.error}` } });
  });

  test('J27: a stale version is refused and reloaded; a lost connection says so and the retry succeeds', async ({ page }) => {
    await signIn(page, ownerC());
    await manage(page, 'ops');
    // someone else changes the campaign (pause + resume) while the owner has the page open
    let c = await detail('ops');
    await api('POST', `/owner/loyalty/gyms/${S.G.ops}/campaigns/${S.C.ops}/pause`, ownerC(), { version: c.version, reasonCategory: 'other', reason: 'quick check' });
    c = await detail('ops');
    await api('POST', `/owner/loyalty/gyms/${S.G.ops}/campaigns/${S.C.ops}/resume`, ownerC(), { version: c.version });
    await page.getByTestId('pc-o-pause-cat').selectOption('staffing_issue');
    await page.getByTestId('pc-o-pause-reason').fill('Trainers away');
    await page.getByTestId('pc-o-pause-go').click();
    await expect(page.getByTestId('pc-o-pause-msg')).toContainText(/Someone else changed/);
    await shot(page, 'f-en-1280-j27-stale');
    // the connection drops on the next try
    await page.reload(); await page.getByRole('tab', { name: 'Stock and actions' }).click();
    await page.route('**/pause', route => route.abort('internetdisconnected'));
    await page.getByTestId('pc-o-pause-cat').selectOption('staffing_issue');
    await page.getByTestId('pc-o-pause-reason').fill('Trainers away');
    await page.getByTestId('pc-o-pause-go').click();
    await expect(page.getByTestId('pc-o-pause-msg')).toContainText(/couldn't reach FitFlex/);
    await shot(page, 'f-en-1280-j27-network');
    await page.unroute('**/pause');
    await page.getByTestId('pc-o-pause-go').click();
    await expect(page.getByTestId('pc-o-pause-msg')).toContainText('Paused');
    expect((await detail('ops')).status).toBe('paused');
    results.push({ journey: 27, title: 'Network loss and stale versions (UI); duplicate join retries (service, above)', how: 'UI (owner) + HTTP', ok: true });
  });

  test('J29: another gym\'s owner is refused every campaign route of this gym, owner and admin side', async ({ page }) => {
    const other: Claims = { sub: S.otherOwner, userType: 'gym_operator', gymIds: [S.gymX] };
    const list = await api('GET', `/owner/loyalty/gyms/${S.G.active}/campaigns`, other);
    const one = await api('GET', `/owner/loyalty/gyms/${S.G.active}/campaigns/${S.C.active}`, other);
    const pause = await api('POST', `/owner/loyalty/gyms/${S.G.active}/campaigns/${S.C.active}/pause`, other, { version: 1, reasonCategory: 'other', reason: 'not mine' });
    const admin = await api('GET', '/admin/loyalty/campaigns', other);
    for (const r of [list, one, pause, admin]) expect([401, 403, 404]).toContain(r.status);
    await signIn(page, other);
    await page.goto(`/owner/campaigns?g=${S.G.active}&c=${S.C.active}`);
    await expect(page.getByText('Visit 5 times, get a towel')).toHaveCount(0);
    await shot(page, 'f-en-1280-j29-other-gym');
    results.push({ journey: 29, title: 'Cross-gym access refusal', how: 'HTTP + UI', ok: true, detail: { list: list.status, detail: one.status, pause: pause.status, admin: admin.status } });
  });

  test('J30 (whole run): no money table changed while every journey above ran', () => {
    const after = driver('snapshot').money;
    const changed = Object.keys({ ...moneyBefore, ...after }).filter(t => moneyBefore[t] !== after[t]);
    expect(changed).toEqual([]);
    results.push({ journey: 30, title: 'Financial isolation across the whole acceptance run', how: 'database fingerprint', ok: true, detail: { tablesChecked: Object.keys(after).length } });
  });
});
