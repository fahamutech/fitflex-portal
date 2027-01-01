import { expect, test, type Page } from '@playwright/test';
import { messages } from '../../src/lib/i18n';
import { dropAt, dropText, highestDrop, leftText, levelList, passVisitsFrom, planPreview, usedUpText, visitsByLevelFrom, type LevelVisits } from '../../src/lib/pass-visits';
import { ADMIN, API, Json } from './helpers/b2b-mock';

// Every FitFlex Pass opens every gym level (server switch PASS_ALL_GYMS). Mocked: the answers below are what the backend's own
// services gave for a Basic pass (docs/pass-all-gyms.md in fitflex-functions). The web check-in and the member portal have
// theirs in web-checkin.spec.ts and member-portal.spec.ts.
const lv = (level: string, left: number, max: number, after: [number, number, number, number] | null, listed = true): LevelVisits => ({
  level, listed, left, max, after: after && { standard: after[0], midtier: after[1], premium: after[2], luxury_executive: after[3], above_luxury: 0 },
});
/** Basic after one visit at a Luxury gym. */
const AFTER_LUXURY = { visitsMade: 1, levels: [
  lv('standard', 8, 16, [7, 3, 1, 0]), lv('midtier', 4, 8, [6, 3, 1, 0]), lv('premium', 2, 4, [4, 2, 1, 0]),
  lv('luxury_executive', 0, 1, null), lv('above_luxury', 0, 1, null, false),
] };
/** …and one more at a Standard gym: Luxury is used up. */
const AFTER_BOTH = { visitsMade: 2, levels: [
  lv('standard', 7, 16, [6, 3, 1, 0]), lv('midtier', 3, 8, [5, 2, 1, 0]), lv('premium', 1, 4, [3, 1, 0, 0]),
  lv('luxury_executive', 0, 1, null), lv('above_luxury', 0, 1, null, false),
] };
const en = (k: keyof typeof messages.en) => messages.en[k];
const sw = (k: keyof typeof messages.en) => messages.sw[k];

test.describe('what a member and a gym read', () => {
  test('visits at each level, highest first, joined with "or"', () => {
    expect(leftText(passVisitsFrom(AFTER_LUXURY)!, en)).toBe('You have left: Premium 2 times, or Mid-tier 4 times, or Standard 8 times.');
    expect(leftText(passVisitsFrom(AFTER_LUXURY)!, sw)).toBe('Umebaki na Premium mara 2, au Mid-tier mara 4, au Standard mara 8.');
    const executive = visitsByLevelFrom([{ level: 'standard', visits: 30 }, { level: 'midtier', visits: 30 }, { level: 'premium', visits: 30 }, { level: 'luxury_executive', visits: 28 }]);
    expect(levelList(executive, sw)).toBe('Luxury mara 28, au Premium kila siku, au Mid-tier kila siku, au Standard kila siku');
    // On sale: every number is the most, since a visit at one level leaves fewer at the others.
    expect(levelList(visitsByLevelFrom([{ level: 'standard', visits: 16 }, { level: 'luxury_executive', visits: 1 }]), sw, true)).toBe('Luxury hadi mara 1, au Standard hadi mara 16');
  });

  test('a level that is used up is named, with what is left elsewhere', () => {
    expect(usedUpText(passVisitsFrom(AFTER_BOTH)!, 'luxury_executive', sw)).toBe('Umemaliza visits za Luxury mwezi huu. Bado una Premium mara 1, au Mid-tier mara 3, au Standard mara 7.');
    expect(usedUpText(passVisitsFrom(AFTER_BOTH)!, 'above_luxury', en, 'they')).toBe('Their visits to this gym for this month are finished. They still have Premium 1 time, or Mid-tier 3 times, or Standard 7 times.');
    expect(usedUpText({ levels: AFTER_BOTH.levels.map(l => ({ ...l, left: 0 })) }, 'standard', en)).toBe('No visits left on this pass.');
  });

  test('the warning names the highest level that loses a visit, and there is none otherwise', () => {
    const v = passVisitsFrom(AFTER_LUXURY)!;
    expect(dropAt(v, 'standard')).toEqual({ level: 'premium', from: 2, to: 1 });
    expect(dropAt(v, 'luxury_executive')).toBeNull();
    // Half of a fresh Basic pass used at Standard gyms: one more visit there takes the Luxury one.
    expect(dropAt({ levels: [lv('standard', 8, 16, [7, 3, 1, 0]), lv('luxury_executive', 1, 1, [0, 0, 0, 0])] }, 'standard')).toEqual({ level: 'luxury_executive', from: 1, to: 0 });
    expect(dropText({ level: 'premium', from: 4, to: 3 }, sw)).toBe('Ukiingia hapa, utabaki na Premium mara 3 badala ya 4.');
    expect(highestDrop([{ level: 'midtier', from: 8, to: 7 }, { level: 'luxury_executive', from: 2, to: 1 }])).toEqual({ level: 'luxury_executive', from: 2, to: 1 });
    expect(highestDrop(undefined)).toBeNull();
  });

  test('an older server: nothing to show; every text has its Swahili', () => {
    expect(passVisitsFrom(undefined)).toBeNull();
    expect(passVisitsFrom({ levels: [] })).toBeNull();
    expect(visitsByLevelFrom(undefined)).toEqual([]);
    const keys = Object.keys(messages.en).filter(k => k.startsWith('plv.')) as (keyof typeof messages.en)[];
    expect(keys.length).toBeGreaterThan(25);
    for (const k of keys) expect(messages.sw[k], k).toBeTruthy();
    // Members and gyms are never told about a total or points.
    for (const k of keys.filter(x => !x.startsWith('plv.set.'))) expect(`${messages.en[k]} ${messages.sw[k]}`, k).not.toMatch(/point|total|jumla/i);
  });
});

async function scan(page: Page, status: number, body: unknown, locale: 'en' | 'sw' = 'en') {
  await page.addInitScript((l) => {
    localStorage.setItem('token', 'operator-e2e-token');
    localStorage.setItem('user', JSON.stringify({ id: 'operator-1', userType: 'gym_operator', email: 'operator@example.com', gymId: 'gym-1' }));
    localStorage.setItem('locale', l);
  }, locale);
  await page.route(`${API}/**`, route => {
    const isScan = new URL(route.request().url()).pathname === '/operator/checkins' && route.request().method() === 'POST';
    return route.fulfill(isScan ? { status, json: body } : { json: [] });
  });
  await page.goto('/scan');
  await page.getByTestId('manual-token').fill('usr_test.123.sig');
  await page.getByTestId('manual-submit').click();
}
const CHECKED_IN = { ok: true, checkin: { id: 'c1', memberId: 'm1', memberPublicId: 'FF-1024', passTier: 'basic', visitNumberInCycle: 1 } };

test.describe('gym scanner', () => {
  test('after a visit the gym sees what the member has left', async ({ page }) => {
    await scan(page, 200, { ...CHECKED_IN, passVisits: AFTER_LUXURY }, 'sw');
    await expect(page.getByTestId('scan-mark-success')).toBeVisible();
    await expect(page.getByTestId('scan-pass-left')).toHaveText('Amebaki na Premium mara 2, au Mid-tier mara 4, au Standard mara 8.');
  });

  test('Luxury used up: the refusal says so and what is still open', async ({ page }) => {
    await scan(page, 409, { ok: false, failure: 'visits_exhausted', passVisits: AFTER_BOTH, passLevel: 'luxury_executive' });
    await expect(page.getByTestId('scan-mark-error')).toBeVisible();
    await expect(page.getByTestId('scan-result')).toContainText('Not allowed in');
    await expect(page.getByTestId('scan-failure-message')).toHaveText('Their Luxury visits for this month are finished. They still have Premium 1 time, or Mid-tier 3 times, or Standard 7 times.');
  });

  test('switch off on the server: the screen is as before', async ({ page }) => {
    await scan(page, 200, CHECKED_IN);
    await expect(page.getByTestId('scan-result')).toContainText('FF-1024');
    await expect(page.getByTestId('scan-pass-left')).toHaveCount(0);
  });
});

const TIERS: Json[] = [
  { key: 'basic', label: 'Basic', monthlyPrice: 60000, visits: 16, gymAccess: 'standard' },
  { key: 'pro', label: 'Pro', monthlyPrice: 150000, visits: 18, gymAccess: 'midtier' },
  { key: 'premium', label: 'Premium', monthlyPrice: 250000, visits: 24, gymAccess: 'premium' },
  { key: 'executive', label: 'Executive', monthlyPrice: 400000, visits: 28, gymAccess: 'luxury_executive' },
];

async function settings(page: Page, subscriptionTiers: Json[], locale: 'en' | 'sw' = 'en') {
  const saved = { id: 'platform', subscriptionTiers, payoutBands: [], paymentPeriodDays: 14, payoutModel: 'commission', currency: 'TZS', updatedAt: '2026-12-31T08:00:00Z' };
  const puts: Json[] = [];
  await page.addInitScript(([u, l]) => {
    localStorage.setItem('token', 'tiers-e2e-token'); localStorage.setItem('user', JSON.stringify(u)); localStorage.setItem('locale', l as string);
  }, [ADMIN, locale] as const);
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    if (path === '/admin/settings' && req.method() === 'GET') return route.fulfill({ json: saved });
    if (path === '/admin/settings' && req.method() === 'PUT') {
      puts.push(req.postDataJSON() as Json);
      return route.fulfill({ json: { ...saved, ...(req.postDataJSON() as Json) } });
    }
    if (path === '/me/personas' || path === '/me/invitations') return route.fulfill({ status: 404, json: { error: 'not_found' } });
    return route.fulfill({ json: req.method() === 'GET' ? [] : {} });
  });
  await page.goto('/admin/settings');
  await expect(page.getByTestId('tiers-editor')).toBeVisible();
  return puts;
}

test.describe('Settings: what each pass gives', () => {
  test('flag off and nothing set: the part is absent', async ({ page }) => {
    await settings(page, TIERS);
    await expect(page.getByTestId('pass-all-gyms-editor')).toHaveCount(0);
  });

  test('the agreed numbers give the agreed visits, a bad number is not saved, and both are sent', async ({ page }) => {
    const puts = await settings(page, [{ ...TIERS[0], allGyms: { budget: 16, maxVisits: 30 } }, ...TIERS.slice(1)]);
    await page.getByTestId('pass-all-gyms-fill').click();
    const LEVELS = ['luxury_executive', 'premium', 'midtier', 'standard'];
    const expected = [[1, 4, 8, 16], [3, 10, 20, 30], [6, 24, 30, 30], [28, 30, 30, 30]];
    for (const [i, row] of expected.entries()) {
      for (const [j, n] of row.entries()) await expect(page.getByTestId(`all-gyms-${i}-${LEVELS[j]}`)).toHaveText(String(n));
    }

    await page.getByTestId('all-gyms-0-budget').fill('7');
    await expect(page.getByTestId('all-gyms-0-error')).toBeVisible();
    await page.getByRole('button', { name: /Save all/ }).click();
    await expect(page.getByText('Fix the subscription tiers marked below before saving.')).toBeVisible();
    expect(puts).toHaveLength(0);

    await page.getByTestId('all-gyms-0-budget').fill('24');
    await page.getByTestId('all-gyms-0-maxLuxury').fill('2');
    await expect(page.getByTestId('all-gyms-0-luxury_executive')).toHaveText('2');
    await page.getByTestId('all-gyms-0-maxLuxury').fill('');
    await expect(page.getByTestId('all-gyms-0-luxury_executive')).toHaveText('3');
    await page.getByTestId('all-gyms-3-clear').click();
    await page.getByRole('button', { name: /Save all/ }).click();
    await expect.poll(() => puts.length).toBe(1);
    expect((puts[0].subscriptionTiers as Json[]).map(r => r.allGyms)).toEqual([
      { budget: 24, maxVisits: 30 }, { budget: 40, maxVisits: 30, maxLuxury: 3 }, { budget: 96, maxVisits: 30, maxLuxury: 6 }, null,
    ]);
  });

  test('a pass without a total has no preview', () => {
    expect(planPreview({ key: 'basic', label: 'Basic', monthlyPrice: 60000, visits: 16, gymAccess: 'standard' })).toBeNull();
  });
});
