import { expect, test, type Page } from '@playwright/test';

// Phase 2B S4: read-only detail panels on Payments and Refunds, and search and paging on Held payments.
// The panels add nothing to what an admin can do: every action stays on the row with its own dialog,
// and opening a panel makes no request that changes anything.

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const admin = { id: 'admin-1', userType: 'admin', email: 'admin@example.com' };

const payments = [
  { id: 'pay-1', memberId: 'm-1', member: { displayName: 'Sample member A', phone: '+255700000001' }, subscriptionId: 'sub-1', tier: 'pro', amountTzs: 120000, status: 'pending', provider: 'manual',
    reference: 'TX12345', note: null, requestedAt: '2026-11-20T08:00:00.000Z', decidedAt: null,
    secondApproverRequired: true, verifiedBy: 'admin-2', verifiedByName: 'Second Admin', verifiedAt: '2026-11-20T09:00:00.000Z', approvalStage: 'awaiting_second_approval' },
  { id: 'pay-2', memberId: 'm-2', member: { displayName: 'Sample member B' }, subscriptionId: 'sub-2', tier: 'standard', amountTzs: 60000, status: 'approved', provider: 'manual',
    reference: 'TX99999', note: 'Paid at the desk', requestedAt: '2026-11-19T08:00:00.000Z', decidedAt: '2026-11-19T10:00:00.000Z', decidedBy: 'admin-2', decidedByName: 'Second Admin' },
];
const refunds = [
  { id: 'ref-1', memberId: 'm-1', member: { id: 'm-1', displayName: 'Sample member A', phone: null, email: null }, kind: 'subscription', subscriptionId: 'sub-1', bookingId: null, orderId: null,
    paymentRequestId: 'pay-1', amountTzs: 60000, currency: 'TZS', reasonCode: 'payment_error', note: 'Charged twice', status: 'paid', requestedBy: 'admin-1', requestedRole: 'admin',
    decidedBy: 'admin-2', decidedAt: '2026-11-21T10:00:00.000Z', decisionNote: null, paidAt: '2026-11-22T10:00:00.000Z', paymentReference: 'RF777', paidTo: 'M-Pesa 0700', createdAt: '2026-11-21T08:00:00.000Z' },
];
const held = Array.from({ length: 30 }, (_, i) => ({
  paymentRequestId: `pr-${i}`, transactionId: `HELD${String(i).padStart(3, '0')}`, amountTzs: 60000, memberId: `member-${i}`, reason: 'reference_already_used',
  at: '2026-11-20T08:00:00.000Z', refundId: null, requestStatus: 'approved', productType: null, refundStatus: null, refundable: false, notRefundableReason: 'request_not_closed', amountReceivedKnown: true,
}));

async function setup(page: Page) {
  const writes: string[] = [];
  await page.addInitScript((u) => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify(u));
  }, admin);
  await page.route(`${API}/**`, route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') { writes.push(`${req.method()} ${path}`); return route.fulfill({ json: {} }); }
    if (path === '/admin/payment-requests') return route.fulfill({ json: payments });
    if (path === '/admin/refunds') return route.fulfill({ json: { refunds } });
    if (path === '/admin/payments/held') return route.fulfill({ json: { items: held } });
    if (path === '/me/personas' || path === '/me/invitations') return route.fulfill({ status: 404, json: { error: 'not_found' } });
    return route.fulfill({ json: [] });
  });
  return writes;
}

test.describe('payments detail panel', () => {
  test('the member name opens a read-only panel with the facts and what has happened', async ({ page }) => {
    const writes = await setup(page);
    await page.goto('/admin/payments');
    const opener = page.getByRole('button', { name: 'Sample member A' });
    await opener.click();

    const panel = page.getByTestId('payment-detail-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Sample member A' })).toBeFocused();
    await expect(panel).toContainText('TSh 120,000');
    await expect(panel).toContainText('TX12345');
    await expect(panel).toContainText('pay-1');
    await expect(panel.getByTestId('payment-detail-steps')).toContainText('Requested');
    await expect(panel.getByTestId('payment-detail-steps')).toContainText('Second Admin');
    // Nothing the table does not show: no phone number.
    await expect(panel).not.toContainText('+255700000001');

    // Reading only: the one button is Close; the row keeps its actions.
    await expect(panel.getByRole('button')).toHaveCount(1);
    await expect(panel).toContainText('use the buttons on its row');

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(page.getByTestId('payment-approve').first()).toBeVisible();
    expect(writes).toEqual([]);
  });

  test('a decided payment shows who approved it; the row actions still work with the panel closed', async ({ page }) => {
    await setup(page);
    await page.goto('/admin/payments');
    await page.getByRole('button', { name: 'Approved', exact: true }).click();
    await page.getByRole('button', { name: 'Sample member B' }).click();
    const panel = page.getByTestId('payment-detail-panel');
    await expect(panel).toContainText('Paid at the desk');
    await expect(panel.getByTestId('payment-detail-steps')).toContainText('Second Admin');
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toHaveCount(0);

    await page.getByTestId('payment-edit').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('phone: the panel fills the width and does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setup(page);
    await page.goto('/admin/payments');
    await page.getByRole('button', { name: 'Sample member A' }).click();
    const panel = page.getByTestId('payment-detail-panel');
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(388);
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test('refunds: the name opens a read-only panel with raised, decided and paid', async ({ page }) => {
  const writes = await setup(page);
  await page.goto('/admin/refunds');
  await page.getByTestId('refund-filter-all').click();
  await page.getByRole('button', { name: 'Sample member A' }).click();
  const panel = page.getByTestId('refund-detail-panel');
  await expect(panel).toContainText('TSh 60,000');
  await expect(panel).toContainText('RF777');
  await expect(panel).toContainText('Charged twice');
  const steps = panel.getByTestId('refund-detail-steps');
  await expect(steps).toContainText('Raised');
  await expect(steps).toContainText('Decided');
  await expect(steps).toContainText('Paid');
  await expect(panel.getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  expect(writes).toEqual([]);
});

test.describe('held payments search and paging', () => {
  test('25 rows a page; search narrows by transaction or member ID and says when nothing matches', async ({ page }) => {
    await setup(page);
    await page.goto('/admin/payments-held');
    const rows = page.getByTestId('held-table').locator('tbody tr');
    await expect(rows).toHaveCount(25);
    await expect(page.getByTestId('held-pager')).toContainText('1–25 of 30');

    await page.getByTestId('held-pager').getByRole('button', { name: 'Next page' }).click();
    await expect(rows).toHaveCount(5);
    await expect(page.getByTestId('held-pager')).toContainText('26–30 of 30');

    await page.getByTestId('held-search').fill('held007');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('held-row-HELD007')).toBeVisible();
    await expect(page.getByTestId('held-pager')).toHaveCount(0);

    await page.getByTestId('held-search').fill('member-12');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('held-search').fill('zzz');
    await expect(page.getByTestId('held-no-match')).toContainText('No held payments match your search.');
  });
});
