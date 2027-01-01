import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n';

// Shop orders collected at a gym (NEXT_PUBLIC_GYM_PARCELS): the gym's Parcels page (src/components/gym-parcels.tsx), the
// buyer's code on /m/orders and the seller's note. The API is mocked; nothing leaves localhost.
// playwright.gym-parcels.config.ts, GYM_PARCELS_FLAG=true | false. GP_SHOTS=<folder> keeps a picture of every screen.
const FLAG_ON = (process.env.GYM_PARCELS_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const en = messages.en; const sw = messages.sw;
const OWNER = { id: 'own_1', userType: 'gym_operator', gymId: 'g1', displayName: 'Salma', email: 'owner@fitflex.test' };
const STAFF = { id: 'stf_1', userType: 'gym_staff', gymId: 'g1', displayName: 'Rehema', email: 'desk@fitflex.test', aclPermissions: ['checkins'] };
const CODE = '482913'; const PHONE = '0712 000 111';
const WHEN = '2027-01-02T07:30:00.000Z';
const whey = [{ name: 'Whey protein 1 kg', variant: 'Vanilla', qty: 1 }, { name: 'Shaker', variant: null, qty: 2 }];
const P = {
  coming: { id: 'prc_1', orderRef: '09CE31', status: 'expected', memberName: 'Neema S.', sellerName: 'Dar Fitness Gear', items: whey, stage: 'on_the_way' },
  preparing: { id: 'prc_2', orderRef: '11AA22', status: 'expected', memberName: 'Juma M.', sellerName: 'Dar Fitness Gear', items: [{ name: 'Resistance bands', variant: null, qty: 1 }], stage: 'preparing' },
  back: { id: 'prc_3', orderRef: '77BB88', status: 'at_gym', memberName: 'Asha K.', sellerName: 'Pwani Sports', items: [{ name: 'Lifting gloves', variant: 'M', qty: 1 }], receivedAt: WHEN, receivedBy: 'Rehema', handOver: false },
  old: { id: 'prc_4', orderRef: '55CC66', status: 'collected', memberName: 'Ali H.', sellerName: 'Pwani Sports', items: [{ name: 'Yoga mat', variant: null, qty: 1 }], receivedAt: WHEN, receivedBy: 'Rehema', collectedAt: WHEN, handedBy: 'Rehema', proof: 'phone', noCodeReason: 'phone_off', collectorName: null },
};
type Call = { key: string; body: any };

async function shot(page: Page, name: string) { if (process.env.GP_SHOTS) await page.screenshot({ path: `${process.env.GP_SHOTS}/${name}.png`, fullPage: true }); }
async function mock(page: Page, routes: Record<string, (body: any) => { status?: number; json: unknown }>) {
  const calls: Call[] = [];
  await page.context().route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, route => route.abort());
  await page.context().route(`${API}/**`, async route => {
    const req = route.request(); const key = `${req.method()} ${new URL(req.url()).pathname}`;
    const body = req.postData() ? JSON.parse(req.postData()!) : null; calls.push({ key, body });
    const r = routes[key]?.(body) ?? { status: 404, json: { error: 'not_found' } };
    await route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return { calls, sent: (key: string) => calls.filter(c => c.key === key).map(c => c.body) };
}
/** The gym's desk, with a small server behind it: what is received can then be collected. */
async function desk(page: Page, { user = OWNER as Record<string, unknown>, accepts = true, locale = 'en', gyms = [{ id: 'g1', name: 'Mfano Gym' }], refuse = {} as Record<string, { status: number; json: unknown }> } = {}) {
  let on = accepts; let coming: any[] = accepts ? [P.coming, P.preparing] : []; let here: any[] = accepts ? [P.back] : []; let done: any[] = accepts ? [P.old] : [];
  await page.addInitScript(([u, l]) => { localStorage.setItem('locale', l as string); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, [user, locale] as const);
  const base = '/owner/gyms/g1/parcels';
  const fits = (b: any) => (b?.code !== undefined ? b.code.replace(/\s/g, '') === CODE : b?.orderRef === '09CE31' && b?.phone === PHONE) && here.find(p => p.id === 'prc_1');
  const wrong = (b: any) => ({ status: 404, json: { error: b?.code !== undefined ? 'wrong_code' : 'no_match' } });
  const at = (path: string, fn: (b: any) => { status?: number; json: unknown }) => ({ [`POST ${base}/${path}`]: (b: any) => refuse[path] ?? fn(b) });
  const api = await mock(page, {
    'GET /owner/gyms': () => ({ json: gyms }),
    [`GET ${base}`]: () => ({ json: { gym: gyms[0], accepts: on, canChange: user.userType === 'gym_operator', atGym: here, coming, collected: done } }),
    'GET /owner/gyms/g2/parcels': () => ({ json: { gym: gyms[1], accepts: false, canChange: true, atGym: [], coming: [], collected: [] } }),
    [`PUT ${base}/settings`]: b => { on = b.accepts; return { json: { accepts: on } }; },
    ...at('receive', b => { const p = coming.find(x => x.id === b.parcelId)!; const row = { ...p, status: 'at_gym', receivedAt: WHEN, receivedBy: 'Salma', handOver: true }; coming = coming.filter(x => x !== p); here = [row, ...here]; return { json: { parcel: row, already: false } }; }),
    ...at('check', b => { const p = fits(b); return p ? { json: { proof: b.code !== undefined ? 'code' : 'phone', orderRef: p.orderRef, memberName: p.memberName, parcels: [p], stillComing: 0 } } : wrong(b); }),
    ...at('hand-over', b => { const p = fits(b); if (!p) return wrong(b); const row = { ...p, status: 'collected', collectedAt: WHEN, handedBy: 'Salma', proof: b.code ? 'code' : 'phone', noCodeReason: b.noCodeReason ?? null, collectorName: b.collectorName ?? null }; here = here.filter(x => x !== p); done = [row, ...done]; return { json: { parcels: [row], already: false } }; }),
    ...at('problem', b => { here = here.map(p => (p.id === b.parcelId ? { ...p, problem: { reason: b.reason, note: b.note ?? null, at: WHEN } } : p)); return { json: { parcel: here[0] } }; }),
  });
  await page.goto('/owner/parcels/');
  return { ...api, base };
}
const receiveFirst = async (page: Page) => {
  await page.getByRole('tab', { name: new RegExp(en['parcel.tab.coming']) }).click();
  await page.getByTestId('gp-receive-prc_1').click();
  await expect(page.getByTestId('gp-notice')).toHaveText(en['parcel.received']);
};
const typeCode = async (page: Page, code: string) => { await page.getByTestId('gp-code').fill(code); await page.getByTestId('gp-check').click(); };

const ORDER = { id: 'ord_x09ce31', items: [{ productId: 'p1', name: 'Whey protein 1 kg', qty: 1 }], totalTzs: 85000, status: 'ready_for_pickup', deliveryMethod: 'gym_pickup', pickupGymId: 'g1', paymentStatus: 'paid', createdAt: WHEN };
async function member(page: Page, orders: unknown[]) {
  await page.addInitScript(() => { localStorage.setItem('locale', 'sw'); localStorage.setItem('ff_member_session', JSON.stringify({ token: 'tok', user: { id: 'usr_1', userType: 'member', displayName: 'Neema Said' } })); });
  await mock(page, { 'GET /me/shop-orders': () => ({ json: orders }), 'GET /gyms': () => ({ json: [{ id: 'g1', name: 'Mfano Gym' }] }), 'GET /me/payment-options': () => ({ json: {} }) });
  await page.goto('/m/orders/');
}

void en; void sw; void STAFF; void whey;
test.use({ viewport: { width: 1180, height: 900 } });
test('pictures in Swahili', async ({ page }) => {
  await desk(page, { locale: 'sw' });
  await page.getByRole('tab', { name: /Zinakuja/ }).click(); await shot(page, 'sw-1-zinakuja');
  await page.getByTestId('gp-receive-prc_1').click(); await expect(page.getByTestId('gp-notice')).toBeVisible();
  await page.getByRole('tab', { name: /Zipo gym/ }).click(); await page.getByTestId('gp-code').fill('482 913'); await shot(page, 'sw-2-code');
  await page.getByTestId('gp-check').click(); await expect(page.getByTestId('gp-match')).toBeVisible(); await shot(page, 'sw-3-angalieni');
  await page.getByTestId('gp-give').click(); await expect(page.getByTestId('gp-notice')).toBeVisible();
  await page.getByRole('tab', { name: 'Zimechukuliwa' }).click(); await shot(page, 'sw-4-zimechukuliwa');
});
test('no phone', async ({ page }) => {
  await desk(page, { locale: 'sw' }); await page.getByTestId('gp-no-phone').click();
  await page.getByTestId('gp-ref').fill('09CE31'); await page.getByTestId('gp-phone').fill(PHONE); await page.getByTestId('gp-reason').selectOption('phone_off'); await shot(page, 'sw-5-hana-simu');
});
test('owner', async ({ page }) => { await desk(page, { locale: 'sw', accepts: false }); await shot(page, 'sw-6-washa'); });
test('buyer', async ({ page }) => {
  await member(page, [{ ...ORDER, pickup: { gym: { id: 'g1', name: 'Mfano Gym', location: 'Masaki' }, code: CODE, parcels: [{ items: [{ name: 'Whey protein 1 kg', qty: 1 }], status: 'at_gym' }] } }]);
  await expect(page.getByTestId('member-order-code-ord_x09ce31')).toBeVisible(); await shot(page, 'sw-7-member');
});
