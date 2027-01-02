'use client';
// What a member sent after paying the Lipa Namba by hand: their SMS, a receipt or the transaction ID (GET
// /admin/payment-requests/:id/proof). Read with the session each time it is opened, and never kept here.
import { useEffect, useState } from 'react';
import { useApp } from '../../app/providers';
import { api, type PaymentProof, type PaymentRequest } from '@/lib/api';
import type { MessageKey } from '@/lib/i18n';
import { money } from '@/lib/admin-utils';
import { Alert, Spinner } from './shared';

export const proofKindKey = (kind: string): MessageKey | null => (['sms', 'receipt', 'transaction_id'].includes(kind) ? (`lipa.proof.${kind}` as MessageKey) : null);

/** Shows nothing for a payment with no proof. `deciding`: the admin is about to verify or approve it. */
export function PaymentProofView({ payment, deciding = false }: { payment: PaymentRequest; deciding?: boolean }) {
  const { token, t } = useApp();
  const [proof, setProof] = useState<PaymentProof | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { id, proofKind, proofAt } = payment;

  useEffect(() => {
    if (!token || !proofKind) return;
    let gone = false; let made: string | null = null;
    setProof(null); setUrl(null); setFailed(false);
    (async () => {
      const { proof: p } = await api.paymentProof(token, id);
      if (gone) return;
      setProof(p);
      if (!p.hasFile) return;
      const { blob } = await api.paymentProofFile(token, id);
      if (gone) return;
      made = URL.createObjectURL(blob); setUrl(made);
    })().catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
    // A replaced proof has a new time.
  }, [token, id, proofKind, proofAt]);

  if (!proofKind) return null;
  const pdf = proof?.mimeType === 'application/pdf';
  return (
    <section aria-label={t('lipa.proof.title')} className="space-y-2 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3 text-left" data-testid="payment-proof">
      <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('lipa.proof.title')}{proofKindKey(proofKind) ? `: ${t(proofKindKey(proofKind)!)}` : ''}</h3>
      {failed && <Alert tone="error">{t('lipa.proof.failed')}</Alert>}
      {!proof && !failed && <div role="status" aria-label={t('common.loading')}><Spinner /></div>}
      {proof?.smsText && <p className="whitespace-pre-wrap rounded-[var(--radius-md)] bg-[var(--color-bg-secondary)] p-3 text-sm text-[var(--color-fg-primary)] [overflow-wrap:anywhere]" data-testid="payment-proof-sms">{proof.smsText}</p>}
      {proof?.kind === 'transaction_id' && <p className="select-all font-mono text-sm font-semibold text-[var(--color-fg-primary)]">{proof.reference}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && !pdf && <a href={url} target="_blank" rel="noreferrer" aria-label={t('lipa.proof.receiptOpen')}><img src={url} alt={t('lipa.proof.receipt')} className="mx-auto max-h-72 rounded-[var(--radius-md)]" data-testid="payment-proof-image" /></a>}
      {url && pdf && <a href={url} target="_blank" rel="noreferrer" className="text-sm font-medium text-[var(--color-brand-700)] underline" data-testid="payment-proof-pdf">{t('lipa.proof.receiptOpen')}</a>}
      {proof?.amountMatches === false && proof.amountTzs != null && (
        <div data-testid="payment-proof-amount"><Alert tone="warning">{t('lipa.proof.amountDiffers').replace('{said}', money(proof.amountTzs)).replace('{price}', money(proof.expectedTzs))}</Alert></div>
      )}
      {deciding && proof && !proof.reference && !payment.reference && <p className="text-sm font-medium text-[var(--color-warning-700)]" data-testid="payment-proof-no-id">{t('lipa.proof.noId')}</p>}
      {deciding && <p className="text-xs text-[var(--color-fg-tertiary)]">{t('lipa.proof.check')}</p>}
    </section>
  );
}
