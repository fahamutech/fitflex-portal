// Commercial Management Centre → Revenue → Provider payments (P5c). A REAL local backend with the provider admin and
// reconciliation switches on, an isolated test database and TEST accounts (see playwright.partner-commercial.config.ts).
// AzamPay SANDBOX ONLY and nothing is called here: no credentials are given, so no payment can start. One held payment is
// seeded straight into the test database (a TEST row, as AzamPay's signed callback would leave it when the amount differs).
// The run: figures keep "asked for", verified, applied and credit apart → health shows the switches and that AzamPay is not
// configured → a read-only person sees no actions → the reconciler proposes "no money arrived" with evidence → the reconciler
// cannot open finance approvals (narrow scope) → a different finance approver approves it → the case is closed and nothing was applied.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_reconciler' | 'uat_fin_checker' | 'uat_fin_reader';
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const run = Math.random().toString(36).slice(2, 7);
const seeded: { caseId?: string; attemptId?: string } = {};

/** Seeds one held provider payment against an existing TEST invoice. Isolated e2e database only (the config refused others). */
async function seedHeldCase() {
  const need = createRequire(path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'package.json'));
  const knex = need('knex');
  const db = knex({ client: 'pg', connection: process.env.FITFLEX_E2E_DATABASE_URL! });
  try {
    const inv = await db('PartnerInvoice').whereNot({ status: 'draft' }).whereNotNull('number').orderBy('createdAt').first();
    if (!inv) throw new Error('no issued TEST invoice to attach the held payment to (the billing project runs first)');
    const ref = `pbk${(run + 'e2eheldpayment0000000000000').slice(0, 27)}`;
    const attemptId = `ppa_e2e_${run}`;
    const caseId = `ppc_e2e_${run}`;
    const now = new Date();
    await db('PartnerPaymentAttempt').insert({
      id: attemptId, reference: ref, billingAccountId: inv.billingAccountId, invoiceId: inv.id, invoiceNumber: inv.number, amountTzs: 17700,
      environment: 'sandbox', operator: 'Airtel', phoneLast3: '123', initiatedBy: 'uat_trainer_1', idempotencyKey: `e2e-${run}`,
      // P5c.1: keyed fingerprint columns (format only; this seeded row is never replayed).
      requestHash: `e2e.${'0'.repeat(64)}`, fingerprintKeyVersion: 'e2e', destinationKey: `e2e.${'1'.repeat(64)}`,
      status: 'reconciliation_required', initiationOutcome: 'accepted', providerTransactionId: `E2ETXN${run}`, verifiedAmountTzs: null,
      initiatedAt: now, closedAt: null, updatedAt: now, isTest: true,
    });
    await db('PartnerProviderCase').insert({
      id: caseId, attemptId, billingAccountId: inv.billingAccountId, invoiceId: inv.id, kind: 'amount_mismatch', providerTransactionId: `E2ETXN${run}`,
      reportedAmountTzs: 17000, expectedAmountTzs: 17700, status: 'open', openedAt: now, isTest: true,
    });
    Object.assign(seeded, { caseId, attemptId });
  } finally { await db.destroy(); }
}

async function open(page: Page, who: Who) {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
  await page.goto('/admin/commercial#revenue');
  await expect(page.getByTestId('rev-test-banner')).toBeVisible();
  await page.locator('#rev-tab-provider').click();
  await expect(page.getByTestId('prv-note')).toContainText('AzamPay SANDBOX');
}
const section = async (page: Page, key: string) => { await page.locator(`#prv-tab-${key}`).click(); };
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

test.describe('Provider payments, real backend, TEST records only', () => {
  test.skip(!flagOn, 'flag-on run only');
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(seedHeldCase);

  test('figures keep asked-for, verified, applied, credit and held apart; held money is not applied', async ({ page }) => {
    await open(page, 'uat_fin_reader');
    await expect(page.getByTestId('prv-figures')).toBeVisible();
    await expect(page.getByTestId('prv-fig-held')).toHaveText('TZS 17,000');
    await expect(page.getByTestId('prv-fig-allocated')).toHaveText('TZS 0');
    await expect(page.getByTestId('prv-fig-credited')).toHaveText('TZS 0');
    await expect(page.getByTestId('prv-definitions')).toContainText('Verified = applied to invoices + account credit + reversed');
    await expect(page.getByTestId('prv-fig-reversed')).toHaveText('TZS 0');
    await expect(page.getByTestId('prv-fig-unknown')).toHaveText('TZS 0');
    await expect(page.getByTestId('prv-books-unbalanced')).toHaveCount(0);
    await shot(page, 'p5c-provider-figures');
  });

  test('health shows the switches, that AzamPay is not configured, and capabilities; a read-only person cannot run or propose', async ({ page }) => {
    await open(page, 'uat_fin_reader');
    await section(page, 'health');
    await expect(page.getByTestId('prv-health-env')).toHaveText('Not configured');
    await expect(page.getByTestId('prv-switches')).toContainText('Start payments: off');
    await expect(page.getByTestId('prv-switches')).toContainText('Reconciliation job: on');
    await expect(page.getByTestId('prv-reconcile-now')).toHaveCount(0);
    await section(page, 'cases');
    await expect(page.getByTestId(`prv-cases-table-${seeded.caseId}`)).toContainText('Amount differs');
    await expect(page.getByTestId(`prv-resolve-${seeded.caseId}`)).toHaveCount(0);
    await section(page, 'attempts');
    await page.getByTestId(`prv-open-${seeded.attemptId}`).click();
    await expect(page.getByTestId('prv-attempt-dialog')).toContainText('Held for review');
    // Only the last three digits of the phone are kept; nothing else of it is shown.
    await expect(page.getByTestId(`prv-attempts-table-${seeded.attemptId}`)).toContainText('***123');
  });

  test('the reconciler runs reconciliation and proposes "no money arrived" with evidence, and cannot approve it', async ({ page }) => {
    await open(page, 'uat_reconciler');
    await section(page, 'health');
    await page.getByTestId('prv-reconcile-now').click();
    await expect(page.getByTestId('prv-notice')).toContainText(/Done: \d+ expired|already running/);
    await section(page, 'cases');
    await page.getByTestId(`prv-resolve-${seeded.caseId}`).click();
    await page.getByTestId('prv-resolution').selectOption('no_funds');
    await expect(page.getByTestId('prv-resolve-send')).toBeDisabled();
    await page.getByTestId('prv-evidence').fill(`AzamPay sandbox statement, no line for E2ETXN${run}`);
    await page.getByTestId('prv-reason').fill('No money arrived for this transaction (TEST).');
    await shot(page, 'p5c-provider-propose');
    await page.getByTestId('prv-resolve-send').click();
    await expect(page.getByTestId('prv-notice')).toContainText('A finance approver decides it');
    // Nothing moves until a finance approver decides: the case stays open.
    await expect(page.getByTestId(`prv-cases-table-${seeded.caseId}`)).toContainText('Open');
    // The reconciler's scope is narrow: the finance approvals list is closed to them (they cannot decide anything).
    await page.locator('#rev-tab-approvals').click();
    await expect(page.getByText('You don’t have permission for this.')).toBeVisible();
    await expect(page.locator('[data-testid^="rev-appr-approve-"]')).toHaveCount(0);
  });

  test('a different finance approver approves; the case closes and nothing is applied', async ({ page }) => {
    await open(page, 'uat_fin_checker');
    await page.locator('#rev-tab-approvals').click();
    const req = page.locator('[data-testid^="rev-request-"]').filter({ hasText: 'Close a held provider payment' }).first();
    await req.locator('[data-testid^="rev-appr-approve-"]').click();
    await expect(page.getByTestId('rev-appr-notice')).toBeVisible();
    await page.locator('#rev-tab-provider').click();
    await section(page, 'cases');
    await expect(page.getByTestId(`prv-cases-table-${seeded.caseId}`)).toContainText('Closed');
    await section(page, 'overview');
    await expect(page.getByTestId('prv-fig-held')).toHaveText('TZS 0');
    await expect(page.getByTestId('prv-fig-allocated')).toHaveText('TZS 0');
    await shot(page, 'p5c-provider-closed');
  });

  test('works at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'uat_fin_reader');
    await expect(page.getByTestId('prv-figures')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
