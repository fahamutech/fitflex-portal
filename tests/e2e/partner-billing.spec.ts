// Commercial Management Centre → Revenue (partner billing, P4).
// A REAL local backend with every billing switch on, an isolated test database and TEST accounts (see
// playwright.partner-commercial.config.ts and helpers/partner-commercial-setup.ts). Every price, tax figure and
// policy below is TEST CONFIGURATION, not a FitFlex price or a tax decision.
// The run walks the money path once, in order, with a different person at each step:
// configuration (maker → checker) → subscription and draft invoice → issue → payment notice → verification →
// approval → paid invoice and active subscription → credit note (maker → approver) → reconciliation and reports.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_maker' | 'uat_checker' | 'uat_billing' | 'uat_verifier' | 'uat_pay_checker' | 'uat_fin_maker' | 'uat_fin_checker' | 'uat_fin_reader' | 'uat_reader';
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const API = process.env.FITFLEX_API_URL || 'http://localhost:4340';
const run = Math.random().toString(36).slice(2, 7);
const PLAN_NAME = `E2E Billing Growth ${run}`;
const REFERENCE = `E2EREF${run.toUpperCase()}`;
const state: { versionId?: string; invoiceNumber?: string } = {};

async function api<T = Record<string, unknown>>(who: Who, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions[who].token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(out)}`);
  return out as T;
}
/** A billing request made by one person and approved by another, straight through the API (set-up only). */
async function approved(kind: string, payload: Record<string, unknown>, maker: Who = 'uat_maker', checker: Who = 'uat_checker') {
  const made = await api<{ request: { id: string } }>(maker, 'POST', '/admin/partner-billing/requests', { kind, payload, reason: 'E2E test configuration' });
  return api(checker, 'POST', `/admin/partner-billing/requests/${made.request.id}/decide`, { decision: 'approve' });
}
async function signIn(page: Page, who: Who) {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
}
async function open(page: Page, who: Who, view = 'overview') {
  await signIn(page, who);
  await page.goto('/admin/commercial#revenue');
  await expect(page.getByTestId('rev-test-banner')).toContainText('Test data only');
  if (view !== 'overview') await page.locator(`#rev-tab-${view}`).click();
  await expect(page.getByTestId(`rev-view-${view}`)).toBeVisible();
}
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  const size = page.viewportSize();
  if (size) await page.setViewportSize({ width: 1280, height: 1800 });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (size) await page.setViewportSize(size);
}
const invoiceRow = (page: Page) => page.locator('[data-testid^="rev-invoices-table-"]').filter({ hasText: 'Neema Trainer (test)' }).first();

test.describe('Revenue (partner billing), real backend, TEST documents only', () => {
  test.skip(!flagOn, 'flag-on run only');
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    // TEST configuration, each piece approved by a second person: a billing policy, a tax configuration, an
    // operational plan with a price. The Basic / Growth / Pro simulation plans are not used and cannot be.
    const cfg = await api<{ proposedTestPolicy: Record<string, unknown>; currentPolicy: unknown; taxPolicies: { jurisdiction: string }[] }>('uat_fin_reader', 'GET', '/admin/partner-billing/configuration');
    if (!cfg.currentPolicy) await approved('billing_policy_publish', { rules: cfg.proposedTestPolicy });
    if (!cfg.taxPolicies.some(t => t.jurisdiction === 'TZ-TEST')) await approved('tax_policy_publish', { jurisdiction: 'TZ-TEST', treatment: 'standard', rateBps: 1800, pricesIncludeTax: false });
    const plan = await api<{ plan: { id: string } }>('uat_maker', 'POST', '/admin/partner-commercial/plans', { partnerType: 'trainer', key: `e2e_bill_${run}`, name: PLAN_NAME, rank: 20 });
    const draft = await api<{ version: { id: string } }>('uat_maker', 'POST', `/admin/partner-commercial/plans/${plan.plan.id}/versions`, { priceTzs: 0, billingPeriod: null, entitlements: { features: {}, limits: {} } });
    const publish = await api<{ request: { id: string } }>('uat_maker', 'POST', '/admin/partner-commercial/requests', { kind: 'plan_version_publish', payload: { versionId: draft.version.id }, reason: 'E2E test plan' });
    await api('uat_checker', 'POST', `/admin/partner-commercial/requests/${publish.request.id}/decision`, { decision: 'approve' });
    state.versionId = draft.version.id;
  });

  test('the revenue area says it is test data, shows every switch, and keeps actual revenue at zero', async ({ page }) => {
    await open(page, 'uat_fin_reader');
    await expect(page.getByTestId('rev-test-banner')).toContainText('No partner is charged');
    await expect(page.getByTestId('rev-ov-actual')).toHaveText('TZS 0');
    const switches = page.getByTestId('rev-switches');
    await expect(switches).toContainText('Feature enforcement');
    await expect(switches.locator('li').filter({ hasText: 'Feature enforcement' })).toContainText('Off');
    await expect(switches.locator('li').filter({ hasText: 'Live charging' })).toContainText('Off');
    await expect(switches.locator('li').filter({ hasText: 'Payment provider' })).toContainText('Off');
    // Read-only finance sees no action buttons.
    await page.locator('#rev-tab-subscriptions').click();
    await expect(page.getByTestId('rev-subs-new')).toHaveCount(0);
    await page.locator('#rev-tab-charges').click();
    await expect(page.getByTestId('rev-charge-new')).toHaveCount(0);
  });

  test('a test price is asked for by one person and approved by another; nobody approves their own', async ({ page }) => {
    await open(page, 'uat_maker', 'approvals');
    await page.getByTestId('rev-config-plan_price_set').click();
    await page.getByTestId('rev-config-plan').selectOption(state.versionId!);
    await page.getByTestId('rev-config-price').fill('15000');
    await page.getByTestId('rev-request-reason').fill('E2E test price for the trainer plan');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('rev-appr-notice')).toContainText('Sent for approval');
    // The maker sees their own request with no approve button.
    await expect(page.locator('[data-testid^="rev-appr-own-"]')).toHaveCount(1);
    await expect(page.locator('[data-testid^="rev-appr-approve-"]')).toHaveCount(0);
    await shot(page, '20-revenue-approval-own-request');

    const second = await page.context().browser()!.newContext();
    const checker = await second.newPage();
    await open(checker, 'uat_checker', 'approvals');
    await expect(checker.getByTestId('rev-approvals-list')).toContainText('Plan price (test)');
    await shot(checker, '21-revenue-approval-checker');
    await checker.locator('[data-testid^="rev-appr-approve-"]').first().click();
    await expect(checker.getByTestId('rev-appr-notice')).toContainText('Approved');
    await second.close();
  });

  test('a paid subscription starts as "awaiting payment" with a draft invoice; issuing gives it a number once', async ({ page }) => {
    await open(page, 'uat_billing', 'subscriptions');
    await page.getByTestId('rev-subs-new').click();
    await page.getByTestId('com-partner-q').fill('Neema');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_1').click();
    await page.getByTestId('rev-subscribe-plan').selectOption(state.versionId!);
    await page.getByTestId('rev-subscribe-tax').selectOption('TZ-TEST');
    await expect(page.getByTestId('rev-subscribe-price')).toContainText('TZS 15,000');
    await shot(page, '22-revenue-new-subscription');
    await page.getByTestId('rev-subscribe-save').click();
    await expect(page.getByTestId('rev-subs-notice')).toContainText('TZS 17,700');
    await expect(page.getByTestId('rev-subs-table')).toContainText('Awaiting payment');
    await shot(page, '23-revenue-subscriptions');

    await page.locator('#rev-tab-invoices').click();
    await expect(invoiceRow(page)).toContainText('Draft');
    await invoiceRow(page).locator('button').first().click();
    await expect(page.getByTestId('rev-invoice-test-notice')).toContainText('Not a valid fiscal receipt');
    await expect(page.getByTestId('rev-invoice-total')).toHaveText('TZS 17,700');
    await shot(page, '24-revenue-invoice-draft-preview');
    await page.getByTestId('rev-invoice-issue').click();
    await expect(page.getByTestId('rev-invoice-notice')).toContainText('can no longer be changed');
    await expect(page.getByTestId('rev-invoice-number')).toHaveText(/^TEST-INV-\d{4}-\d{6}$/);
    state.invoiceNumber = (await page.getByTestId('rev-invoice-number').textContent()) ?? '';
    await expect(page.getByTestId('rev-invoice-issue')).toHaveCount(0);
    await expect(page.getByTestId('rev-invoice-balance')).toHaveText('TZS 17,700');
    await shot(page, '25-revenue-invoice-issued');
  });

  test('manual payment: recorded by one person, verified by a second, approved by a third; only then is it paid and active', async ({ page }) => {
    // 1. A payment notice is recorded. Nothing is paid and nothing is active.
    await open(page, 'uat_verifier', 'invoices');
    await invoiceRow(page).locator('button').first().click();
    await page.getByTestId('rev-invoice-record-payment').click();
    await page.getByTestId('rev-notice-reference').fill(REFERENCE);
    await page.getByTestId('rev-notice-evidence').fill('TEST-SLIP-001');
    await shot(page, '26-revenue-payment-notice-form');
    await page.getByTestId('rev-notice-save').click();
    await expect(page.getByTestId('rev-invoice-notice')).toContainText('still has to be verified');
    await expect(page.getByTestId('rev-invoice-status')).toContainText('Issued');
    // The same reference again is refused.
    await page.getByTestId('rev-invoice-record-payment').click();
    await page.getByTestId('rev-notice-reference').fill(REFERENCE.toLowerCase());
    await page.getByTestId('rev-notice-save').click();
    await expect(page.getByTestId('rev-notice-error')).toContainText('already on another payment notice');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // The person who recorded it cannot verify it.
    await page.locator('#rev-tab-payments').click();
    await expect(page.locator('[data-testid^="rev-pay-own-"]')).toContainText('someone else verifies');
    await expect(page.locator('[data-testid^="rev-pay-verify-"]')).toHaveCount(0);
    await shot(page, '27-revenue-payment-own-notice');

    // 2. A second person verifies. Still nothing is paid.
    const b = await page.context().browser()!.newContext();
    const verifier = await b.newPage();
    await open(verifier, 'uat_billing', 'payments');
    await expect(verifier.locator('[data-testid^="rev-pay-verify-"]')).toHaveCount(0); // the billing administrator is not a verifier
    await b.close();
    const c = await page.context().browser()!.newContext();
    const second = await c.newPage();
    await open(second, 'uat_fin_checker', 'payments');
    await second.locator('[data-testid^="rev-pay-verify-"]').first().click();
    await expect(second.getByTestId('rev-pay-notice')).toContainText('A different person can now approve');
    // The verifier holds the approve permission too, and still cannot approve what they verified.
    await expect(second.locator('[data-testid^="rev-pay-own-"]')).toContainText('someone else approves');
    await expect(second.locator('[data-testid^="rev-pay-approve-"]')).toHaveCount(0);
    await shot(second, '28-revenue-payment-verified');
    await c.close();

    // 3. A third person approves: the invoice is paid and the subscription is active.
    const d = await page.context().browser()!.newContext();
    const third = await d.newPage();
    await open(third, 'uat_pay_checker', 'payments');
    await third.locator('[data-testid^="rev-pay-approve-"]').first().click();
    await expect(third.getByTestId('rev-pay-notice')).toContainText('Approved and applied');
    await third.locator('#rev-tab-invoices').click();
    await expect(invoiceRow(third)).toContainText('Paid');
    await invoiceRow(third).locator('button').first().click();
    await expect(third.getByTestId('rev-invoice-balance')).toHaveText('TZS 0');
    await shot(third, '29-revenue-invoice-paid');
    await third.keyboard.press('Escape');
    await third.locator('#rev-tab-subscriptions').click();
    await expect(third.getByTestId('rev-subs-table')).toContainText('Active');
    await shot(third, '30-revenue-subscription-active');
    await d.close();
  });

  test('a credit note is asked for and approved by different people; the invoice itself is not rewritten', async ({ page }) => {
    await open(page, 'uat_fin_maker', 'invoices');
    await invoiceRow(page).locator('button').first().click();
    await expect(page.getByTestId('rev-invoice-void')).toHaveCount(0); // a paid invoice cannot be voided
    await page.getByTestId('rev-invoice-credit-note').click();
    await page.getByTestId('rev-credit-note-amount').fill('5900');
    await page.getByTestId('rev-request-reason').fill('E2E: part of the period was not delivered');
    await shot(page, '31-revenue-credit-note-request');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('rev-invoice-notice')).toContainText('Sent for approval');

    const b = await page.context().browser()!.newContext();
    const checker = await b.newPage();
    await open(checker, 'uat_fin_checker', 'approvals');
    await expect(checker.getByTestId('rev-approvals-list')).toContainText('Credit note');
    await checker.locator('[data-testid^="rev-appr-approve-"]').first().click();
    await expect(checker.getByTestId('rev-appr-notice')).toContainText('Approved');
    await checker.locator('#rev-tab-credits').click();
    await expect(checker.getByTestId('rev-credit-notes-table')).toContainText(/TEST-CN-\d{4}-\d{6}/);
    await expect(checker.getByTestId('rev-credit-notes-table')).toContainText('TZS 5,900');
    await shot(checker, '32-revenue-credits-and-adjustments');
    await checker.locator('#rev-tab-invoices').click();
    await invoiceRow(checker).locator('button').first().click();
    await expect(checker.getByTestId('rev-invoice-number')).toHaveText(state.invoiceNumber!);
    await expect(checker.getByTestId('rev-invoice-total')).toHaveText('TZS 17,700');
    await b.close();
  });

  test('reports keep invoiced, collected and outstanding apart; the books reconcile; history and exports are there', async ({ page }) => {
    await open(page, 'uat_fin_reader');
    await expect(page.getByTestId('rev-ov-invoiced')).toHaveText('TZS 17,700');
    await expect(page.getByTestId('rev-ov-collected')).toHaveText('TZS 17,700');
    await expect(page.getByTestId('rev-ov-outstanding')).toHaveText('TZS 0');
    await expect(page.getByTestId('rev-ov-mrr')).toHaveText('TZS 15,000');
    await expect(page.getByTestId('rev-ov-actual')).toHaveText('TZS 0');
    await shot(page, '33-revenue-overview');
    await page.locator('#rev-tab-reconciliation').click();
    await expect(page.getByTestId('rev-recon-balanced')).toContainText('equals the payments allocated');
    await expect(page.getByTestId('rev-allocations-table')).toContainText('TZS 17,700');
    await shot(page, '34-revenue-reconciliation');
    await page.locator('#rev-tab-charges').click();
    await expect(page.getByTestId('rev-charges-table')).toContainText('Invoiced');
    await shot(page, '35-revenue-charges');
    await page.locator('#rev-tab-receivables').click();
    await expect(page.getByTestId('rev-view-receivables')).toContainText('Nothing is outstanding');
    await shot(page, '36-revenue-receivables');
    await page.locator('#rev-tab-history').click();
    await expect(page.getByTestId('rev-history-table')).toContainText('payment notice approved');
    await expect(page.getByTestId('rev-history-table')).toContainText('subscription activated');
    await shot(page, '37-revenue-history');
    await page.locator('#rev-tab-reports').click();
    await expect(page.getByTestId('rev-prices-table')).toContainText(PLAN_NAME);
    await expect(page.getByTestId('rev-tax-table')).toContainText('TZ-TEST');
    const download = page.waitForEvent('download');
    await page.getByTestId('rev-export-invoices').click();
    expect((await download).suggestedFilename()).toContain('TEST');
    await shot(page, '38-revenue-reports');
    // Someone with commercial read access only has no revenue section at all.
    const b = await page.context().browser()!.newContext();
    const other = await b.newPage();
    await signIn(other, 'uat_reader');
    await other.goto('/admin/commercial#revenue');
    await expect(other.getByTestId('com-banner-title')).toBeVisible();
    await expect(other.locator('#com-tab-revenue')).toHaveCount(0);
    await b.close();
  });

  test('a reversed payment opens a guided reconciliation; access is kept and the decision is recorded', async ({ page }) => {
    // Asked by one person, approved by another.
    await open(page, 'uat_fin_maker', 'payments');
    await page.getByTestId('rev-pay-filter').selectOption('approved');
    await page.locator('[data-testid^="rev-pay-reverse-"]').first().click();
    await page.getByTestId('rev-request-reason').fill('E2E: the bank recalled the transfer');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('rev-pay-notice')).toContainText('Sent for approval');
    const b = await page.context().browser()!.newContext();
    const checker = await b.newPage();
    await open(checker, 'uat_fin_checker', 'approvals');
    await expect(checker.getByTestId('rev-approvals-list')).toContainText('Reverse payment');
    await checker.locator('[data-testid^="rev-appr-approve-"]').first().click();
    await expect(checker.getByTestId('rev-appr-notice')).toContainText('Approved');
    await b.close();

    // The billing administrator is guided through what it affects. Nothing was switched off.
    const c = await page.context().browser()!.newContext();
    const admin = await c.newPage();
    await open(admin, 'uat_billing', 'reconciliation');
    // What needs a person is counted at the top; each count jumps to its list.
    await expect(admin.getByTestId('rev-recon-count-reversals')).toContainText('1');
    await expect(admin.getByTestId('rev-recon-summary').locator('a')).toHaveCount(5);
    await admin.locator('[data-testid^="rev-reversal-open-"]').first().click();
    await expect(admin.getByTestId('rev-reversal-payment')).toContainText('TZS 17,700');
    await expect(admin.getByTestId('rev-reversal-outstanding')).toHaveText('TZS 17,700');
    await expect(admin.getByTestId('rev-reversal-subscription')).toContainText('Active');
    await expect(admin.getByTestId('rev-reversal-subscription')).toContainText('Access has not been removed');
    await expect(admin.getByTestId('rev-reversal-actions')).toContainText('Wait for a new payment');
    await shot(admin, '40-revenue-reversal-guide');
    await admin.getByTestId('rev-reversal-decision-select').selectOption('await_new_payment');
    await admin.getByTestId('rev-reversal-note').fill('E2E: the partner will pay again this week');
    await admin.getByTestId('rev-reversal-save').click();
    await expect(admin.getByTestId('rev-reversal-saved')).toContainText('No financial record or subscription was changed');
    await expect(admin.getByTestId('rev-reversal-decision')).toContainText('Wait for a new payment');
    await admin.keyboard.press('Escape');
    await admin.locator('#rev-tab-subscriptions').click();
    await expect(admin.getByTestId('rev-subs-table')).toContainText('Active');
    await admin.locator('#rev-tab-invoices').click();
    await expect(invoiceRow(admin)).toContainText('Issued');
    await c.close();
  });

  test('the revenue section works on a phone-sized screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'uat_fin_reader');
    await expect(page.getByTestId('rev-overview-figures')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '39-revenue-mobile.png') });
    // Every section with a table, at phone width: the table scrolls inside its card and the page does not.
    for (const view of ['charges', 'invoices', 'payments', 'reconciliation', 'subscriptions', 'credits', 'reports']) {
      await page.locator(`#rev-tab-${view}`).click();
      await expect(page.getByTestId(`rev-view-${view}`)).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), view).toBeLessThanOrEqual(1);
    }
  });
});
