'use client';
import { Badge } from '@/components/shared';
import { ApiError } from '@/lib/api';
import type { AdminCampaign } from '@/lib/loyalty-admin-campaigns';
import { useTx, type Tx } from '../loyalty-campaigns/common';

export const isOff = (e: unknown) => e instanceof ApiError && e.status === 404 && (e.body as { error?: string } | null)?.error === 'feature_disabled';

/** Indicators that tell a reviewer what each row needs, in words (never colour alone). Server fields only. */
export function Indicators({ c }: { c: AdminCampaign }) {
  const tx = useTx();
  const out: [string, 'warning' | 'info' | 'gray'][] = [];
  if (c.openTerms?.status === 'pending_approval') out.push([c.currentTerms ? 'ac.ind.revision' : 'ac.ind.newCampaign', 'warning']);
  if (c.status === 'paused' && c.holdBy === 'admin') out.push(['ac.ind.held', 'warning']);
  if (c.status === 'paused' && c.holdBy === 'owner') out.push(['ac.ind.gymPause', 'info']);
  if (c.enrolmentClosed) out.push(['ac.ind.closed', 'info']);
  if (c.terminated) out.push(['ac.ind.terminated', 'gray']);
  const t = c.openTerms ?? c.currentTerms;
  if (t?.eligibleCategories?.includes('platform_pass')) out.push(['ac.ind.pass', 'info']);
  if (!out.length) return null;
  return <div className="flex flex-wrap gap-1.5" data-testid="ac-ind">{out.map(([k, tone]) => <span key={k} data-ind={k}><Badge tone={tone}>{tx(k)}</Badge></span>)}</div>;
}

const KNOWN = ['self_approval', 'second_approver_required', 'initiator_only', 'impact_stale', 'termination_open', 'termination_decided', 'nothing_to_terminate',
  'nothing_pending', 'pass_exposure_ack_required', 'version_conflict', 'not_suspended', 'closure_permanent', 'campaign_ended', 'window_passed', 'gym_not_eligible',
  'not_pass_audience', 'invalid_transition', 'enrolment_closed', 'validation_failed', 'acl_forbidden', 'feature_disabled'];
/** A server refusal in words (the server is the only judge). */
export function explainA(e: unknown, tx: Tx): { code: string; message: string } {
  if (e instanceof ApiError) {
    const code = (e.body as { error?: string } | null)?.error ?? `http_${e.status}`;
    return { code, message: tx(KNOWN.includes(code) ? `ac.e.${code}` : 'ac.e.generic') };
  }
  return { code: 'network', message: tx('ac.e.network') };
}
