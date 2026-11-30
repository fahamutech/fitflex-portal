import { defineConfig, devices } from '@playwright/test';

/**
 * Commercial Management Centre specs (tests/e2e/partner-commercial.spec.ts; partner plans P2).
 * NEXT_PUBLIC_PARTNER_COMMERCIAL is inlined when the portal is built, so the flag value is fixed at start.
 *
 * Flag on (default): runs against a REAL local backend with PARTNER_PLANS=on and PARTNER_COMMERCIAL=on on an isolated
 * test database, and a portal built with the flag on. Both must already be running (the spec changes data):
 *   FITFLEX_API_URL       default http://localhost:4340
 *   FITFLEX_PORTAL_URL    default http://localhost:4341
 *   PC_SESSIONS           JSON file of test admin sessions { uat_maker, uat_checker, uat_reader, uat_super: { token, user } }
 *   PC_SHOTS              optional folder for a screenshot of every section
 * Flag off (PARTNER_COMMERCIAL_FLAG=false): starts its own portal on 4342 with the flag off; no backend is needed.
 *
 *   PC_SESSIONS=/path/sessions.json npx playwright test --config playwright.partner-commercial.config.ts
 *   PARTNER_COMMERCIAL_FLAG=false npx playwright test --config playwright.partner-commercial.config.ts
 *
 * Not in CI yet: the flag-on run needs the P2 backend, which CI builds from fitflex-functions release-candidate.
 */
const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
const portalURL = process.env.FITFLEX_PORTAL_URL || (flagOn ? 'http://localhost:4341' : 'http://localhost:4342');
for (const url of [portalURL, process.env.FITFLEX_API_URL || 'http://localhost:4340']) {
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error(`[e2e] Refusing to run against ${url}: local servers only.`);
}

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /partner-commercial\.spec\.ts$/,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: portalURL, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: flagOn ? undefined : {
    command: 'NEXT_PUBLIC_API_BASE=http://127.0.0.1:9 NEXT_PUBLIC_PARTNER_COMMERCIAL=false NEXT_DIST_DIR=.next-dev-partner-commercial-off npx next dev -p 4342',
    port: 4342,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
