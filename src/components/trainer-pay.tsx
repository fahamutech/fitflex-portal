'use client';
// Paying a trainer pass from the trainer workspace (flag NEXT_PUBLIC_TRAINER_PAY). A pass is paid only when the server
// says so: this starts a mobile-money prompt (AzamPay) and then reads the result back from the server's refresh
// route. Nothing here marks anything paid. Mobile money only: bank checkout and AzamPay's payment page are not offered.
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { money } from '@/lib/admin-utils';
import type { MessageKey } from '@/lib/i18n';
import { MOMO_WALLETS, momoWalletGuess, type MemberCode, type MomoWallet } from '@/lib/member-api';
import { trainerPay, type PayOptions, type PayState } from '@/lib/trainer';
import { errorCode, fmt } from '@/lib/vendor';
import { errorKey } from '@/components/member/pay-panel';
import { Alert, Button, Field, Input, Select, Spinner } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { useApp } from '../../app/providers';

type Step = 'form' | 'waiting' | 'slow' | 'done' | 'failed' | 'held' | 'expired';
const POLL_MS = 4000;
const POLL_MAX = 45; // about three minutes, then "still waiting"
const RESULT: Partial<Record<Step, { title: MessageKey; body: MessageKey; tone: 'warning' | 'error' | 'info' }>> = {
  failed: { title: 'member.pay.failedTitle', body: 'member.pay.failedBody', tone: 'error' },
  held: { title: 'member.pay.heldTitle', body: 'member.pay.heldBody', tone: 'warning' },
  // `none`: the server gave the request back. It does not say whether the prompt was declined or ran out, so neither is claimed.
  expired: { title: 'member.pay.notDoneTitle', body: 'member.pay.notDoneBody', tone: 'warning' },
  slow: { title: 'member.pay.slowTitle', body: 'member.pay.slowBody', tone: 'info' },
};

export function TrainerPayDialog({ paymentId, amountTzs, gymName, options, defaultPhone, onClose }: {
  paymentId: string; amountTzs: number; gymName: string; options: PayOptions | null; defaultPhone: string;
  /** `changed` is true when the pass list may have changed (a prompt was sent, or the pass was paid). */
  onClose: (changed: boolean) => void;
}) {
  const { token, t } = useApp();
  const picksWallet = options?.provider === 'azampay';
  const [phone, setPhone] = useState(defaultPhone);
  const [wallet, setWallet] = useState<MomoWallet | ''>(() => momoWalletGuess(defaultPhone) ?? '');
  const [walletPicked, setWalletPicked] = useState(false);
  const [step, setStep] = useState<Step>('form');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const touched = useRef(false);
  const polls = useRef(0);
  const timer = useRef<number | null>(null);
  const lock = useRef(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; if (timer.current) window.clearTimeout(timer.current); }; }, []);

  const settle = (state: PayState) => {
    if (state === 'completed') setStep('done'); else if (state === 'failed') setStep('failed'); else if (state === 'held') setStep('held');
    // Declined or not answered in time: the server gave the request back, so it can be paid again.
    else if (state === 'none') setStep('expired'); else return false;
    return true;
  };
  async function check() {
    if (!token || !live.current) return;
    try { const r = await trainerPay.refresh(token, paymentId); if (!live.current || settle(r.state)) return; } catch { /* a failed check is tried again on the next tick */ }
    if (!live.current) return;
    polls.current += 1;
    if (polls.current >= POLL_MAX) { setStep('slow'); return; }
    timer.current = window.setTimeout(() => { void check(); }, POLL_MS);
  }
  const wait = () => { polls.current = 0; setStep('waiting'); timer.current = window.setTimeout(() => { void check(); }, POLL_MS); };
  const checkNow = () => { if (timer.current) window.clearTimeout(timer.current); polls.current = 0; setStep('waiting'); void check(); };

  async function send() {
    if (!token || lock.current) return;
    setError(null); setNote(null);
    if (!phone.trim()) return setError(t('member.err.invalid_phone'));
    if (picksWallet && !wallet) return setError(t('tr.pay.walletNeeded'));
    if (timer.current) window.clearTimeout(timer.current);
    lock.current = true; setBusy(true);
    try {
      const r = await trainerPay.mobileMoney(token, paymentId, phone.trim(), picksWallet ? wallet : null);
      touched.current = true;
      if (!settle(r.state)) wait();
    } catch (err) {
      if (err instanceof ApiError) { setError(t(errorKey((errorCode(err) ?? 'unknown') as MemberCode))); setStep('form'); }
      // No answer: the prompt may be on the phone. It is not sent again; the server is asked where the payment stands.
      else { touched.current = true; setNote(t('tr.pay.unknown')); wait(); }
    } finally { lock.current = false; setBusy(false); }
  }

  const close = () => { if (!busy) onClose(touched.current); };
  const amount = money(amountTzs);
  const result = RESULT[step];
  return (
    <Dialog open onClose={close} title={t('tr.pay.dialog')} testId="tr-pay" size="sm" sheetOnMobile>
      <div className="space-y-4 px-6 py-4" data-step={step} data-testid="tr-pay-body">
        <p className="text-lg font-semibold tabular-nums" data-testid="tr-pay-summary">{fmt(t('member.pay.summary'), { tier: fmt(t('tr.pay.what'), { gym: gymName }), amount })}</p>
        {options?.environment === 'sandbox' && <Alert tone="info"><span data-testid="tr-pay-sandbox">{t('member.pay.sandbox')}</span></Alert>}
        {note && <Alert tone="warning">{note}</Alert>}
        {step === 'form' && (
          <>
            <Field label={t('member.pay.phone')} hint={t('member.pay.phoneHint')} required>
              <Input type="tel" inputMode="tel" autoComplete="tel" value={phone} maxLength={20} data-testid="tr-pay-phone"
                onChange={e => { setPhone(e.target.value); setError(null); if (picksWallet && !walletPicked) setWallet(momoWalletGuess(e.target.value) ?? ''); }} />
            </Field>
            {picksWallet && (
              <Field label={t('member.pay.wallet')} required>
                <Select value={wallet} onChange={e => { setWallet(e.target.value as MomoWallet | ''); setWalletPicked(true); setError(null); }} data-testid="tr-pay-wallet">
                  <option value="">—</option>
                  {MOMO_WALLETS.map(w => <option key={w} value={w}>{w}</option>)}
                </Select>
              </Field>
            )}
            {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-pay-error">{error}</p>}
          </>
        )}
        {step === 'waiting' && (
          <div className="space-y-2" role="status" data-testid="tr-pay-waiting">
            <p className="font-medium">{t('member.pay.waitTitle')}</p>
            <p className="text-sm text-[var(--color-fg-tertiary)]">{fmt(t('member.pay.waitBody'), { amount, phone: phone.trim() })}</p>
            <p className="flex items-center gap-2 text-sm text-[var(--color-fg-tertiary)]"><Spinner className="h-4 w-4" />{t('member.pay.waitStatus')}</p>
          </div>
        )}
        {step === 'done' && (
          <div className="flex flex-col items-center gap-2 text-center" role="status" data-testid="tr-pay-done">
            <CheckCircle2 aria-hidden="true" className="h-12 w-12 text-[var(--color-success-600)]" />
            <p className="font-semibold">{t('member.pay.doneTitle')}</p>
            <p className="text-sm">{fmt(t('tr.pay.doneBody'), { gym: gymName })}</p>
          </div>
        )}
        {result && (
          <div data-testid={`tr-pay-${step}`}><Alert tone={result.tone}><span className="font-semibold">{t(result.title)}</span><span className="mt-1 block font-normal">{t(result.body)}</span></Alert></div>
        )}
      </div>
      <DialogFooter>
        {step === 'form' && <>
          <Button variant="secondary" className="min-h-11" onClick={close} disabled={busy}>{t('common.cancel')}</Button>
          <Button className="min-h-11" onClick={send} disabled={busy} data-testid="tr-pay-send">{busy && <Spinner className="h-4 w-4" />}{t(busy ? 'member.pay.sending' : 'member.pay.send')}</Button>
        </>}
        {(step === 'waiting' || step === 'slow') && <>
          <Button variant="secondary" className="min-h-11" onClick={close}>{t('tr.pay.close')}</Button>
          <Button className="min-h-11" onClick={checkNow} data-testid="tr-pay-check">{t('member.pay.checkNow')}</Button>
        </>}
        {(step === 'failed' || step === 'expired') && <>
          <Button variant="secondary" className="min-h-11" onClick={close}>{t('tr.pay.close')}</Button>
          <Button className="min-h-11" onClick={() => { setNote(null); setStep('form'); }} data-testid="tr-pay-again">{t('member.pay.tryAgain')}</Button>
        </>}
        {(step === 'done' || step === 'held') && <Button className="min-h-11" onClick={close} data-testid="tr-pay-close">{t('tr.pay.close')}</Button>}
      </DialogFooter>
    </Dialog>
  );
}
