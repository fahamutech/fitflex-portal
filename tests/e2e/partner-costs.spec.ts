// Commercial Management Centre → Revenue → Cost and margin (P5a). A REAL local backend with PARTNER_USAGE_COSTS on, an
// isolated test database and TEST accounts (see playwright.partner-commercial.config.ts). Every provider, rate, statement and
// figure below is TEST data: no provider is called, no real tariff is assumed, nothing is charged.
// The run: the overview says the registry is test-only → a provider and a service are added → a rate is drafted by one person
// and is in force only after another approves (never the same person) → a test statement is reconciled and its differences
// are listed → the simulator writes nothing and asks for an exception on a loss-making setting → the margin report shows a
// definition for every figure and takes a picked partner → a read-only person sees no actions → it works at phone width.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_maker' | 'uat_checker' | 'uat_billing' | 'uat_fin_reader';
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const API = process.env.FITFLEX_API_URL || 'http://localhost:4340';
const run = Math.random().toString(36).slice(2, 7);
const PROVIDER = `e2e.prov_${run}`;
const SERVICE = `e2e.sms_${run}`;
const STATEMENT = `E2E-ST-${run}`;

async function api<T = Record<string, unknown>>(who: Who, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions[who].token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(out)}`);
  return out as T;
}
async function open(page: Page, who: Who) {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
  await page.goto('/admin/commercial#revenue');
  await expect(page.getByTestId('rev-test-banner')).toBeVisible();
  await page.locator('#rev-tab-costs').click();
  await expect(page.getByTestId('cst-note')).toContainText('No provider is called');
}
const section = async (page: Page, key: string) => { await page.locator(`#cst-tab-${key}`).click(); };
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  const size = page.viewportSize();
  if (size && size.width >= 1000) await page.setViewportSize({ width: 1280, height: 2000 });
  await page.getByTestId('cst-note').first().evaluate(el => el.scrollIntoView({ block: 'start' })).catch(() => undefined);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (size && size.width >= 1000) await page.setViewportSize(size);
}

test.describe('Cost and margin, real backend, TEST records only', () => {
  test.skip(!flagOn, 'flag-on run only');
  test.describe.configure({ mode: 'serial' });

  test('the overview says it is test-only; a provider and a service are added', async ({ page }) => {
    await open(page, 'uat_maker');
    await expect(page.getByTestId('cst-overview')).toBeVisible();
    await shot(page, 'costs-overview');
    await section(page, 'providers');
    await page.getByTestId('cst-provider-new').click();
    await page.getByTestId('cst-provider-key').fill(PROVIDER);
    await page.getByTestId('cst-provider-name').fill(`E2E SMS provider ${run}`);
    await page.getByTestId('cst-provider-channel').selectOption('sms');
    await page.getByTestId('cst-provider-save').click();
    await expect(page.getByTestId('cst-notice')).toContainText('Provider added');
    await section(page, 'providers');
    await expect(page.getByTestId('cst-providers')).toContainText(PROVIDER);
    await shot(page, 'costs-providers');

    await section(page, 'services');
    await page.getByTestId('cst-service-new').click();
    const providers = await api<{ rows: { id: string; key: string }[] }>('uat_maker', 'GET', '/admin/partner-costs/providers');
    await page.getByTestId('cst-service-provider').selectOption(providers.rows.find(p => p.key === PROVIDER)!.id);
    await page.getByTestId('cst-service-key').fill(SERVICE);
    await page.getByTestId('cst-service-name').fill('E2E SMS segment');
    await page.getByTestId('cst-service-unit').fill('segment');
    await page.getByTestId('cst-service-save').click();
    await expect(page.getByTestId('cst-notice')).toContainText('Service added');
    await section(page, 'services');
    await expect(page.getByTestId('cst-services')).toContainText(SERVICE);
    await shot(page, 'costs-services');
  });

  test('a rate is drafted by one person and is in force only after a different person approves', async ({ page }) => {
    await open(page, 'uat_maker');
    await section(page, 'rates');
    const services = await api<{ rows: { id: string; key: string }[] }>('uat_maker', 'GET', '/admin/partner-costs/services');
    const serviceId = services.rows.find(s => s.key === SERVICE)!.id;
    await page.getByTestId('cst-rate-service').selectOption(serviceId);
    await page.getByTestId('cst-rate-new').click();
    await page.getByTestId('cst-rate-cost').fill('12.5');
    await page.getByTestId('cst-rate-save').click();
    await expect(page.getByTestId('cst-notice')).toContainText('Draft rate saved');
    await section(page, 'rates');
    await page.getByTestId('cst-rate-service').selectOption(serviceId);
    await expect(page.getByTestId('cst-rates-table')).toContainText('Test fixture');
    await expect(page.getByTestId('cst-rates-table')).toContainText('Draft');
    await page.getByTestId('cst-rate-publish-1').click();
    await page.getByTestId('rev-request-reason').fill('E2E test fixture rate, not a real tariff');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('cst-notice')).toContainText('Sent for approval');

    const reqs = await api<{ rows: { id: string; kind: string; status: string; requestedBy: string }[] }>('uat_checker', 'GET', '/admin/partner-costs/requests?status=pending');
    const mine = reqs.rows.find(r => r.kind === 'cost_rate_publish' && r.requestedBy === 'uat_maker')!;
    // The maker cannot approve their own request.
    const self = await fetch(`${API}/admin/partner-billing/requests/${mine.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions.uat_maker.token}` }, body: JSON.stringify({ decision: 'approve' }) });
    expect(self.ok).toBe(false);
    await section(page, 'approvals');
    await expect(page.getByTestId('cst-approvals-table')).toContainText('Publish a cost rate');
    await expect(page.getByTestId(`cst-approve-${mine.id}`)).toHaveCount(0);
    await shot(page, 'costs-approvals');
    await api('uat_checker', 'POST', `/admin/partner-billing/requests/${mine.id}/decide`, { decision: 'approve' });

    await section(page, 'rates');
    await page.getByTestId('cst-rate-service').selectOption(serviceId);
    await expect(page.getByTestId('cst-rates-table')).toContainText('Approved');
    await expect(page.getByTestId('cst-rates-table')).toContainText('Tariff not verified');
    await shot(page, 'costs-rates');
    await section(page, 'audit');
    await expect(page.getByTestId('cst-audit-table')).toContainText('Rate published');
    await shot(page, 'costs-audit');
  });

  test('a test statement is reconciled: actual costs are recorded and each difference is listed once', async ({ page }) => {
    await open(page, 'uat_billing');
    await section(page, 'reconciliation');
    await page.getByTestId('cst-statement-new').click();
    const providers = await api<{ rows: { id: string; key: string }[] }>('uat_billing', 'GET', '/admin/partner-costs/providers');
    await page.getByTestId('cst-statement-provider').selectOption(providers.rows.find(p => p.key === PROVIDER)!.id);
    await page.getByTestId('cst-statement-ref').fill(STATEMENT);
    const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    await page.getByTestId('cst-statement-start').fill(`${today.slice(0, 8)}01`);
    await page.getByTestId('cst-statement-end').fill(today);
    // Two lines for the same operation (our source reference): the first has no matching usage, the second is a duplicate.
    await page.getByTestId('cst-statement-lines').fill(`${SERVICE}, 3, 37.5, PRV-${run}-1, SRC-${run}\n${SERVICE}, 3, 37.5, PRV-${run}-2, SRC-${run}`);
    await page.getByTestId('cst-statement-save').click();
    await expect(page.getByTestId('cst-notice')).toContainText('Test statement recorded');
    await section(page, 'reconciliation');
    await page.getByTestId(`cst-reconcile-${STATEMENT}`).click();
    await expect(page.getByTestId('cst-notice')).toContainText('Reconciled 2 lines');
    await section(page, 'reconciliation');
    await expect(page.getByTestId('cst-items-open')).toContainText('Charged twice');
    await expect(page.getByTestId('cst-items-table')).toContainText('No matching usage');
    await shot(page, 'costs-reconciliation');
    // Reconciling again opens nothing new.
    await page.getByTestId(`cst-reconcile-${STATEMENT}`).click();
    await expect(page.getByTestId('cst-notice')).toContainText('0 new differences');
    await section(page, 'ledger');
    await page.getByTestId('cst-ledger-kind').selectOption('actual');
    await expect(page.getByTestId('cst-ledger-table')).toContainText('Actual');
    await shot(page, 'costs-ledger');
  });

  test('the simulator writes nothing and asks for an exception on a loss-making setting; margin figures carry definitions', async ({ page }) => {
    const before = await api<{ counts: Record<string, number> }>('uat_fin_reader', 'GET', '/admin/partner-costs/overview');
    await open(page, 'uat_fin_reader');
    await section(page, 'simulator');
    await expect(page.getByTestId('cst-sim-run')).toBeDisabled();
    await page.getByTestId('cst-sim-unitCostTzs').fill('20');
    await page.getByTestId('cst-sim-expectedUses').fill('100');
    await page.getByTestId('cst-sim-overageRateTzs').fill('10');
    await page.getByTestId('cst-sim-run').click();
    await expect(page.getByTestId('cst-sim-only')).toContainText('Nothing was saved');
    await expect(page.getByTestId('cst-sim-warnings')).toContainText('Overage price is below the delivery cost');
    await expect(page.getByTestId('cst-sim-exception')).toContainText('approves nothing');
    await shot(page, 'costs-simulator');
    const after = await api<{ counts: Record<string, number> }>('uat_fin_reader', 'GET', '/admin/partner-costs/overview');
    expect(after.counts).toEqual(before.counts);

    await section(page, 'margin');
    await expect(page.getByTestId('cst-m-collectionsVerified')).toContainText('Payments verified');
    await expect(page.getByTestId('cst-m-revenueRecognised')).toContainText('Not worked out yet');
    await expect(page.getByTestId('cst-m-grossContribution')).toBeVisible();
    await shot(page, 'costs-margin');
    // Finance-only staff cannot search partners (access unchanged in P5a): they filter by type instead.
    await expect(page.getByTestId('cst-margin-nosearch')).toBeVisible();
    await expect(page.getByTestId('cst-margin-partner')).toHaveCount(0);
  });

  test('BL-49: the margin report is narrowed to a picked partner, never a typed account identifier', async ({ page }) => {
    await open(page, 'uat_billing');
    await section(page, 'margin');
    const picker = page.getByTestId('cst-margin-partner');
    await picker.getByTestId('com-partner-q').fill('Neema');
    await picker.getByTestId('com-partner-search').click();
    await picker.getByTestId('com-partner-open-uat_trainer_1').click();
    await expect(picker.getByTestId('rev-picked-partner')).toContainText('Neema Trainer (test)');
    await expect(page.getByTestId('cst-margin-revenue')).toBeVisible();
  });

  test('a read-only finance person sees no actions; the section works at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'uat_fin_reader');
    await section(page, 'providers');
    await expect(page.getByTestId('cst-providers')).toContainText(PROVIDER);
    await expect(page.getByTestId('cst-provider-new')).toHaveCount(0);
    await section(page, 'reconciliation');
    await expect(page.getByTestId('cst-statement-new')).toHaveCount(0);
    await expect(page.locator('[data-testid^="cst-item-resolve-"]')).toHaveCount(0);
    for (const s of ['overview', 'rates', 'ledger', 'simulator', 'margin', 'approvals', 'audit']) {
      await section(page, s);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `no sideways scroll in ${s}`).toBeLessThanOrEqual(1);
    }
    await section(page, 'margin');
    await shot(page, 'costs-phone');
  });
});
