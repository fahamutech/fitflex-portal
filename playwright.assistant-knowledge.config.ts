import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Flexi · AI Assistant Management (AI-2C) (tests/e2e/assistant-knowledge*.spec.ts). NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN is inlined
 * when the portal is built, so the flag value is fixed at start.
 *
 * Flag on (default): a REAL backend with AI_KNOWLEDGE_ADMIN on and every customer-facing AI switch left OFF, on an isolated
 * test database, from a fitflex-functions checkout that has the AI-2C staff routes (/overview, /readiness, /me). The spec
 * creates eight synthetic staff accounts and synthetic "demo-" articles and changes data. No AI model is called by anything.
 *   FITFLEX_FUNCTIONS_DIR      fitflex-functions checkout (default ../fitflex-functions)
 *   FITFLEX_E2E_DATABASE_URL   isolated local Postgres database named fitflex_ci_* or fitflex_e2e_*
 *   AK_SHOTS                   optional folder for a screenshot of every screen
 * Flag off (AI_KNOWLEDGE_FLAG=false): its own portal; no backend and no database.
 *
 *   FITFLEX_E2E_DATABASE_URL=postgresql://localhost:5432/fitflex_e2e_flexi_ai2c npx playwright test --config playwright.assistant-knowledge.config.ts
 *   AI_KNOWLEDGE_FLAG=false npx playwright test --config playwright.assistant-knowledge.config.ts
 */
const flagOn = (process.env.AI_KNOWLEDGE_FLAG ?? 'true') === 'true';
const apiPort = Number(process.env.FITFLEX_API_PORT || 4390);
const portalPort = Number(process.env.FITFLEX_PORTAL_PORT || (flagOn ? 4391 : 4392));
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
  backend = [{
    command: `node scripts/create-db.mjs && npx knex --knexfile knexfile.cjs migrate:latest && bfast fs serve --port ${apiPort} --static`,
    cwd: functionsDir,
    // AI_KNOWLEDGE_ADMIN only. The customer assistant's own switches are set to off here on purpose, whatever the shell holds.
    env: {
      FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: databaseURL, DATABASE_URL: databaseURL, KYC_ENFORCEMENT: 'off', NODE_ENV: 'development',
      ZEBRA_BASE_URL: 'http://127.0.0.1:9', JWT_SECRET: secret, VERIFICATION_EMAIL_PROVIDER: 'fake',
      AI_KNOWLEDGE_ADMIN: 'true', AI_ASSISTANT: 'false', AI_PUBLIC_ASSISTANT: 'false', AI_MEMBER_ASSISTANT: 'false',
    },
    port: apiPort, reuseExistingServer: false, timeout: 180_000,
  }];
}
process.env.FITFLEX_API_URL = apiURL;

export default defineConfig({
  // A tsconfig Next.js never rewrites: see the note in tsconfig.playwright.json.
  tsconfig: './tsconfig.playwright.json',
  testDir: './tests/e2e',
  testMatch: /assistant-knowledge\.spec\.ts$/,
  timeout: 150_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${portalPort}`, trace: 'on-first-retry', timezoneId: 'Africa/Dar_es_Salaam' },
  webServer: [
    ...backend,
    {
      command: `NEXT_PUBLIC_API_BASE=${flagOn ? apiURL : 'http://127.0.0.1:9'} NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN=${flagOn} NEXT_DIST_DIR=.next-dev-assistant-knowledge-${flagOn ? 'on' : 'off'} npx next dev -p ${portalPort}`,
      port: portalPort, reuseExistingServer: false, timeout: 120_000,
    },
  ] as never,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
