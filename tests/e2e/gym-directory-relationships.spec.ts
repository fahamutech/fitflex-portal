// Partner relationships P1 (/admin/partner-relationships): prospects, inbox, links, pipeline, follow-ups, who sees what. A REAL local
// backend on an isolated test database (playwright.gym-directory.config.ts); with the flag off, the portal alone.
import { expect, test, type Page } from '@playwright/test';
import { digits, add, agreed, act as onListing, api, flagOn, name, noSidewaysScroll, offline, signIn, sql } from './gym-directory.helpers';
import { ASHA, BEN, BOSS, OTHER, act, day, is, openOne, page0, people, prospect, read, save, selfRegistered, tall as shot, verify } from './gym-directory-relationships.helpers';

test.beforeEach(async ({ context }) => { await offline(context); });
/** No untranslated key; every control has a name, every id is used once, and the page has one main heading. (No accessibility library: none is installed.) */
async function sound(page: Page) {
  expect(await page.locator('main').innerText()).not.toMatch(/\bprel\.[a-z]/);
  const wrong = await page.locator('main').evaluate((main) => {
    const text = (id: string | null) => (id ?? '').split(' ').map(i => document.getElementById(i)?.textContent ?? '').join('').trim();
    const named = (e: Element) => e.getAttribute('aria-label') || text(e.getAttribute('aria-labelledby')) || (e as HTMLInputElement).labels?.[0]?.textContent?.trim() || (e.matches('input,select,textarea') ? '' : e.textContent?.trim());
    const ids = [...main.querySelectorAll('[id]')].map(e => e.id);
    return [...[...main.querySelectorAll('button,a,input,select,textarea,summary')].filter(e => !named(e)).map(e => `no name: ${e.outerHTML.slice(0, 160)}`), ...ids.filter((x, n) => ids.indexOf(x) !== n).map(x => `id twice: ${x}`), ...(main.querySelectorAll('h1').length === 1 ? [] : ['not one h1'])];
  });
  expect(wrong).toEqual([]);
}

test.describe('flag off', () => {
  test.skip(flagOn, 'the flag-off build only');
  test('no page, no menu item, no permission to give, no request', async ({ page }) => {
    const asked: string[] = []; page.on('request', r => { if (r.url().startsWith('http://127.0.0.1:9/') && r.url().includes('partner-relationships')) asked.push(r.url()); });
    await signIn(page, { ...BOSS, portalUser: false }); await page.goto(page0); await expect(page.getByTestId('prel-do-add')).toHaveCount(0); await expect(page.getByRole('heading', { name: 'Partner relationships' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Partner relationships' })).toHaveCount(0);
    await page.goto('/admin/users'); await expect(page.getByText('Partner relationships: own and unassigned')).toHaveCount(0); expect(asked).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs the real backend');
  test.beforeAll(people);

  test('a business with no listing: added, contacted, planned, moved on', async ({ page }) => {
    await signIn(page, ASHA); await page.goto('/admin/partner-relationships'); await expect(page.getByRole('tab', { name: 'Follow-ups' })).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('prel-do-add').click(); await save(page, 'prel-add'); await expect(page.getByText('This is needed')).toHaveCount(2); // name and source
    await page.getByTestId('prel-name').fill(name('Bahari Gym')); await page.getByTestId('prel-add-region').selectOption({ index: 3 }); await page.getByTestId('prel-source').selectOption('referral'); await page.getByTestId('prel-source-ref').fill('A trainer we know'); await page.getByTestId('prel-branches').fill('2');
    await shot(page, 'p1-01-add-business'); await save(page, 'prel-add');
    await expect(page.getByTestId('prel-detail')).toBeVisible(); await expect(page.getByRole('heading', { level: 1, name: name('Bahari Gym') })).toBeVisible(); await expect(page.getByTestId('prel-about')).toContainText('Referral. A trainer we know');
    await page.getByTestId('prel-do-contact').click(); await page.getByTestId('prel-person-name').fill('Test Owner'); await page.getByTestId('prel-person-phone').fill('0713 000 111'); await page.getByTestId('prel-person-may').selectOption('yes'); await save(page, 'prel-person'); await expect(page.getByText('This is needed')).toHaveCount(2); // where the details came from, and why we may contact them
    await page.getByTestId('prel-person-source').selectOption('the_person'); await page.getByTestId('prel-person-basis').fill('Said so during a visit'); await save(page, 'prel-person'); await expect(page.getByTestId('prel-contact-row')).toContainText('+255713000111');
    await page.getByTestId('prel-do-follow').click(); await page.getByTestId('prel-due').fill(day(2)); await save(page, 'prel-follow'); await expect(page.getByTestId('prel-task-row')).toHaveCount(1);
    await page.getByTestId('prel-do-activity').click(); await page.getByTestId('prel-answer').selectOption('interested'); await page.getByTestId('prel-note').fill('Asked how passes work'); await page.getByTestId('prel-which').selectOption({ index: 1 }); await shot(page, 'p1-02-record-activity'); await save(page, 'prel-activity');
    await expect(page.getByTestId('prel-next')).toContainText('No follow-up planned.'); await expect(page.getByTestId('prel-history')).toContainText('Asked how passes work');
    await page.getByTestId('prel-do-stage').click(); await expect(page.getByRole('radio', { name: 'Converted' })).toHaveCount(0); await page.getByLabel('Meeting or demo').check(); await save(page, 'prel-stage'); await expect(page.getByText('This is needed')).toBeVisible(); // two stages skipped
    await page.getByTestId('prel-reason').fill('They invited us'); await save(page, 'prel-stage'); await expect(page.getByTestId('prel-history')).toContainText('Stage: Identified to Meeting or demo');
    await sound(page); await shot(page, 'p1-03-relationship');
  });

  test('correcting keeps the first entry; a refusal marks the person', async ({ page }) => {
    const r = await prospect('Correct Gym'); await act(r.id, 'contacts', { requestId: crypto.randomUUID(), role: 'manager', source: 'the_person', name: 'Test Manager', phone: '0713000222' }); await act(r.id, 'activities', { requestId: crypto.randomUUID(), kind: 'call', responseStatus: 'interested', note: 'Said yes' });
    await signIn(page, ASHA); await openOne(page, r.id); await page.getByRole('button', { name: /^Correct: Call/ }).click(); await page.getByTestId('prel-contact').selectOption({ index: 1 }); await page.getByTestId('prel-answer').selectOption('refused'); await expect(page.getByText('This person will be marked')).toBeVisible();
    await page.getByTestId('prel-note').fill('It was a no'); await save(page, 'prel-activity'); const history = page.getByTestId('prel-history');
    await expect(history).toContainText('Correction: Call'); await expect(history).toContainText('Corrected later'); await expect(history).toContainText('Said yes'); await expect(page.getByTestId('prel-contact-row')).toContainText('No. Do not contact'); await expect(page.getByTestId('prel-contact-row').getByRole('link')).toHaveCount(0);
  });

  test('inbox: a listing and a self-registered gym, shown as they are; added once, linked once', async ({ page }) => {
    const draft = await add('Kijani Draft'); const own = await selfRegistered('Kijani Self'); await signIn(page, ASHA); await page.goto(`${page0}?view=inbox`); await page.getByTestId('prel-inbox-search').fill(name('Kijani'));
    const rows = page.getByTestId('prel-inbox-row'); await expect(rows).toHaveCount(2); await expect(rows.first()).toContainText('Registered by the owner'); await expect(rows.first()).toContainText('Owner not verified'); await sound(page); await shot(page, 'p1-04-inbox');
    await page.getByRole('button', { name: `Review ${own.name}` }).click(); const review = page.getByTestId('prel-review'); await expect(review).toContainText('Open for business, but the owner is not verified.'); await expect(review).toContainText('It opened by registering itself');
    await is(page, 'directory_draft', 'na'); await is(page, 'ownership_verified', 'not'); await is(page, 'partner_activated', 'not'); await is(page, 'bookable', 'now'); await shot(page, 'p1-05-self-registered-gym');
    await page.getByTestId('prel-review-add').click(); await expect(page.getByTestId('prel-source')).toHaveValue('self_registration'); await save(page, 'prel-add'); await expect(page.getByTestId('prel-gym')).toContainText('Not activated');
    await page.getByTestId('prel-do-stage').click(); await expect(page.getByTestId('prel-stage')).toContainText('Converted can be chosen when every place is activated'); await page.keyboard.press('Escape');
    await page.goto(`${page0}?view=inbox`); await page.getByTestId('prel-inbox-search').fill(name('Kijani')); await expect(rows).toHaveCount(1);
    // The listing goes under a relationship that is already there.
    const r = await prospect('Msitu'); await page.getByRole('button', { name: `Review ${draft.name}` }).click(); await page.getByTestId('prel-review-link').click(); await page.getByTestId('prel-link-to-search').fill(name('Msitu')); await page.getByRole('radio', { name: name('Msitu') }).check(); await save(page, 'prel-link-to');
    await expect(page.getByTestId('prel-detail')).toBeVisible(); expect((await read(r.id)).gyms.map((g: { id: string }) => g.id)).toEqual([draft.id]);
    // Someone else cannot take the same gym.
    const other = await prospect('Msitu Two', BEN); expect((await act(other.id, 'links', { gymId: draft.id }, BEN)).body).toMatchObject({ error: 'gym_already_linked', officer: 'Asha Officer', relationshipId: null });
  });

  test('contacts: the source stays, a mistake is corrected, and a "no" holds', async ({ page }) => {
    const r = await prospect('Upepo Gym'); const other = await prospect('Upepo Two', BEN); await signIn(page, ASHA); await openOne(page, r.id); const row = page.getByTestId('prel-contact-row');
    await page.getByTestId('prel-do-contact').click(); await page.getByTestId('prel-person-name').fill('Halma'); await page.getByTestId('prel-person-phone').fill(`+447700${digits}`); await page.getByTestId('prel-person-source').selectOption('referral'); await save(page, 'prel-person');
    await expect(row).toContainText('Details from: Someone who introduced them'); await expect(row.getByRole('link')).toHaveCount(1);
    await row.getByRole('button', { name: 'Edit Halma' }).click(); await expect(page.getByTestId('prel-person-source')).toHaveCount(0); await page.getByTestId('prel-person-name').fill('Halima'); await page.getByTestId('prel-person-may').selectOption('no'); await save(page, 'prel-person');
    await expect(row).toContainText('Halima'); await expect(row).toContainText('No. Do not contact'); await expect(row.getByRole('link')).toHaveCount(0); await shot(page, 'p1-15-do-not-contact');
    await row.getByRole('button', { name: 'Edit Halima' }).click(); await expect(page.getByTestId('prel-person-may').locator('option')).toHaveCount(2); await page.keyboard.press('Escape');
    await page.getByTestId('prel-do-follow').click(); await page.getByTestId('prel-due').fill(day(1)); await save(page, 'prel-follow'); await expect(page.getByText('Everyone here asked us to stop.')).toBeVisible(); await page.getByTestId('prel-task').selectOption('other'); await save(page, 'prel-follow'); await expect(page.getByTestId('prel-task-row')).toHaveCount(1);
    // A colleague is told, without learning whose number it is or where.
    const again = await act(other.id, 'contacts', { requestId: crypto.randomUUID(), role: 'owner', name: 'Someone', phone: `+447700${digits}`, source: 'public_information' }, BEN); expect([again.status, again.body.field, again.body.reason]).toEqual([400, 'mayContact', 'asked_to_stop']); expect(JSON.stringify(again.body)).not.toContain('Upepo');
  });

  test('the first transaction says what is recorded and what is not; it is never called revenue', async ({ page }) => {
    const gym = await selfRegistered('Fedha Gym', true); const r = await prospect('Fedha', ASHA, { gymId: gym.id, name: undefined }); const member = `${gym.id}_member`;
    await sql(`INSERT INTO "User" (id, "userType", "displayName", "updatedAt") VALUES ($1, 'member', 'E2E Member', now())`, [member]);
    await sql(`INSERT INTO "PaymentRequest" (id, "memberId", "gymId", "amountTzs", status, provider, "requestedAt", "decidedAt") VALUES ($1, $2, $3, 7777, 'approved', 'manual', '2026-12-20T09:00:00Z', '2026-12-20T09:00:00Z')`, [`pay_${gym.id}`, member, gym.id]);
    await signIn(page, ASHA); await openOne(page, r.id); const card = page.getByTestId('prel-gym'); const step = page.getByTestId('prel-ms-first_transaction');
    await expect(step).toContainText('First qualifying commercial transaction'); await step.locator('summary').click(); const says = (k: string, v: string) => expect(page.getByTestId(`prel-ev-${k}`)).toContainText(v);
    await says('successful_payment', 'Gym plan, 20 Dec 2026'); await says('monetized_transaction', 'Not recorded'); await says('approved_settlement', 'None'); await says('recognized_revenue', 'Not recorded');
    await expect(step).toContainText('Neither counts as FitFlex revenue.'); await expect(card).not.toContainText('7,777'); await expect(card).not.toContainText('First revenue'); await sound(page); await shot(page, 'p1-16-first-transaction');
  });

  test('keyboard only: views, a dialog that keeps and gives back the focus, a gym opened and closed', async ({ page }) => {
    const gym = await selfRegistered('Kibodi Gym'); const r = await prospect('Kibodi', ASHA, { gymId: gym.id, name: undefined }); await signIn(page, ASHA); await page.goto('/admin/partner-relationships'); await expect(page.getByTestId('prel-do-add')).toBeVisible();
    const focused = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; const c = getComputedStyle(e); return { id: e.dataset.testid ?? '', role: e.getAttribute('role'), text: e.textContent ?? '', shown: (c.outlineStyle !== 'none' && c.outlineWidth !== '0px') || c.boxShadow !== 'none', inDialog: !!e.closest('[role=dialog]') }; });
    const tabTo = async (want: (f: Awaited<ReturnType<typeof focused>>) => boolean, max = 120) => { for (let i = 0; i < max; i += 1) { await page.keyboard.press('Tab'); const f = await focused(); if (want(f)) return f; } throw new Error('not reachable with Tab'); };
    expect((await tabTo(f => f.id === 'prel-do-add')).shown).toBe(true); await page.keyboard.press('Enter'); await expect(page.getByRole('dialog')).toBeVisible(); await expect.poll(async () => (await focused()).inDialog).toBe(true);
    for (let i = 0; i < 25; i += 1) { await page.keyboard.press('Tab'); expect((await focused()).inDialog).toBe(true); }
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect.poll(async () => (await focused()).id).toBe('prel-do-add');
    expect((await tabTo(f => f.role === 'tab')).shown).toBe(true); await page.keyboard.press('ArrowRight'); await expect(page.getByRole('tab', { selected: true })).not.toHaveText('Follow-ups');
    await openOne(page, r.id); await tabTo(f => f.text.includes(gym.name) && f.text.includes('ctivated')); // one gym: open from the start
    await page.keyboard.press('Enter'); await expect(page.getByTestId('prel-ms-first_transaction')).toBeHidden(); await page.keyboard.press('Enter'); await expect(page.getByTestId('prel-ms-first_transaction')).toBeVisible();
    await tabTo(f => f.id === 'prel-do-contact'); await page.keyboard.press('Enter'); await expect(page.getByTestId('prel-person-name')).toBeVisible(); await tabTo(f => f.id === 'prel-person-name', 30); await page.keyboard.type('Typed Person'); await tabTo(f => f.id === 'prel-person-source'); await page.keyboard.press('T'); await tabTo(f => f.id === 'prel-person-confirm'); await page.keyboard.press('Enter'); await expect(page.getByTestId('prel-contact-row')).toContainText('Typed Person');
  });

  test('two branches keep their own milestones; converted waits for both; a suspension keeps the past', async ({ page }) => {
    const [a, b] = [await selfRegistered('Mto One', true), await selfRegistered('Mto Two')]; const r = await prospect('Mto Fitness'); await signIn(page, ASHA); await openOne(page, r.id);
    await page.getByTestId('prel-do-link').click(); await page.getByTestId('prel-link-search').fill(name('Mto')); await page.getByRole('radio', { name: a.name }).check(); await save(page, 'prel-link'); await expect(page.getByTestId('prel-gym')).toHaveCount(1); await act(r.id, 'links', { gymId: b.id });
    await page.reload(); const gyms = page.getByTestId('prel-gym'); await expect(gyms).toHaveCount(2); await expect(gyms.nth(0)).toContainText('Activated'); await expect(gyms.nth(1)).toContainText('Not activated'); await expect(page.getByTestId('prel-conversion')).toHaveText('1 of 2 places activated');
    await gyms.nth(0).locator('summary').click(); await gyms.nth(1).locator('summary').click(); await sound(page); await shot(page, 'p1-06-two-branches');
    await verify(b.owner); await page.reload(); await expect(page.getByTestId('prel-conversion')).toHaveText('All 2 places activated'); await page.getByTestId('prel-do-stage').click(); await page.getByLabel('Converted').check(); await save(page, 'prel-stage'); await expect(page.getByTestId('prel-history')).toContainText('to Converted');
    await sql(`UPDATE "Gym" SET "commercialStatus" = 'suspended', "stateChangedAt" = now() WHERE id = $1`, [a.id]); await page.reload(); await expect(page.getByTestId('prel-conversion')).toHaveText('1 of 2 places activated'); await gyms.nth(0).locator('summary').click();
    await expect(gyms.nth(0).getByTestId('prel-ms-partner_activated')).toHaveAttribute('data-is', 'was'); await expect(gyms.nth(0)).toContainText('Suspended now.'); await expect(page.getByTestId('prel-about')).toContainText('Converted on'); await shot(page, 'p1-07-suspended-branch');
  });

  test('the milestones follow a listing: permission, then published', async ({ page }) => {
    const l = await add('Follow Listing'); const r = await prospect('x', ASHA, { name: undefined, gymId: l.id, source: 'directory_listing' }); await signIn(page, ASHA); await openOne(page, r.id); await is(page, 'directory_draft', 'now'); await is(page, 'permission_to_publish', 'not');
    await agreed(l.id); await onListing(l.id, 'visibility', { listingVisibility: 'published', reason: 'ready' }); await page.reload(); await is(page, 'directory_draft', 'was'); await is(page, 'permission_to_publish', 'now'); await is(page, 'listing_published', 'now'); await is(page, 'commercial_approval', 'not');
  });

  test('pipeline: list, filters and board', async ({ page }) => {
    await signIn(page, ASHA); const [one, two] = [await prospect('Pwani Alpha', ASHA, { priority: 'high' }), await prospect('Pwani Beta')]; await act(two.id, 'stage', { version: two.version, stage: 'contacted' });
    await page.goto(`${page0}?view=list`); await page.getByTestId('prel-search').fill(name('Pwani')); const rows = page.getByTestId('prel-row'); await expect(rows).toHaveCount(2); await expect(rows.first()).toContainText('Pwani Alpha'); await sound(page); await shot(page, 'p1-08-list');
    await page.getByTestId('prel-filters').locator('summary').click(); await page.getByTestId('prel-f-stage').selectOption('contacted'); await expect(rows).toHaveCount(1); await expect(rows).toContainText('Pwani Beta'); await page.getByTestId('prel-f-clear').click(); await page.getByTestId('prel-f-priority').selectOption('high'); await expect(rows).toHaveCount(1); await page.getByTestId('prel-f-clear').click(); await expect(rows).toHaveCount(2);
    await page.getByRole('tab', { name: 'Board' }).click(); await expect(page.getByTestId('prel-col-identified').getByTestId('prel-board-card')).toHaveCount(1); await expect(page.getByTestId('prel-col-contacted')).toContainText('Pwani Beta'); await noSidewaysScroll(page); await sound(page); await shot(page, 'p1-09-board');
    await page.getByTestId('prel-col-identified').getByTestId('prel-board-card').click(); await expect(page.getByRole('heading', { level: 1, name: one.name })).toBeVisible(); await page.getByTestId('prel-back').click(); await expect(page.getByTestId('prel-search')).toHaveValue(name('Pwani')); // the search is still there
  });

  test('follow-ups: overdue first, done from the list; the manager sees everyone’s', async ({ page }) => {
    const r = await prospect('Late Gym'); const f = (await act(r.id, 'follow-ups', { requestId: crypto.randomUUID(), kind: 'visit', dueOn: day(1), note: 'Bring the leaflet' })).body.relationship.followUps[0]; await sql(`UPDATE "PartnerFollowUp" SET "dueOn" = $1 WHERE id = $2`, [day(-3), f.id]);
    await signIn(page, BOSS); await page.goto(page0); const row = page.getByTestId('prel-work-row').filter({ hasText: r.name }); await expect(page.getByTestId('prel-when-overdue')).toBeVisible(); await expect(row).toHaveCount(0); await page.getByTestId('prel-who-all').click(); await page.getByTestId('prel-when-overdue').click(); await expect(row).toContainText('Overdue:'); await expect(row).toContainText('Asha Officer'); await sound(page); await shot(page, 'p1-10-follow-ups');
    await row.getByRole('button', { name: /^Done/ }).click(); await expect(row).toHaveCount(0);
  });

  test('who sees what: officers their own, the unassigned without contacts, nobody else anything', async ({ page, browser }) => {
    const mine = await prospect('Private Gym'); const free = await prospect('Free Gym', BOSS); await act(free.id, 'contacts', { requestId: crypto.randomUUID(), role: 'owner', source: 'the_person', name: 'Hidden Person', phone: '0713000333' }, BOSS); const now = await read(free.id); await act(free.id, 'assign', { version: now.version, officerId: null }, BOSS);
    await signIn(page, BEN); await page.goto(`${page0}?view=list&id=${mine.id}`); await expect(page.getByText('This relationship was not found, or a colleague looks after it.')).toBeVisible();
    await openOne(page, free.id); await expect(page.getByTestId('prel-contacts')).toContainText('Contacts and notes are shown to the officer who looks after it.'); await expect(page.locator('main')).not.toContainText('Hidden Person'); await expect(page.getByTestId('prel-do-activity')).toHaveCount(0); await shot(page, 'p1-11-unassigned');
    await page.getByTestId('prel-take').click(); await expect(page.getByTestId('prel-contacts')).toContainText('Hidden Person'); await expect(page.getByTestId('prel-do-assign')).toHaveCount(0);
    const other = await (await browser.newContext()).newPage(); await signIn(other, OTHER); await other.goto('/admin'); await expect(other.getByRole('link', { name: 'Partner relationships' })).toHaveCount(0); await other.goto(page0); await expect(other).not.toHaveURL(/partner-relationships/); expect((await api('GET', `${page0}/records`, undefined, OTHER)).status).toBe(403); await other.context().close();
  });

  test('the manager assigns, closes with a reason and reopens; the officer cannot reopen', async ({ page }) => {
    const r = await prospect('Close Gym'); await signIn(page, BOSS); await openOne(page, r.id); await page.getByTestId('prel-do-assign').click(); await page.getByTestId('prel-officer').selectOption({ label: 'Ben Officer' }); await save(page, 'prel-assign'); await expect(page.getByTestId('prel-history')).toContainText('Given to Ben Officer');
    await page.getByTestId('prel-do-close').click(); await page.getByLabel('They said no').check(); await page.getByTestId('prel-close-reason').selectOption('price_or_commission'); await save(page, 'prel-close'); await expect(page.locator('main')).toContainText('This relationship is closed: Declined. Reason: Price or commission.'); await expect(page.getByTestId('prel-do-activity')).toHaveCount(0);
    const shut = await read(r.id); expect((await act(r.id, 'disposition', { version: shut.version, disposition: 'open', closeNote: 'x' }, BEN)).status).toBe(403);
    await page.getByTestId('prel-do-close').click(); await page.getByTestId('prel-close-note').fill('They called us back'); await save(page, 'prel-close'); await expect(page.getByTestId('prel-do-activity')).toBeVisible();
  });

  test('two people at once: the second sees the latest and can save again', async ({ page }) => {
    const r = await prospect('Clash Gym'); await signIn(page, ASHA); await openOne(page, r.id); await page.getByTestId('prel-do-edit').click(); await page.getByTestId('prel-priority').selectOption('low');
    await api('PATCH', `${page0}/records/${r.id}`, { version: r.version, areaText: 'Changed by the boss' }, BOSS); await save(page, 'prel-edit'); await expect(page.getByText('Someone changed it in the meantime')).toBeVisible(); await expect(page.getByTestId('prel-area-text')).toHaveValue('');
  });

  test('the same business twice is questioned first', async ({ page }) => {
    const r = await prospect('Double Gym', BEN); await signIn(page, ASHA); await page.goto(page0); await page.getByTestId('prel-do-add').click(); await page.getByTestId('prel-name').fill(r.name); await page.getByTestId('prel-source').selectOption('whatsapp'); await save(page, 'prel-add'); const found = page.getByTestId('prel-found');
    await expect(found).toContainText('Officer: Ben Officer'); await expect(found.getByRole('button')).toHaveCount(0); await shot(page, 'p1-12-possible-duplicate'); await page.getByRole('button', { name: 'It is a different business: add it' }).click(); await expect(page.getByTestId('prel-detail')).toBeVisible();
  });

  test('Swahili shows marked placeholders, never a raw key; a lost connection keeps what was typed', async ({ page }) => {
    const r = await prospect('Lugha Gym'); await signIn(page, ASHA, 'sw'); await openOne(page, r.id); await expect(page.getByTestId('prel-history')).toContainText('[SW pending review]'); await sound(page);
    await page.getByTestId('prel-do-activity').click(); await page.getByTestId('prel-note').fill('Keep these words'); await page.route('**/admin/partner-relationships/**', x => x.abort()); await save(page, 'prel-activity'); await expect(page.getByText('No connection.')).toBeVisible(); await expect(page.getByTestId('prel-note')).toHaveValue('Keep these words');
    await page.unroute('**/admin/partner-relationships/**'); await save(page, 'prel-activity'); await expect(page.getByTestId('prel-history')).toContainText('Keep these words'); expect((await read(r.id)).activities.filter((a: { kind: string }) => a.kind === 'call')).toHaveLength(1);
  });
});
