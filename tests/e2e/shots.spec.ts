import { expect, test, Page } from '@playwright/test';
import QRCode from 'qrcode';
import { messages } from '../../src/lib/i18n';

// The transaction ID a member typed on an older payment request (slice A3, functions#188) is still shown to staff.
// Until AzamPay is live members pay the Lipa Namba by hand again and send an SMS, a receipt or the ID (owner's decision,
// 2027-01-01; server flag LIPA_NAMBA_PAYMENTS): the settings card and what staff see of it. Everything here is made up.
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';

const BASE_SETTINGS = {
  id: 'platform',
  subscriptionTiers: [],
  payoutBands: [],
  paymentPeriodDays: 14,
  payoutModel: 'commission',
  currency: 'TZS',
  updatedAt: '2026-10-19T08:00:00.000Z',
};

async function signInAsAdmin(page: Page, locale: 'en' | 'sw' = 'en') {
  await page.addInitScript((l) => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
    localStorage.setItem('locale', l);
  }, locale);
}

const PROOF_ROW = {
  id: 'pay-proof', memberId: 'member-1', subscriptionId: 'sub-1', tier: 'pro', amountTzs: 60000,
  status: 'pending', provider: 'admin_approved', reference: null, memberReference: null, payerPhone: null, note: null,
  requestedAt: '2027-01-01T08:00:00.000Z', decidedAt: null, proofAt: '2027-01-01T08:10:00.000Z',
  member: { displayName: 'Asha Made-up' }, subscription: { type: 'platform_pass', tier: 'pro', status: 'payment_pending' },
};
const PROOF = { kind: 'sms', smsText: null, reference: null, amountTzs: null, expectedTzs: 60000, amountMatches: null, hasFile: false, mimeType: null, fileName: null, submittedAt: '2027-01-01T08:10:00.000Z' };
async function openPayments(page: Page, row: Record<string, unknown>, proof: Record<string, unknown>, locale: 'en' | 'sw' = 'en') {
  await signInAsAdmin(page, locale);
  const posts: unknown[] = [];
  await page.route(`${API}/**`, async route => {
    const req = route.request(); const { pathname } = new URL(req.url());
    if (pathname === '/admin/payment-requests') return route.fulfill({ json: [{ ...PROOF_ROW, ...row }] });
    if (pathname === '/admin/payment-requests/pay-proof/proof') return route.fulfill({ json: { proof: { ...PROOF, ...proof } } });
    if (pathname === '/admin/payment-requests/pay-proof/proof/file') return route.fulfill({ contentType: 'image/png', body: await QRCode.toBuffer('made-up receipt', { width: 200 }) });
    if (req.method() === 'POST') { posts.push(req.postDataJSON()); return route.fulfill({ json: { id: 'pay-proof', status: 'approved' } }); }
    return route.fulfill({ json: [] });
  });
  await page.goto('/admin/payments');
  return posts;
}


test('pictures', async ({ page }, info) => {
  await page.setViewportSize({ width: 1100, height: 1000 });
  await signInAsAdmin(page, 'sw');
  const qr = 'QR ya mfano, si ya malipo';
  await page.route(`${API}/**`, async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/payments/options') return route.fulfill({ json: { enabled: false, provider: 'azampay' } });
    if (pathname === '/admin/settings') return route.fulfill({ json: { ...BASE_SETTINGS, manualPayment: { lipaNamba: '5123456', accountName: 'FITFLEX (MFANO)', network: 'M-Pesa', qr } } });
    return route.fulfill({ json: [] });
  });
  await page.goto('/admin/settings');
  const card = page.getByTestId('lipa-namba-settings');
  await expect(card.getByTestId('lipa-qr')).toBeVisible();
  await page.waitForTimeout(800);
  await card.screenshot({ path: info.outputPath('settings.png') });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openPayments(page, { proofKind: 'sms', memberReference: 'QGH7XK2L9P' }, { smsText: 'QGH7XK2L9P Imethibitishwa. TSh 50,000.00 imelipwa kwa FITFLEX (MFANO) tarehe 2/1/27. […]', reference: 'QGH7XK2L9P', amountTzs: 50000, amountMatches: false }, 'sw');
  await 
  await page.getByTitle(messages.sw['payments.approve' as keyof typeof messages.sw]).first().click();
  await expect(page.getByTestId('payment-proof-sms')).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('approve-sms.png') });
  throw new Error('pictures taken; fails on purpose so that they are uploaded');
});
