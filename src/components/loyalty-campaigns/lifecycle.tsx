'use client';
import { useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, CardContent } from '@/components/shared';
import { campaignApi, formatTzs, rejectionOf, REVISABLE, standingOf, type Campaign, type Settings, type Terms } from '@/lib/loyalty-campaigns';
import { explain, fmtDay, fmtLastDay, fmtTime, pickBi, type Tx } from './common';
import { RejectionFeedback, Standing } from './feedback';

/**
 * M7-3 items 1–2: what is happening to the campaign now, in plain words. Every fact comes from the server's detail answer;
 * nothing is worked out here except which sentence to show.
 */
export function StatusExplainer({ c, tx }: { c: Campaign; tx: Tx }) {
  const { locale } = useApp();
  // D-R131: a running campaign under any restriction shows ONE primary status with each consequence (Standing).
  const standing = standingOf(c);
  if (standing.primary && standing.primary !== 'active') return <Standing c={c} tx={tx} />;
  let key = '';
  const vars: Record<string, string> = { start: fmtDay(c.startsAt, locale), end: fmtLastDay(c.endsAt, locale) };
  if (c.terminated) { key = 'pc.l.st.terminated'; vars.date = fmtDay(c.terminatedAt, locale); }
  else if (c.status === 'scheduled') key = 'pc.l.st.scheduled';
  else if (c.status === 'active') { key = c.enrolmentClosed ? 'pc.l.st.activeClosed' : 'pc.l.st.active'; vars.date = fmtDay(c.enrolmentClosedAt, locale); }
  else if (c.status === 'paused') key = c.holdBy === 'admin' ? 'pc.l.st.pausedFitflex' : 'pc.l.st.pausedGym';
  else if (c.status === 'closing') { key = 'pc.l.st.closing'; vars.cutoff = fmtTime(c.attendanceCutoffAt ?? c.endsAt, locale); }
  else if (c.status === 'completed') key = 'pc.l.st.completed';
  else if (c.status === 'cancelled') key = 'pc.l.st.cancelled';
  else if (c.status === 'pending_approval') key = 'pc.l.st.pending';
  if (!key) return null;
  const tone = c.status === 'paused' || c.terminated ? 'warning' : ['completed', 'cancelled'].includes(c.status) ? 'neutral' : 'info';
  return (
    <section aria-labelledby="pc-l-status-h" data-testid="pc-l-status" data-key={key}>
      <h2 id="pc-l-status-h" className="mb-2 text-base font-semibold">{tx('pc.l.status')}</h2>
      <Alert tone={tone === 'neutral' ? 'info' : tone}>
        <p>{tx(key, vars)}</p>
        {/* A gym's own pause shows its category and words; FitFlex's hold reason is internal and never sent here. */}
        {c.status === 'paused' && c.holdBy !== 'admin' && c.holdReasonCategory && <p className="mt-1 text-sm">{tx('pc.l.reason', { reason: `${tx(`pc.l.pc.${c.holdReasonCategory}`)}${c.holdReason ? ` — ${c.holdReason}` : ''}` })}</p>}
        {c.enrolmentClosed && c.enrolmentCloseCategory && <p className="mt-1 text-sm" data-testid="pc-l-close-cat">{tx('pc.l.closeCat', { category: tx(`pc.l.cc.${c.enrolmentCloseCategory}`) })}</p>}
      </Alert>
    </section>
  );
}

type Row = { key: string; label: string; before: string; after: string | null };

/**
 * D-R116 / M7-3 items 3, 9, 10, 11: the approved terms beside a proposed change, field by field, with what members get and
 * the change's place in review. "Changed" is written out (never colour alone). The owner may take a change back from
 * FitFlex; owners and managers may prepare one while the campaign can still change.
 */
export function TermsPanel({ c, settings, tx, onChanged, onRevise }: { c: Campaign; settings: Settings; tx: Tx; onChanged: () => Promise<void>; onRevise: (field?: string | null) => void }) {
  const { token, locale } = useApp();
  const [confirming, setConfirming] = useState(false); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const caps = settings.you.capabilities;
  const approved = c.currentTerms;
  if (!approved) return null; // a new campaign still in its first review has no approved terms (M7-2 screens cover it)
  const open = c.openTerms;
  const lastRejected = [...(c.termsVersions ?? [])].reverse().find(t => t.status === 'rejected' && t.version > approved.version) ?? null;
  const rejectedShown = !open && lastRejected ? lastRejected : null;
  const proposed: Terms | null = open ?? null;

  const aud = (t: Terms) => t.eligibleCategories.map(x => tx(`pc.l.aud.${x}`)).join(' + ');
  const money = (n: number | null | undefined) => (Number.isInteger(n) ? formatTzs(n as number, locale) : '—');
  const endOf = (t: Terms | null) => fmtLastDay(t?.proposedEndsAt ?? c.endsAt, locale);
  const rows: Row[] = [
    { key: 'reward', label: tx('pc.l.f.reward'), before: pickBi(approved.rewardName, locale), after: proposed && pickBi(proposed.rewardName, locale) },
    { key: 'audience', label: tx('pc.l.f.audience'), before: aud(approved), after: proposed && aud(proposed) },
    { key: 'stamps', label: tx('pc.l.f.stamps'), before: String(approved.stampsRequired), after: proposed && String(proposed.stampsRequired) },
    { key: 'welcome', label: tx('pc.l.f.welcome'), before: String(approved.welcomeCredits ?? 0), after: proposed && String(proposed.welcomeCredits ?? 0) },
    ...(approved.eligibleCategories.includes('platform_pass') || proposed?.eligibleCategories.includes('platform_pass')
      ? [{ key: 'passVisits', label: tx('pc.l.f.passVisits'), before: String(approved.passVisitsRequired ?? '—'), after: proposed && String(proposed.passVisitsRequired ?? '—') }] : []),
    { key: 'validity', label: tx('pc.l.f.validity'), before: String(approved.rewardValidityDays), after: proposed && String(proposed.rewardValidityDays) },
    { key: 'end', label: tx('pc.l.f.end'), before: fmtLastDay(c.endsAt, locale), after: proposed && endOf(proposed) },
    { key: 'rules', label: tx('pc.l.f.rules'), before: pickBi(approved.terms, locale), after: proposed && pickBi(proposed.terms, locale) },
    { key: 'inventory', label: tx('pc.l.f.inventory'), before: String(c.inventoryTotal), after: proposed && tx('pc.l.inv.separate') },
    { key: 'committed', label: tx('pc.l.f.committed'), before: String(c.committedCount), after: proposed && String(c.committedCount) },
    { key: 'cost', label: tx('pc.l.f.cost'), before: money(approved.estimatedCostTzs), after: proposed && money(proposed.estimatedCostTzs) },
    { key: 'maxCost', label: tx('pc.l.f.maxCost'), before: money(approved.estimatedCostTzs * c.inventoryTotal), after: proposed && money(proposed.estimatedCostTzs * c.inventoryTotal) },
  ];
  const changed = (r: Row) => r.after !== null && r.key !== 'inventory' && r.key !== 'committed' && r.after !== r.before;
  const endMovesLater = !!proposed?.proposedEndsAt && +new Date(proposed.proposedEndsAt) > +new Date(c.endsAt);
  const revisable = REVISABLE.includes(c.status) && !c.enrolmentClosed && !c.terminated;
  const canRevise = caps.includes('campaign.manage') && revisable && !open;
  const isOwner = caps.includes('campaign.withdraw') || caps.includes('campaign.submit');

  const withdraw = async () => {
    if (!token) return;
    setBusy(true); setMsg(null);
    try { await campaignApi.withdraw(token, c.gymId, c.id, c.version); setConfirming(false); setMsg({ tone: 'success', text: tx('pc.l.withdraw.done') }); await onChanged(); }
    catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); }
    finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="pc-l-terms-h" className="space-y-3" data-testid="pc-l-terms">
      <h2 id="pc-l-terms-h" className="text-base font-semibold">{tx(proposed ? 'pc.l.terms.title' : 'pc.l.terms.titleOnly')}</h2>
      {msg && <Alert tone={msg.tone}><span data-testid="pc-l-msg">{msg.text}</span></Alert>}

      {proposed?.status === 'draft' && <Alert tone="info"><span data-testid="pc-l-rev-state" data-state="draft">{tx('pc.l.rev.draft')}</span></Alert>}
      {proposed?.status === 'pending_approval' && <Alert tone="info"><span data-testid="pc-l-rev-state" data-state="pending">{tx('pc.l.rev.pending', { date: fmtDay(proposed.submittedAt, locale) })}</span></Alert>}
      {rejectedShown && <div data-testid="pc-l-rev-state" data-state="rejected">
        <RejectionFeedback rejection={rejectionOf(rejectedShown)!} tx={tx} testId="pc-l-rev-asked" title={tx('pc.l.rev.rejected', { date: fmtDay(rejectedShown.decidedAt, locale) })}
          next={tx('pc.l.rev.rejected.next')} onFix={canRevise ? field => onRevise(field) : undefined} />
      </div>}

      <Card><CardContent className="p-0">
        <div role="table" aria-label={tx(proposed ? 'pc.l.terms.title' : 'pc.l.terms.titleOnly')} className="divide-y divide-[var(--color-border-secondary)]" data-testid="pc-l-compare">
          <div role="row" className="hidden gap-3 px-4 py-2 text-xs font-semibold text-[var(--color-fg-tertiary)] sm:grid sm:grid-cols-[1.1fr_1fr_1fr_auto]">
            <span role="columnheader">{tx('pc.l.terms.item')}</span><span role="columnheader">{tx('pc.l.terms.approved')}</span>
            {proposed && <><span role="columnheader">{tx('pc.l.terms.proposed')}</span><span role="columnheader" className="sr-only">{tx('pc.l.terms.changed')}</span></>}
          </div>
          {rows.map(r => (
            <div role="row" key={r.key} data-testid={`pc-l-row-${r.key}`} data-changed={changed(r) ? 'yes' : 'no'}
              className={`grid grid-cols-1 gap-1 px-4 py-3 text-sm sm:gap-3 ${proposed ? 'sm:grid-cols-[1.1fr_1fr_1fr_auto]' : 'sm:grid-cols-[1.1fr_2fr]'} ${changed(r) ? 'bg-[var(--color-warning-50)]' : ''}`}>
              <span role="rowheader" className="font-medium">{r.label}</span>
              <span role="cell" className="min-w-0 [overflow-wrap:anywhere]"><span className="text-xs text-[var(--color-fg-tertiary)] sm:hidden">{tx('pc.l.terms.approved')}: </span>{r.before || '—'}</span>
              {proposed && <span role="cell" className="min-w-0 [overflow-wrap:anywhere]"><span className="text-xs text-[var(--color-fg-tertiary)] sm:hidden">{tx('pc.l.terms.proposed')}: </span>{r.after || '—'}</span>}
              {proposed && <span role="cell">{changed(r) ? <Badge tone="warning">{tx('pc.l.terms.changed')}</Badge> : <span className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.l.terms.same')}</span>}</span>}
            </div>
          ))}
        </div>
      </CardContent></Card>
      <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.l.costNote')}</p>

      {proposed && <div className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3" data-testid="pc-l-protect">
        <p className="font-semibold">{tx('pc.l.protect.title')}</p>
        <ul className="mt-1 list-disc space-y-1 ps-5 text-sm">
          <li>{c.committedCount > 0 ? tx('pc.l.protect.existing', { n: c.committedCount }) : tx('pc.l.protect.none')}</li>
          {endMovesLater && <li>{tx('pc.l.protect.end')}</li>}
          <li>{tx('pc.l.protect.future')}</li>
        </ul>
      </div>}

      <div className="flex flex-wrap items-center gap-2" data-testid="pc-l-actions">
        {proposed?.status === 'pending_approval' && isOwner && (!confirming
          ? <Button variant="secondary" onClick={() => setConfirming(true)} data-testid="pc-l-withdraw">{tx('pc.l.withdraw')}</Button>
          : <div role="group" aria-label={tx('pc.l.withdraw')} className="w-full space-y-2 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3">
            <p className="text-sm">{tx('pc.l.withdraw.confirm')}</p>
            <div className="flex flex-wrap gap-2">
              <Button loading={busy} onClick={() => void withdraw()} data-testid="pc-l-withdraw-confirm">{tx('pc.l.withdraw')}</Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>{tx('pc.l.keep')}</Button>
            </div>
          </div>)}
        {proposed?.status === 'pending_approval' && !isOwner && <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.l.withdraw.ownerOnly')}</p>}
        {proposed?.status === 'draft' && caps.includes('campaign.manage') && <Button variant="secondary" onClick={() => onRevise()} data-testid="pc-l-revise-edit">{tx('pc.l.revise.edit')}</Button>}
        {canRevise && <Button variant="secondary" onClick={() => onRevise()} data-testid="pc-l-revise">{tx('pc.l.revise')}</Button>}
        {caps.includes('campaign.manage') && !open && REVISABLE.includes(c.status) && c.enrolmentClosed && <p className="text-xs" data-testid="pc-l-revise-closed">{tx('pc.l.revise.closed')}</p>}
      </div>
      {canRevise && <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.l.revise.hint')}</p>}
    </section>
  );
}
