// Portal environments (Scope C2; config/environment.mjs). A build or development server never falls back to the live
// backend: without NEXT_PUBLIC_API_BASE, or a non-production one pointed at the live backend, it refuses to start. Every
// non-production portal says so on screen. The first tests run the rules and the real next.config.mjs; the last opens
// the development portal this suite starts (local backend).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { PRODUCTION_API, resolveEnvironment } from '../../config/environment.mjs';

const LIVE = PRODUCTION_API;
const LOCAL = 'http://localhost:4310';
const STAGING = 'https://staging-api.example.test';

test('the rules: refused without an API, on an unknown environment, or a non-production one on the live backend', () => {
  const cases: [string, Parameters<typeof resolveEnvironment>[0], string][] = [
    // Missing or broken configuration.
    ['no API, build', { apiBase: undefined, building: true }, 'api_base_missing'],
    ['no API, dev', { apiBase: '', building: false }, 'api_base_missing'],
    ['blank API', { apiBase: '   ', declared: 'test', building: true }, 'api_base_missing'],
    ['not a URL', { apiBase: 'fitflex-faas', building: true }, 'api_base_invalid'],
    ['not http(s)', { apiBase: 'ftp://example.test', building: true }, 'api_base_invalid'],
    ['unknown environment', { apiBase: LOCAL, declared: 'qa', building: true }, 'environment_unknown'],
    // Wrong environment for the backend.
    ['UAT on the live backend', { apiBase: LIVE, declared: 'uat', building: true }, 'non_production_on_live_api'],
    ['staging on the live backend', { apiBase: `${LIVE}/`, declared: 'Staging', building: true }, 'non_production_on_live_api'],
    ['test on the live backend', { apiBase: LIVE, declared: 'test', building: false }, 'non_production_on_live_api'],
    ['development on the live backend', { apiBase: LIVE, declared: 'development', building: false }, 'non_production_on_live_api'],
    ['a dev server on the live backend, nothing declared', { apiBase: LIVE, building: false }, 'development_on_live_api'],
    ['production on another backend', { apiBase: STAGING, declared: 'production', building: true }, 'production_on_other_api'],
  ];
  for (const [what, input, code] of cases) {
    const r = resolveEnvironment(input);
    expect(r.ok, what).toBe(false);
    if (!r.ok) { expect(r.code, what).toBe(code); expect(r.message, what).toMatch(/^\[portal\] /); }
  }
});

test('the rules: approved configurations', () => {
  const cases: [string, Parameters<typeof resolveEnvironment>[0], string, string][] = [
    // How the deploy workflow builds today: unchanged.
    ['production build, nothing declared', { apiBase: LIVE, building: true }, 'production', LIVE],
    ['production declared', { apiBase: `${LIVE}/`, declared: 'production', building: true }, 'production', LIVE],
    ['production declared on a dev server, on purpose', { apiBase: LIVE, declared: 'production', building: false }, 'production', LIVE],
    ['local development', { apiBase: LOCAL, building: false }, 'development', LOCAL],
    ['a local build', { apiBase: LOCAL, building: true }, 'development', LOCAL],
    ['UAT', { apiBase: 'http://127.0.0.1:4360', declared: 'uat', building: true }, 'uat', 'http://127.0.0.1:4360'],
    ['staging', { apiBase: STAGING, declared: 'staging', building: true }, 'staging', STAGING],
    ['test', { apiBase: LOCAL, declared: 'test', building: false }, 'test', LOCAL],
  ];
  for (const [what, input, env, api] of cases) expect(resolveEnvironment(input), what).toEqual({ ok: true, env, apiBase: api });
});

/** Loads the real next.config.mjs as Next does, for a phase and environment. → the env it gives the browser, or the refusal. */
function nextConfig(phase: 'phase-development-server' | 'phase-production-build', vars: Record<string, string>) {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, ...vars };
  const script = `const m = await import(${JSON.stringify(path.resolve(__dirname, '../../next.config.mjs'))}); try { console.log(JSON.stringify(m.default(${JSON.stringify(phase)}).env)); } catch (e) { console.log('REFUSED ' + e.message); }`;
  return execFileSync(process.execPath, ['--input-type=module', '-e', script], { env, encoding: 'utf8', cwd: path.resolve(__dirname, '../..') }).trim();
}

test('next.config.mjs: refuses to build or start with a missing or unsafe backend; production builds as before', () => {
  expect(nextConfig('phase-production-build', {})).toMatch(/^REFUSED \[portal\] NEXT_PUBLIC_API_BASE is not set/);
  expect(nextConfig('phase-development-server', {})).toMatch(/^REFUSED \[portal\] NEXT_PUBLIC_API_BASE is not set/);
  expect(nextConfig('phase-production-build', { NEXT_PUBLIC_API_BASE: LIVE, NEXT_PUBLIC_FITFLEX_ENV: 'uat' })).toMatch(/^REFUSED .*uat build cannot use the live backend/);
  expect(nextConfig('phase-development-server', { NEXT_PUBLIC_API_BASE: LIVE })).toMatch(/^REFUSED .*development server would use the live backend/);
  // Production: the deploy workflow's build, exactly as it is set today.
  expect(JSON.parse(nextConfig('phase-production-build', { NEXT_PUBLIC_API_BASE: LIVE }))).toEqual({ NEXT_PUBLIC_API_BASE: LIVE, NEXT_PUBLIC_FITFLEX_ENV: 'production' });
  expect(JSON.parse(nextConfig('phase-production-build', { NEXT_PUBLIC_API_BASE: STAGING, NEXT_PUBLIC_FITFLEX_ENV: 'staging' }))).toEqual({ NEXT_PUBLIC_API_BASE: STAGING, NEXT_PUBLIC_FITFLEX_ENV: 'staging' });
});

test('a non-production portal says so on every screen, names its backend, and never asks the live one', async ({ page }) => {
  const live = new URL(LIVE).host; const asked: string[] = [];
  page.on('request', r => { if (new URL(r.url()).host === live) asked.push(r.url()); });
  await page.goto('/login');
  const banner = page.getByTestId('env-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('data-env', 'development');
  await expect(banner).toHaveText(`Development environment. Not the live FitFlex service. Backend: ${new URL(process.env.FITFLEX_API_URL!).host}`);
  // It takes no room and lets clicks through.
  expect(await banner.evaluate(e => getComputedStyle(e).pointerEvents)).toBe('none');
  await page.goto('/');
  await expect(banner).toBeVisible();
  expect(asked).toEqual([]);
});
