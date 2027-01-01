import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n';

// "Payment QR" on the admin gyms page (src/components/gym-payment-qr.tsx): staff link the payment QR a gym already has.
// The API is mocked and every request outside localhost is aborted. Runs with playwright.web-gym.config.ts, flag on and off.
const FLAG_ON = (process.env.WEB_GYM_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const en = messages.en;
const GYM = { id: 'gym_001', name: 'Iron Temple', tier: 'standard', location: 'Mikocheni', perVisitRate: 0, commissionRate: 0, status: 'active', verified: true };
const ADMIN = { id: 'adm_1', userType: 'admin', email: 'one@fitflex.test' };
const CODE = { id: 'gpq_1', merchantName: 'IRON TEMPLE GYM', last4: '5678', provider: null as string | null, linkedAt: '2027-01-02T09:00:00.000Z', linkedBy: 'Asha' };
const SCANNED = '000201-made-up-scan';
const VISIT = '/admin/kyc?case=case_1';
type Reply = { status?: number; json: unknown };
// The owner's verification case, where staff record their visit to the gym.
const KYC_CASE = {
  partnerType: 'gym_owner',
  case: { id: 'case_1', partnerType: 'gym_owner', status: 'in_review', tier: 1, round: 1, reviewerId: 'adm_1', userId: 'own_1', legalName: 'Iron Temple', submittedAt: '2027-01-02T08:00:00.000Z' },
  people: [], documents: [], settlementAccounts: [], checks: [], agreements: [], events: [],
  checklist: {
    partnerType: 'gym_owner', tier: 1, missing: [], awaitingReview: ['operational.site_verification'], readyToSubmit: true, complete: false,
    sections: [{ key: 'operational', items: [{ key: 'operational.site_verification', by: 'reviewer', status: 'missing', gymId: 'gym_001', gymName: 'Iron Temple' }] }],
  },
};

async function open(page: Page, { user = ADMIN as Record<string, unknown>, codes = [] as unknown[], onLink = (): Reply => ({ json: { code: CODE, already: false } }), path: at = '/admin/gyms' } = {}) {
  const calls: string[] = []; const sent: unknown[] = []; const named: unknown[] = []; let list = codes;
  await page.addInitScript(u => { localStorage.setItem('locale', 'en'); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
  await page.context().route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, route => route.abort());
  const routes: Record<string, unknown> = { 'GET /admin/gyms': [GYM], 'GET /admin/gym-owners': [], 'GET /admin/trainers': [], 'GET /admin/kyc/cases': [], 'GET /admin/kyc/cases/case_1': KYC_CASE };
  await page.context().route(`${API}/**`, async route => {
    const req = route.request(); const path = new URL(req.url()).pathname; const key = `${req.method()} ${path}`;
    if (path.startsWith('/admin/gyms/gym_001/payment-qrs')) {
      calls.push(key);
      if (req.method() === 'GET') return route.fulfill({ json: { codes: list, max: 10 } });
      if (req.method() === 'DELETE') { list = []; return route.fulfill({ json: { ok: true } }); }
      if (req.method() === 'PATCH') {
        const body = JSON.parse(req.postData() || '{}'); named.push(body);
        list = list.map(c => ({ ...(c as typeof CODE), provider: body.provider }));
        return route.fulfill({ json: { code: list[0] } });
      }
      sent.push(JSON.parse(req.postData() || '{}'));
      const r = onLink();
      if ((r.status ?? 200) === 200) list = [CODE];
      return route.fulfill({ status: r.status ?? 200, json: r.json });
    }
    return key in routes ? route.fulfill({ json: routes[key] }) : route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  await page.goto(at);
  await expect(page.getByText('Iron Temple').first()).toBeVisible();
  return { calls, sent, named };
}
const linkWithReader = async (page: Page) => {
  await page.getByTestId('payment-qr-reader').fill(SCANNED);
  await page.getByTestId('payment-qr-link').click();
};

test('every payQr key has English and Swahili', () => {
  const keys = Object.keys(en).filter(k => k.startsWith('payQr.'));
  expect(keys.length).toBeGreaterThan(20);
  for (const k of keys) expect(Object.keys(messages.sw)).toContain(k);
});

test.describe('payment QR: flag on', () => {
  test.skip(!FLAG_ON, 'flag-on specs');

  test('link one with a QR reader: sent once, then listed by name and last digits only', async ({ page }) => {
    const { calls, sent } = await open(page);
    await page.getByTestId('payment-qr-row-gym_001').click();
    await expect(page.getByTestId('payment-qr-none')).toHaveText(en['payQr.none']);
    await linkWithReader(page);
    await expect(page.getByTestId('payment-qr-notice')).toHaveText(en['payQr.doneChoose']);
    await expect(page.getByTestId('payment-qr-list')).toContainText('IRON TEMPLE GYM, ends in 5678');
    await expect(page.getByTestId('payment-qr-list')).toContainText('by Asha');
    await expect(page.getByTestId('payment-qr-reader')).toHaveValue('');
    expect(sent).toEqual([{ qr: SCANNED }]);
    expect(calls).toEqual(['GET /admin/gyms/gym_001/payment-qrs', 'POST /admin/gyms/gym_001/payment-qrs', 'GET /admin/gyms/gym_001/payment-qrs']);
  });

  test('refusals say what to do next', async ({ page }) => {
    let reply: Reply = { status: 409, json: { error: 'payment_qr_linked_elsewhere', gym: { id: 'g2', name: 'Kinondoni Gym' } } };
    await open(page, { onLink: () => reply });
    await page.getByTestId('payment-qr-row-gym_001').click();
    await linkWithReader(page);
    await expect(page.getByTestId('payment-qr-notice')).toContainText('already linked to Kinondoni Gym');
    for (const code of ['not_payment_qr', 'payment_qr_damaged', 'payment_qr_one_time'] as const) {
      reply = { status: 400, json: { error: code } };
      await linkWithReader(page);
      await expect(page.getByTestId('payment-qr-notice')).toHaveText(en[`payQr.err.${code}`]);
    }
    reply = { status: 500, json: { error: 'boom' } };
    await linkWithReader(page);
    await expect(page.getByTestId('payment-qr-notice')).toHaveText(en['payQr.failed']);
  });

  test('whose QR it is: chosen once, shown first, and changed later to one that is not on the list', async ({ page }) => {
    const { named } = await open(page, { codes: [CODE] });
    await page.getByTestId('payment-qr-row-gym_001').click();
    await page.getByLabel(en['payQr.whose']).selectOption('M-Pesa');
    await expect(page.getByTestId('payment-qr-provider-gpq_1')).toHaveText('M-Pesa');
    await expect(page.getByLabel(en['payQr.whose'])).toHaveCount(0);
    await page.getByTestId('payment-qr-change-gpq_1').click();
    await page.getByLabel(en['payQr.whose']).selectOption('other');
    await page.getByLabel(en['payQr.otherName']).fill('Mkombozi Bank');
    await page.getByRole('button', { name: en['payQr.save'], exact: true }).click();
    await expect(page.getByTestId('payment-qr-provider-gpq_1')).toHaveText('Mkombozi Bank');
    expect(named).toEqual([{ provider: 'M-Pesa' }, { provider: 'Mkombozi Bank' }]);
  });

  test('a QR the server already named is linked without asking', async ({ page }) => {
    await open(page, { onLink: () => ({ json: { code: { ...CODE, provider: 'CRDB Bank' }, already: false } }) });
    await page.getByTestId('payment-qr-row-gym_001').click();
    await linkWithReader(page);
    await expect(page.getByTestId('payment-qr-notice')).toHaveText(en['payQr.done']);
  });

  test('on a phone only the camera is offered, not the hand-held scanner', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, { path: VISIT });
    await page.getByTestId('payment-qr-row-gym_001').click();
    await expect(page.getByTestId('payment-qr-scan')).toBeVisible();
    await expect(page.getByTestId('payment-qr-reader')).toBeHidden();
  });

  test('removing asks first', async ({ page }) => {
    const { calls } = await open(page, { codes: [CODE] });
    await page.getByTestId('payment-qr-row-gym_001').click();
    await page.getByTestId('payment-qr-remove-gpq_1').click();
    expect(calls.filter(c => c.startsWith('DELETE'))).toEqual([]);
    await page.getByTestId('payment-qr-remove-yes').click();
    await expect(page.getByTestId('payment-qr-none')).toBeVisible();
    expect(calls).toContain('DELETE /admin/gyms/gym_001/payment-qrs/gpq_1');
  });

  test('on a visit: the same step sits beside "Record visit"', async ({ page }) => {
    const { sent } = await open(page, { path: VISIT });
    const row = page.getByTestId('kyc-gym-gym_001');
    await expect(row.getByTestId('kyc-site-visit')).toBeVisible();
    await row.getByRole('button', { name: 'Payment QR: Iron Temple' }).click();
    await linkWithReader(page);
    await expect(page.getByTestId('payment-qr-notice')).toHaveText(en['payQr.doneChoose']);
    expect(sent).toEqual([{ qr: SCANNED }]);
  });

  test('on a visit: staff who may not manage gyms do not see it', async ({ page }) => {
    await open(page, { path: VISIT, user: { ...ADMIN, portalUser: true, aclPermissions: ['kyc'] } });
    await expect(page.getByTestId('kyc-site-visit')).toBeVisible();
    await expect(page.getByTestId('payment-qr-row-gym_001')).toHaveCount(0);
  });
});

test.describe('payment QR: flag off', () => {
  test.skip(FLAG_ON, 'flag-off spec');
  test('the gyms row has no Payment QR action and nothing is requested', async ({ page }) => {
    const { calls } = await open(page);
    await expect(page.getByTestId('payment-qr-row-gym_001')).toHaveCount(0);
    expect(calls).toEqual([]);
  });
  test('the site visit has no Payment QR button', async ({ page }) => {
    await open(page, { path: VISIT });
    await expect(page.getByTestId('kyc-site-visit')).toBeVisible();
    await expect(page.getByTestId('payment-qr-row-gym_001')).toHaveCount(0);
  });
});
