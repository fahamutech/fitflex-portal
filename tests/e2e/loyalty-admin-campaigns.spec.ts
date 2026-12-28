// FitFlex Rewards · M7-4 FitFlex admin campaign governance (playwright.loyalty-campaigns.config.ts): dashboard, queue,
// review (identity, terms, EN/SW, stock, original vs proposed), approve, structured send-back with a FitFlex-only note,
// Pass exposure, hold and lift, and ending early with two administrators (propose, stale, refresh, decline, withdraw,
// approve). Campaigns are seeded through the backend's own services on an isolated test database; screens run against
// the REAL backend with the existing `loyalty` permission only. Nothing here touches a live system.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymId?: string; gymIds?: string[] };
type Keys = 'active' | 'revision' | 'revRejected' | 'ops' | 'suspended' | 'closed' | 'cancelled' | 'scheduled' | 'pass' | 'pending' | 'passPending' | 'term';
type Seed = { run: string; G: Record<Keys, string>; owner: string; reviewer: string; reviewer2: string; reviewer3: string; affiliated: string; noLoyalty: string; C: Record<Keys, string> };
let S: Seed;

const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: Object.values(S.G) });
const adm = (sub: string, acl = ['loyalty'], extra: Partial<Claims> = {}): Claims => ({ sub, userType: 'admin', portalUser: true, aclPermissions: acl, ...extra });
const A1 = () => adm(S.reviewer); const A2 = () => adm(S.reviewer2);
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => {
    if (sessionStorage.getItem('e2e-signed')) return;
    sessionStorage.setItem('e2e-signed', '1'); localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l);
  }, [tokenOf(c), JSON.stringify({ id: c.sub, displayName: 'E2E Admin', email: 'a@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
async function noRawText(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\[SW-PENDING\]|\bac\.[a-z]+[.\w]*|\bpc\.[a-z]+[.\w]*|\bundefined\b|\bNaN\b|\{[a-z]+\}/);
}
const open = async (page: Page, k: Keys) => { await page.goto(`/admin/loyalty-campaigns?c=${S.C[k]}`); await expect(page.getByTestId('ac-detail')).toBeVisible(); };
const adminView = async (k: Keys) => (await api('GET', `/admin/loyalty/campaigns/${S.C[k]}`, A1())).body.campaign;
const ownerView = async (k: Keys) => (await api('GET', `/owner/loyalty/gyms/${S.G[k]}/campaigns/${S.C[k]}`, ownerC())).body;

test.describe('M7-4 admin governance, flag on', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(() => {
    const out = execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-lifecycle-seed.mjs')], { env: process.env, encoding: 'utf8', timeout: 240_000 });
    S = JSON.parse(out.trim().split('\n').pop()!);
  });

  test('dashboard, queue with indicators, search and status filter; cards on a phone', async ({ page }) => {
    await signIn(page, A1());
    await page.goto('/admin/loyalty-campaigns');
    await expect(page.getByTestId('ac-dash')).toBeVisible();
    const rowOf = (k: Keys) => page.locator(`[data-testid="ac-row"][data-id="${S.C[k]}"]`);
    for (const k of ['pending', 'passPending', 'revision'] as Keys[]) await expect(rowOf(k)).toBeVisible();
    await expect(rowOf('active')).toHaveCount(0); // the queue holds only what waits for a decision
    await expect(rowOf('pending').locator('[data-ind="ac.ind.newCampaign"]')).toBeVisible();
    await expect(rowOf('revision').locator('[data-ind="ac.ind.revision"]')).toBeVisible();
    await expect(rowOf('passPending').locator('[data-ind="ac.ind.pass"]')).toBeVisible();
    await noRawText(page);
    await shot(page, 'ac-en-1280-queue');
    await page.getByTestId('ac-search').fill('Bring a friend');
    await expect(rowOf('pending')).toBeVisible(); await expect(rowOf('revision')).toHaveCount(0);
    await page.getByTestId('ac-search').fill('');
    await page.getByTestId('ac-view-all').click();
    await page.getByTestId('ac-status').selectOption('paused');
    await expect(rowOf('suspended')).toBeVisible();
    await expect(rowOf('suspended').locator('[data-ind="ac.ind.held"]')).toBeVisible();
    await expect(rowOf('active')).toHaveCount(0);
    await shot(page, 'ac-en-1280-all-paused');
    await page.getByTestId('ac-search').fill('no campaign has this name zz');
    await expect(page.getByText(/No campaign matches/)).toBeVisible();
    await shot(page, 'ac-en-1280-empty');
    for (const [w, h] of [[768, 1024], [360, 780]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/admin/loyalty-campaigns');
      await expect(page.getByTestId('ac-dash')).toBeVisible();
      if (w < 768) await expect(page.locator(`[data-testid="ac-card"][data-id="${S.C.pending}"]`)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      await shot(page, `ac-en-${w}-queue`);
    }
  });

  test('first campaign: identity, terms, EN/SW, stock; a connected admin cannot decide; send back with required changes and a FitFlex-only note', async ({ page, browser }) => {
    // the affiliated administrator sees why, and the server refuses (M7-1B)
    const aff = await browser.newPage(); await signIn(aff, adm(S.affiliated));
    await open(aff, 'pending');
    // gym affiliation lives in FitFlex's records, not the sign-in: the server refuses and the screen says why
    await aff.getByTestId('ac-approve-open').click(); await aff.getByTestId('ac-approve-go').click();
    await expect(aff.getByTestId('ac-decide-msg')).toContainText(/connected to this gym/);
    await shot(aff, 'ac-en-1280-affiliated-refused');
    await aff.close();

    await signIn(page, A1());
    await open(page, 'pending');
    await expect(page.getByTestId('ac-gym')).toContainText('pending gym');
    await expect(page.getByTestId('ac-what-rows')).toContainText('Bring in new customers');
    await expect(page.getByTestId('ac-what-rows')).toContainText("Staff scan the member's QR code");
    await expect(page.getByTestId('ac-compare-first')).toBeVisible();
    await expect(page.getByTestId('ac-preview-en')).toContainText('Free smoothie');
    await expect(page.getByTestId('ac-preview-sw')).toContainText('Smoothie ya bure');
    await expect(page.getByTestId('ac-self')).toHaveCount(0);
    await noRawText(page);
    await shot(page, 'ac-en-1280-review-first');
    await page.getByTestId('ac-reject-open').click();
    await expect(page.getByTestId('ac-reject-go')).toBeDisabled(); // a message to the gym is required
    await page.getByTestId('ac-reason').fill('Please make the reward clearer');
    await page.getByTestId('ac-change-field-0').selectOption('rewardDescription');
    await page.getByTestId('ac-change-msg-0').fill('Say which smoothie sizes are included');
    await expect(page.getByTestId('ac-reject-go')).toBeDisabled(); // D-R129: a category is required too
    await page.getByTestId('ac-reject-category').selectOption('reward_details');
    await expect(page.getByTestId('ac-reject-go')).toBeEnabled();
    await page.getByTestId('ac-change-add').click();
    await page.getByTestId('ac-change-field-1').selectOption('stampsRequired');
    await page.getByTestId('ac-change-msg-1').fill('Ask for at least 5 visits');
    await page.getByTestId('ac-internal').fill('e2e-internal: owner rang about supply; keep an eye on stock');
    await shot(page, 'ac-en-1280-reject-form');
    await page.getByTestId('ac-reject-go').click();
    await expect(page.getByTestId('ac-msg')).toContainText('Sent back to the gym');
    // the gym sees the message and required changes, never the internal note
    const o = await ownerView('pending');
    const txt = JSON.stringify(o);
    expect(txt).toContain('Say which smoothie sizes are included');
    expect(txt).toContain('Ask for at least 5 visits');
    expect(txt).not.toContain('e2e-internal');
    // FitFlex keeps it
    expect(JSON.stringify(await adminView('pending'))).toContain('e2e-internal');
  });

  test('D-R116 revision: original vs proposed with what members keep; approve', async ({ page }) => {
    await signIn(page, A1());
    await open(page, 'revision');
    await expect(page.getByTestId('ac-cmp-stamps')).toHaveAttribute('data-changed', 'yes');
    await expect(page.getByTestId('ac-cmp-reward')).toHaveAttribute('data-changed', 'yes');
    await expect(page.getByTestId('ac-cmp-end')).toHaveAttribute('data-changed', 'yes');
    await expect(page.getByTestId('ac-cmp-validity')).toHaveAttribute('data-changed', 'no');
    await expect(page.getByTestId('ac-compare-members')).toContainText('Members who already joined (1)');
    await noRawText(page);
    await shot(page, 'ac-en-1280-compare');
    await page.setViewportSize({ width: 360, height: 780 });
    await shot(page, 'ac-en-360-compare');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTestId('ac-approve-open').click();
    await page.getByTestId('ac-approve-go').click();
    await expect(page.getByTestId('ac-msg')).toContainText('Approved');
    expect((await adminView('revision')).currentTerms.stampsRequired).toBe(6);
  });

  test('D-R101 Pass: approval needs the exposure acknowledgement; a renewed review raises the ceiling the gym can add up to', async ({ page }) => {
    await signIn(page, A1());
    await open(page, 'passPending');
    await page.getByTestId('ac-approve-open').click();
    await expect(page.getByTestId('ac-approve-go')).toBeDisabled();
    await page.getByTestId('ac-pass-ack').check();
    await page.getByTestId('ac-pass-note').fill('Reach checked: 2 Pass visits in 30 days, 9 rewards');
    await shot(page, 'ac-en-1280-pass-approve');
    await page.getByTestId('ac-approve-go').click();
    await expect(page.getByTestId('ac-msg')).toContainText('Approved');
    await expect(page.getByTestId('ac-pass-reviewed')).toContainText('9');
    // the running Pass campaign: the gym is refused 13 until FitFlex reviews a higher ceiling
    const c0 = (await ownerView('pass')).campaign;
    expect((await api('POST', `/owner/loyalty/gyms/${S.G.pass}/campaigns/${S.C.pass}/inventory`, ownerC(), { version: c0.version, inventoryTotal: 13 })).body.error).toBe('pass_exposure_review_required');
    await open(page, 'pass');
    await page.getByTestId('ac-pass-ceiling').fill('15');
    await page.getByTestId('ac-pass-raise-ack').check();
    await page.getByTestId('ac-pass-raise-note').fill('Reach still fine at 15');
    await page.getByTestId('ac-pass-raise-go').click();
    await expect(page.getByTestId('ac-msg')).toContainText('15');
    const c1 = (await ownerView('pass')).campaign;
    expect((await api('POST', `/owner/loyalty/gyms/${S.G.pass}/campaigns/${S.C.pass}/inventory`, ownerC(), { version: c1.version, inventoryTotal: 13 })).status).toBe(200);
  });

  test('hold and lift: kinds in words, what members can still do; the gym cannot resume a FitFlex hold', async ({ page }) => {
    await signIn(page, A1());
    await open(page, 'suspended');
    await expect(page.getByTestId('ac-held')).toContainText('Suspected fraud');
    await expect(page.getByTestId('ac-held')).toContainText('cannot collect rewards');
    await shot(page, 'ac-en-1280-held');
    const s = (await ownerView('suspended')).campaign;
    expect((await api('POST', `/owner/loyalty/gyms/${S.G.suspended}/campaigns/${S.C.suspended}/resume`, ownerC(), { version: s.version })).body.error).toBe('admin_hold');
    await page.getByTestId('ac-hold-reason').fill('Report checked: visits were real');
    await page.getByTestId('ac-lift').click();
    await expect(page.getByTestId('ac-msg')).toContainText('Hold lifted');
    expect((await adminView('suspended')).status).toBe('active');
    // and put a running campaign on hold
    await open(page, 'scheduled');
    await page.getByTestId('ac-hold-kind').selectOption('commercial_restriction');
    await page.getByTestId('ac-hold-reason').fill('Agreement under review');
    await page.getByTestId('ac-suspend').click();
    await expect(page.getByTestId('ac-msg')).toContainText('On hold');
    const v = await adminView('scheduled');
    expect([v.status, v.holdBy, v.holdKind]).toEqual(['paused', 'admin', 'commercial_restriction']);
  });

  test('D-R106 ending early: propose, the proposer cannot approve, decline, withdraw, stale then refresh, second administrator ends it', async ({ page, browser }) => {
    await signIn(page, A1());
    await open(page, 'term');
    await expect(page.getByTestId('ac-impact-now-activeEnrolments').locator('dd')).toHaveText('2');
    await noRawText(page);
    await shot(page, 'ac-en-1280-term-impact');
    const propose = async (why: string) => {
      await page.getByTestId('ac-term-propose-open').click();
      await page.getByTestId('ac-term-cat').selectOption('partner_breach');
      await page.getByTestId('ac-term-reason').fill(why);
      await page.getByTestId('ac-term-expl').fill('The gym stopped honouring rewards at the desk on two occasions this week.');
      await page.getByTestId('ac-term-propose-go').click();
      await expect(page.getByTestId('ac-term-open')).toBeVisible();
    };
    await propose('Rewards not honoured');
    await expect(page.getByTestId('ac-term-yours')).toBeVisible();
    // D-R132: a proposal alone changes nothing for members; with the M7-5 defect contract the gym is told, neutrally, that a review is open
    {
      const ov = (await ownerView('term')).campaign;
      expect(ov.status).toBe('active');
      expect(JSON.stringify(ov)).not.toContain('partner_breach');
      expect(JSON.stringify(ov)).not.toContain('Rewards not honoured');
      if (ov.terminationReview !== undefined) {
        expect(ov.terminationReview.underReview).toBe(true);
        expect(ov.primaryStatus).toBe('termination_review');
        expect(ov.operations).toEqual({ enrolment: true, earning: true, redemption: true });
        const po = await browser.newPage(); await signIn(po, ownerC());
        await po.goto(`/owner/campaigns?g=${S.G.term}&c=${S.C.term}`);
        await expect(po.getByTestId('pc-l-status')).toHaveAttribute('data-primary', 'termination_review');
        await expect(po.getByTestId('pc-standing-primary')).toContainText('FitFlex is reviewing this campaign. You will be informed when the review is complete.');
        await expect(po.getByTestId('pc-standing-ops').locator('[data-op="redemption"]')).toHaveAttribute('data-open', 'yes');
        await expect(po.getByText(/breach|honour|fraud/i)).toHaveCount(0);
        await noRawText(po);
        await shot(po, 'pc-en-1280-under-review');
        await po.close();
      }
    }
    await expect(page.getByTestId('ac-term-approve-open')).toHaveCount(0);
    const t = (await api('GET', `/admin/loyalty/campaigns/${S.C.term}/termination`, A1())).body.termination.current;
    const self = await api('POST', `/admin/loyalty/campaigns/${S.C.term}/termination/approve`, A1(), { version: (await adminView('term')).version, terminationId: t.id, impactFingerprint: t.impactFingerprint });
    expect(self.status).toBe(403);
    await shot(page, 'ac-en-1280-term-yours');

    // the second administrator declines
    const p2 = await browser.newPage(); await signIn(p2, A2());
    await open(p2, 'term');
    await p2.getByTestId('ac-term-reject-open').click();
    await p2.getByTestId('ac-term-why').fill('Talk to the gym first');
    await p2.getByTestId('ac-term-why-go').click();
    await expect(p2.getByTestId('ac-msg')).toContainText('Proposal declined');
    await expect(p2.getByTestId('ac-term-past')).toContainText('Declined');

    // propose again, withdraw
    await page.reload(); await expect(page.getByTestId('ac-detail')).toBeVisible();
    await propose('Rewards not honoured again');
    await page.getByTestId('ac-term-withdraw-open').click();
    await page.getByTestId('ac-term-why').fill('Gym fixed it today');
    await page.getByTestId('ac-term-why-go').click();
    await expect(page.getByTestId('ac-msg')).toContainText('Proposal withdrawn');

    // propose a third time; the campaign changes (the gym pauses it) so the assessment goes stale
    await propose('Rewards refused a third time');
    const c = (await ownerView('term')).campaign;
    expect((await api('POST', `/owner/loyalty/gyms/${S.G.term}/campaigns/${S.C.term}/pause`, ownerC(), { version: c.version, reasonCategory: 'other', reason: 'Desk staff training' })).status).toBe(200);
    await p2.reload(); await expect(p2.getByTestId('ac-term-open')).toHaveAttribute('data-stale', 'yes');
    await expect(p2.getByTestId('ac-term-approve-open')).toBeDisabled();
    await shot(p2, 'ac-en-1280-term-stale');
    await page.reload(); await expect(page.getByTestId('ac-term-refresh')).toBeVisible();
    await page.getByTestId('ac-term-refresh').click();
    await expect(page.getByTestId('ac-msg')).toContainText('Impact refreshed');

    // the second administrator ends it, with the irreversible confirmation
    await p2.reload(); await expect(p2.getByTestId('ac-term-open')).toHaveAttribute('data-stale', 'no');
    await p2.getByTestId('ac-term-approve-open').click();
    await expect(p2.getByTestId('ac-term-approve-go')).toBeDisabled();
    await p2.getByTestId('ac-term-sure').check();
    await shot(p2, 'ac-en-1280-term-confirm');
    await p2.getByTestId('ac-term-approve-go').click();
    await expect(p2.getByTestId('ac-msg')).toContainText('The campaign has ended');
    const v = await adminView('term');
    expect(v.terminated).toBe(true);
    await expect(p2.locator('[data-ind="ac.ind.terminated"]')).toBeVisible();
    await shot(p2, 'ac-en-1280-term-done');
    // D-R133: what the gym sees after FitFlex ends a campaign
    {
      const po = await browser.newPage(); await signIn(po, ownerC());
      await po.goto(`/owner/campaigns?g=${S.G.term}&c=${S.C.term}`);
      await expect(po.getByTestId('pc-l-status')).toHaveAttribute('data-primary', 'terminated');
      for (const b of await po.getByTestId('pc-primary').all()) await expect(b).toHaveAttribute('data-status', 'terminated');
      await expect(po.getByText('Ending', { exact: true })).toHaveCount(0); // never "Ending" beside "Ended by FitFlex"
      await expect(po.getByTestId('pc-terminated-owed')).toBeVisible();
      await expect(po.getByTestId('pc-terminated-reconciling')).toBeVisible();
      await expect(po.getByText(/partner_breach|Rewards refused a third time/)).toHaveCount(0);
      await noRawText(po);
      await shot(po, 'pc-en-1280-terminated');
      await po.goto(`/owner/campaigns?g=${S.G.term}`);
      await expect(po.getByTestId('pc-dashboard')).toBeVisible();
      await shot(po, 'pc-en-1280-terminated-dashboard');
      await po.close();
    }
    // history records every step, by role
    await expect(p2.getByTestId('ac-h').first()).toBeVisible();
    await p2.close();
  });

  test('Swahili: queue and review read in Swahili with no raw keys, at 360 and 768', async ({ page }) => {
    await signIn(page, A1(), 'sw');
    for (const w of [360, 768]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('/admin/loyalty-campaigns');
      await expect(page.getByText('Zinasubiri ukaguzi').first()).toBeVisible();
      await noRawText(page);
      await shot(page, `ac-sw-${w}-queue`);
      await open(page, 'term');
      await expect(page.getByText('Maliza mapema (wasimamizi wawili)')).toBeVisible();
      await noRawText(page);
      await shot(page, `ac-sw-${w}-term`);
    }
  });

  test('failure and loading states: the list says so and can try again', async ({ page }) => {
    await signIn(page, A1());
    let fail = true;
    await page.route('**/admin/loyalty/campaigns?*', async route => {
      if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal"}' });
      await new Promise(r => setTimeout(r, 800)); return route.continue();
    });
    await page.goto('/admin/loyalty-campaigns');
    await expect(page.getByRole('button', { name: /Try again/ })).toBeVisible();
    await shot(page, 'ac-en-1280-failure');
    fail = false;
    await page.getByRole('button', { name: /Try again/ }).click();
    await shot(page, 'ac-en-1280-loading');
    // the queue spans every gym in the database: after the retry it shows rows, or says plainly that nothing waits
    await expect(page.locator('[data-testid="ac-row"]').or(page.getByText('Nothing is waiting for review.')).first()).toBeVisible();
    await shot(page, 'ac-en-1280-after-retry');
  });

  test('permission: staff without `loyalty` are sent away and refused by the server; no new permission exists', async ({ page }) => {
    const c = adm(S.noLoyalty, ['users']);
    expect((await api('GET', '/admin/loyalty/campaigns?queue=true', c)).status).toBe(403);
    await signIn(page, c);
    // the dev server compiles /admin on first visit; open it once so the redirect below is not waiting on that compile
    await page.goto('/admin'); await expect(page.getByRole('link', { name: 'Overview' }).first()).toBeVisible();
    await page.goto('/admin/loyalty-campaigns');
    await expect(page).not.toHaveURL(/loyalty-campaigns/);
    await expect(page.getByRole('link', { name: 'Reward campaigns' })).toHaveCount(0);
  });
});

test.describe('M7-4 admin governance, flag off', () => {
  test.skip(flagOn, 'runs in the flag-off build');
  test('the page is not found and makes no request', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', r => { if (r.url().includes('/admin/loyalty/campaigns')) calls.push(r.url()); });
    await page.addInitScript(() => { localStorage.setItem('token', 'x'); localStorage.setItem('user', JSON.stringify({ id: 'e2e_admin', userType: 'admin', portalUser: true, aclPermissions: ['loyalty'], displayName: 'E2E Admin' })); });
    await page.goto('/admin/loyalty-campaigns');
    await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reward campaigns', exact: true })).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});
