import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Gym directory admin (tests/e2e/gym-directory*.spec.ts; gym directory Phase 2). NEXT_PUBLIC_GYM_DIRECTORY is inlined when
 * the portal is built, so the flag value is fixed at start. NEXT_PUBLIC_GYM_CLAIMS, NEXT_PUBLIC_GYM_ACTIVATION, NEXT_PUBLIC_GYM_DEMAND and NEXT_PUBLIC_GYM_IMPORT (Phases 4 to 8) follow the same flag,
 * and so does NEXT_PUBLIC_PARTNER_RELATIONSHIPS (partner growth P1: gym-directory-relationships*.spec.ts), which reads the same gyms.
 *
 * Flag on (default): a REAL backend with GYM_DIRECTORY on, on an isolated test database, from a fitflex-functions checkout
 * that has functions/gym-directory.mjs. The spec changes data.
 *   FITFLEX_FUNCTIONS_DIR      fitflex-functions checkout (default ../fitflex-functions)
 *   FITFLEX_E2E_DATABASE_URL   isolated local Postgres database named fitflex_ci_* or fitflex_e2e_*
 *   GD_SHOTS                   optional folder for a screenshot of every screen; with GD_TILES=1 the map pictures are fetched too
 * Flag off (GYM_DIRECTORY_FLAG=false): its own portal; no backend and no database.
 *
 *   FITFLEX_E2E_DATABASE_URL=postgresql://localhost:5432/fitflex_e2e_gym_directory npx playwright test --config playwright.gym-directory.config.ts
 *   GYM_DIRECTORY_FLAG=false npx playwright test --config playwright.gym-directory.config.ts
 */
const flagOn = (process.env.GYM_DIRECTORY_FLAG ?? 'true') === 'true';
const apiPort = Number(process.env.FITFLEX_API_PORT || 4360);
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 4361 : 4362));
const storagePort = Number(process.env.FITFLEX_STORAGE_PORT || 4363);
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
  Object.assign(process.env, { FITFLEX_FUNCTIONS_DIR: functionsDir, FITFLEX_E2E_DATABASE_URL: databaseURL, GD_JWT_SECRET: secret });
  // Claim papers go to the document storage: a stand-in on this machine, in memory.
  backend = [{ command: 'node tests/e2e/fixtures/storage-stub.mjs', env: { STORAGE_STUB_PORT: String(storagePort) }, port: storagePort, reuseExistingServer: false, timeout: 30_000 }, {
    command: `node scripts/create-db.mjs && npx knex --knexfile knexfile.cjs migrate:latest && bfast fs serve --port ${apiPort} --static`,
    cwd: functionsDir,
    env: {
      FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: databaseURL, DATABASE_URL: databaseURL, KYC_ENFORCEMENT: 'off', NODE_ENV: 'development',
      ZEBRA_BASE_URL: `http://127.0.0.1:${storagePort}`, JWT_SECRET: secret, GYM_DIRECTORY: 'true', GYM_CLAIMS: 'true', GYM_ACTIVATION: 'true', GYM_DIRECTORY_PUBLIC: 'true', GYM_DEMAND: 'true', GYM_IMPORT: 'true', PARTNER_RELATIONSHIPS: 'true',
    },
    port: apiPort, reuseExistingServer: false, timeout: 180_000,
  }];
}
process.env.FITFLEX_API_URL = apiURL;

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /gym-directory(-corrections|-consent|-reports|-claims|-activation|-demand|-import|-mobile|-uat-sign-in|-relationships|-relationships-mobile)?\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: [
    ...backend,
    {
      command: `NEXT_PUBLIC_API_BASE=${flagOn ? apiURL : 'http://127.0.0.1:9'} NEXT_PUBLIC_GYM_DIRECTORY=${flagOn} NEXT_PUBLIC_GYM_CLAIMS=${flagOn} NEXT_PUBLIC_GYM_ACTIVATION=${flagOn} NEXT_PUBLIC_GYM_DEMAND=${flagOn} NEXT_PUBLIC_GYM_IMPORT=${flagOn} NEXT_PUBLIC_PARTNER_RELATIONSHIPS=${flagOn} NEXT_DIST_DIR=.next-dev-gym-directory-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
      port: portalPort, reuseExistingServer: false, timeout: 120_000,
    },
  ] as never,
  // The phones are Chromium with each phone's size, touch and user agent: not a real device, and not Safari's engine.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /-mobile\.spec/ },
    ...(flagOn ? [
      { name: 'small', use: { ...devices['Pixel 7'], viewport: { width: 320, height: 568 } }, testMatch: /-mobile\.spec/ },
      { name: 'android', use: { ...devices['Pixel 7'] }, testMatch: /-mobile\.spec/ },
      { name: 'iphone', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' as const }, testMatch: /-mobile\.spec/ },
    ] : []),
  ],
});
