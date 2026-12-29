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
          // P4c usage tables first (they point at charges, packs, requests and accounts). The migration's seeded meters stay.
          'DELETE FROM "PartnerUsageRating"', 'DELETE FROM "PartnerUsageAllocation"', 'DELETE FROM "PartnerUsagePackEvent"', 'DELETE FROM "PartnerUsageReservation"',
          'DELETE FROM "PartnerUsageDispute"', 'DELETE FROM "PartnerUsageException"', 'DELETE FROM "PartnerUsageEvent"', 'DELETE FROM "PartnerUsagePack"', 'DELETE FROM "PartnerUsagePeriod"',
          'DELETE FROM "PartnerUsageOverageAuthorization"', 'DELETE FROM "PartnerUsageBudget"', 'DELETE FROM "PartnerUsageAllowance"', 'DELETE FROM "PartnerUsageRateVersion"', 'DELETE FROM "PartnerUsageSourceCursor"',
          `DELETE FROM "PartnerUsageMeterVersion" WHERE "approvedBy" IS DISTINCT FROM 'migration_review'`, 'DELETE FROM "PartnerUsageMeter" m WHERE NOT EXISTS (SELECT 1 FROM "PartnerUsageMeterVersion" v WHERE v."meterId" = m.id)',
          'DELETE FROM "PartnerUnappliedCase"',
          // P6 billing enquiries (they point at accounts); skipped against a backend checkout that predates them.
          `DO $$ BEGIN IF to_regclass('"PartnerBillingEnquiry"') IS NOT NULL THEN DELETE FROM "PartnerBillingEnquiryMessage"; DELETE FROM "PartnerBillingEnquiry"; END IF; END $$`,
          // P5c provider payments (they point at invoices and accounts); skipped against a backend checkout that predates them.
          `DO $$ BEGIN IF to_regclass('"PartnerProviderCase"') IS NOT NULL THEN DELETE FROM "PartnerProviderCase"; DELETE FROM "PartnerProviderEvent"; DELETE FROM "PartnerPaymentAttempt"; END IF; END $$`,
          // P4 billing tables first (they point at subscriptions, accounts and plan versions).
          `DELETE FROM "PaymentRequest" WHERE "partnerNoticeId" IS NOT NULL`, 'DELETE FROM "PartnerSubscriptionAgreement"', 'DELETE FROM "PartnerBillingNotification"', 'DELETE FROM "PartnerBillingEvent"',
          'DELETE FROM "PartnerFinancialAdjustment"', 'DELETE FROM "PartnerCreditEntry"', 'DELETE FROM "PartnerCreditNote"', 'DELETE FROM "PartnerPaymentAllocation"', 'DELETE FROM "PartnerPaymentNotice"',
          'DELETE FROM "PartnerInvoiceLine"', 'UPDATE "PartnerCharge" SET "invoiceId" = NULL', 'DELETE FROM "PartnerInvoice"', 'DELETE FROM "PartnerCharge"', 'DELETE FROM "PartnerPlanPrice"',
          // P4b add-ons (they point at accounts and at the requests that approved them).
          'DELETE FROM "PartnerAddOnOrder"', 'DELETE FROM "PartnerAddOnInstance"', 'DELETE FROM "PartnerAddOnPrice"', 'DELETE FROM "PartnerAddOnEligibility"', 'DELETE FROM "PartnerAddOnDependency"',
          'DELETE FROM "PartnerAddOnVersion"', 'DELETE FROM "PartnerAddOn"', 'DELETE FROM "PartnerAddOnEvent"',
          'DELETE FROM "PartnerInvoiceNumberCounter"',
          'DELETE FROM "PartnerShadowObservation"', 'DELETE FROM "PartnerShadowDaily"', 'DELETE FROM "PartnerEnforcementRule"', 'DELETE FROM "PartnerCommercialDate"',
          'DELETE FROM "PartnerSubscriptionEvent"', 'DELETE FROM "PartnerCommercialRequest"', 'DELETE FROM "PartnerGymBillingOwner"',
          'DELETE FROM "PartnerCommercialArrangement"', 'DELETE FROM "PartnerEntitlementOverride"', 'DELETE FROM "PartnerCohortMember"',
          'DELETE FROM "PartnerSubscription"', 'DELETE FROM "PartnerBillingPolicyVersion"', 'DELETE FROM "PartnerTaxPolicyVersion"', 'DELETE FROM "PartnerFinancialRequest"', 'DELETE FROM "PartnerCohort"', 'DELETE FROM "PartnerBillingAccount"',
          `DELETE FROM "PartnerPlanVersion" WHERE "planId" NOT LIKE 'pplan_%_free' AND "planId" NOT LIKE 'pplan_%_sim_%'`, `DELETE FROM "PartnerPlan" WHERE id NOT LIKE 'pplan_%_free' AND id NOT LIKE 'pplan_%_sim_%'`,
          `DELETE FROM "PartnerFeature" WHERE "createdBy" <> 'migration'`,
          'DELETE FROM "PartnerAddOnFamily"', 'DELETE FROM "PartnerShadowFailureDaily"',
        ]) await trx.raw(sql);
      });
    }
    // Two TEST capabilities for the add-on run. The free default plan gives everything that is built and included by
    // default, and an add-on is only sold when it adds something: so the run needs capabilities the free plan does not
    // already give in full. They are test rows (removed by the clean-up above on the next run), not product features.
    await db('PartnerFeature').insert([
      { key: 'trainer.e2e_slots', partnerTypes: ['trainer'], category: 'capacity', entitlementType: 'limit', limitKind: 'stock', unit: 'slots', nameEn: 'Test slots (e2e)', defaultAccess: 'excluded', defaultLimit: 3, availability: 'implemented', status: 'active', createdBy: 'e2e_setup' },
      { key: 'trainer.e2e_extra', partnerTypes: ['trainer'], category: 'capacity', entitlementType: 'boolean', nameEn: 'Test extra capability (e2e)', defaultAccess: 'excluded', availability: 'implemented', status: 'active', createdBy: 'e2e_setup' },
      // P6 centre run: a TEST gym capability the Free plan does not give, so a gym owner can order an add-on for it.
      { key: 'gym.e2e_extra', partnerTypes: ['gym'], category: 'capacity', entitlementType: 'boolean', nameEn: 'Test extra capability (e2e, gym)', defaultAccess: 'excluded', availability: 'implemented', status: 'active', createdBy: 'e2e_setup' },
    ]).onConflict('key').ignore();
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
      // Revenue (partner billing P4): one person per role, so every maker-checker rule is exercised by different people.
      u('uat_billing', 'admin', 'Billing Admin (test)', { portalUser: true, aclPermissions: ['partner_billing', 'partner_plans'] }),
      u('uat_verifier', 'admin', 'Payment Recorder (test)', { portalUser: true, aclPermissions: ['partner_billing_verify'] }),
      u('uat_pay_checker', 'admin', 'Payment Approver (test)', { portalUser: true, aclPermissions: ['partner_billing_approve'] }),
      u('uat_fin_maker', 'admin', 'Finance Maker (test)', { portalUser: true, aclPermissions: ['partner_finance_adjust'] }),
      u('uat_fin_checker', 'admin', 'Finance Checker (test)', { portalUser: true, aclPermissions: ['partner_finance_approve', 'partner_billing_verify', 'partner_billing_approve'] }),
      u('uat_fin_reader', 'admin', 'Finance Read-only (test)', { portalUser: true, aclPermissions: ['partner_finance_view'] }),
      // P5b (BL-50): the finance-only billing-account lookup and nothing else.
      u('uat_lookup', 'admin', 'Billing Lookup (test)', { portalUser: true, aclPermissions: ['partner_billing_lookup'] }),
      // P5c: proposes how a held provider payment is closed; a finance approver (uat_fin_checker) decides.
      u('uat_reconciler', 'admin', 'Provider Reconciler (test)', { portalUser: true, aclPermissions: ['partner_billing_reconcile'] }),
    ];
    const partners = [
      u('uat_owner_a', 'gym_operator', 'Asha Owner (test)', { gymIds: ['uat_gym_arena', 'uat_gym_shared'], createdAt: new Date('2026-08-01T00:00:00Z') }),
      u('uat_owner_b', 'gym_operator', 'Baraka Owner (test)', { gymIds: ['uat_gym_coast', 'uat_gym_shared'], createdAt: new Date('2026-09-15T00:00:00Z') }),
      u('uat_trainer_1', 'trainer', 'Neema Trainer (test)', { createdAt: new Date('2026-09-01T00:00:00Z') }),
      u('uat_vendor_1', 'vendor', 'Kilimanjaro Gear (test)', { approvalStatus: 'approved' }),
      // Stays on the free default plan in every run: the add-on tests show that no paid plan is needed.
      u('uat_trainer_2', 'trainer', 'Juma Trainer (test)', { createdAt: new Date('2026-10-01T00:00:00Z') }),
    ];
    for (const row of [...admins, ...partners]) await db('User').insert(row).onConflict('id').ignore();
    // P7.0 final integration §2: an admin grant to a gym owner needs the owner's billing authority, so each TEST gym
    // starts with a named billing owner (as a two-person billing_owner_set would leave it). Changing the shared gym's
    // owner is still exercised through the UI.
    for (const [gymId, ownerUserId] of [['uat_gym_arena', 'uat_owner_a'], ['uat_gym_shared', 'uat_owner_a'], ['uat_gym_coast', 'uat_owner_b']]) {
      await db('PartnerGymBillingOwner').insert({ id: `pgbo_e2e_${gymId}`, gymId, ownerUserId, startsAt: now, reason: 'E2E fixture: named billing owner', requestedBy: 'uat_maker', approvedBy: 'uat_checker', createdAt: now }).onConflict('id').ignore();
    }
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
