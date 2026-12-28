// FitFlex Rewards · Part F integrated acceptance — SERVICE-LEVEL SIMULATION (no member screens exist before M7-5).
// Runs the member- and money-side journeys through the backend's OWN services on its own synthetic gyms, on one fake
// clock, against the isolated e2e database (refuses any other). Every result says how it was exercised.
//   node loyalty-acceptance-driver.mjs snapshot          → money-table fingerprint (J30)
//   node loyalty-acceptance-driver.mjs run               → journeys 8–12, 18, 19, 23, 24, 26, 27 (retries), 28 (switches)
//   node loyalty-acceptance-driver.mjs revoke <userId>   → removes `loyalty_manage` from a staff account (J25 setup)
// Env: FITFLEX_FUNCTIONS_DIR (backend checkout), DATABASE_URL (isolated fitflex_e2e_* database).
import { createRequire } from 'node:module';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.env.FITFLEX_FUNCTIONS_DIR;
const url = new URL(process.env.DATABASE_URL || '');
if (!dir || !/^fitflex_e2e_/.test(url.pathname.slice(1))) throw new Error('refusing: needs FITFLEX_FUNCTIONS_DIR and an isolated fitflex_e2e_* DATABASE_URL');
createRequire(path.join(dir, 'package.json'));
const load = rel => import(pathToFileURL(path.join(dir, rel)).href);
const real = console.log; console.log = () => {};

const { ensureInit } = await load('functions/index.mjs');
await ensureInit();
const { db } = await load('src/infra/knex-store.mjs');
if ((await db.raw('select current_database() as n')).rows[0].n !== url.pathname.slice(1)) throw new Error('refusing: connected to another database');
const [cmd, arg] = process.argv.slice(2);
const out = o => { console.log = real; console.log(JSON.stringify(o)); return db.destroy(); };

// J30: every table that holds money, payouts, settlement, invoices or payments — row counts and a content hash.
async function moneySnapshot() {
  const tables = (await db.raw(`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
    and table_name ~* '(payment|payout|settle|invoice|refund|commission|wallet|ledger|statement|azampay|charge|transaction)' and table_name !~* '^loyalty'
    order by 1`)).rows.map(r => r.table_name);
  const snap = {};
  for (const t of tables) {
    const r = (await db.raw(`select count(*)::int as n, coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '') as h from "${t}" x`)).rows[0];
    snap[t] = `${r.n}:${r.h}`;
  }
  return snap;
}
if (cmd === 'snapshot') { await out({ money: await moneySnapshot() }); process.exit(0); }
if (cmd === 'revoke') {
  const u = await db('User').where({ id: arg }).first('aclPermissions');
  await db('User').where({ id: arg }).update({ aclPermissions: (u.aclPermissions || []).filter(p => p !== 'loyalty_manage'), updatedAt: new Date() });
  await out({ revoked: arg }); process.exit(0);
}
if (cmd !== 'run') throw new Error(`unknown command ${cmd}`);

const R = await load('src/shared/loyalty-rules.mjs');
const { loyaltyFlags } = await load('src/shared/feature-flags.mjs');
const { gymGate } = await load('src/bootstrap/services.mjs');
const { createLoyaltyCampaignService } = await load('src/services/loyalty-campaign-service.mjs');
const { createLoyaltyLifecycleService } = await load('src/services/loyalty-lifecycle-service.mjs');
const { createLoyaltyEnrolmentService } = await load('src/services/loyalty-enrolment-service.mjs');
const { createLoyaltyStampService } = await load('src/services/loyalty-stamp-service.mjs');
const { createLoyaltyReconcileService } = await load('src/services/loyalty-reconcile-service.mjs');
const { createLoyaltyRedemptionService } = await load('src/services/loyalty-redemption-service.mjs');

const FLAGS = ['LOYALTY', 'LOYALTY_CAMPAIGNS', 'LOYALTY_ENROLMENT', 'LOYALTY_STAMPS', 'LOYALTY_RECONCILIATION', 'LOYALTY_PLATFORM_MEMBERS', 'LOYALTY_WELCOME_CREDITS', 'LOYALTY_ISSUANCE', 'LOYALTY_REDEEM'];
for (const f of FLAGS) process.env[f] = 'true';
const env = { ...process.env, LOYALTY_CODE_HMAC_KEYS: `acc:${randomBytes(32).toString('hex')}` }; // synthetic, this process only

const run = randomUUID().slice(0, 6);
const uid = p => `${p}_acc${run}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
const DAY = 86_400_000; const HOUR = 3_600_000;
const silent = { warn: () => {}, error: () => {}, info: () => {} };
const bi = (en, sw) => ({ en, sw });
const results = [];
const J = (n, title, how, ok, detail) => results.push({ journey: n, title, how, ok: Boolean(ok), detail });
const must = (r, what) => { if (!r || r.error) throw new Error(`driver: ${what} failed: ${JSON.stringify(r)}`); return r; };

async function user(userType, extra = {}) {
  const id = uid(`usr_${userType.slice(0, 3)}`);
  await db('User').insert({ id, userType, displayName: extra.displayName ?? `ACC ${userType}`, accountStatus: 'active', updatedAt: new Date(), ...extra });
  return id;
}
async function gym(name) {
  const g = uid('gym');
  await db('Gym').insert({ id: g, name, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
  await db('Gym').where({ id: g }).update({ commercialStatus: 'active', ownershipStatus: 'claimed', listingOrigin: 'admin_partner', commissionRate: 12, perVisitRate: 5000, ratePerDay: 5000, ratePerWeek: 25000, ratePerMonth: 80000 });
  await db('LoyaltyGymEnablement').insert({ gymId: g, enabled: true, stampsEnabled: true, allowedCategories: ['direct', 'platform_pass'], version: 1, updatedBy: 'acc_driver', reason: 'acceptance (synthetic)' });
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'enablement', entityId: g, gymId: g, toState: 'enabled', actorId: 'acc_driver', actorRole: 'admin',
    data: JSON.stringify({ stampsEnabled: true, allowedCategories: ['direct', 'platform_pass'] }), at: new Date('2024-01-01T00:00:00Z') });
  return g;
}
if (!(await db('LoyaltyEvent').where({ entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated' }).first())) {
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated', actorId: 'acc_driver', actorRole: 'admin',
    reason: 'acceptance', data: JSON.stringify({ synthetic: true }), at: new Date('2024-01-01T00:00:00Z') });
}

const moneyBefore = await moneySnapshot();
const startDay = R.eatDay(new Date(Date.now() + 2 * DAY));
const T0 = R.eatDayBounds(startDay).start;
let now = new Date();
const clock = () => now;
const svc = createLoyaltyCampaignService({ db, gymGate, flags: loyaltyFlags, now: clock });
const enrol = createLoyaltyEnrolmentService({ db, gymGate, flags: loyaltyFlags, now: clock });
const stamps = createLoyaltyStampService({ db, flags: loyaltyFlags, now: clock, log: silent });
const rec = createLoyaltyReconcileService({ db, stamps, flags: loyaltyFlags, now: clock, log: silent });
const life = createLoyaltyLifecycleService({ db, gymGate, flags: loyaltyFlags, now: clock, reconciler: rec });
const red = createLoyaltyRedemptionService({ db, flags: loyaltyFlags, now: clock, log: silent, env });

const gA = await gym(`Acceptance gym A (acc ${run})`);
const gB = await gym(`Acceptance gym B (acc ${run})`);
const owner = await user('gym_operator', { gymIds: [gA, gB], displayName: 'Asha Owner (acc)' });
const manager = await user('gym_staff', { gymId: gA, gymIds: [gA, gB], aclPermissions: ['checkins', 'loyalty_manage'], displayName: 'Baraka Manager (acc)' });
const desk = await user('gym_staff', { gymId: gA, gymIds: [gA, gB], aclPermissions: ['checkins', 'loyalty_redeem'], displayName: 'Chausiku Desk (acc)' });
const rev1 = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Reviewer (acc)' });
const rev2 = await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Second reviewer (acc)' });
const O = { id: owner, role: 'owner', gymIds: [gA, gB] };
const MGR = { id: manager, role: 'gym_staff', gymIds: [gA, gB] };
const A1 = { id: rev1, role: 'admin' }; const A2 = { id: rev2, role: 'admin' };
const row = id => db('LoyaltyCampaign').where({ id }).first();
const termsOf = async id => (await db('LoyaltyCampaignTerms').where({ campaignId: id, status: 'approved' }).first());

async function checkin(u, g, at, subscriptionType = 'direct_sub') {
  const id = uid('chk');
  await db('Checkin').insert({ id, memberId: u, gymId: g, timestamp: at, method: 'gym_scanned', subscriptionType, gymTier: 'standard', creditsDeductedTzs: 0,
    visitConsumed: true, status: 'valid', statusReason: null, source: 'member_qr_by_staff', businessDate: R.eatDay(at) });
  return id;
}
async function stamp(u, g, at) { const id = await checkin(u, g, at); now = new Date(+at + 60_000); await stamps.syncCheckin(id); return id; }
async function directMember(g) {
  const u = await user('member');
  await db('Subscription').insert({ id: uid('sub'), memberId: u, type: 'direct_sub', tier: 'standard', status: 'active', startedAt: new Date(+T0 - 40 * DAY), cycleStartedAt: new Date(+T0 - 40 * DAY),
    renewsAt: new Date(+T0 + 90 * DAY), expiresAt: new Date(+T0 + 90 * DAY), homeGymId: g, createdAt: new Date(+T0 - 40 * DAY) });
  return u;
}
async function join(campaignId, u, key = uid('join')) {
  const termsId = (await termsOf(campaignId)).id;
  return enrol.enrol({ actor: { id: u, role: 'member' }, campaignId, body: { termsId, acceptTerms: true, consentVersion: R.LOYALTY_CONSENT_VERSION, idempotencyKey: key } });
}
const card = async eId => db('LoyaltyEnrolment').where({ id: eId }).first();
const stampCount = async eId => Number((await db('LoyaltyStampEntry').where({ enrolmentId: eId }).sum({ n: 'delta' }))[0].n || 0);
const stampsFor = async chk => Number((await db('LoyaltyStampEntry').where({ checkinId: chk }).sum({ n: 'delta' }))[0].n || 0);

// ── J8: approval by an eligible reviewer → the lifecycle job starts it on its first day
now = new Date();
let c = must(await svc.createDraft({ actor: MGR, gymId: gA, body: {
  name: bi('Acceptance loyalty card', 'Kadi ya uaminifu ya majaribio'), description: bi('A stamp for every visit', 'Muhuri kwa kila ziara'),
  rewardName: bi('Free smoothie', 'Smoothie ya bure'), rewardDescription: bi('One smoothie', 'Smoothie moja'), terms: bi('One reward per member. No cash value.', 'Zawadi moja kwa kila mwanachama.'),
  stampsRequired: 4, rewardValidityDays: 30, inventoryTotal: 6, estimatedCostTzs: 4000, startsAt: startDay, endsAt: R.eatDay(new Date(+T0 + 40 * DAY)),
  eligibleCategories: ['direct', 'platform_pass'], passVisitsRequired: 2, passWindowDays: 30, welcomeCredits: 2, objective: 'pass_conversion' } }), 'draft').campaign;
c = must(await svc.submit({ actor: O, gymId: gA, campaignId: c.id, body: { version: c.version } }), 'submit').campaign;
c = must(await svc.approve({ actor: A1, campaignId: c.id, body: { version: c.version, passExposureAcknowledged: true, passExposureNote: 'acceptance: Pass reach reviewed' } }), 'approve').campaign;
const CA = c.id;
const statusBefore = (await row(CA)).status;
now = new Date(+T0 + 60_000); process.env.LOYALTY_LIFECYCLE = 'true'; await life.run(); delete process.env.LOYALTY_LIFECYCLE;
const statusAfter = (await row(CA)).status;
J(8, 'Campaign becomes eligible for activation and starts on its first day', 'service (lifecycle job on a fake clock)', statusBefore === 'scheduled' && statusAfter === 'active', { statusBefore, statusAfter });

// ── J9: direct member joins
const mDirect = await directMember(gA);
now = new Date(+T0 + 2 * HOUR);
const elD = await enrol.eligibility({ userId: mDirect, campaignId: CA });
const jD = await join(CA, mDirect);
J(9, 'Member joins through direct membership', 'service (member enrolment)', jD.enrolment && !jD.error, { eligible: elD?.eligibility?.eligible ?? elD?.eligible, joinedVia: jD.enrolment?.joinedVia });

// ── J10: Pass visitor joins through historical Pass attendance (2 Pass visits in 30 days, no direct membership)
const mPass = await user('member');
await checkin(mPass, gA, new Date(+T0 - 10 * DAY), 'platform_pass');
await checkin(mPass, gA, new Date(+T0 - 5 * DAY), 'platform_pass');
const mNoPass = await user('member');
await checkin(mNoPass, gA, new Date(+T0 - 5 * DAY), 'platform_pass'); // only one: not enough
now = new Date(+T0 + 3 * HOUR);
const jP = await join(CA, mPass);
const jNP = await join(CA, mNoPass);
J(10, 'Member joins through historical FitFlex Pass attendance; one visit is not enough', 'service (member enrolment)',
  jP.enrolment && jNP.error, { passVisitor: jP.enrolment?.joinedVia ?? jP.error, oneVisitOnly: jNP.error });

// ── J11: welcome credits — two visits after the start, before joining, credited (cap 2, never completes a card)
const mWelcome = await directMember(gA);
await checkin(mWelcome, gA, new Date(+T0 + 1 * DAY + 9 * HOUR));
await checkin(mWelcome, gA, new Date(+T0 + 2 * DAY + 9 * HOUR));
await checkin(mWelcome, gA, new Date(+T0 + 3 * DAY + 9 * HOUR));
now = new Date(+T0 + 3 * DAY + 12 * HOUR);
const jW = must(await join(CA, mWelcome), 'welcome join');
const wStamps = await stampCount(jW.enrolment.enrolmentId);
J(11, 'Welcome credits applied correctly (capped at the approved 2, one below the target)', 'service (member enrolment)', wStamps === 2, { stampsAtJoin: wStamps, target: 4 });

// ── J12: a revision protects existing members (they keep 4); new joiners after approval get the revised 5
const eD = jD.enrolment.enrolmentId;
let cur = await row(CA);
const rv = must(await svc.createRevision({ actor: O, gymId: gA, campaignId: CA, body: { version: cur.version, stampsRequired: 5 } }), 'revision');
const rs = must(await svc.submit({ actor: O, gymId: gA, campaignId: CA, body: { version: rv.campaign.version } }), 'submit revision');
must(await svc.approve({ actor: A2, campaignId: CA, body: { version: rs.campaign.version, passExposureAcknowledged: true, passExposureNote: 'acceptance: revision reviewed' } }), 'approve revision');
const termsD = await db('LoyaltyCampaignTerms').where({ id: (await card(eD)).termsId }).first();
const mLate = await directMember(gA);
now = new Date(+T0 + 4 * DAY);
const jL = must(await join(CA, mLate), 'late join');
const termsL = await db('LoyaltyCampaignTerms').where({ id: (await card(jL.enrolment.enrolmentId)).termsId }).first();
J(12, 'Campaign revision protects existing members', 'service (owner revision + reviewer approval + enrolment)', termsD.stampsRequired === 4 && termsL.stampsRequired === 5,
  { existingMemberTarget: termsD.stampsRequired, newMemberTarget: termsL.stampsRequired });

// ── J27 (part): duplicate retry of the same join is answered once
const mRetry = await directMember(gA);
now = new Date(+T0 + 4 * DAY + HOUR);
const key = uid('join');
const r1 = await join(CA, mRetry, key); const r2 = await join(CA, mRetry, key);
const rows = Number((await db('LoyaltyEnrolment').where({ campaignId: CA, userId: mRetry }).count({ n: '*' }))[0].n);
J(27, 'Duplicate retry of a member join creates one enrolment (idempotency key)', 'service (member enrolment)', rows === 1 && r1.enrolment?.enrolmentId === r2.enrolment?.enrolmentId, { enrolments: rows });

// ── J18: controlled closure; an existing member still completes their card afterwards
cur = await row(CA);
must(await svc.closeEnrolment({ actor: O, gymId: gA, campaignId: CA, body: { version: cur.version, previewCommitted: cur.committedCount, confirm: true,
  reasonCategory: 'campaign_objective_achieved', reason: 'Enough members joined' } }), 'close');
for (let d = 5; d <= 8; d += 1) await stamp(mDirect, gA, new Date(+T0 + d * DAY + 10 * HOUR));
const doneCard = await card(eD);
const issued = await red.issueEnrolment(eD);
const reward = await db('LoyaltyReward').where({ enrolmentId: eD }).first();
J(18, 'Existing member completes their card after enrolment closed', 'service (stamps from check-ins + issuance)', Boolean(reward?.issuedAt), { cardStatus: doneCard.status, stamps: await stampCount(eD), issued: issued.issued ?? Boolean(reward?.issuedAt) });

// ── J19: new enrolment and rejoining are refused after closure
const mNew = await directMember(gA);
now = new Date(+T0 + 9 * DAY);
const jNew = await join(CA, mNew);
const wd = await enrol.withdraw({ actor: { id: mLate, role: 'member' }, campaignId: CA, body: { acknowledged: true } });
const jRe = await join(CA, mLate);
J(19, 'New enrolment and rejoining are refused after closure', 'service (member enrolment)', jNew.error && jRe.error, { newMember: jNew.error, rejoinAfterWithdraw: jRe.error, withdraw: wd.error ?? 'ok' });

// ── J24: redemption after controlled closure (member code → desk staff validates → confirms)
const cred = must(await red.createCredential({ actor: { id: mDirect, role: 'member' }, rewardId: reward.id }), 'code').credential;
const v = await red.validate({ actor: { id: desk }, gymId: gA, body: { code: cred.code } });
const k = uid('idem');
const cf1 = await red.confirm({ actor: { id: desk }, gymId: gA, body: { validationId: v.validation?.id, idempotencyKey: k } });
const cf2 = await red.confirm({ actor: { id: desk }, gymId: gA, body: { validationId: v.validation?.id, idempotencyKey: k } }); // retried
const redeemed = await db('LoyaltyReward').where({ id: reward.id }).first();
J(24, 'Redemption after controlled closure (and a retried confirmation counts once)', 'service (member code + desk validate/confirm)', redeemed.status === 'redeemed' && !cf1.error && !cf2.error,
  { rewardStatus: redeemed.status, confirmRetry: cf2.error ?? 'same answer' });

// ── J23: previously earned rewards survive an independent termination (second campaign, gym B)
now = new Date();
let c2 = must(await svc.createDraft({ actor: O, gymId: gB, body: {
  name: bi('Acceptance B', 'Majaribio B'), description: bi('Visits', 'Ziara'), rewardName: bi('Towel', 'Taulo'), rewardDescription: bi('One towel', 'Taulo moja'),
  terms: bi('One reward per member.', 'Zawadi moja kwa kila mwanachama.'), stampsRequired: 2, rewardValidityDays: 30, inventoryTotal: 5, estimatedCostTzs: 3000,
  startsAt: startDay, endsAt: R.eatDay(new Date(+T0 + 40 * DAY)), eligibleCategories: ['direct'], welcomeCredits: 0, passWindowDays: 30, objective: 'attendance' } }), 'draft B').campaign;
c2 = must(await svc.submit({ actor: O, gymId: gB, campaignId: c2.id, body: { version: c2.version } }), 'submit B').campaign;
c2 = must(await svc.approve({ actor: A1, campaignId: c2.id, body: { version: c2.version } }), 'approve B').campaign;
now = new Date(+T0 + 60_000); process.env.LOYALTY_LIFECYCLE = 'true'; await life.run(); delete process.env.LOYALTY_LIFECYCLE;
const mEarned = await directMember(gB); const mPartial = await directMember(gB);
now = new Date(+T0 + 2 * HOUR);
const eE = must(await join(c2.id, mEarned), 'join B1').enrolment.enrolmentId;
must(await join(c2.id, mPartial), 'join B2');
await stamp(mEarned, gB, new Date(+T0 + 1 * DAY + 9 * HOUR)); await stamp(mEarned, gB, new Date(+T0 + 2 * DAY + 9 * HOUR));
await stamp(mPartial, gB, new Date(+T0 + 2 * DAY + 10 * HOUR));
await red.issueEnrolment(eE);
const earnedReward = await db('LoyaltyReward').where({ enrolmentId: eE }).first();
now = new Date(+T0 + 3 * DAY);
const v2 = (await row(c2.id)).version;
const prop = must(await svc.proposeTermination({ actor: A1, campaignId: c2.id, body: { version: v2, reasonCategory: 'partner_breach', reason: 'Rewards refused', explanation: 'Acceptance: the gym refused rewards at the desk twice.' } }), 'propose');
const tv = must(await svc.terminationDetail({ actor: A1, campaignId: c2.id }), 'view').termination.current;
const self = await svc.approveTermination({ actor: A1, campaignId: c2.id, body: { version: (await row(c2.id)).version, terminationId: tv.id, impactFingerprint: tv.impactFingerprint } });
const ok2 = await svc.approveTermination({ actor: A2, campaignId: c2.id, body: { version: (await row(c2.id)).version, terminationId: tv.id, impactFingerprint: tv.impactFingerprint } });
const after = await db('LoyaltyReward').where({ id: earnedReward.id }).first();
const cred2 = await red.createCredential({ actor: { id: mEarned, role: 'member' }, rewardId: earnedReward.id });
now = new Date(+T0 + 4 * DAY);
const lateStamp = await stamp(mPartial, gB, new Date(+T0 + 4 * DAY + 9 * HOUR));
const lateCount = await stampsFor(lateStamp);
J(21, 'Independent termination approval (the proposer is refused; a second administrator ends it)', 'service (admin termination)', self.error === 'second_approver_required' && !ok2.error && Boolean(prop),
  { proposerApproves: self.error, secondApprover: ok2.error ?? 'ended', terminated: Boolean((await row(c2.id)).terminatedAt) });
J(23, 'Previously earned reward protection after termination; a visit after the end earns nothing', 'service (rewards + stamps after termination)',
  after.status === earnedReward.status && Boolean(cred2.credential) && lateCount === 0, { rewardBefore: earnedReward.status, rewardAfter: after.status, codeAfterTermination: cred2.error ?? 'issued', stampsForLateVisit: lateCount });

// ── J26: notice recipients are independent (owner reading does not mark it read for the manager; owner-only notices stay owner-only)
const nO = must(await svc.notices({ actor: O, gymId: gA }), 'owner notices').notices;
const nM = must(await svc.notices({ actor: MGR, gymId: gA }), 'manager notices').notices;
const shared = nO.items.find(n => nM.items.some(m => m.id === n.id && !m.read) && !n.read);
if (shared) must(await svc.readNotice({ actor: O, gymId: gA, noticeId: shared.id }), 'owner reads');
const nM2 = must(await svc.notices({ actor: MGR, gymId: gA }), 'manager notices again').notices;
const ownerOnly = nO.items.filter(n => !nM.items.some(m => m.id === n.id)).length;
J(26, 'Notice recipient independence', 'service (campaign notices)', Boolean(shared) && nM2.items.find(n => n.id === shared.id)?.read === false,
  { sharedNotice: shared?.kind ?? null, managerStillUnreadAfterOwnerRead: nM2.items.find(n => n.id === shared?.id)?.read === false, ownerOnlyNotices: ownerOnly });

// ── J28: disabled switches — the REAL routes, mounted in this process, answer 404 feature_disabled when switched off;
//    with stamping off a visit earns nothing. Switches are read per request, so they are restored straight after.
{
  const req = createRequire(path.join(dir, 'package.json'));
  const express = req('express');
  const { mountGuards, mountHttpRoutes } = await load('node_modules/bfast-function/src/controllers/index.mjs');
  const { sign } = await load('src/auth/jwt.mjs');
  const fs = await import('node:fs');
  const functions = {};
  for (const file of fs.readdirSync(path.join(dir, 'functions')).filter(f => f.endsWith('.mjs') && f !== 'index.mjs').sort()) {
    const mod = await import(pathToFileURL(path.join(dir, 'functions', file)).href);
    for (const [name, d] of Object.entries(mod)) if (d && typeof d === 'object' && (d.onRequest || d.onGuard)) functions[name] = d;
  }
  const app = express(); app.use(express.json());
  mountGuards(Object.keys(functions).filter(k => functions[k].onGuard), functions, app);
  mountHttpRoutes(Object.keys(functions).filter(k => functions[k].onRequest), functions, app);
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, claims, body) => {
    const r = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${sign(claims)}` }, body: body ? JSON.stringify(body) : undefined });
    return `${r.status} ${(await r.json().catch(() => ({}))).error ?? ''}`.trim();
  };
  const ownerClaims = { sub: owner, userType: 'gym_operator', gymIds: [gA, gB] };
  const adminClaims = { sub: rev1, userType: 'admin', portalUser: true, aclPermissions: ['loyalty'] };
  const memberClaims = { sub: await directMember(gA), userType: 'member' };
  const saved = Object.fromEntries(FLAGS.map(f => [f, process.env[f]]));
  const on = { owner: await call('GET', `/owner/loyalty/gyms/${gA}/campaigns`, ownerClaims), admin: await call('GET', '/admin/loyalty/campaigns?queue=true', adminClaims) };
  delete process.env.LOYALTY_CAMPAIGNS;
  const campaignsOff = { owner: await call('GET', `/owner/loyalty/gyms/${gA}/campaigns`, ownerClaims), admin: await call('GET', '/admin/loyalty/campaigns?queue=true', adminClaims) };
  process.env.LOYALTY_CAMPAIGNS = 'true'; delete process.env.LOYALTY_ENROLMENT;
  const enrolmentOff = await call('GET', '/me/loyalty/campaigns', memberClaims);
  process.env.LOYALTY_ENROLMENT = 'true'; delete process.env.LOYALTY;
  const masterOff = await call('GET', '/me/loyalty/cards', memberClaims);
  process.env.LOYALTY = 'true'; delete process.env.LOYALTY_STAMPS;
  const offChk = await checkin(mPartial, gB, new Date(+T0 + 5 * DAY + 9 * HOUR));
  await stamps.syncCheckin(offChk);
  const offStamps = await stampsFor(offChk);
  for (const [f, val] of Object.entries(saved)) process.env[f] = val;
  server.close();
  const off = x => /^404 feature_disabled$/.test(x);
  J(28, 'Disabled switches: campaigns, enrolment and the master switch each close their routes; stamping off earns nothing', 'HTTP (real routes, in-process) + service',
    on.owner.startsWith('200') && on.admin.startsWith('200') && off(campaignsOff.owner) && off(campaignsOff.admin) && off(enrolmentOff) && off(masterOff) && offStamps === 0,
    { switchesOn: on, campaignsOff, enrolmentOff, masterOff, stampsOffStamps: offStamps });
}

// ── J30: financial isolation — nothing in any money table changed during all of the above
const moneyAfter = await moneySnapshot();
const changed = Object.keys({ ...moneyBefore, ...moneyAfter }).filter(t => moneyBefore[t] !== moneyAfter[t]);
J(30, 'Campaign financial isolation (no payment, payout, settlement, invoice, refund or commission row changed)', 'service + database fingerprint', changed.length === 0,
  { tablesChecked: Object.keys(moneyAfter).length, changed });

await out({ run, gyms: { gA, gB }, campaigns: { CA, CB: c2.id }, results });
process.exit(0);
