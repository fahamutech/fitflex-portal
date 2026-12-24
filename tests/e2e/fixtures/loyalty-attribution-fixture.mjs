// D-R120 fixture for tests/e2e/loyalty-reviewer-attribution.spec.ts, on the isolated e2e database only.
//   node loyalty-attribution-fixture.mjs seed                → { gym, owner, reviewerA, reviewerB }
//   node loyalty-attribution-fixture.mjs activate <campaign>  → runs the lifecycle job on a clock moved to the first day; one member joins (service)
// Everything else in the journey goes through the real portal screens against the real backend.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const url = new URL(process.env.FITFLEX_E2E_DATABASE_URL);
if (!/^fitflex_(ci|e2e)_[a-z0-9_]+$/.test(url.pathname.slice(1)) || !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('refusing: not an isolated local test database');
Object.assign(process.env, { FITFLEX_USE_CI_DB: '1', DATABASE_URL_CI: url.href, DATABASE_URL: url.href, FITFLEX_SKIP_LOYALTY_START_RECORD: '1' });
for (const f of ['LOYALTY', 'LOYALTY_CAMPAIGNS', 'LOYALTY_ENROLMENT', 'LOYALTY_STAMPS']) process.env[f] = 'true';
const dir = process.env.FITFLEX_FUNCTIONS_DIR;
const load = p => import(pathToFileURL(path.join(dir, p)).href);
const real = console.log; console.log = () => {};

const { ensureInit } = await load('functions/index.mjs');
await ensureInit();
const { db } = await load('src/infra/knex-store.mjs');
if ((await db.raw('select current_database() as n')).rows[0].n !== url.pathname.slice(1)) throw new Error('refusing: connected to another database');
const R = await load('src/shared/loyalty-rules.mjs');
const run = randomUUID().slice(0, 6);
const uid = p => `${p}_att${run}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
const [mode, campaignId] = process.argv.slice(2);
let out;

if (mode === 'seed') {
  if (!(await db('LoyaltyEvent').where({ entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated' }).first())) {
    await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'availability', entityId: R.PROGRAMME_ACTIVATION_ID, toState: 'activated', actorId: 'att_seed', actorRole: 'admin', reason: 'e2e seed',
      data: JSON.stringify({ synthetic: true }), at: new Date('2024-01-01T00:00:00Z') });
  }
  const user = async (userType, extra) => { const id = uid(`usr_${userType.slice(0, 3)}`); await db('User').insert({ id, userType, accountStatus: 'active', updatedAt: new Date(), ...extra }); return id; };
  const gym = uid('gym');
  await db('Gym').insert({ id: gym, name: `Attribution Gym (e2e ${run})`, tier: 'standard', location: 'Dar es Salaam', updatedAt: new Date() });
  await db('Gym').where({ id: gym }).update({ commercialStatus: 'active', ownershipStatus: 'claimed', listingOrigin: 'admin_partner', commissionRate: 12, perVisitRate: 5000, ratePerDay: 5000, ratePerWeek: 25000, ratePerMonth: 80000 });
  await db('LoyaltyGymEnablement').insert({ gymId: gym, enabled: true, stampsEnabled: true, allowedCategories: ['direct'], version: 1, updatedBy: 'att_seed', reason: 'e2e gym (synthetic)' });
  await db('LoyaltyEvent').insert({ id: uid('lev'), entityType: 'enablement', entityId: gym, gymId: gym, toState: 'enabled', actorId: 'att_seed', actorRole: 'admin',
    data: JSON.stringify({ stampsEnabled: true, allowedCategories: ['direct'] }), at: new Date('2024-01-01T00:00:00Z') });
  out = { gym,
    owner: await user('gym_operator', { gymIds: [gym], displayName: 'Neema Owner (e2e)' }),
    reviewerA: await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Reviewer A (e2e)' }),
    reviewerB: await user('admin', { portalUser: true, aclPermissions: ['loyalty'], displayName: 'Reviewer B (e2e)' }) };
} else if (mode === 'activate') {
  const { loyaltyFlags } = await load('src/shared/feature-flags.mjs');
  const { gymGate } = await load('src/bootstrap/services.mjs');
  const { createLoyaltyLifecycleService } = await load('src/services/loyalty-lifecycle-service.mjs');
  const c = await db('LoyaltyCampaign').where({ id: campaignId }).first();
  if (!c) throw new Error('no such campaign');
  const at = new Date(+new Date(c.startsAt) + 60_000);
  process.env.LOYALTY_LIFECYCLE = 'true';
  await createLoyaltyLifecycleService({ db, gymGate, flags: loyaltyFlags, now: () => at }).run();
  // One synthetic direct member joins through the enrolment service, so there is a member to protect: a campaign nobody
  // has joined cannot be ended early (the admin screen says "cancel it instead").
  const { createLoyaltyEnrolmentService } = await load('src/services/loyalty-enrolment-service.mjs');
  const member = uid('usr_mem'); const DAY = 86_400_000;
  await db('User').insert({ id: member, userType: 'member', accountStatus: 'active', updatedAt: new Date(), displayName: 'Member (e2e)' });
  await db('Subscription').insert({ id: uid('sub'), memberId: member, type: 'direct_sub', tier: 'standard', status: 'active', startedAt: new Date(+at - 5 * DAY), cycleStartedAt: new Date(+at - 5 * DAY),
    renewsAt: new Date(+at + 90 * DAY), expiresAt: new Date(+at + 90 * DAY), homeGymId: c.gymId, createdAt: new Date(+at - 5 * DAY) });
  const termsId = (await db('LoyaltyCampaignTerms').where({ campaignId, status: 'approved' }).first()).id;
  const joined = await createLoyaltyEnrolmentService({ db, gymGate, flags: loyaltyFlags, now: () => at })
    .enrol({ actor: { id: member, role: 'member' }, campaignId, body: { termsId, acceptTerms: true, consentVersion: R.LOYALTY_CONSENT_VERSION, idempotencyKey: uid('join') } });
  if (!joined.enrolment) throw new Error(`member could not join: ${JSON.stringify(joined)}`);
  const after = await db('LoyaltyCampaign').where({ id: campaignId }).first();
  out = { status: after.status, committed: after.committedCount };
} else throw new Error('mode: seed | activate <campaignId>');

console.log = real;
console.log(JSON.stringify(out));
await db.destroy();
process.exit(0);
