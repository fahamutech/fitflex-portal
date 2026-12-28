import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

/**
 * Commercial Management Centre specs (tests/e2e/partner-commercial.spec.ts; partner plans P2).
 * NEXT_PUBLIC_PARTNER_COMMERCIAL is inlined when the portal is built, so the flag value is fixed at start.
 *
 * Flag on (default): a REAL backend with PARTNER_PLANS and PARTNER_COMMERCIAL on, on an isolated test database, started
 * from a fitflex-functions checkout that contains the commercial routes; a portal built with the flag on; and test
 * accounts put in place by tests/e2e/helpers/partner-commercial-setup.ts. The spec changes data.
 *   FITFLEX_FUNCTIONS_DIR      fitflex-functions checkout (default ../fitflex-functions)
 *   FITFLEX_E2E_DATABASE_URL   isolated local Postgres database named fitflex_ci_* or fitflex_e2e_*
 *   FITFLEX_API_PORT / FITFLEX_PORTAL_PORT   default 4340 / 4341
 *   FITFLEX_E2E_REUSE_SERVERS  1 = reuse servers already on those ports (local only)
 *   PC_SHOTS                   optional folder for a screenshot of every section
 * Flag off (PARTNER_COMMERCIAL_FLAG=false): its own portal on 4342 with the flag off; no backend and no database.
 *
 *   FITFLEX_E2E_DATABASE_URL=postgresql://localhost:5432/fitflex_e2e_commercial npx playwright test --config playwright.partner-commercial.config.ts
 *   PARTNER_COMMERCIAL_FLAG=false npx playwright test --config playwright.partner-commercial.config.ts
 */
const flagOn = (process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') === 'true';
/** P5b.1 observation identities for the isolated e2e database: role names and passwords derived from the database name (test only, nothing stored). */
function observationIdentities(databaseURL: string) {
  const u = new URL(databaseURL);
  const db = u.pathname.replace(/^\//, '');
  const tag = createHash('sha256').update(db).digest('hex').slice(0, 8);
  const roles = { source: `fitflex_obs_e2e_src_${tag}`, store: `fitflex_obs_e2e_st_${tag}` };
  const pw = (kind: string) => createHash('sha256').update(`fitflex-e2e-observation:${db}:${kind}`).digest('hex');
  const as = (role: string, password: string) => { const x = new URL(databaseURL); x.username = role; x.password = password; return x.toString(); };
  return {
    PARTNER_OBSERVATION_DATABASES: db, PARTNER_OBS_SOURCE_ROLE: roles.source, PARTNER_OBS_STORE_ROLE: roles.store,
    PARTNER_OBS_SOURCE_PASSWORD: pw('source'), PARTNER_OBS_STORE_PASSWORD: pw('store'),
    PARTNER_OBSERVATION_SOURCE_DATABASE_URL: as(roles.source, pw('source')), PARTNER_OBSERVATION_STORE_DATABASE_URL: as(roles.store, pw('store')),
  };
}
const apiPort = Number(process.env.FITFLEX_API_PORT || 4340);
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 4341 : 4342));
const apiURL = `http://localhost:${apiPort}`;
const portalURL = `http://localhost:${portalPort}`;
const reuseExistingServer = !process.env.CI && process.env.FITFLEX_E2E_REUSE_SERVERS === '1';

const refuse = (message: string): never => { throw new Error(`[e2e] Refusing to run: ${message}`); };
let backend: object[] = [];
if (flagOn) {
  const databaseURL = process.env.FITFLEX_E2E_DATABASE_URL || refuse('set FITFLEX_E2E_DATABASE_URL to an isolated local database.');
  const db = new URL(databaseURL);
  const dbName = decodeURIComponent(db.pathname.replace(/^\//, ''));
  if (!/^fitflex_(ci|e2e)_[a-z0-9_]+$/.test(dbName)) refuse(`database "${dbName}" is not named fitflex_ci_* or fitflex_e2e_*.`);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(db.hostname)) refuse(`database host must be localhost, got ${db.hostname}.`);
  const functionsDir = path.resolve(process.env.FITFLEX_FUNCTIONS_DIR || '../fitflex-functions');
  // The same secret signs the test sessions (setup) and checks them (backend). Local and CI only.
  const secret = process.env.JWT_SECRET || 'fitflex-dev-secret-change-me';
  process.env.FITFLEX_FUNCTIONS_DIR = functionsDir;
  process.env.FITFLEX_E2E_DATABASE_URL = databaseURL;
  process.env.PC_JWT_SECRET = secret;
  process.env.PC_SESSIONS = process.env.PC_SESSIONS || path.join(__dirname, 'test-results', '.partner-commercial-sessions.json');
  backend = [{
    // P5b.1: the two least-privilege observation identities are created on this isolated database before the server starts
    // (skipped against a backend checkout that predates them).
    command: `node scripts/create-db.mjs && npx knex --knexfile knexfile.cjs migrate:latest && if [ -f scripts/db/partner-observation-roles.mjs ]; then node scripts/db/partner-observation-roles.mjs provision; fi && bfast fs serve --port ${apiPort} --static`,
    cwd: functionsDir,
    env: {
      FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: databaseURL, DATABASE_URL: databaseURL, KYC_ENFORCEMENT: 'off', NODE_ENV: 'development',
      ZEBRA_BASE_URL: 'http://127.0.0.1:9', JWT_SECRET: secret,
      // The module under test. Nothing is charged or enforced with these on.
      PARTNER_PLANS: 'on', PARTNER_COMMERCIAL: 'on',
      // P3: observe what partners use. The most this can be is shadow; nothing is restricted.
      PARTNER_PLANS_ENFORCE: 'shadow',
      // P4: the billing engine and its own switches, against the isolated test database. Every document is a TEST document;
      // nothing is sent, nothing is paid out, and enforcement stays at shadow.
      PARTNER_BILLING: 'on', PARTNER_BILLING_INVOICING: 'on', PARTNER_BILLING_PAYMENTS: 'on', PARTNER_BILLING_JOBS: 'on', PARTNER_BILLING_NOTIFICATIONS: 'on',
      // P4b: add-ons on the same engine. Test records only; an add-on can only add to an entitlement.
      PARTNER_ADDONS: 'on',
      // P4c: usage metering on the same engine. Synthetic events are test events for meters with no real source; adapters
      // stay off. Nothing is charged for real, topped up, refunded or blocked.
      PARTNER_USAGE: 'on', PARTNER_USAGE_SYNTHETIC: 'on',
      // P5a: the cost registry, provider reconciliation and margin. Test fixtures only; no provider is called.
      PARTNER_USAGE_COSTS: 'on',
      // P5b: Commercial Intelligence, observation runs on this isolated test database (environment "e2e", never production),
      // retention (preview and requests only; nothing is deleted) and the finance-only billing-account lookup.
      PARTNER_USAGE_OBSERVATION: 'on', PARTNER_OBSERVATION_ENVIRONMENT: 'e2e', PARTNER_OBSERVATION_ENVIRONMENTS: 'e2e',
      PARTNER_USAGE_RETENTION: 'on', PARTNER_BILLING_LOOKUP: 'on',
      // P5c: provider payment admin views and reconciliation on this isolated test database. No AzamPay credentials are
      // given, so nothing can be initiated and no provider is called; held cases are seeded by the spec as TEST rows.
      PARTNER_BILLING_PROVIDER: 'on', PARTNER_BILLING_PROVIDER_ADMIN: 'on', PARTNER_BILLING_PROVIDER_RECONCILE: 'on',
      // P6: the partner "Plans & billing" centre and partner self-service plan changes (test accounts only). Partner checkout is
      // on so the centre shows payments, but with no AzamPay credentials and initiation off no prompt can ever start.
      PARTNER_COMMERCIAL_CENTRE: 'on', PARTNER_SUBSCRIPTION_SELF_SERVICE: 'on', PARTNER_BILLING_PROVIDER_CHECKOUT: 'on',
      // P6: partner add-on ordering from the centre (test accounts only; live it stays off).
      PARTNER_ADDONS_SELF_SERVICE: 'on',
      // P5b.1: collection reads through a read-only source identity and writes through an insert-only store identity, on
      // allowlisted databases only. Removal of ended runs stays a two-person request (switch on here, test data only).
      ...observationIdentities(databaseURL), PARTNER_OBSERVATION_REMOVAL: 'on',
      // R-07: each run's observation key is stored wrapped by a key-encryption key from secret management. Here it is a
      // fresh random test key for every e2e start (never committed, never reused across runs); approval refuses without one.
      PARTNER_OBSERVATION_KEY_ENCRYPTION_KEY: process.env.PARTNER_OBSERVATION_KEY_ENCRYPTION_KEY || randomBytes(32).toString('base64'),
    },
    port: apiPort, reuseExistingServer, timeout: 180_000,
  }];
}
process.env.FITFLEX_API_URL = apiURL;

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  // The commercial centre first, then its Revenue section (partner billing).
  testMatch: flagOn ? /partner-(commercial|billing|addons|usage|costs|intelligence|provider|centre)\.spec\.ts$/ : /partner-commercial\.spec\.ts$/,
  globalSetup: flagOn ? './tests/e2e/helpers/partner-commercial-setup.ts' : undefined,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: portalURL, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: [
    ...backend,
    {
      command: `NEXT_PUBLIC_API_BASE=${flagOn ? apiURL : 'http://127.0.0.1:9'} NEXT_PUBLIC_PARTNER_COMMERCIAL=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_BILLING=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_ADDONS=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_USAGE=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_COSTS=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_INTELLIGENCE=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_BILLING_LOOKUP=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_PROVIDER_PAYMENTS=${flagOn ? 'true' : 'false'} NEXT_PUBLIC_PARTNER_COMMERCIAL_CENTRE=${flagOn ? 'true' : 'false'} NEXT_DIST_DIR=.next-dev-partner-commercial-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
      port: portalPort, reuseExistingServer: !process.env.CI, timeout: 120_000,
    },
  ] as never,
  // The add-on run comes after the commercial and revenue runs: each spec asserts totals that the later ones add to.
  projects: [
    { name: 'chromium', testMatch: /partner-(commercial|billing)\.spec\.ts$/, use: { ...devices['Desktop Chrome'] } },
    ...(flagOn ? [{ name: 'addons', testMatch: /partner-addons\.spec\.ts$/, dependencies: ['chromium'], use: { ...devices['Desktop Chrome'] } }] : []),
    ...(flagOn ? [{ name: 'usage', testMatch: /partner-usage\.spec\.ts$/, dependencies: ['addons'], use: { ...devices['Desktop Chrome'] } }] : []),
    ...(flagOn ? [{ name: 'costs', testMatch: /partner-costs\.spec\.ts$/, dependencies: ['usage'], use: { ...devices['Desktop Chrome'] } }] : []),
    ...(flagOn ? [{ name: 'intelligence', testMatch: /partner-intelligence\.spec\.ts$/, dependencies: ['costs'], use: { ...devices['Desktop Chrome'] } }] : []),
    ...(flagOn ? [{ name: 'provider', testMatch: /partner-provider\.spec\.ts$/, dependencies: ['intelligence'], use: { ...devices['Desktop Chrome'] } }] : []),
    ...(flagOn ? [{ name: 'centre', testMatch: /partner-centre\.spec\.ts$/, dependencies: ['provider'], use: { ...devices['Desktop Chrome'] } }] : []),
  ],
});
