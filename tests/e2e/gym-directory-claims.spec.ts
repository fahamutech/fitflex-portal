// Owner claims (gym directory Phase 4): /owner/claim-gym and /admin/gym-claims. A REAL local backend on an isolated test
// database; papers go to a stand-in storage on this machine. All gyms and people are made up.
import { expect, test, type Page } from '@playwright/test';
import { REP, STAFF, act, add, agreed, api, digits, flagOn, jpeg, name, noSidewaysScroll, offline, run, shot, signIn, sql, type Claims } from './gym-directory.helpers';

test.beforeEach(({ context }) => offline(context));

test.describe('flag off', () => {
  test.skip(flagOn, 'needs a portal built with NEXT_PUBLIC_GYM_CLAIMS=false');
  test('both pages are the not-found page, ask the server nothing, and have no menu item', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', r => { if (r.resourceType() === 'fetch' && /gym-claims|claimable-gyms/.test(r.url())) calls.push(r.url()); });
    await signIn(page, { sub: 'a', userType: 'admin' });
    await page.goto('/admin/gym-claims');
    await expect(page.getByRole('heading', { name: /not found/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gym claims' })).toHaveCount(0);
    expect(calls.filter(u => !u.includes('_rsc'))).toEqual([]);
  });
});

test.describe('flag on', () => {
  test.skip(!flagOn, 'needs the real backend');
  let count = 0;
  /** A gym owner's account with a verified phone. */
  async function owner(displayName: string): Promise<Claims> {
    const n = ++count; const id = `e2e_gc_${run}_${n}`; const number = `+25576${n}${digits}`;
    await sql(`INSERT INTO "Person" (id, status) VALUES ($1, 'active')`, [`per_${id}`]);
    await sql(`INSERT INTO "User" (id, "userType", "displayName", "personId", "accountStatus", "approvalStatus", phone, "updatedAt") VALUES ($1, 'gym_operator', $2, $3, 'active', 'approved', $4, now())`, [id, displayName, `per_${id}`, number]);
    await sql(`INSERT INTO "LoginIdentifier" (id, "personId", type, value, "normalizedValue", "verifiedAt", status) VALUES ($1, $2, 'phone', $3, $3, now(), 'active')`, [`lid_${id}`, `per_${id}`, number]);
    return { sub: id, userType: 'gym_operator' };
  }
  async function published(s: string, n: number) {
    // Its own digits: gym-directory.spec.ts counts the gyms its phone number finds.
    const own = String((Number(digits) + 271_828) % 1e6).padStart(6, '0');
    const l = await add(s, { publicPhone: `065${n} ${own.slice(0, 3)} ${own.slice(3)}` });
    expect((await agreed(l.id)).status).toBe(200);
    expect((await act(l.id, 'visibility', { listingVisibility: 'published', reason: 'ready' })).status).toBe(200);
    return l as { id: string };
  }
  const claimed = async (as: Claims, gymId: string) => {
    const r = await api('POST', '/owner/gym-claims', { gymId, role: 'owner', contactPhone: '0712 000 999' }, as);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.claim as { id: string };
  };
  const find = async (page: Page, s: string) => { await page.goto('/owner/claim-gym'); await page.getByTestId('gc-search').fill(name(s)); };
  const openClaim = async (page: Page, id: string) => { await page.goto(`/admin/gym-claims?claim=${id}`); await expect(page.getByTestId('gc-a-claim')).toBeVisible(); };

  test('an owner finds the gym, claims it, sends a paper; a supervisor checks and approves; the gym still sells nothing', async ({ page }) => {
    const gym = await published('Mbuyuni', 3); await add('Mbuyuni draft'); const asha = await owner('Asha Mushi');
    await signIn(page, asha); await find(page, 'Mbuyuni');
    // Only the public listing is found; the draft is not.
    await expect(page.getByTestId('gc-found')).toHaveCount(1);
    await page.getByRole('button', { name: `This is my gym: ${name('Mbuyuni')}` }).click();
    await page.getByTestId('gc-send').click();
    await expect(page.getByTestId('gc-form').getByText('This is needed')).toHaveCount(2);
    await page.getByLabel('I own this gym').check(); await page.getByTestId('gc-phone').fill('12'); await page.getByTestId('gc-send').click();
    await expect(page.getByText('Enter a full phone number, for example 0712 345 678.')).toBeVisible();
    await page.getByTestId('gc-phone').fill('0712 345 678'); await page.getByTestId('gc-message').fill('I opened it in 2019.');
    await shot(page, '40-claim-form'); await page.getByTestId('gc-send').click();
    await expect(page.getByTestId('gc-claim-status')).toHaveText('Being checked');
    await page.getByTestId('gc-paper-file').setInputFiles({ name: 'licence.jpg', mimeType: 'image/jpeg', buffer: await jpeg(600, 400) });
    await expect(page.getByTestId('gc-paper')).toContainText('Business licence');
    await expect(page.getByTestId('gc-paper')).toContainText('Not checked yet');
    await shot(page, '41-claim-sent');

    await signIn(page, STAFF); await page.goto('/admin/gym-claims');
    await page.getByRole('button', { name: `Check the claim on ${name('Mbuyuni')}` }).click();
    await expect(page.getByTestId('gc-a-claim')).toContainText('I opened it in 2019.');
    // Nothing typed: asked how it was confirmed. An unaccepted paper cannot be the reason.
    await page.getByTestId('gc-a-decision').getByRole('radio', { name: /^Approve/ }).check();
    await expect(page.getByTestId('gc-a-check-document')).toBeDisabled();
    await page.getByTestId('gc-a-save').click();
    await page.getByRole('button', { name: /^Open licence/ }).click();
    await expect(page.getByTestId('gc-viewer').locator('img')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('gc-a-paper-accept').click();
    await expect(page.getByTestId('gc-a-paper')).toContainText('Accepted');
    // A paper alone is not enough: the server says what is missing.
    await page.getByTestId('gc-a-check-document').check(); await page.getByTestId('gc-a-save').click();
    await expect(page.getByText('That is not enough.')).toBeVisible();
    await page.getByTestId('gc-a-check-called_listed_phone').check();
    await shot(page, '42-claim-review'); await page.getByTestId('gc-a-save').click();
    await expect(page.getByTestId('gc-a-status')).toHaveText('Approved');
    await expect(page.getByTestId('gc-a-decision')).toHaveCount(0);
    await expect(page.getByTestId('gc-a-history')).toContainText('Paper opened');

    const { rows: [row] } = await sql('SELECT "commercialStatus", "ownershipStatus" FROM "Gym" WHERE id = $1', [gym.id]);
    expect(row).toEqual({ commercialStatus: 'none', ownershipStatus: 'claimed' });
    await signIn(page, asha); await find(page, 'Mbuyuni');
    await expect(page.getByTestId('gc-claim-status')).toHaveText('Approved');
    await expect(page.getByText('It cannot sell passes yet')).toBeVisible();
    await expect(page.getByText('No gym found')).toBeVisible();
  });

  test('asked for more, answered, then refused with a reason; the same person waits before claiming again', async ({ page }) => {
    const gym = await published('Kariakoo', 4); const juma = await owner('Juma Ally'); const { id } = await claimed(juma, gym.id);
    await signIn(page, STAFF); await openClaim(page, id);
    await page.getByRole('radio', { name: /^Ask for more/ }).check(); await page.getByTestId('gc-a-reason').selectOption('document_missing');
    await page.getByTestId('gc-a-save').click();
    await expect(page.getByTestId('gc-a-decision').getByText('This is needed')).toBeVisible();
    await page.getByTestId('gc-a-note').fill('Please send the business licence.'); await page.getByTestId('gc-a-internal').fill('Phone rang out twice'); await page.getByTestId('gc-a-save').click();
    await expect(page.getByTestId('gc-a-status')).toHaveText('Waiting for the owner');

    await signIn(page, juma); await page.goto('/owner/claim-gym');
    await expect(page.getByTestId('gc-claim')).toContainText('Please send the business licence.');
    await expect(page.getByTestId('gc-claim')).not.toContainText('Phone rang out twice');
    await page.getByTestId('gc-answer').fill('It is with my brother.'); await page.getByTestId('gc-reply').click();
    await expect(page.getByTestId('gc-claim-status')).toHaveText('Being checked');

    await signIn(page, STAFF); await openClaim(page, id);
    await page.getByRole('radio', { name: /^Refuse/ }).check(); await page.getByTestId('gc-a-reason').selectOption('evidence_not_enough'); await page.getByTestId('gc-a-save').click();
    await expect(page.getByTestId('gc-a-status')).toHaveText('Refused');

    await signIn(page, juma); await find(page, 'Kariakoo');
    await expect(page.getByTestId('gc-claim-status')).toHaveText('Not approved');
    await expect(page.getByTestId('gc-claim')).toContainText('The papers were not enough to confirm it.');
    await page.getByRole('button', { name: `This is my gym: ${name('Kariakoo')}` }).click();
    await page.getByLabel('I own this gym').check(); await page.getByTestId('gc-phone').fill('0712 345 678'); await page.getByTestId('gc-send').click();
    await expect(page.getByText('You can claim this gym again from')).toBeVisible();
  });

  test('two people claim one gym: marked for the reviewer, never told to the owners; one withdraws', async ({ page }) => {
    const gym = await published('Mikocheni', 5); const neema = await owner('Neema Said'); const other = await owner('Baraka Paul');
    await claimed(neema, gym.id); const second = await claimed(other, gym.id);
    await signIn(page, STAFF); await openClaim(page, second.id);
    await expect(page.getByText('Claimed by more than one person')).toBeVisible();
    await page.getByRole('button', { name: 'Neema Said' }).click();
    await expect(page.getByTestId('gc-a-claim')).toContainText('Baraka Paul');
    await signIn(page, neema); await page.goto('/owner/claim-gym');
    await expect(page.getByTestId('gc-claim')).toHaveCount(1);
    await expect(page.locator('main')).not.toContainText('Baraka');
    await page.getByTestId('gc-withdraw').click(); await page.getByRole('alertdialog').getByRole('button', { name: 'Withdraw claim' }).click();
    await expect(page.getByTestId('gc-claim-status')).toHaveText('Withdrawn');
  });

  test('field staff have no claims page or menu item; the owner page fits a small phone, in Swahili too', async ({ page }) => {
    await signIn(page, REP); await page.goto('/admin/gym-claims');
    await expect(page).not.toHaveURL(/gym-claims/); await expect(page.getByRole('link', { name: 'Gym claims' })).toHaveCount(0);
    const gym = await published('Tabata', 6); const zuhura = await owner('Zuhura Omari'); await claimed(zuhura, gym.id);
    await page.setViewportSize({ width: 320, height: 568 }); await signIn(page, zuhura, 'sw'); await page.goto('/owner/claim-gym');
    await expect(page.getByRole('heading', { level: 1, name: 'Dai gym yako' })).toBeVisible();
    await expect(page.getByTestId('gc-claim-status')).toHaveText('Inakaguliwa');
    await noSidewaysScroll(page); await shot(page, '43-claim-phone-sw');
  });
});
