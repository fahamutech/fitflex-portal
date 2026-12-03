// Commercial Management Centre → Revenue → Add-ons (partner add-ons, P4b).
// A REAL local backend with PARTNER_ADDONS on, an isolated test database and TEST accounts (see
// playwright.partner-commercial.config.ts). Every price and add-on below is TEST CONFIGURATION.
// The run: an add-on is created and drafted → published by a second person → priced → ordered for a partner who
// is on the FREE default plan (no subscription) → paid through the ordinary invoice → active; then one is given
// free of charge by approval. Nothing is restricted at any point.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_maker' | 'uat_checker' | 'uat_billing' | 'uat_verifier' | 'uat_pay_checker' | 'uat_fin_checker' | 'uat_fin_reader';
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const API = process.env.FITFLEX_API_URL || 'http://localhost:4340';
const run = Math.random().toString(36).slice(2, 7);
const NAME = `E2E Extra clients ${run}`;
const KEY = `e2e.clients.${run}`;
const state: { versionId?: string; addOnId?: string } = {};

async function api<T = Record<string, unknown>>(who: Who, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions[who].token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(out)}`);
  return out as T;
}
async function approved(kind: string, payload: Record<string, unknown>, maker: Who = 'uat_maker', checker: Who = 'uat_checker') {
  const made = await api<{ request: { id: string } }>(maker, 'POST', '/admin/partner-billing/requests', { kind, payload, reason: 'E2E test configuration' });
  return api(checker, 'POST', `/admin/partner-billing/requests/${made.request.id}/decide`, { decision: 'approve' });
}
async function open(page: Page, who: Who) {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
  await page.goto('/admin/commercial#revenue');
  await expect(page.getByTestId('rev-test-banner')).toBeVisible();
  await page.locator('#rev-tab-addons').click();
  await expect(page.getByTestId('ado-note')).toContainText('the free plan included');
}
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  const size = page.viewportSize();
  if (size) await page.setViewportSize({ width: 1280, height: 1800 });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (size) await page.setViewportSize(size);
}
const catalogueRow = (page: Page) => page.locator('[data-testid^="ado-catalogue-table-"]').filter({ hasText: NAME });
const heldRow = (page: Page, partner: string) => page.locator('[data-testid^="ado-held-table-"]').filter({ hasText: partner }).filter({ hasText: NAME });

test.describe('Add-ons, real backend, TEST records only', () => {
  test.skip(!flagOn, 'flag-on run only');
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const cfg = await api<{ proposedTestPolicy: Record<string, unknown>; currentPolicy: unknown; taxPolicies: { jurisdiction: string }[] }>('uat_fin_reader', 'GET', '/admin/partner-billing/configuration');
    if (!cfg.currentPolicy) await approved('billing_policy_publish', { rules: cfg.proposedTestPolicy });
    if (!cfg.taxPolicies.some(t => t.jurisdiction === 'TZ-TEST')) await approved('tax_policy_publish', { jurisdiction: 'TZ-TEST', treatment: 'standard', rateBps: 1800, pricesIncludeTax: false });
    for (const [subjectType, subjectId] of [['trainer', 'uat_trainer_1'], ['trainer', 'uat_trainer_2']]) await api('uat_billing', 'POST', '/admin/partner-billing/accounts/tax-jurisdiction', { subjectType, subjectId, jurisdiction: 'TZ-TEST' });
  });

  test('an add-on is created and drafted by one person and published by another; nobody publishes their own', async ({ page }) => {
    await open(page, 'uat_maker');
    await expect(page.getByTestId('ado-overview')).toContainText('Nothing is restricted');
    await page.getByTestId('ado-new').click();
    await page.getByTestId('ado-new-name').fill(NAME);
    await page.getByTestId('ado-new-key').fill(KEY);
    await page.getByTestId('ado-new-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('sells nothing until a version is approved');
    await catalogueRow(page).locator('[data-testid^="ado-draft-"]').click();
    await page.getByTestId('ado-draft-feature').selectOption('trainer.clients');
    await page.getByTestId('ado-draft-amount').fill('10');
    await page.getByTestId('ado-draft-max').fill('5');
    await shot(page, '41-addons-draft-version');
    await page.getByTestId('ado-draft-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('Draft saved');
    await expect(catalogueRow(page)).toContainText('+10');
    await expect(catalogueRow(page)).toContainText('Draft');
    await catalogueRow(page).locator('[data-testid^="ado-publish-"]').click();
    await page.getByTestId('rev-request-reason').fill('E2E: publish the test add-on');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('ado-notice')).toContainText('Sent for approval');
    await page.locator('#rev-tab-approvals').click();
    await expect(page.locator('[data-testid^="rev-appr-own-"]')).toHaveCount(1);
    await expect(page.locator('[data-testid^="rev-appr-approve-"]')).toHaveCount(0);

    const b = await page.context().browser()!.newContext();
    const checker = await b.newPage();
    await open(checker, 'uat_checker');
    await checker.locator('#rev-tab-approvals').click();
    await expect(checker.getByTestId('rev-approvals-list')).toContainText('Publish add-on version (test)');
    await shot(checker, '42-addons-publish-approval');
    await checker.locator('[data-testid^="rev-appr-approve-"]').first().click();
    await expect(checker.getByTestId('rev-appr-notice')).toContainText('Approved');
    await b.close();
    // A price, asked for in the screen and approved by the other person (through the API, for brevity).
    await page.locator('#rev-tab-addons').click();
    await expect(catalogueRow(page)).toContainText('Approved');
    await catalogueRow(page).locator('[data-testid^="ado-price-"]').click();
    await page.getByTestId('ado-price-amount').fill('4000');
    await page.getByTestId('rev-request-reason').fill('E2E: test price for the add-on');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('ado-notice')).toContainText('Sent for approval');
    const pending = await api<{ rows: { id: string; kind: string }[] }>('uat_checker', 'GET', '/admin/partner-billing/requests?status=pending');
    await api('uat_checker', 'POST', `/admin/partner-billing/requests/${pending.rows.find(r => r.kind === 'addon_price_set')!.id}/decide`, { decision: 'approve' });
    await page.reload();
    await page.locator('#rev-tab-addons').click();
    await expect(catalogueRow(page)).toContainText('TZS 4,000');
    await shot(page, '43-addons-catalogue');
    const cat = await api<{ addOns: { id: string; key: string; versions: { id: string }[] }[] }>('uat_fin_reader', 'GET', '/admin/partner-addons/catalogue');
    const mine = cat.addOns.find(a => a.key === KEY)!;
    state.addOnId = mine.id; state.versionId = mine.versions[0].id;
  });

  test('a partner on the free plan gets an add-on with no subscription: order → ordinary invoice → paid → active', async ({ page }) => {
    await open(page, 'uat_billing');
    await page.getByTestId('ado-order').click();
    await page.getByTestId('com-partner-q').fill('Juma');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_2').click();
    await expect(page.getByTestId('ado-order-plan')).toContainText('free default plan');
    await page.getByTestId('ado-order-addon').selectOption(state.versionId!);
    await page.getByTestId('ado-order-quantity').fill('2');
    await expect(page.getByTestId('ado-order-price')).toContainText('TZS 8,000');
    await shot(page, '44-addons-order-for-free-partner');
    await page.getByTestId('ado-order-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('TZS 9,440');
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('Awaiting payment');
    // The same invoice and payment path as everything else: issued, recorded, verified and approved by different people.
    const invoices = await api<{ rows: { id: string; status: string; totalTzs: number }[] }>('uat_fin_reader', 'GET', '/admin/partner-billing/invoices?subjectType=trainer&subjectId=uat_trainer_2&status=draft');
    const invoice = invoices.rows.find(i => i.totalTzs === 9440)!;
    await api('uat_billing', 'POST', `/admin/partner-billing/invoices/${invoice.id}/issue`);
    const notice = await api<{ notice: { id: string } }>('uat_verifier', 'POST', `/admin/partner-billing/invoices/${invoice.id}/payment-notices`, { amountTzs: 9440, method: 'bank_transfer', reference: `E2EADDON${run.toUpperCase()}`, paidOn: new Date().toISOString().slice(0, 10) });
    await api('uat_fin_checker', 'POST', `/admin/partner-billing/payment-notices/${notice.notice.id}/verify`, {});
    await api('uat_pay_checker', 'POST', `/admin/partner-billing/payment-notices/${notice.notice.id}/decide`, { decision: 'approve' });
    await page.reload();
    await page.locator('#rev-tab-addons').click();
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('Active');
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('× 2');
    await expect(page.getByTestId('ado-orders-table')).toContainText('Done');
    await expect(page.getByTestId('ado-ov-purchased')).toHaveText('1');
    await shot(page, '45-addons-held-active');
    // The partner still has no subscription.
    await page.locator('#rev-tab-subscriptions').click();
    await expect(page.locator('[data-testid^="rev-subs-table-"]').filter({ hasText: 'Juma Trainer (test)' }).filter({ hasText: 'Active' })).toHaveCount(0);
  });

  test('an add-on is given free of charge only by approval; read-only finance can change nothing', async ({ page }) => {
    await open(page, 'uat_maker');
    await page.getByTestId('ado-grant').click();
    await page.getByTestId('com-partner-q').fill('Kilimanjaro');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_vendor_1').click();
    await expect(page.getByTestId('ado-order-addon')).not.toContainText(NAME); // a trainer add-on is not offered to a vendor
    await page.keyboard.press('Escape');
    await page.getByTestId('ado-grant').click();
    await page.getByTestId('com-partner-q').fill('Neema');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_1').click();
    await page.getByTestId('ado-order-addon').selectOption(state.versionId!);
    await page.getByTestId('ado-grant-reason').fill('E2E: launch courtesy for a pilot partner');
    await shot(page, '46-addons-grant-request');
    await page.getByTestId('ado-order-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('Sent for approval');
    await expect(page.locator('[data-testid^="ado-held-table-"]').filter({ hasText: 'Complimentary' })).toHaveCount(0);
    const pending = await api<{ rows: { id: string; kind: string }[] }>('uat_checker', 'GET', '/admin/partner-billing/requests?status=pending');
    await api('uat_checker', 'POST', `/admin/partner-billing/requests/${pending.rows.find(r => r.kind === 'addon_grant')!.id}/decide`, { decision: 'approve' });
    await page.reload();
    await page.locator('#rev-tab-addons').click();
    await expect(page.locator('[data-testid^="ado-held-table-"]').filter({ hasText: 'Complimentary' })).toHaveCount(1);
    await shot(page, '47-addons-held-with-complimentary');

    const b = await page.context().browser()!.newContext();
    const reader = await b.newPage();
    await open(reader, 'uat_fin_reader');
    await expect(reader.getByTestId('ado-catalogue-table')).toContainText(NAME);
    for (const id of ['ado-new', 'ado-order', 'ado-grant']) await expect(reader.getByTestId(id)).toHaveCount(0);
    await expect(reader.locator('[data-testid^="ado-end-"], [data-testid^="ado-cancel-"], [data-testid^="ado-publish-"], [data-testid^="ado-price-"]')).toHaveCount(0);
    await b.close();
    // Phone width: loaded at that size, no sideways scroll.
    const c = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const phone = await c.newPage();
    await open(phone, 'uat_fin_reader');
    await expect(phone.getByTestId('ado-catalogue-table')).toContainText(NAME);
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    if (SHOTS) await phone.screenshot({ path: path.join(SHOTS, '48-addons-mobile.png') });
    await c.close();
  });
});
