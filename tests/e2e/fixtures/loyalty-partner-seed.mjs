// Seeds synthetic FitFlex Rewards data for tests/e2e/loyalty-partner.spec.ts (M6e partner portal redemption), using
// fitflex-functions' own services against the isolated e2e database (never anything else). Everyone here is made up.
// Run by the spec in a child process: node tests/e2e/fixtures/loyalty-partner-seed.mjs → one JSON line on stdout.
// Env: FITFLEX_FUNCTIONS_DIR, FITFLEX_E2E_DATABASE_URL (fitflex_ci_* / fitflex_e2e_* on localhost), LOYALTY_CODE_HMAC_KEYS (test key).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const url = new URL(process.env.FITFLEX_E2E_DATABASE_URL);
if (!/^fitflex_(ci|e2e)_[a-z0-9_]+$/.test(url.pathname.slice(1)) || !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('refusing: not an isolated local test database');
Object.assign(process.env, { FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: url.href, DATABASE_URL: url.href, FITFLEX_SKIP_LOYALTY_START_RECORD: '1' });
for (const f of ['LOYALTY', 'LOYALTY_CAMPAIGNS', 'LOYALTY_ENROLMENT', 'LOYALTY_STAMPS', 'LOYALTY_ISSUANCE', 'LOYALTY_REDEEM', 'LOYALTY_REDEMPTION_CORRECTIONS']) process.env[f] = 'true';
const dir = process.env.FITFLEX_FUNCTIONS_DIR;
const load = p => import(pathToFileURL(path.join(dir, p)).href);
const log = { warn: () => {}, error: () => {}, log: () => {} };
const real = console.log; console.log = () => {}; // the backend's start-up lines would spoil the JSON answer

const { ensureInit } = await load('functions/index.mjs');
await ensureInit();
const { db } = await load('src/infra/knex-store.mjs');
const { gymGate } = await load('src/bootstrap/services.mjs');
const { loyaltyFlags } = await load('src/shared/feature-flags.mjs');
const R = await load('src/shared/loyalty-rules.mjs');
const { createLoyaltyCampaignService } = await load('src/services/loyalty-campaign-service.mjs');
const { createLoyaltyLifecycleService } = await load('src/services/loyalty-lifecycle-service.mjs');
const { createLoyaltyEnrolmentService } = await load('src/services/loyalty-enrolment-service.mjs');
const { createLoyaltyStampService } = await load('src/services/loyalty-stamp-service.mjs');
const { createLoyaltyRedemptionService } = await load('src/services/loyalty-redemption-service.mjs');
if ((await db.raw('select current_database() as n')).rows[0].n !== url.pathname.slice(1)) throw new Error('refusing: connected to another database');

const run = randomUUID().slice(0, 6);
const uid = p => `${p}_e2e${run}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
const DAY = 86_400_000;
const eatDate = d => new Date(+d + 3 * 3_600_000).toISOString().slice(0, 10);
// Everything happens in the past, then the clock reaches today, so rewards are fresh and in date.
let now = new Date(Date.now() - 6 * DAY);
const clock = () => now;
const at = d => { now = new Date(d); };

async function user(userType, extra = {}) {
  const id = uid(`usr_${userType.slice(0, 3)}`);
  await db('User').insert({ id, userType, displayName: extra.displayName ?? `Neema E2E${id.slice(-3)} Mollel`, accountStatus: 'active', updatedAt: new Date(), ...extra });
  return id;
}
if (!(await db('LoyaltyEvent').where({ entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated' }).first('id'))) {
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated', actorId: 'e2e_seed', actorRole: 'admin', reason: 'e2e seed',
    data: JSON.stringify({ recordedAt: '2024-01-01T00:00:00Z' }), at: new Date('2024-01-01T00:00:00Z') });
}
async function gym(name) {
  const g = uid('gym');
  await db('Gym').insert({ id: g, name, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
  await db('Gym').where({ id: g }).update({ commercialStatus: 'active', ownershipStatus: 'claimed', listingOrigin: 'admin_partner', commissionRate: 12, perVisitRate: 5000, ratePerDay: 5000, ratePerWeek: 25000, ratePerMonth: 80000 });
  await db('LoyaltyGymEnablement').insert({ gymId: g, enabled: true, stampsEnabled: true, allowedCategories: ['direct', 'platform_pass'], version: 1, updatedBy: 'e2e_seed', reason: 'e2e gym (synthetic)' });
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'enablement', entityId: g, gymId: g, toState: 'enabled', actorId: 'e2e_seed', actorRole: 'admin', data: JSON.stringify({ stampsEnabled: true, allowedCategories: ['direct', 'platform_pass'] }), at: new Date('2024-01-01T00:00:00Z') });
  return g;
}
const gA = await gym(`Kariakoo Strength (e2e ${run})`);
const gB = await gym(`Msasani Fit Studio (e2e ${run})`);
const ownerId = await user('gym_operator', { gymIds: [gA, gB], displayName: 'Faraji E2E Owner' });
const owner = { id: ownerId, role: 'owner', gymIds: [gA, gB] };
const desk = await user('gym_staff', { gymIds: [gA], aclPermissions: ['checkins', 'loyalty_redeem'], displayName: 'Baraka E2E Desk' });
const desk2 = await user('gym_staff', { gymIds: [gA], aclPermissions: ['loyalty_redeem'], displayName: 'Subira E2E Desk' });
const plain = await user('gym_staff', { gymIds: [gA], aclPermissions: ['checkins', 'members', 'loyalty_manage'], displayName: 'Tumaini E2E Plain' });
const reviewer = await user('admin', { portalUser: true, aclPermissions: ['loyalty', 'loyalty_redemption_admin'], displayName: 'Daudi E2E Reviewer' });
const reviewer2 = await user('admin', { portalUser: true, aclPermissions: ['loyalty', 'loyalty_redemption_admin'], displayName: 'Halima E2E Reviewer' });

const SW = { 'Visit 3 times': 'Tembelea mara 3', 'A stamp per visit': 'Muhuri mmoja kwa kila ziara', 'Protein shake': 'Kinywaji cha protini', 'One shake at the bar': 'Kinywaji kimoja kwenye baa',
  'One reward per member.': 'Zawadi moja kwa kila mwanachama.' };
const bi = en => ({ en, sw: SW[en] ?? en });
const camp = createLoyaltyCampaignService({ db, gymGate, flags: loyaltyFlags, now: clock });
const enrol = createLoyaltyEnrolmentService({ db, gymGate, flags: loyaltyFlags, now: clock });
const red = createLoyaltyRedemptionService({ db, flags: loyaltyFlags, now: clock, log });
const stamps = createLoyaltyStampService({ db, flags: loyaltyFlags, now: clock, log });
const life = createLoyaltyLifecycleService({ db, gymGate, flags: loyaltyFlags, now: clock });
const start = new Date(+now + DAY);
let c = (await camp.createDraft({ actor: owner, gymId: gA, body: { name: bi('Visit 3 times'), description: bi('A stamp per visit'), rewardName: bi('Protein shake'), rewardDescription: bi('One shake at the bar'),
  terms: bi('One reward per member.'), stampsRequired: 3, rewardValidityDays: 30, inventoryTotal: 40, estimatedCostTzs: 6000, startsAt: eatDate(start), endsAt: eatDate(+start + 60 * DAY), welcomeCredits: 0 } })).campaign;
if (!c) throw new Error('campaign draft refused');
c = (await camp.submit({ actor: owner, gymId: gA, campaignId: c.id, body: { version: c.version } })).campaign;
c = (await camp.approve({ actor: { id: reviewer, role: 'admin' }, campaignId: c.id, body: { version: c.version } })).campaign;
at(+R.eatDayBounds(eatDate(start)).start + 60_000);
process.env.LOYALTY_LIFECYCLE = 'true'; await life.run(); delete process.env.LOYALTY_LIFECYCLE;
const termsId = (await db('LoyaltyCampaignTerms').where({ campaignId: c.id, status: 'approved' }).first()).id;

/** A member with one issued (not yet redeemed) Protein shake at gym A. → { u, rewardId } */
const NAMES = ['Amina Juma Kweka', 'Juma Said Mrisho', 'Zawadi Ali Nyerere', 'Rehema Paulo Mushi', 'Hamisi Omari Lema', 'Neema Josephat Swai', 'Salma Idd Kombo', 'Yusuf Abdallah Mtei',
  'Grace Elia Massawe', 'Peter John Urio', 'Mariam Hassan Bakari', 'Daniel Moses Kimaro', 'Asha Rajab Mfinanga', 'Emmanuel Kassim Shayo',
  // M6e closure (recovery, status enquiry, search): more synthetic members.
  'Halima Saidi Ngowi', 'Baraka Elias Mushi', 'Upendo Musa Temba', 'Faraji Ally Mbwana', 'Subira Hamza Kileo', 'Imani Joseph Mrema',
  'Rashidi Bakari Nassoro', 'Tatu Selemani Kitwana', 'Furaha Daudi Minja', 'Khamis Iddi Mwinyi'];
const startAt = +now;
const members = [];
for (const name of NAMES) {
  at(startAt);
  const u = await user('member', { displayName: name });
  await db('Subscription').insert({ id: uid('sub'), memberId: u, type: 'direct_sub', tier: 'standard', status: 'active', startedAt: now, cycleStartedAt: now, renewsAt: new Date(+now + 40 * DAY), expiresAt: new Date(+now + 40 * DAY), homeGymId: gA, createdAt: now });
  const e = (await enrol.enrol({ actor: { id: u, role: 'member' }, campaignId: c.id, body: { termsId, acceptTerms: true, consentVersion: R.LOYALTY_CONSENT_VERSION, idempotencyKey: uid('join') } })).enrolment.enrolmentId;
  for (let i = 1; i <= 3; i += 1) {
    at(+now + DAY);
    const id = uid('chk');
    await db('Checkin').insert({ id, memberId: u, gymId: gA, timestamp: now, method: 'gym_scanned', subscriptionType: 'direct_sub', gymTier: 'standard', creditsDeductedTzs: 0, visitConsumed: true, status: 'valid', source: 'member_qr_by_staff', businessDate: R.eatDay(now) });
    at(+now + 60_000); await stamps.syncCheckin(id);
  }
  await red.issueEnrolment(e);
  const rewardId = (await db('LoyaltyReward').where({ enrolmentId: e }).first()).id;
  members.push({ u, rewardId, name });
}

await db.destroy();
console.log = real;
console.log(JSON.stringify({ run, gymA: gA, gymB: gB, owner: ownerId, desk, desk2, plain, reviewer, reviewer2, campaignId: c.id, members }));
