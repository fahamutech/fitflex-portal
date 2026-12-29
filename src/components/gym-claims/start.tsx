'use client';
import { useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, PageHeader } from '@/components/shared';
import { useText } from '@/components/gym-directory/parts';
import { claimsApi } from '@/lib/gym-claims';
import { MEMBER_PORTAL } from '@/lib/flags';
import { isPlainMember, openMemberArea } from '@/lib/organizer-entry';
import { useClaimError } from './owner';

/** Signed in, but not as a gym owner: opens that role (with no gym) on their say-so, then the page goes on as the gym owner. */
export function StartClaiming() {
  const { token, user, switchPersona } = useApp(); const tx = useText(); const say = useClaimError();
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function start() {
    if (!token) return;
    setBusy(true); setError(null);
    try { await switchPersona((await claimsApi.start(token)).personaId); } catch (e) { setError(say(e)); setBusy(false); }
  }
  return (
    <div className="space-y-6" data-testid="gc-start">
      <PageHeader title={tx('gc.title')} description={tx('gc.subtitle')} />
      <Card className="max-w-xl space-y-4 p-5">
        <h2 className="text-lg font-semibold">{tx('gc.start.title')}</h2>
        <p className="text-sm">{tx('gc.start.body')}</p>
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gc.start.notListed')}</p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3"><Button type="button" loading={busy} onClick={start} data-testid="gc-start-go">{tx('gc.start.go')}</Button>
          {/* A member who came only for this has no other portal page: a way back to their own. */}
          {MEMBER_PORTAL && token && user && isPlainMember(user) && <Button type="button" variant="secondary" disabled={busy} onClick={() => void openMemberArea(token, user)} data-testid="gc-start-member">{tx('gc.start.member')}</Button>}</div>
      </Card>
    </div>
  );
}
