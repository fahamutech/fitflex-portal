import { expect, test, Page } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';

type Json = Record<string, unknown>;

const statement = (over: Json = {}) => ({
  id: 'st-1', runId: 'run-1', mode: 'live', gymId: 'gym-1', gymName: 'Mikocheni Fitness',
  periodStartDate: '2026-10-01', periodEndDate: '2026-10-31', memberCycleCount: 2, qualifyingVisitCount: 9, heldVisitCount: 0,
  preliminaryTzs: 120000, networkAdjustmentTzs: -15000, adjustmentsTzs: 0, carryForwardTzs: 0, finalNetTzs: 105000,
  status: 'draft', holdReason: null, submittedBy: null, ...over,
});

const lines = [
  { id: 'ln-1', memberId: 'm-1', member: { publicId: 'FF-1001', displayName: 'Asha M' }, fundingType: 'platform_pass', qualifyingVisitCount: 5, heldVisitCount: 0, bracket: 'weekly', rawPreliminaryTzs: 70000, preliminaryTzs: 70000, monotonicGuardApplied: false, networkAdjustmentTzs: -15000, finalTzs: 55000, rateCardSnapshot: { wholesaleDailyTzs: 12000, wholesaleWeeklyTzs: 70000, wholesaleMonthlyTzs: 200000 } },
  { id: 'ln-2', memberId: 'm-2', member: { publicId: 'FF-1002', displayName: null }, fundingType: 'b2b_benefit', qualifyingVisitCount: 4, heldVisitCount: 0, bracket: 'weekly', rawPreliminaryTzs: 50000, preliminaryTzs: 50000, monotonicGuardApplied: false, networkAdjustmentTzs: 0, finalTzs: 50000, rateCardSnapshot: null },
];
const visits = [
  { id: 'v-1', lineId: 'ln-1', checkinId: 'c-1', businessDate: '2026-10-03', outcome: 'payable', eligibility: 'eligible', allowanceSlot: 1 },
  { id: 'v-2', lineId: 'ln-1', checkinId: 'c-2', businessDate: '2026-10-04', outcome: 'excluded', eligibility: 'duplicate_same_day', allowanceSlot: null },
];

/** A signed-in admin and a small fake settlements API whose state the test can read. */
async function setup(page: Page, user: Json, state: { statement: Json; adjustments: Json[]; calls: Array<{ path: string; body: Json | null }> }) {
  await page.addInitScript((u) => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify(u));
  }, user);
  await page.route(`${API}/**`, async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as Json | null;
      state.calls.push({ path, body });
      if (path.endsWith('/submit')) state.statement = { ...state.statement, status: 'submitted', submittedBy: 'admin-1' };
      if (path.endsWith('/approve')) {
        if (state.statement.submittedBy === user.id) return route.fulfill({ status: 403, json: { error: 'cannot_approve_own_submission' } });
        state.statement = { ...state.statement, status: 'approved' };
      }
      if (path.endsWith('/void-request')) state.statement = { ...state.statement, voidRequestedBy: user.id, voidRequestedAt: '2026-11-02T09:00:00.000Z', voidRequestReason: body?.reason };
      if (path.endsWith('/void-request/cancel')) state.statement = { ...state.statement, voidRequestedBy: null, voidRequestedAt: null, voidRequestReason: null };
      if (path.endsWith('/void')) state.statement = { ...state.statement, status: 'voided', voidReason: state.statement.voidRequestReason, voidedAt: '2026-11-03T09:00:00.000Z' };
      if (path.endsWith('/pay') && String(body?.receiptUrl ?? '').includes('refused')) return route.fulfill({ status: 400, json: { error: 'invalid_receipt_url' } });
      if (path.endsWith('/pay')) state.statement = { ...state.statement, status: 'paid', paidAt: '2026-11-05T09:00:00.000Z', receiptUrl: body?.receiptUrl ?? null };
      if (path.endsWith('/payable')) return  route.fulfill({ status: 409, json: { error: 'not_payable', reason: 'payout_account_not_verified' } });
      if (path.endsWith('/adjustments')) {
        state.adjustments.push({ id: 'adj-1', gymSettlementId: 'st-1', status: 'proposed', createdBy: user.id, ...body });
        return route.fulfill({ status: 201, json: { adjustment: state.adjustments[0] } });
      }
      if (path === '/admin/settlements/runs') return route.fulfill({ status: 201, json: { run: { id: 'run-2', mode: body?.mode, periodStartDate: `${body?.month}-01`, periodEndDate: `${body?.month}-30`, status: 'locked' } } });
      return route.fulfill({ json: { statement: state.statement } });
    }
    if (path === '/admin/settlements/clawbacks') return route.fulfill({ json: { raised: [], pending: [{ gymId: 'gym-2', gymName: 'Kariakoo Gym', memberCycleSettlementId: 'mcs-1', amountTzs: -61638, type: 'clawback', reason: 'Visit on 2026-10-15 voided after settlement' }], skipped: [{ memberCycleSettlementId: 'mcs-2', memberId: 'm-3', reason: 'held_visits' }] } });
    if (path === '/admin/settlements/statements') return route.fulfill({ json: url.searchParams.get('mode') === 'shadow' ? [] : [state.statement] });
    if (path === '/admin/settlements/statements/st-1') return route.fulfill({ json: { statement: state.statement, lines, visits, adjustments: state.adjustments } });
    if (path === '/admin/settlements/runs') {
      return route.fulfill({ json: [{ id: 'run-1', mode: url.searchParams.get('mode'), periodStartDate: '2026-10-01', periodEndDate: '2026-10-31', status: 'locked', lockedAt: '2026-11-01T00:30:00.000Z', configurationSnapshot: { stats: { statements: 1, settledCycles: 2, skippedCycles: 1, totalFinalTzs: 105000 }, exceptions: [{ subscriptionId: 'sub-9', memberId: 'm-9', reason: 'no_approved_payment' }] } }] });
    }
    return route.fulfill({ json: [] });
  });
}

test('admin prepares a statement: adjustment, submit, and cannot approve their own submission', async ({ page }) => {
  const state = { statement: statement(), adjustments: [] as Json[], calls: [] as Array<{ path: string; body: Json | null }> };
  await setup(page, { id: 'admin-1', userType: 'admin', email: 'admin@example.com' }, state);

  await page.goto('/admin/settlements');
  await expect(page.getByTestId('settlement-table')).toContainText('Mikocheni Fitness');
  await expect(page.getByTestId('settlement-table')).toContainText('October 2026');
  await expect(page.getByTestId('settlement-total')).toHaveText('TSh 105,000');

  await page.getByTestId('settlement-row-st-1').click();
  await expect(page).toHaveURL(/statement=st-1/);
  await expect(page.getByTestId('settlement-net')).toHaveText('TSh 105,000');
  await expect(page.getByTestId('settlement-lines')).toContainText('Asha M');
  await expect(page.getByTestId('settlement-lines')).toContainText('Sponsored');

  // The check-ins behind a line, with why one did not count.
  await page.getByTestId('settlement-line-ln-1').click();
  await expect(page.getByText('3 Oct')).toBeVisible();
  await expect(page.getByText('Same gym again that day')).toBeVisible();

  // A clawback is always sent as a negative amount.
  await page.getByTestId('settlement-adjust').click();
  await page.getByTestId('settlement-adjust-type').selectOption('clawback');
  await page.getByTestId('settlement-adjust-amount').fill('3500');
  await page.getByTestId('settlement-adjust-reason').fill('Visit voided after payment');
  await page.getByTestId('settlement-adjust-submit').click();
  await expect(page.getByTestId('settlement-adjustments')).toContainText('Visit voided after payment');
  await expect.poll(() => state.calls.at(-1)).toMatchObject({ path: '/admin/settlements/statements/st-1/adjustments', body: { amountTzs: -3500, type: 'clawback' } });

  // A proposed adjustment blocks submitting, and its proposer cannot apply it.
  await expect(page.getByTestId('settlement-submit')).toBeDisabled();
  await expect(page.getByTestId('settlement-adjustment-apply-adj-1')).toBeDisabled();

  state.adjustments = [];
  await page.reload();
  await page.getByTestId('settlement-submit').click();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Submitted for approval.')).toBeVisible();
  await expect(page.getByTestId('settlement-approve')).toBeDisabled();
});

test('a second admin approves, and a failed payout check is explained', async ({ page }) => {
  const state = { statement: statement({ status: 'submitted', submittedBy: 'admin-1' }), adjustments: [] as Json[], calls: [] as Array<{ path: string; body: Json | null }> };
  await setup(page, { id: 'admin-2', userType: 'admin', email: 'second@example.com' }, state);

  await page.goto('/admin/settlements?statement=st-1');
  await page.getByTestId('settlement-approve').click();
  await page.getByRole('button', { name: 'Approve', exact: true }).last().click();
  await expect(page.getByText('Approved.', { exact: true })).toBeVisible();

  await page.getByTestId('settlement-payable').click();
  await page.getByRole('button', { name: 'Clear for payment', exact: true }).last().click();
  await expect(page.getByText('This gym can’t be paid yet: it has no verified payout account.')).toBeVisible();

  await page.getByTestId('settlement-back').click();
  await expect(page).not.toHaveURL(/statement=/);
  await page.getByTestId('settlement-tab-approved').click();
  await expect(page.getByTestId('settlement-table')).toContainText('Mikocheni Fitness');
});

test('portal staff without settlement scopes can read but not act; runs list shows skipped cycles', async ({ page }) => {
  const state = { statement: statement(), adjustments: [] as Json[], calls: [] as Array<{ path: string; body: Json | null }> };
  await setup(page, { id: 'staff-1', userType: 'admin', portalUser: true, aclPermissions: ['payments'], email: 'staff@example.com' }, state);

  await page.goto('/admin/settlements');
  await expect(page.getByTestId('settlement-run-open')).toHaveCount(0);
  await page.getByRole('button', { name: 'Runs', exact: true }).click();
  await page.getByTestId('settlement-run-run-1').click();
  await expect(page.getByText('No approved payment for the subscription')).toBeVisible();

  await page.getByRole('button', { name: 'Statements', exact: true }).click();
  await page.getByTestId('settlement-row-st-1').click();
  await expect(page.getByTestId('settlement-net')).toBeVisible();
  await expect(page.getByTestId('settlement-actions').getByRole('button')).toHaveCount(0);
});

test('voiding takes two people: one requests with a reason, another confirms; amounts waiting from voided check-ins are shown', async ({ page }) => {
  const state = { statement: statement({ status: 'submitted', submittedBy: 'admin-1' }), adjustments: [] as Json[], calls: [] as Array<{ path: string; body: Json | null }> };
  await setup(page, { id: 'admin-2', userType: 'admin', email: 'second@example.com' }, state);

  await page.goto('/admin/settlements');
  await expect(page.getByTestId('settlement-clawbacks-pending')).toContainText('Kariakoo Gym −TSh 61,638');
  await expect(page.getByText('has a disputed or flagged visit that needs a decision first')).toBeVisible();

  await page.getByTestId('settlement-tab-submitted').click();
  await page.getByTestId('settlement-row-st-1').click();
  await page.getByTestId('settlement-void').click();
  await expect(page.getByTestId('settlement-reason-submit')).toBeDisabled();
  await page.getByTestId('settlement-reason').fill('Gym left the network');
  await page.getByTestId('settlement-reason-submit').click();
  await expect.poll(() => state.calls.at(-1)).toEqual({ path: '/admin/settlements/statements/st-1/void-request', body: { reason: 'Gym left the network' } });

  // Requested, not voided: the requester can't confirm, and approving is off the table.
  await expect(page.getByTestId('settlement-void-requested')).toContainText('Void requested on 2 Nov: Gym left the network. Someone else has to confirm it.');
  await expect(page.getByTestId('settlement-void-confirm')).toBeDisabled();
  await expect(page.getByTestId('settlement-approve')).toHaveCount(0);
  await page.getByTestId('settlement-back').click();
  await expect(page.getByTestId('settlement-table')).toContainText('Void requested');
});

test('a second admin confirms a requested void, or cancels the request', async ({ page }) => {
  const requested = { status: 'submitted', submittedBy: 'admin-1', voidRequestedBy: 'admin-2', voidRequestedAt: '2026-11-02T09:00:00.000Z', voidRequestReason: 'Gym left the network' };
  const state = { statement: statement(requested), adjustments: [] as Json[], calls: [] as Array<{ path: string; body: Json | null }> };
  await setup(page, { id: 'admin-3', userType: 'admin', email: 'third@example.com' }, state);

  // Cancelling puts the statement back in play.
  await page.goto('/admin/settlements?statement=st-1');
  await page.getByTestId('settlement-void-cancel').click();
  await page.getByRole('button', { name: 'Cancel request', exact: true }).click();
  await expect(page.getByText('Void request cancelled.')).toBeVisible();
  await expect(page.getByTestId('settlement-approve')).toBeEnabled();

  // Confirming voids it for good.
  state.statement = statement(requested);
  await page.reload();
  await page.getByTestId('settlement-void-confirm').click();
  await page.getByRole('button', { name: 'Void statement', exact: true }).click();
  expect(state.calls.at(-1)?.path).toBe('/admin/settlements/statements/st-1/void');
  await expect(page.getByText('Voided on 3 Nov: Gym left the network. Nothing is paid on this statement.')).toBeVisible();
  await expect(page.getByTestId('settlement-actions').getByRole('button')).toHaveCount(0);

  await page.getByTestId('settlement-back').click();
  await page.getByTestId('settlement-tab-voided').click();
  await expect(page.getByTestId('settlement-table')).toContainText('Mikocheni Fitness');
});

test('recording a payment only takes an https:// receipt link', async ({ page }) => {
  const state = { statement: statement({ status: 'payable', submittedBy: 'admin-1' }), adjustments: [] as Json[], calls: [] as Array<{ path: string; body: Json | null }> };
  await setup(page, { id: 'admin-2', userType: 'admin', email: 'second@example.com' }, state);

  await page.goto('/admin/settlements?statement=st-1');
  await page.getByTestId('settlement-pay').click();
  await page.getByTestId('settlement-pay-reference').fill('MPESA QX12AB34');
  // Still typing the scheme: no error yet, but nothing can be sent.
  await page.getByTestId('settlement-pay-receipt').fill('https:/');
  await expect(page.getByText('The receipt link must be a full https:// address', { exact: false })).toHaveCount(0);
  await expect(page.getByTestId('settlement-pay-submit')).toBeDisabled();
  for (const bad of ['http://receipts.example.com/r/1', 'https://user:secret@receipts.example.com/r/1', `https://receipts.example.com/${'a'.repeat(1000)}`]) {
    await page.getByTestId('settlement-pay-receipt').fill(bad);
    await expect(page.getByText('The receipt link must be a full https:// address', { exact: false })).toBeVisible();
    await expect(page.getByTestId('settlement-pay-submit')).toBeDisabled();
  }
  // The server's refusal is explained too.
  await page.getByTestId('settlement-pay-receipt').fill('https://receipts.example.com/refused');
  await page.getByTestId('settlement-pay-submit').click();
  await expect(page.getByText('The receipt link must be a full https:// address', { exact: false })).toBeVisible();
  expect(state.calls.filter(c => c.path.endsWith('/pay'))).toHaveLength(1);

  await page.getByTestId('settlement-pay').click();
  await page.getByTestId('settlement-pay-reference').fill('MPESA QX12AB34');
  await page.getByTestId('settlement-pay-receipt').fill('https://receipts.example.com/r/1');
  await page.getByTestId('settlement-pay-submit').click();
  await expect(page.getByText('Payment recorded.')).toBeVisible();
  await expect.poll(() => state.calls.at(-1)).toMatchObject({ path: '/admin/settlements/statements/st-1/pay', body: { paymentReference: 'MPESA QX12AB34', receiptUrl: 'https://receipts.example.com/r/1' } });
});
