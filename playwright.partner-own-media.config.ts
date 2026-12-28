import { defineConfig, devices } from '@playwright/test';

/**
 * Partner photo and logo specs (tests/e2e/partner-own-media.spec.ts) run against a mocked API: no backend is started.
 * NEXT_PUBLIC_PARTNER_OWN_MEDIA is inlined when the portal is built, so the flag value is fixed at start:
 * PARTNER_OWN_MEDIA_FLAG=true (default) serves the flag-on specs on port 3137; PARTNER_OWN_MEDIA_FLAG=false serves the
 * flag-off specs on port 3138. Each flag value gets its own dev dist dir.
 *
 *   npx playwright test --config playwright.partner-own-media.config.ts
 *   PARTNER_OWN_MEDIA_FLAG=false npx playwright test --config playwright.partner-own-media.config.ts
 */
const flagOn = (process.env.PARTNER_OWN_MEDIA_FLAG ?? 'true') === 'true';
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 3137 : 3138));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /partner-own-media\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry' },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_VENDOR_WORKSPACE=true NEXT_PUBLIC_PARTNER_OWN_MEDIA=${flagOn ? 'true' : 'false'} NEXT_DIST_DIR=.next-dev-partner-own-media-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
    port: portalPort,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
