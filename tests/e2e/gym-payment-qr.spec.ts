import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n';

// "Payment QR" on the admin gyms page (src/components/gym-payment-qr.tsx): staff link the payment QR a gym already has.
// The API is mocked and every request outside localhost is aborted. Runs with playwright.web-gym.config.ts, flag on and off.
const FLAG_ON = (process.env.WEB_GYM_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const en = messages.en;
const GYM = { id: 'gym_001', name: 'Iron Temple', tier: 'standard', location: 'Mikocheni', perVisitRate: 0, commissionRate: 0, status: 'active', verified: true };
const ADMIN = { id: 'adm_1', userType: 'admin', email: 'one@fitflex.test' };
const CODE = { id: 'gpq_1', merchantName: 'IRON TEMPLE GYM', last4: '5678', linkedAt: '2027-01-02T09:00:00.000Z', linkedBy: 'Asha' };
const SCANNED = '000201-made-up-scan';
type Reply = { status?: number; json: unknown };

async function open(page: Page, { user = ADMIN as Record<string, unknown>, codes = [] as unknown[], onLink = (): Reply => ({ json: { code: CODE, already: false } }) } = {}) {
  const calls: string[] = []; const sent: unknown[] = []; let list = codes;
  await page.addInitScript(u => { localStorage.setItem('locale', 'en'); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
  await page.context().route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, route => route.abort());
  const routes: Record<string, unknown> = { 'GET /admin/gyms': [GYM], 'GET /admin/gym-owners': [], 'GET /admin/trainers': [] };
  await page.context().route(`${API}/**`, async route => {
    const req = route.request(); const path = new URL(req.url()).pathname; const key = `${req.method()} ${path}`;
    if (path.startsWith('/admin/gyms/gym_001/payment-qrs')) {
      calls.push(key);
      if (req.method() === 'GET') return route.fulfill({ json: { codes: list, max: 10 } });
      if (req.method() === 'DELETE') { list = []; return route.fulfill({ json: { ok: true } }); }
      sent.push(JSON.parse(req.postData() || '{}'));
      const r = onLink();
      if ((r.status ?? 200) === 200) list = [CODE];
      return route.fulfill({ status: r.status ?? 200, json: r.json });
    }
    return key in routes ? route.fulfill({ json: routes[key] }) : route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  await page.goto('/admin/gyms');
  await expect(page.getByText('Iron Temple').first()).toBeVisible();
  return { calls, sent };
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
    await expect(page.getByTestId('payment-qr-notice')).toHaveText(en['payQr.done']);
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

  test('removing asks first', async ({ page }) => {
    const { calls } = await open(page, { codes: [CODE] });
    await page.getByTestId('payment-qr-row-gym_001').click();
    await page.getByTestId('payment-qr-remove-gpq_1').click();
    expect(calls.filter(c => c.startsWith('DELETE'))).toEqual([]);
    await page.getByTestId('payment-qr-remove-yes').click();
    await expect(page.getByTestId('payment-qr-none')).toBeVisible();
    expect(calls).toContain('DELETE /admin/gyms/gym_001/payment-qrs/gpq_1');
  });
});

test.describe('payment QR: flag off', () => {
  test.skip(FLAG_ON, 'flag-off spec');
  test('the gyms row has no Payment QR action and nothing is requested', async ({ page }) => {
    const { calls } = await open(page);
    await expect(page.getByTestId('payment-qr-row-gym_001')).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});
