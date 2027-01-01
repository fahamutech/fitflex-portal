'use client';
// The Lipa Namba members pay by hand until AzamPay is live (PUT /admin/settings `manualPayment`; server flag
// LIPA_NAMBA_PAYMENTS; fitflex-functions docs/lipa-namba-payments.md). Saved on its own, with its own reason, so "Save all"
// on the settings page never touches where the money goes.
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { ImageUp, Save, ScanLine, Trash2 } from 'lucide-react';
import { useApp } from '../../app/providers';
import { api, ApiError, type LipaNambaSettings } from '@/lib/api';
import type { MessageKey } from '@/lib/i18n';
import { ConfirmDialog } from './dialog';
import { QrScanner, type QrScannerState } from './qr-scanner';
import { Alert, Button, Card, Field, Input, Select, Textarea } from './shared';

/** Brand names, the same in both languages. */
const NETWORKS = ['M-Pesa', 'Mixx by Yas', 'Airtel Money', 'HaloPesa'];
const OTHER = '__other__';
type FieldName = 'lipaNamba' | 'accountName' | 'network' | 'qr' | 'reason';
type Form = { lipaNamba: string; accountName: string; network: string; other: string; qr: string };

function toForm(s: LipaNambaSettings | null): Form {
  const network = s?.network ?? '';
  const known = !network || NETWORKS.includes(network);
  return { lipaNamba: s?.lipaNamba ?? '', accountName: s?.accountName ?? '', network: known ? network : OTHER, other: known ? '' : network, qr: s?.qr ?? '' };
}

/** The text of the QR in a picture, or null. Large photos are made smaller first: that is faster, and reads better. */
async function readQrPicture(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data, width, height)?.data || null;
}

export function LipaNambaSettingsCard({ initial }: { initial: LipaNambaSettings | null | undefined }) {
  const { token, t } = useApp();
  const [saved, setSaved] = useState<LipaNambaSettings | null>(initial ?? null);
  const [form, setForm] = useState<Form>(() => toForm(initial ?? null));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  const [bad, setBad] = useState<{ field: FieldName; text: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [offered, setOffered] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Only when the saved details really change, not on every reload of the page's settings.
  const key = JSON.stringify(initial ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setSaved(initial ?? null); setForm(toForm(initial ?? null)); }, [key]);

  // Is it switched on at the server? Unknown says nothing.
  useEffect(() => {
    if (!token) return;
    let gone = false;
    api.lipaNambaOffered(token).then(v => { if (!gone) setOffered(v); }).catch(() => { if (!gone) setOffered(null); });
    return () => { gone = true; };
  }, [token, saved]);

  useEffect(() => {
    let gone = false;
    if (!form.qr) { setPicture(null); return; }
    QRCode.toDataURL(form.qr, { margin: 2, width: 320 }).then(url => { if (!gone) setPicture(url); }).catch(() => { if (!gone) setPicture(null); });
    return () => { gone = true; };
  }, [form.qr]);

  const set = (patch: Partial<Form>) => { setForm(f => ({ ...f, ...patch })); setBad(null); setNotice(null); };
  const error = (field: FieldName) => (bad?.field === field ? bad.text : undefined);

  async function onPicture(file: File | undefined) {
    if (!file) return;
    const text = await readQrPicture(file).catch(() => null);
    if (text) set({ qr: text }); else setBad({ field: 'qr', text: t('lipa.qrUnread') });
  }
  function onCamera(state: QrScannerState) {
    if (state === 'active' || state === 'requesting') return;
    setCamera(false);
    if (state !== 'idle') setBad({ field: 'qr', text: t('lipa.cameraFailed') });
  }

  async function write(value: LipaNambaSettings | null) {
    if (!token) return;
    if (!reason.trim()) { setBad({ field: 'reason', text: t('lipa.err.reason') }); return; }
    setBusy(true); setBad(null); setNotice(null);
    try {
      const next = (await api.updateSettings(token, { manualPayment: value, reason: reason.trim() }))?.manualPayment ?? null;
      // A server from before this change answers without it: nothing was saved.
      if (Boolean(next) !== Boolean(value)) throw new Error('not saved');
      setSaved(next); setForm(toForm(next)); setReason('');
      setNotice({ tone: 'success', text: t(value ? 'lipa.saved' : 'lipa.cleared') });
    } catch (e) {
      const body = (e instanceof ApiError ? e.body : null) as { error?: string; field?: string; reason?: string } | null;
      if (body?.error === 'manual_payment_invalid' && ['lipaNamba', 'accountName', 'network'].includes(body.field ?? '')) {
        setBad({ field: body.field as FieldName, text: t(`lipa.err.${body.field}` as MessageKey) });
      } else if (body?.error === 'manual_payment_invalid' && body.field === 'qr') {
        const why = ['payment_qr_damaged', 'payment_qr_one_time'].includes(body.reason ?? '') ? body.reason : 'not_payment_qr';
        setBad({ field: 'qr', text: t(`lipa.err.${why}` as MessageKey) });
      } else setNotice({ tone: 'error', text: t('lipa.err.failed') });
    } finally { setBusy(false); }
  }

  function save() {
    if (!/^[\d\s-]{4,}$/.test(form.lipaNamba.trim())) { setBad({ field: 'lipaNamba', text: t('lipa.err.lipaNamba') }); return; }
    if (form.accountName.trim().length < 2) { setBad({ field: 'accountName', text: t('lipa.err.accountName') }); return; }
    void write({ lipaNamba: form.lipaNamba.trim(), accountName: form.accountName.trim(), network: (form.network === OTHER ? form.other.trim() : form.network) || null, qr: form.qr || null });
  }

  return (
    <Card data-testid="lipa-namba-settings">
      <div className="space-y-4 p-5">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('lipa.title')}</h3>
          <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{t('lipa.intro')}</p>
        </div>
        {saved && offered !== null && <div data-testid="lipa-namba-state"><Alert tone={offered ? 'success' : 'info'}>{t(offered ? 'lipa.on' : 'lipa.off')}</Alert></div>}
        {notice && <div data-testid="lipa-namba-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label={t('lipa.number')} error={error('lipaNamba')} required>
            <Input className="font-mono" inputMode="numeric" autoComplete="off" value={form.lipaNamba} onChange={e => set({ lipaNamba: e.target.value })} data-testid="lipa-number" />
          </Field>
          <Field label={t('lipa.name')} hint={t('lipa.nameHint')} error={error('accountName')} required>
            <Input value={form.accountName} maxLength={160} onChange={e => set({ accountName: e.target.value })} data-testid="lipa-name" />
          </Field>
          <Field label={t('lipa.network')} error={form.network === OTHER ? undefined : error('network')}>
            <Select value={form.network} onChange={e => set({ network: e.target.value })} data-testid="lipa-network">
              <option value="">{t('lipa.networkNone')}</option>
              {NETWORKS.map(n => <option key={n} value={n}>{n}</option>)}
              <option value={OTHER}>{t('lipa.networkOther')}</option>
            </Select>
          </Field>
        </div>
        {form.network === OTHER && (
          <Field label={t('lipa.networkOtherName')} error={error('network')}>
            <Input value={form.other} maxLength={60} onChange={e => set({ other: e.target.value })} data-testid="lipa-network-other" />
          </Field>
        )}

        <div role="group" aria-label={t('lipa.qr')} className="space-y-2">
          <p className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('lipa.qr')}</p>
          <p className="text-xs text-[var(--color-fg-tertiary)]">{t(picture ? 'lipa.qrReady' : 'lipa.qrHint')}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture && <img src={picture} alt={t('lipa.qr')} className="h-40 w-40 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)]" data-testid="lipa-qr" />}
          {camera && <QrScanner active={camera} onDecode={text => { setCamera(false); set({ qr: text }); }} onState={onCamera} previewLabel={t('lipa.camera')} offLabel={t('lipa.camera')} />}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => { setBad(null); setCamera(on => !on); }}><ScanLine aria-hidden="true" className="h-4 w-4" />{t(camera ? 'lipa.qrStop' : 'lipa.qrScan')}</Button>
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}><ImageUp aria-hidden="true" className="h-4 w-4" />{t('lipa.qrFile')}</Button>
            {form.qr && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => set({ qr: '' })} data-testid="lipa-qr-remove"><Trash2 aria-hidden="true" className="h-4 w-4" />{t('lipa.qrRemove')}</Button>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" aria-label={t('lipa.qrFile')} data-testid="lipa-qr-file" onChange={e => { void onPicture(e.target.files?.[0]); e.target.value = ''; }} />
          {error('qr') && <p role="alert" className="text-sm text-[var(--color-error-600)]" data-testid="lipa-qr-error">{error('qr')}</p>}
        </div>

        <Field label={t('lipa.why')} hint={t('lipa.whyHint')} error={error('reason')} required>
          <Textarea rows={2} maxLength={500} value={reason} onChange={e => { setReason(e.target.value); setBad(null); }} data-testid="lipa-reason" />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          {saved && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => (reason.trim() ? setAsking(true) : setBad({ field: 'reason', text: t('lipa.err.reason') }))} data-testid="lipa-clear"><Trash2 aria-hidden="true" className="h-4 w-4" />{t('lipa.clear')}</Button>}
          <Button type="button" variant="primary" size="sm" disabled={busy} onClick={save} data-testid="lipa-save"><Save aria-hidden="true" className="h-4 w-4" />{t('lipa.save')}</Button>
        </div>
      </div>
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} onConfirm={() => { setAsking(false); void write(null); }} title={t('lipa.clear')} description={t('lipa.clearAsk')} confirmLabel={t('lipa.clear')} tone="danger" busy={busy} />
    </Card>
  );
}
