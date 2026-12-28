import { defineConfig, devices } from '@playwright/test';

/**
 * Vendor workspace specs (tests/e2e/vendor-workspace.spec.ts) run against a mocked API: no backend is started.
 * NEXT_PUBLIC_VENDOR_WORKSPACE is inlined when the portal is built, so the flag value is fixed at start:
 * VENDOR_WORKSPACE_FLAG=true (default) serves the flag-on specs on port 3133; VENDOR_WORKSPACE_FLAG=false serves the
 * flag-off specs on port 3134. Each flag value gets its own dev dist dir.
 *
 *   npx playwright test --config playwright.vendor-workspace.config.ts
 *   VENDOR_WORKSPACE_FLAG=false npx playwright test --config playwright.vendor-workspace.config.ts
 */
const flagOn = (process.env.VENDOR_WORKSPACE_FLAG ?? 'true') === 'true';
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 3133 : 3134));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /vendor-workspace\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry' },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_VENDOR_WORKSPACE=${flagOn ? 'true' : 'false'} NEXT_DIST_DIR=.next-dev-vendor-workspace-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
    port: portalPort,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
