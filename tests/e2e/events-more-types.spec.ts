import { expect, test, type Page } from '@playwright/test';
import { DOC, OPTIONS, OWNER, STAFF_OPS, expectNoRawKeys, organizerMe, setupEvents, type Json } from './helpers/events-mock';
import { TICKET } from './helpers/events-s5-mock';

// Events beyond running races (src/lib/events-types.ts; server docs/events-more-types.md): the types show only while the
// server lists them, the form asks each type only for what it needs, an event can be copied, and the kit desk checks
// people in at the door of an event that hands out nothing.
test.use({ serviceWorkers: 'block' });

const MORE = ['meetup', 'indoor_cycling', 'group_workout', 'jog_walk', 'cycling', 'hiking'];
const EVT = /^\/organizer\/events\/evt_1$/;
const SPIN = { type: 'indoor_cycling', title: 'Sunrise spinning', categories: [], distancesM: [], payoutSchedule: null, refundPolicy: { preset: null, text: null } };
async function wizard(page: Page, step: string, over: Json = {}, on = true, extra: Json = {}) {
  const mock = await setupEvents(page, OWNER, { ...extra, extra: [
    ['GET', /^\/events\/options$/, () => ({ ...OPTIONS, ...(on ? { moreTypes: MORE } : {}) })],
    ['GET', EVT, () => DOC(over)],
    ...((extra.extra ?? []) as []),
  ] });
  await page.goto(`/organizer/events/?event=evt_1&step=${step}`);
  await expect(page.getByTestId('event-wizard')).toBeVisible();
  return { ...mock, patches: () => mock.writes(EVT).map(c => c.body as Json) };
}

test.describe('switch off', () => {
  test('nothing new shows: five types, no groups, no copy', async ({ page }) => {
    await wizard(page, 'basics', {}, false);
    await expect(page.getByTestId('ev-type-road')).toBeVisible();
    await expect(page.getByTestId('ev-type-meetup')).toHaveCount(0);
    await expect(page.getByTestId('ev-type-groups')).toHaveCount(0);
    await expect(page.getByTestId('ev-copy')).toHaveCount(0);
    await expect(page.getByTestId('step-kit')).toBeVisible();
    await page.goto('/organizer/events/');
    await expect(page.getByTestId('events-filter-type').locator('option')).toHaveCount(6);
    await page.getByTestId('events-more-evt_1').click();
    await expect(page.getByTestId('row-action-delete')).toBeVisible();
    await expect(page.getByTestId('row-action-copy')).toHaveCount(0);
  });
});

test.describe('the form follows the type', () => {
  test('choosing a class drops the race fields and the kit step, and saves it so', async ({ page }) => {
    const w = await wizard(page, 'basics', { kitProvided: true, routeUrl: 'https://maps.test/route' });
    await expect(page.getByTestId('ev-type-groups')).toContainText('Classes');
    await expect(page.getByTestId('step-kit')).toBeVisible();
    await page.getByTestId('ev-type-indoor_cycling').check();
    await expect(page.getByTestId('ev-type-hint')).toContainText('number of bikes');
    await expect(page.getByTestId('step-kit')).toHaveCount(0);
    await expect(page.getByTestId('step-categories')).toContainText('Sessions');
    await expect.poll(() => w.patches().length).toBeGreaterThan(0);
    expect(w.patches().at(-1)).toMatchObject({ type: 'indoor_cycling', kitProvided: false, collectionPoints: [], routeUrl: null });
    await expectNoRawKeys(page);
  });

  test('a session starts filled in, has no distance, and a free event needs no payout schedule or refund policy', async ({ page }) => {
    const w = await wizard(page, 'categories', SPIN);
    await expect(page.getByTestId('step-heading')).toHaveText('Sessions');
    await expect(page.getByTestId('ev-categories-0-name')).toHaveValue('Main session');
    await expect(page.getByTestId('ev-categories-0-distanceKm')).toHaveCount(0);
    await expect.poll(() => w.patches().length).toBeGreaterThan(0);
    expect(w.patches().at(-1)?.categories).toMatchObject([{ name: 'Main session', distanceM: null, ticketTypes: [{ name: 'Entry', priceTzs: 0 }] }]);
    await page.getByTestId('wizard-next').click();
    await expect(page.getByTestId('ev-free-note')).toBeVisible();
    await expect(page.getByTestId('payout-card')).toHaveCount(0);
    // No kit step: the next one is the terms, and they ask for no refund policy.
    await page.getByTestId('wizard-next').click();
    await expect(page.getByTestId('step-heading')).toContainText('Terms');
    await expect(page.getByTestId('ev-free-terms-note')).toBeVisible();
    await expect(page.getByTestId('ev-refund-policy')).toHaveCount(0);
    await page.getByTestId('wizard-next').click();
    await expect(page.getByTestId('event-review-summary')).toBeVisible();
    await expect(page.getByTestId('review-problem-ev-payoutSchedule')).toHaveCount(0);
    await expect(page.getByTestId('review-problem-ev-policyPreset')).toHaveCount(0);
    await expect(page.getByTestId('review-payout')).toHaveCount(0);
    await expect(page.getByTestId('event-review-summary')).not.toContainText('Distance');
    await expectNoRawKeys(page);
  });

  test('a price brings the payout schedule and the refund policy back', async ({ page }) => {
    await wizard(page, 'categories', SPIN);
    await page.getByTestId('wizard-next').click();
    await page.getByTestId('ev-categories-0-ticketTypes-0-priceText').fill('15,000');
    await expect(page.getByTestId('payout-card')).toBeVisible();
    await page.getByTestId('wizard-next').click();
    await expect(page.getByTestId('ev-refund-policy')).toBeVisible();
  });

  test('a hike may have a distance, and may leave it out', async ({ page }) => {
    const w = await wizard(page, 'categories', { ...SPIN, type: 'hiking', title: 'Udzungwa hike' });
    await expect(page.getByTestId('step-heading')).toHaveText('Groups');
    await expect.poll(() => w.patches().at(-1)?.categories?.[0]?.distanceM).toBeNull();
    await page.getByTestId('ev-categories-0-distanceKm').fill('8.5');
    await expect.poll(() => w.patches().at(-1)?.categories?.[0]?.distanceM).toBe(8500);
    await page.getByTestId('ev-categories-0-distanceKm').fill('0.1');
    await page.getByTestId('wizard-next').click();
    await expect(page.getByText('Enter a number from 0.5 to 250.')).toBeVisible();
    await expect(page.getByTestId('step-kit')).toContainText('Things to collect');
  });

  test('after the draft only a type of the same kind can be chosen', async ({ page }) => {
    await wizard(page, 'basics', { ...SPIN, status: 'published', publishedAt: '2026-10-19T08:00:00.000Z', allowedActions: ['edit', 'cancel'] });
    await expect(page.getByTestId('ev-type-group_workout')).toBeEnabled();
    await expect(page.getByTestId('ev-type-road')).toBeDisabled();
    await expect(page.getByTestId('ev-type-meetup')).toBeDisabled();
    await expect(page.getByTestId('ev-type-locked')).toBeVisible();
  });
});

test.describe('copy an event', () => {
  test('makes a new draft at the chosen start and opens it', async ({ page }) => {
    const mock = await wizard(page, 'basics', SPIN, true, { extra: [
      ['POST', /^\/organizer\/events\/evt_1\/copy$/, () => ({ status: 201, json: { id: 'evt_copy', version: 1, startsAt: '2027-03-21T03:30:00.000Z' } })],
      ['GET', /^\/organizer\/events\/evt_copy$/, () => DOC({ ...SPIN, id: 'evt_copy', version: 1 })],
    ] });
    await page.getByTestId('ev-copy').click();
    await expect(page.getByTestId('copy-dialog')).toContainText('Registrations are not copied');
    await page.getByTestId('copy-confirm').click();
    await expect(page.getByTestId('event-wizard')).toHaveAttribute('data-event-id', 'evt_copy');
    expect(mock.writes(/\/copy$/).map(c => c.body)).toEqual([{}]);
  });
});

test.describe('door check-in', () => {
  test('the desk of an event without a kit says check-in, misses no bib and offers no bib or results tab', async ({ page }) => {
    const mock = await setupEvents(page, STAFF_OPS, { me: organizerMe('active', 'ops'), s5: {}, extra: [
      ['GET', /^\/organizer\/events\/evt_pub$/, () => DOC({ ...SPIN, id: 'evt_pub', status: 'published', publishedAt: '2026-10-19T08:00:00.000Z', allowedActions: [] })],
    ] });
    await page.goto('/organizer/events/?event=evt_pub&view=kit');
    await expect(page.getByTestId('kit-desk')).toBeVisible();
    await expect(page.getByTestId('kit-progress')).toHaveText('1 of 4 checked in');
    await expect(page.getByTestId('kit-no-points')).toHaveText('Scan each person\'s ticket when they arrive.');
    await expect(page.getByTestId('event-view-tabs')).toContainText('Check-in');
    await expect(page.getByTestId('event-view-tabs')).not.toContainText('Bib numbers');
    await page.getByTestId('kit-manual').fill(TICKET.valid);
    await page.getByTestId('kit-manual-submit').click();
    await expect(page.getByTestId('kit-result-heading')).toHaveText('Ready to check in');
    await expect(page.getByTestId('kit-card')).not.toContainText('No bib yet');
    await expect(page.getByTestId('kit-confirm')).toHaveText('Check in');
    expect(mock.writes(/tickets\/verify$/)[0].body).toEqual({ payload: TICKET.valid });
    await expectNoRawKeys(page);
  });
});
