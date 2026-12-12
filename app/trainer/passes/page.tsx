'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ApiError } from '@/lib/api';
import { money } from '@/lib/admin-utils';
import { TRAINER_PAY, TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { canPayTrainerPass, trainerApi, trainerGyms, trainerPay, type PayOptions, type TrainerPass } from '@/lib/trainer';
import { eatDay, errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, EmptyState, PageHeader, Spinner } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { TrainerPayDialog } from '@/components/trainer-pay';
import { useApp } from '../../providers';

type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
const REFUSALS: Record<string, MessageKey> = { not_cancellable: 'tr.ps.err.notCancellable', payment_in_progress: 'tr.ps.err.paying', not_found: 'tr.ps.err.notFound' };
const STATUS: Record<string, { key: MessageKey; tone: 'success' | 'warning' | 'danger' | 'gray' }> = {
  active: { key: 'tr.ps.status.active', tone: 'success' }, payment_pending: { key: 'tr.ps.status.payment_pending', tone: 'warning' },
  expired: { key: 'tr.ps.status.expired', tone: 'gray' }, payment_rejected: { key: 'tr.ps.status.payment_rejected', tone: 'danger' },
};

/**
 * A trainer's passes (the app's My passes): trainer passes and gym member plans that are active, waiting for
 * payment, or over, and taking back a request that has not been paid. Paying is not on this page.
 * Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerPassesPage() {
  const { token, t, locale } = useApp();
  const [rows, setRows] = useState<TrainerPass[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [taking, setTaking] = useState<TrainerPass | null>(null);
  // Paying (flag NEXT_PUBLIC_TRAINER_PAY): what the server lets this trainer pay now, their number, and the open payment.
  const [payOptions, setPayOptions] = useState<PayOptions | null>(null);
  const [phone, setPhone] = useState('');
  const [paying, setPaying] = useState<TrainerPass | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setRows(await trainerGyms.passes(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!TRAINER_PAY || !token) return;
    trainerPay.options(token).then(setPayOptions).catch(() => undefined);
    trainerApi.me(token).then(me => setPhone(me.phone ?? '')).catch(() => undefined);
  }, [token]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.ps.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!rows) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  async function withdraw() {
    if (!token || !taking || lock.current) return;
    lock.current = true; setBusy(true); setNotice(null);
    try { await trainerGyms.withdrawPass(token, taking.id); setNotice({ tone: 'success', text: t('tr.ps.withdrawn') }); }
    catch (err) { setNotice(err instanceof ApiError ? { tone: 'error', text: t(REFUSALS[errorCode(err) ?? ''] ?? 'tr.err.generic') } : { tone: 'warning', text: t('tr.unsure') }); }
    finally { setTaking(null); await load(); lock.current = false; setBusy(false); }
  }

  const kind = (p: TrainerPass) => t(`tr.ps.kind.${p.kind === 'trainer_pass' ? 'trainer_pass' : 'member_plan'}` as MessageKey);
  const row = (p: TrainerPass) => {
    const st = STATUS[p.status] ?? { key: 'tr.ps.status.other' as MessageKey, tone: 'gray' as const };
    return (
      <li key={p.id}>
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3" data-testid={`tr-pass-${p.id}`}>
            <div className="min-w-0 text-sm">
              <p className="font-medium">{p.gym?.name ?? '—'}</p>
              <p className="text-[var(--color-fg-tertiary)]">
                {[kind(p), t(`tr.gy.period.${p.plan}` as MessageKey), p.paymentRequest ? money(p.paymentRequest.amountTzs) : null, p.status === 'active' && p.expiresAt ? fmt(t('tr.ps.until'), { date: eatDay(p.expiresAt, locale) }) : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={st.tone}>{t(st.key)}</Badge>
              {TRAINER_PAY && p.status === 'payment_pending' && p.kind === 'trainer_pass' && p.paymentRequest?.id && canPayTrainerPass(payOptions) && (
                <Button size="sm" className="min-h-11" disabled={busy} onClick={() => { setNotice(null); setPaying(p); }} data-testid={`tr-pass-pay-${p.id}`}>{t('tr.pay.now')}</Button>
              )}
              {p.status === 'payment_pending' && <Button size="sm" variant="secondary" className="min-h-11" disabled={busy} onClick={() => setTaking(p)} data-testid={`tr-pass-withdraw-${p.id}`}>{t('tr.ps.withdraw')}</Button>}
            </div>
            {TRAINER_PAY && p.status === 'payment_pending' && p.kind !== 'trainer_pass' && <p className="w-full text-xs text-[var(--color-fg-quaternary)]">{t('tr.pay.planWaits')}</p>}
          </CardContent>
        </Card>
      </li>
    );
  };
  const section = (title: MessageKey, list: TrainerPass[], testId: string, hint?: MessageKey) => list.length > 0 && (
    <section className="space-y-3" data-testid={testId}>
      <h2 className="font-semibold">{t(title)}</h2>
      {hint && <p className="text-sm text-[var(--color-fg-tertiary)]">{t(hint)}</p>}
      <ul className="space-y-3">{list.map(row)}</ul>
    </section>
  );
  const active = rows.filter(p => p.status === 'active');
  const waiting = rows.filter(p => p.status === 'payment_pending');
  const earlier = rows.filter(p => p.status !== 'active' && p.status !== 'payment_pending');

  return (
    <div className="space-y-6" data-testid="tr-passes">
      <PageHeader title={t('tr.ps.title')} description={t('tr.ps.subtitle')}
        actions={<Link href="/trainer/gyms/"><Button variant="secondary" className="min-h-11">{t('tr.ps.findGym')}</Button></Link>} />
      {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {rows.length === 0 && <div data-testid="tr-ps-none"><EmptyState title={t('tr.ps.none')} body={t('tr.ps.noneBody')} /></div>}
      {section('tr.ps.active', active, 'tr-ps-active')}
      {section('tr.ps.pending', waiting, 'tr-ps-pending', 'tr.ps.pendingBody')}
      {section('tr.ps.history', earlier, 'tr-ps-history')}
      {paying?.paymentRequest && (
        <TrainerPayDialog paymentId={paying.paymentRequest.id} amountTzs={paying.paymentRequest.amountTzs} gymName={paying.gym?.name ?? ''} options={payOptions} defaultPhone={phone}
          onClose={async () => { setPaying(null); await load(); }} />
      )}
      {taking && (
        <ConfirmDialog open onClose={() => { if (!busy) setTaking(null); }} onConfirm={withdraw} busy={busy}
          title={t('tr.ps.withdraw.title')} description={fmt(t('tr.ps.withdraw.body'), { kind: kind(taking), gym: taking.gym?.name ?? '' })} confirmLabel={t('tr.ps.withdraw')} cancelLabel={t('common.cancel')} />
      )}
    </div>
  );
}
