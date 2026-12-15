// Quick Add, as a FitFlex field representative uses it on a phone. Emulated phones in Chromium (small, Android, iPhone sizes,
// touch and user agent): NOT a real device and NOT Safari. A REAL local backend on an isolated test database.
import { expect, test, type Page } from '@playwright/test';
import { REP, add, flagOn, get, jpeg, name as plain, named as namedPlain, noSidewaysScroll, offline, phone, shot, signIn, sql } from './gym-directory.helpers';

test.skip(!flagOn, 'needs the real backend');
test.beforeEach(async ({ context, page }) => { await offline(context); await signIn(page, REP); });
const STONE_TOWN = { latitude: -6.1622, longitude: 39.1921, accuracy: 12 };
/** The three phones run one after another on the same database: each has its own gyms. */
const mine = (s: string) => `${s} ${test.info().project.name}`;
const name = (s: string) => plain(mine(s)); const named = (s: string) => namedPlain(mine(s));
const start = async (page: Page) => { await page.goto('/admin/gym-directory?listing=quick'); await expect(page.getByTestId('gd-q-name')).toBeVisible(); };
async function basics(page: Page, s: string, area = 'Mlandege') {
  await page.getByTestId('gd-q-name').fill(name(s)); await page.getByTestId('gd-q-region').selectOption('tzr-mjini-magharibi');
  await page.getByTestId('gd-q-area').fill(area); await page.getByTestId('gd-q-source').selectOption('visit');
}
const save = (page: Page) => page.getByTestId('gd-q-save').click();
const done = (page: Page) => expect(page.getByTestId('gd-quick-done')).toBeVisible();
async function photo(page: Page, buffer: Buffer, input = 'gd-photo-file') {
  await page.getByTestId(input).setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer });
  await expect(page.getByTestId('gd-photo-preview')).toBeVisible();
  await page.getByTestId('gd-photo-description').fill('Front entrance'); await page.getByLabel('FitFlex took it').check();
  await page.getByTestId('gd-photo-note').fill('Manager said yes'); await page.getByTestId('gd-photo-people').check();
}
const photosOf = async (s: string) => (await get((await named(s))[0].id)).photos as { description: string }[];
const photoPosts = /\/records\/[^/]+\/photos$/;

test('a gym from the pavement: four facts, location, a camera photo; saved as an unclaimed draft', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']); await context.setGeolocation(STONE_TOWN);
  await page.goto('/admin/gym-directory'); await page.getByTestId('gd-quick-open').first().click();
  const began = Date.now();
  await basics(page, 'Forodhani');
  await page.getByTestId('gd-q-gps').click();
  await expect(page.getByTestId('gd-q-where')).toContainText('accurate to about 12 m');
  // The camera button is there on a touch screen, and asks for the back camera.
  await expect(page.getByRole('button', { name: 'Take a photo' })).toBeVisible();
  await expect(page.getByTestId('gd-photo-camera')).toHaveAttribute('capture', 'environment');
  await photo(page, await jpeg(1600, 1200), 'gd-photo-camera');
  await noSidewaysScroll(page); await shot(page, `20-quick-add-${test.info().project.name}`);
  await save(page); await done(page);
  await expect(page.getByText('The photo is saved too.')).toBeVisible();
  expect(Date.now() - began).toBeLessThan(120_000);
  await shot(page, `21-quick-done-${test.info().project.name}`);
  const l = await get((await named('Forodhani'))[0].id);
  expect([l.listingVisibility, l.ownershipStatus, l.hasPin, l.photos.length, l.permission.status]).toEqual(['draft', 'unclaimed', true, 1, 'none']);
  expect(l.coordinates).toMatchObject({ lat: -6.1622, lng: 39.1921 });
  expect((await sql('SELECT "commercialStatus" FROM "Gym" WHERE id = $1', [l.id])).rows[0].commercialStatus).toBe('none');
});

test('location refused: the reason is said, and the map pin or the address does the job', async ({ page, context }) => {
  await context.clearPermissions();
  // A refusal, as the browser reports it. Without this the emulated phone would wait for an answer nobody gives.
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_ok, fail) => fail?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError); });
  await start(page); await basics(page, 'Refused');
  await page.getByTestId('gd-q-gps').click();
  await expect(page.getByText('This browser is not allowed to use your location.')).toBeVisible();
  await page.locator('.leaflet-container').click({ position: { x: 90, y: 40 + 60 * ['small', 'android', 'iphone'].indexOf(test.info().project.name) } });
  await expect(page.getByTestId('gd-q-where')).toHaveText('Map pin added.');
  await page.getByTestId('gd-q-location').fill(mine('Near the old market'));
  await save(page); await done(page);
  const l = await get((await named('Refused'))[0].id);
  expect([l.hasPin, l.location]).toEqual([true, mine('Near the old market')]);
});

test('what is missing is named, nothing is lost, and no pin or photo is needed', async ({ page }) => {
  await start(page); await save(page);
  await expect(page.getByTestId('gd-q-name')).toBeFocused();
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(4);
  await basics(page, 'Plain'); await page.getByTestId('gd-q-phone').fill('12'); await page.getByTestId('gd-q-notes').fill('Opens late');
  await save(page);
  await expect(page.getByText('Enter a full phone number')).toBeVisible();
  await expect(page.getByTestId('gd-q-notes')).toHaveValue('Opens late');
  await page.getByTestId('gd-q-phone').fill(''); await save(page); await done(page);
  expect((await get((await named('Plain'))[0].id)).internalNotes).toBe('Opens late');
});

test('a 24-megapixel photo is made smaller before it is sent', async ({ page }) => {
  const big = await jpeg(6000, 4000, true); expect(big.length).toBeGreaterThan(5_000_000);
  let sent = 0;
  await page.route(photoPosts, async (r) => { sent = r.request().postDataBuffer()?.length ?? 0; await r.continue(); });
  await start(page); await basics(page, 'Big photo'); await photo(page, big); await save(page); await done(page);
  await expect(page.getByText('The photo is saved too.')).toBeVisible();
  expect(sent).toBeGreaterThan(10_000); expect(sent).toBeLessThan(big.length / 2);
});

test('an iPhone HEIC photo this browser cannot open: told at once what to do, and the gym can still be saved', async ({ page }) => {
  await start(page); await basics(page, 'Heic');
  await page.getByTestId('gd-photo-file').setInputFiles({ name: 'IMG_0002.HEIC', mimeType: 'image/heic', buffer: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(2000)]) });
  await expect(page.getByText('Most Compatible')).toBeVisible();
  await shot(page, `22-heic-${test.info().project.name}`);
  await save(page); await done(page);
  expect(await photosOf('Heic')).toHaveLength(0);
});

test('the connection drops while the photo is sent: the gym is safe, and trying again adds the photo once', async ({ page }) => {
  let n = 0;
  // First try: nothing arrives. Second: the server saves it but the answer is lost. Third: goes through.
  await page.route(photoPosts, async (r) => { if (r.request().method() !== 'POST') return r.continue(); n += 1; if (n === 1) return r.abort('internetdisconnected'); if (n === 2) { await r.fetch(); return r.abort('connectionreset'); } return r.continue(); });
  await start(page); await basics(page, 'Dropped'); await photo(page, await jpeg(1600, 1200)); await save(page);
  await expect(page.getByText('The gym is saved, but the photo is not.')).toBeVisible();
  await expect(page.getByText('No connection.')).toBeVisible();
  expect(await photosOf('Dropped')).toHaveLength(0);
  const again = page.getByTestId('gd-quick-photo-retry');
  await again.click(); await expect.poll(() => n).toBe(2); await expect(again).toBeEnabled();
  await again.click(); await expect(page.getByText('The photo is saved too.')).toBeVisible();
  expect(await photosOf('Dropped')).toHaveLength(1);
});

test('the answer to "save" is lost, or the button is tapped twice: still one gym', async ({ page }) => {
  let lost = true;
  await page.route('**/admin/gym-directory/records', async (r) => { if (r.request().method() === 'POST' && lost) { lost = false; await r.fetch(); return r.abort('connectionreset'); } return r.continue(); });
  await start(page); await basics(page, 'Once'); await save(page);
  await expect(page.getByText('No connection. Nothing you typed is lost.')).toBeVisible();
  await expect(page.getByTestId('gd-q-name')).toHaveValue(name('Once'));
  await page.getByTestId('gd-q-save').dblclick(); await done(page);
  expect(await named('Once')).toHaveLength(1);
});

test('a gym that is already on record is shown before anything is saved', async ({ page }) => {
  await add(mine('Known'), { adminRegionId: 'tzr-mjini-magharibi', neighbourhood: 'Mlandege', publicPhone: phone({ small: 6, android: 7, iphone: 8 }[test.info().project.name] ?? 9) });
  await start(page); await basics(page, 'known'); await save(page);
  await expect(page.getByTestId('gd-found')).toContainText(name('Known'));
  await shot(page, `23-duplicate-${test.info().project.name}`);
  await page.getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByTestId('gd-q-name')).toHaveValue(name('known'));
  expect(await named('Known')).toHaveLength(1);
});

test('saved now, completed later from "My drafts"; no screen scrolls sideways', async ({ page }) => {
  await start(page); await basics(page, 'Later'); await save(page); await done(page);
  for (const s of ['overview', 'map', 'check']) { await page.goto(`/admin/gym-directory?section=${s}`); await expect(page.getByRole('tab', { selected: true })).toBeVisible(); await page.waitForTimeout(500); await noSidewaysScroll(page); await shot(page, `24-${s}-${test.info().project.name}`); }
  await page.goto('/admin/gym-directory?section=list');
  await page.getByTestId('gd-view-mine').click(); await page.getByTestId('gd-search').fill(name('Later'));
  await expect(page.getByTestId('gd-card')).toHaveCount(1); await expect(page.getByTestId('gd-card')).toContainText(name('Later'));
  await page.getByTestId('gd-card').getByRole('button').first().click();
  await expect(page.getByTestId('gd-missing')).toContainText('map pin');
  await page.getByTestId('gd-description').fill('Weights and a boxing ring');
  await page.getByTestId('gd-save').click(); await expect(page.getByTestId('gd-save')).toBeDisabled();
  await noSidewaysScroll(page);
  // The button is also disabled while the save is under way: wait for the saved value, not the button.
  const later = (await named('Later'))[0].id;
  await expect.poll(async () => (await get(later)).description).toBe('Weights and a boxing ring');
});
