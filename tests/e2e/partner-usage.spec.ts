// Commercial Management Centre → Revenue → Usage (P4c Usage Management Centre) and Revenue → Reconciliation → paid, not applied.
// A REAL local backend with PARTNER_USAGE and PARTNER_USAGE_SYNTHETIC on, an isolated test database and TEST accounts (see
// playwright.partner-commercial.config.ts). Every meter, event and figure below is TEST data. Nothing is charged for real,
// topped up, refunded or blocked at any point.
// The run: the registry shows the seeded meters, none billable → a meter is created and a version drafted by one person
// and published only after another approves → synthetic test events appear in the ledger → a dispute is raised and listed →
// the rating preview writes nothing → reconciliation runs → a read-only person sees no actions → the screen works at phone width.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, Page } from '@playwright/test';

const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
type Session = { token: string; user: Record<string, unknown> };
type Who = 'uat_maker' | 'uat_checker' | 'uat_billing' | 'uat_fin_reader';
const sessions: Record<string, Session> = flagOn && process.env.PC_SESSIONS ? JSON.parse(readFileSync(process.env.PC_SESSIONS, 'utf8')) : {};
const SHOTS = process.env.PC_SHOTS || '';
const API = process.env.FITFLEX_API_URL || 'http://localhost:4340';
const run = Math.random().toString(36).slice(2, 7);
const KEY = `e2e.reports.${run}`;
const NAME = `E2E Premium reports ${run}`;
const state: { meterId?: string; accountId?: string; eventIds: string[] } = { eventIds: [] };

async function api<T = Record<string, unknown>>(who: Who, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions[who].token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(out)}`);
  return out as T;
}
async function open(page: Page, who: Who) {
  const s = sessions[who];
  await page.addInitScript(([token, user]) => {
    localStorage.setItem('token', token as string);
    localStorage.setItem('user', JSON.stringify(user));
  }, [s.token, s.user] as const);
  await page.goto('/admin/commercial#revenue');
  await expect(page.getByTestId('rev-test-banner')).toBeVisible();
  await page.locator('#rev-tab-usage').click();
  await expect(page.getByTestId('usg-note')).toContainText('never blocks an operation');
}
const section = async (page: Page, key: string) => { await page.locator(`#usg-tab-${key}`).click(); };
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForLoadState('networkidle');
  // The console scrolls inside its own panel, so a full-page capture shows only the top: use a tall viewport
  // and bring the usage section to the top (same approach as the add-on screenshots).
  const size = page.viewportSize();
  if (size && size.width >= 1000) await page.setViewportSize({ width: 1280, height: 2000 });
  await page.getByTestId('usg-note').first().evaluate(el => el.scrollIntoView({ block: 'start' })).catch(() => undefined);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  if (size && size.width >= 1000) await page.setViewportSize(size);
}

test.describe('Usage, real backend, TEST records only', () => {
  test.skip(!flagOn, 'flag-on run only');
  test.describe.configure({ mode: 'serial' });

  test('the registry shows the seeded meters; none is billable and blocking is off', async ({ page }) => {
    await open(page, 'uat_maker');
    await expect(page.getByTestId('usg-overview')).toContainText('Usage blocking');
    await expect(page.getByTestId('usg-figures')).toContainText('Verified consumption');
    await expect(page.getByTestId('usg-fig-collected')).toBeVisible();
    await shot(page, 'usage-overview');
    await section(page, 'meters');
    const table = page.getByTestId('usg-meters');
    await expect(table).toContainText('comms.sms');
    await expect(table).toContainText('Counted when the provider accepts it');
    await expect(table.locator('tbody').getByText('Billable', { exact: true })).toHaveCount(0);
    await shot(page, 'usage-meters');
  });

  test('a meter is created and drafted by one person; its version is in force only after another approves', async ({ page }) => {
    await open(page, 'uat_maker');
    await section(page, 'meters');
    await page.getByTestId('usg-meter-new').click();
    await page.getByTestId('usg-meter-key').fill(KEY);
    await page.getByTestId('usg-meter-name').fill(NAME);
    await page.locator('[data-testid="usg-meter-dialog"] select').first().selectOption('trainer');
    await page.getByTestId('usg-meter-unit').fill('report');
    await page.getByTestId('usg-meter-source').fill('reports');
    await page.getByTestId('usg-meter-event').fill('report_generated');
    await page.getByTestId('usg-meter-save').click();
    await expect(page.getByTestId('usg-notice')).toContainText('not billable');

    const reg = await api<{ meters: { id: string; key: string }[] }>('uat_maker', 'GET', '/admin/partner-usage/meters');
    state.meterId = reg.meters.find(m => m.key === KEY)!.id;
    await section(page, 'versions');
    await page.getByTestId('usg-meter-select').selectOption(state.meterId);
    await page.getByTestId('usg-version-new').click();
    await page.getByTestId('usg-version-impl').selectOption('synthetic');
    await page.getByTestId('usg-version-save').click();
    await expect(page.getByTestId('usg-notice')).toContainText('Draft saved');
    await section(page, 'versions');
    await page.getByTestId('usg-meter-select').selectOption(state.meterId);
    await page.locator('[data-testid^="usg-version-publish-"]').first().click();
    await page.getByTestId('rev-request-reason').fill('E2E test meter, synthetic events only');
    await page.getByTestId('rev-request-send').click();
    await expect(page.getByTestId('usg-notice')).toContainText('Sent for approval');

    // The maker cannot approve their own request; a different person does.
    const reqs = await api<{ rows: { id: string; kind: string; status: string; requestedBy: string }[] }>('uat_checker', 'GET', '/admin/partner-billing/requests?status=pending&limit=200');
    const mine = reqs.rows.find(r => r.kind === 'usage_meter_version_publish' && r.requestedBy === 'uat_maker')!;
    const self = await fetch(`${API}/admin/partner-billing/requests/${mine.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessions.uat_maker.token}` }, body: JSON.stringify({ decision: 'approve' }) });
    expect(self.ok).toBe(false);
    await api('uat_checker', 'POST', `/admin/partner-billing/requests/${mine.id}/decide`, { decision: 'approve' });

    await section(page, 'approvals');
    await expect(page.getByTestId('usg-approvals-table')).toContainText('Publish a meter version');
    await section(page, 'versions');
    await page.getByTestId('usg-meter-select').selectOption(state.meterId);
    await expect(page.getByTestId('usg-versions')).toContainText('In force');
    await expect(page.getByTestId('usg-versions')).toContainText('Test events only');
  });

  test('synthetic test events appear in the ledger with their partner; a dispute is raised and listed', async ({ page }) => {
    for (const i of [1, 2, 3]) {
      const out = await api<{ event: { id: string; billingAccountId: string } }>('uat_billing', 'POST', '/admin/partner-usage/synthetic-events', { meterKey: KEY, sourceEventId: `e2e-${run}-${i}`, subjectType: 'trainer', subjectId: 'uat_trainer_1', quantity: i });
      state.eventIds.push(out.event.id); state.accountId = out.event.billingAccountId;
    }
    // The same source event again is the same ledger entry (idempotent).
    const again = await api<{ event: { id: string } }>('uat_billing', 'POST', '/admin/partner-usage/synthetic-events', { meterKey: KEY, sourceEventId: `e2e-${run}-1`, subjectType: 'trainer', subjectId: 'uat_trainer_1', quantity: 1 });
    expect(again.event.id).toBe(state.eventIds[0]);

    await open(page, 'uat_billing');
    await section(page, 'ledger');
    await page.getByTestId('usg-ledger-meter').selectOption(state.meterId!);
    const ledger = page.getByTestId('usg-ledger-table');
    await expect(ledger.locator('tbody tr')).toHaveCount(3);
    await expect(ledger).toContainText('Neema Trainer (test)');
    await shot(page, 'usage-ledger');

    await page.getByTestId(`usg-dispute-${state.eventIds[2]}`).click();
    await page.getByTestId('usg-dispute-reason').selectOption('wrong_quantity');
    await page.getByTestId('usg-dispute-qty').fill('1');
    await page.getByTestId('usg-dispute-send').click();
    await expect(page.getByTestId('usg-notice')).toContainText('Dispute raised');
    await section(page, 'disputes');
    await expect(page.getByTestId('usg-disputes-table')).toContainText('Wrong quantity');
    await expect(page.getByTestId('usg-disputes-table')).toContainText('Open');
  });

  test('the rating preview and reconciliation write no charge; the paid-not-applied queue is shown', async ({ page }) => {
    const chargesBefore = await api<{ rows: unknown[] }>('uat_billing', 'GET', `/admin/partner-billing/charges?billingAccountId=${state.accountId}&limit=200`);
    await open(page, 'uat_billing');
    await section(page, 'preview');
    // BL-49: the partner is picked, not typed as an account identifier.
    await expect(page.getByTestId('usg-preview-run')).toBeDisabled();
    const picker = page.getByTestId('usg-preview-partner');
    await picker.getByTestId('com-partner-q').fill('Neema');
    await picker.getByTestId('com-partner-search').click();
    await picker.getByTestId('com-partner-open-uat_trainer_1').click();
    await expect(picker.getByTestId('rev-picked-partner')).toContainText('Neema Trainer (test)');
    await page.getByTestId('usg-preview-meter').selectOption(KEY);
    await page.getByTestId('usg-preview-qty').fill('5');
    await page.getByTestId('usg-preview-run').click();
    await expect(page.getByTestId('usg-preview-result')).toBeVisible();
    await section(page, 'reconciliation');
    await page.getByTestId('usg-recon-run').click();
    await expect(page.getByTestId('usg-notice')).toContainText('Reconciliation finished');
    await shot(page, 'usage-reconciliation');
    const chargesAfter = await api<{ rows: unknown[] }>('uat_billing', 'GET', `/admin/partner-billing/charges?billingAccountId=${state.accountId}&limit=200`);
    expect(chargesAfter.rows.length).toBe(chargesBefore.rows.length);

    await page.locator('#rev-tab-reconciliation').click();
    await expect(page.getByTestId('rev-unapplied-status')).toBeVisible();
    await expect(page.locator('#rev-recon-unapplied')).toContainText('nothing is refunded automatically');
  });

  test('a read-only finance person sees the centre without any action; it works at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'uat_fin_reader');
    await section(page, 'meters');
    await expect(page.getByTestId('usg-meters')).toContainText(KEY);
    await expect(page.getByTestId('usg-meter-new')).toHaveCount(0);
    await section(page, 'ledger');
    await expect(page.locator('[data-testid^="usg-dispute-"]')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await shot(page, 'usage-phone');
  });
});
