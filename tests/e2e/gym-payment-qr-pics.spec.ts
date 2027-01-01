import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { messages } from '../../src/lib/i18n';

// "Payment QR" on the admin gyms page (src/components/gym-payment-qr.tsx): staff link the payment QR a gym already has.
// The API is mocked and every request outside localhost is aborted. Runs with playwright.web-gym.config.ts, flag on and off.
const FLAG_ON = (process.env.WEB_GYM_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
void messages; void linkWithReaderUnused;
function linkWithReaderUnused() { return linkWithReader; }
const GYM = { id: 'gym_001', name: 'Gym ya Mfano', tier: 'standard', location: 'Masaki', perVisitRate: 0, commissionRate: 0, status: 'active', verified: true };
const ADMIN = { id: 'adm_1', userType: 'admin', email: 'one@fitflex.test' };
const CODE = { id: 'gpq_3', merchantName: 'GYM YA MFANO', last4: '4410', provider: null as string | null, linkedAt: '2027-01-02T09:00:00.000Z', linkedBy: 'Asha' };
const TWO = [{ ...CODE, id: 'gpq_1', last4: '5678', provider: 'M-Pesa' }, { ...CODE, id: 'gpq_2', last4: '9021', provider: 'Mixx by Yas' }];
const SCANNED = '000201-made-up-scan';
const VISIT = '/admin/kyc?case=case_1';
type Reply = { status?: number; json: unknown };
// The owner's verification case, where staff record their visit to the gym.
const KYC_CASE = {
  partnerType: 'gym_owner',
  case: { id: 'case_1', partnerType: 'gym_owner', status: 'in_review', tier: 1, round: 1, reviewerId: 'adm_1', userId: 'own_1', legalName: 'Gym ya Mfano', submittedAt: '2027-01-02T08:00:00.000Z' },
  people: [], documents: [], settlementAccounts: [], checks: [], agreements: [], events: [],
  checklist: {
    partnerType: 'gym_owner', tier: 1, missing: [], awaitingReview: ['operational.site_verification'], readyToSubmit: true, complete: false,
    sections: [{ key: 'operational', items: [{ key: 'operational.site_verification', by: 'reviewer', status: 'missing', gymId: 'gym_001', gymName: 'Gym ya Mfano' }] }],
  },
};

async function open(page: Page, { user = ADMIN as Record<string, unknown>, codes = [] as unknown[], onLink = (): Reply => ({ json: { code: CODE, already: false } }), path: at = '/admin/gyms' } = {}) {
  const calls: string[] = []; const sent: unknown[] = []; let list = codes;
  await page.addInitScript(u => { localStorage.setItem('locale', 'sw'); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
  await page.context().route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, route => route.abort());
  const routes: Record<string, unknown> = { 'GET /admin/gyms': [GYM], 'GET /admin/gym-owners': [], 'GET /admin/trainers': [], 'GET /admin/kyc/cases': [], 'GET /admin/kyc/cases/case_1': KYC_CASE };
  await page.context().route(`${API}/**`, async route => {
    const req = route.request(); const path = new URL(req.url()).pathname; const key = `${req.method()} ${path}`;
    if (path.startsWith('/admin/gyms/gym_001/payment-qrs')) {
      calls.push(key);
      if (req.method() === 'GET') return route.fulfill({ json: { codes: list, max: 10 } });
      if (req.method() === 'DELETE') { list = []; return route.fulfill({ json: { ok: true } }); }
      if (req.method() === 'PATCH') { list = [...TWO, { ...CODE, provider: 'CRDB Bank' }]; return route.fulfill({ json: { code: list[2] } }); }
      sent.push(JSON.parse(req.postData() || '{}'));
      const r = onLink();
      if ((r.status ?? 200) === 200) list = [...TWO, CODE];
      return route.fulfill({ status: r.status ?? 200, json: r.json });
    }
    return key in routes ? route.fulfill({ json: routes[key] }) : route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  await page.goto(at);
  await expect(page.getByText('Gym ya Mfano').first()).toBeVisible();
  return { calls, sent };
}
const linkWithReader = async (page: Page) => {
  await page.getByTestId('payment-qr-reader').fill(SCANNED);
  await page.getByTestId('payment-qr-link').click();
};


test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['camera'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve('pics/cam.y4m')}`] } });
const shot = (page: Page, n: string) => page.screenshot({ path: `pics/out/${n}.png` });
test('pictures', async ({ page }) => {
  await open(page, { path: VISIT, codes: TWO });
  const row = page.getByTestId('kyc-gym-gym_001');
  await row.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(1500); await shot(page, '1');
  await row.getByTestId('payment-qr-row-gym_001').click();
  await page.waitForTimeout(800); await shot(page, '2');
  await page.setViewportSize({ width: 1100, height: 844 });
  await page.waitForTimeout(500); await shot(page, '5');
  await linkWithReader(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('payment-qr-whose-gpq_3')).toBeVisible();
  await page.getByTestId('payment-qr-whose-gpq_3').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800); await shot(page, '3');
  await page.getByTestId('payment-qr-whose-gpq_3').selectOption('CRDB Bank');
  await expect(page.getByTestId('payment-qr-provider-gpq_3')).toBeVisible();
  await page.waitForTimeout(800); await shot(page, '4');
});
