import { expect, test, Page } from '@playwright/test';
import fixture from './fixtures/growth.json';
import { growthMessages } from '../../src/lib/i18n-growth';

// Growth & acquisition (/admin/growth; initiative IOS). Run by playwright.growth.config.ts against a mocked API:
//   npx playwright test --config playwright.growth.config.ts                    (flag on)
//   GROWTH_FLAG=false npx playwright test --config playwright.growth.config.ts  (flag off)
const FLAG_ON = (process.env.GROWTH_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const addDays = (ymd: string, n: number) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const eatToday = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

type State = {
  calls: Array<{ method: string; path: string; search: string }>;
  puts: Json[];
  distribution: Json;
  /** What the next PUT answers; default 200. */
  putAnswer: { status: number; json: Json } | null;
  serverOff: boolean;
  overview: Json;
};
const fresh = (): State => ({ calls: [], puts: [], distribution: structuredClone(fixture.distribution), putAnswer: null, serverOff: false, overview: structuredClone(fixture.overview) });

async function setup(page: Page, user: Json, state: State, locale = 'en') {
  await page.addInitScript(([u, l]) => {
    localStorage.setItem('token', 'admin-e2e-token'); localStorage.setItem('user', JSON.stringify(u)); localStorage.setItem('locale', l as string);
  }, [user, locale]);
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const growth = path === '/admin/acquisition/overview' || path === '/admin/app-distribution';
    if (growth) state.calls.push({ method: req.method(), path, search: url.search });
    if (growth && state.serverOff) return route.fulfill({ status: 404, json: { error: 'feature_disabled' } });

    if (path === '/admin/acquisition/overview') {
      const from = url.searchParams.get('from')!; const to = url.searchParams.get('to')!;
      const trend: Json[] = [];
      for (let d = from, i = 0; d <= to && i < 100; d = addDays(d, 1), i++) trend.push({ day: d, visits: 100 + (i % 7) * 20, storeClicks: 40 + (i % 5) * 6, registrations: 10 + (i % 4) * 3 });
      return route.fulfill({ json: { range: { from, to }, ...state.overview, trend } });
    }
    if (path === '/admin/app-distribution' && req.method() === 'GET') return route.fulfill({ json: state.distribution });
    if (path === '/admin/app-distribution' && req.method() === 'PUT') {
      const body = req.postDataJSON() as Json;
      state.puts.push(body);
      if (state.putAnswer) return route.fulfill(state.putAnswer);
      const { reason, expectedVersion, ...changes } = body;
      const before: Json = {};
      for (const k of Object.keys(changes)) before[k] = state.distribution[k];
      state.distribution = { ...state.distribution, ...changes, version: expectedVersion + 1, updatedBy: 'E2E Admin', history: [{ at: new Date().toISOString(), actor: 'E2E Admin', reason, before, after: changes }, ...state.distribution.history] };
      return route.fulfill({ json: state.distribution });
    }
    return route.fulfill({ json: [] });
  });
}

// `next dev` compiles a page on its first visit; do that once here so no test below is timed on the compiler.
test.beforeAll(async ({ playwright }, testInfo) => {
  testInfo.setTimeout(240_000);
  const server = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
  for (const path of ['/admin/growth/', '/admin/analytics/']) await server.get(path, { timeout: 200_000 });
  await server.dispose();
});

const SUPER = { id: 'admin-1', userType: 'admin' };
const staff = (id: string, ...scopes: string[]) => ({ id, userType: 'admin', portalUser: true, aclPermissions: scopes });
const growthCalls = (s: State) => s.calls.length;

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_ACQUISITION_GATEWAY=true');

  test('overview: numbers from the server, funnel shares, the limits notice and the nav item', async ({ page }) => {
    const state = fresh();
    await setup(page, staff('s-growth', 'growth'), state);
    await page.goto('/admin/growth/');
    await expect(page.getByRole('heading', { level: 1, name: 'Growth & acquisition' })).toBeVisible();
    // The menu is drawn twice (sidebar and the phone drawer): the item is in it, in the Insights group.
    await expect(page.locator('nav a[href^="/admin/growth"]').first()).toHaveText(/Growth & acquisition/);

    await expect(page.getByTestId('growth-card-visits')).toContainText('4,820');
    await expect(page.getByTestId('growth-card-visits')).toContainText('Computer: 410 · Other: 60');
    await expect(page.getByTestId('growth-card-android')).toContainText('3,110');
    await expect(page.getByTestId('growth-card-android')).toContainText('64.5% of visits');
    await expect(page.getByTestId('growth-card-ios')).toContainText('1,240');
    await expect(page.getByTestId('growth-card-storeClicks')).toContainText('2,142');
    await expect(page.getByTestId('growth-card-storeClicks')).toContainText('Clicks, not installs');
    await expect(page.getByTestId('growth-value-androidClicks')).toHaveText('1,530');
    await expect(page.getByTestId('growth-value-testflightClicks')).toHaveText('612');
    await expect(page.getByTestId('growth-value-appStoreClicks')).toHaveText('0');
    await expect(page.getByTestId('growth-value-partnerClicks')).toHaveText('84');
    await expect(page.getByTestId('growth-value-leads')).toHaveText('19');

    await expect(page.getByTestId('growth-value-regTotal')).toHaveText('640');
    await expect(page.getByTestId('growth-value-regAttributed')).toHaveText('96');
    await expect(page.getByTestId('growth-sub-regAttributed')).toHaveText('15.0% of all');
    await expect(page.getByTestId('growth-value-regSelfReported')).toHaveText('210');
    await expect(page.getByTestId('growth-value-regUnattributed')).toHaveText('544');

    await expect(page.getByTestId('growth-funnel-count-registered')).toHaveText('96');
    await expect(page.getByTestId('growth-funnel-count-checkedIn')).toHaveText('48');
    await expect(page.getByTestId('growth-funnel-pct-checkedIn')).toHaveText('50.0% of the step before');
    await expect(page.getByTestId('growth-funnel-count-paid')).toHaveText('12');
    await expect(page.getByTestId('growth-funnel-pct-paid')).toHaveText('25.0% of the step before');

    await expect(page.getByTestId('growth-chart')).toBeVisible();
    await expect(page.getByTestId('growth-trend-table').locator('tbody tr')).toHaveCount(30);
    await expect(page.getByTestId('growth-heard-instagram')).toContainText('90');
    await expect(page.getByTestId('growth-heard-employer')).toContainText('Their employer');

    // What the figures cannot tell you is stated on the page.
    const limits = page.getByTestId('growth-limits');
    await expect(limits).toContainText('A click on a store link is not an install');
    await expect(limits).toContainText('No cookies are used');
    await expect(limits).toContainText('most registrations are not linked');
    await expect(limits).toContainText('App Store Connect, TestFlight and Google Play Console');
    await expect(limits).toContainText('No revenue figure is shown');
    // No money on the page.
    await expect(page.getByTestId('growth-page')).not.toContainText(/TZS|TSh/);

    // The default range is the last 30 days (East Africa Time); a preset puts the range in the URL and asks again.
    const today = eatToday();
    expect(state.calls[0]).toMatchObject({ method: 'GET', path: '/admin/acquisition/overview', search: `?from=${addDays(today, -29)}&to=${today}` });
    await page.getByTestId('growth-preset-7').click();
    await expect(page).toHaveURL(new RegExp(`from=${addDays(today, -6)}`));
    await expect(page).toHaveURL(new RegExp(`to=${today}`));
    await expect(page.getByTestId('growth-trend-table').locator('tbody tr')).toHaveCount(7);
    expect(state.calls.at(-1)!.search).toBe(`?from=${addDays(today, -6)}&to=${today}`);
  });

  test('a range the server would refuse is stopped in the browser', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?from=2026-01-01&to=2026-06-30');
    await expect(page.getByTestId('growth-error')).toContainText('Choose a range of 92 days or fewer');
    expect(growthCalls(state)).toBe(0);
  });

  test('campaign and partner tables: rows, click rate, missing names and sorting', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=campaigns');
    const rows = page.getByTestId('growth-campaigns-row');
    await expect(rows).toHaveCount(3);
    // Most visits first.
    await expect(rows.nth(0)).toContainText('instagram');
    await expect(rows.nth(0)).toContainText('january-launch');
    await expect(rows.nth(0).getByTestId('growth-campaigns-cell-visits')).toHaveText('2,000');
    await expect(rows.nth(0).getByTestId('growth-campaigns-cell-storeClicks')).toHaveText('900');
    await expect(rows.nth(0).getByTestId('growth-campaigns-cell-registered')).toHaveText('40');
    await expect(rows.nth(0).getByTestId('growth-campaigns-cell-checkedIn')).toHaveText('22');
    await expect(rows.nth(0).getByTestId('growth-campaigns-cell-paid')).toHaveText('6');
    await expect(rows.nth(0).getByTestId('growth-campaigns-cell-clickRate')).toHaveText('45.0%');
    await expect(rows.nth(1)).toContainText('(none)');
    await expect(rows.nth(1).getByTestId('growth-campaigns-cell-clickRate')).toHaveText('0.0%');
    await expect(page.getByTestId('growth-limits')).toBeVisible();

    await page.getByTestId('growth-campaigns-sort-registered').click();
    await expect(rows.nth(0)).toContainText('january-launch');
    await page.getByTestId('growth-campaigns-sort-registered').click();
    await expect(rows.nth(0)).toContainText('(none)');
    await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Registered');

    await page.getByRole('tab', { name: 'Partners' }).click();
    await expect(page).toHaveURL(/tab=partners/);
    const partners = page.getByTestId('growth-partners-row');
    await expect(partners).toHaveCount(3);
    await expect(partners.nth(0)).toContainText('Zanzibar Iron');
    await expect(partners.nth(0)).toContainText('ZNZIRON');
    await expect(partners.nth(0).getByTestId('growth-partners-cell-clickRate')).toHaveText('50.0%');
    await expect(partners.nth(1)).toContainText('(none)');
    await expect(partners.nth(1)).toContainText('HOTEL24');
    // One request served both tables.
    expect(state.calls.filter(c => c.path === '/admin/acquisition/overview')).toHaveLength(1);
  });

  test('small groups: withheld check-in and payment counts are "Not shown", never 0, and sort last both ways', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=partners');
    const rows = page.getByTestId('growth-partners-row');
    await expect(rows).toHaveCount(3);
    // Mbezi Fit has 3 registrations (under smallGroupMin 5): the server sends null for checkedIn and paid.
    const small = rows.filter({ hasText: 'MBZFIT' });
    await expect(small.getByTestId('growth-partners-cell-registered')).toHaveText('3');
    for (const cell of ['checkedIn', 'paid']) {
      await expect(small.getByTestId(`growth-partners-cell-${cell}`)).toHaveText('Not shown');
      await expect(small.getByTestId(`growth-partners-cell-${cell}`).locator('[data-hidden]')).toHaveAttribute('title', 'Hidden for groups under 5 registrations, to protect individuals');
    }
    await expect(page.getByTestId('growth-partners-hidden-note')).toHaveText('“Not shown” is not zero. Check-ins and payments are hidden for groups under 5 registrations, to protect individuals.');
    // A real zero is still a zero.
    await expect(rows.filter({ hasText: 'HOTEL24' }).getByTestId('growth-partners-cell-paid')).toHaveText('0');

    // Paid, most first: 2, 0, then the withheld row. Fewest first: 0, 2, and the withheld row is still last (it is not a 0).
    const refs = async () => (await rows.allTextContents()).map(text => ['ZNZIRON', 'HOTEL24', 'MBZFIT'].find(r => text.includes(r)));
    await page.getByTestId('growth-partners-sort-paid').click();
    await expect.poll(refs).toEqual(['ZNZIRON', 'HOTEL24', 'MBZFIT']);
    await page.getByTestId('growth-partners-sort-paid').click();
    await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Paid');
    await expect.poll(refs).toEqual(['HOTEL24', 'ZNZIRON', 'MBZFIT']);
    await page.getByTestId('growth-partners-sort-checkedIn').click();
    await expect.poll(refs).toEqual(['ZNZIRON', 'HOTEL24', 'MBZFIT']);
    await page.getByTestId('growth-partners-sort-checkedIn').click();
    await expect.poll(refs).toEqual(['HOTEL24', 'ZNZIRON', 'MBZFIT']);

    // The campaigns table: the row with no campaign keys has no registrations, so its two counts are withheld too.
    await page.getByRole('tab', { name: 'Campaigns' }).click();
    const none = page.getByTestId('growth-campaigns-row').filter({ hasText: '(none)' });
    await expect(none.getByTestId('growth-campaigns-cell-registered')).toHaveText('0');
    await expect(none.getByTestId('growth-campaigns-cell-paid')).toHaveText('Not shown');
    await expect(page.getByTestId('growth-campaigns-hidden-note')).toBeVisible();
    await page.getByTestId('growth-campaigns-sort-paid').click();
    await page.getByTestId('growth-campaigns-sort-paid').click();
    await expect(page.getByTestId('growth-campaigns-row').nth(0)).toContainText('gym-posters');
    await expect(page.getByTestId('growth-campaigns-row').nth(2)).toContainText('(none)');
  });

  test('no withheld counts: no "Not shown" footnote; a server that does not say the threshold gets the wording without a number', async ({ page }) => {
    const state = fresh();
    state.overview = { ...state.overview, partners: state.overview.partners.filter((p: Json) => p.paid !== null) };
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=partners');
    await expect(page.getByTestId('growth-partners-row')).toHaveCount(2);
    await expect(page.getByTestId('growth-partners-hidden-note')).toHaveCount(0);

    state.overview = { ...fresh().overview };
    delete state.overview.smallGroupMin;
    await page.reload();
    await expect(page.getByTestId('growth-partners-hidden-note')).toHaveText('“Not shown” is not zero. Check-ins and payments are hidden for groups with very few registrations, to protect individuals.');
  });

  test('the campaign and partner tables say the values come from the visitor’s device and must not be used to pay partners', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=campaigns');
    for (const [tab, id] of [['Campaigns', 'growth-campaigns-trust'], ['Partners', 'growth-partners-trust']] as const) {
      await page.getByRole('tab', { name: tab }).click();
      const note = page.getByTestId(id);
      await expect(note).toBeVisible();
      await expect(note).toContainText('Do not use these figures to pay partners.');
      await expect(note).toContainText('reported by the visitor’s own device and are not verified by FitFlex');
      await expect(note).toContainText('never to count registrations for a partner or to work out a commission, reward or payout');
    }
    // Shown with an empty table as well: the warning is about the figures, whatever they are.
    state.overview = { ...state.overview, partners: [] };
    await page.reload();
    await expect(page.getByTestId('growth-partners-empty')).toBeVisible();
    await expect(page.getByTestId('growth-partners-trust')).toBeVisible();
  });

  test('empty tables say so', async ({ page }) => {
    const state = fresh();
    state.overview = { ...state.overview, campaigns: [], partners: [] };
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=campaigns');
    await expect(page.getByTestId('growth-campaigns-empty')).toHaveText('No campaign visits in this period.');
    await page.getByRole('tab', { name: 'Partners' }).click();
    await expect(page.getByTestId('growth-partners-empty')).toHaveText('No partner visits in this period.');
  });

  test('app links: the read view, the expiry warning and the change history', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await expect(page.getByTestId('growth-dist-android-url')).toHaveText('https://play.google.com/store/apps/details?id=com.fitflexafrica.mobile');
    await expect(page.getByTestId('growth-dist-android-available')).toHaveText('Available');
    await expect(page.getByTestId('growth-dist-ios-channel')).toHaveText('TestFlight');
    await expect(page.getByTestId('growth-dist-ios-active-url')).toHaveText('https://testflight.apple.com/join/AbCd1234');
    await expect(page.getByTestId('growth-dist-appstore-url')).toHaveText('No link set');
    await expect(page.getByTestId('growth-dist-verified')).toContainText('20 Dec 2026');
    await expect(page.getByTestId('growth-dist')).toContainText('1.4.0 (57)');
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('11 days left');
    await expect(page.getByTestId('growth-expiry-alert')).toContainText('expires in 11 days');
    await expect(page.getByTestId('growth-dist')).toContainText('Sakinisha TestFlight kutoka App Store');
    await expect(page.getByTestId('growth-dist-version')).toContainText('Version 4');
    await expect(page.getByTestId('growth-dist-version')).toContainText('Asha Mrema');

    const entries = page.getByTestId('growth-history-entry');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText('Asha Mrema');
    await expect(entries.nth(0)).toContainText('New TestFlight build uploaded');
    await expect(entries.nth(0)).toContainText('TestFlight build label: 1.3.2 (51) → 1.4.0 (57)');
    await expect(entries.nth(0)).toContainText('iPhone app available: no → yes');
    await expect(entries.nth(1)).toContainText('Unknown person');
    await expect(entries.nth(1)).toContainText('iPhone visitors go to: Nowhere (no iPhone link) → TestFlight');
    // The overview is not asked for on this tab.
    expect(state.calls.every(c => c.path === '/admin/app-distribution')).toBe(true);
  });

  test('expiry states: expired, and no date while TestFlight is in use', async ({ page }) => {
    const state = fresh();
    state.distribution = { ...state.distribution, expiry: { daysLeft: -2, state: 'expired' } };
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('Expired');
    await expect(page.getByTestId('growth-expiry-alert')).toContainText('has expired');

    state.distribution = { ...state.distribution, testflightBuildExpiresAt: null, expiry: { daysLeft: null, state: 'unknown' } };
    await page.reload();
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('Expiry date not set');
    await expect(page.getByTestId('growth-expiry-alert')).toContainText('no build expiry date is recorded');

    state.distribution = { ...state.distribution, expiry: { daysLeft: 60, state: 'ok' } };
    await page.reload();
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('60 days left');
    await expect(page.getByTestId('growth-expiry-alert')).toHaveCount(0);

    // One day left is singular, on the badge and in the warning.
    state.distribution = { ...state.distribution, expiry: { daysLeft: 1, state: 'warn_7' } };
    await page.reload();
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('1 day left');
    await expect(page.getByTestId('growth-expiry-alert')).toContainText('expires in 1 day.');
  });

  test('the form stops a link that is not https or not on the TestFlight host, and asks for a reason', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    const tf = page.getByTestId('growth-edit-iosTestflightUrl');
    await expect(tf).toHaveValue('https://testflight.apple.com/join/AbCd1234');

    await tf.fill('http://testflight.apple.com/join/AbCd1234');
    await page.getByTestId('growth-edit-reason').fill('New public link');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('The link must start with https://')).toBeVisible();
    await expect(page.getByTestId('growth-edit-note')).toHaveText('Correct the marked fields before saving.');
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);

    await tf.fill('https://testflight.example.com/join/AbCd1234');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Use the public TestFlight link')).toBeVisible();
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);

    await tf.fill('https://testflight.apple.com/join/abc');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Use the public TestFlight link')).toBeVisible();

    // The other links follow their own rules.
    await page.getByTestId('growth-edit-androidUrl').fill('https://example.com/store/apps/details?id=com.fitflexafrica.mobile');
    await page.getByTestId('growth-edit-iosAppStoreUrl').fill('https://apps.apple.com/tz/developer/fitflex');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Use the Google Play link')).toBeVisible();
    await expect(page.getByText('Use the App Store link')).toBeVisible();

    // An App Store link with anything after the app id is stopped: the server refuses a query string or a fragment.
    for (const extra of ['?mt=8', '#reviews', '?']) {
      await page.getByTestId('growth-edit-iosAppStoreUrl').fill(`https://apps.apple.com/tz/app/fitflex-africa/id6828055385${extra}`);
      await page.getByTestId('growth-edit-review').click();
      await expect(page.getByText('Remove everything after the app id. The App Store link must not have a “?” or “#” part.')).toBeVisible();
      await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    }

    // A good link, but no reason: still not sent.
    await page.getByTestId('growth-edit-androidUrl').fill(fixture.distribution.androidUrl);
    await page.getByTestId('growth-edit-iosAppStoreUrl').fill('');
    await tf.fill('https://testflight.apple.com/join/NewLink99');
    await page.getByTestId('growth-edit-reason').fill('   ');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Say why you are making this change.')).toBeVisible();
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);

    // Choosing the App Store with no App Store link is stopped too.
    await page.getByTestId('growth-edit-reason').fill('Switch');
    await page.getByTestId('growth-edit-iosChannel').selectOption('app_store');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Add this link first')).toBeVisible();
    expect(state.puts).toHaveLength(0);
  });

  test('the App Store link rule: country, /app/, an optional lower-case name, id and digits, nothing else', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    // The help text gives the shape before anything is typed.
    await expect(page.getByText('shaped like https://apps.apple.com/tz/app/fitflex/id1234567890 (the two-letter country and the name are optional; the name uses small letters, numbers and hyphens only)')).toBeVisible();
    await page.getByTestId('growth-edit-reason').fill('App Store page');
    const field = page.getByTestId('growth-edit-iosAppStoreUrl');
    const refused = [
      'https://apps.apple.com/tz/app/FitFlex-Africa/id6828055385',     // capitals in the name
      'https://apps.apple.com/tz/app/fitflex_africa/id6828055385',     // a character outside a-z 0-9 -
      'https://apps.apple.com/tz/app/fitflex%20africa/id6828055385',   // an escaped space
      'https://apps.apple.com/tza/app/fitflex-africa/id6828055385',    // a three-letter country
      'https://apps.apple.com/TZ/app/fitflex-africa/id6828055385',     // capitals in the country
      'https://apps.apple.com/tz/app/fitflex-africa/id6828055385/',    // something after the id
      'https://apps.apple.com/tz/app/fitflex-africa/extra/id6828055385',
      'https://apps.apple.com/tz/app/fitflex-africa/id',               // no digits
      'https://apps.apple.com:443/tz/app/fitflex-africa/id6828055385', // a port
      'https://user@apps.apple.com/app/id6828055385',
      'https://apps.apple.com.example.com/app/id6828055385',
    ];
    for (const url of refused) {
      await field.fill(url);
      await page.getByTestId('growth-edit-review').click();
      await expect(page.getByText('Use the App Store link, shaped like https://apps.apple.com/tz/app/fitflex/id1234567890.'), url).toBeVisible();
      await expect(field, url).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByTestId('growth-confirm'), url).toHaveCount(0);
    }
    // Accepted: with and without the country and the name. Which app id is the server's to say.
    for (const url of ['https://apps.apple.com/app/id6828055385', 'https://apps.apple.com/tz/app/id6828055385', 'https://apps.apple.com/app/fitflex-africa-2/id6828055385']) {
      await field.fill(url);
      await page.getByTestId('growth-edit-review').click();
      await expect(page.getByTestId('growth-confirm-fields').locator('li'), url).toHaveText(['App Store link']);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    }
    expect(state.puts).toHaveLength(0);
  });

  test('length limits match the server: build label 40, notices and iPhone instructions 600, with a counter', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await expect(page.getByTestId('growth-edit-buildLabel')).toHaveAttribute('maxlength', '40');
    await expect(page.getByText('For example 1.4.0 (57). For your own reference. Up to 40 characters.')).toBeVisible();
    for (const f of ['maintenanceEn', 'maintenanceSw', 'instructionsEn', 'instructionsSw']) await expect(page.getByTestId(`growth-edit-${f}`)).toHaveAttribute('maxlength', '600');

    // The counter follows what is typed; typing stops at the limit.
    await expect(page.getByTestId('growth-edit-count-maintenanceEn')).toHaveText('0 of 600 characters used.');
    await expect(page.getByTestId('growth-edit-count-iosInstructionsEn')).toHaveText(`${fixture.distribution.iosInstructionsEn.length} of 600 characters used.`);
    await page.getByTestId('growth-edit-maintenanceEn').pressSequentially('Back soon');
    await expect(page.getByTestId('growth-edit-count-maintenanceEn')).toHaveText('9 of 600 characters used.');
    await page.getByTestId('growth-edit-buildLabel').fill('');
    await page.getByTestId('growth-edit-buildLabel').pressSequentially('1234567890'.repeat(4) + 'XYZ');
    await expect(page.getByTestId('growth-edit-buildLabel')).toHaveValue('1234567890'.repeat(4));

    // A pasted text is cut at the limit, and exactly at the limits is sent.
    await page.getByTestId('growth-edit-buildLabel').fill('b'.repeat(41));
    await expect(page.getByTestId('growth-edit-buildLabel')).toHaveValue('b'.repeat(40));
    await page.getByTestId('growth-edit-maintenanceSw').fill('m'.repeat(601));
    await expect(page.getByTestId('growth-edit-maintenanceSw')).toHaveValue('m'.repeat(600));
    await page.getByTestId('growth-edit-instructionsEn').fill('i'.repeat(600));
    await expect(page.getByTestId('growth-edit-count-maintenanceSw')).toHaveText('600 of 600 characters used.');
    await page.getByTestId('growth-edit-reason').fill('Longer texts');
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('App links saved.')).toBeVisible();
    expect(state.puts).toEqual([{ maintenanceEn: 'Back soon', maintenanceSw: 'm'.repeat(600), iosInstructionsEn: 'i'.repeat(600), testflightBuildLabel: 'b'.repeat(40), reason: 'Longer texts', expectedVersion: 4 }]);

    // Values already over the limit when the form opens (saved before the limits existed) are stopped before sending.
    state.distribution = { ...state.distribution, testflightBuildLabel: 'b'.repeat(41), maintenanceSw: 'm'.repeat(601), iosInstructionsEn: 'i'.repeat(601) };
    await page.reload();
    await page.getByTestId('growth-edit-open').click();
    await expect(page.getByTestId('growth-edit-count-maintenanceSw')).toHaveText('601 of 600 characters used.');
    await page.getByTestId('growth-edit-verifiedNow').check();
    await page.getByTestId('growth-edit-reason').fill('Checked');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('This label is too long. Keep it to 40 characters or fewer.')).toBeVisible();
    await expect(page.getByText('This text is too long. Keep it to 600 characters or fewer.')).toHaveCount(2);
    await expect(page.getByTestId('growth-edit-note')).toHaveText('Correct the marked fields before saving.');
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    expect(state.puts).toHaveLength(1);
  });

  test('“iPhone app is available” needs a channel and that channel’s link; a channel alone does not need its link', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    const channel = page.getByTestId('growth-edit-iosChannel');
    await page.getByTestId('growth-edit-reason').fill('Pause iPhone installs');

    // Available + "Nowhere": stopped in the browser, marked on the channel control.
    await channel.selectOption('none');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Choose TestFlight or App Store first: the iPhone app cannot be available while iPhone visitors are sent nowhere.')).toBeVisible();
    await expect(channel).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('growth-edit-note')).toHaveText('Correct the marked fields before saving.');
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);

    // Available + App Store without its link: stopped on the link.
    await channel.selectOption('app_store');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Add this link first: iPhone visitors are set to go here.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-iosAppStoreUrl')).toHaveAttribute('aria-invalid', 'true');
    await expect(channel).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    expect(state.puts).toHaveLength(0);

    // Not available: the App Store may be chosen ahead of its link, as the server allows.
    await page.getByTestId('growth-edit-iosAvailable').uncheck();
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByTestId('growth-confirm-consequence')).toHaveText('iPhone visitors on fitflex.africa/join will get no install link. They will see the “not available” message.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('App links saved.')).toBeVisible();
    expect(state.puts).toEqual([{ iosAvailable: false, iosChannel: 'app_store', reason: 'Pause iPhone installs', expectedVersion: 4 }]);

    // Not available + "Nowhere" is fine too.
    await page.getByTestId('growth-edit-open').click();
    await channel.selectOption('none');
    await page.getByTestId('growth-edit-reason').fill('No channel for now');
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('App links saved.').first()).toBeVisible();
    await expect.poll(() => state.puts.length).toBe(2);
    expect(state.puts[1]).toEqual({ iosChannel: 'none', reason: 'No channel for now', expectedVersion: 5 });

    // Android: available without the Google Play link is stopped the same way.
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-androidUrl').fill('');
    await page.getByTestId('growth-edit-reason').fill('Remove link');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByText('Add the Google Play link first: the Android app cannot be available without it.')).toBeVisible();
    expect(state.puts).toHaveLength(2);
  });

  test('each field the server refuses (channel_url_missing, invalid_field, invalid_date) is marked with its own message', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-buildLabel').fill('1.4.1 (58)');
    await page.getByTestId('growth-edit-reason').fill('New build');
    const attempt = async (json: Json) => {
      state.putAnswer = { status: 400, json };
      await page.getByTestId('growth-edit-review').click();
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    };
    const note = page.getByTestId('growth-edit-note');

    await attempt({ error: 'channel_url_missing', field: 'iosChannel' });
    await expect(page.getByText('Choose TestFlight or App Store first: the iPhone app cannot be available while iPhone visitors are sent nowhere.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-iosChannel')).toHaveAttribute('aria-invalid', 'true');
    await expect(note).toHaveText('Correct the marked fields before saving.');

    await attempt({ error: 'channel_url_missing', field: 'iosTestflightUrl' });
    await expect(page.getByText('Add this link first: iPhone visitors are set to go here.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-iosTestflightUrl')).toHaveAttribute('aria-invalid', 'true');
    // The last answer's mark has gone: one refusal at a time.
    await expect(page.getByTestId('growth-edit-iosChannel')).not.toHaveAttribute('aria-invalid', 'true');

    await attempt({ error: 'channel_url_missing', field: 'androidUrl' });
    await expect(page.getByText('Add the Google Play link first: the Android app cannot be available without it.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-androidUrl')).toHaveAttribute('aria-invalid', 'true');

    await attempt({ error: 'invalid_field', field: 'testflightBuildLabel' });
    await expect(page.getByText('The server did not accept this label. Keep it to 40 characters or fewer.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-buildLabel')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('growth-edit-buildLabel')).toHaveValue('1.4.1 (58)');

    for (const [field, testId] of [['maintenanceEn', 'maintenanceEn'], ['maintenanceSw', 'maintenanceSw'], ['iosInstructionsEn', 'instructionsEn'], ['iosInstructionsSw', 'instructionsSw']]) {
      await attempt({ error: 'invalid_field', field });
      await expect(page.getByText('The server did not accept this text. Keep it to 600 characters or fewer.')).toHaveCount(1);
      await expect(page.getByTestId(`growth-edit-${testId}`), field).toHaveAttribute('aria-invalid', 'true');
    }

    await attempt({ error: 'invalid_field', field: 'iosChannel' });
    await expect(page.getByText('The server did not accept this choice. Choose one of the options again.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-iosChannel')).toHaveAttribute('aria-invalid', 'true');

    await attempt({ error: 'invalid_date', field: 'testflightBuildExpiresAt' });
    await expect(page.getByText('The server did not accept this date. Choose the date again.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-buildExpires')).toHaveAttribute('aria-invalid', 'true');
    await expect(note).toHaveText('Correct the marked fields before saving.');
    // Changing the date clears the mark.
    await page.getByTestId('growth-edit-buildExpires').fill('2027-04-01');
    await expect(page.getByText('The server did not accept this date.')).toHaveCount(0);

    // Fields with no slot of their own (tick boxes) are named in the note.
    await attempt({ error: 'invalid_field', field: 'iosAvailable' });
    await expect(note).toHaveText('The server did not accept “iPhone app available”. Nothing was saved. Check it and try again.');
    await attempt({ error: 'invalid_date', field: 'lastVerifiedAt' });
    await expect(note).toHaveText('The server did not accept “Links last checked”. Nothing was saved. Check it and try again.');
    // No field named at all: the plain "couldn't be saved".
    await attempt({ error: 'invalid_field' });
    await expect(note).toHaveText('The change couldn’t be saved. Nothing was changed. Try again.');

    // Nothing typed was lost, and a save that is accepted still goes through.
    state.putAnswer = null;
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('App links saved.')).toBeVisible();
    expect(state.puts.at(-1)).toEqual({ testflightBuildLabel: '1.4.1 (58)', testflightBuildExpiresAt: '2027-04-01T20:59:59.000Z', reason: 'New build', expectedVersion: 4 });
  });

  test('400 nothing_to_change and expected_version_required say what happened', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-buildLabel').fill('1.4.1 (58)');
    await page.getByTestId('growth-edit-reason').fill('New build');

    state.putAnswer = { status: 400, json: { error: 'nothing_to_change' } };
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('growth-edit-note')).toHaveText('The server found nothing to change: these values are already saved.');
    await expect(page.getByTestId('growth-edit-buildLabel')).toHaveValue('1.4.1 (58)');
    await expect(page.getByTestId('growth-edit-review')).toBeEnabled();

    state.putAnswer = { status: 400, json: { error: 'expected_version_required', field: 'expectedVersion' } };
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('growth-conflict')).toContainText('The save did not say which version of the app links you were editing, so nothing was saved.');
    await expect(page.getByTestId('growth-edit-review')).toBeDisabled();
    state.putAnswer = null;
    await page.getByTestId('growth-conflict-reload').click();
    await expect(page.getByTestId('growth-conflict')).toHaveCount(0);
    await expect(page.getByTestId('growth-edit')).toHaveCount(0);
    await expect(page.getByTestId('growth-dist-version')).toContainText('Version 4');
  });

  test('iPhone instructions: the help text says where they appear and that they are plain text', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    const hint = 'Shown on the join page under the iPhone install steps, only while iPhone visitors are sent to TestFlight. It appears as plain text: a web address in it will not be a link. Leave empty for no extra text.';
    await expect(page.getByText(hint)).toHaveCount(2);
    for (const f of ['instructionsEn', 'instructionsSw']) await expect(page.getByTestId(`growth-edit-${f}`)).toHaveAccessibleDescription(new RegExp(`^${hint.replace(/[.]/g, '\\.')} \\d+ of 600 characters used\\.$`));

    await page.evaluate(() => localStorage.setItem('locale', 'sw'));
    await setup(page, SUPER, state, 'sw');
    await page.reload();
    await page.getByTestId('growth-edit-open').click();
    await expect(page.getByText('Yanaonekana kama maandishi ya kawaida: anwani ya tovuti ndani yake haitakuwa kiungo.')).toHaveCount(2);
    await expect(page.getByTestId('growth-edit-count-maintenanceEn')).toHaveText('Herufi 0 kati ya 600 zimetumika.');
  });

  test('nothing changed is not sent; discarding sends nothing', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-reason').fill('No change');
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByTestId('growth-edit-note')).toHaveText('You haven’t changed anything yet.');
    await page.getByTestId('growth-edit-buildLabel').fill('9.9.9');
    await page.getByTestId('growth-edit-cancel').click();
    await expect(page.getByTestId('growth-edit')).toHaveCount(0);
    expect(state.puts).toHaveLength(0);
  });

  test('switching iPhone visitors to the App Store: the confirmation says what happens, then PUT carries only the changes, the reason and the version', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    // The field says what the server accepts before anything is typed.
    await expect(page.getByText('with nothing after the app id (no “?” or “#” part). A link to any other app is refused.')).toBeVisible();
    await page.getByTestId('growth-edit-iosAppStoreUrl').fill('https://apps.apple.com/tz/app/fitflex-africa/id6828055385');
    await page.getByTestId('growth-edit-iosChannel').selectOption('app_store');
    await page.getByTestId('growth-edit-reason').fill('  Apple approved the public app  ');
    await page.getByTestId('growth-edit-review').click();

    const confirm = page.getByTestId('growth-confirm');
    await expect(confirm.getByTestId('growth-confirm-consequence')).toHaveText('iPhone visitors on fitflex.africa/join will be sent to the App Store: https://apps.apple.com/tz/app/fitflex-africa/id6828055385');
    await expect(confirm.getByTestId('growth-confirm-fields').locator('li')).toHaveText(['App Store link', 'iPhone visitors go to']);
    // Nothing is sent until the admin confirms.
    expect(state.puts).toHaveLength(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    expect(state.puts).toHaveLength(0);

    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('App links saved.')).toBeVisible();
    expect(state.puts).toEqual([{ iosAppStoreUrl: 'https://apps.apple.com/tz/app/fitflex-africa/id6828055385', iosChannel: 'app_store', reason: 'Apple approved the public app', expectedVersion: 4 }]);

    // The page shows what the server now holds, and the change is in the history.
    await expect(page.getByTestId('growth-edit')).toHaveCount(0);
    await expect(page.getByTestId('growth-dist-ios-channel')).toHaveText('App Store');
    await expect(page.getByTestId('growth-dist-ios-active-url')).toHaveText('https://apps.apple.com/tz/app/fitflex-africa/id6828055385');
    await expect(page.getByTestId('growth-dist-version')).toContainText('Version 5');
    await expect(page.getByTestId('growth-history-entry')).toHaveCount(3);
    await expect(page.getByTestId('growth-history-entry').nth(0)).toContainText('Apple approved the public app');
    await expect(page.getByTestId('growth-history-entry').nth(0)).toContainText('iPhone visitors go to: TestFlight → App Store');
  });

  test('other changes: a new TestFlight link, expiry date, checked today and a cleared notice', async ({ page }) => {
    const state = fresh();
    state.distribution = { ...state.distribution, maintenanceEn: 'Back soon', maintenanceSw: 'Tutarudi hivi karibuni' };
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-iosTestflightUrl').fill('https://testflight.apple.com/join/NewLink99');
    await page.getByTestId('growth-edit-buildExpires').fill('2027-03-15');
    await page.getByTestId('growth-edit-verifiedNow').check();
    await page.getByTestId('growth-edit-maintenanceEn').fill('');
    await page.getByTestId('growth-edit-androidAvailable').uncheck();
    await page.getByTestId('growth-edit-reason').fill('Build 58');
    await page.getByTestId('growth-edit-review').click();
    const lines = page.getByTestId('growth-confirm-consequence');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveText('iPhone visitors on fitflex.africa/join will be sent to TestFlight: https://testflight.apple.com/join/NewLink99');
    await expect(lines.nth(1)).toContainText('Android visitors on fitflex.africa/join will get no install link');
    const before = Date.now();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('App links saved.')).toBeVisible();
    const { lastVerifiedAt, ...rest } = state.puts[0];
    expect(rest).toEqual({
      iosTestflightUrl: 'https://testflight.apple.com/join/NewLink99', maintenanceEn: null, androidAvailable: false,
      // The end of 15 March in East Africa Time.
      testflightBuildExpiresAt: '2027-03-15T20:59:59.000Z', reason: 'Build 58', expectedVersion: 4,
    });
    expect(Math.abs(Date.parse(lastVerifiedAt) - before)).toBeLessThan(60_000);
  });

  test('409 version_conflict: says someone else changed it, and reloading shows the latest', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-buildLabel').fill('1.4.1 (58)');
    await page.getByTestId('growth-edit-reason').fill('New build');
    state.putAnswer = { status: 409, json: { error: 'version_conflict' } };
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('growth-conflict')).toContainText('Someone else changed the app links while you were editing. Your changes were not saved.');
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    // Saving again on the old version is not offered.
    await expect(page.getByTestId('growth-edit-review')).toBeDisabled();
    expect(state.puts).toHaveLength(1);

    state.distribution = { ...state.distribution, version: 5, testflightBuildLabel: '1.4.2 (59)', updatedBy: 'Juma Said' };
    state.putAnswer = null;
    await page.getByTestId('growth-conflict-reload').click();
    await expect(page.getByTestId('growth-conflict')).toHaveCount(0);
    await expect(page.getByTestId('growth-dist-version')).toContainText('Version 5');
    await expect(page.getByTestId('growth-dist')).toContainText('1.4.2 (59)');
    await expect(page.getByTestId('growth-edit')).toHaveCount(0);
  });

  test('a link or reason the server refuses is shown on its field; nothing is lost', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/?tab=distribution');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-iosTestflightUrl').fill('https://testflight.apple.com/join/NewLink99');
    await page.getByTestId('growth-edit-reason').fill('ok');
    state.putAnswer = { status: 400, json: { error: 'invalid_url', field: 'iosTestflightUrl' } };
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('The server did not accept this link.')).toBeVisible();
    await expect(page.getByTestId('growth-edit-iosTestflightUrl')).toHaveValue('https://testflight.apple.com/join/NewLink99');

    // Another app's App Store page passes the browser's check (the app id is the server's setting) and is refused there.
    await page.getByTestId('growth-edit-iosAppStoreUrl').fill('https://apps.apple.com/tz/app/another-app/id1234567890');
    state.putAnswer = { status: 400, json: { error: 'invalid_url', field: 'iosAppStoreUrl' } };
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('It must be the FitFlex app’s own App Store page')).toBeVisible();
    await expect(page.getByTestId('growth-edit-iosAppStoreUrl')).toHaveValue('https://apps.apple.com/tz/app/another-app/id1234567890');
    await page.getByTestId('growth-edit-iosAppStoreUrl').fill('');

    state.putAnswer = { status: 400, json: { error: 'reason_too_short' } };
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Say why you are making this change.')).toBeVisible();

    state.putAnswer = { status: 500, json: { error: 'internal' } };
    await page.getByTestId('growth-edit-reason').fill('A longer reason');
    await page.getByTestId('growth-edit-review').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('growth-edit-note')).toHaveText('The change couldn’t be saved. Nothing was changed. Try again.');
  });

  test('server switch off (404 feature_disabled): a plain "not switched on" state on every tab', async ({ page }) => {
    const state = fresh();
    state.serverOff = true;
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    await setup(page, SUPER, state);
    await page.goto('/admin/growth/');
    await expect(page.getByTestId('growth-server-off')).toContainText('Not switched on on the server yet');
    await expect(page.getByTestId('growth-server-off')).toContainText('Nothing is wrong with your account');
    await expect(page.getByRole('heading', { level: 1, name: 'Growth & acquisition' })).toBeVisible();
    await page.getByRole('tab', { name: 'App links' }).click();
    await expect(page.getByTestId('growth-server-off')).toContainText('Not switched on on the server yet');
    await expect(page.getByTestId('growth-edit-open')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('a failed load can be tried again', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    let fail = true;
    await page.route(`${API}/admin/acquisition/overview**`, route => (fail ? route.fulfill({ status: 500, json: { error: 'internal' } }) : route.fallback()));
    await page.goto('/admin/growth/');
    await expect(page.getByTestId('growth-error')).toContainText('This couldn’t be loaded');
    fail = false;
    await page.getByTestId('growth-retry').click();
    await expect(page.getByTestId('growth-card-visits')).toContainText('4,820');
  });

  test('Swahili: headings, tabs, the limits notice and the app links page', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state, 'sw');
    await page.goto('/admin/growth/');
    await expect(page.getByRole('heading', { level: 1, name: 'Ukuaji na upatikanaji wa wateja' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Muhtasari' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Viungo vya programu' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ukurasa wa kujiunga (fitflex.africa/join)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Usajili ndani ya programu' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Watu walivyotusikia' })).toBeVisible();
    await expect(page.getByTestId('growth-limits')).toContainText('Kubofya kiungo cha duka si kusakinisha');
    await expect(page.getByTestId('growth-heard-friend')).toContainText('Rafiki');
    await expect(page.locator('nav a[href^="/admin/growth"]').first()).toContainText('Ukuaji na upatikanaji wa wateja');
    await page.getByRole('tab', { name: 'Kampeni' }).click();
    await expect(page.getByRole('heading', { name: 'Kampeni' })).toBeVisible();
    await expect(page.getByTestId('growth-campaigns-row').nth(1)).toContainText('(hakuna)');
    await expect(page.getByTestId('growth-campaigns-row').nth(1).getByTestId('growth-campaigns-cell-paid')).toHaveText('Haionyeshwi');
    await expect(page.getByTestId('growth-campaigns-hidden-note')).toContainText('hufichwa kwa vikundi vyenye usajili chini ya 5');
    await expect(page.getByTestId('growth-campaigns-trust')).toContainText('Usitumie takwimu hizi kuwalipa washirika.');
    await page.getByRole('tab', { name: 'Viungo vya programu' }).click();
    await expect(page.getByRole('heading', { name: 'Ukurasa wa kujiunga unawapeleka watu wapi' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Historia ya mabadiliko' })).toBeVisible();
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('Zimebaki siku 11');
    await page.getByTestId('growth-edit-open').click();
    await page.getByTestId('growth-edit-iosChannel').selectOption('none');
    await page.getByTestId('growth-edit-reason').fill('Jaribio');
    await page.getByTestId('growth-edit-review').click();
    // Available with nowhere to send people is stopped, in Swahili.
    await expect(page.getByText('Chagua TestFlight au App Store kwanza: programu ya iPhone haiwezi kupatikana wakati wageni wa iPhone hawapelekwi popote.')).toBeVisible();
    await expect(page.getByTestId('growth-confirm')).toHaveCount(0);
    await page.getByTestId('growth-edit-iosAvailable').uncheck();
    await page.getByTestId('growth-edit-review').click();
    await expect(page.getByTestId('growth-confirm-consequence')).toContainText('Wageni wa iPhone kwenye fitflex.africa/join hawatapata kiungo cha kusakinisha');

    // One day left has its own Swahili wording.
    state.distribution = { ...state.distribution, expiry: { daysLeft: 1, state: 'warn_7' } };
    await page.goto('/admin/growth/?tab=distribution');
    await expect(page.getByTestId('growth-expiry-badge')).toHaveText('Imebaki siku 1');
    await expect(page.getByTestId('growth-expiry-alert')).toContainText('linaisha muda baada ya siku 1.');
  });

  test('every string has English and Swahili, and no Swahili value is a copy of a sentence', async () => {
    const en = growthMessages.en as Record<string, string>; const sw = growthMessages.sw as Record<string, string>;
    expect(Object.keys(sw).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(sw)) expect(v.trim(), k).not.toBe('');
    // Brand names and bare URL patterns are the same in both languages; anything with three or more words must differ.
    const words = (v: string) => v.replace(/\{\w+\}/g, '').split(/\s+/).filter(w => /[a-z]/i.test(w)).length;
    const copied = Object.keys(en).filter(k => en[k] === sw[k] && words(en[k]) >= 3 && !en[k].startsWith('https://'));
    expect(copied).toEqual([]);
    // Placeholders survive translation.
    for (const k of Object.keys(en)) expect((sw[k].match(/\{\w+\}/g) ?? []).sort(), k).toEqual((en[k].match(/\{\w+\}/g) ?? []).sort());
  });

  test('portal staff without the growth permission are kept out and nothing is requested', async ({ page }) => {
    const state = fresh();
    await setup(page, staff('s-analytics', 'analytics'), state);
    await page.goto('/admin/growth/?tab=distribution');
    // The Shell sends them to a page they may open.
    await expect(page).not.toHaveURL(/\/admin\/growth/);
    await expect(page.locator('nav a[href^="/admin/analytics"]').first()).toBeAttached();
    await expect(page.getByTestId('growth-page')).toHaveCount(0);
    await expect(page.locator('nav a[href^="/admin/growth"]')).toHaveCount(0);
    expect(growthCalls(state)).toBe(0);
  });

  test('the server refusing (403) shows the permission message, not a crash', async ({ page }) => {
    const state = fresh();
    await setup(page, staff('s-growth', 'growth'), state);
    await page.route(`${API}/admin/app-distribution`, route => route.fulfill({ status: 403, json: { error: 'acl_forbidden' } }));
    await page.goto('/admin/growth/?tab=distribution');
    await expect(page.getByTestId('growth-server-forbidden')).toContainText('Ask a FitFlex administrator');
  });

  test('the growth permission is offered on Portal Users', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/users/');
    await page.getByRole('button', { name: 'New user' }).click();
    await expect(page.getByText('Growth & acquisition: figures and app links')).toBeVisible();
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_ACQUISITION_GATEWAY=false');

  test('no nav item; /admin/growth is the not-found page and nothing is requested', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/');
    await expect(page.locator('nav a').first()).toBeVisible();
    await expect(page.locator('nav a[href^="/admin/growth"]')).toHaveCount(0);
    await page.goto('/admin/growth/?tab=distribution');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.getByTestId('growth-page')).toHaveCount(0);
    expect(growthCalls(state)).toBe(0);
  });

  test('the growth permission is not offered on Portal Users', async ({ page }) => {
    const state = fresh();
    await setup(page, SUPER, state);
    await page.goto('/admin/users/');
    await page.getByRole('button', { name: 'New user' }).click();
    await expect(page.getByText('ACL Permissions', { exact: true })).toBeVisible();
    await expect(page.getByText('Growth & acquisition: figures and app links')).toHaveCount(0);
  });
});
