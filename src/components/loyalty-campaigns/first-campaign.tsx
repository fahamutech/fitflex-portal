'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Stamp } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { Button, Card, CardContent } from '@/components/shared';
import { api, type Gym } from '@/lib/api';
import { LOYALTY_CAMPAIGNS } from '@/lib/flags';
import { campaignApi, canManageCampaigns } from '@/lib/loyalty-campaigns';
import { pickGymId } from '@/lib/selected-gym';
import { useTx } from './common';

type Step = { kind: 'later' } | { kind: 'start'; gym: string } | { kind: 'resume'; gym: string; campaign: string };
const DISMISSED = 'fitflex.firstCampaign.notNow.';
const dismissed = (gym: string) => { try { return window.localStorage.getItem(DISMISSED + gym) === '1'; } catch { return false; } };

/**
 * FitFlex Rewards · the last step of partner onboarding (founder, 2026-12-30): set up the first reward campaign. An
 * invitation, never a condition: nothing in verification, approval or payouts waits for it, and nothing is created here.
 * Shown to the owner and to staff with `loyalty_manage` while the gym has no campaign beyond a draft; anything that fails
 * to load shows nothing. The server decides who may do what; a manager prepares, the owner sends, FitFlex approves.
 *
 * `gymId`: the gym on screen. Without it, the gym last picked. `onboarding`: also say what comes after approval, and
 * offer no "Not now".
 */
export function FirstCampaignCard({ gymId, onboarding = false }: { gymId?: string; onboarding?: boolean }) {
  const { token, user } = useApp(); const tx = useTx(); const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const allowed = LOYALTY_CAMPAIGNS && canManageCampaigns(user);

  useEffect(() => {
    if (!token || !allowed) return;
    let gone = false;
    setStep(null);
    (async () => {
      const gym = gymId || pickGymId(await api.ownerGyms(token) as Gym[]);
      if (!gym || (!onboarding && dismissed(gym))) return null;
      const s = await campaignApi.settings(token, gym);
      if (!s.enablement.enabled) return onboarding && s.enablement.state === 'opens_on_approval' ? { kind: 'later' } as const : null;
      if (!s.you.capabilities.includes('campaign.manage')) return null;
      const rows = (await campaignApi.overview(token, gym)).campaigns;
      if (rows.some(r => r.status !== 'draft')) return null;
      return rows.length ? { kind: 'resume', gym, campaign: rows[0].id } as const : { kind: 'start', gym } as const;
    })().then(next => { if (!gone) setStep(next); }).catch(() => undefined);
    return () => { gone = true; };
  }, [token, allowed, gymId, onboarding]);

  if (!step) return null;
  const href = step.kind === 'start' ? `/owner/campaigns?g=${encodeURIComponent(step.gym)}&new=1`
    : step.kind === 'resume' ? `/owner/campaigns?g=${encodeURIComponent(step.gym)}&c=${encodeURIComponent(step.campaign)}&edit=1` : null;
  const notNow = () => {
    if (step.kind !== 'later') try { window.localStorage.setItem(DISMISSED + step.gym, '1'); } catch { /* storage unavailable: hidden until the next visit */ }
    setStep(null);
  };
  return (
    <Card data-testid="pc-setup" data-step={step.kind}>
      <CardContent className="flex flex-wrap items-center gap-4">
        <Stamp className="h-8 w-8 shrink-0 text-[var(--color-brand-600)]" aria-hidden />
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <h2 className="font-semibold text-[var(--color-fg-primary)]">{tx(`pc.setup.${step.kind}.title`)}</h2>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{tx(`pc.setup.${step.kind}.body`)}</p>
        </div>
        {href && <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => router.push(href)} data-testid="pc-setup-go">{tx(`pc.setup.${step.kind}.go`)}</Button>
          {!onboarding && <Button variant="ghost" onClick={notNow} data-testid="pc-setup-not-now">{tx('pc.setup.notNow')}</Button>}
        </div>}
      </CardContent>
    </Card>
  );
}
