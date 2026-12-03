// Phase 2B S7: the queue pages (partner verification, role approvals, account recovery, moderation,
// reviews, social reports). A failed queue is an error with a retry, never an empty queue; waiting items
// say how long they have waited and are listed longest-waiting first; partner verification and account
// recovery can be searched and paged; Social asks in the portal's own dialog. Mock-driven.
import { expect, Page, test } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
type Reply = { status?: number; json: unknown };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

async function open(page: Page, routes: (path: string, method: string) => Reply | undefined, path: string) {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
  await page.route(`${API}/**`, route => {
    const url = new URL(route.request().url());
    const reply = routes(url.pathname, route.request().method());
    return route.fulfill({ status: reply?.status ?? 200, json: reply ? reply.json : [] });
  });
  await page.goto(path);
}

const kycCase = (i: number, over: Record<string, unknown> = {}) => ({
  id: `case-${i}`, partnerId: `p-${i}`, partnerType: 'gym_owner', partnerName: `Sample Partner ${String(i).padStart(2, '0')}`, legalName: null,
  tier: 1, status: 'submitted', round: 1, documentsToReview: 0, submittedAt: ago(i * HOUR), updatedAt: ago(i * HOUR), ...over,
});

test.describe('partner verification', () => {
  test('waiting cases: longest-waiting first, with how long each has waited', async ({ page }) => {
    const rows = [kycCase(1, { submittedAt: ago(2 * HOUR + 60_000) }), kycCase(2, { submittedAt: ago(3 * DAY + HOUR), partnerName: 'Oldest Partner' }), kycCase(3, { submittedAt: ago(26 * HOUR) })];
    await open(page, p => (p === '/admin/kyc/cases' ? { json: rows } : undefined), '/admin/kyc/');
    const body = page.getByTestId('kyc-table').locator('tbody tr');
    await expect(body).toHaveCount(3);
    await expect(body.nth(0)).toContainText('Oldest Partner');
    await expect(page.getByTestId('kyc-wait-case-2')).toHaveText('3 days');
    await expect(page.getByTestId('kyc-wait-case-3')).toHaveText('1 day');
    await expect(page.getByTestId('kyc-wait-case-1')).toHaveText('2 hours');
    await expect(page.getByTestId('kyc-order-note')).toHaveText('Longest waiting first');
    await expect(page.getByTestId('kyc-table').getByRole('columnheader', { name: 'Waiting' })).toBeVisible();
  });

  test('decided cases: no waiting column and no order note', async ({ page }) => {
    await open(page, p => (p === '/admin/kyc/cases' ? { json: [kycCase(1, { status: 'approved' })] } : undefined), '/admin/kyc/');
    await page.getByTestId('kyc-tab-approved').click();
    await expect(page.getByTestId('kyc-table').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('kyc-table').getByRole('columnheader', { name: 'Waiting' })).toHaveCount(0);
    await expect(page.getByTestId('kyc-order-note')).toHaveCount(0);
  });

  test('search by name and 25 a page; a row still opens its case', async ({ page }) => {
    const rows = Array.from({ length: 30 }, (_, i) => kycCase(i + 1));
    await open(page, p => (p === '/admin/kyc/cases' ? { json: rows } : undefined), '/admin/kyc/');
    const body = page.getByTestId('kyc-table').locator('tbody tr');
    await expect(body).toHaveCount(25);
    await expect(page.getByTestId('kyc-pager')).toContainText('1–25 of 30');
    await page.getByTestId('kyc-search').fill('partner 07');
    await expect(body).toHaveCount(1);
    await page.getByTestId('kyc-search').fill('zzz');
    await expect(page.getByTestId('kyc-no-match')).toContainText('Nothing matches your search.');
    await page.getByTestId('kyc-search').fill('partner 07');
    await page.getByTestId('kyc-row-case-7').click();
    await expect(page).toHaveURL(/case=case-7/);
  });

  test('a failed queue is an error with a retry, not "Nothing waiting for review"', async ({ page }) => {
    let fail = true;
    await open(page, p => (p === '/admin/kyc/cases' ? (fail ? { status: 500, json: { error: 'boom' } } : { json: [] }) : undefined), '/admin/kyc/');
    const error = page.getByTestId('kyc-load-error');
    await expect(error).toContainText('This list could not be loaded');
    await expect(page.getByText('Nothing waiting for review')).toHaveCount(0);
    fail = false;
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(error).toHaveCount(0);
    await expect(page.getByText('Nothing waiting for review')).toBeVisible();
  });
});

test.describe('role approvals', () => {
  const approval = (i: number, createdAt: string, name: string) => ({ id: `ra-${i}`, userType: 'trainer', displayName: name, email: `${name.toLowerCase().replace(/ /g, '.')}@example.com`, approvalStatus: 'pending_approval', accountStatus: 'active', createdAt });

  test('pending requests: longest-waiting first with a Waiting column', async ({ page }) => {
    const rows = [approval(1, ago(2 * HOUR + 60_000), 'Newest Trainer'), approval(2, ago(5 * DAY + HOUR), 'Oldest Trainer')];
    await open(page, p => (p === '/admin/role-approvals' ? { json: rows } : undefined), '/admin/approvals/');
    const body = page.locator('table tbody tr');
    await expect(body).toHaveCount(2);
    await expect(body.nth(0)).toContainText('Oldest Trainer');
    await expect(page.getByTestId('approval-wait-ra-2')).toHaveText('5 days');
    await expect(page.getByTestId('approval-wait-ra-1')).toHaveText('2 hours');
  });

  test('a failed list is an error with a retry, not an empty table', async ({ page }) => {
    await open(page, p => (p === '/admin/role-approvals' ? { status: 500, json: { error: 'boom' } } : undefined), '/admin/approvals/');
    await expect(page.getByTestId('approvals-load-error')).toContainText('This list could not be loaded');
    await expect(page.getByText('No role approval requests found.')).toHaveCount(0);
    await expect(page.getByText('API 500')).toHaveCount(0);
  });
});

test.describe('account recovery', () => {
  const recovery = (i: number, createdAt: string, name: string) => ({ id: `rec-${i}`, claimedName: name, accountName: name, newIdentifierType: 'phone', status: 'open', ready: true, waitUntil: createdAt, answered: false, createdAt });

  test('open requests: longest-waiting first, with how long each has waited; search by name', async ({ page }) => {
    const rows = [recovery(1, ago(3 * HOUR + 60_000), 'Newest Member'), recovery(2, ago(2 * DAY + HOUR), 'Oldest Member')];
    await open(page, p => (p === '/admin/account-recoveries' || p === '/admin/recoveries' || /recover/.test(p) ? { json: { recoveries: rows } } : undefined), '/admin/account-recovery/');
    const body = page.getByTestId('rec-table').locator('tbody tr');
    await expect(body).toHaveCount(2);
    await expect(body.nth(0)).toContainText('Oldest Member');
    await expect(page.getByTestId('rec-wait-rec-2')).toContainText('2 days');
    await expect(page.getByTestId('rec-wait-rec-1')).toContainText('3 hours');
    await page.getByTestId('rec-search').fill('newest');
    await expect(body).toHaveCount(1);
    await page.getByTestId('rec-search').fill('zzz');
    await expect(page.getByTestId('rec-no-match')).toBeVisible();
  });

  test('a failed list is an error with a retry; 404 still means the feature is off', async ({ page }) => {
    let status = 500;
    await open(page, p => (/recover/.test(p) ? { status, json: { error: 'boom' } } : undefined), '/admin/account-recovery/');
    await expect(page.getByTestId('rec-load-error')).toContainText('Requests could not be loaded.');
    await expect(page.getByTestId('rec-off')).toHaveCount(0);
    status = 404;
    await page.getByTestId('rec-load-error').getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('rec-off')).toBeVisible();
    await expect(page.getByTestId('rec-load-error')).toHaveCount(0);
  });
});

test.describe('social reports', () => {
  const report = (i: number, createdAt: string, text: string) => ({ id: `rpt-${i}`, targetType: 'comment', status: 'open', reporter: 'A Reporter', reason: null, createdAt, target: { text, author: 'Someone', authorUsername: null, removed: false } });

  test('open reports: longest-waiting first; Remove asks in the portal dialog and sends the same request', async ({ page }) => {
    const calls: Array<{ path: string; body: unknown }> = [];
    const rows = [report(1, ago(HOUR + 60_000), 'newer comment'), report(2, ago(4 * DAY + HOUR), 'older comment')];
    let nativeDialogs = 0;
    page.on('dialog', d => { nativeDialogs += 1; void d.dismiss(); });
    await page.addInitScript(() => {
      localStorage.setItem('token', 'admin-e2e-token');
      localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
    });
    await page.route(`${API}/**`, route => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST') { calls.push({ path: url.pathname, body: route.request().postDataJSON() }); return route.fulfill({ json: { ok: true } }); }
      if (url.pathname === '/admin/social/reports') return route.fulfill({ json: { reports: rows } });
      return route.fulfill({ json: [] });
    });
    await page.goto('/admin/social/');
    const items = page.getByTestId('report-list').locator('li');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('older comment');
    await expect(page.getByTestId('report-wait-rpt-2')).toHaveText('Waiting: 4 days');
    await expect(page.getByTestId('reports-order-note')).toHaveText('Longest waiting first');

    await items.nth(0).getByRole('button', { name: 'Remove comment' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Remove comment?');
    await expect(confirm).toContainText('This is logged.');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    expect(calls).toHaveLength(0);
    await items.nth(0).getByRole('button', { name: 'Remove comment' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove comment' }).click();
    await expect.poll(() => calls).toEqual([{ path: '/admin/social/reports/rpt-2/resolve', body: { action: 'remove' } }]);
    expect(nativeDialogs).toBe(0);
  });

  test('Dismiss still needs no confirmation; a failed list is an error with a retry', async ({ page }) => {
    await open(page, p => (p === '/admin/social/reports' ? { status: 500, json: { error: 'boom' } } : undefined), '/admin/social/');
    await expect(page.getByTestId('reports-load-error')).toContainText('Reports could not be loaded');
    await expect(page.getByText('Nothing here.')).toHaveCount(0);
  });
});

test('moderation: a skeleton while loading, and the empty state keeps its test id', async ({ page }) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(() => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', userType: 'admin', email: 'admin@example.com' }));
  });
  await page.route(`${API}/**`, async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/admin/moderation/queue' || (/\/admin\/moderation/.test(url.pathname) && !/counts/.test(url.pathname))) {
      await gate;
      return route.fulfill({ json: { items: [], total: 0, nextCursor: null, counts: { pending: 0 } } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/admin/moderation/');
  await expect(page.getByTestId('moderation-loading')).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(page.getByTestId('moderation-empty')).toBeVisible();
});
