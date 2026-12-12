import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer verification (/trainer/verification; flags NEXT_PUBLIC_TRAINER_PORTAL + NEXT_PUBLIC_PARTNER_VERIFICATION): the
// verification centre gyms and vendors use, with what a trainer is asked for (identity, ID, certification, payout
// account, agreement). Mocked API; run with playwright.trainer-portal.config.ts
// (TRAINER_VERIFICATION_FLAG=false serves the workspace without the verification centre).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const ALL_ON = FLAG_ON && (process.env.TRAINER_PAY_FLAG ?? 'true') === 'true' && (process.env.TRAINER_REGISTRATION_FLAG ?? 'true') === 'true';
const VERIFY_ON = ALL_ON && (process.env.TRAINER_VERIFICATION_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka' };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

type Seen = { method: string; path: string; body: any; contentType: string };
type Kyc = { case: any; people: any[]; documents: any[]; settlementAccounts: any[]; accepted: string | null; specialties: string[] };

/** The trainer checklist the way the server builds it (partner-kyc-requirements.mjs, trainerSections). */
function view(k: Kyc) {
  const p = k.people[0] ?? {};
  const field = (f: string, v: unknown) => ({ key: `identity.${f}`, by: 'partner', status: v ? 'complete' : 'missing' });
  const idNumber = !p.idNumber ? { key: 'identity.idNumber', by: 'partner', status: 'missing' }
    : p.idType !== ((p.nationality || 'TZ') === 'TZ' ? 'nida' : 'passport') ? { key: 'identity.idNumber', by: 'partner', status: 'incomplete', missingFields: ['idType'] }
    : { key: 'identity.idNumber', by: 'partner', status: 'complete' };
  const doc = (key: string, req: string, needs: string[]) => {
    const d = k.documents.find(x => x.requirementKey === req);
    const lacking = d ? needs.filter(f => !d[f]) : [];
    return { key, by: 'partner', requirementKey: req, ...(!d ? { status: 'missing' } : lacking.length ? { status: 'incomplete', missingFields: lacking } : { status: d.hasFile ? 'submitted' : 'file_missing' }) };
  };
  const sections = [
    { key: 'identity', items: [field('fullName', p.fullName), idNumber, field('phone', p.phone), field('email', p.email), field('address', p.address?.line1), doc('identity.id_document', 'trainer_id', ['documentNumber'])] },
    { key: 'professional', items: [doc('professional.certification', 'certification', ['issuer', 'documentNumber', 'issuedOn']), { key: 'professional.specialisation', by: 'partner', status: k.specialties.length ? 'complete' : 'missing' }] },
    { key: 'settlement', items: [{ key: 'settlement.payout_account', by: 'partner', status: k.settlementAccounts.length ? 'submitted' : 'missing' }] },
    { key: 'agreements', items: [{ key: 'agreements.partner_terms', by: 'partner', agreementType: 'partner_agreement', version: '2026-09-29', status: k.accepted ? 'complete' : 'missing' }] },
  ];
  const missing = sections.flatMap(s => s.items as any[]).filter(i => !['complete', 'submitted'].includes(i.status)).map(i => i.key);
  return { partnerType: 'trainer', case: k.case, people: k.people, documents: k.documents, settlementAccounts: k.settlementAccounts,
    checklist: { partnerType: 'trainer', tier: 2, sections, missing, awaitingReview: [], readyToSubmit: missing.length === 0, complete: false } };
}

async function signIn(page: Page) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, TRAINER);
}

async function mockApi(page: Page, start: Partial<Kyc> = {}, override?: (seen: Seen, route: Route) => Promise<unknown> | undefined) {
  const seen: Seen[] = [];
  const kyc: Kyc = { case: null, people: [], documents: [], settlementAccounts: [], accepted: null, specialties: ['Strength'], ...start };
  const ensureCase = () => { kyc.case ??= { id: 'case_1', partnerType: 'trainer', status: 'draft', reasonNote: null }; return kyc.case; };
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const contentType = req.headers()['content-type'] ?? '';
    let body: any = null;
    if (contentType.includes('application/json')) { try { body = req.postDataJSON(); } catch { body = null; } }
    const hit: Seen = { method: req.method(), path: url.pathname, body, contentType };
    seen.push(hit);
    const custom = override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    const ok = () => route.fulfill({ json: view(kyc) });
    if (path === '/me/kyc' && method === 'GET') return ok();
    const person = path.match(/^\/me\/kyc\/people\/(\w+)$/);
    if (person) { kyc.people = [{ id: 'per_1', role: person[1], ...body }]; ensureCase(); return ok(); }
    const file = path.match(/^\/me\/kyc\/documents\/(\w+)\/file$/);
    if (file) { const d = kyc.documents.find(x => x.requirementKey === file[1]); if (d) Object.assign(d, { hasFile: true, fileName: 'scan.pdf' }); else kyc.documents.push({ id: `doc_${file[1]}`, requirementKey: file[1], docType: file[1], status: 'pending', hasFile: true, fileName: 'scan.pdf' }); return ok(); }
    const details = path.match(/^\/me\/kyc\/documents\/(\w+)$/);
    if (details) { const d = kyc.documents.find(x => x.requirementKey === details[1]); if (d) Object.assign(d, body); else kyc.documents.push({ id: `doc_${details[1]}`, requirementKey: details[1], status: 'pending', hasFile: false, fileName: null, ...body }); return ok(); }
    if (path === '/me/kyc/settlement-accounts' && method === 'POST') { kyc.settlementAccounts.push({ id: 'acc_1', currency: 'TZS', status: 'pending_verification', isPrimary: true, branch: null, createdAt: '2026-12-04T08:00:00.000Z', ...body }); return route.fulfill({ json: { account: kyc.settlementAccounts[0] } }); } // the server answers the account only
    if (path === '/me/kyc/agreements' && method === 'GET') return route.fulfill({ json: { agreements: [{ agreementType: 'partner_agreement', version: '2026-09-29', reference: 'FFA-TPT-001', title: 'FitFlex Trainer Partner Terms', lang: 'en', sections: [{ heading: 'Parties', text: 'You and FitFlex.' }], acceptedAt: kyc.accepted }] } });
    if (path === '/me/kyc/agreements' && method === 'POST') { kyc.accepted = '2026-12-04T08:00:00.000Z'; return ok(); }
    if (path === '/me/kyc/submit') { ensureCase().status = 'submitted'; return ok(); }
    if (path === '/me/kyc/withdraw') { ensureCase().status = 'draft'; return ok(); }
    if (path === '/trainer/me') return route.fulfill({ json: { id: 'trn_1', userId: 'usr_tr', displayName: 'Coach B', hourlyRateTzs: 30000, specialties: kyc.specialties, gyms: [], availability: [], approvalStatus: 'approved', verified: false } });
    if (path === '/trainer/statements') return route.fulfill({ json: { statements: [], payoutReady: false, payoutBlockedBy: 'kyc_not_started' } });
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, kyc, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}

test.describe('verification on', () => {
  test.skip(!VERIFY_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true and NEXT_PUBLIC_PARTNER_VERIFICATION=true');

  test('a trainer completes verification on the web and sends it for review', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/');
    await expect(page.getByTestId('tr-verify-prompt')).toContainText('get verified');
    await page.getByTestId('tr-verify-prompt').getByRole('link').click();
    await expect(page).toHaveURL(/\/trainer\/verification\/?$/);
    await expect(page.getByTestId('pv-status')).toContainText('Not submitted');
    await expect(page.getByTestId('pv-submit')).toBeDisabled();
    for (const key of ['identity', 'professional', 'settlement', 'agreements']) await expect(page.getByTestId(`pv-section-${key}`)).toBeVisible();
    await expect(page.getByTestId('pv-section-business')).toHaveCount(0); // a trainer has no business details

    // Identity: the trainer's own details, with the address a trainer is asked for and no business role.
    await expect(page.getByTestId('pv-person-relationship')).toHaveCount(0);
    await page.getByTestId('pv-person-fullName').fill('Baraka Mushi');
    await page.getByTestId('pv-person-idType').selectOption('passport');
    await page.getByTestId('pv-person-idNumber').fill('19900101-12345-00001-21');
    await page.getByTestId('pv-person-phone').fill('0712000333');
    await page.getByTestId('pv-person-email').fill('baraka@example.test');
    await page.getByTestId('pv-person-line1').fill('Mikocheni B');
    await page.getByTestId('pv-person-city').fill('Dar es Salaam');
    await page.getByTestId('pv-person-save').click();
    // A Tanzanian with a passport number: the server asks for NIDA, and the page says which.
    await expect(page.getByTestId('pv-item-identity.idNumber')).toContainText('Tanzanians give their NIDA number.');
    await page.getByTestId('pv-person-idType').selectOption('nida');
    await page.getByTestId('pv-person-save').click();
    await expect(page.getByTestId('pv-item-identity.idNumber')).not.toContainText('Tanzanians give');
    const person = api.calls('PUT', '/me/kyc/people/principal').pop()!;
    expect(person.body).toEqual({ fullName: 'Baraka Mushi', nationality: 'TZ', idType: 'nida', idNumber: '19900101-12345-00001-21', phone: '0712000333', email: 'baraka@example.test', address: { line1: 'Mikocheni B', city: 'Dar es Salaam', country: 'TZ' } });

    // ID document and certification: details, then the file.
    await page.getByTestId('pv-doc-trainer_id-documentNumber').fill('19900101-12345-00001-21');
    await page.getByTestId('pv-doc-trainer_id-save').click();
    await expect.poll(() => api.calls('PUT', '/me/kyc/documents/trainer_id').length).toBe(1);
    await expect(page.getByTestId('pv-doc-trainer_id-upload')).toBeEnabled(); // a file is taken once the details are saved
    await page.getByTestId('pv-doc-trainer_id-file').setInputFiles({ name: 'id.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByTestId('pv-doc-trainer_id-file-name')).toHaveText('scan.pdf');
    await page.getByTestId('pv-doc-certification-issuer').fill('ACE');
    await page.getByTestId('pv-doc-certification-documentNumber').fill('CPT-778');
    await page.getByTestId('pv-doc-certification-issuedOn').fill('2022-05-10');
    await page.getByTestId('pv-doc-certification-save').click();
    await expect.poll(() => api.calls('PUT', '/me/kyc/documents/certification').length).toBe(1);
    await expect(page.getByTestId('pv-doc-certification-upload')).toBeEnabled(); // a file is taken once the details are saved
    await page.getByTestId('pv-doc-certification-file').setInputFiles({ name: 'cert.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByTestId('pv-doc-certification-file-name')).toHaveText('scan.pdf');
    expect(api.calls('PUT', '/me/kyc/documents/certification').pop()!.body).toMatchObject({ issuer: 'ACE', documentNumber: 'CPT-778', issuedOn: '2022-05-10' });
    expect(api.calls('POST', '/me/kyc/documents/certification/file')[0].contentType).toContain('multipart/form-data');

    // Payout account and the partner agreement.
    await page.getByTestId('pv-payout-add').click();
    await page.getByTestId('pv-payout-name').fill('Baraka Mushi');
    await page.getByTestId('pv-payout-number').fill('0712000333');
    await page.getByTestId('pv-payout-submit').dblclick();
    await expect(page.getByTestId('pv-payout-list')).toContainText('ending 333');
    await expect(page.getByTestId('pv-payout-list')).not.toContainText('0712000333');
    expect(api.calls('POST', '/me/kyc/settlement-accounts')).toHaveLength(1);
    await page.getByTestId('pv-agreement-partner_agreement').getByRole('checkbox').click();
    await expect(page.getByTestId('pv-agreement-partner_agreement').getByRole('checkbox')).toBeChecked();
    expect(api.calls('POST', '/me/kyc/agreements')[0].body).toEqual({ agreementType: 'partner_agreement', version: '2026-09-29' });

    await expect(page.getByTestId('pv-submit')).toBeEnabled();
    await page.getByTestId('pv-submit').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Submit for review', exact: true }).click();
    await expect(page.getByTestId('pv-status')).toContainText('Submitted, waiting for review');
    for (const id of ['pv-person-save', 'pv-payout-add', 'pv-submit']) await expect(page.getByTestId(id)).toHaveCount(0); // under review: nothing can be changed
    expect(api.calls('POST', '/me/kyc/submit')).toHaveLength(1);
  });

  test('missing specialties point to the profile; the menu, payouts and registration lead to verification', async ({ page }) => {
    await signIn(page);
    await mockApi(page, { specialties: [] });
    await page.goto('/trainer/verification/');
    await expect(page.getByTestId('pv-item-professional.specialisation')).toContainText('Choose your specialties in your profile.');
    await expect(page.getByTestId('pv-item-professional.specialisation').getByRole('link')).toHaveAttribute('href', /\/trainer\/profile\/?$/);
    await expect(page.getByTestId('pv-missing')).toContainText('Specialisation');
    await expect(page.locator('a[href^="/trainer/verification"]').first()).toBeAttached();
    await page.goto('/trainer/payouts/');
    await expect(page.getByTestId('tr-payout-blocked')).toContainText('you have not started verification');
    await expect(page.getByTestId('tr-payout-open-verification')).toHaveAttribute('href', /\/trainer\/verification\/?$/);
    await expect(page.getByTestId('tr-payouts')).not.toContainText('in the FitFlex app');
  });

  test('an approved trainer is told they are verified, not their business', async ({ page }) => {
    await signIn(page);
    await mockApi(page, { case: { id: 'case_1', partnerType: 'trainer', status: 'approved', reasonNote: null } });
    await page.goto('/trainer/verification/');
    await expect(page.getByTestId('pv-status')).toContainText('Verified');
    await expect(page.getByText('You are verified.')).toBeVisible();
    await expect(page.getByText('Your business is verified.')).toHaveCount(0);
  });

  test('during the payout-account waiting period, payouts say there is nothing to fix', async ({ page }) => {
    await signIn(page);
    await mockApi(page, {}, (seen, route) => (seen.path === '/trainer/statements'
      ? route.fulfill({ json: { statements: [], payoutReady: false, payoutBlockedBy: 'payout_account_cooling_off' } }) : undefined));
    await page.goto('/trainer/payouts/');
    await expect(page.getByTestId('tr-payout-blocked')).toContainText('still in its waiting period');
    await expect(page.getByTestId('tr-payout-cooling-off')).toHaveText('There is nothing to fix: payouts start once the waiting period is over.');
    await expect(page.getByTestId('tr-payout-open-verification')).toHaveCount(0);
    await expect(page.getByText('Fix this under Verification.')).toHaveCount(0);
  });

  test('another signed-in role cannot open a trainer\'s verification page', async ({ page }) => {
    await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1' });
    const api = await mockApi(page);
    await page.goto('/trainer/verification/');
    await expect(page).toHaveURL(/\/dashboard\/?$/);
    expect(api.calls('GET', '/me/kyc')).toHaveLength(0);
  });
});

test.describe('verification off', () => {
  test.skip(!ALL_ON || VERIFY_ON, 'needs the trainer portal on and NEXT_PUBLIC_PARTNER_VERIFICATION=false');

  test('the trainer workspace has no verification page, and says where to finish it', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/');
    await expect(page.getByTestId('tr-hello')).toBeVisible();
    await expect(page.getByTestId('tr-verify-prompt')).toHaveCount(0);
    await expect(page.locator('a[href^="/trainer/verification"]')).toHaveCount(0);
    await page.goto('/trainer/verification/');
    await expect(page.getByTestId('pv-root')).toHaveCount(0);
    await page.goto('/trainer/payouts/');
    await expect(page.getByTestId('tr-payouts')).toContainText('in the FitFlex app');
    expect(api.calls('GET', '/me/kyc')).toHaveLength(0);
  });
});
