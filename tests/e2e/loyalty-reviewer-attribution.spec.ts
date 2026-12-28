// FitFlex Rewards · D-R120: reviewer attribution on the integrated release-candidate backend (with the F-1 fix,
// fitflex-functions#490) and portal (playwright.loyalty-campaigns.config.ts). One journey through the REAL partner and
// FitFlex admin screens: the owner submits; Reviewer A sends it back; the owner corrects and resubmits; the SAME
// Reviewer A approves; the campaign starts; Reviewer A proposes ending it early and is refused approval of their own
// proposal; Reviewer B decides. Only two things are not screens, and are labelled: the draft is created through the API
// (the wizard has its own spec) and the start-day job runs on a moved clock (no screen starts a campaign).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire } from './gym-directory.helpers';

const flagOn = (process.env.LOYALTY_CAMPAIGNS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.PC_SHOTS || '';
type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[]; gymIds?: string[] };
let S: { gym: string; owner: string; reviewerA: string; reviewerB: string };
let campaignId = '';

const fixture = (...args: string[]) => JSON.parse(execFileSync('node', [path.join(__dirname, 'fixtures', 'loyalty-attribution-fixture.mjs'), ...args],
  { env: process.env, encoding: 'utf8', timeout: 120_000 }).trim().split('\n').pop()!);
const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
const ownerC = (): Claims => ({ sub: S.owner, userType: 'gym_operator', gymIds: [S.gym] });
const adm = (sub: string): Claims => ({ sub, userType: 'admin', portalUser: true, aclPermissions: ['loyalty'] });
async function signIn(page: Page, c: Claims) {
  await page.addInitScript(([token, user]) => {
    if (sessionStorage.getItem('e2e-signed')) return;
    sessionStorage.setItem('e2e-signed', '1'); localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', 'en');
  }, [tokenOf(c), JSON.stringify({ id: c.sub, displayName: 'E2E', email: 'a@e2e.test', ...c })] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
const adminView = async (who: string) => (await api('GET', `/admin/loyalty/campaigns/${campaignId}`, adm(who))).body.campaign;
const openOwner = async (page: Page) => { await page.goto(`/owner/campaigns?g=${S.gym}&c=${campaignId}`); await expect(page.getByTestId('pc-detail')).toBeVisible(); };
const openAdmin = async (page: Page) => { await page.goto(`/admin/loyalty-campaigns?c=${campaignId}`); await expect(page.getByTestId('ac-detail')).toBeVisible(); };
const day = (n: number) => new Date(Date.now() + n * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);

test.describe('D-R120 reviewer attribution (integrated RC backend + portal)', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!flagOn, 'needs the backend');
  test.beforeAll(async () => {
    S = fixture('seed');
    // [API] the draft; every later step is a screen.
    const made = await api('POST', `/owner/loyalty/gyms/${S.gym}/campaigns`, ownerC(), {
      name: { en: 'Five visits, one smoothie', sw: 'Ziara tano, smoothie moja' }, description: { en: 'Get a stamp for each visit.', sw: 'Pata muhuri kwa kila ziara.' },
      rewardName: { en: 'Free smoothie', sw: 'Smoothie ya bure' }, rewardDescription: { en: 'One smoothie', sw: 'Smoothie moja' },
      terms: { en: 'One reward per member. Collect it at reception.', sw: 'Zawadi moja kwa kila mwanachama. Ichukue mapokezi.' },
      objective: 'retention', eligibleCategories: ['direct'], stampsRequired: 5, rewardValidityDays: 30, estimatedCostTzs: 4000, inventoryTotal: 20, startsAt: day(2), endsAt: day(40) });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    campaignId = made.body.campaign.id;
  });

  test('1–2: the owner submits; Reviewer A sends it back with a required change', async ({ page, browser }) => {
    await signIn(page, ownerC());
    await openOwner(page);
    await page.getByTestId('pc-submit').click();
    await page.getByTestId('pc-submit-confirm').click();
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'with_fitflex');
    await shot(page, 'r120-1-owner-submitted');

    const a = await browser.newPage(); await signIn(a, adm(S.reviewerA));
    await openAdmin(a);
    await a.getByTestId('ac-reject-open').click();
    // D-R129: a correctable rejection needs a category before it can be sent.
    await a.getByTestId('ac-reject-category').selectOption('reward_details');
    await a.getByTestId('ac-reason').fill('One change please');
    await a.getByTestId('ac-change-field-0').selectOption('terms');
    await a.getByTestId('ac-change-msg-0').fill('Say which reception desk');
    await a.getByTestId('ac-reject-go').click();
    await expect(a.getByTestId('ac-msg')).toContainText('Sent back to the gym');
    await shot(a, 'r120-2-reviewer-a-sent-back');
    await a.close();
  });

  test('3: the owner corrects and resubmits on the partner screens', async ({ page }) => {
    await signIn(page, ownerC());
    await openOwner(page);
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'changes_requested');
    await expect(page.getByTestId('pc-changes')).toContainText('Say which reception desk');
    await page.getByTestId('pc-edit').click();
    await page.getByRole('button', { name: /^4\. Stamps and reward$/ }).click();
    await page.getByTestId('pc-terms-en').fill('One reward per member. Collect it at the main reception desk.');
    await page.getByTestId('pc-terms-sw').fill('Zawadi moja kwa kila mwanachama. Ichukue kwenye dawati kuu la mapokezi.');
    await page.getByTestId('pc-save').click();
    await expect(page.getByTestId('pc-msg')).toHaveText('Draft saved');
    await page.getByRole('button', { name: /^6\. Preview$/ }).click();
    await page.getByTestId('pc-done').click();
    await page.getByTestId('pc-submit').click();
    await page.getByTestId('pc-submit-confirm').click();
    await expect(page.getByTestId('pc-detail')).toHaveAttribute('data-stage', 'with_fitflex');
    await shot(page, 'r120-3-owner-resubmitted');
  });

  test('4–5: the SAME Reviewer A approves the resubmission; the campaign starts', async ({ page }) => {
    await signIn(page, adm(S.reviewerA));
    await openAdmin(page);
    await expect(page.getByTestId('ac-self')).toHaveCount(0); // not treated as the author (F-1)
    await page.getByTestId('ac-approve-open').click();
    await shot(page, 'r120-4-reviewer-a-approve');
    await page.getByTestId('ac-approve-go').click();
    await expect(page.getByTestId('ac-msg')).toBeVisible();
    await expect.poll(async () => (await adminView(S.reviewerA)).status).toBe('scheduled');
    // [service] the start-day job on a moved clock, then one synthetic member joins
    const live = fixture('activate', campaignId); expect(live.status).toBe('active'); expect(live.committed).toBe(1);
    await page.reload(); await expect(page.getByTestId('ac-detail')).toBeVisible();
    await shot(page, 'r120-5-active');
  });

  test('6–8: Reviewer A proposes ending it early and cannot approve it; Reviewer B decides', async ({ page, browser }) => {
    await signIn(page, adm(S.reviewerA));
    await openAdmin(page);
    await page.getByTestId('ac-term-propose-open').click();
    await page.getByTestId('ac-term-cat').selectOption('partner_breach');
    await page.getByTestId('ac-term-reason').fill('Rewards not honoured');
    await page.getByTestId('ac-term-expl').fill('The gym stopped honouring rewards at the desk on two occasions this week.');
    await page.getByTestId('ac-term-propose-go').click();
    await expect(page.getByTestId('ac-term-open')).toBeVisible();
    await expect(page.getByTestId('ac-term-yours')).toBeVisible();
    await expect(page.getByTestId('ac-term-approve-open')).toHaveCount(0); // no control for the proposer
    const t = (await api('GET', `/admin/loyalty/campaigns/${campaignId}/termination`, adm(S.reviewerA))).body.termination.current;
    const self = await api('POST', `/admin/loyalty/campaigns/${campaignId}/termination/approve`, adm(S.reviewerA),
      { version: (await adminView(S.reviewerA)).version, terminationId: t.id, impactFingerprint: t.impactFingerprint });
    expect(self.status).toBe(403); // and the server refuses
    await shot(page, 'r120-6-7-reviewer-a-proposed-cannot-approve');

    const b = await browser.newPage(); await signIn(b, adm(S.reviewerB));
    await openAdmin(b);
    await b.getByTestId('ac-term-approve-open').click();
    await b.getByTestId('ac-term-sure').check();
    await b.getByTestId('ac-term-approve-go').click();
    await expect(b.getByTestId('ac-msg')).toContainText('The campaign has ended');
    expect((await adminView(S.reviewerB)).terminated).toBe(true);
    await shot(b, 'r120-8-reviewer-b-decided');
    await b.close();
  });
});
