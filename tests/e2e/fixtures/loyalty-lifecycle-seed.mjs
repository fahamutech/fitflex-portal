// Seeds synthetic campaigns in every M7-3 / M7-4 lifecycle state for tests/e2e/loyalty-lifecycle.spec.ts, on the isolated e2e
// database only, through fitflex-functions' OWN services (no hand-written campaign rows): create → submit → approve, start by
// the lifecycle job on a moved clock, members join and earn through the enrolment and stamp services, a reward is issued.
// Everyone and everything here is made up. Because the campaign clock is moved forward, a seeded "running" campaign's first
// day can read as tomorrow on screen; that is a fixture artefact, not product behaviour.
// Run by the spec in a child process: node tests/e2e/fixtures/loyalty-lifecycle-seed.mjs → one JSON line on stdout.
// Env: FITFLEX_FUNCTIONS_DIR, FITFLEX_E2E_DATABASE_URL (fitflex_ci_* / fitflex_e2e_* on localhost).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';

const url = new URL(process.env.FITFLEX_E2E_DATABASE_URL);
if (!/^fitflex_(ci|e2e)_[a-z0-9_]+$/.test(url.pathname.slice(1)) || !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('refusing: not an isolated local test database');
Object.assign(process.env, { FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: url.href, DATABASE_URL: url.href, FITFLEX_SKIP_LOYALTY_START_RECORD: '1' });
// Switches for THIS seeding process only (the backend under test keeps its own configuration).
for (const f of ['LOYALTY', 'LOYALTY_CAMPAIGNS', 'LOYALTY_ENROLMENT', 'LOYALTY_STAMPS', 'LOYALTY_RECONCILIATION', 'LOYALTY_ISSUANCE', 'LOYALTY_PLATFORM_MEMBERS', 'LOYALTY_WELCOME_CREDITS']) process.env[f] = 'true';
process.env.LOYALTY_CODE_HMAC_KEYS ||= `seed1:${randomBytes(32).toString('hex')}`;
const dir = process.env.FITFLEX_FUNCTIONS_DIR;
const load = p => import(pathToFileURL(path.join(dir, p)).href);
const real = console.log; console.log = () => {}; // the backend's start-up lines would spoil the JSON answer

const { ensureInit } = await load('functions/index.mjs');
await ensureInit();
const { db } = await load('src/infra/knex-store.mjs');
if ((await db.raw('select current_database() as n')).rows[0].n !== url.pathname.slice(1)) throw new Error('refusing: connected to another database');
const R = await load('src/shared/loyalty-rules.mjs');
const { loyaltyFlags } = await load('src/shared/feature-flags.mjs');
const { gymGate } = await load('src/bootstrap/services.mjs');
const { createLoyaltyCampaignService } = await load('src/services/loyalty-campaign-service.mjs');
const { createLoyaltyLifecycleService } = await load('src/services/loyalty-lifecycle-service.mjs');
const { createLoyaltyEnrolmentService } = await load('src/services/loyalty-enrolment-service.mjs');
const { createLoyaltyStampService } = await load('src/services/loyalty-stamp-service.mjs');
const { createLoyaltyReconcileService } = await load('src/services/loyalty-reconcile-service.mjs');
const { createLoyaltyRedemptionService } = await load('src/services/loyalty-redemption-service.mjs');

const run = randomUUID().slice(0, 6);
const uid = p => `${p}_e2e${run}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
const DAY = 86_400_000; const HOUR = 3_600_000;
const silent = { warn: () => {}, error: () => {}, info: () => {} };
const must = (r, what) => { if (!r || r.error) throw new Error(`seed: ${what} failed: ${JSON.stringify(r)}`); return r; };

if (!(await db('LoyaltyEvent').where({ entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated' }).first())) {
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated', actorId: 'e2e_seed', actorRole: 'admin', reason: 'e2e seed',
    data: JSON.stringify({ synthetic: true }), at: new Date('2024-01-01T00:00:00Z') });
}
async function user(userType, extra = {}) {
  const id = uid(`usr_${userType.slice(0, 3)}`);
  await db('User').insert({ id, userType, displayName: extra.displayName ?? `E2E ${userType} ${id.slice(-3)}`, accountStatus: 'active', updatedAt: new Date(), ...extra });
  return id;
}
async function gym(name, allowedCategories = ['direct', 'platform_pass']) {
  const g = uid('gym');
  await db('Gym').insert({ id: g, name, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
  await db('Gym').where({ id: g }).update({ commercialStatus: 'active', ownershipStatus: 'claimed', listingOrigin: 'admin_partner', commissionRate: 12, perVisitRate: 5000, ratePerDay: 5000, ratePerWeek: 25000, ratePerMonth: 80000 });
  await db('LoyaltyGymEnablement').insert({ gymId: g, enabled: true, stampsEnabled: true, allowedCategories, version: 1, updatedBy: 'e2e_seed', reason: 'e2e gym (synthetic)' });
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'enablement', entityId: g, gymId: g, toState: 'enabled', actorId: 'e2e_seed', actorRole: 'admin',
    data: JSON.stringify({ stampsEnabled: true, allowedCategories }), at: new Date('2024-01-01T00:00:00Z') });
  return g;
}

// The pilot allows one live campaign per gym, so each lifecycle state has its own synthetic gym, all of one owner.
const KEYS = ['active', 'revision', 'revRejected', 'ops', 'suspended', 'closed', 'closedPaused', 'cancelled', 'scheduled', 'pass', 'pending', 'passPending', 'term'];
const G = {};
for (const k of KEYS) G[k] = await gym(`${k} gym (e2e ${run})`);
const gymL = G.active;
const all = Object.values(G);
const gymX = await gym(`Sinza Other Gym (e2e ${run})`);
const owner = await user('gym_operator', { gymIds: all, displayName: 'Asha Owner (e2e)' });
const manager = await user('gym_staff', { gymId: gymL, gymIds: all, aclPermissions: ['checkins', 'loyalty_manage'], displayName: 'Baraka Manager (e2e)' });
const redeemer = await user('gym_staff', { gymId: gymL, gymIds: all, aclPermissions: ['checkins', 'loyalty_redeem'], displayName: 'Chausiku Desk (e2e)' });
const both = await user('gym_staff', { gymId: gymL, gymIds: all, aclPermissions: ['checkins', 'loyalty_redeem', 'loyalty_manage'], displayName: 'Daudi Both (e2e)' });
const plain = await user('gym_staff', { gymId: gymL, gymIds: all, aclPermissions: ['checkins', 'members'], displayName: 'Eliya Staff (e2e)' });
const otherOwner = await user('gym_operator', { gymIds: [gymX], displayName: 'Fatuma Other Owner (e2e)' });
const reviewer = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Rehema Reviewer (e2e)' });
const reviewer2 = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Saidi Second Reviewer (e2e)' });
// M7-4: an administrator connected to the `pending` gym (decides nothing there), one without `loyalty`, and a third reviewer.
const affiliated = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], gymIds: [G.pending], displayName: 'Tumaini Affiliated Reviewer (e2e)' });
const noLoyalty = await user('admin', { portalUser: true, aclPermissions: ['users'], displayName: 'Upendo No Rewards Admin (e2e)' });
const reviewer3 = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Vumilia Third Reviewer (e2e)' });

// One clock for every service; moved forward to start campaigns and record visits.
const startDay = R.eatDay(new Date(Date.now() + DAY));
const T0 = R.eatDayBounds(startDay).start;
let now = new Date();
const clock = () => now;
const svc = createLoyaltyCampaignService({ db, gymGate, flags: loyaltyFlags, now: clock });
const enrol = createLoyaltyEnrolmentService({ db, gymGate, flags: loyaltyFlags, now: clock });
const stamps = createLoyaltyStampService({ db, flags: loyaltyFlags, now: clock, log: silent });
const rec = createLoyaltyReconcileService({ db, stamps, flags: loyaltyFlags, now: clock, log: silent });
const life = createLoyaltyLifecycleService({ db, gymGate, flags: loyaltyFlags, now: clock, reconciler: rec });
const red = createLoyaltyRedemptionService({ db, flags: loyaltyFlags, now: clock, log: silent });
const O = { id: owner, role: 'owner', gymIds: all };
const A1 = { id: reviewer, role: 'admin' };
const bi = (en, sw) => ({ en, sw });

async function approved(key, name, { days = 30, inventoryTotal = 10, stampsRequired = 5, cost = 5000, categories = ['direct'] } = {}) {
  now = new Date();
  const lastDay = R.eatDay(new Date(+T0 + (days - 1) * DAY + 12 * HOUR));
  let c = must(await svc.createDraft({ actor: O, gymId: G[key], body: {
    name: bi(name, `${name} (SW)`), description: bi('A stamp for every visit', 'Muhuri kwa kila ziara'), rewardName: bi('Gym towel', 'Taulo ya gym'),
    rewardDescription: bi('One FitFlex towel', 'Taulo moja ya FitFlex'), terms: bi('One reward per member. Not transferable. No cash value.', 'Zawadi moja kwa kila mwanachama.'),
    stampsRequired, rewardValidityDays: 30, inventoryTotal, estimatedCostTzs: cost, startsAt: startDay, endsAt: lastDay, eligibleCategories: categories, welcomeCredits: 0, passWindowDays: 30, objective: 'attendance',
    ...(categories.includes('platform_pass') ? { passVisitsRequired: 2 } : {}) } }), 'create').campaign;
  c = must(await svc.submit({ actor: O, gymId: G[key], campaignId: c.id, body: { version: c.version } }), 'submit').campaign;
  // D-R101: terms reaching FitFlex Pass visitors need the reviewer's exposure acknowledgement (it sets the reviewed stock ceiling).
  const ack = categories.includes('platform_pass') ? { passExposureAcknowledged: true, passExposureNote: 'e2e: Pass reach reviewed for this stock' } : {};
  c = must(await svc.approve({ actor: A1, campaignId: c.id, body: { version: c.version, ...ack } }), 'approve').campaign;
  return c;
}
const row = id => db('LoyaltyCampaign').where({ id }).first();
async function submitted(key, name, { inventoryTotal = 10, stampsRequired = 5, cost = 5000, categories = ['direct'], welcomeCredits = 0 } = {}) {
  now = new Date();
  const lastDay = R.eatDay(new Date(+T0 + 29 * DAY + 12 * HOUR));
  let c = must(await svc.createDraft({ actor: O, gymId: G[key], body: {
    name: bi(name, `${name} (SW)`), description: bi('Come in and collect stamps', 'Njoo ukusanye mihuri'), rewardName: bi('Free smoothie', 'Smoothie ya bure'),
    rewardDescription: bi('One smoothie at the bar', 'Smoothie moja kwenye baa'), terms: bi('One reward per member. No cash value.', 'Zawadi moja kwa kila mwanachama. Haina thamani ya pesa.'),
    stampsRequired, rewardValidityDays: 30, inventoryTotal, estimatedCostTzs: cost, startsAt: startDay, endsAt: lastDay, eligibleCategories: categories, welcomeCredits, passWindowDays: 30, objective: 'new_customers',
    ...(categories.includes('platform_pass') ? { passVisitsRequired: 2 } : {}) } }), 'create').campaign;
  return must(await svc.submit({ actor: O, gymId: G[key], campaignId: c.id, body: { version: c.version } }), 'submit').campaign;
}
async function member(g = gymL) {
  const u = await user('member');
  await db('Subscription').insert({ id: uid('sub'), memberId: u, type: 'direct_sub', tier: 'standard', status: 'active', startedAt: new Date(+T0 - 5 * DAY), cycleStartedAt: new Date(+T0 - 5 * DAY),
    renewsAt: new Date(+T0 + 90 * DAY), expiresAt: new Date(+T0 + 90 * DAY), homeGymId: g, createdAt: new Date(+T0 - 5 * DAY) });
  return u;
}
async function join(campaignId, u) {
  const termsId = (await db('LoyaltyCampaignTerms').where({ campaignId, status: 'approved' }).first()).id;
  return must(await enrol.enrol({ actor: { id: u, role: 'member' }, campaignId, body: { termsId, acceptTerms: true, consentVersion: R.LOYALTY_CONSENT_VERSION, idempotencyKey: uid('join') } }), 'join').enrolment.enrolmentId;
}
async function stamp(u, at, g = gymL) {
  const id = uid('chk');
  await db('Checkin').insert({ id, memberId: u, gymId: g, timestamp: at, method: 'gym_scanned', subscriptionType: 'direct_sub', gymTier: 'standard', creditsDeductedTzs: 0,
    visitConsumed: true, status: 'valid', statusReason: null, source: 'member_qr_by_staff', businessDate: R.eatDay(at) });
  now = new Date(+at + 60_000);
  await stamps.syncCheckin(id);
}
async function startAll() { now = new Date(+T0 + 60_000); process.env.LOYALTY_LIFECYCLE = 'true'; await life.run(); delete process.env.LOYALTY_LIFECYCLE; }

const C = {};
// running, with members at zero, partial and complete progress (one issued reward)
C.active = (await approved('active', 'Visit 5 times, get a towel', { stampsRequired: 3, inventoryTotal: 10, cost: 6000 })).id;
// running with a revision sent to FitFlex (original vs proposed)
C.revision = (await approved('revision', 'Morning visits', { stampsRequired: 5, inventoryTotal: 20, cost: 4000 })).id;
// running with a revision FitFlex sent back with required changes
C.revRejected = (await approved('revRejected', 'Weekend challenge', { stampsRequired: 4, inventoryTotal: 8, cost: 3000 })).id;
// running, members committed — for pause/resume, inventory increase and closure
C.ops = (await approved('ops', 'Ten visits this month', { stampsRequired: 10, inventoryTotal: 3, cost: 8000 })).id; // 3 members join: all stock committed
C.pass = (await approved('pass', 'Pass visitors club', { stampsRequired: 4, inventoryTotal: 12, cost: 3000, categories: ['direct', 'platform_pass'] })).id;
// running, suspended by FitFlex (partners cannot resume)
C.suspended = (await approved('suspended', 'Evening classes', { stampsRequired: 6, inventoryTotal: 6, cost: 2000 })).id;
// running, enrolment already closed
C.closed = (await approved('closed', 'Holiday stamps', { stampsRequired: 4, inventoryTotal: 6, cost: 2500 })).id;
// D-R131: running, enrolment closed by the gym AND paused by the gym (two things at once, one primary status)
C.closedPaused = (await approved('closedPaused', 'Lunchtime club', { stampsRequired: 4, inventoryTotal: 6, cost: 2500 })).id;
// cancelled before it started (ended view)
C.term = (await approved('term', 'Strong in December', { stampsRequired: 5, inventoryTotal: 10, cost: 7000 })).id; // M7-4 termination
C.cancelled = (await approved('cancelled', 'Old idea', { stampsRequired: 3, inventoryTotal: 5, cost: 1000 })).id;
must(await svc.cancel({ actor: O, gymId: G.cancelled, campaignId: C.cancelled, body: { version: (await row(C.cancelled)).version, reason: 'We changed our plans for this month' } }), 'cancel');
await startAll();
// scheduled (not started), nothing committed → can be cancelled. Created after the start run so it stays scheduled.
C.scheduled = (await approved('scheduled', 'New year starter', { stampsRequired: 3, inventoryTotal: 10, cost: 1000 })).id;

// M7-4: first-time campaigns waiting for FitFlex (direct; and one reaching Pass visitors)
C.pending = (await submitted('pending', 'Bring a friend month', { stampsRequired: 4, inventoryTotal: 15, cost: 4500, welcomeCredits: 1 })).id;
C.passPending = (await submitted('passPending', 'Pass to member', { stampsRequired: 4, inventoryTotal: 9, cost: 3500, categories: ['direct', 'platform_pass'] })).id;

const M = {};
// active: zero, partial, complete
M.zero = await member(); M.partial = await member(); M.done = await member();
now = new Date(+T0 + 2 * HOUR);
const eZero = await join(C.active, M.zero); void eZero;
const ePartial = await join(C.active, M.partial); void ePartial;
const eDone = await join(C.active, M.done);
await stamp(M.partial, new Date(+T0 + 1 * DAY + 9 * HOUR));
for (let d = 1; d <= 3; d += 1) await stamp(M.done, new Date(+T0 + d * DAY + 10 * HOUR));
must(await red.issueEnrolment(eDone), 'issue');
// ops: three members, one with progress
for (let i = 0; i < 3; i += 1) {
  const u = await member(G.ops); now = new Date(+T0 + 3 * HOUR); await join(C.ops, u);
  if (i === 0) await stamp(u, new Date(+T0 + 1 * DAY + 8 * HOUR), G.ops);
}
// term: two members, one with progress (M7-4 termination impact)
for (let i = 0; i < 2; i += 1) {
  const u = await member(G.term); now = new Date(+T0 + 3 * HOUR); await join(C.term, u);
  if (i === 0) await stamp(u, new Date(+T0 + 1 * DAY + 7 * HOUR), G.term);
}
// closed: one member, then the owner closes enrolment
{ const u = await member(G.closed); now = new Date(+T0 + 3 * HOUR); await join(C.closed, u); }
now = new Date(+T0 + 4 * HOUR);
{ const c = await row(C.closed); must(await svc.closeEnrolment({ actor: O, gymId: G.closed, campaignId: C.closed, body: { version: c.version, previewCommitted: c.committedCount, confirm: true, reasonCategory: 'reward_supply_ending', reason: 'The towel supplier stops next month' } }), 'close'); }
// closedPaused: one member; the owner closes enrolment, then pauses
{ const u = await member(G.closedPaused); now = new Date(+T0 + 3 * HOUR); await join(C.closedPaused, u); }
now = new Date(+T0 + 4 * HOUR);
{ const c = await row(C.closedPaused); must(await svc.closeEnrolment({ actor: O, gymId: G.closedPaused, campaignId: C.closedPaused, body: { version: c.version, previewCommitted: c.committedCount, confirm: true, reasonCategory: 'budget_limit', reason: 'This month\'s budget is used up' } }), 'close 2'); }
{ const c = await row(C.closedPaused); must(await svc.pause({ actor: O, gymId: G.closedPaused, campaignId: C.closedPaused, body: { version: c.version, reasonCategory: 'staffing_issue', reason: 'Front desk is short this week' } }), 'pause 2'); }
// suspended: one member, then FitFlex suspends
{ const u = await member(G.suspended); now = new Date(+T0 + 3 * HOUR); await join(C.suspended, u); }
now = new Date(+T0 + 5 * HOUR);
must(await svc.suspend({ actor: A1, campaignId: C.suspended, body: { version: (await row(C.suspended)).version, reason: 'Checking a report about visits', holdKind: 'suspected_fraud' } }), 'suspend');
// revision sent to FitFlex: more stamps, a new reward name, a later end date
{ const u = await member(G.revision); now = new Date(+T0 + 3 * HOUR); await join(C.revision, u); }
now = new Date(+T0 + 6 * HOUR);
{
  const c = await row(C.revision);
  const later = R.eatDay(new Date(+new Date(c.endsAt) + 14 * DAY));
  const r = must(await svc.createRevision({ actor: O, gymId: G.revision, campaignId: C.revision, body: { version: c.version, stampsRequired: 6, rewardName: bi('Gym towel and water bottle', 'Taulo ya gym na chupa ya maji'), endsAt: later } }), 'revision');
  must(await svc.submit({ actor: O, gymId: G.revision, campaignId: C.revision, body: { version: r.campaign.version } }), 'submit revision');
}
// revision sent back with required changes
{
  const c = await row(C.revRejected);
  const r = must(await svc.createRevision({ actor: O, gymId: G.revRejected, campaignId: C.revRejected, body: { version: c.version, stampsRequired: 2 } }), 'revision 2');
  const s = must(await svc.submit({ actor: O, gymId: G.revRejected, campaignId: C.revRejected, body: { version: r.campaign.version } }), 'submit revision 2');
  must(await svc.reject({ actor: A1, campaignId: C.revRejected, body: { version: s.campaign.version, reasonCategory: 'reward_details', reason: 'Two stamps is too few for this reward',
    requiredChanges: [{ field: 'stampsRequired', message: 'Ask for at least 3 visits for a towel' }], internalNote: 'e2e: internal only, never shown to the gym' } }), 'reject revision');
}
now = new Date();

console.log = real;
console.log(JSON.stringify({ run, G, gymL, gymX, owner, manager, redeemer, both, plain, otherOwner, reviewer, reviewer2, reviewer3, affiliated, noLoyalty, C, M }));
await db.destroy();
process.exit(0);
