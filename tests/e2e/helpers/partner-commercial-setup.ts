// Global setup for the Commercial Management Centre run with the flag on (playwright.partner-commercial.config.ts).
// Puts a handful of TEST accounts into the isolated e2e database and writes their sessions to a file the spec reads.
// It uses the backend checkout's own knex and jsonwebtoken, so the portal needs no database dependency.
// Local test database only: the config has already refused anything else.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export default async function setup() {
  if ((process.env.PARTNER_COMMERCIAL_FLAG ?? 'true') !== 'true') return;
  const functionsDir = process.env.FITFLEX_FUNCTIONS_DIR!;
  const url = process.env.FITFLEX_E2E_DATABASE_URL!;
  const secret = process.env.PC_JWT_SECRET!;
  const need = createRequire(path.join(functionsDir, 'package.json'));
  const knex = need('knex');
  const jwt = need('jsonwebtoken');
  const db = knex({ client: 'pg', connection: url });
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  try {
    // A database that has been used before (local runs): start the commercial tables clean. The delete of history rows
    // is allowed only on fitflex_ci_* databases; a fresh CI database has nothing to clear.
    if (/^fitflex_ci(_[A-Za-z0-9]+)*$/.test(name)) {
      await db.transaction(async (trx: { raw: (sql: string) => Promise<unknown> }) => {
        await trx.raw("SET LOCAL fitflex.audit_test_bypass = 'on'");
        for (const sql of [
          'DELETE FROM "PartnerShadowObservation"', 'DELETE FROM "PartnerShadowDaily"', 'DELETE FROM "PartnerEnforcementRule"', 'DELETE FROM "PartnerCommercialDate"',
          'DELETE FROM "PartnerSubscriptionEvent"', 'DELETE FROM "PartnerCommercialRequest"', 'DELETE FROM "PartnerGymBillingOwner"',
          'DELETE FROM "PartnerCommercialArrangement"', 'DELETE FROM "PartnerEntitlementOverride"', 'DELETE FROM "PartnerCohortMember"',
          'DELETE FROM "PartnerSubscription"', 'DELETE FROM "PartnerCohort"', 'DELETE FROM "PartnerBillingAccount"',
          `DELETE FROM "PartnerPlanVersion" WHERE "planId" NOT LIKE 'pplan_%_free' AND "planId" NOT LIKE 'pplan_%_sim_%'`, `DELETE FROM "PartnerPlan" WHERE id NOT LIKE 'pplan_%_free' AND id NOT LIKE 'pplan_%_sim_%'`,
          `DELETE FROM "PartnerFeature" WHERE "createdBy" <> 'migration'`,
        ]) await trx.raw(sql);
      });
    }
    const now = new Date();
    for (const [id, gymName] of [['uat_gym_arena', 'Arena Fitness (test)'], ['uat_gym_coast', 'Coast Gym (test)'], ['uat_gym_shared', 'Shared Studio (test)']]) {
      await db('Gym').insert({ id, name: gymName, tier: 'standard', location: 'Dar es Salaam', updatedAt: now }).onConflict('id').ignore();
    }
    const u = (id: string, userType: string, displayName: string, extra: Record<string, unknown> = {}) => ({ id, userType, displayName, email: `${id}@example.test`, accountStatus: 'active', updatedAt: now, ...extra });
    const admins = [
      u('uat_maker', 'admin', 'Maker Admin (test)', { portalUser: true, aclPermissions: ['partner_commercial', 'users'] }),
      u('uat_checker', 'admin', 'Checker Admin (test)', { portalUser: true, aclPermissions: ['partner_commercial_approve', 'audit'] }),
      u('uat_reader', 'admin', 'Read-only Admin (test)', { portalUser: true, aclPermissions: ['partner_plans'] }),
      u('uat_super', 'admin', 'Super Admin (test)'),
    ];
    const partners = [
      u('uat_owner_a', 'gym_operator', 'Asha Owner (test)', { gymIds: ['uat_gym_arena', 'uat_gym_shared'], createdAt: new Date('2026-08-01T00:00:00Z') }),
      u('uat_owner_b', 'gym_operator', 'Baraka Owner (test)', { gymIds: ['uat_gym_coast', 'uat_gym_shared'], createdAt: new Date('2026-09-15T00:00:00Z') }),
      u('uat_trainer_1', 'trainer', 'Neema Trainer (test)', { createdAt: new Date('2026-09-01T00:00:00Z') }),
      u('uat_vendor_1', 'vendor', 'Kilimanjaro Gear (test)', { approvalStatus: 'approved' }),
    ];
    for (const row of [...admins, ...partners]) await db('User').insert(row).onConflict('id').ignore();
    const sessions: Record<string, unknown> = {};
    for (const a of admins) {
      const acl = (a as { aclPermissions?: string[] }).aclPermissions;
      const claims = { sub: a.id, userType: 'admin', ...(acl ? { portalUser: true, aclPermissions: acl } : {}) };
      sessions[a.id] = { token: jwt.sign(claims, secret, { expiresIn: '2h', issuer: 'fitflex' }), user: { id: a.id, userType: 'admin', email: a.email, displayName: a.displayName, ...(acl ? { portalUser: true, aclPermissions: acl } : {}) } };
    }
    // Partner sessions, used only to make a few real requests so there is something for the shadow reports to show.
    for (const pt of partners) sessions[pt.id] = { token: jwt.sign({ sub: pt.id, userType: pt.userType }, secret, { expiresIn: '2h', issuer: 'fitflex' }), user: { id: pt.id, userType: pt.userType } };
    const file = process.env.PC_SESSIONS!;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(sessions));
  } finally {
    await db.destroy();
  }
}
