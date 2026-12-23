'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, CardContent, Checkbox, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import {
  campaignApi, formatTzs, type Campaign, type CancelPreview, type ClosureCards, type ClosurePreview, type InventoryPreview, type Settings,
} from '@/lib/loyalty-campaigns';
import { explain, fmtLastDay, fmtTime, type Tx } from './common';

type Msg = { tone: 'success' | 'error' | 'warning'; text: string } | null;
const LIVE = ['scheduled', 'active', 'paused'];
const CARD_ORDER: (keyof ClosureCards)[] = ['activeEnrolments', 'zeroProgress', 'welcomeCreditOnly', 'partialProgress', 'nearTarget', 'completedAwaitingIssue',
  'issuedOutstanding', 'underReview', 'redeemed', 'openCases', 'openCorrections'];

/**
 * M7-3 items 13–22: running a campaign. Every figure, refusal and consequence comes from the M7-1 previews; the screens
 * only choose words. The server checks role, version and state again on every action.
 */
export function Operations({ c, settings, tx, onChanged }: { c: Campaign; settings: Settings; tx: Tx; onChanged: () => Promise<void> }) {
  const [focus, setFocus] = useState<'closure' | null>(null);
  // An irreversible action removes its own panel, so its confirmation is shown here, where it stays.
  const [done, setDone] = useState<string | null>(null);
  const ended = ['completed', 'cancelled'].includes(c.status) || !!c.terminated;
  return (
    <div className="space-y-5" data-testid="pc-ops">
      {done && <Alert tone="success"><span data-testid="pc-o-done" role="status">{done}</span></Alert>}
      {ended && <Alert tone="info"><span data-testid="pc-o-ended">{tx('pc.o.ended.readOnly')}</span></Alert>}
      <InventoryPanel c={c} settings={settings} tx={tx} onChanged={onChanged} />
      {!ended && <PausePanel c={c} settings={settings} tx={tx} onChanged={onChanged} />}
      {!ended && ['active', 'paused'].includes(c.status) && !c.enrolmentClosed && <ClosurePanel key={focus ?? 'c'} c={c} settings={settings} tx={tx} onChanged={onChanged} onDone={setDone} open={focus === 'closure'} />}
      {!ended && LIVE.includes(c.status) && <CancelPanel c={c} settings={settings} tx={tx} onChanged={onChanged} onDone={setDone} onUseClose={() => setFocus('closure')} />}
    </div>
  );
}

function Section({ title, id, children }: { title: string; id: string; children: React.ReactNode }) {
  return (
    <Card><CardContent className="space-y-3 p-4" data-testid={id}>
      <h2 className="text-base font-semibold" id={`${id}-h`}>{title}</h2>
      {children}
    </CardContent></Card>
  );
}

/** D-R117 (items 15–18, 22): the stock picture, warnings, outstanding commitments and adding stock with its cost first. */
function InventoryPanel({ c, settings, tx, onChanged }: { c: Campaign; settings: Settings; tx: Tx; onChanged: () => Promise<void> }) {
  const { token, locale } = useApp();
  const [warning, setWarning] = useState<string | null>(null);
  const [next, setNext] = useState(''); const [pv, setPv] = useState<InventoryPreview | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<Msg>(null);
  const caps = settings.you.capabilities;
  const inv = c.inventory;
  useEffect(() => { // D-R95 warning level is the server's (overview), never worked out here
    if (!token) return;
    campaignApi.overview(token, c.gymId).then(o => setWarning(o.campaigns.find(r => r.id === c.id)?.inventoryWarning ?? null)).catch(() => setWarning(null));
  }, [token, c.gymId, c.id, c.version]);
  if (!inv) return null;
  const outstanding = inv.reservedProgressing + inv.issuedOutstanding + inv.underReview;
  const money = (n: number | null) => (n === null ? '—' : formatTzs(n, locale));
  const canAdd = LIVE.includes(c.status) && !c.enrolmentClosed;

  const check = async () => {
    if (!token) return;
    setBusy(true); setMsg(null); setPv(null);
    try { setPv(await campaignApi.inventoryPreview(token, c.gymId, c.id, Number(next))); }
    catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (!token || !pv) return;
    setBusy(true); setMsg(null);
    try { const saved = await campaignApi.increaseInventory(token, c.gymId, c.id, c.version, pv.revisedInventory); setPv(null); setNext(''); setMsg({ tone: 'success', text: tx('pc.o.add.done', { total: saved.inventoryTotal }) }); await onChanged(); }
    catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); }
    finally { setBusy(false); }
  };
  const rows: [string, number, string][] = [
    ['total', inv.total, 'pc.o.inv.total'], ['committed', inv.committed, 'pc.o.inv.committed'], ['available', inv.available, 'pc.o.inv.available'],
    ['reserved', inv.reservedProgressing, 'pc.o.inv.reserved'], ['issued', inv.issuedOutstanding, 'pc.o.inv.issued'], ['review', inv.underReview, 'pc.o.inv.review'],
    ['redeemed', inv.redeemed, 'pc.o.inv.redeemed'],
  ];
  return (
    <Section title={tx('pc.o.inv.title')} id="pc-o-inv">
      {warning && <Alert tone={warning === 'low' ? 'info' : 'warning'}><span data-testid="pc-o-inv-warn" data-level={warning}>{tx(`pc.o.inv.warn.${warning}`)}</span></Alert>}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([k, v, label]) => (
          <div key={k} className={`flex items-baseline justify-between gap-3 border-b border-[var(--color-border-secondary)] py-1.5 ${k === 'committed' || k === 'available' ? 'font-semibold' : ''}`} data-testid={`pc-o-inv-${k}`}>
            <dt>{tx(label)}</dt><dd className="tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="pc-o-inv-explain">{tx('pc.o.inv.explain')}</p>
      {(inv.released + inv.expired + inv.voided) > 0 && <p className="text-xs text-[var(--color-fg-tertiary)]">{tx('pc.o.inv.ended', { released: inv.released, expired: inv.expired, voided: inv.voided })}</p>}
      {outstanding > 0 && <div className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3" data-testid="pc-o-outstanding">
        <p className="font-semibold">{tx('pc.o.inv.outstanding')}</p>
        <p className="text-sm">{tx('pc.o.inv.outstanding.body', { n: outstanding })}</p>
      </div>}
      {msg && <Alert tone={msg.tone}><span data-testid="pc-o-inv-msg">{msg.text}</span></Alert>}
      {LIVE.includes(c.status) && (c.enrolmentClosed
        ? <p className="text-sm" data-testid="pc-o-add-closed">{tx('pc.o.add.closed')}</p>
        : !caps.includes('campaign.inventory') ? <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="pc-o-add-owner">{tx('pc.o.add.ownerOnly')}</p>
          : canAdd && <div className="space-y-3 border-t border-[var(--color-border-secondary)] pt-3">
            <h3 className="font-semibold">{tx('pc.o.add.title')}</h3>
            <div className="flex flex-wrap items-end gap-3">
              <Field label={tx('pc.o.add.new')} hint={tx('pc.o.add.hint', { total: c.inventoryTotal })}>
                <Input type="number" inputMode="numeric" min={c.inventoryTotal + 1} value={next} onChange={e => { setNext(e.target.value); setPv(null); }} className="max-w-40" data-testid="pc-o-add-input" />
              </Field>
              <Button variant="secondary" loading={busy && !pv} disabled={!next} onClick={() => void check()} data-testid="pc-o-add-check">{tx('pc.o.add.check')}</Button>
            </div>
            {pv && <div className="space-y-2 rounded-[var(--radius-md)] bg-[var(--color-bg-secondary)] p-3 text-sm" data-testid="pc-o-add-preview" data-allowed={pv.allowed ? 'yes' : 'no'}>
              <p>{tx('pc.o.add.existing')}: <strong>{pv.existingInventory}</strong> · {tx('pc.o.add.additional')}: <strong>{pv.additional}</strong> · {tx('pc.o.add.revised')}: <strong>{pv.revisedInventory}</strong></p>
              <p>{tx('pc.o.add.cost')}: <strong data-testid="pc-o-add-cost">{money(pv.incrementalMaxCostTzs)}</strong></p>
              <p>{tx('pc.o.add.revisedCost')}: <strong>{money(pv.revisedMaxCostTzs)}</strong></p>
              <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.l.costNote')}</p>
              {pv.allowed
                ? <Button loading={busy} onClick={() => void add()} data-testid="pc-o-add-go">{tx('pc.o.add.go')}</Button>
                : <Alert tone="warning"><span data-testid="pc-o-add-refusal" data-refusal={pv.refusal ?? ''}>{tx(`pc.o.add.r.${pv.refusal}`)}</span></Alert>}
            </div>}
          </div>)}
    </Section>
  );
}

/** Items 13–14: pause with a structured reason; resume your own pause; a FitFlex hold is explained, never offered. */
function PausePanel({ c, settings, tx, onChanged }: { c: Campaign; settings: Settings; tx: Tx; onChanged: () => Promise<void> }) {
  const { token } = useApp();
  const [cat, setCat] = useState(''); const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<Msg>(null);
  const caps = settings.you.capabilities;
  const cats = settings.pauseReasonCategories ?? [];
  const act = async (what: 'pause' | 'resume') => {
    if (!token) return;
    setBusy(true); setMsg(null);
    try {
      if (what === 'pause') await campaignApi.pause(token, c.gymId, c.id, { version: c.version, reasonCategory: cat, reason: reason.trim() });
      else await campaignApi.resume(token, c.gymId, c.id, c.version);
      setMsg({ tone: 'success', text: tx(what === 'pause' ? 'pc.o.pause.done' : 'pc.o.resume.done') }); setCat(''); setReason('');
      await onChanged();
    } catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); }
    finally { setBusy(false); }
  };
  if (c.status === 'paused') {
    return (
      <Section title={tx('pc.o.pause.title')} id="pc-o-pause">
        {msg && <Alert tone={msg.tone}><span data-testid="pc-o-pause-msg">{msg.text}</span></Alert>}
        {c.holdBy === 'admin' || c.holdBy === 'system'
          ? <p className="text-sm" data-testid="pc-o-resume-fitflex">{tx('pc.o.resume.fitflex')}</p>
          : caps.includes('campaign.resume') && <Button loading={busy} onClick={() => void act('resume')} data-testid="pc-o-resume">{tx('pc.o.resume.go')}</Button>}
      </Section>
    );
  }
  if (c.status !== 'active' || !caps.includes('campaign.pause')) return msg ? <Alert tone={msg.tone}><span data-testid="pc-o-pause-msg">{msg.text}</span></Alert> : null;
  const ready = !!cat && reason.trim().length >= 3 && reason.trim().length <= 500;
  return (
    <Section title={tx('pc.o.pause.title')} id="pc-o-pause">
      <p className="text-sm">{tx('pc.o.pause.body')}</p>
      {msg && <Alert tone={msg.tone}><span data-testid="pc-o-pause-msg">{msg.text}</span></Alert>}
      <Field label={tx('pc.o.pause.category')} required>
        <Select value={cat} onChange={e => setCat(e.target.value)} data-testid="pc-o-pause-cat" className="max-w-md">
          <option value="">{tx('pc.o.choose')}</option>
          {cats.map(k => <option key={k} value={k}>{tx(`pc.l.pc.${k}`)}</option>)}
        </Select>
      </Field>
      <Field label={tx('pc.o.pause.reason')} hint={tx('pc.o.pause.reason.hint')} required>
        <Textarea value={reason} maxLength={500} onChange={e => setReason(e.target.value)} rows={2} data-testid="pc-o-pause-reason" />
      </Field>
      {settings.you.role !== 'owner' && <p className="text-xs text-[var(--color-fg-tertiary)]">{tx('pc.o.pause.manager')}</p>}
      <Button variant="secondary" loading={busy} disabled={!ready} onClick={() => void act('pause')} data-testid="pc-o-pause-go">{tx('pc.o.pause.go')}</Button>
    </Section>
  );
}

/** D-R107/D-R110 (items 19–20): what closing would do, pause or close, category and reason, then an irreversible confirmation. */
function ClosurePanel({ c, settings, tx, onChanged, onDone, open }: { c: Campaign; settings: Settings; tx: Tx; onChanged: () => Promise<void>; onDone: (t: string) => void; open: boolean }) {
  const { token, locale } = useApp();
  const [pv, setPv] = useState<ClosurePreview | null>(null); const [loading, setLoading] = useState(false);
  const [cat, setCat] = useState(''); const [reason, setReason] = useState(''); const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<Msg>(null);
  const isOwner = settings.you.capabilities.includes('campaign.close_enrolment');
  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true); setMsg(null);
    try { setPv(await campaignApi.closurePreview(token, c.gymId, c.id)); }
    catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); }
    finally { setLoading(false); }
  }, [token, c.gymId, c.id, tx]);
  useEffect(() => { if (open) void load(); }, [open, load]);
  const ref = useCallback((el: HTMLElement | null) => { if (el && open) el.scrollIntoView({ block: 'start' }); }, [open]);

  const min = cat === 'other' ? (pv?.otherExplanationMin ?? 20) : 3;
  const ready = !!pv?.canClose && !!cat && reason.trim().length >= min && sure;
  const close = async () => {
    if (!token || !pv) return;
    setBusy(true); setMsg(null);
    try {
      await campaignApi.closeEnrolment(token, c.gymId, c.id, { version: c.version, previewCommitted: pv.committed, confirm: true, reasonCategory: cat, reason: reason.trim(),
        pauseConsidered: pv.pauseRecommendedFor.includes(cat) ? true : undefined });
      onDone(tx('pc.o.close.done', { date: fmtLastDay(pv.earningEndsAt, locale) }));
      await onChanged();
    } catch (e) {
      const x = explain(e, tx);
      const stale = x.code === 'preview_stale' || x.code === 'version_conflict';
      // D-R107: a stale picture is never closed on. Fresh figures first, then say why, and ask for the confirmation again.
      if (stale) { setSure(false); await onChanged(); await load(); }
      setMsg({ tone: 'error', text: stale ? tx('pc.o.close.stale') : x.message });
    } finally { setBusy(false); }
  };
  return (
    <section ref={ref} aria-labelledby="pc-o-close-h">
      <Section title={tx('pc.o.close.title')} id="pc-o-close">
        <p className="text-sm">{tx('pc.o.close.lead')}</p>
        {msg && <Alert tone={msg.tone}><span data-testid="pc-o-close-msg">{msg.text}</span></Alert>}
        {!pv && <Button variant="secondary" loading={loading} onClick={() => void load()} data-testid="pc-o-close-open">{tx('pc.o.close.open')}</Button>}
        {pv && <div className="space-y-4" data-testid="pc-o-close-preview" data-can={pv.canClose ? 'yes' : 'no'}>
          <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.o.close.asOf', { time: fmtTime(pv.asOf, locale) })}</p>
          {pv.refusal && <Alert tone="warning"><span data-testid="pc-o-close-refusal">{tx(`pc.o.close.refusal.${pv.refusal}`)}</span></Alert>}
          <p className="font-medium" data-testid="pc-o-close-deadline">{tx('pc.o.close.deadline', { date: fmtLastDay(pv.earningEndsAt, locale) })}</p>
          <div>
            <h3 className="mb-1 font-semibold">{tx('pc.o.close.cards')}</h3>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {CARD_ORDER.filter(k => k === 'activeEnrolments' || pv.cards[k] > 0 || ['zeroProgress', 'issuedOutstanding', 'underReview'].includes(k)).map(k => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-b border-[var(--color-border-secondary)] py-1" data-testid={`pc-o-card-${k}`}>
                  <dt>{tx(`pc.o.c.${k}`)}</dt><dd className="tabular-nums">{pv.cards[k]}</dd>
                </div>
              ))}
            </dl>
            {pv.estimatedOutstandingCostTzs !== null && <p className="mt-2 text-sm">{tx('pc.o.close.cost')}: <strong>{formatTzs(pv.estimatedOutstandingCostTzs, locale)}</strong></p>}
          </div>
          <div>
            <h3 className="mb-1 font-semibold">{tx('pc.o.close.what')}</h3>
            <ul className="list-disc space-y-1 ps-5 text-sm" data-testid="pc-o-close-effects">{pv.effects.map(e => <li key={e} data-effect={e}>{tx(`pc.o.fx.${e}`)}</li>)}</ul>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3" data-testid="pc-o-close-vs">
            <p className="font-semibold">{tx('pc.o.close.vs')}</p>
            <p className="text-sm">{tx('pc.o.close.vs.body')}</p>
          </div>
          {!isOwner ? <Alert tone="info"><span data-testid="pc-o-close-owner">{tx('pc.o.close.ownerOnly')}</span></Alert> : pv.canClose && <div className="space-y-3">
            <Field label={tx('pc.o.close.category')} required>
              <Select value={cat} onChange={e => setCat(e.target.value)} data-testid="pc-o-close-cat" className="max-w-md">
                <option value="">{tx('pc.o.choose')}</option>
                {pv.reasonCategories.map(k => <option key={k} value={k}>{tx(`pc.o.cc.${k}`)}</option>)}
              </Select>
            </Field>
            {pv.pauseRecommendedFor.includes(cat) && <Alert tone="warning"><span data-testid="pc-o-close-pausefirst">{tx('pc.o.close.pauseFirst')}</span></Alert>}
            <Field label={tx('pc.o.close.reason')} hint={cat === 'other' ? tx('pc.o.close.reason.other', { min: pv.otherExplanationMin }) : undefined} required>
              <Textarea value={reason} maxLength={500} rows={2} onChange={e => setReason(e.target.value)} data-testid="pc-o-close-reason" />
            </Field>
            <Checkbox checked={sure} onChange={e => setSure(e.target.checked)} label={tx('pc.o.close.confirm')} data-testid="pc-o-close-sure" />
            <div className="flex flex-wrap gap-2">
              <Button variant="destructive" loading={busy} disabled={!ready} onClick={() => void close()} data-testid="pc-o-close-go">{tx('pc.o.close.go')}</Button>
              <Button variant="secondary" onClick={() => { setPv(null); setSure(false); }}>{tx('pc.o.cancelAction')}</Button>
            </div>
          </div>}
        </div>}
      </Section>
    </section>
  );
}

/** Items 21–22: cancel only when no member is committed; otherwise the server's answer points to closing enrolment. */
function CancelPanel({ c, settings, tx, onChanged, onDone, onUseClose }: { c: Campaign; settings: Settings; tx: Tx; onChanged: () => Promise<void>; onDone: (t: string) => void; onUseClose: () => void }) {
  const { token } = useApp();
  const [pv, setPv] = useState<CancelPreview | null>(null); const [loading, setLoading] = useState(false);
  const [reason, setReason] = useState(''); const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<Msg>(null);
  if (!settings.you.capabilities.includes('campaign.cancel')) return null;
  const load = async () => {
    if (!token) return;
    setLoading(true); setMsg(null);
    try { setPv(await campaignApi.cancelPreview(token, c.gymId, c.id)); }
    catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); }
    finally { setLoading(false); }
  };
  const go = async () => {
    if (!token || !pv) return;
    setBusy(true); setMsg(null);
    try { await campaignApi.cancel(token, c.gymId, c.id, { version: c.version, reason: reason.trim(), previewCommitted: pv.committed }); onDone(tx('pc.o.cancel.done')); await onChanged(); }
    catch (e) { setMsg({ tone: 'error', text: explain(e, tx).message }); setSure(false); }
    finally { setBusy(false); }
  };
  return (
    <Section title={tx('pc.o.cancel.title')} id="pc-o-cancel">
      <p className="text-sm">{tx('pc.o.cancel.lead')}</p>
      {msg && <Alert tone={msg.tone}><span data-testid="pc-o-cancel-msg">{msg.text}</span></Alert>}
      {!pv ? <Button variant="secondary" loading={loading} onClick={() => void load()} data-testid="pc-o-cancel-open">{tx('pc.o.cancel.open')}</Button> : <div className="space-y-3" data-testid="pc-o-cancel-preview" data-outcome={pv.outcome}>
        <ul className="list-disc space-y-1 ps-5 text-sm">{pv.effects.map(e => <li key={e} data-effect={e}>{tx(`pc.o.fx.${e}`)}</li>)}</ul>
        {pv.outcome === 'use_close_enrolment' && pv.alternative === 'close_enrolment' && ['active', 'paused'].includes(c.status) &&
          <Button variant="secondary" onClick={() => { setPv(null); onUseClose(); }} data-testid="pc-o-cancel-useclose">{tx('pc.o.cancel.useClose')}</Button>}
        {pv.canCancel && <>
          <Field label={tx('pc.o.cancel.reason')} required>
            <Textarea value={reason} maxLength={500} rows={2} onChange={e => setReason(e.target.value)} data-testid="pc-o-cancel-reason" />
          </Field>
          <Checkbox checked={sure} onChange={e => setSure(e.target.checked)} label={tx('pc.o.cancel.confirm')} data-testid="pc-o-cancel-sure" />
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" loading={busy} disabled={!sure || reason.trim().length < 3} onClick={() => void go()} data-testid="pc-o-cancel-go">{tx('pc.o.cancel.go')}</Button>
            <Button variant="secondary" onClick={() => { setPv(null); setSure(false); }}>{tx('pc.o.cancel.keep')}</Button>
          </div>
        </>}
      </div>}
    </Section>
  );
}
