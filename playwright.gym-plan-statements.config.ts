import { defineConfig, devices } from '@playwright/test';

/**
 * What gyms are owed for their own plans sold in the app (tests/e2e/gym-plan-statements.spec.ts): the staff page, against a
 * mocked API. NEXT_PUBLIC_GYM_PLAN_STATEMENTS is inlined when the portal is built, so the value is fixed at start:
 * GYM_PLAN_STATEMENTS_FLAG=true (default) on port 3163, GYM_PLAN_STATEMENTS_FLAG=false on port 3164, each with its own dist dir.
 *
 *   npx playwright test --config playwright.gym-plan-statements.config.ts
 */
const flagOn = (process.env.GYM_PLAN_STATEMENTS_FLAG ?? 'true') === 'true';
const port = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 3163 : 3164));
const apiURL = process.env.FITFLEX_API_URL || 'http://localhost:3000';

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /gym-plan-statements\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${port}`, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: {
    command: `NEXT_PUBLIC_API_BASE=${apiURL} NEXT_PUBLIC_GYM_PLAN_STATEMENTS=${flagOn} NEXT_DIST_DIR=.next-dev-gym-plan-statements-${flagOn ? 'on' : 'off'} npx next dev -p ${port}`,
    port, reuseExistingServer: false, timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
