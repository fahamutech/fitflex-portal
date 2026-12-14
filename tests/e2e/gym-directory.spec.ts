// Gym directory admin (/admin/gym-directory; gym directory Phase 2).
// Flag on: a REAL local backend on an isolated test database: every click below is saved and read back.
// Flag off: the page is the not-found page and there is no menu item. See playwright.gym-directory.config.ts.
// All gyms here are made up.
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const flagOn = (process.env.GYM_DIRECTORY_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.GD_SHOTS || '';
const run = Math.random().toString(36).slice(2, 7);
/** A run may follow another on the same database: its own phone numbers, or the earlier run's gyms would be duplicates. */
const digits = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
const phone = (n: number) => `07${n} ${digits.slice(0, 3)} ${digits.slice(3)}`.replace(/^07(\d) /, '071$1 ');
const name = (s: string) => `E2E ${run} ${s}`;
// 1200 x 800, one colour. Made once by the backend's own image library.
let picture: Buffer;

type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[] };
const STAFF: Claims = { sub: 'e2e_gd_staff', userType: 'admin', portalUser: true, aclPermissions: ['directory'] };
const backendRequire = () => createRequire(path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'package.json'));
const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
async function signIn(page: Page, c: Claims = STAFF, locale = 'en') {
  await page.addInitScript(([token, user, l]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l); },
    [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: 'E2E Staff', email: 's@e2e.test', ...c }), locale] as const);
}
async function api(method: string, p: string, body?: object, c: Claims = STAFF) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
}
const add = async (s: string, body: object = {}) => (await api('POST', '/admin/gym-directory/records', { name: name(s), infoSource: 'visit', ...body })).body.listing;
const open = async (page: Page, id: string) => { await page.goto(`/admin/gym-directory?listing=${id}`); await expect(page.getByTestId('gd-editor')).toBeVisible(); };
async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
const noSidewaysScroll = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
/** The shell scrolls its own content: the document itself is never taller than the window (no empty area below). */
const noEmptyTail = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);

test.describe('flag off', () => {
  test.skip(flagOn, 'needs a portal built with NEXT_PUBLIC_GYM_DIRECTORY=false');
  test('the page is the not-found page, makes no request, and there is no menu item', async ({ page }) => {
    const calls: string[] = [];
    await page.route('**/admin/gym-directory/**', (r) => { if (r.request().resourceType() === 'fetch') calls.push(r.request().url()); return r.continue(); });
    await signIn(page, { sub: 'a', userType: 'admin' });
    await page.goto('/admin/gym-directory');
    await expect(page.getByRole('heading', { name: /not found/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gym directory' })).toHaveCount(0);
    expect(calls.filter(u => u.includes('/records'))).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs the real backend');
  test.beforeAll(async () => {
    picture = await backendRequire()('sharp')({ create: { width: 1200, height: 800, channels: 3, background: '#4a7a5a' } }).jpeg().toBuffer();
  });

  test('add, edit, publish and unpublish a listing; the history says what happened', async ({ page }) => {
    await signIn(page);
    await page.goto('/admin/gym-directory');
    await page.getByTestId('gd-add').first().click();
    // Nothing typed: the missing fields are named and the first one takes the focus.
    await page.getByTestId('gd-save').click();
    await expect(page.getByText('Some fields need attention.')).toBeVisible();
    await expect(page.getByTestId('gd-name')).toBeFocused();
    await page.getByTestId('gd-name').fill(name('Baobab'));
    await page.getByTestId('gd-city').selectOption({ label: 'Arusha' });
    await page.getByTestId('gd-neighbourhood').fill('Njiro');
    await page.getByTestId('gd-infoSource').fill('Visited by staff');
    await page.getByTestId('gd-publicPhone').fill('12');
    await page.getByTestId('gd-save').click();
    await expect(page.getByText('Enter a full phone number, for example 0712 345 678.')).toBeVisible();
    await page.getByTestId('gd-publicPhone').fill(phone(2));
    await page.getByTestId('gd-day-mon').check();
    await page.getByRole('button', { name: 'Use the first open day for every day' }).click();
    await page.getByTestId('gd-new-checked').check();
    await page.getByTestId('gd-save').click();
    await expect(page.getByRole('heading', { level: 1, name: name('Baobab') })).toBeVisible();
    await expect(page.getByText('Not shown anywhere.')).toBeVisible();
    await expect(page.getByTestId('gd-publicPhone')).toHaveValue(`+255712${digits}`);
    // No price, tier, commission, payout or owner field anywhere on the page.
    await expect(page.getByTestId('gd-editor')).not.toContainText(/price per|per month|commission|payout|tier/i);

    await page.getByTestId('gd-description').fill('Weights and cardio.');
    // An action waits until what was typed is saved.
    await page.getByTestId('gd-visibility').click();
    await expect(page.getByText('Save your changes first.')).toBeVisible();
    await page.getByTestId('gd-save').click();
    await expect(page.getByTestId('gd-save')).toBeDisabled();
    await noEmptyTail(page); await shot(page, '2-listing');
    await page.getByTestId('gd-visibility').click();
    await page.getByTestId('gd-publish-confirm').click();
    await expect(page.getByTestId('gd-publish').getByText('This is needed')).toHaveCount(2);
    await page.getByLabel('The owner agreed').check();
    await page.getByTestId('gd-basis-note').fill('Owner, by phone, 1 Dec');
    await page.getByTestId('gd-reason').fill('Details are complete');
    await shot(page, '3-publish');
    await page.getByTestId('gd-publish-confirm').click();
    await expect(page.getByText('People will see it only after the public directory is switched on.')).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    const history = page.getByTestId('gd-history');
    await expect(history.getByRole('listitem').first()).toContainText('Published');
    await expect(history).toContainText('Reason for this change: Details are complete');
    await expect(history).toContainText('Description: empty → Weights and cardio.');
    await shot(page, '8-history');
    await page.getByTestId('gd-visibility').click();
    await page.getByTestId('gd-reason').fill('The owner asked');
    await page.getByTestId('gd-unpublish-confirm').click();
    await expect(page.getByTestId('gd-visibility')).toHaveText('Publish');
  });

  test('closing for good unpublishes and turns publishing off', async ({ page }) => {
    const l = await add('Closed');
    await api('POST', `/admin/gym-directory/records/${l.id}/visibility`, { listingVisibility: 'published', publicationBasis: 'public_source', publicationBasisNote: 'n', reason: 'r' });
    await signIn(page); await open(page, l.id);
    await page.getByTestId('gd-operating-open').click();
    await page.getByLabel('Permanently closed').check();
    await page.getByTestId('gd-reason').fill('It has shut');
    await page.getByTestId('gd-operating-confirm').click();
    await expect(page.getByTestId('gd-visibility')).toHaveText('Publish');
    await expect(page.getByTestId('gd-visibility')).toBeDisabled();
  });

  test('someone else saved first: nothing is overwritten, and what was typed is kept to copy', async ({ page }) => {
    const l = await add('Shared');
    await signIn(page); await open(page, l.id);
    await page.getByTestId('gd-description').fill('My words');
    expect((await api('PATCH', `/admin/gym-directory/records/${l.id}`, { version: l.version, description: 'Their words' })).status).toBe(200);
    await page.getByTestId('gd-save').click();
    await expect(page.getByText('This listing changed while you were editing.')).toBeVisible();
    await page.getByTestId('gd-load-latest').click();
    await expect(page.getByTestId('gd-description')).toHaveValue('Their words');
    await expect(page.getByTestId('gd-kept')).toContainText('My words');
  });

  test('leaving with unsaved changes asks first', async ({ page }) => {
    const l = await add('Unsaved');
    await signIn(page); await open(page, l.id);
    await page.getByTestId('gd-description').fill('Half done');
    page.once('dialog', d => d.dismiss());
    await page.getByRole('button', { name: 'Back to the directory' }).click();
    await expect(page.getByTestId('gd-description')).toHaveValue('Half done');
    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: 'Back to the directory' }).click();
    await expect(page.getByTestId('gd-search')).toBeVisible();
  });

  test('a likely duplicate warns and nothing is saved until someone answers', async ({ page }) => {
    const first = await add('Twin', { cityId: 'tz-arusha-city', publicPhone: phone(3) });
    await signIn(page);
    await page.goto('/admin/gym-directory?listing=new');
    await page.getByTestId('gd-name').fill(name('twin'));
    await page.getByTestId('gd-city').selectOption({ label: 'Arusha' });
    await page.getByTestId('gd-publicPhone').fill(phone(3));
    await page.getByTestId('gd-infoSource').fill('Call');
    await page.getByTestId('gd-save').click();
    const found = page.getByTestId('gd-found');
    await expect(found).toContainText('same name in the same city, same phone');
    await page.getByRole('button', { name: 'Go back' }).click();
    await expect(page.getByTestId('gd-name')).toHaveValue(name('twin'));
    const held = async () => (await api('GET', `/admin/gym-directory/records?q=${digits}`)).body.total;
    expect(await held()).toBe(2); // Baobab and Twin: the second twin is not saved yet
    await page.getByTestId('gd-save').click();
    await page.getByTestId('gd-found-save').click();
    await expect(page.getByRole('heading', { level: 1, name: name('twin') })).toBeVisible();
    await expect(page.getByText('This may already be listed.')).toHaveCount(0);
    expect(await held()).toBe(3);
    expect((await api('GET', `/admin/gym-directory/records/${first.id}`)).body.listing.duplicates).toEqual([]);
  });

  test('compare and merge from the duplicates list', async ({ page }) => {
    const a = await add('Merge A', { cityId: 'tz-mwanza-city', location: `Plot ${run} Station Road` });
    const b = await add('Merge B', { cityId: 'tz-mwanza-city' });
    // Made alike one at a time, so the warning is answered for neither.
    const r = await api('PATCH', `/admin/gym-directory/records/${b.id}`, { version: b.version, location: `plot ${run}, station road` });
    expect([r.status, r.body.error]).toEqual([409, 'possible_duplicate']);
    const { Client } = backendRequire()('pg');
    const db = new Client({ connectionString: process.env.FITFLEX_E2E_DATABASE_URL }); await db.connect();
    await db.query('UPDATE "Gym" SET location = $1 WHERE id = $2', [`plot ${run}, station road`, b.id]); await db.end();
    await signIn(page);
    await page.goto('/admin/gym-directory');
    await shot(page, '1-list');
    await page.getByTestId('gd-pairs-open').click();
    await page.getByRole('button', { name: new RegExp(`Compare with .*${name('Merge A')}`) }).click();
    const dialog = page.getByTestId('gd-merge');
    await expect(dialog).toContainText('same address');
    await expect(dialog.getByLabel(`Keep ${name('Merge A')}`)).toBeChecked(); // the older one
    await page.getByTestId('gd-merge-confirm').click();
    await expect(dialog.getByText('This is needed')).toBeVisible();
    await page.getByTestId('gd-reason').fill('Same gym');
    await shot(page, '4-merge');
    await page.getByTestId('gd-merge-confirm').click();
    await expect(dialog).toHaveCount(0);
    expect((await api('GET', `/admin/gym-directory/records/${b.id}`)).body.listing.mergedIntoGymId).toBe(a.id);
    await open(page, b.id);
    await expect(page.getByText(`Merged into ${name('Merge A')}. It cannot be edited.`)).toBeVisible();
    await expect(page.getByTestId('gd-name')).toBeDisabled();
    await page.getByRole('button', { name: 'Separate again' }).click();
    await page.getByTestId('gd-reason').fill('Two branches');
    await page.getByTestId('gd-separate-confirm').click();
    await expect(page.getByTestId('gd-name')).toBeEnabled();
  });

  test('photos: who allowed it is needed; add, reorder, edit and remove', async ({ page }) => {
    const l = await add('Photos');
    await signIn(page); await open(page, l.id);
    await expect(page.getByText('No photos yet. A listing can be published without one.')).toBeVisible();
    const items = page.getByTestId('gd-photo-item');
    for (const [i, d] of ['Front entrance', 'Weights area'].entries()) {
      await page.getByTestId('gd-photo-add').click();
      if (!i) { await page.getByTestId('gd-photo-confirm').click(); await expect(page.getByTestId('gd-photo').getByText('This is needed')).toHaveCount(3); }
      await page.getByTestId('gd-photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: picture });
      await page.getByTestId('gd-photo-description').fill(d);
      await page.getByLabel('The gym supplied it').check();
      await page.getByTestId('gd-photo-note').fill('Manager, 2 Dec');
      await page.getByTestId('gd-photo-people').check();
      if (!i) await shot(page, '7-add-photo');
      await page.getByTestId('gd-photo-confirm').click();
      await expect(items).toHaveCount(i + 1);
    }
    await expect(page.getByRole('img', { name: 'Front entrance' })).toBeVisible();
    await page.getByRole('button', { name: 'Move Weights area earlier' }).click();
    await expect(items.first()).toContainText('Weights area');
    await expect(items.first()).toContainText('Main');
    await shot(page, '6-photos');
    // A new permission needs a new note.
    await page.getByRole('button', { name: 'Edit Weights area' }).click();
    await page.getByLabel('FitFlex holds a licence').check();
    await expect(page.getByTestId('gd-photo-note')).toHaveValue('');
    await page.getByTestId('gd-photo-note').fill('Licence 12');
    await page.getByTestId('gd-photo-confirm').click();
    await expect(items.first()).toContainText('FitFlex holds a licence. Licence 12');
    await page.getByRole('button', { name: 'Remove Weights area' }).click();
    await page.getByTestId('gd-reason').fill('The gym asked');
    await page.getByTestId('gd-photo-remove-confirm').click();
    await expect(items).toHaveCount(1);
    // A picture that is not one is refused in words.
    await page.getByTestId('gd-photo-add').click();
    await page.getByTestId('gd-photo-file').setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture') });
    await page.getByTestId('gd-photo-description').fill('x'); await page.getByLabel('The gym supplied it').check(); await page.getByTestId('gd-photo-note').fill('x'); await page.getByTestId('gd-photo-people').check();
    await page.getByTestId('gd-photo-confirm').click();
    await expect(page.getByTestId('gd-photo')).toContainText('This file is not a picture FitFlex can read.');
  });

  test('the list: search, filters, no match, a failed load with a retry, and switched off on the server', async ({ page }) => {
    await add('Finder One', { neighbourhood: 'Ilemela', cityId: 'tz-mwanza-city' }); await add('Finder Two');
    await signIn(page);
    await page.goto('/admin/gym-directory');
    await page.getByTestId('gd-search').fill(`${run} finder`);
    await expect(page.getByTestId('gd-row')).toHaveCount(2);
    await page.getByTestId('gd-area').selectOption({ label: 'Mwanza' });
    await expect(page.getByTestId('gd-row')).toHaveCount(1);
    await page.getByTestId('gd-view-published').click();
    await expect(page.getByText('No listing matches')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByTestId('gd-row').first()).toBeVisible();
    await page.route('**/admin/gym-directory/records*', r => (r.request().resourceType() === 'fetch' ? r.fulfill({ status: 500, json: { error: 'x' } }) : r.continue()));
    await page.goto('/admin/gym-directory');
    await expect(page.getByText('Something went wrong')).toBeVisible();
    await expect(page.getByText('No gyms listed yet')).toHaveCount(0);
    await page.unroute('**/admin/gym-directory/records*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('gd-row').first()).toBeVisible();
    await page.route('**/admin/gym-directory/records*', r => (r.request().resourceType() === 'fetch' ? r.fulfill({ status: 404, json: { error: 'feature_disabled' } }) : r.continue()));
    await page.goto('/admin/gym-directory');
    await expect(page.getByRole('heading', { name: 'Not available yet' })).toBeVisible();
  });

  test('permission: `gyms` alone does not open it, and nothing is asked of the server', async ({ page }) => {
    await signIn(page, { ...STAFF, aclPermissions: ['gyms'] });
    // The overview first: the development server compiles a page on its first visit, which can swallow the redirect to it.
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const asked: string[] = []; page.on('request', r => { if (r.url().startsWith(API) && r.url().includes('/gym-directory/')) asked.push(r.url()); });
    await page.goto('/admin/gym-directory');
    await expect(page).toHaveURL(/\/admin\/$/);
    await expect(page.getByRole('link', { name: 'Gym directory' })).toHaveCount(0);
    expect(asked).toEqual([]);
    expect((await api('GET', '/admin/gym-directory/records', undefined, { ...STAFF, aclPermissions: ['gyms'] })).status).toBe(403);
  });

  test('on a phone: cards, no sideways scroll on any screen, and everything named for a screen reader', async ({ page }) => {
    const l = await add('Phone screen with quite a long gym name to wrap over more than one line');
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page);
    await page.goto('/admin/gym-directory');
    await page.getByTestId('gd-search').fill(`${run} phone`);
    await expect(page.getByTestId('gd-card')).toHaveCount(1);
    await noSidewaysScroll(page); await shot(page, '5-phone');
    await page.getByTestId('gd-card').getByRole('button').click();
    await expect(page.getByTestId('gd-editor')).toBeVisible();
    await noSidewaysScroll(page); await noEmptyTail(page); await shot(page, '9-phone-listing');
    const unnamed = await page.getByTestId('gd-editor').evaluate(root => [...root.querySelectorAll<HTMLElement>('input,select,textarea,button')]
      .filter(e => !(e.getAttribute('aria-label') || (e as HTMLInputElement).labels?.length || e.textContent?.trim())).map(e => e.outerHTML.slice(0, 120)));
    expect(unnamed).toEqual([]);
    // Keyboard only: open the dialog, and the focus comes back to the button that opened it.
    await page.getByTestId('gd-operating-open').focus(); await page.keyboard.press('Enter');
    await expect(page.getByTestId('gd-operating')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gd-operating-open')).toBeFocused();
    expect(l.id).toBeTruthy();
  });

  test('Swahili shows marked placeholders, never a blank', async ({ page }) => {
    await signIn(page, STAFF, 'sw');
    await page.goto('/admin/gym-directory');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('[SW pending review] Gym directory');
    await noSidewaysScroll(page);
  });
});
