import { defineConfig, devices } from '@playwright/test';

/**
 * Growth & acquisition specs (tests/e2e/admin-growth.spec.ts; initiative IOS) run against a mocked API: no backend is
 * started. NEXT_PUBLIC_ACQUISITION_GATEWAY is inlined when the portal is built, so the flag value is fixed at start:
 * GROWTH_FLAG=true (default) serves the flag-on specs on port 3141; GROWTH_FLAG=false serves the flag-off specs on
 * port 3142. Each flag value gets its own dev dist dir.
 *
 *   npx playwright test --config playwright.growth.config.ts
 *   GROWTH_FLAG=false npx playwright test --config playwright.growth.config.ts
 *
 * PLAYWRIGHT_CHROMIUM_PATH (optional): a Chromium already on the machine, for places where `playwright install` is not run.
 */
const flagOn = (process.env.GROWTH_FLAG ?? 'true') === 'true';
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 3141 : 3142));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /admin-growth\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: `http://localhost:${portalPort}`,
    trace: 'on-first-retry',
    timezoneId: 'Africa/Dar_es_Salaam',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_ACQUISITION_GATEWAY=${flagOn ? 'true' : 'false'} NEXT_DIST_DIR=.next-dev-growth-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
    port: portalPort,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
