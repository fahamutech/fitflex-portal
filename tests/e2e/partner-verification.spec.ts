import { expect, test, type Page, type Route } from '@playwright/test';

// Partner Verification centre (/owner/verification, /vendor/verification; flag NEXT_PUBLIC_PARTNER_VERIFICATION).
// Mocked API; run with playwright.partner-verification.config.ts (PARTNER_VERIFICATION_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.PARTNER_VERIFICATION_FLAG ?? 'true') === 'true';

const VENDOR = { id: 'usr_vendor', userType: 'vendor', displayName: 'Rehema' };
const VENDOR_STAFF = { id: 'usr_staff', userType: 'vendor_staff', vendorId: 'usr_vendor', displayName: 'Juma' };
const OWNER = { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1', email: 'owner@example.com' };
const GYM_STAFF = { id: 'staff-1', userType: 'gym_staff', gymId: 'gym-1', email: 'desk@example.com', aclPermissions: ['members', 'checkins'] };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

type Seen = { method: string; path: string; body: any; contentType: string };
type Kyc = { partnerType: string; case: any; people: any[]; documents: any[]; settlementAccounts: any[]; agreements: Record<string, string | null> };

/** A checklist the way the server builds it, from the mock's record (enough of the rules to drive the page). */
function view(k: Kyc) {
  const person = k.people[0];
  const doc = (req: string, needsNumber = true) => {
    const d = k.documents.find(x => x.requirementKey === req);
    if (!d) return { status: 'missing' };
    if (needsNumber && !d.documentNumber) return { status: 'incomplete', missingFields: ['documentNumber'] };
    return { status: d.hasFile ? 'submitted' : 'file_missing' };
  };
  const payout = k.settlementAccounts.length ? 'submitted' : 'missing';
  const agreement = (type: string) => ({ key: `agreements.${type}`, by: 'partner', agreementType: type, status: k.agreements[type] ? 'complete' : 'missing' });
  const sections = k.partnerType === 'vendor' ? [
    { key: 'business', items: [
      { key: 'business.legalName', by: 'partner', optional: true, status: k.case?.legalName ? 'complete' : 'missing' },
      { key: 'business.tin', by: 'partner', status: k.case?.tin ? 'complete' : 'missing' },
      { key: 'business.tin_certificate', by: 'partner', optional: true, requirementKey: 'tin_certificate', ...doc('tin_certificate') },
      { key: 'business.contact', by: 'partner', status: 'missing' },
    ] },
    { key: 'representative', items: [
      { key: 'representative.details', by: 'partner', status: person?.idNumber && person?.position ? 'complete' : person ? 'incomplete' : 'missing', ...(person && !person.position ? { missingFields: ['position'] } : {}) },
      { key: 'representative.representative_id', by: 'partner', requirementKey: 'representative_id', ...doc('representative_id') },
    ] },
    { key: 'marketplace', items: [{ key: 'marketplace.product_categories', by: 'partner', status: 'complete' }, { key: 'marketplace.settlement', by: 'partner', status: payout }] },
    { key: 'agreements', items: [agreement('partner_terms')] },
  ] : [
    { key: 'identity', items: [
      { key: 'identity.details', by: 'partner', status: person?.relationship ? 'complete' : person ? 'incomplete' : 'missing' },
      { key: 'identity.owner_id', by: 'partner', requirementKey: 'owner_id', ...doc('owner_id') },
    ] },
    { key: 'business', items: [{ key: 'business.legalName', by: 'partner', status: k.case?.legalName ? 'complete' : 'missing' }, { key: 'business.gym_location', by: 'partner', gymId: 'gym-1', gymName: 'Mikocheni Fitness', status: 'complete' }] },
    { key: 'operational', items: [
      { key: 'operational.gym_profile', by: 'partner', gymId: 'gym-1', gymName: 'Mikocheni Fitness', status: 'incomplete', missingFields: ['openingHours'] },
      { key: 'operational.site_verification', by: 'reviewer', gymId: 'gym-1', gymName: 'Mikocheni Fitness', status: 'missing' },
    ] },
    { key: 'settlement', items: [{ key: 'settlement.payout_account', by: 'partner', status: payout }] },
    { key: 'agreements', items: [agreement('partner_terms')] },
  ];
  const all = sections.flatMap(s => s.items) as any[];
  const missing = all.filter(i => i.by === 'partner' && !i.optional && !['complete', 'submitted'].includes(i.status) && i.key !== 'business.contact' && !i.key.startsWith('operational.')).map(i => i.key);
  return { partnerType: k.partnerType, case: k.case, people: k.people, documents: k.documents, settlementAccounts: k.settlementAccounts,
    checklist: { partnerType: k.partnerType, tier: 3, sections, missing, awaitingReview: [], readyToSubmit: missing.length === 0, complete: false } };
}

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { partnerType: 'vendor' | 'gym_owner'; kyc?: Partial<Kyc>; vendorUserType?: string; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined }) {
  const seen: Seen[] = [];
  const kyc: Kyc = { partnerType: opts.partnerType, case: null, people: [], documents: [], settlementAccounts: [], agreements: { partner_terms: null }, ...opts.kyc };
  const ensureCase = () => { kyc.case ??= { id: 'case_1', partnerType: kyc.partnerType, status: 'draft', legalName: null, tradingName: null, registrationNumber: null, tin: null, registeredAddress: null, reasonNote: null }; return kyc.case; };
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const contentType = req.headers()['content-type'] ?? '';
    let body: any = null;
    if (contentType.includes('application/json')) { try { body = req.postDataJSON(); } catch { body = null; } }
    const hit: Seen = { method: req.method(), path: url.pathname, body, contentType };
    seen.push(hit);
    const custom = opts.override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    const ok = () => route.fulfill({ json: view(kyc) });
    if (path === '/vendor/me') return route.fulfill({ json: { vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', userType: opts.vendorUserType ?? 'vendor', vendorRole: null, permissions: ['products', 'orders', 'customers', 'payments', 'staff'], approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true } } });
    if (path === '/owner/gyms') return route.fulfill({ json: [{ id: 'gym-1', name: 'Mikocheni Fitness' }] });
    if (path === '/me/kyc' && method === 'GET') return ok();
    if (path === '/me/kyc/business') { Object.assign(ensureCase(), body); return ok(); }
    const person = path.match(/^\/me\/kyc\/people\/(\w+)$/);
    if (person) { kyc.people = [{ id: 'per_1', role: person[1], ...body }]; ensureCase(); return ok(); }
    const file = path.match(/^\/me\/kyc\/documents\/(\w+)\/file$/);
    if (file) {
      const d = kyc.documents.find(x => x.requirementKey === file[1]);
      if (d) Object.assign(d, { hasFile: true, fileName: 'id.pdf' }); else kyc.documents.push({ id: `doc_${file[1]}`, requirementKey: file[1], docType: file[1], status: 'pending', hasFile: true, fileName: 'id.pdf', documentNumber: null });
      return ok();
    }
    const details = path.match(/^\/me\/kyc\/documents\/(\w+)$/);
    if (details) {
      const d = kyc.documents.find(x => x.requirementKey === details[1]);
      if (d) Object.assign(d, body); else kyc.documents.push({ id: `doc_${details[1]}`, requirementKey: details[1], status: 'pending', hasFile: false, fileName: null, ...body });
      return ok();
    }
    if (path === '/me/kyc/settlement-accounts' && method === 'POST') { await new Promise(r => setTimeout(r, 250)); kyc.settlementAccounts.push({ id: `acc_${kyc.settlementAccounts.length + 1}`, currency: 'TZS', status: 'pending_verification', isPrimary: false, branch: null, createdAt: '2026-12-03T08:00:00.000Z', ...body }); return route.fulfill({ json: { account: kyc.settlementAccounts[kyc.settlementAccounts.length - 1] } }); }
    const account = path.match(/^\/me\/kyc\/settlement-accounts\/(\w+)$/);
    if (account && method === 'DELETE') { kyc.settlementAccounts = kyc.settlementAccounts.filter(a => a.id !== account[1]); return route.fulfill({ json: { ok: true } }); }
    if (path === '/me/kyc/agreements' && method === 'GET') return route.fulfill({ json: { agreements: [{ agreementType: 'partner_terms', version: '2026-10', reference: 'FF-PT-2026-10 (draft)', title: 'Partner terms', lang: 'en', sections: [{ heading: '1. Payouts', text: 'Draft text.' }], acceptedAt: kyc.agreements.partner_terms }] } });
    if (path === '/me/kyc/agreements' && method === 'POST') { kyc.agreements[body.agreementType] = '2026-12-03T08:00:00.000Z'; return ok(); }
    if (path === '/me/kyc/submit') { ensureCase().status = 'submitted'; return ok(); }
    if (path === '/me/kyc/withdraw') { ensureCase().status = 'draft'; return ok(); }
    if (path === '/vendor/statements') return route.fulfill({ json: { statements: [], payoutReady: false, payoutBlockedBy: 'kyc' } });
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, kyc, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_VERIFICATION=true');

  test('a vendor completes verification on the web and submits it', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { partnerType: 'vendor' });
    await page.goto('/vendor/verification/');
    await expect(page.getByTestId('pv-status')).toContainText('Not submitted');
    await expect(page.getByTestId('pv-submit')).toBeDisabled();
    await expect(page.getByTestId('pv-missing')).toContainText('Still missing');
    await expect(page.getByTestId('pv-item-business.contact')).toContainText('Open Shop profile');
    await expect(page.getByTestId('pv-item-business.legalName')).toContainText('Optional');

    await page.getByTestId('pv-business-legalName').fill('Dar Fitness Gear Ltd');
    await page.getByTestId('pv-business-tin').fill('123-456-789');
    await page.getByTestId('pv-business-line1').fill('Mikocheni B');
    await page.getByTestId('pv-business-city').fill('Dar es Salaam');
    await page.getByTestId('pv-business-save').click();
    await expect(page.getByTestId('pv-item-business.tin')).toContainText('Done');
    expect(api.calls('PUT', '/me/kyc/business')[0].body).toEqual({ legalName: 'Dar Fitness Gear Ltd', tradingName: null, registrationNumber: null, tin: '123-456-789', registeredAddress: { line1: 'Mikocheni B', city: 'Dar es Salaam', region: '', country: 'TZ' } });

    await page.getByTestId('pv-person-save').click();
    await expect(page.getByTestId('pv-section-representative')).toContainText('Enter the full name.');
    await page.getByTestId('pv-person-fullName').fill('Rehema Juma');
    await page.getByTestId('pv-person-idNumber').fill('TEST-ID-0001');
    await page.getByTestId('pv-person-position').selectOption('owner');
    await page.getByTestId('pv-person-save').click();
    await expect(page.getByTestId('pv-item-representative.details')).toContainText('Done');
    expect(api.calls('PUT', '/me/kyc/people/authorised_representative')[0].body).toEqual({ fullName: 'Rehema Juma', nationality: 'TZ', idType: 'nida', idNumber: 'TEST-ID-0001', position: 'owner' });

    // The ID document: details first, then the file.
    await page.getByTestId('pv-doc-representative_id-docType').selectOption('passport');
    await page.getByTestId('pv-doc-representative_id-documentNumber').fill('TEST-DOC-77');
    await page.getByTestId('pv-doc-representative_id-save').click();
    await expect(page.getByTestId('pv-item-representative.representative_id')).toContainText('File missing');
    expect(api.calls('PUT', '/me/kyc/documents/representative_id')[0].body).toEqual({ docType: 'passport', documentNumber: 'TEST-DOC-77', expiresOn: null });
    await page.getByTestId('pv-doc-representative_id-file').setInputFiles({ name: 'id.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByTestId('pv-doc-representative_id-file-name')).toHaveText('id.pdf');
    const upload = api.calls('POST', '/me/kyc/documents/representative_id/file');
    expect(upload).toHaveLength(1);
    expect(upload[0].contentType).toContain('multipart/form-data');

    // Payout account: only the last digits are shown back.
    await page.getByTestId('pv-payout-add').click();
    await page.getByTestId('pv-payout-name').fill('Rehema Juma');
    await page.getByTestId('pv-payout-number').fill('0700000123');
    await page.getByTestId('pv-payout-submit').dblclick();
    await expect(page.getByTestId('pv-payout-list')).toContainText('M-Pesa · ending 123 · Rehema Juma');
    await expect(page.getByTestId('pv-payout-list')).not.toContainText('0700000123');
    const added = api.calls('POST', '/me/kyc/settlement-accounts');
    expect(added).toHaveLength(1);
    expect(added[0].body).toEqual({ method: 'mobile_money', provider: 'mpesa', accountName: 'Rehema Juma', accountNumber: '0700000123' });

    await page.getByTestId('pv-agreement-read-partner_terms').click();
    await expect(page.getByText('Draft text.')).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).last().click();
    // The box ticks once the server has recorded the acceptance.
    await page.getByTestId('pv-agreement-partner_terms').getByRole('checkbox').click();
    await expect(page.getByTestId('pv-agreement-partner_terms').getByRole('checkbox')).toBeChecked();
    await expect(page.getByTestId('pv-agreement-partner_terms')).toContainText('Accepted on');
    expect(api.calls('POST', '/me/kyc/agreements')).toHaveLength(1);
    expect(api.calls('POST', '/me/kyc/agreements')[0].body).toEqual({ agreementType: 'partner_terms', version: '2026-10' });

    await expect(page.getByTestId('pv-submit')).toBeEnabled();
    await page.getByTestId('pv-submit').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Submit for review', exact: true }).click();
    await expect(page.getByTestId('pv-status')).toContainText('Submitted, waiting for review');
    // Under review: nothing can be changed.
    for (const id of ['pv-business-save', 'pv-person-save', 'pv-payout-add', 'pv-doc-representative_id-upload', 'pv-submit']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByTestId('pv-business-legalName')).not.toBeEditable();

    await page.getByTestId('pv-withdraw').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Withdraw to make changes', exact: true }).click();
    await expect(page.getByTestId('pv-status')).toContainText('Not submitted');
    await expect(page.getByTestId('pv-business-save')).toBeVisible();
  });

  test('a payout account can be removed, and one with no answer is not added twice', async ({ page }) => {
    await signIn(page, VENDOR);
    let drop = false;
    const api = await mockApi(page, {
      partnerType: 'vendor',
      kyc: { settlementAccounts: [{ id: 'acc_1', method: 'bank', provider: 'Test Bank', accountName: 'Dar Fitness Gear', accountNumber: 'TESTACCT0456', branch: null, currency: 'TZS', status: 'pending_verification', isPrimary: false, createdAt: '2026-12-01T00:00:00.000Z' }] },
      override: (s, route) => (drop && s.method === 'POST' && s.path === '/me/kyc/settlement-accounts' ? route.abort('connectionreset') : undefined),
    });
    await page.goto('/vendor/verification/');
    await expect(page.getByTestId('pv-payout-list')).toContainText('Test Bank · ending 456');
    await page.getByTestId('pv-payout-remove-acc_1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByTestId('pv-payout')).toContainText('No payout account yet.');
    expect(api.calls('DELETE', '/me/kyc/settlement-accounts/acc_1')).toHaveLength(1);

    drop = true;
    await page.getByTestId('pv-payout-add').click();
    await page.getByTestId('pv-payout-method').selectOption('bank');
    await page.getByTestId('pv-payout-provider').fill('Test Bank');
    await page.getByTestId('pv-payout-name').fill('Dar Fitness Gear');
    await page.getByTestId('pv-payout-number').fill('TESTACCT0789');
    await page.getByTestId('pv-payout-submit').click();
    await expect(page.getByTestId('pv-notice')).toContainText('could not confirm the account was added');
    expect(api.calls('POST', '/me/kyc/settlement-accounts')).toHaveLength(1);
  });

  test('when FitFlex asks for more information only the unfinished items open, and a refused submit says what is missing', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, {
      partnerType: 'vendor',
      kyc: {
        case: { id: 'case_1', partnerType: 'vendor', status: 'info_requested', legalName: 'Dar Fitness Gear Ltd', tin: '123-456-789', registeredAddress: null, reasonNote: 'The ID photo is unreadable.' },
        people: [{ id: 'per_1', role: 'authorised_representative', fullName: 'Rehema Juma', idNumber: 'TEST-ID-0001', idType: 'nida', nationality: 'TZ', position: 'owner' }],
        documents: [{ id: 'doc_1', requirementKey: 'representative_id', docType: 'national_id', status: 'rejected', hasFile: false, fileName: null, documentNumber: 'TEST-DOC-77' }],
        settlementAccounts: [{ id: 'acc_1', method: 'mobile_money', provider: 'mpesa', accountName: 'Rehema Juma', accountNumber: '0700000123', branch: null, currency: 'TZS', status: 'verified', isPrimary: true, createdAt: '2026-12-01T00:00:00.000Z' }],
        agreements: { partner_terms: '2026-11-01T00:00:00.000Z' },
      },
      override: (s, route) => (s.path === '/me/kyc/submit' ? route.fulfill({ status: 409, json: { error: 'kyc_incomplete', missing: ['representative.representative_id'] } }) : undefined),
    });
    await page.goto('/vendor/verification/');
    await expect(page.getByTestId('pv-status')).toContainText('More information needed');
    await expect(page.getByTestId('pv-review-note')).toContainText('The ID photo is unreadable.');
    await expect(page.getByTestId('pv-doc-representative_id-upload')).toBeVisible(); // the unfinished item is open
    await expect(page.getByTestId('pv-business-save')).toHaveCount(0); // finished ones are not
    await expect(page.getByTestId('pv-payout-remove-acc_1')).toHaveCount(0); // a verified account stays
    await expect(page.getByTestId('pv-payout-list')).toContainText('Used for payouts');
    await page.getByTestId('pv-doc-representative_id-file').setInputFiles({ name: 'id.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByTestId('pv-submit')).toBeEnabled();
    await page.getByTestId('pv-submit').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Submit for review', exact: true }).click();
    await expect(page.getByTestId('pv-missing')).toContainText('Still missing');
  });

  test('a file over 10 MB is refused before it is sent', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { partnerType: 'vendor' });
    await page.goto('/vendor/verification/');
    await page.getByTestId('pv-doc-tin_certificate-file').setInputFiles({ name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
    await expect(page.getByTestId('pv-doc-tin_certificate')).toContainText('larger than 10 MB');
    expect(api.calls('POST', '/me/kyc/documents/tin_certificate/file')).toHaveLength(0);
  });

  test('vendor staff are told verification is the owner\'s, and nothing is requested', async ({ page }) => {
    await signIn(page, VENDOR_STAFF);
    const api = await mockApi(page, { partnerType: 'vendor', vendorUserType: 'vendor_staff' });
    await page.goto('/vendor/verification/');
    await expect(page.getByTestId('pv-owner-only')).toBeVisible();
    await expect(page.getByTestId('pv-root')).toHaveCount(0);
    expect(api.calls('GET', '/me/kyc')).toHaveLength(0);
  });

  test('a gym owner sees their own checklist, with gym items pointing to Manage gym', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { partnerType: 'gym_owner' });
    await page.goto('/owner/verification/');
    await expect(page.getByTestId('pv-section-identity')).toBeVisible();
    await expect(page.getByTestId('pv-item-operational.gym_profile-gym-1')).toContainText('Mikocheni Fitness');
    await expect(page.getByTestId('pv-item-operational.gym_profile-gym-1')).toContainText('Open Manage gym');
    await expect(page.getByTestId('pv-item-operational.site_verification-gym-1')).toContainText('FitFlex checks this');
    await page.getByTestId('pv-person-fullName').fill('Asha Mrema');
    await page.getByTestId('pv-person-idNumber').fill('TEST-ID-0002');
    await page.getByTestId('pv-person-relationship').selectOption('owner');
    await page.getByTestId('pv-person-phone').fill('+255712000222');
    await page.getByTestId('pv-person-line1').fill('Masaki');
    await page.getByTestId('pv-person-city').fill('Dar es Salaam');
    await page.getByTestId('pv-person-save').click();
    await expect(page.getByTestId('pv-item-identity.details')).toContainText('Done');
    expect(api.calls('PUT', '/me/kyc/people/principal')[0].body).toEqual({ fullName: 'Asha Mrema', nationality: 'TZ', idType: 'nida', idNumber: 'TEST-ID-0002', phone: '+255712000222', email: null, address: { line1: 'Masaki', city: 'Dar es Salaam', country: 'TZ' }, relationship: 'owner' });
    await expect(page.locator('a[href^="/owner/verification"]').first()).toBeAttached();
  });

  test('gym staff have no verification of their own: no link, no request', async ({ page }) => {
    await signIn(page, GYM_STAFF);
    const api = await mockApi(page, { partnerType: 'gym_owner' });
    await page.goto('/owner/verification/');
    await expect(page.getByTestId('pv-owner-only')).toBeVisible();
    await expect(page.locator('a[href^="/owner/verification"]')).toHaveCount(0);
    expect(api.calls('GET', '/me/kyc')).toHaveLength(0);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_VERIFICATION=false');

  test('both pages say not available, ask the server nothing and have no links', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { partnerType: 'vendor' });
    await page.goto('/vendor/verification/');
    await expect(page.getByText('Verification is not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/vendor/verification"]')).toHaveCount(0);
    expect(api.calls('GET', '/me/kyc')).toHaveLength(0);
  });

  test('the gym owner page is off too', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { partnerType: 'gym_owner' });
    await page.goto('/owner/verification/');
    await expect(page.getByText('Verification is not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/owner/verification"]')).toHaveCount(0);
    expect(api.calls('GET', '/me/kyc')).toHaveLength(0);
  });
});
