// Commercial Management Centre → Revenue → Intelligence and Account lookup (P5b). A REAL local backend with
// PARTNER_USAGE_OBSERVATION, PARTNER_USAGE_RETENTION and PARTNER_BILLING_LOOKUP on, an isolated test database (observation
// environment "e2e", never production) and TEST accounts (see playwright.partner-commercial.config.ts). Nothing is charged,
// sent, deleted or published.
// The run: metrics carry their source and say they are not production data → a draft simulation plan has no price and a price
// is only a simulation input → an observation run is created as a draft, sent for approval, approved by a different person,
// collects one batch, and is stopped with its key destroyed → the retention preview deletes nothing and a policy is a request →
// capture is stopped at once by one person and resumed only after a second approves → the lookup-only person sees the lookup
// and nothing else → the section works at phone width. P5b.1: a stopped run's data is removed by a two-person request and
// verified; adoption, upgrade candidates and the simulator's assumptions show.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_maker' | 'uat_checker' | 'uat_billing' | 'uat_fin_maker' | 'uat_fin_checker' | 'uat_fin_reader' | 'uat_lookup';
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const API = process.env.FITFLEX_API_URL || 'http://localhost:4340';
const run = Math.random().toString(36).slice(2, 7);
const RUN_NAME = `E2E observation ${run}`;
const PLAN_NAME = `E2E Basic ${run}`;
type Req = { id: string; kind: string; status: string; requestedBy: string };

async function api<T = Record<string, unknown>>(who: Who, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions[who].token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(out)}`);
  return out as T;
}
const pending = async (who: Who, kind: string, by: Who) => (await api<{ rows: Req[] }>(who, 'GET', '/admin/partner-billing/requests?status=pending')).rows.find(r => r.kind === kind && r.requestedBy === by)!;
async function open(page: Page, who: Who, tab = 'intelligence') {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
  await page.goto('/admin/commercial#revenue');
  await expect(page.getByTestId('rev-test-banner')).toBeVisible();
  await page.locator(`#rev-tab-${tab}`).click();
}
const section = async (page: Page, key: string) => { await page.locator(`#int-tab-${key}`).click(); };
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  const size = page.viewportSize();
  if (size && size.width >= 1000) await page.setViewportSize({ width: 1280, height: 2000 });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (size && size.width >= 1000) await page.setViewportSize(size);
}

test.describe('Commercial Intelligence, real backend, TEST records only', () => {
  test.skip(!flagOn, 'flag-on run only');
  test.describe.configure({ mode: 'serial' });

  test('metrics carry their source; provider validation is blocked; exports are aggregates', async ({ page }) => {
    await open(page, 'uat_billing');
    await expect(page.getByTestId('int-note')).toContainText('Production observation is not authorised');
    await expect(page.getByTestId('int-metrics')).toBeVisible();
    await expect(page.getByTestId('int-provenance')).toContainText('not production data');
    await expect(page.getByTestId('int-metrics')).toContainText('comms.sms');
    await shot(page, 'intelligence-metrics');
    await section(page, 'segments');
    await expect(page.getByTestId('int-segments-need-meter')).toBeVisible();
    await section(page, 'providers');
    await expect(page.getByTestId('int-providers-blocked')).toContainText('no provider is called');
    await expect(page.getByTestId('int-providers')).toContainText('Blocked');
    await shot(page, 'intelligence-providers');
    await section(page, 'accounting');
    await expect(page.getByTestId('int-accounting')).toContainText('Pending decision');
    await shot(page, 'intelligence-accounting');
    await section(page, 'exports');
    const download = page.waitForEvent('download');
    await page.getByTestId('int-export-metrics').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^fitflex-intelligence-metrics.*\.csv$/);
  });

  test('a draft simulation plan has no price; a price is only a simulation input', async ({ page }) => {
    await open(page, 'uat_maker');
    await section(page, 'plans');
    await expect(page.getByTestId('int-plans-note')).toContainText('have no price');
    await page.getByTestId('int-plan-new').click();
    await page.getByTestId('int-plan-name').fill(PLAN_NAME);
    await page.getByTestId('int-plan-allowances').fill('comms.sms = 500');
    await page.getByTestId('int-plan-save').click();
    await expect(page.getByTestId('int-plans')).toContainText(PLAN_NAME);
    await expect(page.getByTestId('int-plans')).toContainText('No price');
    // The API refuses a price outright.
    const refused = await fetch(`${API}/admin/partner-intelligence/draft-plans`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions.uat_maker.token}` }, body: JSON.stringify({ partnerType: 'gym', tier: 'pro', name: 'Priced', allowances: {}, priceTzs: 50000 }) });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe('price_not_allowed');
    const plans = await api<{ rows: { id: string; name: string }[] }>('uat_maker', 'GET', '/admin/partner-intelligence/draft-plans');
    const plan = plans.rows.find(p => p.name === PLAN_NAME)!;
    await page.getByTestId(`int-plan-price-${plan.id}`).fill('25000');
    await page.getByTestId('int-plans-simulate').click();
    await expect(page.getByTestId('int-plans-fit')).toContainText(PLAN_NAME);
    await shot(page, 'intelligence-plans');
    // Still no price stored.
    const again = await api<{ rows: { id: string; price: null }[] }>('uat_maker', 'GET', '/admin/partner-intelligence/draft-plans');
    expect(again.rows.find(p => p.id === plan.id)!.price).toBeNull();
  });

  test('an observation run is a draft, approved by someone else, collects, and is stopped with its key destroyed', async ({ page }) => {
    await open(page, 'uat_maker');
    await section(page, 'observation');
    await expect(page.getByTestId('int-obs-note')).toContainText('This server: e2e');
    await page.getByTestId('int-obs-new').click();
    await page.getByTestId('int-obs-name').fill(RUN_NAME);
    await page.getByTestId('int-obs-create').click();
    await expect(page.getByTestId('int-obs-notice')).toContainText('Draft run created');
    const runs = await api<{ rows: { id: string; name: string; status: string }[] }>('uat_maker', 'GET', '/admin/partner-intelligence/observation/runs');
    const r = runs.rows.find(x => x.name === RUN_NAME)!;
    expect(r.status).toBe('draft');
    // Nothing is collected before approval.
    const early = await fetch(`${API}/admin/partner-intelligence/observation/runs/${r.id}/collect`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions.uat_maker.token}` }, body: '{}' });
    expect(early.status).toBe(409);

    await page.getByTestId(`int-obs-approve-${r.id}`).click();
    await page.getByTestId('rev-request-reason').fill('E2E observation on the isolated test database');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('int-obs-notice')).toContainText('Sent for approval');
    const req = await pending('uat_checker', 'observation_run_approve', 'uat_maker');
    const self = await fetch(`${API}/admin/partner-billing/requests/${req.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions.uat_maker.token}` }, body: JSON.stringify({ decision: 'approve' }) });
    expect(self.ok).toBe(false);
    await api('uat_checker', 'POST', `/admin/partner-billing/requests/${req.id}/decide`, { decision: 'approve' });

    await section(page, 'monitoring');
    await section(page, 'observation');
    await expect(page.getByTestId(`int-obs-runs-${r.id}`)).toContainText('Approved');
    await page.getByTestId(`int-obs-collect-${r.id}`).click();
    await expect(page.getByTestId('int-obs-notice')).toContainText('Batch collected');
    await shot(page, 'intelligence-observation');

    await page.getByTestId(`int-obs-kill-${r.id}`).click();
    await page.getByTestId('int-obs-kill-reason').fill('E2E end of the test run');
    await page.getByTestId('int-obs-kill-confirm').click();
    await expect(page.getByTestId('int-obs-notice')).toContainText('key is destroyed');
    await expect(page.getByTestId(`int-obs-runs-${r.id}`)).toContainText('Stopped');
    await expect(page.getByTestId(`int-obs-runs-${r.id}`)).toContainText('Destroyed (unlinkable)');

    // P5b.1: the stopped run's data can be removed, by request, once a different person approves; the removal is verified.
    await page.getByTestId(`int-obs-removal-${r.id}`).click();
    await expect(page.getByTestId('int-rm-preview')).toContainText('This preview removes nothing');
    await expect(page.getByTestId('int-rm-preview')).toContainText('not an archive');
    await page.getByTestId('int-rm-request').click();
    await page.getByTestId('rev-request-reason').fill('E2E removal of the stopped test run');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('int-obs-notice')).toContainText('Sent for approval');
    const rm = await pending('uat_checker', 'observation_removal', 'uat_maker');
    const selfRm = await fetch(`${API}/admin/partner-billing/requests/${rm.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions.uat_maker.token}` }, body: JSON.stringify({ decision: 'approve' }) });
    expect(selfRm.ok).toBe(false);
    await api('uat_checker', 'POST', `/admin/partner-billing/requests/${rm.id}/decide`, { decision: 'approve' });
    await section(page, 'monitoring');
    await section(page, 'observation');
    const removals = await api<{ rows: { id: string; runId: string; status: string }[] }>('uat_maker', 'GET', '/admin/partner-intelligence/observation/removals');
    const done = removals.rows.find(x => x.runId === r.id)!;
    expect(done.status).toBe('completed');
    await page.getByTestId(`int-rm-verify-${done.id}`).click();
    await expect(page.getByTestId(`int-rm-verified-${done.id}`)).toHaveText('Nothing left');
    await page.getByTestId(`int-obs-removal-${r.id}`).click();
    await expect(page.getByTestId('int-rm-blocker-already_removed')).toBeVisible();
    await expect(page.getByTestId('int-rm-request')).toHaveCount(0);
    await shot(page, 'intelligence-removal');
  });

  test('P5b.1 adoption keeps eligible and active apart; upgrade candidates are counts only; the simulator states its assumptions', async ({ page }) => {
    await open(page, 'uat_billing');
    await section(page, 'adoption');
    await expect(page.getByTestId('int-view-adoption')).toContainText('No member, health or training detail');
    await expect(page.getByTestId('int-adoption-gym')).toBeVisible();
    await expect(page.getByTestId('int-adoption-meters-gym')).toContainText('services.completed');
    await expect(page.getByTestId('int-adoption-meters-gym')).toContainText('Excluded');
    await shot(page, 'intelligence-adoption');
    await section(page, 'candidates');
    await expect(page.getByTestId('int-candidates-note')).toContainText('Nobody is listed, contacted or moved');
    await shot(page, 'intelligence-candidates');
    await section(page, 'allowance');
    await page.getByTestId('int-f-meter').fill('comms.sms');
    await page.getByTestId('int-sim-includedAllowance').fill('5');
    await page.getByTestId('int-sim-deliveryFailureRatePercent').fill('10');
    await page.getByTestId('int-sim-adoptionPercent').fill('50');
    await page.getByTestId('int-sim-run').click();
    await expect(page.getByTestId('int-sim-assumptions')).toContainText('Delivery-failure rate assumed: 10 %');
    await expect(page.getByTestId('int-sim-assumptions')).toContainText('Adoption assumed: 50 %');
    await expect(page.getByTestId('int-sim-result')).toContainText('creates no charge');
  });

  test('the retention preview deletes nothing; a policy is a request for someone else', async ({ page }) => {
    await open(page, 'uat_fin_maker');
    await section(page, 'retention');
    await expect(page.getByTestId('int-ret-note')).toContainText('nothing is ever deleted');
    await expect(page.getByTestId('int-ret-preview')).toContainText('No period');
    await expect(page.getByTestId('int-ret-preview')).toContainText('Financial: preserved');
    await page.getByTestId('int-ret-policy').click();
    await page.getByTestId('int-ret-policy-retain').fill('365');
    await page.getByTestId('int-ret-policy-basis').fill('E2E-LEGAL-REF-1');
    await page.getByTestId('rev-request-reason').fill('E2E proposal, not an approved period');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('int-ret-notice')).toContainText('Sent for approval');
    await shot(page, 'intelligence-retention');
    const req = await pending('uat_fin_checker', 'retention_policy_set', 'uat_fin_maker');
    await api('uat_fin_checker', 'POST', `/admin/partner-billing/requests/${req.id}/decide`, { decision: 'reject', note: 'E2E: no period is approved' });
  });

  test('capture stops at once for one person and resumes only after a second approves', async ({ page }) => {
    await open(page, 'uat_billing');
    await section(page, 'monitoring');
    await expect(page.getByTestId('int-mon-capture')).toBeVisible();
    await page.getByTestId('int-mon-kill').click();
    await page.getByTestId('int-mon-kill-reason').fill('E2E stop test');
    await page.getByTestId('int-mon-kill-confirm').click();
    await expect(page.getByTestId('int-mon-notice')).toContainText('Capture stopped. Boundary:');
    await expect(page.getByTestId('int-mon-capture-state')).toHaveText('Stopped');
    await expect(page.getByTestId('int-mon-log')).toContainText('uat_billing');
    await shot(page, 'intelligence-monitoring');

    await page.context().clearCookies();
    const p2 = await page.context().newPage();
    await open(p2, 'uat_fin_maker');
    await section(p2, 'monitoring');
    await p2.getByTestId('int-mon-resume').click();
    await p2.getByTestId('rev-request-reason').fill('E2E resume after the stop test');
    await p2.getByTestId('rev-request-send').click();
    await expect(p2.getByTestId('int-mon-notice')).toContainText('Sent for approval');
    await expect(p2.getByTestId('int-mon-capture-state')).toHaveText('Stopped');
    const req = await pending('uat_fin_checker', 'usage_capture_resume', 'uat_fin_maker');
    await api('uat_fin_checker', 'POST', `/admin/partner-billing/requests/${req.id}/decide`, { decision: 'approve' });
    const status = await api<{ killed: boolean }>('uat_billing', 'GET', '/admin/partner-usage/capture');
    expect(status.killed).toBe(false);
  });

  test('the lookup-only person sees the lookup and nothing else', async ({ page }) => {
    await open(page, 'uat_lookup', 'lookup');
    await expect(page.getByTestId('lkp-note')).toContainText('billing email');
    await expect(page.locator('#rev-tab-overview')).toHaveCount(0);
    await expect(page.locator('#rev-tab-intelligence')).toHaveCount(0);
    await page.getByTestId('lkp-q').fill('test');
    await page.getByTestId('lkp-search').click();
    await expect(page.getByTestId('lkp-error')).toHaveCount(0);
    await shot(page, 'intelligence-lookup');
    // Everything else stays closed to this scope.
    const denied = await fetch(`${API}/admin/partner-intelligence/metrics`, { headers: { authorization: `Bearer ${sessions.uat_lookup.token}` } });
    expect(denied.status).toBe(403);
  });

  test('a read-only finance person sees no actions; the section works at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'uat_fin_reader');
    await expect(page.getByTestId('int-metrics')).toBeVisible();
    await section(page, 'monitoring');
    await expect(page.getByTestId('int-mon-capture')).toBeVisible();
    await expect(page.getByTestId('int-mon-kill')).toHaveCount(0);
    await section(page, 'observation');
    await expect(page.getByTestId('int-obs-new')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
