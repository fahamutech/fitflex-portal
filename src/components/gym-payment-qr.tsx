'use client';
// "Payment QR" on the admin gyms page, and beside "Record visit" in partner verification (NEXT_PUBLIC_GYM_PAYMENT_QR): FitFlex staff scan the payment QR on a gym's counter
// during a visit and link it to that gym, so that members can check in with it in the app.
// Backend: GET/POST /admin/gyms/:gymId/payment-qrs, DELETE …/:id (fitflex-functions docs/gym-payment-qr.md).
// The scanned text is sent once to the server and never shown, stored or logged here.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, ScanLine, Trash2, WalletCards } from 'lucide-react';
import { useApp } from '../../app/providers';
import { api, ApiError, type GymPaymentQrCode } from '@/lib/api';
import { GYM_PAYMENT_QR } from '@/lib/flags';
import type { MessageKey } from '@/lib/i18n';
import { fill } from './gym-payout-owner';
import { Alert, Button, Field, Input, Select, Spinner } from './shared';
import { Dialog, DialogFooter } from './dialog';
import { QrScanner, type QrScannerState } from './qr-scanner';
import type { GymQrSubject } from './gym-entrance-qr';

const ERRORS = ['not_payment_qr', 'payment_qr_damaged', 'payment_qr_one_time', 'payment_qr_linked_elsewhere', 'too_many_payment_qrs', 'invalid_provider', 'feature_disabled'];
// Names staff choose from; "Other" takes any. The QR itself carries no name for its bank or company.
const MOBILE = ['M-Pesa', 'Mixx by Yas', 'Airtel Money', 'HaloPesa'];
const BANKS = ['CRDB Bank', 'NMB Bank', 'NBC', 'Absa Bank', 'Akiba Commercial Bank', 'Amana Bank', 'Azania Bank', 'DCB Commercial Bank', 'DTB', 'Equity Bank', 'Exim Bank', 'KCB Bank', 'NCBA Bank', 'PBZ', 'Stanbic Bank', 'Standard Chartered', 'TCB'];
type Notice = { tone: 'success' | 'info' | 'error'; text: string } | null;

/**
 * Opens the dialog: an icon in the admin gyms table, or a labelled button (`labelled`) beside "Record visit", where staff
 * are standing at the gym. Renders nothing when the admin may not use it.
 */
export function GymPaymentQrRowAction({ gym, onOpen, labelled = false }: { gym: GymQrSubject; onOpen: (g: GymQrSubject) => void; labelled?: boolean }) {
  const { t, user, hasPermission } = useApp();
  if (!GYM_PAYMENT_QR || user?.userType !== 'admin' || !hasPermission('gyms')) return null;
  return (
    <Button
      type="button" variant={labelled ? 'secondary' : 'ghost'} size="sm" className={labelled ? undefined : 'min-h-11 min-w-11'}
      title={labelled ? undefined : t('payQr.action')} aria-label={`${t('payQr.action')}: ${gym.name}`}
      onClick={(e) => { e.stopPropagation(); onOpen(gym); }}
      data-testid={`payment-qr-row-${gym.id}`}
    >
      <WalletCards aria-hidden="true" className="h-4 w-4" />{labelled && t('payQr.action')}
    </Button>
  );
}

/** Whose QR it is: a list, with a text field for a bank or company that is not on it. */
function WhoseQr({ code, busy, onSave }: { code: GymPaymentQrCode; busy: boolean; onSave: (provider: string) => void }) {
  const { t } = useApp();
  const listed = !code.provider || [...MOBILE, ...BANKS].includes(code.provider);
  const [other, setOther] = useState(!listed);
  const [text, setText] = useState(listed ? '' : code.provider ?? '');
  return (
    <div className="space-y-2">
      <Field label={t('payQr.whose')}>
        <Select value={other ? 'other' : code.provider ?? ''} disabled={busy} data-testid={`payment-qr-whose-${code.id}`}
          onChange={e => { const v = e.target.value; setOther(v === 'other'); if (v && v !== 'other') onSave(v); }}>
          <option value="" disabled>{t('payQr.choose')}</option>
          <optgroup label={t('payQr.mobile')}>{MOBILE.map(n => <option key={n} value={n}>{n}</option>)}</optgroup>
          <optgroup label={t('payQr.banks')}>{BANKS.map(n => <option key={n} value={n}>{n}</option>)}</optgroup>
          <option value="other">{t('payQr.other')}</option>
        </Select>
      </Field>
      {other && (
        <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); if (text.trim()) onSave(text.trim()); }}>
          <div className="min-w-0 flex-1">
            <Field label={t('payQr.otherName')}><Input value={text} maxLength={40} onChange={e => setText(e.target.value)} data-testid={`payment-qr-other-${code.id}`} /></Field>
          </div>
          <Button type="submit" variant="secondary" disabled={busy || !text.trim()}>{t('payQr.save')}</Button>
        </form>
      )}
    </div>
  );
}

export function GymPaymentQrDialog({ gym, onClose }: { gym: GymQrSubject | null; onClose: () => void }) {
  const { token, t, locale } = useApp();
  const [codes, setCodes] = useState<GymPaymentQrCode[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [camera, setCamera] = useState(false);
  const [reader, setReader] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const gymId = gym?.id;

  const say = useCallback((e: unknown): Notice => {
    const body = (e instanceof ApiError ? e.body : null) as { error?: string; gym?: { name?: string }; max?: number } | null;
    const code = body?.error ?? '';
    return { tone: 'error', text: ERRORS.includes(code) ? fill(t(`payQr.err.${code}` as MessageKey), { gym: body?.gym?.name ?? '', max: body?.max ?? '' }) : t('payQr.failed') };
  }, [t]);

  const load = useCallback(async () => {
    if (!gymId || !token) return;
    setLoadFailed(false);
    try { setCodes((await api.adminGymPaymentQrs(token, gymId)).codes); } catch { setLoadFailed(true); }
  }, [gymId, token]);

  useEffect(() => {
    setCodes(null); setNotice(null); setCamera(false); setReader(''); setAsking(null); setNaming(null);
    void load();
  }, [load]);

  async function link(qr: string) {
    if (!gymId || !token || !qr.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setCamera(false); setNotice(null);
    try {
      const { code, already } = await api.adminLinkGymPaymentQr(token, gymId, qr);
      setNotice({ tone: already ? 'info' : 'success', text: t(already ? 'payQr.already' : code.provider ? 'payQr.done' : 'payQr.doneChoose') });
      setReader('');
      await load();
    } catch (e) { setNotice(say(e)); } finally { inFlight.current = false; setBusy(false); }
  }

  async function name(id: string, provider: string) {
    if (!gymId || !token) return;
    setBusy(true); setNotice(null);
    try {
      await api.adminNameGymPaymentQr(token, gymId, id, provider);
      setNotice({ tone: 'success', text: t('payQr.named') }); setNaming(null);
      await load();
    } catch (e) { setNotice(say(e)); } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!gymId || !token) return;
    setBusy(true); setNotice(null);
    try {
      await api.adminUnlinkGymPaymentQr(token, gymId, id);
      setNotice({ tone: 'success', text: t('payQr.removed') }); setAsking(null);
      await load();
    } catch (e) { setNotice(say(e)); } finally { setBusy(false); }
  }

  function onCamera(state: QrScannerState) {
    if (state === 'active' || state === 'requesting') return;
    setCamera(false);
    if (state !== 'idle') setNotice({ tone: 'error', text: t('payQr.cameraFailed') });
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });

  return (
    <Dialog open={!!gym} onClose={onClose} title={t('payQr.action')} description={gym?.name} size="md" sheetOnMobile focusTitle testId="payment-qr-dialog">
      <div className="space-y-4">
        <p className="text-sm text-[var(--color-fg-secondary)]">{t('payQr.intro')}</p>
        {notice && <Alert tone={notice.tone}><span data-testid="payment-qr-notice">{notice.text}</span></Alert>}

        {camera && <QrScanner active={camera} onDecode={text => void link(text)} onState={onCamera} previewLabel={t('payQr.camera')} offLabel={t('payQr.camera')} />}
        <Button type="button" variant={camera ? 'secondary' : 'primary'} disabled={busy} onClick={() => { setNotice(null); setCamera(on => !on); }} data-testid="payment-qr-scan">
          <ScanLine aria-hidden="true" className="h-4 w-4" />{t(camera ? 'payQr.stop' : 'payQr.scan')}
        </Button>

        {/* A hand-held scanner types into this field. Staff on a phone use the camera above, so it is not shown there. */}
        <form className="hidden flex-wrap items-end gap-2 md:flex" onSubmit={(e) => { e.preventDefault(); void link(reader); }}>
          <div className="min-w-0 flex-1">
            <Field label={t('payQr.reader')} hint={t('payQr.readerHint')}>
              <Input value={reader} onChange={e => setReader(e.target.value)} autoComplete="off" spellCheck={false} data-testid="payment-qr-reader" />
            </Field>
          </div>
          <Button type="submit" variant="secondary" disabled={busy || !reader.trim()} data-testid="payment-qr-link">{t('payQr.link')}</Button>
        </form>

        <section aria-label={t('payQr.linked')} className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('payQr.linked')}</h3>
          {loadFailed ? (
            <div className="space-y-2">
              <Alert tone="error">{t('payQr.failed')}</Alert>
              <Button type="button" variant="secondary" size="sm" onClick={() => void load()}>{t('common.tryAgain')}</Button>
            </div>
          ) : codes === null ? (
            <div role="status" aria-label={t('common.loading')}><Spinner /></div>
          ) : codes.length === 0 ? (
            <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="payment-qr-none">{t('payQr.none')}</p>
          ) : (
            <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="payment-qr-list">
              {codes.map(c => {
                const label = fill(t('payQr.row'), { name: c.merchantName ?? t('payQr.noName'), last4: c.last4 ?? '' });
                return (
                  <li key={c.id} className="space-y-2 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        {c.provider && <p className="text-sm font-semibold text-[var(--color-fg-primary)] [overflow-wrap:anywhere]" data-testid={`payment-qr-provider-${c.id}`}>{c.provider}</p>}
                        <p className={`text-sm [overflow-wrap:anywhere] ${c.provider ? 'text-[var(--color-fg-secondary)]' : 'font-medium text-[var(--color-fg-primary)]'}`}>{label}</p>
                        <p className="text-xs text-[var(--color-fg-tertiary)]">{fill(t(c.linkedBy ? 'payQr.whenBy' : 'payQr.when'), { date: date(c.linkedAt), who: c.linkedBy ?? '' })}</p>
                      </div>
                      <div className="flex shrink-0">
                        {c.provider && (
                          <Button type="button" variant="ghost" size="sm" className="min-h-11 min-w-11" disabled={busy} title={t('payQr.change')} aria-label={`${t('payQr.change')}: ${label}`} aria-expanded={naming === c.id} onClick={() => setNaming(id => (id === c.id ? null : c.id))} data-testid={`payment-qr-change-${c.id}`}>
                            <Pencil aria-hidden="true" className="h-4 w-4" />
                          </Button>
                        )}
                        <Button type="button" variant="ghost" size="sm" className="min-h-11 min-w-11" disabled={busy} title={t('payQr.remove')} aria-label={`${t('payQr.remove')}: ${label}`} onClick={() => setAsking(c.id)} data-testid={`payment-qr-remove-${c.id}`}>
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    {(!c.provider || naming === c.id) && <WhoseQr key={`${c.id}:${c.provider ?? ''}`} code={c} busy={busy} onSave={v => void name(c.id, v)} />}
                    {asking === c.id && (
                      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('payQr.remove')}>
                        <p className="text-sm text-[var(--color-fg-secondary)]">{t('payQr.removeAsk')}</p>
                        <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => void remove(c.id)} data-testid="payment-qr-remove-yes">{t('payQr.removeYes')}</Button>
                        <Button type="button" variant="secondary" size="sm" onClick={() => setAsking(null)}>{t('common.cancel')}</Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{t('common.close')}</Button></DialogFooter>
    </Dialog>
  );
}
