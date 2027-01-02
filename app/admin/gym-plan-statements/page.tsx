'use client';
import { PartnerPayouts } from '@/components/partner-payouts';
import { GYM_PLAN_STATEMENTS } from '@/lib/flags';
import NotFound from '../../not-found';

/**
 * What each gym is owed for its own plans sold in the app: a weekly statement after FitFlex's commission and refunds.
 * Without NEXT_PUBLIC_GYM_PLAN_STATEMENTS=true at build time this is the not-found page and makes no request.
 */
export default function GymPlanStatementsPage() {
  if (!GYM_PLAN_STATEMENTS) return <NotFound />;
  return <PartnerPayouts kind="gymPlan" />;
}
