import { expect, test } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';

// Each session on a trainer statement says why it is paid. A session the trainer
// marked as a no-show used to read "Took place (not cancelled)".
test('trainer statement: each session shows its own reason for being paid, in both languages', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
  const statement = {
    id: 'ts-1', periodStartDate: '2026-10-05', periodEndDate: '2026-10-11', commissionTzs: 9000, finalNetTzs: 51000, status: 'draft',
    submittedBy: null, holdReason: null, rejectReason: null, voidReason: null, paymentReference: null, paidAt: null, destinationSnapshot: null,
    trainer: { id: 'trn-1', displayName: 'Asha Mushi', userId: 'usr-1' }, sessionCount: 3, listTzs: 60000,
  };
  const line = (id: string, basis: string, slot: string) => ({
    id, bookingId: `tbk-${id}`, date: '2026-10-07', slot, basis, memberName: 'Juma Ali', listPriceTzs: 20000, memberPaidTzs: 18000, commissionTzs: 3000, payoutTzs: 17000, voided: false,
  });
  const lines = [line('l1', 'completed', '08:00'), line('l2', 'no_show', '10:00'), line('l3', 'took_place', '12:00')];
  await page.route(`${API}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/admin/trainer-settlements') return route.fulfill({ json: { statements: [statement] } });
    if (path === '/admin/trainer-settlements/ts-1') return route.fulfill({ json: { statement, lines, payout: { ok: true, destination: null } } });
    return route.fulfill({ json: [] });
  });

  await page.goto('/admin/trainer-settlements?statement=ts-1');
  const rows = page.locator('main table tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Marked completed');
  await expect(rows.nth(1)).toContainText("Didn't attend");
  await expect(rows.nth(1)).not.toContainText('Took place');
  await expect(rows.nth(2)).toContainText('Took place (not cancelled)');

  await page.locator('select').first().selectOption('sw');
  await expect(rows.nth(1)).toContainText('Hakuhudhuria');
  await expect(rows.nth(2)).toContainText('Kilifanyika (hakikughairiwa)');
});
