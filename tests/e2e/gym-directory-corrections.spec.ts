// Gym directory Phase 2 corrections, on a computer: who may do what, the owner's permission, the dashboard, the map, the
// checking queue, archive, preview and search by ID. A REAL local backend on an isolated test database.
import { expect, test } from '@playwright/test';
import { REP, ROOT, STAFF, act, add, agreed, api, flagOn, get, name, offline, open, run, shot, signIn, sql, digits } from './gym-directory.helpers';

test.skip(!flagOn, 'needs the real backend');
test.beforeEach(({ context }) => offline(context));
const show = async (id: string) => { expect((await agreed(id)).status).toBe(200); expect((await act(id, 'visibility', { listingVisibility: 'published', reason: 'ready' })).status).toBe(200); };

test('a field representative: drafts can be edited and the owner\'s answer recorded; nothing offers publishing, merging or archiving', async ({ page }) => {
  const draft = await add('Rep draft'); const live = await add('Rep live'); await show(live.id);
  await signIn(page, REP); await open(page, draft.id);
  await page.getByTestId('gd-description').fill('Added by the representative');
  await page.getByTestId('gd-save').click();
  // The button is disabled while it saves too: wait for the save to end, or the next click only says "save first".
  await expect(page.getByTestId('gd-save')).toBeDisabled(); await expect(page.getByTestId('gd-save')).not.toHaveAttribute('aria-busy', 'true');
  for (const id of ['gd-visibility', 'gd-archive-open']) await expect(page.getByTestId(id)).toHaveCount(0);
  await page.getByTestId('gd-permission-open').click();
  await page.getByLabel('The owner agreed').check(); await page.getByTestId('gd-said-by').fill('Juma, owner'); await page.getByTestId('gd-said-how').selectOption('visit');
  await page.getByTestId('gd-permission-confirm').click();
  await expect(page.getByTestId('gd-why-not')).toHaveText('It is ready for a directory supervisor to publish.');
  // A published listing is for a supervisor: it can be read, checked and have the owner's answer recorded.
  await open(page, live.id);
  await expect(page.getByText('only a directory supervisor can change it')).toBeVisible();
  await expect(page.getByTestId('gd-name')).toBeDisabled();
  await expect(page.getByTestId('gd-save')).toHaveCount(0);
  await expect(page.getByTestId('gd-checked-open')).toBeVisible();
  await page.goto('/admin/gym-directory?section=list');
  await expect(page.getByTestId('gd-row').first()).toBeVisible();
  await expect(page.getByTestId('gd-pairs-open')).toHaveCount(0);
  // The server says the same, whichever page or tool asks.
  for (const [p, body] of [[`records/${draft.id}/visibility`, { listingVisibility: 'published', reason: 'r' }], [`records/${draft.id}/archive`, { reason: 'r' }], [`records/${draft.id}/merge`, { intoGymId: live.id, reason: 'r' }]] as const) expect((await api('POST', `/admin/gym-directory/${p}`, body, REP)).status).toBe(403);
  expect((await api('POST', `/admin/gyms/${draft.id}/state`, { listingVisibility: 'published', reason: 'r' }, { ...REP, aclPermissions: ['gyms'] })).status).toBe(403);
});

test('when the owner changes their mind the listing is unpublished at once, and cannot be published again', async ({ page }) => {
  const l = await add('Withdrawn'); await show(l.id);
  await signIn(page); await open(page, l.id);
  await expect(page.getByTestId('gd-visibility')).toHaveText('Unpublish');
  await page.getByTestId('gd-permission-open').click();
  await page.getByLabel('The owner changed their mind').check();
  await expect(page.getByTestId('gd-permission')).toContainText('Saving this unpublishes it at once.');
  await page.getByTestId('gd-said-by').fill('Asha Mushi, owner'); await page.getByTestId('gd-said-how').selectOption('message');
  await page.getByTestId('gd-permission-confirm').click();
  await expect(page.getByTestId('gd-visibility')).toHaveText('Publish');
  await expect(page.getByTestId('gd-visibility')).toBeDisabled();
  await expect(page.getByTestId('gd-why-not')).toContainText('The owner changed their mind.');
  expect((await get(l.id)).listingVisibility).toBe('unlisted');
  await shot(page, '11-withdrawn');
});

test('overview: listings and partner gyms are counted apart, and a count opens its records', async ({ page }) => {
  await add('Counted', { adminRegionId: 'tzr-dodoma' });
  const made = await api('POST', '/admin/gyms', { name: name('Partner'), tier: 'standard', location: 'Arusha', perVisitRate: 5000, commissionRate: 12, coordinates: { lat: -3.3731, lng: 36.6858 } }, ROOT);
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  const o = (await api('GET', '/admin/gym-directory/overview')).body;
  await signIn(page); await page.goto('/admin/gym-directory');
  const count = (id: string) => page.getByTestId(`gd-count-${id}`).locator('span').first();
  await expect(count('total')).toHaveText(String(o.listings.total));
  await expect(count('draft')).toHaveText(String(o.listings.draft));
  await expect(count('due')).toHaveText(String(o.verification.never + o.verification.overdue));
  await expect(page.getByTestId('gd-partners')).toContainText('Counted apart from the listings above');
  await expect(page.getByRole('region', { name: 'By region' }).getByRole('row', { name: /Dodoma/ })).toBeVisible();
  await expect(page.getByText(`Active partners with no area filled in, not counted here: ${o.coverage.activePartnersWithoutRegion}`).first()).toBeVisible();
  await shot(page, '12-overview');
  await page.getByTestId('gd-count-draft').click();
  await expect(page).toHaveURL(/section=list/);
  await expect(page.getByTestId('gd-view-draft')).toHaveAttribute('aria-pressed', 'true');
});

test('map: kinds are told apart, filters narrow it, a marker opens the record, and gyms without a pin are listed', async ({ page }) => {
  const at = (lat: number, lng: number) => ({ coordinates: { lat, lng } });
  const pinned = await add('Map Stone Town', { adminDistrictId: 'tzd-mjini-magharibi-zanzibar-city', ...at(-6.1622, 39.1921) }); await add('Map nowhere', { adminRegionId: 'tzr-mjini-magharibi' });
  const closed = await add('Map closed', { adminDistrictId: 'tzd-arusha-arusha-city', ...at(-3.3869, 36.683) }); await act(closed.id, 'operating', { operatingStatus: 'temporarily_closed', reason: 'Repairs' });
  await signIn(page); await page.goto('/admin/gym-directory?section=map');
  await page.getByTestId('gd-map-region').selectOption('tzr-mjini-magharibi');
  await expect(page.getByTestId('gd-map-list')).toContainText(name('Map Stone Town'));
  await expect(page.getByTestId('gd-map-list')).not.toContainText(name('Map closed'));
  await expect(page.getByTestId('gd-map-missing')).toContainText(name('Map nowhere'));
  await page.getByTestId('gd-map-region').selectOption('');
  await page.getByTestId('gd-map-operating').selectOption('temporarily_closed');
  await expect(page.getByTestId('gd-map-list')).toContainText(name('Map closed'));
  await expect(page.getByTestId('gd-map-list')).not.toContainText(name('Map Stone Town'));
  await page.getByTestId('gd-map-operating').selectOption('');
  await page.getByTestId('gd-map-commercial').selectOption('active');
  await expect(page.getByTestId('gd-map-list').or(page.getByText('No gym matches.'))).not.toContainText(name('Map'));
  await page.getByTestId('gd-map-commercial').selectOption('');
  await shot(page, '13-map');
  // One gym left in view: its own marker, by keyboard.
  await page.getByTestId('gd-map-region').selectOption('tzr-mjini-magharibi'); await page.getByTestId('gd-map-kind').selectOption('draft');
  const marker = page.getByTestId('gd-map').getByRole('button', { name: `${name('Map Stone Town')}, Draft listing` });
  for (let i = 0; i < 8 && !(await marker.count()); i++) { await page.getByTestId('gd-map').getByRole('button', { name: /gyms here/ }).first().click(); await page.waitForTimeout(500); }
  await marker.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: name('Map Stone Town') })).toBeVisible();
  expect(page.url()).toContain(pinned.id);
});

test('checking queue: never checked and overdue, with dates and who; marking one clears it and is kept in the history', async ({ page }) => {
  const old = await add('Checked long ago', { checkedToday: true });
  await sql('UPDATE "Gym" SET "infoVerifiedAt" = $1 WHERE id = $2', ['2026-01-10T09:00:00.000Z', old.id]);
  await signIn(page); await page.goto('/admin/gym-directory?section=check');
  await expect(page.getByText('Nothing is unpublished or deleted when a check is late.')).toBeVisible();
  await page.getByTestId('gd-queue-overdue').click();
  const row = page.getByTestId('gd-queue-row').filter({ hasText: name('Checked long ago') });
  await expect(row).toContainText('Overdue'); await expect(row).toContainText('10 Jan 2026'); await expect(row).toContainText('10 Jul 2026'); await expect(row).not.toContainText('Nobody yet');
  await page.getByTestId('gd-queue-due').click(); await expect(page.getByTestId('gd-queue-row').first()).toBeVisible(); await shot(page, '14-queue');
  await page.getByTestId('gd-queue-overdue').click();
  await row.getByRole('button', { name: /checked today/ }).click();
  await page.getByTestId('gd-checked-note').fill('Called the front desk');
  await page.getByTestId('gd-checked-confirm').click();
  await expect(row).toHaveCount(0);
  await open(page, old.id);
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByTestId('gd-history')).toContainText('Called the front desk');
  await page.getByTestId('gd-history-checked').click();
  await expect(page.getByTestId('gd-history').locator(':scope > li')).toHaveCount(2); // when it was added, and now
  expect((await get(old.id)).verification.status).toBe('ok');
});

test('archive takes a listing away and restore brings it back unpublished', async ({ page }) => {
  const l = await add('Archive me'); await show(l.id);
  await signIn(page); await open(page, l.id);
  await page.getByTestId('gd-archive-open').click();
  await page.getByTestId('gd-reason').fill('Added by mistake');
  await page.getByTestId('gd-archive-confirm').click();
  await expect(page.getByText('Archived: Added by mistake')).toBeVisible();
  await expect(page.getByTestId('gd-name')).toBeDisabled();
  await page.goto('/admin/gym-directory?section=list');
  await page.getByTestId('gd-search').fill(name('Archive me')); await expect(page.getByTestId('gd-row')).toHaveCount(0);
  await page.getByTestId('gd-view-archived').click(); await expect(page.getByTestId('gd-row')).toHaveCount(1);
  await open(page, l.id);
  await page.getByTestId('gd-restore-open').click(); await page.getByTestId('gd-reason').fill('It is a real gym'); await page.getByTestId('gd-restore-confirm').click();
  await expect(page.getByTestId('gd-name')).toBeEnabled();
  expect((await get(l.id)).listingVisibility).not.toBe('published');
});

test('social links, internal notes, search by ID, and a preview without anything internal', async ({ page }) => {
  const l = await add('Preview', { adminDistrictId: 'tzd-mjini-magharibi-zanzibar-city', neighbourhood: 'Mlandege' });
  await signIn(page); await page.goto('/admin/gym-directory?section=list');
  await page.getByTestId('gd-search').fill(l.id); await expect(page.getByTestId('gd-row')).toHaveCount(1);
  await page.getByTestId('gd-row').getByRole('button').first().click();
  // UAT 17 Dec: the refused box is the only one marked, and the messages name it (Facebook here, with a good Instagram).
  await page.getByTestId('gd-social-instagram').fill(`@e2e_${run}`);
  await page.getByTestId('gd-social-facebook').fill('@Mfano Gym Mbweni');
  await page.getByTestId('gd-save').click();
  await expect(page.getByTestId('gd-social-error')).toHaveText("Facebook: use a link to the gym's own page, or @name with no spaces.");
  await expect(page.getByText('Check Facebook, then save again.')).toBeVisible();
  await expect(page.getByTestId('gd-social-facebook')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('gd-social-instagram')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByTestId('gd-social-facebook')).toBeFocused();
  await shot(page, '15a-social-error');
  // A WhatsApp number as people write it is kept as its wa.me link.
  await page.getByTestId('gd-social-facebook').fill('');
  await page.getByTestId('gd-social-whatsapp').fill(`0712 ${digits.slice(0, 3)} ${digits.slice(3)}`);
  await page.getByTestId('gd-internalNotes').fill('Ask for the new manager');
  await page.getByTestId('gd-save').click();
  await expect(page.getByTestId('gd-social-instagram')).toHaveValue(new RegExp(`instagram\\.com/e2e_${run}`));
  await expect(page.getByTestId('gd-social-whatsapp')).toHaveValue(`https://wa.me/255712${digits}`);
  await page.getByTestId('gd-preview-open').click();
  const preview = page.getByTestId('gd-preview');
  await expect(preview).toContainText('Mlandege'); await expect(preview).toContainText('Information only');
  // The addresses themselves, not just the site names.
  const social = page.getByTestId('gd-preview-social');
  await expect(social).toContainText(`Instagram: instagram.com/e2e_${run}`); await expect(social).toContainText(`WhatsApp: wa.me/255712${digits}`);
  await expect(social.getByRole('link', { name: `instagram.com/e2e_${run}` })).toHaveAttribute('href', `https://www.instagram.com/e2e_${run}`);
  await expect(social.getByRole('link').first()).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(preview).not.toContainText(/Ask for the new manager|Visited by staff/);
  await shot(page, '15-preview');
});

test('the scopes on the users page: adding drafts and supervising are separate', async ({ page }) => {
  await signIn(page, ROOT); await page.goto('/admin/users');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /add|new|create/i }).first().click();
  await expect(page.getByText('Gym directory: add and edit drafts').first()).toBeVisible();
  await expect(page.getByText('Gym directory: publish, merge and archive').first()).toBeVisible();
  expect(STAFF.aclPermissions).toEqual(['directory_manage']);
});

test('national areas: every region of Tanzania, districts follow the region, and the area is saved with the listing', async ({ page }) => {
  await signIn(page); await page.goto('/admin/gym-directory?listing=new');
  const region = page.getByTestId('gd-region');
  await expect(region.locator('optgroup')).toHaveCount(2);
  await expect(region.locator('optgroup').nth(0).locator('option')).toHaveCount(26); // Tanzania Bara
  await expect(region.locator('optgroup').nth(1).locator('option')).toHaveCount(5); // Zanzibar
  await expect(page.getByTestId('gd-district')).toBeDisabled();
  await page.getByTestId('gd-name').fill(name('Kagera'));
  await region.selectOption({ label: 'Kagera' });
  await page.getByTestId('gd-district').selectOption({ label: 'Bukoba City' });
  await expect(page.getByTestId('gd-ward')).toHaveCount(0); // no wards loaded for this district yet
  await page.getByTestId('gd-infoSource').fill('Visited by staff');
  await page.getByTestId('gd-save').click();
  const stored = async () => (await sql(`SELECT "adminRegionId", "adminDistrictId", "regionId" FROM "Gym" WHERE name = $1`, [name('Kagera')])).rows[0] ?? null;
  // Saved in the directory's own areas; the targeting area (used by promotions and the shop) is left empty.
  await expect.poll(stored).toEqual({ adminRegionId: 'tzr-kagera', adminDistrictId: 'tzd-kagera-bukoba-city', regionId: null });
  await expect(page.getByTestId('gd-editor')).toBeVisible();
  // The editor reloads the saved listing after the first save; wait for it, or the reload puts Kagera back.
  await expect(page.getByTestId('gd-district')).toHaveValue('tzd-kagera-bukoba-city');
  // Changing the region clears the district.
  await region.selectOption({ label: 'Pemba South' });
  await expect(page.getByTestId('gd-district')).toHaveValue('');
  await expect(page.getByTestId('gd-district').locator('option')).toHaveCount(3);
});

// Quick Add draft recovery (owner approval 2026-12-15): a refresh or a closed tab brings back an unsent gym on this device,
// for the same person only; nothing private is kept; saving again can never make a second gym; drafts go on save, discard,
// sign-out and after 24 hours.
const DRAFT = 'fitflex.gd.quickDraft.v1.';
const quick = async (page: import('@playwright/test').Page) => { await page.goto('/admin/gym-directory?listing=quick'); await expect(page.getByTestId('gd-q-name')).toBeVisible(); };
let quickN = 0;
async function fillQuick(page: import('@playwright/test').Page, s: string) {
  quickN += 1; // each gym its own phone and address, or the earlier ones are (rightly) offered as duplicates
  await page.getByTestId('gd-q-name').fill(name(s)); await page.getByTestId('gd-q-region').selectOption('tzr-mjini-magharibi');
  await page.getByTestId('gd-q-area').fill('Mwanakwerekwe'); await page.getByTestId('gd-q-source').selectOption('visit');
  await page.getByTestId('gd-q-phone').fill(`0712 ${digits.slice(3)} 1${String(quickN).padStart(2, '0')}`); await page.getByTestId('gd-q-notes').fill('PRIVATE owner mobile');
  await page.getByTestId('gd-q-location').fill(`Behind the market, stall ${quickN} ${run}`);
}
const stored = (page: import('@playwright/test').Page, who: string) => page.evaluate(k => localStorage.getItem(k), `${DRAFT}${who}`);

test('Quick Add: a refresh brings the unsent gym back, without the phone, notes, photo or owner\'s answer; saving clears it', async ({ page }) => {
  await signIn(page, REP); await quick(page);
  await fillQuick(page, 'Draft back');
  await expect.poll(() => stored(page, REP.sub)).toContain(name('Draft back'));
  const kept = (await stored(page, REP.sub))!;
  for (const secret of ['0712', 'PRIVATE', 'saidBy', 'notes', 'phone']) expect(kept).not.toContain(secret);
  await page.reload(); await expect(page.getByTestId('gd-q-name')).toBeVisible();
  await expect(page.getByTestId('gd-q-restored')).toContainText('was brought back');
  await expect(page.getByTestId('gd-q-name')).toHaveValue(name('Draft back'));
  await expect(page.getByTestId('gd-q-area')).toHaveValue('Mwanakwerekwe');
  await expect(page.getByTestId('gd-q-location')).toHaveValue(/^Behind the market, stall/);
  await expect(page.getByTestId('gd-q-phone')).toHaveValue(''); await expect(page.getByTestId('gd-q-notes')).toHaveValue('');
  await shot(page, 'q1-draft-restored');
  await page.getByTestId('gd-q-save').click();
  await expect(page.getByTestId('gd-quick-done')).toBeVisible();
  expect(await stored(page, REP.sub)).toBeNull();
});

test('Quick Add: a save that reached the server but lost its answer, then a refresh, gives the same gym, not a second one', async ({ page }) => {
  await signIn(page, REP); await quick(page);
  await fillQuick(page, 'Lost answer');
  await expect.poll(() => stored(page, REP.sub)).toContain(name('Lost answer'));
  // The server saves it; the answer never reaches the browser.
  await page.route('**/admin/gym-directory/records', async (r) => { if (r.request().method() === 'POST') { await r.fetch(); await r.abort('connectionreset'); } else await r.continue(); });
  await page.getByTestId('gd-q-save').click();
  await expect(page.getByText('No connection')).toBeVisible();
  await page.unroute('**/admin/gym-directory/records');
  await page.reload(); await expect(page.getByTestId('gd-q-restored')).toBeVisible();
  await page.getByTestId('gd-q-save').click();
  await expect(page.getByTestId('gd-quick-done')).toBeVisible();
  const found = (await api('GET', `/admin/gym-directory/records?q=${encodeURIComponent(name('Lost answer'))}`)).body.items as { id: string }[];
  expect(found).toHaveLength(1);
});

test('Quick Add drafts: one person never sees another\'s; discard, sign-out and 24 hours remove them', async ({ page, context }) => {
  await signIn(page, REP); await quick(page);
  await fillQuick(page, 'Rep only');
  await expect.poll(() => stored(page, REP.sub)).toContain(name('Rep only'));
  // Another person on the same browser: nothing comes back for them.
  const other = await context.newPage(); await signIn(other, STAFF); await quick(other);
  await expect(other.getByTestId('gd-q-restored')).toHaveCount(0); await expect(other.getByTestId('gd-q-name')).toHaveValue('');
  await other.close();
  // Discard.
  await page.reload(); await expect(page.getByTestId('gd-q-restored')).toBeVisible();
  page.once('dialog', d => d.accept()); await page.getByTestId('gd-q-discard').click();
  await expect(page.getByTestId('gd-q-name')).toHaveValue(''); await expect.poll(() => stored(page, REP.sub)).toBeNull();
  // Older than 24 hours: not brought back, and removed.
  await page.evaluate(([k, d]) => localStorage.setItem(k, d), [`${DRAFT}${REP.sub}`, JSON.stringify({ userId: REP.sub, savedAt: new Date(Date.now() - 25 * 3600e3).toISOString(), requestId: 'abcdefgh1234', name: 'Old', place: {}, neighbourhood: '', source: '', sourceOther: '', location: '', checked: false, at: null })] as const);
  await page.reload(); await expect(page.getByTestId('gd-q-name')).toBeVisible();
  await expect(page.getByTestId('gd-q-restored')).toHaveCount(0); expect(await stored(page, REP.sub)).toBeNull();
  // Signing out removes every draft on the device.
  await fillQuick(page, 'Before sign out');
  await expect.poll(() => stored(page, REP.sub)).toContain(name('Before sign out'));
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  expect(await page.evaluate(p => Object.keys(localStorage).filter(k => k.startsWith(p)).length, DRAFT)).toBe(0);
});

test('Zanzibar: Magharibi A and B are offered; the retired "Zanzibar West" stays on a gym that has it but is never offered', async ({ page }) => {
  const l = await add('Zanzibar West', { adminDistrictId: 'tzd-mjini-magharibi-magharibi-a' });
  await sql(`UPDATE "Gym" SET "adminDistrictId" = 'tzd-mjini-magharibi-zanzibar-west' WHERE id = $1`, [l.id]);
  await signIn(page); await open(page, l.id);
  const district = page.getByTestId('gd-district');
  await expect(district).toHaveValue('tzd-mjini-magharibi-zanzibar-west');
  await expect(district.locator('option:checked')).toHaveText('Zanzibar West (no longer used)');
  await expect(page.getByTestId('gd-district-retired')).toBeVisible();
  // Saving something else keeps it; choosing a current district clears the note.
  await page.getByTestId('gd-description').fill('Edited');
  await page.getByTestId('gd-save').click();
  // The button is disabled while saving too: wait for the save to end, or its answer would undo the next choice.
  await expect(page.getByTestId('gd-save')).toBeDisabled(); await expect(page.getByTestId('gd-save')).not.toHaveAttribute('aria-busy', 'true');
  expect((await sql(`SELECT "adminDistrictId" FROM "Gym" WHERE id = $1`, [l.id])).rows[0].adminDistrictId).toBe('tzd-mjini-magharibi-zanzibar-west');
  await district.selectOption({ label: 'Magharibi B' });
  await expect(page.getByTestId('gd-district-retired')).toHaveCount(0);
  await expect(district.locator('option', { hasText: 'Zanzibar West' })).toHaveCount(0);
  // A new listing is offered the three current districts only.
  await page.goto('/admin/gym-directory?listing=new');
  await page.getByTestId('gd-region').selectOption({ label: 'Mjini Magharibi' });
  await expect(page.getByTestId('gd-district').locator('option')).toHaveText(['Not set', 'Magharibi A', 'Magharibi B', 'Zanzibar City']);
});
