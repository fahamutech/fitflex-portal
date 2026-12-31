// A claimed listing becomes a partner gym (gym directory Phase 5): /admin/gym-activation. A REAL local backend on an isolated
// test database, with the real verification checklist. All gyms and people are made up.
import { expect, test, type Page } from '@playwright/test';
import { ROOT, STAFF, act, add, agreed, api, digits, flagOn, name, noSidewaysScroll, offline, run, shot, signIn, sql, type Claims } from './gym-directory.helpers';

test.beforeEach(({ context }) => offline(context));
const PARTNERS: Claims = { sub: 'e2e_ga_partners', userType: 'admin', portalUser: true, aclPermissions: ['gyms', 'kyc'] };

test.describe('flag off', () => {
  test.skip(flagOn, 'needs a portal built with NEXT_PUBLIC_GYM_ACTIVATION=false');
  test('the page is the not-found page and has no menu item', async ({ page }) => {
    await signIn(page, { sub: 'a', userType: 'admin' });
    await page.goto('/admin/gym-activation');
    await expect(page.getByRole('heading', { name: /not found/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'New partner gyms' })).toHaveCount(0);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs the real backend');
  let count = 0;
  /** A published listing whose owner has been confirmed: a claim, approved after a visit. */
  async function claimed(s: string) {
    const n = ++count; const id = `e2e_ga_${run}_${n}`; const number = `+25575${n}${digits}`;
    await sql(`INSERT INTO "Person" (id, status) VALUES ($1, 'active')`, [`per_${id}`]);
    await sql(`INSERT INTO "User" (id, "userType", "displayName", "personId", "accountStatus", "approvalStatus", phone, "updatedAt") VALUES ($1, 'gym_operator', $2, $3, 'active', 'approved', $4, now())`, [id, `Owner ${s}`, `per_${id}`, number]);
    await sql(`INSERT INTO "LoginIdentifier" (id, "personId", type, value, "normalizedValue", "verifiedAt", status) VALUES ($1, $2, 'phone', $3, $3, now(), 'active')`, [`lid_${id}`, `per_${id}`, number]);
    const owner: Claims = { sub: id, userType: 'gym_operator' };
    const l = await add(s, { location: 'Plot 4, Chole Road' });
    expect((await agreed(l.id)).status).toBe(200);
    expect((await act(l.id, 'visibility', { listingVisibility: 'published', reason: 'ready' })).status).toBe(200);
    const claim = await api('POST', '/owner/gym-claims', { gymId: l.id, role: 'owner', contactPhone: '0712 000 999' }, owner);
    expect(claim.status, JSON.stringify(claim.body)).toBe(201);
    const done = await api('POST', `/admin/gym-claims/${claim.body.claim.id}/decision`, { decision: 'approve', checks: ['site_visit'] }, STAFF);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return { id: l.id as string, owner };
  }
  /** What the owner and the visit still have to do, done through the real verification routes. */
  async function finish({ id, owner }: { id: string; owner: Claims }) {
    await sql(`UPDATE "Gym" SET images = $2, amenities = $3, equipment = $4, coordinates = $5 WHERE id = $1`, [id, ['/storage/x/a.webp'], ['Showers'], ['Racks'], JSON.stringify({ lat: -6.75, lng: 39.27 })]);
    // The verification history names who recorded the visit, so that admin needs an account.
    await sql(`INSERT INTO "User" (id, "userType", "displayName", "accountStatus", "updatedAt") VALUES ($1, 'admin', 'E2E Partner team', 'active', now()) ON CONFLICT (id) DO NOTHING`, [ROOT.sub]);
    const visit = await api('POST', `/admin/kyc/gyms/${id}/site-visit`, { result: 'passed', score: 80, maxScore: 100, tier: 'midtier' }, ROOT);
    expect(visit.status, JSON.stringify(visit.body)).toBeLessThan(300);
    const { body } = await api('GET', '/me/kyc/agreements', undefined, owner);
    for (const a of body.agreements) expect((await api('POST', '/me/kyc/agreements', { agreementType: a.agreementType, version: a.version }, owner)).status).toBeLessThan(300);
    await sql(`UPDATE "PartnerKycCase" SET status = 'approved' WHERE "userId" = $1`, [owner.sub]);
  }
  const openGym = async (page: Page, id: string) => { await page.goto(`/admin/gym-activation?gym=${id}`); await expect(page.getByTestId('ga-gym')).toBeVisible(); };

  test('terms, then what is missing, then open: the gym is a partner, and its owner sees each step', async ({ page }) => {
    const gym = await claimed('Kawe');
    await signIn(page, PARTNERS); await page.goto('/admin/gym-activation');
    await page.getByRole('button', { name: `View ${name('Kawe')}` }).click();
    await expect(page.getByTestId('ga-stage')).toHaveText('To start');
    await page.getByTestId('ga-start').click();
    await expect(page.getByTestId('ga-terms').getByText('This is needed')).toHaveCount(4);
    await page.getByTestId('ga-tier').selectOption('midtier'); await page.getByTestId('ga-commissionRate').fill('120'); await page.getByTestId('ga-ratePerDay').fill('10000'); await page.getByTestId('ga-perVisitRate').fill('8000');
    await page.getByTestId('ga-start').click();
    await expect(page.getByText('Check this and try again.')).toBeVisible();
    await page.getByTestId('ga-commissionRate').fill('12'); await shot(page, '50-activation-terms'); await page.getByTestId('ga-start').click();
    await expect(page.getByTestId('ga-stage')).toHaveText('Being set up');
    await expect(page.getByTestId('ga-checks-count')).toHaveText('3 of 8 done');
    await expect(page.getByTestId('ga-check-profile')).toContainText('Still missing: map pin, photos, amenities, equipment');
    await expect(page.getByTestId('ga-activate')).toBeDisabled();
    await shot(page, '51-activation-missing');

    await signIn(page, gym.owner); await page.goto('/owner/claim-gym');
    await expect(page.getByText('FitFlex is setting up your gym.')).toBeVisible();

    await finish(gym);
    await signIn(page, PARTNERS); await openGym(page, gym.id);
    await expect(page.getByTestId('ga-checks-count')).toHaveText('8 of 8 done');
    await expect(page.getByRole('link', { name: 'Open the owner’s verification' })).toBeVisible();
    await page.getByTestId('ga-activate').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Open this gym' }).click();
    await expect(page.getByTestId('ga-stage')).toHaveText('Open');
    await expect(page.getByTestId('ga-open')).toHaveCount(0);
    const { rows: [row] } = await sql('SELECT "commercialStatus", status, "ownershipStatus" FROM "Gym" WHERE id = $1', [gym.id]);
    expect(row).toEqual({ commercialStatus: 'active', status: 'active', ownershipStatus: 'claimed' });
    await signIn(page, gym.owner); await page.goto('/owner/claim-gym');
    await expect(page.getByText('Your gym is a FitFlex partner gym')).toBeVisible();
  });

  test('photos and prices the owner adds after the claim is approved are kept, and staff start from those prices', async ({ page }) => {
    const gym = await claimed('Ukonga');
    const saved = await api('PUT', `/owner/gyms/${gym.id}`, { ratePerDay: 9000, ratePerMonth: 120000, equipment: ['Racks'], name: 'Another name' }, gym.owner);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200); expect(saved.body.notSaved).toEqual(['name']);
    await signIn(page, PARTNERS); await openGym(page, gym.id);
    await expect(page.getByTestId('ga-owner-prices')).toBeVisible();
    await expect(page.getByTestId('ga-ratePerDay')).toHaveValue('9000'); await expect(page.getByTestId('ga-ratePerWeek')).toHaveValue(''); await expect(page.getByTestId('ga-ratePerMonth')).toHaveValue('120000');
    await page.getByTestId('ga-tier').selectOption('midtier'); await page.getByTestId('ga-commissionRate').fill('12'); await page.getByTestId('ga-ratePerDay').fill('10000'); await page.getByTestId('ga-perVisitRate').fill('8000');
    await page.getByTestId('ga-start').click();
    await expect(page.getByTestId('ga-stage')).toHaveText('Being set up');
    const { rows: [row] } = await sql('SELECT "ratePerDay", "ratePerMonth", equipment FROM "Gym" WHERE id = $1', [gym.id]);
    expect([Number(row.ratePerDay), Number(row.ratePerMonth), row.equipment]).toEqual([10000, 120000, ['Racks']]);
  });

  test('a paused gym opens again only with a reason; directory staff do not reach the page; it fits a small phone', async ({ page }) => {
    const gym = await claimed('Mbezi');
    expect((await api('POST', `/admin/gym-activation/${gym.id}/start`, { tier: 'midtier', commissionRate: 12, ratePerDay: 10000, perVisitRate: 8000 }, PARTNERS)).status).toBe(200);
    await finish(gym);
    expect((await api('POST', `/admin/gym-activation/${gym.id}/activate`, {}, PARTNERS)).status).toBe(200);
    expect((await api('POST', `/admin/gyms/${gym.id}/state`, { commercialStatus: 'suspended', reason: 'complaint' }, PARTNERS)).status).toBe(200);
    await signIn(page, STAFF); await page.goto('/admin/gym-activation');
    await expect(page).not.toHaveURL(/gym-activation/);
    await page.setViewportSize({ width: 320, height: 568 }); await signIn(page, PARTNERS); await openGym(page, gym.id);
    await expect(page.getByTestId('ga-stage')).toHaveText('Paused'); await noSidewaysScroll(page);
    await page.getByTestId('ga-activate').click();
    await expect(page.getByTestId('ga-open').getByText('This is needed')).toBeVisible();
    await page.getByTestId('ga-note').fill('Complaint settled'); await page.getByTestId('ga-activate').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Open this gym' }).click();
    await expect(page.getByTestId('ga-stage')).toHaveText('Open');
  });
});
