import { expect, test } from '@playwright/test';
import { EVENTS_STAFF, GYM_OWNER, KYC_INFO, KYC_READY, KYC_REJECTED, KYC_SUBMITTED, OWNER, STAFF_OPS, expectNoRawKeys, organizerMe, orgUser, setupEvents } from './helpers/events-mock';

// Organizer onboarding states (spec §4), overview (§5), gates (§4.4) and the language toggle, against the mocked API.
test.use({ serviceWorkers: 'block' });

test.describe('organizer onboarding', () => {
  test('a gym owner with no organizer sees state A and creates one without a page reload (P-ON-2)', async ({ page }) => {
    const mock = await setupEvents(page, GYM_OWNER, { me: null });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('organizer-intro')).toBeVisible();
    // Validation first: a one-letter name and a bad phone send nothing.
    await page.getByTestId('intro-name').fill('D');
    await page.getByTestId('intro-phone').fill('abc');
    await page.getByTestId('intro-submit').click();
    expect(mock.writes(/\/me\/organizer$/)).toHaveLength(0);
    await page.getByTestId('intro-name').fill('Dar Runners');
    await page.getByTestId('intro-phone').fill('0712 345 678');
    await page.getByTestId('intro-submit').click();
    await expect(page.getByTestId('organizer-checklist')).toBeVisible();
    const write = mock.writes(/\/me\/organizer$/)[0];
    expect(write.body).toEqual({ name: 'Dar Runners', timezone: 'Africa/Dar_es_Salaam', contactPhone: '0712 345 678' });
    // The organizer lives on its own persona: the session switches to it before /organizer/me is asked again.
    expect(mock.writes(/\/auth\/switch-persona$/)[0].body).toEqual({ personaId: 'per_org_1' });
    await expect(page.getByTestId('organizer-status-badge')).toHaveText('Not submitted');
  });

  test('a company (organisation) admin can open onboarding and sees state A; other organizer pages still send them to /org', async ({ page }) => {
    await setupEvents(page, orgUser(['admin']), { me: null });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('organizer-intro')).toBeVisible();
    await expect(page).toHaveURL(/\/organizer\/onboarding\/?$/);
    await page.goto('/organizer/');
    // Two hops (/organizer → /dashboard → /org), and the dev server compiles /dashboard on first visit: allow for it.
    await expect(page).toHaveURL(/\/org\//, { timeout: 15_000 });
  });

  test('a plain member gets the form too: the 403 the server gives non-organizers is not an error', async ({ page }) => {
    const mock = await setupEvents(page, { id: 'usr_m', userType: 'member', displayName: 'Asha Member' }, { me: null });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('organizer-intro')).toBeVisible();
    expect(mock.reads(/\/organizer\/me$/).length).toBeGreaterThan(0);
  });

  test('FitFlex staff, company HR and gym staff see the not-allowed message, no form', async ({ page }) => {
    for (const user of [EVENTS_STAFF, { id: 'hr-1', userType: 'corporate_hr' }, { id: 'gs-1', userType: 'gym_staff', gymId: 'gym_1' }]) {
      await setupEvents(page, user, { me: null });
      await page.goto('/organizer/onboarding/');
      await expect(page.getByTestId('organizer-not-allowed')).toContainText("This account can't become an organizer");
      await expect(page.getByTestId('organizer-intro')).toHaveCount(0);
    }
  });

  test('someone who already has an organizer on another login is moved to it', async ({ page }) => {
    const mock = await setupEvents(page, GYM_OWNER, { me: organizerMe('draft'), extra: [['GET', /^\/me\/personas$/, () => ({ personas: [{ id: 'usr_gym', userType: 'gym_operator' }, { id: 'per_org_1', userType: 'event_organizer' }] })]] });
    await page.goto('/organizer/onboarding/');
    await page.getByTestId('intro-name').fill('Dar Runners');
    await page.getByTestId('intro-phone').fill('0712 345 678');
    await page.getByTestId('intro-submit').click();
    await expect(page.getByTestId('organizer-checklist')).toBeVisible();
    expect(mock.writes(/\/auth\/switch-persona$/)[0].body).toEqual({ personaId: 'per_org_1' });
  });

  test('a suspended account still gets the error page, not the form', async ({ page }) => {
    await setupEvents(page, GYM_OWNER, { extra: [['GET', /^\/organizer\/me$/, () => ({ status: 403, json: { error: 'account_suspended' } })]] });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByTestId('organizer-intro')).toHaveCount(0);
  });

  test('state B: submit is disabled until nothing is missing; the hint lists the items (P-ON-3)', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('draft') });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('kyc-submit')).toBeDisabled();
    await expect(page.getByTestId('kyc-missing-hint')).toContainText('Still needed: TIN, Full legal name');
    await expect(page.getByTestId('kyc-missing-hint')).toContainText('Payout account');
    // The event permit row carries its hint and is optional.
    await expect(page.getByTestId('kyc-item-business-event_permit')).toContainText('Optional');
    await expect(page.getByTestId('kyc-item-business-event_permit')).toContainText('FitFlex asks for it before an event is published');
    await expectNoRawKeys(page);
  });

  test('state B: saving business details and uploading a document hit the /me/kyc routes', async ({ page }) => {
    const mock = await setupEvents(page, OWNER, { me: organizerMe('draft') });
    await page.goto('/organizer/onboarding/');
    await page.getByTestId('kyc-legalName').fill('Dar Runners Ltd');
    await page.getByTestId('kyc-save-business').click();
    await expect.poll(() => mock.writes(/\/me\/kyc\/business$/).length).toBe(1);
    await page.getByTestId('kyc-fullName').fill('Neema Organizer');
    await page.getByTestId('kyc-save-representative').click();
    await expect.poll(() => mock.writes(/\/me\/kyc\/people\//).length).toBe(1);
    expect(mock.writes(/\/me\/kyc\/people\//)[0].path).toBe('/me/kyc/people/authorised_representative');
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
    await page.getByTestId('pv-doc-tin_certificate-file').setInputFiles({ name: 'tin.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
    await expect.poll(() => mock.writes(/\/me\/kyc\/documents\/tin_certificate\/file$/).length).toBe(1);
  });

  test('the whole form, filled in from nothing, can be submitted: ID type and ID document included', async ({ page }) => {
    const mock = await setupEvents(page, OWNER, { me: organizerMe('draft') });
    const pdf = { name: 'id.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') };
    await page.goto('/organizer/onboarding/');
    const submit = page.getByTestId('kyc-submit');
    // An ID uploaded before its number is known: the row says what is still needed.
    await page.getByTestId('pv-doc-representative_id-file').setInputFiles(pdf);
    await expect(page.getByTestId('kyc-item-representative-id_document')).toContainText('Document number');
    await page.getByTestId('pv-doc-representative_id-docType').selectOption('passport');
    await page.getByTestId('pv-doc-representative_id-documentNumber').fill('TEST-ID-0001');
    await page.getByTestId('pv-doc-representative_id-save').click();
    await expect(page.getByTestId('kyc-item-representative-id_document')).toContainText('To review');
    expect(mock.writes(/\/me\/kyc\/documents\/representative_id$/)[0].body).toEqual({ docType: 'passport', documentNumber: 'TEST-ID-0001', expiresOn: null });
    await page.getByTestId('kyc-tin').fill('TEST-TIN');
    await page.getByTestId('kyc-save-business').click();
    await page.getByTestId('kyc-fullName').fill('Neema Organizer');
    await page.getByTestId('kyc-idType').selectOption('passport');
    await page.getByTestId('kyc-idNumber').fill('TEST-ID-0001');
    await page.getByTestId('kyc-position').fill('Director');
    await page.getByTestId('kyc-phone').fill('0712345678');
    await page.getByTestId('kyc-save-representative').click();
    await expect(page.getByTestId('kyc-item-representative-idNumber')).toContainText('Done');
    expect(mock.writes(/\/me\/kyc\/people\//)[0].body).toMatchObject({ fullName: 'Neema Organizer', nationality: 'TZ', idType: 'passport', idNumber: 'TEST-ID-0001' });
    await page.getByTestId('kyc-payout-name').fill('Dar Runners');
    await page.getByTestId('kyc-payout-number').fill('0712345678');
    await page.getByTestId('kyc-save-payout').click();
    await expect(page.getByTestId('kyc-payout-accounts')).toBeVisible();
    await expect(page.getByTestId('kyc-missing-hint')).toHaveText('Still needed: Verification consent');
    await expect(submit).toBeDisabled();
    await page.getByTestId('kyc-agreement-kyc_consent').getByRole('checkbox').click();
    await expect(submit).toBeEnabled();
    await submit.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Submit for review' }).click();
    await expect.poll(() => mock.writes(/\/me\/kyc\/submit$/).length).toBe(1);
    await expectNoRawKeys(page);
  });

  test('Swahili: every checklist item has its Swahili name, documents included', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('draft'), locale: 'sw' });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('kyc-item-business-registration_certificate')).toContainText('Cheti cha usajili');
    await expect(page.getByTestId('kyc-item-business-licence')).toContainText('Leseni ya biashara');
    await expect(page.getByTestId('kyc-item-representative-id_document')).toContainText('Kitambulisho cha mwakilishi');
    await expectNoRawKeys(page);
  });

  test('state B → C: a ready checklist submits and shows Under review with a read-only checklist (P-ON-4)', async ({ page }) => {
    const mock = await setupEvents(page, OWNER, { me: organizerMe('draft'), kyc: KYC_READY });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('kyc-submit')).toBeEnabled();
    await page.getByTestId('kyc-submit').click();
    mock.on('GET', /^\/organizer\/me$/, () => organizerMe('pending_review'));
    await page.getByRole('alertdialog').getByRole('button', { name: 'Submit for review' }).click();
    await expect.poll(() => mock.writes(/\/me\/kyc\/submit$/).length).toBe(1);
    await expect(page.getByTestId('organizer-status-pending')).toBeVisible();
    await expect(page.getByTestId('organizer-status-badge')).toHaveText('Under review');
    await expect(page.getByTestId('kyc-submit')).toHaveCount(0);
    await expect(page.getByTestId('kyc-withdraw')).toBeVisible();
  });

  test('info requested: the reviewer note shows and only flagged items are editable (P-ON-5)', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('pending_review'), kyc: KYC_INFO });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByRole('alert').filter({ hasText: 'Note from the reviewer' })).toContainText('Please re-upload the TIN certificate.');
    await expect(page.getByTestId('pv-doc-tin_certificate-upload')).toBeVisible();
    await expect(page.getByTestId('kyc-submit')).toBeVisible();
  });

  test('rejected and suspended show the reason and no event or staff controls (P-ON-6)', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('rejected'), kyc: KYC_REJECTED });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('organizer-status-rejected')).toContainText('Reason: Duplicate partner');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Events' })).toHaveCount(0);
    await page.goto('/organizer/events/');
    await expect(page.getByTestId('organizer-gate')).toBeVisible();
    await page.goto('/organizer/staff/');
    await expect(page.getByTestId('organizer-gate')).toBeVisible();
  });

  test('suspended: banner on every organizer page, events read-only, no New event (P-OV-3)', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('suspended'), kyc: KYC_SUBMITTED });
    await page.goto('/organizer/');
    await expect(page.getByTestId('organizer-suspended-banner')).toContainText('Reason: Duplicate partner');
    await expect(page.getByTestId('overview-create-event')).toHaveCount(0);
    await page.goto('/organizer/events/');
    await expect(page.getByTestId('organizer-suspended-banner')).toBeVisible();
    await expect(page.getByTestId('events-list')).toBeVisible();
    await expect(page.getByTestId('events-new')).toHaveCount(0);
  });

  test('a non-owner staff member sees the status view read-only with the owner-only note', async ({ page }) => {
    const mock = await setupEvents(page, STAFF_OPS, { me: organizerMe('active', 'ops'), kyc: KYC_SUBMITTED });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('organizer-status-active')).toBeVisible();
    await expect(page.getByText('Only the organizer owner can edit verification details.')).toBeVisible();
    await expect(page.getByTestId('kyc-submit')).toHaveCount(0);
    // Staff personas may not call /me/kyc/* (the backend admits only the owner): nothing was asked.
    expect(mock.reads(/^\/me\/kyc/)).toHaveLength(0);
  });

  test('Swahili: the onboarding page shows no English keys and the status reads Inakaguliwa (P-ON-7)', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('pending_review'), kyc: KYC_SUBMITTED, locale: 'sw' });
    await page.goto('/organizer/onboarding/');
    await expect(page.getByTestId('organizer-status-badge')).toHaveText('Inakaguliwa');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Uthibitisho wa mwandaaji');
    await expectNoRawKeys(page);
  });
});

test.describe('organizer overview and gates', () => {
  test('four metric cards, three registration cards at 0 with the coming-soon sub, next up rows (P-OV-1, P-OV-2)', async ({ page }) => {
    await setupEvents(page, OWNER);
    await page.goto('/organizer/');
    const metrics = page.getByTestId('organizer-metrics');
    await expect(metrics.getByText('Available once registration opens')).toHaveCount(3);
    await expect(metrics).toContainText('1 published');
    const rows = page.getByTestId('overview-next-up').getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Dar Half Marathon 2027');
    await expect(rows.first()).toContainText('06:30 EAT');
    await expect(rows.first().getByRole('link', { name: 'Open' })).toHaveAttribute('href', /\/organizer\/events\/?\?event=evt_1/);
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Staff' })).toBeVisible();
    await expectNoRawKeys(page);
  });

  test('at 375px the metric cards stack without horizontal scroll (P-OV-4)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await setupEvents(page, OWNER);
    await page.goto('/organizer/');
    await expect(page.getByTestId('organizer-metrics')).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(1);
  });

  test('a draft organizer opening events or staff is sent to verification first (P-ON gate)', async ({ page }) => {
    await setupEvents(page, OWNER, { me: organizerMe('draft') });
    await page.goto('/organizer/events/');
    await expect(page.getByTestId('organizer-gate')).toBeVisible();
    await page.getByRole('link', { name: 'Go to verification' }).click();
    await expect(page).toHaveURL(/\/organizer\/onboarding/);
  });

  test('ops staff: no Staff nav item and the staff page is forbidden (P-ST-1)', async ({ page }) => {
    await setupEvents(page, STAFF_OPS, { me: organizerMe('active', 'ops') });
    await page.goto('/organizer/');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Staff' })).toHaveCount(0);
    await page.goto('/organizer/staff/');
    await expect(page.getByTestId('organizer-forbidden')).toBeVisible();
  });

  test('an organizer session is confined to /organizer; a gym owner cannot open /organizer', async ({ page }) => {
    await setupEvents(page, OWNER);
    await page.goto('/admin/');
    await expect(page).toHaveURL(/\/organizer\/?$/);
    await setupEvents(page, GYM_OWNER, { me: null });
    await page.goto('/organizer/');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('server flag off: GET /organizer/me 404 feature_disabled renders the not-available state', async ({ page }) => {
    await setupEvents(page, OWNER, { extra: [['GET', /^\/organizer\/me$/, () => ({ status: 404, json: { error: 'feature_disabled' } })]] });
    await page.goto('/organizer/');
    await expect(page.getByTestId('events-unavailable')).toBeVisible();
  });
});
