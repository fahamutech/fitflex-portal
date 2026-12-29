import { defineConfig, devices } from '@playwright/test';

/**
 * Trainer portal specs (tests/e2e/trainer-portal*.spec.ts) run against a mocked API: no backend is started.
 * NEXT_PUBLIC_TRAINER_PORTAL is inlined when the portal is built, so the flag value is fixed at start:
 * TRAINER_PORTAL_FLAG=true (default) serves the flag-on specs on port 3143; TRAINER_PORTAL_FLAG=false serves the
 * flag-off specs on port 3144. Each flag value gets its own dev dist dir.
 *
 *   npx playwright test --config playwright.trainer-portal.config.ts
 *   TRAINER_PORTAL_FLAG=false npx playwright test --config playwright.trainer-portal.config.ts
 */
const flagOn = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
// NEXT_PUBLIC_TRAINER_PAY (buying and paying): on with the portal flag unless TRAINER_PAY_FLAG=false, which serves on port 3146.
const payOn = flagOn && (process.env.TRAINER_PAY_FLAG ?? 'true') === 'true';
// NEXT_PUBLIC_TRAINER_REGISTRATION (registering on the web): on with the portal flag unless TRAINER_REGISTRATION_FLAG=false (port 3147).
const regOn = flagOn && (process.env.TRAINER_REGISTRATION_FLAG ?? 'true') === 'true';
// NEXT_PUBLIC_PARTNER_VERIFICATION (the verification centre): on with the portal flag unless TRAINER_VERIFICATION_FLAG=false (port 3148).
const verifyOn = flagOn && (process.env.TRAINER_VERIFICATION_FLAG ?? 'true') === 'true';
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (!flagOn ? 3144 : !payOn ? 3146 : !regOn ? 3147 : !verifyOn ? 3148 : 3143));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /trainer-portal(-work|-people|-workouts|-plans|-gyms|-pay|-register|-verification)?\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry' },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_VENDOR_WORKSPACE=true NEXT_PUBLIC_OWNER_MEMBERS=true NEXT_PUBLIC_PARTNER_OWN_MEDIA=true NEXT_PUBLIC_TRAINER_PORTAL=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_VERIFICATION=${verifyOn ? 'true' : 'false'} NEXT_PUBLIC_TRAINER_PAY=${payOn ? 'true' : 'false'} NEXT_PUBLIC_TRAINER_REGISTRATION=${regOn ? 'true' : 'false'} NEXT_DIST_DIR=.next-dev-trainer-portal-${!flagOn ? 'off' : !payOn ? 'on-nopay' : !regOn ? 'on-noreg' : !verifyOn ? 'on-noverify' : 'on'} npx next dev -p ${portalPort}`,
    port: portalPort,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
