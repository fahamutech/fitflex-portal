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
async function desk(page: Page, { user = OWNER as Record<string, unknown>, accepts = true, locale = 'en', requests = [] as unknown[], gyms = [{ id: 'g1', name: 'Mfano Gym' }], refuse = {} as Record<string, { status: number; json: unknown }> } = {}) {
  let on = accepts; let coming: any[] = accepts ? [P.coming, P.preparing] : []; let here: any[] = accepts ? [P.back] : []; let done: any[] = accepts ? [P.old] : [];
  await page.addInitScript(([u, l]) => { localStorage.setItem('locale', l as string); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, [user, locale] as const);
  const base = '/owner/gyms/g1/parcels';
  const fits = (b: any) => (b?.code !== undefined ? b.code.replace(/\s/g, '') === CODE : b?.orderRef === '09CE31' && b?.phone === PHONE) && here.find(p => p.id === 'prc_1');
  const wrong = (b: any) => ({ status: 404, json: { error: b?.code !== undefined ? 'wrong_code' : 'no_match' } });
  const at = (path: string, fn: (b: any) => { status?: number; json: unknown }) => ({ [`POST ${base}/${path}`]: (b: any) => refuse[path] ?? fn(b) });
  const api = await mock(page, {
    'GET /owner/gyms': () => ({ json: gyms }),
    [`GET ${base}`]: () => ({ json: { gym: gyms[0], accepts: on, canChange: user.userType === 'gym_operator', requests, atGym: here, coming, collected: done } }),
    'GET /owner/gyms/g2/parcels': () => ({ json: { gym: gyms[1], accepts: false, canChange: true, atGym: [], coming: [], collected: [] } }),
    [`PUT ${base}/settings`]: b => { on = b.accepts; if (requests.length) { coming = on ? [P.preparing] : []; requests = []; } return { json: { accepts: on } }; },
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

test('every parcel key has Swahili of its own, with the same places for names', () => {
  const keys = Object.keys(en).filter(k => k.startsWith('parcel.')) as Array<keyof typeof en>;
  expect(keys.length).toBeGreaterThan(80);
  const places = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const k of keys) {
    expect(places(sw[k]), k).toBe(places(en[k])); expect(sw[k], k).not.toMatch(/\[SW|pending/i);
    if (!['parcel.nav', 'parcel.title', 'parcel.gym', 'parcel.row.someone'].includes(k)) expect(sw[k], k).not.toBe(en[k]);
  }
});

test.describe('parcels: flag off', () => {
  test.skip(FLAG_ON, 'flag-off build only');
  test('the page is not there, asks nothing and is not in the menu', async ({ page }) => {
    const { calls } = await desk(page);
    await expect(page.getByTestId('gp-page')).toHaveCount(0);
    await expect(page.locator('a[href^="/owner/parcels"]')).toHaveCount(0);
    expect(calls.filter(c => c.key.includes('parcels'))).toEqual([]);
  });
});

test.describe('parcels: flag on', () => {
  test.skip(!FLAG_ON, 'flag-on build only');

  test('the owner turns it on; staff only read that it is off', async ({ page }) => {
    const { sent, base } = await desk(page, { accepts: false });
    await expect(page.getByTestId('gp-accept')).not.toBeChecked();
    await expect(page.getByTestId('gp-hand')).toHaveCount(0);
    await shot(page, '01-owner-turns-on');
    await page.getByTestId('gp-accept').click();
    await expect(page.getByTestId('gp-none-here')).toBeVisible();
    expect(sent(`PUT ${base}/settings`)).toEqual([{ accepts: true }]);
  });
  test('a member asked: the owner sees what, never who; one yes is for everyone, and a no asks the member to choose again', async ({ page }) => {
    const asked = [{ items: whey, askedAt: WHEN }, { items: [{ name: 'Yoga mat', variant: null, qty: 1 }], askedAt: WHEN }];
    const { sent, base } = await desk(page, { accepts: false, requests: asked });
    await expect(page.getByTestId('gp-requests')).toContainText('2 orders are waiting for your answer');
    await expect(page.getByTestId('gp-requests')).toContainText('2 × Shaker'); await expect(page.getByTestId('gp-page')).not.toContainText('Neema');
    await expect(page.getByTestId('gp-accept')).toHaveCount(0);
    await shot(page, '11-member-asked');
    await page.getByTestId('gp-ask-yes').click();
    await expect(page.getByTestId('gp-notice')).toHaveText(en['parcel.ask.accepted']);
    await expect(page.getByTestId('gp-requests')).toHaveCount(0); await expect(page.getByTestId('gp-accept')).toBeChecked();
    expect(sent(`PUT ${base}/settings`)).toEqual([{ accepts: true }]);
  });
  test('the owner says not now', async ({ page }) => {
    const { sent, base } = await desk(page, { accepts: false, requests: [{ items: whey, askedAt: WHEN }] });
    await expect(page.getByTestId('gp-requests')).toContainText(en['parcel.ask.one']);
    await page.getByTestId('gp-ask-no').click();
    await expect(page.getByTestId('gp-notice')).toHaveText(en['parcel.ask.declined']); await expect(page.getByTestId('gp-accept')).not.toBeChecked();
    expect(sent(`PUT ${base}/settings`)).toEqual([{ accepts: false }]);
  });
  test('staff: no switch, and the menu only with the check-ins permission', async ({ page }) => {
    await desk(page, { user: STAFF, accepts: false });
    await expect(page.getByTestId('gp-accept-state')).toContainText(en['parcel.acceptAskOwner']);
    await expect(page.getByTestId('gp-accept')).toHaveCount(0);
    await expect(page.locator('a[href^="/owner/parcels"]').first()).toBeVisible();
  });
  test('staff without the permission are told, and nothing is asked', async ({ page }) => {
    const { calls } = await desk(page, { user: { ...STAFF, aclPermissions: ['members'] } });
    await expect(page.getByText(en['parcel.noAccess'])).toBeVisible();
    expect(calls.filter(c => c.key.includes('parcels'))).toEqual([]);
  });

  test('receive, type the code, see whose it is, hand over', async ({ page }) => {
    const { sent, base } = await desk(page);
    await page.getByRole('tab', { name: new RegExp(en['parcel.tab.coming']) }).click();
    await expect(page.getByTestId('gp-row-prc_1')).toContainText('Neema S.');
    await expect(page.getByTestId('gp-row-prc_1')).toContainText('1 × Whey protein 1 kg, Vanilla');
    await expect(page.getByTestId('gp-row-prc_2')).toContainText(en['parcel.row.preparing']);
    await shot(page, '02-coming');
    await receiveFirst(page);
    await page.getByRole('tab', { name: new RegExp(en['parcel.tab.here']) }).click();
    await shot(page, '03-at-the-gym');
    await typeCode(page, '111111');
    await expect(page.getByTestId('gp-error')).toHaveText(en['parcel.err.wrong_code']);
    await typeCode(page, '482 913');
    await expect(page.getByTestId('gp-match')).toContainText('This is Neema S.’s parcel');
    await expect(page.getByTestId('gp-match')).toContainText('2 × Shaker');
    await shot(page, '04-check-together');
    await page.getByTestId('gp-give').click();
    await expect(page.getByTestId('gp-notice')).toHaveText('Done. Neema S. has the parcel.');
    expect(sent(`POST ${base}/hand-over`)).toEqual([{ parcelIds: ['prc_1'], collector: 'self', code: '482 913' }]);
    await expect(page.getByTestId('gp-code')).toHaveValue('');
    await page.getByRole('tab', { name: en['parcel.tab.collected'] }).click();
    await expect(page.getByTestId('gp-row-prc_4')).toContainText('No code: The phone is off');
    await shot(page, '05-collected');
  });

  test('someone else takes it: with the code, and their name', async ({ page }) => {
    const { sent, base } = await desk(page); await receiveFirst(page);
    await typeCode(page, CODE);
    await page.getByTestId('gp-other').check(); await page.getByTestId('gp-give').click();
    await expect(page.getByTestId('gp-error')).toHaveText(en['parcel.err.collectorName']);
    await page.getByTestId('gp-other-name').fill('Juma Omari'); await page.getByTestId('gp-give').click();
    await expect(page.getByTestId('gp-notice')).toBeVisible();
    expect(sent(`POST ${base}/hand-over`)).toEqual([{ parcelIds: ['prc_1'], collector: 'other', collectorName: 'Juma Omari', code: CODE }]);
  });

  test('no phone: order number, their number and a reason; only the member may take it', async ({ page }) => {
    const { sent, base } = await desk(page); await receiveFirst(page);
    await page.getByTestId('gp-no-phone').click();
    await page.getByTestId('gp-ref').fill('09ce31'); await page.getByTestId('gp-phone').fill(PHONE);
    await shot(page, '06-no-phone');
    await page.getByTestId('gp-check').click();
    await expect(page.getByTestId('gp-error')).toHaveText(en['parcel.err.reason']);
    await page.getByTestId('gp-reason').selectOption('phone_off'); await page.getByTestId('gp-check').click();
    await expect(page.getByTestId('gp-phone-only')).toBeVisible(); await expect(page.getByTestId('gp-other')).toHaveCount(0);
    await page.getByTestId('gp-give').click();
    await expect(page.getByTestId('gp-notice')).toBeVisible();
    expect(sent(`POST ${base}/hand-over`)).toEqual([{ parcelIds: ['prc_1'], collector: 'self', noCodeReason: 'phone_off', orderRef: '09CE31', phone: PHONE }]);
  });

  test('a problem keeps it at the gym; a cancelled one goes back to the seller', async ({ page }) => {
    const { sent, base } = await desk(page);
    await expect(page.getByTestId('gp-back-prc_3')).toHaveText(en['parcel.row.back']);
    await receiveFirst(page); await typeCode(page, CODE);
    await page.getByTestId('gp-wrong').click();
    await expect(page.getByTestId('gp-problem-send')).toBeDisabled();
    await page.getByTestId('gp-problem-damaged').check(); await page.getByTestId('gp-problem-note').fill('The tub is broken');
    await shot(page, '07-problem');
    await page.getByTestId('gp-problem-send').click();
    await expect(page.getByTestId('gp-notice')).toHaveText(en['parcel.problem.done']);
    expect(sent(`POST ${base}/problem`)).toEqual([{ parcelId: 'prc_1', reason: 'damaged', note: 'The tub is broken' }]);
    expect(sent(`POST ${base}/hand-over`)).toEqual([]);
  });

  test('refusals say what to do', async ({ page }) => {
    const refuse: Record<string, { status: number; json: unknown }> = { check: { status: 429, json: { error: 'too_many_tries', retryAfterSeconds: 540 } }, receive: { status: 409, json: { error: 'seller_not_accepted' } } };
    await desk(page, { refuse });
    await typeCode(page, CODE); await expect(page.getByTestId('gp-error')).toHaveText('Too many wrong tries. Try again in 9 min.');
    refuse.check = { status: 409, json: { error: 'order_cancelled' } };
    await typeCode(page, CODE); await expect(page.getByTestId('gp-error')).toHaveText(en['parcel.err.order_cancelled']);
    await page.getByRole('tab', { name: new RegExp(en['parcel.tab.coming']) }).click(); await page.getByTestId('gp-receive-prc_2').click();
    await expect(page.getByTestId('gp-notice')).toHaveText(en['parcel.err.seller_not_accepted']);
  });

  test('another gym starts clean; Swahili on a phone fits the screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 780 });
    await desk(page, { locale: 'sw', gyms: [{ id: 'g1', name: 'Mfano Gym' }, { id: 'g2', name: 'Pwani Gym' }] });
    await expect(page.getByRole('heading', { level: 2, name: sw['parcel.hand.title'] })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await shot(page, '08-sw-phone');
    await page.getByTestId('gp-code').fill('123'); await page.getByTestId('gp-gym').selectOption('g2');
    await expect(page.getByTestId('gp-accept')).not.toBeChecked(); await expect(page.getByTestId('gp-code')).toHaveCount(0);
  });

  test('the notice leads here', async ({ page }) => {
    await page.addInitScript(u => { localStorage.setItem('locale', 'en'); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, OWNER);
    const note = { id: 'n1', type: 'gym_parcel_on_the_way', title: 'A parcel is on its way', body: 'Order 09CE31', data: { gymId: 'g1' }, createdAt: WHEN, readAt: null };
    await mock(page, { 'GET /owner/gyms': () => ({ json: [{ id: 'g1', name: 'Mfano Gym' }] }), 'GET /me/notifications': () => ({ json: { notifications: [note], unread: 1 } }), 'POST /me/notifications/n1/read': () => ({ json: {} }), 'POST /me/notifications/n1/click': () => ({ json: {} }) });
    await page.goto('/owner/notifications/');
    await page.getByText(note.title).click();
    await page.getByText(en['pin.open.parcels']).click();
    await expect(page).toHaveURL(/\/owner\/parcels\//);
  });
});

const ORDER = { id: 'ord_x09ce31', items: [{ productId: 'p1', name: 'Whey protein 1 kg', qty: 1 }], totalTzs: 85000, status: 'ready_for_pickup', deliveryMethod: 'gym_pickup', pickupGymId: 'g1', paymentStatus: 'paid', createdAt: WHEN };
async function member(page: Page, orders: unknown[], more: Parameters<typeof mock>[1] = {}, locale = 'en') {
  await page.addInitScript(l => { localStorage.setItem('locale', l); localStorage.setItem('ff_member_session', JSON.stringify({ token: 'tok', user: { id: 'usr_1', userType: 'member', displayName: 'Neema Said' } })); }, locale);
  const api = await mock(page, { 'GET /me/shop-orders': () => ({ json: orders }), 'GET /gyms': () => ({ json: [{ id: 'g1', name: 'Mfano Gym' }] }), 'GET /me/payment-options': () => ({ json: {} }), ...more });
  await page.goto('/m/orders/');
  return api;
}
const asks = (gymAnswer: 'waiting' | 'no') => ({ ...ORDER, status: 'pending', pickup: { gym: { id: 'g1', name: 'Mfano Gym', location: 'Masaki' }, code: null, gymAnswer, canChange: true, parcels: [{ items: [{ name: 'Whey protein 1 kg', qty: 1 }], status: 'expected' }] } });
const GYMS = { gyms: [{ id: 'g1', name: 'Mfano Gym', location: 'Masaki', parcels: 'no' }, { id: 'g2', name: 'Pwani Gym', location: 'Mbezi', parcels: 'yes' }, { id: 'g3', name: 'Ilala Fitness', location: 'Ilala', parcels: 'ask' }] };

test('buyer: the gym said no, so they choose another gym; one that is not receiving cannot be chosen', async ({ page }) => {
  const orders: any[] = [asks('no')];
  const { sent } = await member(page, orders, { 'GET /shop/pickup-gyms': () => ({ json: GYMS }), 'POST /me/shop-orders/ord_x09ce31/delivery': () => { orders[0] = { ...asks('waiting'), pickup: { ...asks('waiting').pickup, gym: { id: 'g3', name: 'Ilala Fitness' } } }; return { json: { ok: true, waiting: true } }; } });
  await expect(page.getByTestId('member-order-answer-ord_x09ce31')).toContainText(en['parcel.member.no']);
  await page.getByTestId('member-order-change-ord_x09ce31').click();
  await expect(page.getByTestId('choose-gym-g1')).toBeDisabled();
  await page.getByTestId('choose-save').click(); await expect(page.getByTestId('choose-error')).toHaveText(en['parcel.choose.needGym']);
  await shot(page, '12-buyer-chooses-again');
  await page.getByTestId('choose-find').fill('ilala'); await expect(page.getByTestId('choose-gym-g2')).toHaveCount(0);
  await page.getByTestId('choose-gym-g3').check(); await page.getByTestId('choose-save').click();
  await expect(page.getByTestId('member-order-answer-ord_x09ce31')).toContainText(en['parcel.member.waiting']);
  await expect(page.getByTestId('member-order-ord_x09ce31')).toContainText('Ilala Fitness');
  expect(sent('POST /me/shop-orders/ord_x09ce31/delivery')).toEqual([{ deliveryMethod: 'gym_pickup', pickupGymId: 'g3' }]);
});
test('buyer: while the gym is silent they may take it home instead; a refusal says why', async ({ page }) => {
  let reply: { status?: number; json: unknown } = { status: 409, json: { error: 'delivery_settled' } };
  const { sent } = await member(page, [asks('waiting')], { 'GET /shop/pickup-gyms': () => ({ json: GYMS }), 'POST /me/shop-orders/ord_x09ce31/delivery': () => reply });
  await page.getByTestId('member-order-change-ord_x09ce31').click(); await page.getByTestId('choose-home').check();
  await page.getByTestId('choose-save').click(); await expect(page.getByTestId('choose-error')).toHaveText(en['parcel.choose.needAddress']);
  await page.getByTestId('choose-address').fill(' Masaki, Dar es Salaam '); await page.getByTestId('choose-save').click();
  await expect(page.getByTestId('choose-error')).toHaveText(en['parcel.choose.err.delivery_settled']);
  reply = { json: { ok: true, waiting: false } }; await page.getByTestId('choose-save').click();
  await expect(page.getByTestId('choose-delivery')).toHaveCount(0);
  expect(sent('POST /me/shop-orders/ord_x09ce31/delivery').at(-1)).toEqual({ deliveryMethod: 'home_delivery', deliveryAddress: 'Masaki, Dar es Salaam' });
});
test('buyer: the code shows when the server sends one; without it the order number, as before', async ({ page }) => {
  await member(page, [
    { ...ORDER, pickup: { gym: { id: 'g1', name: 'Mfano Gym', location: 'Masaki' }, code: CODE, parcels: [{ items: [{ name: 'Whey protein 1 kg', qty: 1 }], status: 'at_gym' }, { items: [{ name: 'Shaker', qty: 1 }], status: 'expected' }] } },
    { ...ORDER, id: 'ord_plain01' },
  ]);
  const card = page.getByTestId('member-order-ord_x09ce31');
  await expect(page.getByTestId('member-order-code-ord_x09ce31')).toContainText('482 913');
  await expect(card).toContainText('Order number 09CE31'); await expect(card).toContainText(`Shaker: ${en['parcel.member.expected']}`);
  await expect(card).not.toContainText(en['member.orders.collectHint']);
  const plain = page.getByTestId('member-order-ord_plain01');
  await expect(plain).toContainText(en['member.orders.collectHint']); await expect(page.getByTestId('member-order-code-ord_plain01')).toHaveCount(0);
  await shot(page, '09-buyer-code');
});

test('seller: told that the gym confirms, and only offered what is theirs to say', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('locale', 'en'); localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify({ id: 'usr_v', userType: 'vendor', displayName: 'Rehema' })); });
  const order = {
    id: 'ord_1', shortRef: '09CE31', createdAt: WHEN, status: 'accepted', orderStatus: 'accepted', nextStatuses: ['processing', 'packed', 'dispatched'], gymConfirms: true, timeline: [],
    items: [{ productId: 'p1', name: 'Whey', variant: null, qty: 1, priceTzs: 45000, image: null }], totalTzs: 45000, paymentStatus: 'paid', paymentMethod: 'mpesa', deliveryMethod: 'gym_pickup', note: null,
    pickupGymId: 'g1', pickupGym: { id: 'g1', name: 'Mfano Gym' }, buyer: { customerId: null, displayName: 'Neema Said' },
  };
  await mock(page, {
    'GET /vendor/me': () => ({ json: { vendorId: 'usr_v', businessName: 'Dar Fitness Gear', userType: 'vendor', vendorRole: null, permissions: ['products', 'orders', 'payments'], approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true } } }),
    'GET /vendor/orders/ord_1': () => ({ json: order }), 'GET /vendor/orders': () => ({ json: { orders: [order], nextCursor: null } }),
  });
  await page.goto('/vendor/orders/?id=ord_1');
  await expect(page.getByTestId('order-gym-confirms')).toHaveText(en['parcel.vendor.confirms']);
  await expect(page.getByTestId('order-move-dispatched')).toBeVisible(); await expect(page.getByTestId('order-move-ready_for_pickup')).toHaveCount(0);
  await shot(page, '10-seller');
  Object.assign(order, { gymWaiting: true, nextStatuses: ['processing', 'packed'] }); await page.reload();
  await expect(page.getByTestId('order-gym-confirms')).toHaveText(en['parcel.vendor.waiting']); await expect(page.getByTestId('order-move-dispatched')).toHaveCount(0);
});
