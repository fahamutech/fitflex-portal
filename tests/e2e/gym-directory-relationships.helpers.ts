// Shared by the partner relationship specs. All businesses, gyms and people here are made up.
import { expect, type Page } from '@playwright/test';
import { type Claims, api, name, run, shot, sql } from './gym-directory.helpers';

const staff = (key: string, ...aclPermissions: string[]): Claims => ({ sub: `e2e_prel_${key}`, userType: 'admin', portalUser: true, aclPermissions });
export const ASHA = staff('asha', 'partner_relations'); export const BEN = staff('ben', 'partner_relations'); export const BOSS = staff('boss', 'partner_relations_manage');
export const OTHER = staff('gyms', 'gyms', 'directory', 'kyc', 'payments', 'growth');
/** A relationship officer is a real staff account. */
export async function people() {
  for (const [c, n] of [[ASHA, 'Asha Officer'], [BEN, 'Ben Officer'], [BOSS, 'Boss Manager']] as const) await sql(`INSERT INTO "User" (id, "userType", "displayName", "portalUser", "aclPermissions", "accountStatus", "updatedAt") VALUES ($1, 'admin', $2, true, $3, 'active', now()) ON CONFLICT (id) DO NOTHING`, [c.sub, n, c.aclPermissions]);
}
const base = '/admin/partner-relationships/records';
export async function prospect(s: string, c: Claims = ASHA, body: object = {}) {
  const r = await api('POST', base, { requestId: crypto.randomUUID(), partnerType: 'gym', name: name(s), source: 'field_visit', ...body }, c);
  if (r.status !== 201) throw new Error(`could not add "${s}": ${JSON.stringify(r)}`); return r.body.relationship;
}
export const act = (id: string, action: string, body: object, c: Claims = ASHA) => api('POST', `${base}/${id}/${action}`, body, c);
export const read = async (id: string, c: Claims = BOSS) => (await api('GET', `${base}/${id}`, undefined, c)).body.relationship;
/** A gym whose owner registered it: open for business, owner not verified. The same row the real registration writes. */
export async function selfRegistered(s: string, verified = false) {
  const id = `gym_prel_${run}_${s.replace(/\W/g, '')}`.toLowerCase(); const owner = `${id}_owner`;
  await sql(`INSERT INTO "Gym" (id, name, tier, location, "listingOrigin", "ownershipStatus", "commercialStatus", "listingVisibility", "operatingStatus", "ratePerDay", "ratePerWeek", "ratePerMonth", "perVisitRate", "commissionRate", "updatedAt") VALUES ($1, $2, 'basic', 'Mtaa wa Majaribio', 'partner_signup', 'claimed', 'active', 'unlisted', 'open', 5000, 0, 0, 3000, 12, now())`, [id, name(s)]);
  await sql(`INSERT INTO "User" (id, "userType", "displayName", "gymId", "accountStatus", "approvalStatus", "updatedAt") VALUES ($1, 'gym_operator', 'E2E Owner', $2, 'active', 'approved', now())`, [owner, id]);
  if (verified) await verify(owner); return { id, owner, name: name(s) };
}
export async function verify(owner: string) {
  await sql(`INSERT INTO "PartnerKycCase" (id, "partnerType", "userId", round, tier, status, "createdAt", "updatedAt") VALUES ($1, 'gym_owner', $2, 1, 2, 'approved', now(), now())`, [`kyc_${owner}`, owner]);
  await sql(`INSERT INTO "PartnerKycEvent" (id, "caseId", round, "eventType", "fromStatus", "toStatus", data, at) VALUES ($1, $2, 1, 'status_changed', 'in_review', 'approved', '{}', now())`, [`pev_${owner}`, `kyc_${owner}`]);
}
export const page0 = '/admin/partner-relationships';
export const openOne = async (page: Page, id: string) => { await page.goto(`${page0}?view=list&id=${id}`); await expect(page.getByTestId('prel-detail')).toBeVisible(); };
export const is = (page: Page, key: string, state: string) => expect(page.getByTestId(`prel-ms-${key}`)).toHaveAttribute('data-is', state);
export const save = (page: Page, dialog: string) => page.getByTestId(`${dialog}-confirm`).click();
export const day = (n: number) => new Date(Date.now() + 3 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
/** A screenshot of everything: the shell scrolls its own content, so the window is made tall for the picture. */
export async function tall(page: Page, file: string) {
  if (!process.env.GD_SHOTS) return; const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: 2000 }); const need = await page.evaluate(() => { const d = document.querySelector('[role=dialog]'); const bottom = (e: Element) => e.getBoundingClientRect().bottom; return d ? Math.max(720, d.getBoundingClientRect().height + 80) : Math.max(500, ...[...document.querySelectorAll('main *')].map(bottom)) + 60; });
  await page.setViewportSize({ width: size.width, height: Math.min(3200, Math.ceil(need)) }); await shot(page, file); await page.setViewportSize(size);
}
