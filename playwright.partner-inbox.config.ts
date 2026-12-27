import { defineConfig, devices } from '@playwright/test';

/**
 * Partner inbox specs (tests/e2e/partner-inbox.spec.ts) run against a mocked API: no backend is started.
 * NEXT_PUBLIC_PARTNER_INBOX is inlined when the portal is built, so the flag value is fixed at start:
 * PARTNER_INBOX_FLAG=true (default) serves the flag-on specs on port 3139; PARTNER_INBOX_FLAG=false serves the
 * flag-off specs on port 3140. Each flag value gets its own dev dist dir.
 *
 *   npx playwright test --config playwright.partner-inbox.config.ts
 *   PARTNER_INBOX_FLAG=false npx playwright test --config playwright.partner-inbox.config.ts
 */
const flagOn = (process.env.PARTNER_INBOX_FLAG ?? 'true') === 'true';
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 3139 : 3140));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /partner-inbox\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry' },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_VENDOR_WORKSPACE=true NEXT_PUBLIC_OWNER_MEMBERS=true NEXT_PUBLIC_PARTNER_OWN_MEDIA=true NEXT_PUBLIC_PARTNER_INBOX=${flagOn ? 'true' : 'false'} NEXT_DIST_DIR=.next-dev-partner-inbox-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
    port: portalPort,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
