// Shared by the gym directory specs (playwright.gym-directory.config.ts). All gyms and people here are made up.
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, type BrowserContext, type Page } from '@playwright/test';

export const flagOn = (process.env.GYM_DIRECTORY_FLAG ?? 'true') === 'true';
export const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.GD_SHOTS || '';
// Letters only: the directory search also matches phone numbers when the search text holds 4+ digits, so a tag with
// digits (e.g. "p9i05" → "E2E p9i05 …" → "2905") could pull in another gym whose phone holds the same digits.
export const run = Array.from({ length: 5 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
/** A run may follow another on the same database: its own phone numbers, or the earlier run's gyms would be duplicates. */
export const digits = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
export const phone = (n: number) => `071${n} ${digits.slice(0, 3)} ${digits.slice(3)}`;
export const name = (s: string) => `E2E ${run} ${s}`;

export type Claims = { sub: string; userType: string; portalUser?: boolean; aclPermissions?: string[] };
/** A directory supervisor; a field representative; a super-admin. */
export const STAFF: Claims = { sub: 'e2e_gd_staff', userType: 'admin', portalUser: true, aclPermissions: ['directory_manage'] };
export const REP: Claims = { sub: 'e2e_gd_rep', userType: 'admin', portalUser: true, aclPermissions: ['directory'] };
export const ROOT: Claims = { sub: 'e2e_gd_root', userType: 'admin' };
export const backendRequire = () => createRequire(path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'package.json'));
const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
export async function signIn(page: Page, c: Claims = STAFF, locale = 'en') {
  await page.addInitScript(([token, user, l]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l); },
    [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: 'E2E Staff', email: 's@e2e.test', ...c }), locale] as const);
}
export async function api(method: string, p: string, body?: object, c: Claims = STAFF) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
}
const records = '/admin/gym-directory/records';
export async function add(s: string, body: object = {}) {
  const r = await api('POST', records, { name: name(s), infoSource: 'Visited by staff', ...body });
  if (r.status !== 201) throw new Error(`could not add "${s}": ${JSON.stringify(r)}`);
  return r.body.listing;
}
export const get = async (id: string) => (await api('GET', `${records}/${id}`)).body.listing;
export const act = (id: string, action: string, body: object) => api('POST', `${records}/${id}/${action}`, body);
export const agreed = (id: string, decision = 'granted') => act(id, 'permission', { decision, saidBy: 'Asha Mushi, owner', method: 'phone', decidedOn: '2026-12-01' });
export const named = async (s: string) => (await api('GET', `${records}?q=${encodeURIComponent(name(s))}`)).body.items as { id: string; name: string }[];
export async function sql(text: string, values: unknown[]) {
  const db = new (backendRequire()('pg').Client)({ connectionString: process.env.FITFLEX_E2E_DATABASE_URL }); await db.connect();
  try { return await db.query(text, values); } finally { await db.end(); }
}
export const jpeg = (width: number, height: number, noise = false): Promise<Buffer> =>
  backendRequire()('sharp')({ create: { width, height, channels: 3, background: '#4a7a5a', ...(noise ? { noise: { type: 'gaussian', mean: 128, sigma: 40 } } : {}) } }).jpeg({ quality: 95 }).toBuffer();
export const open = async (page: Page, id: string) => { await page.goto(`/admin/gym-directory?listing=${id}`); await expect(page.getByTestId('gd-editor')).toBeVisible(); };
export async function shot(page: Page, file: string) { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true }); } }
export const noSidewaysScroll = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
/** The shell scrolls its own content: the document itself is never taller than the window (no empty area below). */
export const noEmptyTail = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
/** The tests ask nothing of the outside world: map pictures, marker pictures and the address search are not fetched. GD_TILES=1 (screenshots only) lets the map draw. */
export const offline = (context: BrowserContext) => (process.env.GD_TILES ? Promise.resolve() : context.route(/openstreetmap\.org|unpkg\.com/, r => r.abort()));
