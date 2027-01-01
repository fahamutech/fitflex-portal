import { defineConfig, devices } from '@playwright/test';

/**
 * Shop orders collected at a gym (tests/e2e/gym-parcels.spec.ts): the gym's Parcels page, the buyer's code and the seller's
 * note, against a mocked API. NEXT_PUBLIC_GYM_PARCELS is inlined when the portal is built, so the value is fixed at start:
 * GYM_PARCELS_FLAG=true (default) on port 3161, GYM_PARCELS_FLAG=false on port 3162, each with its own dist dir.
 * GP_SHOTS=<folder> keeps a picture of every screen.
 *
 *   npx playwright test --config playwright.gym-parcels.config.ts
 */
const flagOn = (process.env.GYM_PARCELS_FLAG ?? 'true') === 'true';
const port = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 3161 : 3162));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /gym-parcels\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${port}`, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_GYM_PARCELS=${flagOn} NEXT_PUBLIC_PARTNER_INBOX=true NEXT_PUBLIC_MEMBER_PORTAL=true NEXT_DIST_DIR=.next-dev-gym-parcels-${flagOn ? 'on' : 'off'} npx next dev -p ${port}`,
    port, reuseExistingServer: false, timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
