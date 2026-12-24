// Partner monetisation P6: the partner "Plans & billing" centre. A REAL local backend (playwright.partner-commercial.config.ts)
// with PARTNER_COMMERCIAL_CENTRE and PARTNER_SUBSCRIPTION_SELF_SERVICE on, on an isolated test database, TEST accounts only.
// No AzamPay credentials are given, so no mobile-money prompt can start: the pay flow shows the manual "I have paid" path.
// The run (a new gym, its owner and one staff member, made for this run):
//   owner sees the Free plan and the TEST banner → chooses a priced TEST plan after the preview → the request waits for
//   FitFlex to issue the invoice and can be withdrawn → chooses again; finance issues the invoice → the owner pays it with
//   "I have paid" (the whole balance is shown, nothing is "paid" until finance checks it) → opens an enquiry about the invoice
//   → FitFlex answers in Revenue → Partner enquiries without a staff name → staff see what the plan includes and no money.
// Mocked (labelled as such): the 13 payment states, including the future automated-verification path; an unknown outcome is
// never shown as failed. Mocked responses are never presented as provider validation.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const API = process.env.FITFLEX_API_URL!;
const run = Math.random().toString(36).slice(2, 7);
const ids = { gym: `uat_p6_gym_${run}`, owner: `uat_p6_owner_${run}`, staff: `uat_p6_staff_${run}` };
const own: Record<string, Session> = {};
const plan: { key: string; versionId?: string } = { key: `p6e2e_${run}` };
const addOn = { key: `e2e.centre.${run}`, name: `P6 Test Add-on ${run}` };

const need = () => createRequire(path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'package.json'));
async function withDb<T>(fn: (db: any) => Promise<T>): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const db = need()('knex')({ client: 'pg', connection: process.env.FITFLEX_E2E_DATABASE_URL! });
  try { return await fn(db); } finally { await db.destroy(); }
}
async function api(who: string, method: string, url: string, body?: unknown) {
  const s = sessions[who] ?? own[who];
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}
async function approved(kind: string, payload: unknown) {
  const r = await api('uat_maker', 'POST', '/admin/partner-billing/requests', { kind, payload, reason: 'P6 e2e TEST price' });
  await api('uat_checker', 'POST', `/admin/partner-billing/requests/${r.request.id}/decide`, { decision: 'approve' });
}
async function open(page: Page, who: string, url: string) {
  const s = sessions[who] ?? own[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
  await page.goto(url);
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `portal-${name}.png`), fullPage: true }); };
const tab = (page: Page, key: string) => page.locator(`#pcc-tab-${key}`).click();

test.describe('Partner Plans & billing (P6)', () => {
  test.skip(!flagOn, 'needs the flag-on build and a real backend');
  test.describe.configure({ mode: 'serial' });
  // The MOCKED tests pass some calls through (route.fetch). One can still be in flight when a test ends; drop the routes
  // so it is not reported as an error outside any test.
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

  test.beforeAll(async () => {
    // A gym, its owner and one staff member for this run (TEST rows on the isolated database the config checked).
    const jwt = need()('jsonwebtoken');
    const now = new Date();
    await withDb(async (db) => {
      await db('Gym').insert({ id: ids.gym, name: `P6 Test Gym ${run}`, tier: 'standard', location: 'Dar es Salaam', updatedAt: now }).onConflict('id').ignore();
      await db('User').insert([
        { id: ids.owner, userType: 'gym_operator', displayName: `P6 Owner ${run} (test)`, email: `${ids.owner}@example.test`, accountStatus: 'active', gymIds: [ids.gym], updatedAt: now },
        { id: ids.staff, userType: 'gym_staff', displayName: `P6 Staff ${run} (test)`, email: `${ids.staff}@example.test`, accountStatus: 'active', gymIds: [ids.gym], updatedAt: now },
      ]).onConflict('id').ignore();
    });
    const sign = (id: string, userType: string) => ({ token: jwt.sign({ sub: id, userType }, process.env.PC_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' }), user: { id, userType, gymIds: [ids.gym] } });
    own[ids.owner] = sign(ids.owner, 'gym_operator');
    own[ids.staff] = sign(ids.staff, 'gym_staff');
    // TEST billing policy and TEST tax configuration (the billing run usually made them already). Not a tax decision.
    const cfg = await api('uat_fin_reader', 'GET', '/admin/partner-billing/configuration');
    if (!cfg.currentPolicy) await approved('billing_policy_publish', { rules: cfg.proposedTestPolicy });
    if (!cfg.taxPolicies.some((t: { jurisdiction: string }) => t.jurisdiction === 'TZ-TEST')) await approved('tax_policy_publish', { jurisdiction: 'TZ-TEST', treatment: 'standard', rateBps: 1800, pricesIncludeTax: false });
    // A priced TEST gym plan (made by a maker, approved by a checker). Not a real price.
    const created = await api('uat_maker', 'POST', '/admin/partner-commercial/plans', { partnerType: 'gym', key: plan.key, name: `P6 Test Plan ${run}`, rank: 40 });
    const draft = await api('uat_maker', 'POST', `/admin/partner-commercial/plans/${created.plan.id}/versions`, { priceTzs: 0, billingPeriod: null, entitlements: { features: {}, limits: { 'gym.staff_seats': 10 } } });
    const req = await api('uat_maker', 'POST', '/admin/partner-commercial/requests', { kind: 'plan_version_publish', payload: { versionId: draft.version.id }, reason: 'P6 e2e TEST plan' });
    await api('uat_checker', 'POST', `/admin/partner-commercial/requests/${req.request.id}/decision`, { decision: 'approve' });
    await approved('plan_price_set', { planVersionId: draft.version.id, billingPeriod: 'monthly', priceTzs: 25000 });
    plan.versionId = draft.version.id;
    // P6.1 §3: a gym owner buys only as the gym's explicitly designated billing owner (two-person request).
    const bo = await api('uat_maker', 'POST', '/admin/partner-commercial/requests', { kind: 'billing_owner_set', payload: { gymId: ids.gym, ownerUserId: ids.owner, commitmentsReviewed: true }, reason: 'P6.1 e2e TEST billing owner' });
    await api('uat_checker', 'POST', `/admin/partner-commercial/requests/${bo.request.id}/decision`, { decision: 'approve' });
    // A TEST gym add-on for the TEST capability (gym.e2e_extra), published and priced by a maker and a checker.
    const ao = await api('uat_maker', 'POST', '/admin/partner-addons/catalogue', { key: addOn.key, name: addOn.name, partnerTypes: ['gym'] });
    const av = await api('uat_maker', 'POST', `/admin/partner-addons/catalogue/${ao.addOn.id}/versions`, { kind: 'boolean_feature', grants: { features: { 'gym.e2e_extra': true } }, mergeMethod: 'grant', billingModel: 'recurring', billingPeriod: 'monthly' });
    await approved('addon_version_publish', { versionId: av.version.id });
    await approved('addon_price_set', { addOnVersionId: av.version.id, billingPeriod: 'monthly', priceTzs: 5000 });
  });

  test('the owner sees the Free plan, what it includes and the TEST banner', async ({ page }) => {
    await open(page, ids.owner, '/owner/billing');
    await expect(page.getByTestId('pcc-centre')).toBeVisible();
    await expect(page.getByText('TEST data. Nothing here is a real charge')).toBeVisible();
    await expect(page.getByTestId('pcc-plan-name')).toHaveText('FitFlex Free (operational plan)');
    for (const k of ['overview', 'plan', 'billing', 'help']) await expect(page.locator(`#pcc-tab-${k}`)).toBeVisible();
    // No billing account yet: nothing is owed, so there is no money panel until FitFlex issues an invoice.
    await expect(page.getByTestId('pcc-payable')).toHaveCount(0);
    await shot(page, '01-owner-overview');
    await tab(page, 'plan');
    await expect(page.getByTestId('pcc-entitlements')).toBeVisible();
    await expect(page.getByTestId(`pcc-planCard-${plan.key}`)).toContainText('TZS 25,000');
    await shot(page, '02-owner-plan');
  });

  test('before FitFlex sets up the account a paid plan cannot start, and the preview says so', async ({ page }) => {
    await open(page, ids.owner, '/owner/billing?tab=plan');
    await page.getByTestId(`pcc-choose-${plan.key}`).click();
    await expect(page.getByTestId('pcc-pv-setup')).toContainText('FitFlex needs to finish setting up your billing account');
    await expect(page.getByTestId('pcc-confirm-send')).toBeDisabled();
    await shot(page, '03a-owner-setup-needed');
    // FitFlex finance sets the account's TEST tax jurisdiction (one person may set the first one).
    await api('uat_billing', 'POST', '/admin/partner-billing/accounts/tax-jurisdiction', { subjectType: 'gym_owner', subjectId: ids.owner, jurisdiction: 'TZ-TEST' });
  });

  test('choosing a plan shows the preview first; the request waits for FitFlex and can be withdrawn', async ({ page }) => {
    await open(page, ids.owner, '/owner/billing?tab=plan');
    await page.getByTestId(`pcc-choose-${plan.key}`).click();
    await expect(page.getByTestId('pcc-preview')).toBeVisible();
    await expect(page.getByTestId('pcc-pv-effective')).toContainText('Starts once FitFlex confirms your payment');
    await expect(page.getByTestId('pcc-pv-estimate')).toContainText('TZS 29,500');
    await shot(page, '03-owner-preview');
    // Nothing was written by the preview.
    expect(await withDb(db => db('PartnerSubscription as s').join('PartnerBillingAccount as a', 'a.id', 's.billingAccountId').where('a.subjectId', ids.owner).count({ c: '*' }).first()).then((r: { c: string }) => Number(r.c))).toBe(0);
    await page.getByTestId('pcc-confirm-send').click();
    await expect(page.getByText('Request sent. FitFlex will issue your invoice')).toBeVisible();
    await tab(page, 'overview');
    await expect(page.getByText('FitFlex is preparing your invoice')).toBeVisible();
    await expect(page.getByTestId('pcc-plan-name')).toHaveText('FitFlex Free (operational plan)');
    await tab(page, 'plan');
    await page.getByTestId('pcc-act-withdraw').click();
    await expect(page.getByText('Withdraw your plan request. Nothing has been charged.')).toBeVisible();
    await page.getByTestId('pcc-confirm-send').click();
    await expect(page.getByText('Your request was withdrawn.')).toBeVisible();
  });

  test('once FitFlex issues the invoice the owner pays it with "I have paid"; nothing counts until finance checks it', async ({ page }) => {
    await api(ids.owner, 'POST', '/partner/centre/subscription/subscribe', { planVersionId: plan.versionId, billingPeriod: 'monthly' });
    const invoiceId = await withDb(db => db('PartnerInvoice as i').join('PartnerBillingAccount as a', 'a.id', 'i.billingAccountId').where({ 'a.subjectId': ids.owner, 'i.status': 'draft' }).first('i.id').then((r: { id: string }) => r.id));
    await api('uat_billing', 'POST', `/admin/partner-billing/invoices/${invoiceId}/issue`);
    await open(page, ids.owner, '/owner/billing?tab=billing');
    await expect(page.getByTestId('pcc-invoices')).toBeVisible();
    const number = await withDb(db => db('PartnerInvoice').where({ id: invoiceId }).first('number').then((r: { number: string }) => r.number));
    await expect(page.getByTestId(`pcc-inv-${number}`)).toContainText('To pay');
    await shot(page, '04-owner-invoices');
    await page.getByTestId(`pcc-pay-${number}`).click();
    await expect(page.getByTestId('pcc-pay-amount')).toContainText('the whole balance');
    // No credentials, no initiation: the prompt is not offered and the manual path is shown.
    await expect(page.getByText('Mobile-money prompts are not available right now')).toBeVisible();
    await page.getByTestId('pcc-manual-ref').fill(`P6E2E${run}`.toUpperCase());
    await shot(page, '05-owner-pay-manual');
    await page.getByTestId('pcc-manual-send').click();
    await tab(page, 'overview');
    await expect(page.getByText('1 payments being checked by FitFlex')).toBeVisible();
    await expect(page.getByTestId('pcc-plan-name')).toHaveText('FitFlex Free (operational plan)');
    await shot(page, '06-owner-under-review');
  });

  test('an enquiry about the invoice is answered by FitFlex without a staff name, and changes no financial record', async ({ page, browser }) => {
    const before = await withDb(db => db('PartnerInvoice as i').join('PartnerBillingAccount as a', 'a.id', 'i.billingAccountId').where('a.subjectId', ids.owner).whereNot('i.status', 'void').first('i.status', 'i.paidTzs', 'i.totalTzs'));
    await open(page, ids.owner, '/owner/billing?tab=help');
    await expect(page.getByText('How billing works')).toBeVisible();
    await expect(page.getByText('These explanations are drafts pending review by Tanzanian counsel')).toBeVisible();
    await page.getByTestId('pcc-enquiry-new').click();
    await page.getByTestId('pcc-enquiry-category').selectOption('invoice_discrepancy');
    await page.getByTestId('pcc-enquiry-message').fill('The total looks higher than I expected for this month.');
    await page.getByTestId('pcc-enquiry-send').click();
    await expect(page.getByText(/Sent\. Your reference is ENQ-/)).toBeVisible();
    await shot(page, '07-owner-enquiry');
    const ref = (await page.getByText(/Sent\. Your reference is ENQ-/).textContent())!.match(/ENQ-[A-Z0-9]{7}/)![0];

    const fin = await browser.newPage();
    await open(fin, 'uat_billing', '/admin/commercial#revenue');
    await expect(fin.getByTestId('rev-test-banner')).toBeVisible();
    await fin.locator('#rev-tab-enquiries').click();
    // P7.0 closure §6: the internal target (standard: one working day) is visible to FitFlex only; staff can raise it.
    await expect(fin.getByTestId(`pcc-adm-target-${ref}`)).toContainText('Standard');
    await fin.getByTestId(`pcc-adm-enq-${ref}`).getByRole('button').click();
    await expect(fin.getByTestId('pcc-adm-priority')).toContainText('1 working day(s)');
    await fin.getByTestId('pcc-adm-pri-select').selectOption('duplicate_charge');
    await fin.getByTestId('pcc-adm-pri-reason').fill('Bank slip shows two debits (TEST)');
    await fin.getByTestId('pcc-adm-pri-set').click();
    await expect(fin.getByText('Priority changed.')).toBeVisible();
    await expect(fin.getByTestId('pcc-adm-priority')).toContainText('Duplicate charge');
    await expect(fin.getByTestId('pcc-adm-priority')).toContainText('set by FitFlex');
    await fin.getByTestId('pcc-adm-reply').fill('The line includes the TEST tax. Nothing to pay beyond the balance shown.');
    await fin.getByTestId('pcc-adm-send').click();
    await expect(fin.getByText('Reply sent.')).toBeVisible();
    await shot(fin, '08-admin-enquiry');
    await fin.close();

    await page.reload();
    await expect(page.getByText('Answered')).toBeVisible();
    await page.getByRole('button', { name: 'Open' }).first().click();
    await expect(page.getByTestId('pcc-enquiry-thread')).toContainText('FitFlex');
    await expect(page.getByTestId('pcc-enquiry-thread')).not.toContainText('uat_billing');
    await expect(page.getByTestId('pcc-enquiry-thread')).not.toContainText('Duplicate charge');
    const after = await withDb(db => db('PartnerInvoice as i').join('PartnerBillingAccount as a', 'a.id', 'i.billingAccountId').where('a.subjectId', ids.owner).whereNot('i.status', 'void').first('i.status', 'i.paidTzs', 'i.totalTzs'));
    expect(after).toEqual(before);
  });

  test('P6.1: the owner sends billing details; finance asks for a correction; the reason is shown; nothing else changes', async ({ page, browser }) => {
    await open(page, ids.owner, '/owner/billing?tab=billing');
    await expect(page.getByTestId('pcc-setup')).toBeVisible();
    await expect(page.getByTestId('pcc-setup-state')).toHaveText('Not sent');
    await page.getByTestId('pcc-setup-legal').fill(`P6 Test Gym ${run} Ltd`);
    await page.getByTestId('pcc-setup-address').fill('Plot 1, Test Street');
    await page.getByTestId('pcc-setup-region').fill('Dar es Salaam');
    await page.getByTestId('pcc-setup-send').click();
    await expect(page.getByTestId('pcc-setup-state')).toHaveText('Being reviewed');
    await shot(page, '07b-owner-billing-details');
    const fin = await browser.newPage();
    await open(fin, 'uat_billing', '/admin/commercial#revenue');
    await fin.locator('#rev-tab-setups').click();
    const row = fin.locator('[data-testid^="pcc-sadm-SET-"]').filter({ hasText: `P6 Test Gym ${run} Ltd` });
    await row.getByRole('button').click();
    await fin.getByTestId('pcc-sadm-reason').fill('Use the name exactly as on the TIN certificate.');
    await fin.getByTestId('pcc-sadm-correct').click();
    await expect(fin.getByText('Correction asked.')).toBeVisible();
    await shot(fin, '07c-admin-billing-details');
    await fin.close();
    await page.reload();
    await expect(page.getByTestId('pcc-setup-state')).toHaveText('Correction needed');
    await expect(page.getByTestId('pcc-setup-correction')).toContainText('Use the name exactly as on the TIN certificate.');
  });

  test('an eligible add-on is ordered after a preview; it waits for payment and is not active', async ({ page }) => {
    await open(page, ids.owner, '/owner/billing?tab=addons');
    await page.getByTestId(`pcc-ao-order-${addOn.key}`).click();
    await expect(page.getByTestId('pcc-ao-estimate')).toContainText('TZS 5,900');
    await expect(page.getByText('Nothing starts and nothing is charged until FitFlex issues the invoice')).toBeVisible();
    await shot(page, '07a-owner-addon-preview');
    // The preview wrote nothing.
    const held = () => withDb(db => db('PartnerAddOnInstance as i').join('PartnerBillingAccount as a', 'a.id', 'i.billingAccountId').join('PartnerAddOn as o', 'o.id', 'i.addOnId').where({ 'a.subjectId': ids.owner, 'o.key': addOn.key }).select('i.status'));
    expect(await held()).toEqual([]);
    await page.getByTestId('pcc-ao-confirm').click();
    await expect(page.getByText('Ordered. FitFlex will issue the invoice')).toBeVisible();
    await expect(page.getByTestId('pcc-addons-mine')).toContainText(addOn.name);
    expect((await held()).map((r: { status: string }) => r.status)).toEqual(['payment_pending']);
    await shot(page, '07b-owner-addon-ordered');
  });

  test('P7.0 OD-1: a partly designated owner sees which gyms a usage pack covers; account-wide add-ons cannot be ordered (pack offer MOCKED)', async ({ page }) => {
    // REAL backend: an owner of two TEST gyms, designated billing owner at one only; the server names the scope.
    const g1 = `uat_p70_g1_${run}`; const g2 = `uat_p70_g2_${run}`; const o = `uat_p70_owner_${run}`;
    const now = new Date();
    await withDb(async (db) => {
      await db('Gym').insert([{ id: g1, name: `P7 Test Gym A ${run}`, tier: 'standard', location: 'Dar es Salaam', updatedAt: now }, { id: g2, name: `P7 Test Gym B ${run}`, tier: 'standard', location: 'Dar es Salaam', updatedAt: now }]).onConflict('id').ignore();
      await db('User').insert({ id: o, userType: 'gym_operator', displayName: `P7 Owner ${run} (test)`, email: `${o}@example.test`, accountStatus: 'active', gymId: g1, gymIds: [g1, g2], updatedAt: now }).onConflict('id').ignore();
    });
    const jwt = need()('jsonwebtoken');
    own[o] = { token: jwt.sign({ sub: o, userType: 'gym_operator' }, process.env.PC_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' }), user: { id: o, userType: 'gym_operator', gymIds: [g1, g2] } };
    const bo = await api('uat_maker', 'POST', '/admin/partner-commercial/requests', { kind: 'billing_owner_set', payload: { gymId: g1, ownerUserId: o, commitmentsReviewed: true }, reason: 'P7.0 e2e TEST designation' });
    await api('uat_checker', 'POST', `/admin/partner-commercial/requests/${bo.request.id}/decision`, { decision: 'approve' });
    const ov = await api(o, 'GET', '/partner/centre');
    expect(ov.viewer.usagePurchasingOnly).toBe(true);
    expect(ov.viewer.usageScope.excludedGyms.map((g: { id: string }) => g.id)).toEqual([g2]);
    // MOCKED (labelled): one usage-only pack added to the real offers; a priced pack needs usage meters set up first.
    await page.route('**/partner/addons', r => r.fetch().then(res => res.json()).then(j => r.fulfill({ json: { ...j, addOns: [...j.addOns, {
      addOn: { id: 'mock_pack', key: 'mock.pack', name: 'MOCK usage pack (test)', nameSw: null, description: null, family: 'usage' },
      version: { id: 'mock_pack_v', kind: 'consumption_pack', billingModel: 'one_time', billingPeriod: null, minQuantity: 1, maxQuantity: 1, durationDays: 30 },
      prices: [{ billingPeriod: 'one_time', priceTzs: 10000 }], forSale: true, eligible: true, reason: null, heldQuantity: 0, usageOnly: true }] } })));
    await page.route('**/partner/addons/preview', r => r.fulfill({ json: { items: [{ ok: true }], entitlements: [], pricing: { tax: { rateBps: 1800 }, estimatedInvoice: { totalTzs: 11800, taxTzs: 1800 } } } }));
    await open(page, o, '/owner/billing?tab=addons');
    const card = page.getByTestId('pcc-usage-scope');
    await expect(card).toBeVisible();
    await expect(page.getByTestId(`pcc-usage-eligible-${g1}`)).toContainText(`P7 Test Gym A ${run}`);
    await expect(page.getByTestId(`pcc-usage-excluded-${g2}`)).toContainText(`P7 Test Gym B ${run}`);
    await expect(page.getByTestId(`pcc-usage-excluded-${g2}`)).toContainText('no billing owner decided yet');
    // The real account-wide add-on: labelled, and no order button for this owner.
    await expect(page.getByTestId(`pcc-ao-scope-${addOn.key}`)).toContainText('Account-wide');
    await expect(page.getByTestId(`pcc-ao-order-${addOn.key}`)).toHaveCount(0);
    await expect(page.getByTestId('pcc-ao-scope-mock.pack')).toContainText('Usage pack');
    await page.getByTestId('pcc-ao-order-mock.pack').click();
    await expect(page.getByTestId('pcc-ao-usage-scope')).toContainText(`P7 Test Gym A ${run}`);
    await expect(page.getByTestId('pcc-ao-usage-scope')).toContainText(`It is not used at P7 Test Gym B ${run}`);
    await shot(page, '13-owner-od1-usage-scope');
    // Not confirmed: the mocked pack does not exist on the server (the backend OD-1 spec covers ordering a real pack).
  });

  test('P7.0 L-1: billing details from an owner with no billing authority cannot be approved; nothing changes', async ({ browser }) => {
    // An owner whose only gym has no designated billing owner (a partly designated owner may be approved: usage-only authority).
    const g = `uat_p70_g3_${run}`; const o = `uat_p70_nobo_${run}`; const now = new Date();
    await withDb(async (db) => {
      await db('Gym').insert({ id: g, name: `P7 Test Gym C ${run}`, tier: 'standard', location: 'Dar es Salaam', updatedAt: now }).onConflict('id').ignore();
      await db('User').insert({ id: o, userType: 'gym_operator', displayName: `P7 Owner C ${run} (test)`, email: `${o}@example.test`, accountStatus: 'active', gymId: g, gymIds: [g], updatedAt: now }).onConflict('id').ignore();
    });
    own[o] = { token: need()('jsonwebtoken').sign({ sub: o, userType: 'gym_operator' }, process.env.PC_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' }), user: { id: o, userType: 'gym_operator', gymIds: [g] } };
    const sent = await api(o, 'POST', '/partner/centre/billing-setup', { legalName: `P7 Test Owner ${run} Ltd`, addressLine: 'Plot 2, Test Street', region: 'Dar es Salaam' });
    const fin = await browser.newPage();
    await open(fin, 'uat_billing', '/admin/commercial#revenue');
    await fin.locator('#rev-tab-setups').click();
    await fin.locator('[data-testid^="pcc-sadm-SET-"]').filter({ hasText: `P7 Test Owner ${run} Ltd` }).getByRole('button').click();
    await fin.getByTestId('pcc-sadm-approve').click();
    await expect(fin.getByTestId('pcc-sadm-review')).toContainText('not the designated billing owner');
    await fin.close();
    const after = await api(o, 'GET', '/partner/centre/billing-setup');
    expect(after.state).toBe(sent.state ?? 'pending_review');
  });

  test('gym staff see what the plan includes, and nothing about money, plans or enquiries', async ({ page }) => {
    await open(page, ids.staff, '/owner/billing');
    await expect(page.getByTestId('pcc-centre')).toBeVisible();
    await expect(page.getByText('You see what the plan includes. Prices, invoices and payments are for the account owner.')).toBeVisible();
    await expect(page.locator('#pcc-tab-billing')).toHaveCount(0);
    await expect(page.locator('#pcc-tab-help')).toHaveCount(0);
    await expect(page.getByTestId('pcc-payable')).toHaveCount(0);
    await tab(page, 'plan');
    await expect(page.getByTestId('pcc-entitlements')).toBeVisible();
    await expect(page.getByText('Plans are chosen by the account owner.')).toBeVisible();
    await expect(page.getByTestId('pcc-catalogue')).toHaveCount(0);
    await shot(page, '09-staff-plan');
  });

  test('MOCKED payment states: each of the 13 is worded for the partner and an unknown outcome is never "failed"', async ({ page }) => {
    // Mocked responses for this one test (route interception); they are not provider evidence.
    const at = new Date().toISOString();
    const past = new Date(Date.now() - 3600_000).toISOString();
    const a = (id: string, stage: string, extra: Record<string, unknown> = {}) => ({ id, reference: `pbkmock${id}`, invoiceId: 'inv_mock', invoiceNumber: 'TEST-MOCK-1', amountTzs: 29500, operator: 'Airtel', phoneLast3: '123', status: stage, stage, failureReason: null, createdAt: at, expiresAt: null, verifiedAt: null, allocatedAt: null, reconciliation: 'none', ...extra });
    const attempts = [
      a('1', 'accepted'), a('2', 'pending', { expiresAt: new Date(Date.now() + 600_000).toISOString() }), a('3', 'pending', { expiresAt: past }), a('4', 'success_reported'),
      a('5', 'verified', { reconciliation: 'under_review' }), a('6', 'expired', { reconciliation: 'outcome_unknown' }), a('7', 'failed'), a('8', 'verified'),
      a('9', 'paid_not_applied'), a('10', 'fulfilled'), a('11', 'reversed'), a('12', 'expired'),
    ];
    await page.route('**/partner/billing/payments*', r => r.fulfill({ json: { isTestData: true, currency: 'TZS', outstandingTzs: 0, outstanding: [], accountCreditTzs: 0, paidNotApplied: [], attempts } }));
    await page.route('**/partner/centre', r => r.fetch().then(res => res.json()).then(j => r.fulfill({ json: { ...j, sections: { ...j.sections, providerCheckout: true } } })));
    await open(page, ids.owner, '/owner/billing?tab=billing');
    await expect(page.getByTestId('pcc-payments')).toBeVisible();
    const expectState = async (ref: string, state: string) => expect(page.getByTestId(`pcc-attempt-pbkmock${ref}`).getByTestId(`pay-state-${state}`)).toBeVisible();
    await expectState('1', 'initiating');
    await expectState('2', 'waiting_authorisation');
    await expectState('3', 'pending_confirmation');
    await expectState('4', 'verification_pending');
    await expectState('5', 'under_review');
    await expectState('6', 'outcome_unknown');
    await expectState('7', 'failed');
    await expectState('8', 'confirmed');
    await expectState('9', 'paid_not_applied');
    await expectState('10', 'fulfilled');
    await expectState('11', 'reversed');
    // An expired prompt with no answer is "no answer yet", never "did not go through".
    await expectState('12', 'outcome_unknown');
    await expect(page.getByTestId('pcc-attempt-pbkmock12')).not.toContainText('Did not go through');
    await shot(page, '10-mocked-payment-states');
  });

  test('MOCKED: an invoice with a payment that has no answer offers no "Pay"; a checkout with no answer is never "did not work"', async ({ page }) => {
    // Mocked responses (route interception); not provider evidence. Security review M-1 and M-2.
    const inv = (id: string, number: string) => ({ id, number, status: 'issued', currency: 'TZS', subtotalTzs: 25000, discountTzs: 0, netTzs: 25000, taxTzs: 4500, totalTzs: 29500, paidTzs: 0, creditedTzs: 0, balanceTzs: 29500, periodStart: null, periodEnd: null, issuedAt: new Date().toISOString(), dueAt: null, lapsedAt: null, overdue: false, documentNotice: 'TEST', isFiscalReceipt: false });
    await page.route('**/partner/billing/invoices', r => r.fulfill({ json: { isTestData: true, creditTzs: 0, invoices: [inv('inv_a', 'TEST-MOCK-A'), inv('inv_b', 'TEST-MOCK-B')] } }));
    await page.route('**/partner/billing/payments*', r => r.fulfill({ json: { isTestData: true, currency: 'TZS', outstandingTzs: 59000, outstanding: [], accountCreditTzs: 0, paidNotApplied: [], attempts: [
      { id: 'x1', reference: 'pbkmockx1', invoiceId: 'inv_a', invoiceNumber: 'TEST-MOCK-A', amountTzs: 29500, operator: 'Airtel', phoneLast3: '123', status: 'expired', stage: 'expired', failureReason: null, createdAt: new Date().toISOString(), expiresAt: null, verifiedAt: null, allocatedAt: null, reconciliation: 'outcome_unknown' },
    ] } }));
    await page.route('**/partner/billing/payment-methods', r => r.fulfill({ json: { methods: [{ method: 'mobile_money_push', available: true, operators: ['Airtel'], environment: 'sandbox', wholeBalanceOnly: true }, { method: 'manual_notice', available: true, verifiedBy: 'two_people', wholeBalanceOnly: false }] } }));
    await page.route('**/partner/billing/invoices/inv_b/checkout', r => r.abort('timedout'));
    await page.route('**/partner/centre', r => r.fetch().then(res => res.json()).then(j => r.fulfill({ json: { ...j, sections: { ...j.sections, providerCheckout: true } } })));
    await open(page, ids.owner, '/owner/billing?tab=billing');
    await expect(page.getByTestId('pcc-dont-pay-TEST-MOCK-A')).toBeVisible();
    await expect(page.getByTestId('pcc-pay-TEST-MOCK-A')).toHaveCount(0);
    // AC-33: the status filter.
    await page.getByTestId('pcc-inv-filter-paid').click();
    await expect(page.getByTestId('pcc-inv-TEST-MOCK-A')).toHaveCount(0);
    await page.getByTestId('pcc-inv-filter-open').click();
    await expect(page.getByTestId('pcc-inv-TEST-MOCK-A')).toBeVisible();
    await page.getByTestId('pcc-pay-TEST-MOCK-B').click();
    await page.getByTestId('pcc-phone').fill('0712345678');
    await page.getByTestId('pcc-send-push').click();
    await expect(page.getByTestId('pcc-push-unknown')).toBeVisible();
    await expect(page.getByText('That did not work')).toHaveCount(0);
    await expect(page.getByTestId('pcc-send-push')).toBeDisabled();
    await shot(page, '11-mocked-no-answer');
  });
});

