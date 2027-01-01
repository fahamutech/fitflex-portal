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

test('settings: the Lipa Namba is saved on its own with a reason, and says whether members see it', async ({ page }) => {
  const runtimeErrors: Error[] = [];
  page.on('pageerror', error => runtimeErrors.push(error));
  await signInAsAdmin(page);
  const puts: unknown[] = [];
  let offered = false;
  let refusal: unknown = null;
  let saved: unknown = { lipaNamba: '5123456', accountName: 'FITFLEX AFRICA', network: 'M-Pesa', qr: null };
  await page.route(`${API}/**`, async route => {
    const req = route.request(); const url = new URL(req.url());
    if (url.pathname === '/payments/options') return route.fulfill({ json: { enabled: false, provider: 'azampay', ...(offered ? { lipaNamba: { number: '5123456' } } : {}) } });
    if (url.pathname === '/admin/settings') {
      if (req.method() === 'PUT') {
        puts.push(req.postDataJSON());
        if (refusal) return route.fulfill({ status: 400, json: refusal });
        saved = req.postDataJSON().manualPayment; offered = true;
      }
      return route.fulfill({ json: { ...BASE_SETTINGS, manualPayment: saved } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto('/admin/settings');
  const card = page.getByTestId('lipa-namba-settings');
  await expect(card.getByTestId('lipa-number')).toHaveValue('5123456');
  await expect(card.getByTestId('lipa-namba-state')).toContainText('Members do not see it');
  await card.getByTestId('lipa-number').fill('M-PESA');
  await card.getByTestId('lipa-save').click();
  await expect(card.getByText('Write the number with digits only, 4 to 20.')).toBeVisible();
  await card.getByTestId('lipa-number').fill('5654321');
  // Money goes here: no reason, nothing sent.
  await card.getByTestId('lipa-save').click();
  await expect(card.getByText('Write the reason.')).toBeVisible();
  expect(puts).toEqual([]);

  // A picture of a QR is read here; the server says whether it is a payment QR.
  const made = '000201010211-made-up-qr';
  await card.getByTestId('lipa-qr-file').setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: await QRCode.toBuffer(made, { width: 400, margin: 4 }) });
  await expect(card.getByTestId('lipa-qr')).toBeVisible();
  await card.getByTestId('lipa-reason').fill('New company number');
  refusal = { error: 'manual_payment_invalid', field: 'qr', reason: 'payment_qr_one_time' };
  await card.getByTestId('lipa-save').click();
  await expect(card.getByTestId('lipa-qr-error')).toContainText('one payment only');
  refusal = null;
  await card.getByTestId('lipa-save').click();
  await expect(card.getByTestId('lipa-namba-notice')).toHaveText('Saved.');
  await expect(card.getByTestId('lipa-namba-state')).toContainText('members see this number');
  const sent = { manualPayment: { lipaNamba: '5654321', accountName: 'FITFLEX AFRICA', network: 'M-Pesa', qr: made }, reason: 'New company number' };
  expect(puts).toEqual([sent, sent]);
  expect(runtimeErrors).toEqual([]);
});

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

test('payments: a pasted SMS is read beside the decision, with a warning when its amount is not the price', async ({ page }) => {
  const posts = await openPayments(page, { proofKind: 'sms', memberReference: 'QGH7XK2L9P' }, { smsText: 'QGH7XK2L9P Imethibitishwa. TSh 50,000.00 imelipwa kwa FITFLEX AFRICA. […].', reference: 'QGH7XK2L9P', amountTzs: 50000, amountMatches: false });
  await expect(page.getByTestId('payment-proof-kind')).toHaveText('SMS');
  await page.getByTitle('Approve').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('payment-proof-sms')).toContainText('Imethibitishwa');
  await expect(dialog.getByTestId('payment-proof-amount')).toContainText('50,000');
  await expect(dialog.getByTestId('approve-reference')).toHaveValue('QGH7XK2L9P');
  await dialog.getByTestId('approve-with-reference').click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([{ status: 'approved', reference: 'QGH7XK2L9P' }]);
});

test('payments: a receipt is shown, and is approved only with the transaction ID staff found', async ({ page }) => {
  const posts = await openPayments(page, { proofKind: 'receipt' }, { kind: 'receipt', hasFile: true, mimeType: 'image/png', fileName: 'receipt.png' });
  await page.getByTitle('Approve').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('payment-proof-image')).toBeVisible();
  await expect(dialog.getByTestId('payment-proof-no-id')).toBeVisible();
  await expect(dialog.getByTestId('member-reference-highlight')).toHaveCount(0);
  await expect(dialog.getByTestId('approve-with-reference')).toBeDisabled();
  await dialog.getByTestId('approve-reference').fill('QGH7XK2L9P');
  await expect(dialog.getByTestId('approve-reference-differs')).toHaveCount(0);
  await dialog.getByTestId('approve-with-reference').click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([{ status: 'approved', reference: 'QGH7XK2L9P' }]);
});

test('every lipa.* key has English and Swahili', () => {
  const keys = Object.keys(messages.en).filter(k => k.startsWith('lipa.'));
  expect(keys.length).toBeGreaterThan(40);
  for (const k of keys) expect(Object.keys(messages.sw)).toContain(k);
});

test("payments: the member's transaction ID is shown and prefilled when approving", async ({ page }) => {
  const runtimeErrors: Error[] = [];
  page.on('pageerror', error => runtimeErrors.push(error));
  await signInAsAdmin(page);

  const posts: { id: string; body: unknown }[] = [];
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/admin/payment-requests') {
      return route.fulfill({
        json: [
          {
            id: 'pay-manual', memberId: 'member-1', subscriptionId: 'sub-1', tier: 'pro', amountTzs: 60000,
            status: 'pending', provider: 'admin_approved', reference: null, memberReference: 'QGH7XK2L9P', payerPhone: '+255754000111', note: null,
            requestedAt: '2026-10-19T08:00:00.000Z', decidedAt: null,
            member: { displayName: 'Manual Payer', phone: '+255712345678' }, subscription: { type: 'platform_pass', tier: 'pro', status: 'payment_pending' },
          },
          {
            id: 'pay-plain', memberId: 'member-2', subscriptionId: 'sub-2', tier: 'basic', amountTzs: 30000,
            status: 'pending', provider: 'admin_approved', reference: null, memberReference: null, note: null,
            requestedAt: '2026-10-19T07:00:00.000Z', decidedAt: null,
            member: { displayName: 'Plain Payer' }, subscription: { type: 'platform_pass', tier: 'basic', status: 'payment_pending' },
          },
        ],
      });
    }
    const m = /^\/admin\/payment-requests\/([^/]+)$/.exec(url.pathname);
    if (m && req.method() === 'POST') {
      posts.push({ id: m[1], body: req.postDataJSON() });
      return route.fulfill({ json: { id: m[1], status: 'approved' } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto('/admin/payments');
  // One Transaction ID column: the member's ID shows there until a reference is recorded.
  await expect(page.getByRole('columnheader', { name: 'Transaction ID' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: "Member's transaction ID" })).toHaveCount(0);
  await expect(page.getByTestId('member-reference')).toHaveText('QGH7XK2L9P');
  await expect(page.getByTestId('payer-phone')).toHaveText('Paid from: +255754000111');

  // The row with a member ID opens the transaction-ID dialog.
  await page.getByRole('row', { name: /Manual Payer/ }).getByTitle('Approve').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('member-reference-highlight')).toContainText('QGH7XK2L9P');
  await expect(dialog.getByTestId('payer-phone-highlight')).toContainText('+255754000111');
  await expect(dialog.getByTestId('registered-phone')).toHaveText('+255712345678');
  await expect(dialog.getByTestId('payer-phone-differs')).toContainText('That is allowed');
  const ref = dialog.getByTestId('approve-reference');
  await expect(ref).toHaveValue('QGH7XK2L9P');
  await expect(dialog.getByTestId('approve-reference-differs')).toHaveCount(0);
  await ref.fill('OTHER123');
  await expect(dialog.getByTestId('approve-reference-differs')).toBeVisible();
  await ref.fill('qgh7xk2l9p');
  await expect(dialog.getByTestId('approve-reference-differs')).toHaveCount(0);
  await ref.fill('QGH7XK2L9P');
  await dialog.getByTestId('approve-with-reference').click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([{ id: 'pay-manual', body: { status: 'approved', reference: 'QGH7XK2L9P' } }]);

  // A row without a member ID keeps the plain confirmation, and sends no reference.
  await page.getByRole('row', { name: /Plain Payer/ }).getByTitle('Approve').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toEqual({ id: 'pay-plain', body: { status: 'approved' } });
  expect(runtimeErrors).toEqual([]);
});

test('payments: same paying number shows no warning, and a reused transaction ID (409) is explained', async ({ page }) => {
  const runtimeErrors: Error[] = [];
  page.on('pageerror', error => runtimeErrors.push(error));
  await signInAsAdmin(page);

  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/admin/payment-requests') {
      return route.fulfill({
        json: [{
          id: 'pay-dup', memberId: 'member-1', subscriptionId: 'sub-1', tier: 'pro', amountTzs: 60000,
          status: 'pending', provider: 'admin_approved', reference: null, memberReference: 'QGH7XK2L9P', payerPhone: '+255754000111', note: null,
          requestedAt: '2026-10-19T08:00:00.000Z', decidedAt: null,
          member: { displayName: 'Same Number', phone: '0754 000 111' }, subscription: { type: 'platform_pass', tier: 'pro', status: 'payment_pending' },
        }],
      });
    }
    if (url.pathname === '/admin/payment-requests/pay-dup' && req.method() === 'POST') {
      return route.fulfill({ status: 409, json: { error: 'reference_already_used' } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto('/admin/payments');
  await page.getByRole('row', { name: /Same Number/ }).getByTitle('Approve').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('registered-phone')).toHaveText('0754 000 111');
  await expect(dialog.getByTestId('payer-phone-differs')).toHaveCount(0);
  await dialog.getByTestId('approve-with-reference').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('This transaction ID is already recorded on another pending or approved payment')).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test('payments, two admins on (A1 + A3): a verified row is approved with the verified reference, which stays locked', async ({ page }) => {
  const runtimeErrors: Error[] = [];
  page.on('pageerror', error => runtimeErrors.push(error));
  await signInAsAdmin(page);
  const posts: { id: string; body: unknown }[] = [];

  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/admin/payment-requests') {
      return route.fulfill({
        json: [{
          id: 'pay-verified', memberId: 'member-1', subscriptionId: 'sub-1', tier: 'pro', amountTzs: 60000,
          status: 'pending', provider: 'admin_approved', reference: 'QGH7XK2L9P', memberReference: 'QGH7XK2L9P', payerPhone: '+255754000111', note: null,
          requestedAt: '2026-10-19T08:00:00.000Z', decidedAt: null,
          secondApproverRequired: true, approvalStage: 'awaiting_approval', verifiedBy: 'admin-2', verifiedAt: '2026-10-19T08:30:00.000Z',
          approveNotBy: 'admin-2', confirmChangeNotBy: null,
          member: { displayName: 'Verified Payer', phone: '0754 000 111' }, subscription: { type: 'platform_pass', tier: 'pro', status: 'payment_pending' },
        }],
      });
    }
    if (url.pathname === '/admin/payment-requests/pay-verified' && req.method() === 'POST') {
      posts.push({ id: 'pay-verified', body: req.postDataJSON() });
      return route.fulfill({ json: { id: 'pay-verified', status: 'approved' } });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto('/admin/payments');
  await page.getByRole('row', { name: /Verified Payer/ }).getByTitle('Approve').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('member-reference-highlight')).toContainText('QGH7XK2L9P');
  const ref = dialog.getByTestId('approve-reference');
  await expect(ref).toHaveValue('QGH7XK2L9P');
  await expect(ref).toBeDisabled();
  await expect(dialog.getByText('The transaction ID is locked once a payment is verified or decided.')).toBeVisible();
  await dialog.getByTestId('approve-with-reference').click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([{ id: 'pay-verified', body: { status: 'approved', reference: 'QGH7XK2L9P' } }]);
  expect(runtimeErrors).toEqual([]);
});
