// Commercial Management Centre (/admin/commercial; partner plans P2).
// Flag on: a REAL local backend (PARTNER_PLANS + PARTNER_COMMERCIAL on, isolated test database) and three test admins:
// a maker (prepare), a checker (approve) and a reader (view). The run walks the whole workflow once, in order:
// plan → draft → approval by a second person → complimentary access → cohort → arrangement → override → simulator → history.
// Flag off: the page is the not-found page and there is no nav item.
// See playwright.partner-commercial.config.ts; the test accounts come from helpers/partner-commercial-setup.ts. Prices and limits below are TEST CONFIGURATION, not FitFlex prices.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_maker' | 'uat_checker' | 'uat_reader' | 'uat_super';
// Since P3 there are twelve sections: Insights and Enforcement rules were added.
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const run = Math.random().toString(36).slice(2, 7);
const PLAN_KEY = `e2e_plus_${run}`;
const PLAN_NAME = `E2E Plus ${run}`;
const COHORT_KEY = `e2e_founding_${run}`;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function signIn(page: Page, who: Who) {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
}
async function open(page: Page, who: Who, tab = 'overview') {
  await signIn(page, who);
  await page.goto(`/admin/commercial#${tab}`);
  await expect(page.getByTestId('com-banner-title')).toBeVisible();
  await expect(page.locator(`#com-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
}
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  // The page scrolls inside the shell, so a tall window is what shows the whole section.
  const size = page.viewportSize();
  const tall = !size || size.width > 600;
  if (tall) await page.setViewportSize({ width: 1280, height: 2000 });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (tall && size) await page.setViewportSize(size);
}
/** Fill the reason and send the open request form; the "sent for approval" notice follows. */
async function send(page: Page, reason: string) {
  await page.getByTestId('com-request-reason').fill(reason);
  await page.getByTestId('com-request-send').click();
  await expect(page.getByTestId('com-notice').or(page.getByTestId('com-sent'))).toContainText('Sent for approval');
}
/** As the checker: approve the one request that is waiting. */
async function approve(page: Page) {
  await open(page, 'uat_checker', 'approvals');
  const buttons = page.locator('[data-testid^="com-request-approve-"]');
  await expect(buttons).toHaveCount(1);
  await buttons.first().click();
  await page.getByTestId('com-decision-confirm').click();
  await expect(page.getByTestId('com-approval-notice')).toContainText('Approved');
}
async function openPartner(page: Page, who: Who, name: string) {
  await open(page, who, 'partners');
  await page.getByTestId('com-partner-q').fill(name);
  await page.getByTestId('com-partner-search').click();
  // Pick the result by name: clicking the first row could hit the unfiltered list before the search answers.
  await page.locator(`[data-testid^="com-partner-open-"][aria-label*="${name}"]`).first().click();
  await expect(page.getByTestId('com-sim-name')).toContainText(name);
}

test.describe.configure({ mode: 'serial' });

test.describe('flag off', () => {
  test.skip(flagOn, 'needs a portal built with NEXT_PUBLIC_PARTNER_COMMERCIAL=false');
  test('the page is the not-found page, makes no request, and there is no nav item', async ({ page }) => {
    const calls: string[] = [];
    await page.route('**/admin/partner-commercial/**', (route) => { calls.push(route.request().url()); return route.abort(); });
    await page.addInitScript(() => {
      localStorage.setItem('token', 'e2e-token');
      localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
    });
    await page.goto('/admin/commercial');
    await expect(page.getByTestId('com-banner')).toHaveCount(0);
    await expect(page.locator('a[href="/admin/commercial"], a[href="/admin/commercial/"]')).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs a portal built with NEXT_PUBLIC_PARTNER_COMMERCIAL=true');
  test.beforeAll(() => { if (!sessions.uat_maker) throw new Error('the test admin sessions were not prepared (see helpers/partner-commercial-setup.ts)'); });

  test('overview: says plainly that charging and enforcement are off, and lists what must be cleared first', async ({ page }) => {
    await open(page, 'uat_maker');
    await expect(page.getByTestId('com-banner-title')).toHaveText('Charging is off. Feature enforcement is off.');
    // Twelve commercial sections, and Revenue (partner billing, P4) for someone who may prepare its configuration.
    await expect(page.getByRole('tablist', { name: 'Commercial sections' }).getByRole('tab')).toHaveCount(13);
    await expect(page.locator('#com-tab-revenue')).toBeVisible();
    await expect(page.getByTestId('com-tile-features')).toContainText('Registered features');
    await expect(page.getByTestId('com-check-wildcard_plans')).toContainText('Clear'); // since P3 the default plans are explicit lists
    await expect(page.locator('a[href^="/admin/commercial"]').first()).toBeVisible();
    await shot(page, '01-overview');
    // Keyboard: arrow keys move between sections.
    await page.locator('#com-tab-overview').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#com-tab-insights')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('com-banner-title')).toBeVisible();
  });

  test('feature registry: existing capabilities are listed; a new one starts planned and not covered by "everything"', async ({ page }) => {
    await open(page, 'uat_maker', 'features');
    await expect(page.getByTestId('com-feature-gym.locations')).toContainText('Gym locations');
    await expect(page.getByTestId('com-feature-vendor.pos_sales')).toContainText('switch VENDOR_TOOLS is off');
    await page.getByTestId('com-feature-new').click();
    await page.getByTestId('com-feature-key').fill(`gym.e2e_insights_${run}`);
    await page.getByTestId('com-feature-name').fill('E2E insights');
    await page.getByTestId('com-feature-save').click();
    const rowEl = page.getByTestId(`com-feature-gym.e2e_insights_${run}`);
    await expect(rowEl).toContainText('Planned');
    await expect(rowEl).toContainText('No');
    await shot(page, '03-feature-registry');
  });

  test('plans: a plan with any key, a draft checked against the registry, sent for approval by the maker', async ({ page }) => {
    await open(page, 'uat_maker', 'plans');
    await expect(page.getByTestId('com-plan-free')).toContainText('Default plan');
    await page.getByTestId('com-plan-new').click();
    await page.getByTestId('com-plan-key').fill(PLAN_KEY);
    await page.getByTestId('com-plan-name').fill(PLAN_NAME);
    await page.getByTestId('com-plan-rank').fill('30');
    await page.getByTestId('com-plan-save').click();
    await expect(page.getByTestId(`com-plan-${PLAN_KEY}`)).toContainText('No version in force');

    await page.getByTestId(`com-draft-new-${PLAN_KEY}`).click();
    await page.getByTestId('com-draft-price').fill('50000');
    await page.getByTestId('com-draft-save').click();
    await expect(page.getByTestId('com-form-error')).toContainText('billingPeriod'); // a price needs a period: the server refuses
    await page.getByTestId('com-draft-period').selectOption('monthly');
    await page.getByTestId('com-draft-trial').fill('14');
    await page.getByTestId('com-ent-gym.member_management').selectOption('on');
    await page.getByTestId('com-ent-gym.member_messaging').selectOption('on');
    await page.getByTestId('com-ent-gym.locations').fill('3');
    await page.getByTestId('com-draft-save').click();
    const v1 = page.getByTestId(`com-version-${PLAN_KEY}-1`);
    await expect(v1).toContainText('Draft');
    await expect(v1).toContainText('TZS 50,000');

    await page.getByTestId(`com-version-submit-${PLAN_KEY}-1`).click();
    await page.getByTestId('com-request-send').click();
    await expect(page.getByTestId('com-request-error')).toContainText('Give a reason');
    await send(page, 'E2E: publish the test plan');
    await expect(v1).toContainText('With an approver');
    await expect(page.getByTestId(`com-version-edit-${PLAN_KEY}-1`)).toHaveCount(0); // what the approver reads does not move
    await shot(page, '02-plans');
  });

  test('approvals: the maker cannot approve their own request; a second person can', async ({ page }) => {
    await open(page, 'uat_maker', 'approvals');
    await expect(page.locator('[data-testid^="com-request-own-"]')).toHaveText('You asked for this. Someone else must decide it.');
    await expect(page.locator('[data-testid^="com-request-approve-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="com-request-withdraw-"]')).toHaveCount(1);
    await shot(page, '08-approvals-maker');

    await approve(page);
    await page.locator('#com-appr-tab-all').click();
    await expect(page.getByTestId('com-approvals-list')).toContainText('Approved by Checker Admin (test)');
    await shot(page, '08-approvals-checker');
    await page.goto('/admin/commercial#plans');
    await page.reload();
    await expect(page.getByTestId(`com-plan-current-${PLAN_KEY}`)).toHaveText('In force: version 1');
    await expect(page.getByTestId(`com-version-${PLAN_KEY}-1`)).toContainText('Approved');
    // The checker holds no prepare permission: nothing to create or send.
    await expect(page.getByTestId('com-plan-new')).toHaveCount(0);
    await expect(page.getByTestId(`com-draft-new-${PLAN_KEY}`)).toHaveCount(0);
  });

  test('partner subscriptions and simulator: default plan first; complimentary access only after approval', async ({ page }) => {
    await openPartner(page, 'uat_maker', 'Asha Owner');
    await expect(page.getByTestId('com-sim-readonly')).toBeVisible();
    await expect(page.getByTestId('com-sim-plan')).toContainText('Free, version 2');
    await expect(page.getByTestId('com-sim-value-gym.custom_passes')).toHaveText('Yes');
    await expect(page.getByTestId('com-sim-value-gym.locations')).toHaveText('Unlimited');
    await expect(page.getByTestId(`com-sim-value-gym.e2e_insights_${run}`)).toHaveText('No'); // registered since: not through "everything"
    await shot(page, '04-partner-default-plan');

    // Preview the new plan without giving it.
    await page.getByTestId('com-sim-preview').selectOption({ label: `${PLAN_NAME} · v1` });
    await expect(page.getByTestId('com-sim-previewing')).toContainText('real plan is unchanged');
    await expect(page.getByTestId('com-sim-value-gym.locations')).toHaveText('3 · gyms');
    await expect(page.getByTestId('com-sim-plan')).toContainText('Free, version 2');
    await page.getByTestId('com-sim-preview').selectOption('');

    await page.getByTestId('com-sim-grant').click();
    await page.getByTestId('com-grant-source').selectOption('promo');
    await page.getByTestId('com-grant-version').selectOption({ label: `${PLAN_NAME} · v1` });
    await expect(page.getByTestId('com-request-send')).toBeDisabled(); // a promotion must have an end date
    await page.getByTestId('com-grant-ends').fill(inDays(60));
    await page.getByTestId('com-grant-agreement').fill('E2E-LOI-001');
    await send(page, 'E2E: launch promotion for a test gym owner');
    await expect(page.getByTestId('com-sim-plan')).toContainText('Free, version 2'); // asking changes nothing
    await expect(page.getByTestId('com-sim-pending')).toContainText('Grant access');

    await approve(page);
    await openPartner(page, 'uat_maker', 'Asha Owner');
    await expect(page.getByTestId('com-sim-plan')).toContainText(`${PLAN_NAME}, version 1`);
    await expect(page.getByTestId('com-sim-subscriptions')).toContainText('In force');
    await expect(page.getByTestId('com-sim-price')).toContainText('Not charged');
    await expect(page.getByTestId('com-sim-value-gym.locations')).toHaveText('3 · gyms');
    await expect(page.getByTestId('com-sim-value-gym.custom_passes')).toHaveText('No');
    await expect(page.getByTestId('com-sim-account')).not.toContainText('None yet');
    // After the end date the partner is back on the default plan, with no job involved.
    await page.getByTestId('com-sim-at').fill(inDays(61));
    await expect(page.getByTestId('com-sim-plan')).toContainText('Free, version 2');
    await page.getByTestId('com-sim-at').fill('');
    await shot(page, '09-simulator');
    await page.goto('/admin/commercial#partners');
    await shot(page, '04-partner-subscriptions');
  });

  test('cohorts and arrangements: a protected cohort, a member with a supporting record, a fee exemption from onboarding', async ({ page }) => {
    await open(page, 'uat_maker', 'cohorts');
    await page.getByTestId('com-cohort-new').click();
    await page.getByTestId('com-cohort-key').fill(COHORT_KEY);
    await page.getByTestId('com-cohort-name').fill(`E2E founding gyms ${run}`);
    await page.getByTestId('com-cohort-kind').selectOption('founding');
    await page.getByTestId('com-cohort-priority').fill('50');
    await page.getByTestId('com-cohort-dialog').getByLabel('Protected').check();
    await page.getByTestId('com-cohort-save').click();
    await expect(page.getByTestId(`com-cohort-${COHORT_KEY}`)).toContainText('Protected');

    await page.getByTestId(`com-cohort-add-${COHORT_KEY}`).click();
    await page.getByTestId('com-partner-q').fill('Asha Owner');
    await page.getByTestId('com-partner-search').click();
    await page.locator('[data-testid^="com-partner-open-"]').first().click();
    await expect(page.getByTestId('com-member-picked')).toContainText('Asha Owner');
    await page.getByTestId('com-member-evidence').fill('E2E-FPO-007');
    await send(page, 'E2E: signed founding offer on file');
    await approve(page);

    await open(page, 'uat_maker', 'cohorts');
    await expect(page.getByTestId(`com-cohort-members-${COHORT_KEY}`)).toHaveText('Members: 1');
    await page.getByTestId(`com-cohort-arr-${COHORT_KEY}`).click();
    await page.getByTestId('com-arr-kind').selectOption('fee_exemption');
    await page.getByTestId('com-arr-title').fill('E2E: no plan fees for the first year');
    await page.getByTestId('com-arr-basis').selectOption('registration');
    await page.getByTestId('com-arr-duration').fill('365');
    await page.getByTestId('com-arr-agreement').fill('E2E-FPO-007');
    await send(page, 'E2E: founding partner commitment');
    await approve(page);

    await open(page, 'uat_maker', 'cohorts');
    await page.getByTestId(`com-cohort-open-${COHORT_KEY}`).click();
    await expect(page.getByTestId(`com-cohort-detail-${COHORT_KEY}`)).toContainText('Asha Owner');
    await expect(page.getByTestId(`com-cohort-detail-${COHORT_KEY}`)).toContainText('No fees');
    await shot(page, '05-cohorts');
    await page.locator('#com-tab-arrangements').click();
    await expect(page.getByTestId('com-arrangements-table')).toContainText('E2E: no plan fees for the first year');
    await shot(page, '06-arrangements');
  });

  test('overrides: the approver is warned when access is reduced; it applies after approval and can be seen in the list', async ({ page }) => {
    await openPartner(page, 'uat_maker', 'Asha Owner');
    await expect(page.getByTestId('com-sim-terms')).toContainText('No fees');
    await page.getByTestId('com-sim-override').click();
    await page.getByTestId('com-override-feature').selectOption('gym.locations');
    await page.getByTestId('com-override-limit').fill('1');
    await page.getByTestId('com-override-expires').fill(inDays(30));
    await send(page, 'E2E: temporary cap');
    await expect(page.getByTestId('com-sim-value-gym.locations')).toHaveText('3 · gyms'); // not before approval

    await open(page, 'uat_checker', 'approvals');
    await expect(page.getByTestId('com-warning-reduces_current_access')).toBeVisible();
    await page.locator('[data-testid^="com-request-approve-"]').first().click();
    await page.getByTestId('com-decision-confirm').click();
    await expect(page.getByTestId('com-approval-notice')).toContainText('Approved');

    await open(page, 'uat_maker', 'overrides');
    await expect(page.getByTestId('com-overrides-table')).toContainText('limit:gym.locations');
    await expect(page.getByTestId('com-overrides-table')).toContainText('In force');
    await shot(page, '07-overrides');
    await openPartner(page, 'uat_maker', 'Asha Owner');
    await expect(page.getByTestId('com-sim-value-gym.locations')).toHaveText('1 · gyms');
    await expect(page.getByTestId('com-sim-feature-gym.locations')).toContainText('Override');
    await shot(page, '09-simulator-with-override');
  });

  test('gym billing owner is shown separately from the payout owner and can be requested for a co-owned gym', async ({ page }) => {
    await openPartner(page, 'uat_maker', 'Asha Owner');
    await page.locator('[data-testid^="com-gym-owner-uat_gym_shared"]').click();
    await expect(page.getByTestId('com-owner-current')).toContainText('Asha Owner'); // named in the fixture (P7.0 §2)
    await expect(page.getByTestId('com-owner-current')).toContainText('Named billing owner');
    await page.getByTestId('com-owner-new').selectOption({ label: 'Baraka Owner (test)' });
    await shot(page, '09-billing-owner');
    await page.getByTestId('com-owner-change').click();
    // The owner billed until now holds a promotional subscription: the request is refused until someone confirms it was reviewed.
    await page.getByTestId('com-request-reason').fill('E2E: owners agreed in writing');
    await page.getByTestId('com-request-send').click();
    await expect(page.getByTestId('com-request-error')).toContainText('Confirm they have been reviewed');
    await page.getByTestId('com-owner-reviewed').check();
    await send(page, 'E2E: owners agreed in writing');
    await approve(page);
    await openPartner(page, 'uat_maker', 'Baraka Owner');
    await expect(page.getByTestId('com-sim-gyms')).toContainText('Named billing owner');
  });

  test('governance: registry changes need approval, a protected commitment cannot be overridden, cohorts can be edited', async ({ page }) => {
    // What a feature grants is changed by request, never directly.
    await open(page, 'uat_maker', 'features');
    await page.getByTestId(`com-feature-change-gym.e2e_insights_${run}`).click();
    await page.getByTestId('com-featchange-availability').selectOption('implemented');
    await send(page, 'E2E: shipped in the test build');
    await expect(page.getByTestId(`com-feature-gym.e2e_insights_${run}`)).toContainText('Planned'); // not before approval
    await open(page, 'uat_checker', 'approvals');
    await expect(page.locator('[data-testid^="com-request-asked-"]').first()).toContainText('Availability'); // words, not raw data
    await page.locator('[data-testid^="com-request-approve-"]').first().click();
    await page.getByTestId('com-decision-confirm').click();
    await expect(page.getByTestId('com-approval-notice')).toContainText('Approved');
    await page.locator('#com-appr-tab-all').click();
    await expect(page.locator('[data-testid^="com-request-diff-"]').first()).toContainText('Before');
    await shot(page, '08-approvals-readable');

    // A protected promise to one partner, chosen from the registry (no typed keys).
    await openPartner(page, 'uat_maker', 'Neema Trainer');
    await page.getByTestId('com-sim-arrangement').click();
    await page.getByTestId('com-arr-kind').selectOption('feature_grant');
    await page.getByTestId('com-arr-title').fill('E2E: promised capacity');
    await page.getByTestId('com-pick-search').fill('clients');
    await page.getByTestId('com-pick-trainer.clients').fill('50');
    await expect(page.getByTestId('com-pick-count')).toHaveText('(1 chosen)');
    await page.getByTestId('com-arr-starts').fill(inDays(0));
    await page.getByTestId('com-arr-agreement').fill('E2E-MOU-3');
    await page.getByTestId('com-request-arrangement_create').getByLabel('Protected commitment').check();
    await shot(page, '06-arrangement-feature-picker');
    await send(page, 'E2E: signed capacity commitment');
    await approve(page);

    // An override below it is refused outright, with what was promised. No approval can waive it.
    await openPartner(page, 'uat_maker', 'Neema Trainer');
    await page.getByTestId('com-sim-override').click();
    await page.getByTestId('com-override-feature').selectOption('trainer.clients');
    await page.getByTestId('com-override-limit').fill('5');
    await page.getByTestId('com-request-reason').fill('E2E: try to go below the promise');
    await page.getByTestId('com-request-send').click();
    await expect(page.getByTestId('com-request-error')).toContainText('promises this partner 50');
    await shot(page, '07-override-refused-protected');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // The promise itself is changed by an amendment: a document, an effective date, a second person.
    await page.locator('[data-testid^="com-arr-amend-"]').first().click();
    await expect(page.getByTestId('com-request-send')).toBeDisabled();
    await page.getByTestId('com-pick-trainer.clients').fill('30');
    await page.getByTestId('com-request-document').fill('E2E-MOU-3-A1');
    await page.getByTestId('com-request-effective').fill(inDays(0));
    await send(page, 'E2E: agreed new terms');
    await approve(page);
    await openPartner(page, 'uat_maker', 'Neema Trainer');
    await expect(page.getByTestId('com-sim-arrangements')).toContainText('Ended');
    await expect(page.getByTestId('com-sim-arrangements')).toContainText('In force');

    // Cohort definition: edited directly; a protected cohort needs a reason.
    await open(page, 'uat_maker', 'cohorts');
    await page.getByTestId(`com-cohort-edit-${COHORT_KEY}`).click();
    await page.getByTestId('com-cohort-edit-priority').fill('60');
    await page.getByTestId('com-cohort-edit-save').click();
    await expect(page.getByTestId('com-form-error')).toContainText('Give a reason');
    await page.getByTestId('com-cohort-edit-reason').fill('E2E: priority raised');
    await page.getByTestId('com-cohort-edit-save').click();
    await expect(page.getByTestId(`com-cohort-${COHORT_KEY}`)).toContainText('Priority 60');

    // Changing a default plan is offered as a request with a clear warning (not sent here).
    await page.locator('#com-tab-plans').click();
    await page.getByTestId(`com-plan-default-${PLAN_KEY}`).click();
    await expect(page.getByTestId('com-request-default_plan_set')).toContainText('It must give them what they have today.');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('com-plan-free')).toContainText('Default plan');
  });

  test('insights: shadow observation of real use, plan impact, an estimate that says it is one, and rules that can only observe', async ({ page, request }) => {
    // A few real partner requests, so there is something to observe. They are answered as always.
    const api = process.env.FITFLEX_API_URL!;
    const as = (who: string) => ({ headers: { authorization: `Bearer ${sessions[who].token}` } });
    for (const [who, url] of [['uat_owner_b', '/operator/dashboard'], ['uat_owner_b', '/owner/engagement'], ['uat_trainer_1', '/trainer/bookings'], ['uat_vendor_1', '/vendor/orders']] as const) {
      const r = await request.get(`${api}${url}`, as(who));
      expect(r.status(), `${url} is not refused because of a plan`).toBeLessThan(500);
      expect(r.status()).not.toBe(402);
    }
    await open(page, 'uat_reader', 'insights');
    await expect(page.getByTestId('com-insights-note')).toContainText('Nothing is restricted and nothing is charged');
    await expect(page.getByTestId('com-ins-actual')).toContainText('0');
    await expect(page.getByTestId('com-ins-actual')).toContainText('Actual restrictions');
    await expect.poll(async () => { await page.getByTestId('com-refresh').click(); await page.locator('#com-tab-insights').click(); return Number((await page.getByTestId('com-ins-active').locator('span').first().textContent()) ?? '0'); }, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('com-ins-mode')).toContainText('shadow');
    await shot(page, '13-insights-overview');

    await page.locator('#com-ins-tab-adoption').click();
    await expect(page.getByTestId('com-ins-adoption-table')).toContainText('Attendance reporting');
    await expect(page.getByTestId('com-ins-feature-gym.settlement_history')).toContainText('Never restricted');
    const download = page.waitForEvent('download');
    await page.getByTestId('com-ins-export-adoption').click();
    expect((await download).suggestedFilename()).toMatch(/^fitflex-feature-adoption_.*\.csv$/);
    await shot(page, '14-insights-adoption');

    // What the proposed Basic plan would mean for gyms: Asha owns two gyms, the proposal allows one.
    await page.locator('#com-ins-tab-impact').click();
    await page.getByTestId('com-ins-impact-version').selectOption('pplan_gym_sim_basic_v1');
    await expect(page.getByTestId('com-ins-impact-result')).toContainText('No plan was changed');
    await expect(page.getByTestId('com-impact-row-uat_owner_a')).toContainText('Would need more');
    await expect(page.getByTestId('com-impact-row-uat_owner_a')).toContainText('Gym locations (2 / 1)');
    await shot(page, '15-insights-impact');

    // An illustration from typed prices. [TEST FIGURES, not FitFlex prices.]
    await page.locator('#com-ins-tab-revenue').click();
    await expect(page.getByTestId('com-rev-warning')).toContainText('An illustration, not income');
    await page.getByTestId('com-rev-price-pplan_gym_sim_basic_v1').fill('0');
    await page.getByTestId('com-rev-price-pplan_gym_sim_growth_v1').fill('50000');
    await page.getByTestId('com-rev-price-pplan_gym_sim_pro_v1').fill('120000');
    await page.getByTestId('com-rev-conversion').fill('50');
    await page.getByTestId('com-rev-run').click();
    await expect(page.getByTestId('com-rev-result')).toContainText('Estimate');
    await expect(page.getByTestId('com-rev-actual')).toHaveText('TZS 0');
    await expect(page.getByTestId('com-rev-monthly')).toContainText('TZS');
    await shot(page, '16-insights-revenue');

    await page.locator('#com-ins-tab-defaults').click();
    await expect(page.getByTestId('com-defaults-preserved')).toContainText('Nothing was lost');
    await shot(page, '17-insights-default-plans');

    // The proposals are marked, and cannot be published.
    await open(page, 'uat_maker', 'plans');
    await expect(page.getByTestId('com-plan-sim_basic')).toContainText('Proposal · simulation only');
    await expect(page.getByTestId('com-version-submit-sim_basic-1')).toBeDisabled();
    await expect(page.getByTestId('com-plan-default-sim_basic')).toHaveCount(0);

    // Rules: asked for, approved by someone else, and the only choices are observe or do not observe.
    await page.locator('#com-tab-rules').click();
    await expect(page.getByTestId('com-rules-ceiling')).toContainText('shadow (observe only)');
    await page.getByTestId('com-rule-new').click();
    await expect(page.getByTestId('com-rule-mode').locator('option')).toHaveText(['Shadow (observe)', 'Off']);
    await page.getByTestId('com-rule-scope').selectOption('feature');
    await page.getByTestId('com-rule-feature').selectOption('vendor.reports');
    await page.getByTestId('com-rule-mode').selectOption('off');
    await send(page, 'E2E: pause observing vendor reports');
    await approve(page);
    await open(page, 'uat_reader', 'rules');
    await expect(page.getByTestId('com-rules-table')).toContainText('vendor.reports');
    await expect(page.getByTestId('com-rules-table')).toContainText('In force');
    await shot(page, '18-enforcement-rules');

    // Commercial dates on the simulator: activation is not known until it is approved.
    await openPartner(page, 'uat_maker', 'Neema Trainer');
    await expect(page.getByTestId('com-date-activation')).toHaveText('Not known');
    await expect(page.getByTestId('com-date-registration')).not.toHaveText('Not known');
    await page.getByTestId('com-dates-set').click();
    await page.getByTestId('com-dates-field').fill(inDays(-10));
    await page.getByTestId('com-dates-evidence').fill('E2E: first paid session');
    await send(page, 'E2E: first paid session recorded');
    await approve(page);
    await openPartner(page, 'uat_maker', 'Neema Trainer');
    await expect(page.getByTestId('com-date-activation')).not.toHaveText('Not known');
    await shot(page, '19-commercial-dates');
  });

  test('audit history: every approved change with who asked, who approved and why', async ({ page }) => {
    await open(page, 'uat_checker', 'history');
    const table = page.getByTestId('com-history-table');
    for (const kind of ['plan_version_published', 'subscription_granted', 'cohort_member_added', 'arrangement_approved', 'override_approved', 'gym_billing_owner_set', 'feature_changed', 'arrangement_amended']) {
      await expect(page.getByTestId(`com-event-${kind}`).first()).toBeVisible();
    }
    await expect(table).toContainText('Maker Admin (test) / Checker Admin (test)');
    await expect(table).toContainText('E2E: signed founding offer on file');
    await shot(page, '10-audit-history');
  });

  test('read-only admin: sees every section, can prepare and approve nothing', async ({ page }) => {
    await open(page, 'uat_reader', 'plans');
    await expect(page.getByTestId(`com-plan-${PLAN_KEY}`)).toBeVisible();
    await expect(page.getByTestId('com-plan-new')).toHaveCount(0);
    await expect(page.locator('[data-testid^="com-draft-new-"]')).toHaveCount(0);
    await page.locator('#com-tab-approvals').click();
    await expect(page.getByText('Approving needs the “Commercial: approve changes” permission.')).toBeVisible();
    await page.locator('#com-tab-features').click();
    await expect(page.getByTestId('com-features-table')).toBeVisible();
    await expect(page.getByTestId('com-feature-new')).toHaveCount(0);
    await openPartner(page, 'uat_reader', 'Asha Owner');
    await expect(page.getByTestId('com-sim-grant')).toHaveCount(0);
    await expect(page.locator('[data-testid^="com-override-revoke-"]')).toHaveCount(0);
  });

  test('the three commercial permissions can be given on the Portal Users page', async ({ page }) => {
    // A super-admin: portal staff are only offered the permissions they hold themselves.
    await signIn(page, 'uat_super');
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'New user' }).click();
    for (const label of ['Commercial: view', 'Commercial: prepare changes', 'Commercial: approve changes']) await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    await shot(page, '11-user-permissions');
  });

  test('phone width: no sideways scroll on the overview, plans and simulator', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const tab of ['overview', 'plans', 'approvals']) {
      await open(page, 'uat_maker', tab);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${tab} overflows by ${overflow}px`).toBeLessThanOrEqual(1);
    }
    await shot(page, '12-phone-approvals');
  });
});
