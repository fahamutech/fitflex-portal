import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

/**
 * FitFlex Rewards · M6e partner portal redemption (tests/e2e/loyalty-partner.spec.ts). NEXT_PUBLIC_LOYALTY_PARTNER_REDEMPTION is inlined when
 * the portal is built, so the flag value is fixed at start.
 *
 * Flag on (default): a REAL backend with LOYALTY, LOYALTY_REDEEM and LOYALTY_REDEMPTION_CORRECTIONS on, on an isolated test database, from a
 * fitflex-functions checkout that has the M6d partner routes (validations/:id/unavailable). The spec seeds synthetic rewards with the
 * backend's own services (tests/e2e/fixtures/loyalty-partner-seed.mjs) and changes data.
 *   FITFLEX_FUNCTIONS_DIR      fitflex-functions checkout (default ../fitflex-functions)
 *   FITFLEX_E2E_DATABASE_URL   isolated local Postgres database named fitflex_ci_* or fitflex_e2e_*
 *   PR_SHOTS                   optional folder for a screenshot of every screen
 * Flag off (LOYALTY_PARTNER_FLAG=false): its own portal; no backend and no database.
 *
 *   FITFLEX_E2E_DATABASE_URL=postgresql://localhost:5432/fitflex_e2e_loyalty_partner npx playwright test --config playwright.loyalty-partner.config.ts
 *   LOYALTY_PARTNER_FLAG=false npx playwright test --config playwright.loyalty-partner.config.ts
 */
const flagOn = (process.env.LOYALTY_PARTNER_FLAG ?? 'true') === 'true';
const apiPort = Number(process.env.FITFLEX_API_PORT || 4380);
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 4381 : 4382));
const apiURL = `http://localhost:${apiPort}`;

const refuse = (message: string): never => { throw new Error(`[e2e] Refusing to run: ${message}`); };
let backend: object[] = [];
if (flagOn) {
  const databaseURL = process.env.FITFLEX_E2E_DATABASE_URL || refuse('set FITFLEX_E2E_DATABASE_URL to an isolated local database.');
  const db = new URL(databaseURL);
  if (!/^fitflex_(ci|e2e)_[a-z0-9_]+$/.test(decodeURIComponent(db.pathname.replace(/^\//, '')))) refuse('the database is not named fitflex_ci_* or fitflex_e2e_*.');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(db.hostname)) refuse(`database host must be localhost, got ${db.hostname}.`);
  const functionsDir = path.resolve(process.env.FITFLEX_FUNCTIONS_DIR || '../fitflex-functions');
  const secret = process.env.JWT_SECRET || 'fitflex-dev-secret-change-me';
  // A throw-away reward-code key for this run only (never a production key).
  const codeKeys = process.env.PR_CODE_KEYS || `e2e:${randomBytes(32).toString('hex')}`;
  Object.assign(process.env, { FITFLEX_FUNCTIONS_DIR: functionsDir, FITFLEX_E2E_DATABASE_URL: databaseURL, GD_JWT_SECRET: secret, PR_CODE_KEYS: codeKeys });
  backend = [{
    command: `node scripts/create-db.mjs && npx knex --knexfile knexfile.cjs migrate:latest && bfast fs serve --port ${apiPort} --static`,
    cwd: functionsDir,
    env: {
      FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: databaseURL, DATABASE_URL: databaseURL, KYC_ENFORCEMENT: 'off', NODE_ENV: 'development',
      ZEBRA_BASE_URL: 'http://127.0.0.1:9', JWT_SECRET: secret, LOYALTY: 'true', LOYALTY_CAMPAIGNS: 'true', LOYALTY_ENROLMENT: 'true', LOYALTY_STAMPS: 'true', LOYALTY_ISSUANCE: 'true', LOYALTY_REDEEM: 'true', LOYALTY_REDEMPTION_CORRECTIONS: 'true', LOYALTY_CODE_HMAC_KEYS: codeKeys,
    },
    port: apiPort, reuseExistingServer: false, timeout: 180_000,
  }];
}
process.env.FITFLEX_API_URL = apiURL;

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /loyalty-partner\.spec\.ts$/,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: [
    ...backend,
    {
      command: `NEXT_PUBLIC_API_BASE=${flagOn ? apiURL : 'http://127.0.0.1:9'} NEXT_PUBLIC_LOYALTY_PARTNER_REDEMPTION=${flagOn} NEXT_PUBLIC_OWNER_MEMBERS=true NEXT_DIST_DIR=.next-dev-loyalty-partner-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
      port: portalPort, reuseExistingServer: false, timeout: 120_000,
    },
  ] as never,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
