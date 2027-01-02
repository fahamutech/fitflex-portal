// Seeds synthetic gyms and people for tests/e2e/loyalty-campaigns.spec.ts (M7-2 partner campaign builder) on the isolated
// e2e database only, using fitflex-functions' own data shapes. Everyone here is made up. No campaign is seeded: the spec
// creates every campaign through the portal.
// Run by the spec in a child process: node tests/e2e/fixtures/loyalty-campaigns-seed.mjs → one JSON line on stdout.
// Env: FITFLEX_FUNCTIONS_DIR, FITFLEX_E2E_DATABASE_URL (fitflex_ci_* / fitflex_e2e_* on localhost).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const url = new URL(process.env.FITFLEX_E2E_DATABASE_URL);
if (!/^fitflex_(ci|e2e)_[a-z0-9_]+$/.test(url.pathname.slice(1)) || !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('refusing: not an isolated local test database');
Object.assign(process.env, { FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: url.href, DATABASE_URL: url.href, FITFLEX_SKIP_LOYALTY_START_RECORD: '1' });
const dir = process.env.FITFLEX_FUNCTIONS_DIR;
const load = p => import(pathToFileURL(path.join(dir, p)).href);
const real = console.log; console.log = () => {}; // the backend's start-up lines would spoil the JSON answer

const { ensureInit } = await load('functions/index.mjs');
await ensureInit();
const { db } = await load('src/infra/knex-store.mjs');
const R = await load('src/shared/loyalty-rules.mjs');
if ((await db.raw('select current_database() as n')).rows[0].n !== url.pathname.slice(1)) throw new Error('refusing: connected to another database');

const run = randomUUID().slice(0, 6);
const uid = p => `${p}_e2e${run}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
async function user(userType, extra = {}) {
  const id = uid(`usr_${userType.slice(0, 3)}`);
  await db('User').insert({ id, userType, displayName: extra.displayName ?? `E2E ${id.slice(-3)}`, accountStatus: 'active', updatedAt: new Date(), ...extra });
  return id;
}
if (!(await db('LoyaltyEvent').where({ entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated' }).first('id'))) {
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated', actorId: 'e2e_seed', actorRole: 'admin', reason: 'e2e seed',
    data: JSON.stringify({ recordedAt: '2024-01-01T00:00:00Z' }), at: new Date('2024-01-01T00:00:00Z') });
}
async function gym(name, allowedCategories) {
  const g = uid('gym');
  await db('Gym').insert({ id: g, name, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
  await db('Gym').where({ id: g }).update({ commercialStatus: 'active', ownershipStatus: 'claimed', listingOrigin: 'admin_partner', commissionRate: 12, perVisitRate: 5000, ratePerDay: 5000, ratePerWeek: 25000, ratePerMonth: 80000 });
  await db('LoyaltyGymEnablement').insert({ gymId: g, enabled: true, stampsEnabled: true, allowedCategories, version: 1, updatedBy: 'e2e_seed', reason: 'e2e gym (synthetic)' });
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'enablement', entityId: g, gymId: g, toState: 'enabled', actorId: 'e2e_seed', actorRole: 'admin',
    data: JSON.stringify({ stampsEnabled: true, allowedCategories }), at: new Date('2024-01-01T00:00:00Z') });
  return g;
}
const gymA = await gym(`Kariakoo Strength (e2e ${run})`, ['direct', 'platform_pass']);
const gymB = await gym(`Msasani Fit Studio (e2e ${run})`, ['direct', 'platform_pass']);
// The onboarding card (first-campaign step): an open gym nobody has made a campaign for.
const gymNew = await gym(`Sinza New Partner (e2e ${run})`, ['direct', 'platform_pass']);
const gymOff = uid('gym');
await db('Gym').insert({ id: gymOff, name: `Mbezi Not Yet (e2e ${run})`, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
const owner = await user('gym_operator', { gymIds: [gymA, gymB], displayName: 'Faraji E2E Owner' });
const manager = await user('gym_staff', { gymIds: [gymA, gymB], aclPermissions: ['checkins', 'loyalty_manage'], displayName: 'Neema E2E Manager' });
const redeemer = await user('gym_staff', { gymIds: [gymA], aclPermissions: ['checkins', 'loyalty_redeem'], displayName: 'Baraka E2E Desk' });
const plain = await user('gym_staff', { gymIds: [gymA], aclPermissions: ['checkins', 'members'], displayName: 'Tumaini E2E Plain' });
const newOwner = await user('gym_operator', { gymIds: [gymNew], displayName: 'Zawadi E2E New Owner' });
const newManager = await user('gym_staff', { gymIds: [gymNew], gymId: gymNew, aclPermissions: ['checkins', 'loyalty_manage'], displayName: 'Juma E2E New Manager' });
const newRedeemer = await user('gym_staff', { gymIds: [gymNew], gymId: gymNew, aclPermissions: ['checkins', 'loyalty_redeem'], displayName: 'Asha E2E New Desk' });
const offOwner = await user('gym_operator', { gymIds: [gymOff], displayName: 'Subira E2E Other Owner' });
const reviewer = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Daudi E2E Reviewer' });
// A second reviewer: on release-candidate the editable copy made by a rejection is credited to the reviewer who rejected it,
// so that reviewer counts as an author and cannot approve the corrected version (reported to the founder, M7-2 finding F-1).
const reviewer2 = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Rehema E2E Reviewer' });

await db.destroy();
console.log = real;
console.log(JSON.stringify({ run, gymA, gymB, gymNew, newOwner, newManager, newRedeemer, gymOff, owner, manager, redeemer, plain, offOwner, reviewer, reviewer2 }));
