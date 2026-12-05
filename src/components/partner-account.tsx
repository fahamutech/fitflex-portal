'use client';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { MessageKey, messages } from '@/lib/i18n';
import { partnerAccountApi, SUPPORT_WHATSAPP_URL, type Identifier, type Identifiers, type SignInOptions } from '@/lib/partner-account';
import { errorBody, errorCode, fmt } from '@/lib/vendor';
import { Dialog, DialogFooter } from '@/components/dialog';
import { Alert, Badge, Button, Card, CardContent, CardHeader, Field, Input, Spinner } from '@/components/shared';
import { useApp } from '../../app/providers';

type Kind = 'email' | 'phone';
type Flow = { mode: 'verify' | 'change'; type: Kind; value: string; current?: string; fixed: boolean };
const has = (key: string): key is MessageKey => key in messages.en;

/** What the server said, in words the person can act on (the same cases the app's screens name). */
function useFail() {
  const { t } = useApp();
  return useCallback((err: unknown): string => {
    if (!(err instanceof ApiError)) return t('pa.err.network');
    const code = errorCode(err);
    const body = errorBody<{ attemptsLeft?: number; retryAfterSeconds?: number }>(err);
    if (code === 'code_incorrect') return fmt(t('pa.err.code_incorrect'), { n: body?.attemptsLeft ?? '' });
    if (code === 'too_many_attempts') return fmt(t('pa.err.too_many_attempts'), { n: Math.ceil((body?.retryAfterSeconds ?? 900) / 60) });
    const key = `pa.err.${code}`;
    return has(key) ? t(key) : t('pa.err.generic');
  }, [t]);
}

/** Prove a contact is yours, or replace the one you sign in with: send a code, then enter it. */
function CodeFlow({ flow, onClose, onDone }: { flow: Flow; onClose: () => void; onDone: (text: string) => void }) {
  const { t, token, locale } = useApp();
  const fail = useFail();
  const [value, setValue] = useState(flow.value);
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = flow.mode === 'change';
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait(w => w - 1), 1000); return () => clearTimeout(id); }, [wait]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!token || busy || wait > 0) return;
    const target = value.trim();
    if (!target || (change && !pin)) { setError(t('pa.err.fill')); return; }
    if (change && !/^[0-9]{4}$/.test(pin)) { setError(t('pa.err.pinFormat')); return; }
    setBusy(true); setError(null);
    try {
      const r = change ? await partnerAccountApi.requestChange(token, flow.type, target, pin, locale) : await partnerAccountApi.requestCode(token, flow.type, target, locale);
      setSentTo(r?.identifierValue || target); setWait(Math.min(Math.max(Number(r?.resendAfterSeconds) || 60, 0), 600)); setCode('');
    } catch (err) {
      // A code was sent a moment ago: go on to entering it.
      if (errorCode(err) === 'code_resend_too_soon') setSentTo(s => s ?? target);
      setError(fail(err));
    } finally { setBusy(false); }
  }
  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (!token || busy) return;
    const target = value.trim();
    if (!code.trim()) { setError(t('pa.err.code_required')); return; }
    setBusy(true); setError(null);
    try {
      if (change) await partnerAccountApi.confirmChange(token, flow.type, target, code.trim(), locale);
      else await partnerAccountApi.confirmCode(token, flow.type, target, code.trim());
      onDone(fmt(t(change ? 'pa.change.done' : 'pa.verified.done'), { value: sentTo || target }));
    } catch (err) { setError(fail(err)); } finally { setBusy(false); }
  }

  const title = t(`pa.${change ? 'change' : 'verify'}.title.${flow.type}` as MessageKey);
  const body = change ? fmt(t('pa.change.body'), { current: flow.current ?? '' }) : t('pa.verify.body');
  const form = sentTo ? 'pa-code-form' : 'pa-send-form';
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={title} description={body} testId="pa-flow">
      {!sentTo ? (
        <form id="pa-send-form" onSubmit={send} noValidate className="space-y-4 px-6 py-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label={t(`pa.${change ? 'change.new' : 'value'}.${flow.type}` as MessageKey)} required>
            <Input type={flow.type === 'email' ? 'email' : 'tel'} autoComplete="off" value={value} readOnly={flow.fixed} onChange={e => { setValue(e.target.value); setError(null); }} data-testid="pa-flow-value" />
          </Field>
          {change && (
            <Field label={t('pa.change.pin')} required hint={t('pa.change.pinHint')}>
              <Input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); setError(null); }} data-testid="pa-flow-pin" />
            </Field>
          )}
        </form>
      ) : (
        <form id="pa-code-form" onSubmit={confirm} noValidate className="space-y-4 px-6 py-4">
          {error && <Alert tone="error">{error}</Alert>}
          <p className="text-sm text-[var(--color-fg-secondary)]" data-testid="pa-flow-sent">{fmt(t('pa.sentTo'), { value: sentTo })}</p>
          <Field label={t('pa.code')} required>
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={e => { setCode(e.target.value.replace(/\s/g, '')); setError(null); }} data-testid="pa-flow-code" />
          </Field>
          <Button type="button" variant="link" size="sm" disabled={busy || wait > 0} onClick={() => void send()} data-testid="pa-flow-resend">{wait > 0 ? fmt(t('pa.resendIn'), { n: wait }) : t('pa.resend')}</Button>
        </form>
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="submit" form={form} loading={busy} data-testid="pa-flow-submit">{t(sentTo ? 'pa.confirm' : 'pa.send')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

/**
 * The signed-in partner's own account (the app's "Edit details" and "Mobile number and email"): name and contact
 * number, and the verified mobile numbers and emails they sign in with: prove one, add the other kind, replace one.
 * The contacts section follows what the server has switched on.
 */
export function PartnerAccount() {
  const { t, token } = useApp();
  const fail = useFail();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [ids, setIds] = useState<Identifiers | null>(null);
  const [options, setOptions] = useState<SignInOptions>({});
  const [saving, setSaving] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [flow, setFlow] = useState<Flow | null>(null);

  const loadIds = useCallback(async () => {
    if (!token) return;
    // 404 while the server has verified contacts off: the section says so instead of failing the page.
    try { setIds(await partnerAccountApi.identifiers(token)); } catch { setIds(null); }
  }, [token]);
  const load = useCallback(async () => {
    if (!token) return;
    setState('loading');
    try {
      const me = await partnerAccountApi.me(token);
      const user = me?.user ?? me;
      setName(user?.displayName ?? ''); setPhone(user?.phone ?? '');
      setState('ready');
    } catch { setState('failed'); return; }
    partnerAccountApi.options().then(o => setOptions(o ?? {})).catch(() => setOptions({}));
    await loadIds();
  }, [token, loadIds]);
  useEffect(() => { void load(); }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token || saving) return;
    if (!name.trim()) { setDetailError(t('pa.nameRequired')); return; }
    setSaving(true); setDetailError(null); setNotice(null);
    try { await partnerAccountApi.saveProfile(token, { displayName: name.trim(), phone: phone.trim() }); setNotice(t('pa.saved')); await loadIds(); }
    catch (err) { setDetailError(fail(err)); } finally { setSaving(false); }
  }

  if (state === 'loading') return <div className="flex min-h-[30vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (state === 'failed') return <div data-testid="pa-failed"><Alert tone="error">{t('pa.loadFailed')} <button className="underline" onClick={load}>{t('pa.retry')}</button></Alert></div>;

  // A code can only be sent on a channel the server has a provider for.
  const canSend = (type: Kind) => (type === 'email' ? options.emailCodes !== false : options.smsCodes !== false);
  const canChange = options.recovery === true;
  const row = (i: Identifier, verified: boolean) => (
    <li key={`${i.type}:${i.value}`} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid={`pa-contact-${i.type}-${verified ? 'verified' : 'unverified'}`}>
      <div className="min-w-0">
        <p className="text-xs text-[var(--color-fg-tertiary)]">{t(`pa.type.${i.type}` as MessageKey)}</p>
        <p className="text-sm font-medium text-[var(--color-fg-primary)] break-all">{i.value}</p>
        {!verified && !canSend(i.type) && <p className="text-xs text-[var(--color-fg-quaternary)]">{t(i.type === 'email' ? 'pa.emailNotYet' : 'pa.smsNotYet')}</p>}
      </div>
      <div className="flex items-center gap-2">
        <Badge tone={verified ? 'success' : 'gray'}>{t(verified ? 'pa.verified' : 'pa.notVerified')}</Badge>
        {verified && canChange && canSend(i.type) && <Button variant="secondary" size="sm" className="min-h-11" onClick={() => { setNotice(null); setFlow({ mode: 'change', type: i.type, value: '', current: i.value, fixed: false }); }} data-testid={`pa-change-${i.type}`}>{t('pa.change')}</Button>}
        {!verified && canSend(i.type) && <Button variant="secondary" size="sm" className="min-h-11" onClick={() => { setNotice(null); setFlow({ mode: 'verify', type: i.type, value: i.value, fixed: true }); }} data-testid={`pa-verify-${i.type}`}>{t('pa.verify')}</Button>}
      </div>
    </li>
  );
  const missing = ids?.secondContact?.missing;
  const offered = (type: Kind) => !!ids && !ids.identifiers.some(i => i.type === type) && !ids.unverified.some(i => i.type === type) && canSend(type);

  return (
    <div className="space-y-6" data-testid="pa-root">
      {notice && <div role="status" data-testid="pa-notice"><Alert tone="success">{notice}</Alert></div>}

      <Card>
        <CardHeader><h2 className="font-semibold">{t('pa.details')}</h2></CardHeader>
        <CardContent>
          <form onSubmit={save} noValidate className="space-y-4">
            {detailError && <Alert tone="error">{detailError}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('pa.name')} required><Input value={name} maxLength={120} onChange={e => { setName(e.target.value); setDetailError(null); }} data-testid="pa-name" /></Field>
              <Field label={t('pa.phone')} hint={t('pa.phoneHint')}><Input type="tel" value={phone} onChange={e => setPhone(e.target.value)} data-testid="pa-phone" /></Field>
            </div>
            <Button type="submit" variant="secondary" loading={saving} data-testid="pa-save">{t('pa.save')}</Button>
          </form>
        </CardContent>
      </Card>

      <Card data-testid="pa-contacts">
        <CardHeader><div><h2 className="font-semibold">{t('pa.contacts')}</h2><p className="text-sm text-[var(--color-fg-quaternary)]">{t(ids ? 'pa.contactsIntro' : 'pa.contactsOff')}</p></div></CardHeader>
        {ids && (
          <CardContent className="space-y-3">
            {missing && <div data-testid="pa-second"><Alert tone="info">{t(missing === 'phone' ? 'pa.second.phone' : 'pa.second.email')}</Alert></div>}
            <ul className="divide-y divide-[var(--color-border-secondary)]">
              {ids.identifiers.map(i => row(i, true))}
              {ids.unverified.map(i => row(i, false))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {(['phone', 'email'] as const).filter(offered).map(type => (
                <Button key={type} variant="secondary" size="sm" className="min-h-11" onClick={() => { setNotice(null); setFlow({ mode: 'verify', type, value: '', fixed: false }); }} data-testid={`pa-add-${type}`}>{t(type === 'phone' ? 'pa.add.phone' : 'pa.add.email')}</Button>
              ))}
            </div>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm font-medium text-[var(--color-fg-primary)]">{t('pa.help')}</p><p className="text-sm text-[var(--color-fg-quaternary)]">{t('pa.helpBody')}</p></div>
          <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-[var(--radius-lg)] border border-[var(--color-border-primary)] px-4 text-sm font-semibold text-[var(--color-fg-primary)] hover:bg-[var(--color-bg-secondary)]" data-testid="pa-help">{t('pa.helpOpen')}</a>
        </CardContent>
      </Card>

      {flow && <CodeFlow key={`${flow.mode}:${flow.type}:${flow.value}`} flow={flow} onClose={() => setFlow(null)} onDone={text => { setFlow(null); setNotice(text); void loadIds(); }} />}
    </div>
  );
}
