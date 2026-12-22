// Seeds synthetic FitFlex Rewards redemption cases for tests/e2e/loyalty-cases.spec.ts, using fitflex-functions' own
// services against the isolated e2e database (never anything else). Everyone and everything here is made up.
// Run by the spec in a child process: node tests/e2e/fixtures/loyalty-cases-seed.mjs → one JSON line on stdout.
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
const { createLoyaltyRedemptionCaseService } = await load('src/services/loyalty-redemption-case-service.mjs');
if ((await db.raw('select current_database() as n')).rows[0].n !== url.pathname.slice(1)) throw new Error('refusing: connected to another database');

const run = randomUUID().slice(0, 6);
const uid = p => `${p}_e2e${run}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
const DAY = 86_400_000;
const eatDate = d => new Date(+d + 3 * 3_600_000).toISOString().slice(0, 10);
let now = new Date(Date.now() - 20 * DAY);
const clock = () => now;
const at = d => { now = new Date(d); };

async function user(userType, extra = {}) {
  const id = uid(`usr_${userType.slice(0, 3)}`);
  await db('User').insert({ id, userType, displayName: extra.displayName ?? `Neema E2E${id.slice(-3)} Mollel`, accountStatus: 'active', updatedAt: new Date(), ...extra });
  return id;
}
// Programme activation (as the backend specs do), once per database.
if (!(await db('LoyaltyEvent').where({ entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated' }).first('id'))) {
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated', actorId: 'e2e_seed', actorRole: 'admin', reason: 'e2e seed',
    data: JSON.stringify({ recordedAt: '2024-01-01T00:00:00Z' }), at: new Date('2024-01-01T00:00:00Z') });
}
const g = uid('gym');
await db('Gym').insert({ id: g, name: `E2E Rewards Gym ${run}`, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
await db('Gym').where({ id: g }).update({ commercialStatus: 'active', ownershipStatus: 'claimed', listingOrigin: 'admin_partner', commissionRate: 12, perVisitRate: 5000, ratePerDay: 5000, ratePerWeek: 25000, ratePerMonth: 80000 });
await db('LoyaltyGymEnablement').insert({ gymId: g, enabled: true, stampsEnabled: true, allowedCategories: ['direct', 'platform_pass'], version: 1, updatedBy: 'e2e_seed', reason: 'e2e gym (synthetic)' });
await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'enablement', entityId: g, gymId: g, toState: 'enabled', actorId: 'e2e_seed', actorRole: 'admin', data: JSON.stringify({ stampsEnabled: true, allowedCategories: ['direct', 'platform_pass'] }), at: new Date('2024-01-01T00:00:00Z') });
const owner = { id: await user('gym_operator', { gymIds: [g] }), role: 'owner', gymIds: [g] };
const staff = await user('gym_staff', { gymIds: [g], aclPermissions: ['loyalty_redeem'], displayName: 'Baraka E2E Desk' });
const admins = {
  viewer: await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Rehema Viewer' }),
  decider: await user('admin', { portalUser: true, aclPermissions: ['loyalty', 'loyalty_redemption_admin'], displayName: 'Daudi Decider' }),
  decider2: await user('admin', { portalUser: true, aclPermissions: ['loyalty', 'loyalty_redemption_admin'], displayName: 'Halima Reviewer' }),
  linked: await user('admin', { portalUser: true, aclPermissions: ['loyalty', 'loyalty_redemption_admin'], gymIds: [g], displayName: 'Linked Admin' }),
};
// Synthetic campaign text in both languages (the gym writes both; no placeholders on screen).
const SW = { 'Visit 3 times': 'Tembelea mara 3', 'A stamp per visit': 'Muhuri mmoja kwa kila ziara', 'Gym towel': 'Taulo ya gym', 'One towel': 'Taulo moja',
  'One reward per member.': 'Zawadi moja kwa kila mwanachama.' };
const bi = en => ({ en, sw: SW[en] ?? en });
const camp = createLoyaltyCampaignService({ db, gymGate, flags: loyaltyFlags, now: clock });
const enrol = createLoyaltyEnrolmentService({ db, gymGate, flags: loyaltyFlags, now: clock });
const red = createLoyaltyRedemptionService({ db, flags: loyaltyFlags, now: clock, log });
const stamps = createLoyaltyStampService({ db, flags: loyaltyFlags, now: clock, log });
const life = createLoyaltyLifecycleService({ db, gymGate, flags: loyaltyFlags, now: clock });
const cases = createLoyaltyRedemptionCaseService({ db, flags: loyaltyFlags, redemption: red, now: clock, log });
const start = new Date(+now + DAY);
let c = (await camp.createDraft({ actor: owner, gymId: g, body: { name: bi('Visit 3 times'), description: bi('A stamp per visit'), rewardName: bi('Gym towel'), rewardDescription: bi('One towel'),
  terms: bi('One reward per member.'), stampsRequired: 3, rewardValidityDays: 30, inventoryTotal: 20, estimatedCostTzs: 15000, startsAt: eatDate(start), endsAt: eatDate(+start + 50 * DAY), welcomeCredits: 0 } })).campaign;
if (!c) throw new Error('campaign draft refused');
c = (await camp.submit({ actor: owner, gymId: g, campaignId: c.id, body: { version: c.version } })).campaign;
c = (await camp.approve({ actor: { id: admins.viewer, role: 'admin' }, campaignId: c.id, body: { version: c.version } })).campaign;
at(+R.eatDayBounds(eatDate(start)).start + 60_000);
process.env.LOYALTY_LIFECYCLE = 'true'; await life.run(); delete process.env.LOYALTY_LIFECYCLE;
const termsId = (await db('LoyaltyCampaignTerms').where({ campaignId: c.id, status: 'approved' }).first()).id;

/** A member who earns and redeems the towel; the gym's staff gives it. → { u, reference } */
async function redeemed(name) {
  const u = await user('member', { displayName: name });
  await db('Subscription').insert({ id: uid('sub'), memberId: u, type: 'direct_sub', tier: 'standard', status: 'active', startedAt: now, cycleStartedAt: now, renewsAt: new Date(+now + 40 * DAY), expiresAt: new Date(+now + 40 * DAY), homeGymId: g, createdAt: now });
  const e = (await enrol.enrol({ actor: { id: u, role: 'member' }, campaignId: c.id, body: { termsId, acceptTerms: true, consentVersion: R.LOYALTY_CONSENT_VERSION, idempotencyKey: uid('join') } })).enrolment.enrolmentId;
  for (let i = 1; i <= 3; i += 1) {
    at(+now + DAY);
    const id = uid('chk');
    await db('Checkin').insert({ id, memberId: u, gymId: g, timestamp: now, method: 'gym_scanned', subscriptionType: 'direct_sub', gymTier: 'standard', creditsDeductedTzs: 0, visitConsumed: true, status: 'valid', source: 'member_qr_by_staff', businessDate: R.eatDay(now) });
    at(+now + 60_000); await stamps.syncCheckin(id);
  }
  const rewardId = (await db('LoyaltyReward').where({ enrolmentId: e }).first()).id;
  await red.issueEnrolment(e);
  const cred = (await red.createCredential({ actor: { id: u, role: 'member' }, rewardId })).credential;
  const v = (await red.validate({ actor: { id: staff }, gymId: g, body: { code: cred.code } })).validation;
  const out = await red.confirm({ actor: { id: staff }, gymId: g, body: { validationId: v.id, idempotencyKey: uid('idem') } });
  if (!out.redemption) throw new Error(`could not redeem: ${JSON.stringify(out)}`);
  return { u, rewardId, reference: out.redemption.reference };
}
const sub = (reason, explanation, evidenceRefs = []) => ({ reason, explanation, evidenceRefs, idempotencyKey: uid('k') });

// A: the gym and the member both reported it (one case, two submissions).
const a = await redeemed('Amina Juma Kweka');
at(+now + 5 * 60_000);
const caseA = (await cases.partnerRequest({ actor: { id: staff }, gymId: g, reference: a.reference, body: sub('wrong_member', 'Gave the towel to the wrong Amina at the desk.', ['Desk log page 14']) })).case;
at(+now + 3_600_000);
await cases.memberDispute({ actor: { id: a.u, role: 'member' }, reference: a.reference, body: sub('unrecognised_redemption', 'I was not at the gym that afternoon.') });
// B: a member dispute, waiting.
const b = await redeemed('Juma Said Mrisho');
at(+now + 2 * 3_600_000);
const caseB = (await cases.memberDispute({ actor: { id: b.u, role: 'member' }, reference: b.reference, body: sub('reward_not_received', 'Staff said it was given but I left with nothing.') })).case;
// C: decided (rejected) by the first decider; the member may still appeal.
const cc = await redeemed('Zawadi Ali Nyerere');
at(+now + 3_600_000);
const caseC = (await cases.memberDispute({ actor: { id: cc.u, role: 'member' }, reference: cc.reference, body: sub('incorrect_reward', 'I was given a small towel, not the gym towel.') })).case;
const rowC = await db('LoyaltyRedemptionCase').where({ id: caseC.id }).first();
await cases.decide({ actor: { id: admins.decider, role: 'admin' }, caseId: caseC.id, body: { outcome: 'correction_rejected', reason: 'The gym towel is the small towel in the photo of the reward.', fault: 'none', version: rowC.version, idempotencyKey: uid('dec'), memberMessage: 'The towel you received is the reward described.' } });

await db.destroy();
console.log = real;
console.log(JSON.stringify({ run, gymId: g, staff, admins, cases: { a: { id: caseA.id, reference: a.reference, rewardId: a.rewardId }, b: { id: caseB.id, reference: b.reference }, c: { id: caseC.id, reference: cc.reference } } }));
