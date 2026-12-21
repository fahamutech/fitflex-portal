'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, Field, Input, KeyValueList, Radio, Textarea } from '@/components/shared';
import { QrScanner, type QrScannerState } from '@/components/qr-scanner';
import {
  classifyInput, eatStamp, errorCode, errorKey, isOff, newKey, outcomeUnknown, partnerApi, pendingStore, pick,
  UNAVAILABLE_REASONS, type Redemption, type Validation,
} from '@/lib/loyalty-partner';
import { useTx } from './text';

type Step =
  | { s: 'input' }
  | { s: 'checking' }
  | { s: 'valid'; v: Validation; until: number; key: string }
  | { s: 'confirming'; v: Validation; until: number; key: string }
  | { s: 'pending'; v: Validation | null; validationId: string; key: string; at: string; recovered?: boolean }
  | { s: 'success'; r: Redemption; v: Validation | null; already: boolean }
  | { s: 'unavailable'; v: Validation; until: number; key: string }
  | { s: 'unavailableDone'; already: boolean; protectedExpiry: string | null }
  | { s: 'expired' }
  | { s: 'perm' };

/**
 * M6E.2–M6E.5: the counter. One box takes a typed 6-digit code or a USB/keyboard-wedge scanner (which types the QR text
 * and presses Enter); the camera is optional. The credential lives only in this component's memory for the one request:
 * the box is emptied as soon as it is sent. Nothing is ever confirmed without a press of "Confirm redemption".
 */
export function Redeem({ gymId, gymName, reception, onOutage, onShowHistory, onReportMistake }: {
  gymId: string; gymName: string; reception: boolean; onOutage: (off: boolean) => void; onShowHistory: () => void; onReportMistake: () => void;
}) {
  const { token, locale } = useApp(); const tx = useTx();
  const [step, setStep] = useState<Step>({ s: 'input' });
  const [text, setText] = useState(''); const [problem, setProblem] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null);
  const [camera, setCamera] = useState(false); const [camState, setCamState] = useState<QrScannerState>('idle');
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null); const cardRef = useRef<HTMLHeadingElement>(null); const busy = useRef(false);
  const lastSent = useRef<{ raw: string; at: number } | null>(null);
  const prevGym = useRef(gymId); const open = useRef<{ gymId: string; id: string } | null>(null);

  // M6E.4 refresh recovery: a confirmation sent before a reload is shown first, never silently dropped or repeated.
  useEffect(() => {
    const p = pendingStore.read();
    if (p) setStep({ s: 'pending', v: null, validationId: p.validationId, key: p.idempotencyKey, at: p.gymId, recovered: true });
  }, []);

  // M6E.3: a gym change ends an open check at the old gym (best effort) and starts clean.
  useEffect(() => {
    if (prevGym.current === gymId) return;
    const was = open.current; prevGym.current = gymId; open.current = null;
    if (was && token) partnerApi.cancel(token, was.gymId, was.id).catch(() => {});
    if (was) setNotice(tx('pr.gym.changed'));
    // An unanswered confirmation stays on screen (it belongs to the old gym and is retried there), anything else is cleared.
    setStep(s => (s.s === 'pending' ? s : { s: 'input' })); setProblem(null); setText('');
  }, [gymId, token, tx]);
  // Leaving the page or signing out ends the open check too.
  useEffect(() => () => { const was = open.current; if (was && token) partnerApi.cancel(token, was.gymId, was.id).catch(() => {}); }, [token]);

  const live = step.s === 'valid' || step.s === 'confirming' || step.s === 'unavailable';
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  useEffect(() => {
    if ((step.s === 'valid' || step.s === 'unavailable') && now >= step.until) { open.current = null; setStep({ s: 'expired' }); }
  }, [now, step]);
  useEffect(() => { if (step.s !== 'input' && step.s !== 'checking') cardRef.current?.focus(); }, [step.s]);
  const backToInput = useCallback(() => { setStep({ s: 'input' }); setProblem(null); setTimeout(() => inputRef.current?.focus(), 0); }, []);

  /** `camera`: the same QR still in front of the lens is read again and again, so a repeat within 3 s is ignored. Typed and
   *  scanner input is only ever refused while a check is already running (re-trying a code after an error is normal). */
  const check = useCallback(async (raw: string, camera = false) => {
    const value = raw.trim(); setText('');
    if (!token || !value) return;
    if (busy.current) { setProblem(tx('pr.scan.duplicate')); return; }
    if (camera && lastSent.current && lastSent.current.raw === value && Date.now() - lastSent.current.at < 3000) return;
    const kind = classifyInput(value);
    if (kind === 'membership' || kind === 'event_ticket' || kind === 'other') { setProblem(tx(`pr.scan.${kind}`)); return; }
    if (kind === 'code' && !/^\d{6}$/.test(value)) { setProblem(tx('pr.in.short')); return; }
    busy.current = true; lastSent.current = { raw: value, at: Date.now() }; setProblem(null); setNotice(null); setCamera(false); setStep({ s: 'checking' });
    try {
      const v = await partnerApi.validate(token, gymId, kind === 'reward' ? { token: value } : { code: value });
      open.current = { gymId, id: v.id }; onOutage(false);
      setStep({ s: 'valid', v, until: Date.now() + Math.max(1, v.ttlSeconds ?? 120) * 1000, key: newKey() }); setNow(Date.now());
    } catch (e) {
      if (isOff(e) || errorCode(e) === 'redemption_paused' || errorCode(e) === 'redemption_unavailable') onOutage(true);
      if (errorCode(e) === 'not_allowed') { setStep({ s: 'perm' }); return; }
      setStep({ s: 'input' }); setProblem(tx(errorKey(e)));
      setTimeout(() => inputRef.current?.focus(), 0);
    } finally { busy.current = false; }
  }, [token, gymId, tx, onOutage]);

  const confirm = useCallback(async (v: Validation | null, validationId: string, key: string, until?: number, at: string = gymId) => {
    if (!token || busy.current) return;
    busy.current = true;
    pendingStore.write({ gymId: at, validationId, idempotencyKey: key, at: Date.now() });
    if (v && until) setStep({ s: 'confirming', v, until, key });
    try {
      const r = await partnerApi.confirm(token, at, { validationId, idempotencyKey: key });
      pendingStore.clear(); open.current = null;
      setStep({ s: 'success', r: r.redemption, v, already: !!r.idempotent });
    } catch (e) {
      if (outcomeUnknown(e)) { setStep({ s: 'pending', v, validationId, key, at }); return; }
      pendingStore.clear(); open.current = null;
      const c = errorCode(e);
      if (c === 'not_allowed') { setStep({ s: 'perm' }); return; }
      if (c === 'validation_expired' || c === 'validation_ended' || c === 'validation_not_found') { setStep({ s: 'expired' }); setProblem(tx(errorKey(e))); return; }
      if (isOff(e) || c === 'redemption_paused' || c === 'redemption_unavailable') onOutage(true);
      setStep({ s: 'input' }); setProblem(tx(errorKey(e)));
    } finally { busy.current = false; }
  }, [token, gymId, tx, onOutage]);

  const cancel = async (id: string) => {
    open.current = null; backToInput(); setNotice(tx('pr.cancelled'));
    if (token) partnerApi.cancel(token, gymId, id).catch(() => {});
  };

  const left = live ? Math.max(0, Math.ceil(((step as { until: number }).until - now) / 1000)) : 0;
  const mm = Math.floor(left / 60); const ss = left % 60;
  const big = reception ? 'text-lg' : '';

  return (
    <div className="space-y-4" data-testid="pr-redeem">
      <div role="status" aria-live="polite" className="sr-only" data-testid="pr-announce">
        {step.s === 'success' ? tx('pr.success.handover') : step.s === 'valid' ? tx('pr.v.title') : step.s === 'pending' ? tx('pr.pending.title') : step.s === 'expired' ? tx('pr.v.expired.title') : ''}
      </div>
      {notice && <Alert tone="info"><span data-testid="pr-notice">{notice}</span></Alert>}

      {(step.s === 'input' || step.s === 'checking') && (
        <Card className="p-5">
          <h2 className="mb-1 text-lg font-semibold">{tx('pr.in.title')}</h2>
          <p className="mb-4 text-sm text-[var(--color-fg-secondary)]">{tx('pr.in.help')}</p>
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); check(text); }} autoComplete="off">
            <div className={reception ? 'w-full sm:max-w-md' : 'w-full sm:max-w-sm'}>
              <Field label={tx('pr.in.label')} hint={tx('pr.in.hint')} error={problem ?? undefined}>
                <Input ref={inputRef} value={text} onChange={e => setText(e.target.value)} autoFocus spellCheck={false} autoCapitalize="off" autoCorrect="off"
                  autoComplete="off" disabled={step.s === 'checking'} className={reception ? 'h-14 text-2xl tracking-widest' : ''} data-testid="pr-code" name="pr-credential" />
              </Field>
            </div>
            <Button type="submit" size={reception ? 'lg' : 'md'} loading={step.s === 'checking'} disabled={!text.trim()} data-testid="pr-check">
              {step.s === 'checking' ? tx('pr.in.checking') : tx('pr.in.check')}
            </Button>
            <Button type="button" variant="secondary" size={reception ? 'lg' : 'md'} onClick={() => setCamera(c => !c)} aria-pressed={camera} data-testid="pr-camera">
              {camera ? tx('pr.cam.stop') : tx('pr.cam.start')}
            </Button>
          </form>
          {camera && <div className="mt-4 max-w-sm">
            <QrScanner active={camera} onDecode={t => check(t, true)} onState={setCamState} cooldownMs={3000} previewLabel={tx('pr.cam.preview')} offLabel={tx('pr.cam.off')} />
            {camState === 'denied' && <Alert tone="warning" className="mt-2">{tx('pr.cam.denied')}</Alert>}
            {(camState === 'unsupported' || camState === 'insecure' || camState === 'no_camera' || camState === 'error') && <Alert tone="warning" className="mt-2">{tx('pr.cam.unavailable')}</Alert>}
          </div>}
        </Card>
      )}

      {(step.s === 'valid' || step.s === 'confirming') && (
        <Card className="p-5" data-testid="pr-valid">
          <h2 ref={cardRef} tabIndex={-1} className="text-lg font-semibold outline-none">{tx('pr.v.title')}</h2>
          <p className="mb-3 text-sm text-[var(--color-fg-secondary)]">{tx('pr.v.notYet')}</p>
          <KeyValueList items={[
            { label: tx('pr.v.reward'), value: <span data-testid="pr-valid-reward">{pick(step.v.reward.name, locale)}</span> },
            { label: tx('pr.v.member'), value: <span data-testid="pr-valid-member">{step.v.member.displayName ?? '—'}</span> },
            ...(step.v.reward.issuingGym ? [{ label: tx('pr.v.issuedBy'), value: step.v.reward.issuingGym }] : []),
            ...(step.v.reward.validUntil ? [{ label: tx('pr.v.validUntil'), value: eatStamp(step.v.reward.validUntil, locale) }] : []),
            ...(pick(step.v.reward.conditions, locale) ? [{ label: tx('pr.v.conditions'), value: pick(step.v.reward.conditions, locale) }] : []),
          ]} />
          <p className="mt-3 text-sm font-medium tabular-nums" data-testid="pr-ttl">
            <span aria-hidden>{tx('pr.v.left', { t: `${mm}:${String(ss).padStart(2, '0')}` })}</span>
            <span className="sr-only">{tx('pr.v.leftSpoken', { m: mm, s: ss })}</span>
          </p>
          <p className="mt-1 text-sm text-[var(--color-fg-secondary)]">{tx('pr.v.ready')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" size={reception ? 'lg' : 'md'} loading={step.s === 'confirming'} onClick={() => confirm(step.v, step.v.id, step.key, step.until)} data-testid="pr-confirm">
              {step.s === 'confirming' ? tx('pr.confirming') : tx('pr.confirm')}
            </Button>
            <Button type="button" variant="secondary" size={reception ? 'lg' : 'md'} disabled={step.s === 'confirming'} onClick={() => setStep({ s: 'unavailable', v: step.v, until: step.until, key: step.key })} data-testid="pr-unavailable">{tx('pr.unavailable')}</Button>
            <Button type="button" variant="ghost" size={reception ? 'lg' : 'md'} disabled={step.s === 'confirming'} onClick={() => cancel(step.v.id)} data-testid="pr-cancel">{tx('pr.cancel')}</Button>
          </div>
        </Card>
      )}

      {step.s === 'unavailable' && <Unavailable v={step.v} gymId={gymId} heading={cardRef} secondsLeft={left}
        onBack={() => setStep({ s: 'valid', v: step.v, until: step.until, key: step.key })}
        onDone={(already, protectedExpiry) => { open.current = null; setStep({ s: 'unavailableDone', already, protectedExpiry }); }}
        onEnded={msg => { open.current = null; setStep({ s: 'expired' }); setProblem(msg); }} />}

      {step.s === 'pending' && (
        <Card className="p-5" data-testid="pr-pending">
          <Alert tone="warning">
            <h2 ref={cardRef} tabIndex={-1} className="font-semibold outline-none">{tx('pr.pending.title')}</h2>
            <p>{step.recovered ? tx('pr.pending.recovered') : tx('pr.pending.body')}</p>
          </Alert>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" size={reception ? 'lg' : 'md'} onClick={() => confirm(step.v, step.validationId, step.key, undefined, step.at)} data-testid="pr-pending-retry">{step.recovered ? tx('pr.pending.recoverCheck') : tx('pr.pending.retry')}</Button>
            {step.recovered && <Button type="button" variant="ghost" onClick={() => { pendingStore.clear(); backToInput(); }} data-testid="pr-pending-forget">{tx('pr.pending.recoverForget')}</Button>}
          </div>
        </Card>
      )}

      {step.s === 'success' && (
        <Card className="p-5" data-testid="pr-success">
          <div className="flex items-start gap-3">
            <span role="img" aria-label={tx('pr.success.icon')} data-testid="pr-success-icon" className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-success-50)] text-[var(--color-success-700)]">
              <svg aria-hidden viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </span>
            <h2 ref={cardRef} tabIndex={-1} className={`font-semibold outline-none ${reception ? 'text-xl' : 'text-lg'}`} data-testid="pr-success-handover">{tx('pr.success.handover')}</h2>
          </div>
          {step.already && <Alert tone="info" className="mt-3">{tx('pr.success.already')}</Alert>}
          <KeyValueList className={`mt-4 ${big}`} items={[
            ...(step.v ? [{ label: tx('pr.v.reward'), value: pick(step.v.reward.name, locale) }, { label: tx('pr.v.member'), value: step.v.member.displayName ?? '—' }] : []),
            { label: tx('pr.gym'), value: gymName },
            { label: tx('pr.success.reference'), value: <span className="tabular-nums" data-testid="pr-success-ref">{step.r.reference}</span> },
            { label: tx('pr.success.when'), value: <span data-testid="pr-success-when">{eatStamp(step.r.confirmedAt, locale)}</span> },
          ]} />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" size={reception ? 'lg' : 'md'} onClick={backToInput} data-testid="pr-next">{tx('pr.success.next')}</Button>
            <Button type="button" variant="secondary" onClick={onShowHistory}>{tx('pr.success.history')}</Button>
            <Button type="button" variant="ghost" onClick={onReportMistake}>{tx('pr.success.mistake')}</Button>
          </div>
        </Card>
      )}

      {step.s === 'unavailableDone' && (
        <Card className="p-5" data-testid="pr-unavailable-done">
          <h2 ref={cardRef} tabIndex={-1} className="text-lg font-semibold outline-none">{tx('pr.un.done.title')}</h2>
          <p className="mt-1 text-sm">{tx('pr.un.done.body')}</p>
          {step.already && <Alert tone="info" className="mt-3"><span data-testid="pr-unavailable-already">{tx('pr.un.already')}</span></Alert>}
          {step.protectedExpiry && <p className="mt-2 text-sm" data-testid="pr-protected">{tx('pr.un.protected', { date: eatStamp(step.protectedExpiry, locale) })}</p>}
          <Button type="button" className="mt-4" size={reception ? 'lg' : 'md'} onClick={backToInput} data-testid="pr-next">{tx('pr.success.next')}</Button>
        </Card>
      )}

      {step.s === 'expired' && (
        <Card className="p-5" data-testid="pr-expired">
          <h2 ref={cardRef} tabIndex={-1} className="text-lg font-semibold outline-none">{tx('pr.v.expired.title')}</h2>
          <p className="mt-1 text-sm">{problem ?? tx('pr.v.expired.body')}</p>
          <Button type="button" className="mt-4" size={reception ? 'lg' : 'md'} onClick={backToInput} data-testid="pr-again">{tx('pr.v.again')}</Button>
        </Card>
      )}

      {step.s === 'perm' && (
        <Alert tone="error"><h2 ref={cardRef} tabIndex={-1} className="font-semibold outline-none" data-testid="pr-perm">{tx('pr.permChanged')}</h2></Alert>
      )}
    </div>
  );
}

function Unavailable({ v, gymId, heading, secondsLeft, onBack, onDone, onEnded }: {
  v: Validation; gymId: string; heading: React.RefObject<HTMLHeadingElement | null>; secondsLeft: number;
  onBack: () => void; onDone: (already: boolean, protectedExpiry: string | null) => void; onEnded: (msg: string) => void;
}) {
  const { token } = useApp(); const tx = useTx();
  const [reason, setReason] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null); const [sending, setSending] = useState(false);
  const noteNeeded = reason === 'other' && note.trim().length < 3;
  const send = async () => {
    if (!token || !reason || noteNeeded) { setErr(noteNeeded ? tx('pr.un.noteRequired') : tx('pr.un.reason')); return; }
    setSending(true); setErr(null);
    try {
      const r = await partnerApi.unavailable(token, gymId, v.id, { reason, ...(note.trim() ? { note: note.trim() } : {}) });
      onDone(!!r.alreadyReported, r.protectedExpiry?.expiresAt ?? null);
    } catch (e) {
      const c = errorCode(e);
      if (c === 'validation_expired' || c === 'validation_ended' || c === 'validation_not_found') onEnded(tx(errorKey(e)));
      else setErr(tx(errorKey(e)));
    } finally { setSending(false); }
  };
  return (
    <Card className="p-5" data-testid="pr-unavailable-form">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">{tx('pr.un.title')}</h2>
      <p className="mb-3 text-sm">{tx('pr.un.body')}</p>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{tx('pr.un.reason')}</legend>
        {UNAVAILABLE_REASONS.map(r => <Radio key={r} name="pr-unavailable-reason" value={r} checked={reason === r} onChange={() => setReason(r)} label={tx(`pr.un.reason.${r}`)} data-testid={`pr-unavailable-${r}`} />)}
      </fieldset>
      <div className="mt-3 max-w-lg"><Field label={tx('pr.un.note')} error={reason === 'other' && err ? err : undefined}>
        <Textarea value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={3} data-testid="pr-unavailable-note" />
      </Field></div>
      {err && reason !== 'other' && <Alert tone="error" className="mt-2">{err}</Alert>}
      <p className="mt-2 text-sm tabular-nums text-[var(--color-fg-secondary)]">{tx('pr.v.leftSpoken', { m: Math.floor(secondsLeft / 60), s: secondsLeft % 60 })}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="destructive" loading={sending} onClick={send} data-testid="pr-unavailable-send">{tx('pr.un.send')}</Button>
        <Button type="button" variant="ghost" disabled={sending} onClick={onBack}>{tx('pr.un.back')}</Button>
      </div>
    </Card>
  );
}
