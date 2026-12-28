'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, CardContent, Field, KeyValueList, Spinner, Tabs, TabPanel, Textarea } from '@/components/shared';
import { campaignApi, editableTerms, formatTzs, rejectionOf, stageOf, STAGES, type Campaign, type Handover, type HistoryEntry, type Settings, type Terms } from '@/lib/loyalty-campaigns';
import { explain, fmtDay, fmtLastDay, fmtTime, pickBi, StatusBadge, useTx } from './common';
import { MemberPreviewPanel } from './preview';
import { StatusExplainer, TermsPanel } from './lifecycle';
import { PrimaryBadge, RejectionFeedback } from './feedback';
import { standingOf } from '@/lib/loyalty-campaigns';
import { Operations } from './operations';

const TABS = ['overview', 'manage', 'preview', 'history'] as const;
const KNOWN_STATUS = ['draft', 'rejected', 'pending_approval', 'scheduled', 'active', 'paused', 'closing', 'completed', 'cancelled', 'approved', 'withdrawn', 'superseded'];
type Tab = typeof TABS[number];

/**
 * M7-2 items 19–22: one campaign — where it is in the approval path, what FitFlex asked to change, the manager's
 * "send to the owner", the owner's review / return / submission, the member preview and the campaign history. Buttons
 * follow the server's capabilities; the server checks again on every call.
 */
export function Detail({ gymId, campaignId, settings, onBack, onEdit }: { gymId: string; campaignId: string; settings: Settings; onBack: () => void; onEdit: (field?: string | null) => void }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [c, setC] = useState<Campaign | null>(null); const [h, setH] = useState<Handover | null>(null); const [hist, setHist] = useState<HistoryEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null); const [tab, setTab] = useState<Tab>('overview');
  const [note, setNote] = useState(''); const [reason, setReason] = useState(''); const [confirming, setConfirming] = useState(false);
  const caps = settings.you.capabilities;

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    try {
      const [cc, hh] = await Promise.all([campaignApi.detail(token, gymId, campaignId), campaignApi.handover(token, gymId, campaignId)]);
      setC(cc); setH(hh);
    } catch (e) { setErr(explain(e, tx).message); }
  }, [token, gymId, campaignId, tx]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (tab !== 'history' || !token) return;
    campaignApi.history(token, gymId, campaignId).then(setHist).catch(e => setErr(explain(e, tx).message));
  }, [tab, token, gymId, campaignId, tx]);

  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key); setMsg(null);
    try { await work(); setMsg({ tone: 'success', text: tx(done) }); setNote(''); setReason(''); setConfirming(false); await load(); } catch (e) {
      const x = explain(e, tx);
      setMsg({ tone: 'error', text: x.code === 'validation_blocked' || x.code === 'validation_failed' ? `${x.message}` : x.message });
    } finally { setBusy(null); }
  };

  if (err && !c) return <Alert tone="error">{err} <Button size="sm" variant="secondary" className="ms-3" onClick={() => void load()}>{tx('pc.retry')}</Button></Alert>;
  if (!c || !h) return <div className="p-8"><Spinner /></div>;
  const draft = editableTerms(c);
  const shown: Terms | null = c.openTerms ?? c.currentTerms;
  const ready = h.current?.status === 'ready' && !h.current.changedSince;
  const stage = stageOf(c, ready);
  // D-R129: the last rejected version, whether or not it carries structured changes (an older one may have none).
  const rejected = [...(c.termsVersions ?? [])].reverse().find(t => t.status === 'rejected');
  const primary = standingOf(c).primary;
  const showChanges = rejected && draft && (c.displayStatus === 'rejected' || (draft.version ?? 0) > (rejected.version ?? 0));
  const lastReturn = h.history.find(x => x.status === 'returned');
  const isOwner = caps.includes('campaign.submit');

  return (
    <div className="space-y-5" data-testid="pc-detail" data-stage={stage}>
      <Button variant="link" onClick={onBack}>← {tx('pc.back')}</Button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold" data-testid="pc-d-name">{pickBi(shown?.name, locale) || '—'}</h1>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{pickBi(shown?.rewardName, locale)}</p>
        </div>
        {primary && primary !== 'active' ? <PrimaryBadge status={primary} tx={tx} /> : <StatusBadge status={c.displayStatus} tx={tx} />}
      </div>

      <section aria-labelledby="pc-stage-h">
        <h2 id="pc-stage-h" className="sr-only">{tx('pc.d.stage')}</h2>
        <ol className="flex flex-wrap gap-2" data-testid="pc-stages">
          {(stage === 'changes_requested' ? (['draft', 'changes_requested', 'with_fitflex', 'approved', 'running'] as const) : STAGES).map(s => (
            <li key={s} aria-current={s === stage ? 'step' : undefined}
              className={`rounded-full px-3 py-1 text-xs font-medium ${s === stage ? 'bg-[var(--color-brand-600)] text-white' : 'bg-[var(--color-bg-secondary)] text-[var(--color-fg-tertiary)]'}`}>
              {tx(`pc.stage.${s}`)}
            </li>
          ))}
        </ol>
      </section>

      {msg && <Alert tone={msg.tone}><span data-testid="pc-d-msg">{msg.text}</span></Alert>}
      {err && <Alert tone="error">{err}</Alert>}

      <Tabs label={tx('pc.d.stage')} idBase="pcd" value={tab} onChange={k => setTab(k)} items={TABS.filter(k => k !== 'manage' || !!c.currentTerms).map(k => ({ key: k, label: tx(k === 'overview' ? 'pc.d.stage' : `pc.d.${k}`) }))} />
      <TabPanel idBase="pcd" tabKey="overview" active={tab === 'overview'}>
        <div className="space-y-4">
          {showChanges && <RejectionFeedback rejection={rejectionOf(rejected)!} tx={tx} title={tx('pc.d.changes.title')} next={tx('pc.d.changes.hint')}
            onFix={caps.includes('campaign.manage') ? field => onEdit(field) : undefined} />}
          {c.status === 'pending_approval' && <Alert tone="info"><span data-testid="pc-pending">{tx('pc.d.pending')}</span></Alert>}
          {/* M7-3: once terms have been approved, the lifecycle view explains the state and compares any change. */}
          {c.currentTerms && <StatusExplainer c={c} tx={tx} />}
          {c.currentTerms && <TermsPanel c={c} settings={settings} tx={tx} onChanged={load} onRevise={field => onEdit(field)} />}

          {draft && <Card><CardContent className="space-y-3 p-4" data-testid="pc-actions">
            {/* Manager: send to the owner (D-R99) */}
            {caps.includes('campaign.handover') && <>
              {h.current?.status === 'ready' && !h.current.changedSince && <p className="text-sm" data-testid="pc-ho-waiting">{tx('pc.d.handover.waiting', { time: fmtTime(h.current.preparedAt, locale) })}</p>}
              {h.current?.changedSince && <Alert tone="warning">{tx('pc.d.handover.changed')}</Alert>}
              {lastReturn && !ready && <Alert tone="warning"><span data-testid="pc-ho-returned">{tx('pc.d.handover.returnedToYou', { reason: lastReturn.closeReason ?? '' })}</span></Alert>}
              {!ready && <>
                <Field label={tx('pc.d.handover.note')}><Textarea maxLength={500} rows={2} value={note} onChange={e => setNote(e.target.value)} data-testid="pc-ho-note" /></Field>
                <Button loading={busy === 'handover'} data-testid="pc-ho-send" onClick={() => void run('handover', () => campaignApi.prepareHandover(token!, gymId, c.id, c.version, note), 'pc.d.handover.sent')}>{tx('pc.d.handover.send')}</Button>
              </>}
              <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.d.ownerOnly')}</p>
            </>}
            {/* Owner: review a manager's handover, return it, or send to FitFlex (D-R92, D-R99) */}
            {isOwner && <>
              {ready && <p className="text-sm font-medium" data-testid="pc-ho-from">{tx('pc.d.handover.fromManager', { name: h.current?.preparedBy?.name || tx('pc.notice.someone') })}{h.current?.note ? ` “${h.current.note}”` : ''}</p>}
              {!confirming ? <Button data-testid="pc-submit" onClick={() => setConfirming(true)}>{tx('pc.d.submit')}</Button> : (
                <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3" role="group" aria-label={tx('pc.d.submit')}>
                  <p className="text-sm">{tx('pc.d.submit.confirm')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button loading={busy === 'submit'} data-testid="pc-submit-confirm" onClick={() => void run('submit', () => campaignApi.submit(token!, gymId, c.id, c.version), 'pc.d.submitted')}>{tx('pc.d.submit')}</Button>
                    <Button variant="secondary" onClick={() => setConfirming(false)}>{tx('pc.b.prev')}</Button>
                  </div>
                </div>
              )}
              {ready && h.current && <div className="space-y-2 border-t border-[var(--color-border-secondary)] pt-3">
                <Field label={tx('pc.d.return.reason')} required><Textarea maxLength={500} rows={2} value={reason} onChange={e => setReason(e.target.value)} data-testid="pc-return-reason" /></Field>
                <Button variant="secondary" disabled={reason.trim().length < 3} loading={busy === 'return'} data-testid="pc-return"
                  onClick={() => void run('return', () => campaignApi.returnHandover(token!, gymId, c.id, h.current!.id, reason.trim()), 'pc.d.return.done')}>{tx('pc.d.return')}</Button>
              </div>}
            </>}
            {caps.includes('campaign.manage') && <Button variant="secondary" onClick={() => onEdit()} data-testid="pc-edit">{tx('pc.d.edit')}</Button>}
          </CardContent></Card>}

          {shown && !c.currentTerms && <KeyValueList items={[
            { label: tx('pc.f.stamps'), value: shown.stampsRequired },
            { label: tx('pc.f.rewardName'), value: pickBi(shown.rewardName, locale) },
            { label: tx('pc.f.validity'), value: shown.rewardValidityDays },
            { label: tx('pc.f.startsAt'), value: fmtDay(c.startsAt, locale) },
            { label: tx('pc.f.endsAt'), value: fmtLastDay(shown.proposedEndsAt ?? c.endsAt, locale) },
            { label: tx('pc.f.inventory'), value: c.inventoryTotal },
            { label: tx('pc.f.cost'), value: formatTzs(shown.estimatedCostTzs ?? 0, locale) },
          ]} />}
          <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.d.cancelHint')}</p>
        </div>
      </TabPanel>
      {/* M7-3b: running the campaign (stock, pause, closing, cancelling), once terms have been approved. */}
      {c.currentTerms && <TabPanel idBase="pcd" tabKey="manage" active={tab === 'manage'}>
        {tab === 'manage' && <Operations c={c} settings={settings} tx={tx} onChanged={load} />}
      </TabPanel>}
      <TabPanel idBase="pcd" tabKey="preview" active={tab === 'preview'}>
        {tab === 'preview' && <MemberPreviewPanel gymId={gymId} campaignId={c.id} version={c.version} />}
      </TabPanel>
      <TabPanel idBase="pcd" tabKey="history" active={tab === 'history'}>
        {!hist ? <Spinner /> : hist.length === 0 ? <p className="text-sm">{tx('pc.d.history.empty')}</p> : (
          <ol className="space-y-2" data-testid="pc-history">
            {hist.map((e, i) => (
              <li key={i} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm">
                <p className="font-medium">{e.from || e.to ? tx('pc.h.change', { from: e.from && KNOWN_STATUS.includes(e.from) ? tx(`pc.status.${e.from}`) : '—', to: e.to && KNOWN_STATUS.includes(e.to) ? tx(`pc.status.${e.to}`) : '—' }) : tx('pc.h.created')}</p>
                <p className="text-xs text-[var(--color-fg-tertiary)]">{fmtTime(e.at, locale)} · {e.actor.kind === 'gym_user' ? (e.actor.name || tx('pc.notice.someone')) : tx(`pc.actor.${e.actor.kind}`)}</p>
                {e.reason && <p className="mt-1 text-xs">{e.reason}</p>}
              </li>
            ))}
          </ol>
        )}
      </TabPanel>
    </div>
  );
}
