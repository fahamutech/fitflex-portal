// Commercial Management Centre → Revenue → Add-ons (partner add-ons, P4b and P4b.1: the Add-on Management Centre).
// A REAL local backend with PARTNER_ADDONS on, an isolated test database and TEST accounts (see
// playwright.partner-commercial.config.ts). Every price and add-on below is TEST CONFIGURATION.
// The run: an add-on is created and drafted → published by a second person → priced → ordered for a partner who
// is on the FREE default plan (no subscription) → paid through the ordinary invoice → active; then one is given
// free of charge by approval. P4b.1: families, several rules on a version, a booked lower quantity, the simulator
// (which writes nothing), revenue and adoption reporting with its filters, history, and rule scopes for a cohort and
// for one partner. Nothing is restricted at any point.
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
const NAME = `E2E Extra slots ${run}`;
const KEY = `e2e.slots.${run}`;
const FAMILY = `E2E Teams ${run}`;
const DUP = `E2E Plan builder ${run}`;
const state: { versionId?: string; addOnId?: string; dupVersionId?: string } = {};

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
const section = async (page: Page, key: string) => { await page.locator(`#ado-tab-${key}`).click(); };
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
    // Enforcement is off (nothing is restricted). The sub-line says "Partner ordering is switched ON on this server" when
    // the run turns PARTNER_ADDONS_SELF_SERVICE on for the P6 centre tests (TEST accounts only), so check the value itself.
    await expect(page.getByTestId('ado-overview')).toContainText(/Enforcement\s*Off/);
    // A family is a label an administrator manages; it sells nothing.
    await page.getByTestId('ado-families').click();
    await page.getByTestId('ado-family-name').fill(FAMILY);
    await page.getByTestId('ado-family-key').fill(`e2e_${run}`);
    await page.getByTestId('ado-family-save').click();
    await expect(page.getByTestId('ado-families-list')).toContainText(FAMILY);
    await page.keyboard.press('Escape');
    await page.getByTestId('ado-new').click();
    await page.getByTestId('ado-new-name').fill(NAME);
    await page.getByTestId('ado-new-key').fill(KEY);
    await page.getByTestId('ado-new-family').selectOption(`e2e_${run}`);
    await page.getByTestId('ado-new-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('sells nothing until a version is approved');
    await catalogueRow(page).locator('[data-testid^="ado-draft-"]').click();
    // Capabilities come from the registry; a partly built or planned one is marked and cannot be published.
    await expect(page.getByTestId('ado-draft-feature')).toContainText('Test slots (e2e)');
    await page.getByTestId('ado-draft-feature').selectOption('trainer.e2e_slots');
    await page.getByTestId('ado-draft-amount').fill('10');
    await page.getByTestId('ado-draft-max').fill('5');
    await expect(page.getByTestId('ado-draft-alignment').locator('option')).toHaveText(['Its own dates', 'Renews with the subscription']);
    // Who may hold it: picked from plans, cohorts, partners and the registry. No typed keys.
    await page.getByTestId('ado-rule-add').click();
    await expect(page.getByTestId('ado-rule-kind-0').locator('option')).toHaveText(['On a plan', 'Plan rank at least', 'Plan rank at most', 'In a cohort', 'One partner', 'Already has a capability']);
    await page.getByTestId('ado-rule-kind-0').selectOption('max_plan_rank');
    await page.getByTestId('ado-rule-value-0').fill('900');
    await page.getByTestId('ado-rule-add').click();
    // "Already has a capability" picks from the registry. (Not kept on this add-on: the partners in this run are on
    // different test plans, and the rule would rightly refuse the ones whose plan lacks the capability.)
    await page.getByTestId('ado-rule-kind-1').selectOption('requires_feature');
    await expect(page.getByTestId('ado-rule-ref-1').locator('option[value="trainer.profile"]')).toHaveCount(1);
    await expect(page.getByTestId('ado-rule-effect-1')).toBeDisabled();
    await page.getByTestId('ado-rule-kind-1').selectOption('min_plan_rank');
    await page.getByTestId('ado-rule-value-1').fill('0');
    await shot(page, '41-addons-draft-version');
    await page.getByTestId('ado-draft-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('Draft saved');
    await expect(catalogueRow(page)).toContainText('+10');
    await expect(catalogueRow(page)).toContainText('Draft');
    await expect(catalogueRow(page)).toContainText(FAMILY);
    await expect(catalogueRow(page)).toContainText('2 eligibility rule(s)');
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
    // A second add-on for something the free plan already includes, set up through the API: it must never be sold to Juma.
    const dup = await api<{ addOn: { id: string } }>('uat_maker', 'POST', '/admin/partner-addons/catalogue', { key: `e2e.builder.${run}`, name: DUP, partnerTypes: ['trainer'] });
    const dv = await api<{ version: { id: string } }>('uat_maker', 'POST', `/admin/partner-addons/catalogue/${dup.addOn.id}/versions`, { kind: 'boolean_feature', grants: { features: { 'trainer.plan_builder': true } }, mergeMethod: 'grant', billingModel: 'recurring', billingPeriod: 'monthly' });
    await approved('addon_version_publish', { versionId: dv.version.id });
    await approved('addon_price_set', { addOnVersionId: dv.version.id, billingPeriod: 'monthly', priceTzs: 6000 });
    state.dupVersionId = dv.version.id;
  });

  test('a partner on the free plan gets an add-on with no subscription: order → ordinary invoice → paid → active', async ({ page }) => {
    await open(page, 'uat_billing');
    await section(page, 'held');
    await page.getByTestId('ado-order').click();
    await page.getByTestId('com-partner-q').fill('Juma');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_2').click();
    await expect(page.getByTestId('ado-order-plan')).toContainText('free default plan');
    // What the free plan already includes cannot be chosen: nothing would be added.
    await expect(page.getByTestId('ado-order-addon').locator(`option[value="${state.dupVersionId}"]`)).toBeDisabled();
    await expect(page.getByTestId('ado-order-addon').locator(`option[value="${state.dupVersionId}"]`)).toContainText('already included');
    await page.getByTestId('ado-order-addon').selectOption(state.versionId!);
    await page.getByTestId('ado-order-quantity').fill('2');
    await expect(page.getByTestId('ado-order-price')).toContainText('TZS 8,000');
    await shot(page, '44-addons-order-for-free-partner');
    await page.getByTestId('ado-order-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('TZS 9,440');
    await section(page, 'held');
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
    await section(page, 'held');
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('Active');
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('× 2');
    await expect(page.getByTestId('ado-orders-table')).toContainText('Done');
    await expect(page.getByTestId('ado-ov-purchased')).toHaveText('1');
    // A lower quantity is booked for the next renewal; what was paid for stays. More would be a new order.
    await heldRow(page, 'Juma Trainer (test)').locator('[data-testid^="ado-quantity-"]').click();
    await page.getByTestId('ado-quantity-value').fill('5');
    await page.getByTestId('ado-quantity-save').click();
    await expect(page.getByTestId('ado-quantity-error')).toContainText('place a new order');
    await page.getByTestId('ado-quantity-value').fill('1');
    await page.getByTestId('ado-quantity-save').click();
    await expect(page.getByTestId('ado-notice')).toContainText('Quantity change saved');
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('× 2');
    await expect(heldRow(page, 'Juma Trainer (test)')).toContainText('1 from the next renewal');
    await shot(page, '45-addons-held-active');
    // The filters narrow the list.
    await page.getByTestId('ado-filter-type').selectOption('gym');
    await expect(page.locator('[data-testid^="ado-held-table-"]')).toHaveCount(0);
    await page.getByTestId('ado-filter-type').selectOption('trainer');
    await page.getByTestId('ado-filter-source').selectOption('purchase');
    await expect(heldRow(page, 'Juma Trainer (test)')).toHaveCount(1);
    // The partner still has no subscription.
    await page.locator('#rev-tab-subscriptions').click();
    await expect(page.locator('[data-testid^="rev-subs-table-"]').filter({ hasText: 'Juma Trainer (test)' }).filter({ hasText: 'Active' })).toHaveCount(0);
  });

  test('an add-on is given free of charge only by approval; read-only finance can change nothing', async ({ page }) => {
    await open(page, 'uat_maker');
    await section(page, 'held');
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
    await section(page, 'held');
    await expect(page.locator('[data-testid^="ado-held-table-"]').filter({ hasText: 'Complimentary' })).toHaveCount(1);
    await shot(page, '47-addons-held-with-complimentary');

    const b = await page.context().browser()!.newContext();
    const reader = await b.newPage();
    await open(reader, 'uat_fin_reader');
    await expect(reader.getByTestId('ado-catalogue-table')).toContainText(NAME);
    await expect(reader.locator('[data-testid="ado-new"], [data-testid^="ado-publish-"], [data-testid^="ado-price-"], [data-testid^="ado-draft-"]')).toHaveCount(0);
    await section(reader, 'held');
    await expect(reader.getByTestId('ado-held-table')).toContainText(NAME);
    for (const id of ['ado-order', 'ado-grant']) await expect(reader.getByTestId(id)).toHaveCount(0);
    await expect(reader.locator('[data-testid^="ado-end-"], [data-testid^="ado-cancel-"], [data-testid^="ado-quantity-"], [data-testid^="ado-renew-"], [data-testid^="ado-extend-"], [data-testid^="ado-deliver-"]')).toHaveCount(0);
    await b.close();
    // Phone width: loaded at that size, no sideways scroll.
    const c = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const phone = await c.newPage();
    await open(phone, 'uat_fin_reader');
    await expect(phone.getByTestId('ado-catalogue-table')).toContainText(NAME);
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    if (SHOTS) await phone.screenshot({ path: path.join(SHOTS, '48-addons-mobile.png') });
    for (const key of ['held', 'simulator', 'report', 'history']) {
      await section(phone, key);
      await phone.waitForLoadState('networkidle');
      expect(await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${key} at phone width`).toBeLessThanOrEqual(1);
    }
    await c.close();
  });

  test('the simulator shows entitlements, problems and an estimated invoice, and writes nothing', async ({ page }) => {
    const count = async () => {
      const [orders, held, invoices] = await Promise.all([
        api<{ rows: unknown[] }>('uat_fin_reader', 'GET', '/admin/partner-addons/orders?limit=200'), api<{ rows: unknown[] }>('uat_fin_reader', 'GET', '/admin/partner-addons/instances?limit=200'),
        api<{ rows: unknown[] }>('uat_fin_reader', 'GET', '/admin/partner-billing/invoices?limit=200'),
      ]);
      return [orders.rows.length, held.rows.length, invoices.rows.length];
    };
    const before = await count();
    await open(page, 'uat_billing'); // finding a partner needs the partner list; the simulation itself changes nothing
    await section(page, 'simulator');
    await expect(page.getByTestId('ado-sim-note')).toContainText('Nothing is saved');
    await page.getByTestId('com-partner-q').fill('Juma');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_2').click();
    await page.getByTestId('ado-sim-add').click();
    await page.getByTestId('ado-sim-item-0').selectOption(state.versionId!);
    await page.getByTestId('ado-sim-qty-0').fill('1');
    await page.getByTestId('ado-sim-add').click();
    await page.getByTestId('ado-sim-item-1').selectOption(state.dupVersionId!);
    await page.getByTestId('ado-sim-run').click();
    await expect(page.getByTestId('ado-sim-obligation')).toHaveText('None');
    // Juma holds 2 units (3 + 20 = 23 slots); one more unit would make 33. The plan builder is already included.
    await expect(page.getByTestId('ado-sim-ent-trainer.e2e_slots')).toContainText('23');
    await expect(page.getByTestId('ado-sim-ent-trainer.e2e_slots')).toContainText('33');
    await expect(page.getByTestId('ado-sim-ent-trainer.e2e_slots')).toContainText('Add-on');
    await expect(page.getByTestId('ado-sim-problem-redundant')).toContainText(DUP);
    await expect(page.getByTestId('ado-sim-recurring')).toHaveText('TZS 4,000');
    await expect(page.getByTestId('ado-sim-total')).toHaveText('TZS 4,720');
    await shot(page, '49-addons-simulator');
    expect(await count()).toEqual(before);
  });

  test('revenue and adoption: figures by source with their definitions, every filter, and the history', async ({ page }) => {
    await open(page, 'uat_billing');
    await section(page, 'report');
    await expect(page.getByTestId('ado-rep-note')).toContainText('never added together');
    await page.getByTestId('ado-rep-addon').selectOption(state.versionId!);
    await expect(page.getByTestId('ado-rep-row-recurringAddOn')).toContainText('TZS 8,000');
    await expect(page.getByTestId('ado-rep-row-recurringAddOn')).toContainText('TZS 9,440');
    await expect(page.getByTestId('ado-rep-row-subscription')).toContainText('TZS 0');
    await expect(page.getByTestId('ado-rep-adoption')).toContainText(NAME);
    await expect(page.getByTestId('ado-rep-definitions')).toContainText('Attachment rate');
    await expect(page.getByTestId('ado-rep-filter-bar').locator('select, input')).toHaveCount(9);
    await shot(page, '50-addons-revenue-adoption');
    await page.getByTestId('ado-rep-type').selectOption('gym');
    await expect(page.getByTestId('ado-rep-row-recurringAddOn')).toContainText('TZS 0');
    await page.getByTestId('ado-rep-reset').click();
    await page.getByTestId('ado-rep-pick').click();
    await page.getByTestId('com-partner-q').fill('Juma');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_2').click();
    await expect(page.getByTestId('ado-rep-partner')).toHaveText('Juma Trainer (test)');
    await expect(page.getByTestId('ado-rep-row-recurringAddOn')).toContainText('TZS 8,000');
    await page.getByTestId('ado-rep-period').selectOption('annual');
    await expect(page.getByTestId('ado-rep-row-recurringAddOn')).toContainText('TZS 0');
    // History: who did what, in order; it cannot be edited.
    await section(page, 'history');
    await page.getByTestId('ado-hist-addon').selectOption(state.addOnId!);
    for (const text of ['Product created', 'Version published', 'Ordered', 'Started', 'Lower quantity booked', 'Given free of charge']) await expect(page.getByTestId('ado-history-table')).toContainText(text);
    await shot(page, '51-addons-history');
  });

  test('observation rules can be set for a cohort or for one partner, chosen from lists (backlog BL-2)', async ({ page }) => {
    const s = sessions.uat_maker;
    await page.addInitScript(([token, user]) => { localStorage.setItem('token', token as string); localStorage.setItem('user', JSON.stringify(user)); }, [s.token, s.user] as const);
    await page.goto('/admin/commercial#rules');
    await page.getByTestId('com-rule-new').click();
    await expect(page.getByTestId('com-rule-scope').locator('option')).toHaveText(['Everyone', 'A kind of partner', 'A feature', 'A cohort', 'One partner']);
    await page.getByTestId('com-rule-scope').selectOption('cohort');
    await expect(page.getByTestId('com-rule-cohort')).toBeVisible();
    await page.getByTestId('com-rule-scope').selectOption('account');
    await page.getByTestId('com-partner-q').fill('Juma');
    await page.getByTestId('com-partner-search').click();
    await page.getByTestId('com-partner-open-uat_trainer_2').click();
    await expect(page.getByTestId('com-rule-partner-name')).toHaveText('Juma Trainer (test)');
    await page.getByTestId('com-rule-mode').selectOption('off');
    await shot(page, '52-rule-for-one-partner');
    await page.getByTestId('com-request-reason').fill('E2E: stop observing one partner');
    await page.getByTestId('com-request-send').click();
    await expect(page.getByTestId('com-notice').or(page.getByTestId('com-sent'))).toContainText('Sent for approval');
    const pending = await api<{ items: { id: string; kind: string }[] }>('uat_checker', 'GET', '/admin/partner-commercial/requests?status=pending');
    const mine = pending.items.find(r => r.kind === 'enforcement_rule_set')!;
    await api('uat_checker', 'POST', `/admin/partner-commercial/requests/${mine.id}/decision`, { decision: 'approve' });
    await page.reload();
    await expect(page.getByTestId('com-rules-table')).toContainText('One partner');
    await expect(page.getByTestId('com-rules-table')).toContainText('Juma Trainer (test)');
  });
});
