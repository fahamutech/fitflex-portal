import { expect, test, type Page } from '@playwright/test';
import { DOC, OWNER, SUPER_ADMIN, expectNoRawKeys, organizerMe, setupEvents } from './helpers/events-mock';

// Defects found in the live organizer test of 13 and 14 December 2026. The mock's PATCH is made as strict as the server:
// a category, ticket type or collection point without a name is refused (the database checks the length).
test.use({ serviceWorkers: 'block' });

const PATCH = /^\/organizer\/events\/evt_1$/;
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const strict = (body: Row) => {
  const bad = (body.categories ?? []).some((c: Row) => !c.name || !(c.distanceM > 0) || c.ticketTypes.some((t: Row) => !t.name))
    || (body.collectionPoints ?? []).some((p: Row) => !p.name);
  return bad ? { status: 422, json: { error: 'event_invalid', fields: [{ path: 'nested', code: 'range' }] } } : undefined;
};
async function wizard(page: Page, step: string, over: Row = {}) {
  const mock = await setupEvents(page, OWNER, { extra: [
    ['GET', PATCH, () => DOC(over)],
    ['PATCH', PATCH, c => strict(c.body ?? {})],
  ] });
  await page.goto(`/organizer/events/?event=evt_1&step=${step}`);
  await expect(page.getByTestId('event-wizard')).toBeVisible();
  return { ...mock, patches: () => mock.writes(PATCH).map(c => c.body as Row) };
}
/** Answers every "leave?" question and records it. */
function answerDialogs(page: Page, accept: boolean) {
  const asked: string[] = [];
  page.on('dialog', d => { asked.push(d.message()); void (accept ? d.accept() : d.dismiss()); });
  return asked;
}

test.describe('event form', () => {
  test('a new category saves before its ticket is filled in; a half-typed ticket is held back, then saved', async ({ page }) => {
    const w = await wizard(page, 'categories', { categories: [] });
    const indicator = page.getByTestId('save-indicator');
    await page.getByRole('button', { name: 'Add category' }).click();
    await page.getByTestId('ev-categories-0-name').fill('5K');
    // A name without a distance cannot be saved yet: not an error, and it says one thing is left.
    await page.getByTestId('wizard-save-draft').click();
    await expect(indicator).toHaveText('1 to fix');
    expect(w.patches()).toHaveLength(0);
    await page.getByTestId('ev-categories-0-distanceKm').fill('5');
    await expect.poll(() => w.patches().length).toBe(1);
    expect(w.patches()[0].categories).toMatchObject([{ name: '5K', distanceM: 5000, ticketTypes: [] }]);
    await expect(indicator).toHaveText(/^Saved /);

    await page.getByTestId('wizard-next').click();
    await expect(page.getByTestId('step-heading')).toContainText('Ticket types');
    await page.getByTestId('ev-categories-0-ticketTypes-0-name').fill('Standard');
    await page.getByTestId('payout-monthly').check();
    // The schedule is saved; the ticket has no price yet, and must not be stored as free.
    await expect.poll(() => w.patches().length).toBe(2);
    expect(w.patches()[1]).toMatchObject({ payoutSchedule: 'monthly' });
    expect(w.patches()[1]).not.toHaveProperty('categories');
    await expect(indicator).toHaveText(/^Saved .* · 1 to fix$/);
    await page.getByTestId('ev-categories-0-ticketTypes-0-priceText').fill('1,000');
    await expect.poll(() => w.patches().length).toBe(3);
    expect(w.patches()[2].categories[0].ticketTypes).toMatchObject([{ name: 'Standard', priceTzs: 1000 }]);
    await expect(indicator).toHaveText(/^Saved [^·]*$/);
  });

  test('a saved category is never deleted because another one is half typed', async ({ page }) => {
    const w = await wizard(page, 'categories');
    const before = DOC().categories.length;
    await page.getByRole('button', { name: 'Add category' }).click();
    await page.getByTestId(`ev-categories-${before}-name`).fill('Half');
    await page.getByTestId('wizard-save-draft').click();
    await expect(page.getByTestId('save-indicator')).toHaveText('1 to fix');
    expect(w.patches().filter(p => 'categories' in p)).toHaveLength(0);
    await page.getByTestId(`ev-categories-${before}-distanceKm`).fill('21');
    await expect.poll(() => w.patches().filter(p => 'categories' in p).length).toBe(1);
    expect(w.patches().pop()!.categories).toHaveLength(before + 1);
  });

  test('a new collection point saves nothing false: the kit choice goes up, the unnamed point waits', async ({ page }) => {
    const w = await wizard(page, 'kit', { kitProvided: false, collectionPoints: [], inclusions: null });
    await page.getByTestId('ev-hasKit').check();
    await page.getByTestId('wizard-save-draft').click();
    await expect.poll(() => w.patches().length).toBe(1);
    expect(w.patches()[0]).toMatchObject({ kitProvided: true, collectionPoints: [] });
    await expect(page.getByTestId('save-indicator')).toHaveText(/^Saved /);
  });

  test('Next is not blocked by an old server answer once the field was changed', async ({ page }) => {
    const mock = await wizard(page, 'venue');
    let refuse = true;
    mock.on('PATCH', PATCH, () => (refuse ? { status: 422, json: { error: 'event_invalid', fields: [{ path: 'venue.name', code: 'too_long' }] } } : undefined));
    await page.getByTestId('ev-venueName').fill('A name the server refuses');
    await page.getByTestId('wizard-save-draft').click();
    await expect(page.getByText('This is too long.')).toBeVisible();
    refuse = false;
    await page.getByTestId('ev-venueName').fill('Coco Beach');
    await page.getByTestId('wizard-next').click();
    await expect(page.getByTestId('step-heading')).toContainText('Categories');
  });

  test('a server refusal names its limits instead of "{min}" (live test 2026-12-16)', async ({ page }) => {
    const mock = await wizard(page, 'venue');
    mock.on('PATCH', PATCH, () => ({ status: 422, json: { error: 'event_invalid', fields: [{ path: 'venue.name', code: 'length', min: 1, max: 20000 }] } }));
    await page.getByTestId('ev-venueName').fill('Coco Beach again');
    await page.getByTestId('wizard-save-draft').click();
    await expect(page.getByText('Use between 1 and 20,000 characters.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('{min}');
  });

  test('a distance refused in metres shows its limits in kilometres (live test 2026-12-16)', async ({ page }) => {
    const mock = await wizard(page, 'categories');
    mock.on('PATCH', PATCH, () => ({ status: 422, json: { error: 'event_invalid', fields: [{ path: 'categories[0].distanceM', code: 'range', min: 500, max: 250000 }] } }));
    await page.getByTestId('ev-categories-0-name').fill('Half marathon');
    await page.getByTestId('wizard-save-draft').click();
    await expect(page.getByText('Enter a number from 0.5 to 250.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('{max}');
  });

  test('the map has no pin until one is placed; a saved pin shows', async ({ page }) => {
    await wizard(page, 'venue', { venue: { name: 'Coco Beach', address: 'Toure Drive', city: 'Dar es Salaam', region: 'dar', lat: null, lng: null } });
    const map = page.getByTestId('ev-pin').locator('.leaflet-container');
    await expect(map).toBeVisible();
    await expect(map.locator('.leaflet-marker-icon')).toHaveCount(0);
    await map.click({ position: { x: 150, y: 120 } });
    await expect(map.locator('.leaflet-marker-icon')).toHaveCount(1);
  });

  test('a saved pin shows on the map', async ({ page }) => {
    await wizard(page, 'venue');
    await expect(page.getByTestId('ev-pin').locator('.leaflet-marker-icon')).toHaveCount(1);
  });

  for (const size of [{ width: 1280, height: 500 }, { width: 375, height: 700 }]) {
    test(`a step opens from the top at ${size.width}px, with the heading focused`, async ({ page }) => {
      await page.setViewportSize(size);
      await wizard(page, 'basics');
      const top = () => page.getByTestId('event-wizard').evaluate(el => Math.round(el.getBoundingClientRect().top));
      const atTop = await top();
      await page.getByTestId('wizard-next').scrollIntoViewIfNeeded();
      await page.getByTestId('wizard-next').click();
      await expect(page.getByTestId('step-heading')).toContainText('Venue');
      await expect(page.getByTestId('step-heading')).toBeFocused();
      await expect.poll(top).toBe(atTop);
      await expect(page.getByTestId('step-heading')).toBeInViewport();
    });
  }

  test('review: the region by name, and a value instead of the hint for registration opening', async ({ page }) => {
    await wizard(page, 'review', { registrationOpensAt: null, venue: { name: 'Arusha Stadium', address: 'Stadium Road', city: 'Moshono', region: 'arusha', lat: -3.36, lng: 36.68 } });
    const summary = page.getByTestId('event-review-summary');
    await expect(summary).toContainText('Stadium Road, Moshono, Arusha');
    await expect(summary).not.toContainText('arusha');
    await expect(summary).toContainText('When the event is published');
    await expect(summary).not.toContainText('Leave empty');
    await expectNoRawKeys(page);
  });

  test('"Back to events" during a save waits for it instead of asking', async ({ page }) => {
    const asked = answerDialogs(page, false);
    await wizard(page, 'basics');
    await page.route('**/organizer/events/evt_1', async route => {
      if (route.request().method() === 'PATCH') await new Promise(r => setTimeout(r, 1500));
      await route.fallback();
    });
    await page.getByTestId('ev-title').fill('Dar Half Marathon 2028');
    await expect(page.getByTestId('save-indicator')).toHaveText('Saving…');
    await page.getByTestId('wizard-back').click();
    await expect(page.getByTestId('events-list')).toBeVisible();
    expect(asked).toHaveLength(0);
  });

  test('leaving with unfinished work asks first; staying keeps it; nothing is asked when all is saved', async ({ page }) => {
    const asked = answerDialogs(page, false);
    await wizard(page, 'categories', { categories: [] });
    await page.getByRole('button', { name: 'Add category' }).click();
    await page.getByTestId('ev-categories-0-name').fill('5K');
    await page.getByTestId('wizard-back').click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toContain('not saved');
    await page.getByRole('link', { name: 'Staff', exact: true }).first().click();
    await expect.poll(() => asked.length).toBe(2);
    await expect(page.getByTestId('ev-categories-0-name')).toHaveValue('5K');
    // Finished: "Back to events" saves it and leaves without a question.
    await page.getByTestId('ev-categories-0-distanceKm').fill('5');
    await page.getByTestId('wizard-back').click();
    await expect(page.getByTestId('events-list')).toBeVisible();
    expect(asked).toHaveLength(2);
  });
});

test.describe('organizer verification and overview', () => {
  test('typed and not saved: the section says so, submit waits, leaving asks, closing a section keeps the text', async ({ page }) => {
    const asked = answerDialogs(page, false);
    await setupEvents(page, OWNER, { me: organizerMe('draft') });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('kyc-legalName')).toBeVisible();
    await expect(page.getByTestId('kyc-unsaved')).toHaveCount(0);
    await page.getByTestId('kyc-legalName').fill('Dar Runners Company Ltd');
    await page.getByTestId('kyc-payout-name').fill('Dar Runners');
    await expect(page.getByTestId('kyc-unsaved')).toContainText('Not saved');
    await expect(page.getByTestId('kyc-section-business')).toContainText('Not saved');
    await expect(page.getByTestId('kyc-section-representative')).not.toContainText('Not saved');
    await expect(page.getByTestId('kyc-submit')).toBeDisabled();
    await page.getByRole('link', { name: 'Overview', exact: true }).first().click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(page).toHaveURL(/onboarding/);
    // Collapse and reopen the section.
    const head = page.getByTestId('kyc-section-business').getByRole('button', { expanded: true }).first();
    await head.click();
    await expect(page.getByTestId('kyc-legalName')).toBeHidden();
    await page.getByTestId('kyc-section-business').getByRole('button', { expanded: false }).first().click();
    await expect(page.getByTestId('kyc-legalName')).toHaveValue('Dar Runners Company Ltd');
    await page.getByTestId('kyc-save-business').click();
    await expect(page.getByTestId('kyc-section-business')).not.toContainText('Not saved');
    await page.getByTestId('kyc-payout-name').fill('');
    await expect(page.getByTestId('kyc-unsaved')).toHaveCount(0);
    await page.getByRole('link', { name: 'Overview', exact: true }).first().click();
    await expect(page).not.toHaveURL(/onboarding/);
    expect(asked).toHaveLength(1);
  });

  test('document details count too', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('draft') });
    await page.goto('/organizer/onboarding/');
    await page.getByTestId('pv-doc-representative_id-documentNumber').fill('TEST-ID-0001');
    await expect(page.getByTestId('kyc-unsaved')).toContainText('Not saved');
    await page.getByTestId('pv-doc-representative_id-save').click();
    await expect(page.getByTestId('kyc-unsaved')).toHaveCount(0);
  });

  test('overview: real counts carry no "Available once registration opens"', async ({ page }) => {
    await setupEvents(page, OWNER, { extra: [['GET', /^\/organizer\/summary$/, () => ({ eventsTotal: 1, publishedTotal: 1, registrationsTotal: 2, awaitingPaymentTotal: 0, confirmedTotal: 1, nextEvents: [] })]] });
    await page.goto('/organizer/');
    await expect(page.getByTestId('organizer-metrics')).toContainText('2');
    await expect(page.getByText('Available once registration opens')).toHaveCount(0);
  });
});

test.describe('staff pages', () => {
  const kycCase = { id: 'kyc_1', partnerType: 'event_organizer', subjectId: 'usr_owner', userId: 'usr_owner', partnerName: 'Dar Runners', legalName: 'Dar Runners', status: 'in_review', tier: 3, round: 1, reviewerId: 'admin-1', submittedAt: '2026-12-13T08:00:00.000Z', updatedAt: '2026-12-13T08:00:00.000Z', createdAt: '2026-12-13T08:00:00.000Z' };
  const long = (key: string) => ({ key, status: 'submitted', optional: false, requirementKey: null });
  const detail = {
    partnerType: 'event_organizer', case: kycCase, people: [], settlementAccounts: [], checks: [], agreements: [], events: [],
    documents: [{ id: 'doc_1', requirementKey: 'event_permit', docType: 'event_permit', status: 'pending', hasFile: true, createdAt: '2026-12-13T08:00:00.000Z' }],
    checklist: { complete: false, readyToSubmit: false, missing: [], awaitingReview: ['business.event_permit'], sections: [{ key: 'business', items: ['business.registration_certificate', 'business.event_permit', 'business.registrationNumber', 'business.tin_certificate'].map(long) }] },
  };

  test('partner verification names organizers and the event permit; badges stay clear of the labels', async ({ page }) => {
    await setupEvents(page, SUPER_ADMIN, { extra: [['GET', /^\/admin\/kyc\/cases$/, () => [kycCase] as unknown as Row], ['GET', /^\/admin\/kyc\/cases\/kyc_1$/, () => detail]] });
    await page.goto('/admin/kyc/');
    await page.getByTestId('kyc-tab-in_review').click();
    await expect(page.getByTestId('kyc-row-kyc_1')).toContainText('Event organizer · Tier 3');
    await page.getByTestId('kyc-type-filter').selectOption('event_organizer');
    await expect(page.getByTestId('kyc-row-kyc_1')).toBeVisible();
    await page.goto('/admin/kyc/?case=kyc_1');
    await expect(page.getByTestId('kyc-case')).toContainText('Event organizer · Tier 3');
    await expect(page.getByTestId('kyc-item-business.event_permit')).toContainText('Event permit');
    await expect(page.getByTestId('kyc-doc-event_permit')).toContainText('Event permit');
    for (const width of [1280, 1024, 800, 640, 375]) {
      await page.setViewportSize({ width, height: 800 });
      const overlaps = await page.getByTestId('kyc-case').locator('li[data-testid^="kyc-item-"]').evaluateAll(items => {
        const boxes = items.flatMap((li, n) => [...li.children].map(el => ({ n, r: el.getBoundingClientRect() })));
        return boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map(b => `${a.n}/${b.n}`));
      });
      expect(overlaps, `at ${width}px`).toEqual([]);
    }
  });

  test('a payment AzamPay confirmed says AzamPay, not "another admin"', async ({ page }) => {
    const pay = { memberId: 'm1', subscriptionId: null, productType: 'SHOP_ORDER', orderId: 'ord_x', amountTzs: 1000, provider: 'azampay', status: 'approved', reference: 'R1', requestedAt: '2026-12-14T16:36:06.000Z', decidedAt: '2026-12-14T16:36:37.000Z', decidedByName: null, member: { displayName: 'Asha Member' }, subscription: null };
    await setupEvents(page, SUPER_ADMIN, { extra: [['GET', /^\/admin\/payment-requests$/, () => [{ ...pay, id: 'p1', decidedBy: 'azampay' }, { ...pay, id: 'p2', decidedBy: 'admin-9', member: { displayName: 'Other Member' } }] as unknown as Row]] });
    await page.goto('/admin/payments/');
    await page.getByRole('button', { name: 'Approved', exact: true }).click();
    const by = (name: string) => page.locator('tbody tr').filter({ hasText: name }).getByTestId('payment-approved-by');
    await expect(by('Asha Member')).toContainText('Approved by AzamPay');
    await expect(by('Other Member')).toContainText('Approved by another admin');
  });

  test('the event order panel names nobody when the server does not say who confirmed', async ({ page }) => {
    const mock = await setupEvents(page, SUPER_ADMIN, { s4: {} });
    mock.s4!.adminOrders.ord_2 = { pay: { verifiedByName: undefined, decidedByName: undefined } };
    await page.goto('/admin/events/?event=evt_pub&view=orders');
    await page.getByTestId('order-open-ord_2').click();
    await expect(page.getByTestId('order-payment-timeline')).toContainText(/Verified · Mon 26 Oct 2026/);
    await expect(page.getByTestId('order-payment-timeline')).not.toContainText('another admin');
  });
});
