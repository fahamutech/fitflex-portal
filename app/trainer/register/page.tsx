'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { PARTNER_VERIFICATION, TRAINER_REGISTRATION } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { fileToPhoto, PHOTO_SHARED_MAX_BYTES } from '@/lib/photo-data-uri';
import { trainerApi, trainerRegistration, type Contact, type TermsText } from '@/lib/trainer';
import { errorBody, errorCode, fmt } from '@/lib/vendor';
import { Alert, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, Select, Spinner, Textarea } from '@/components/shared';
import { useApp } from '../../providers';

const PIN_RE = /^\d{4}$/;
const WHOLE = /^[0-9]{1,9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_ERRORS: Record<string, MessageKey> = {
  already_registered: 'tr.reg.err.already', identifier_in_use: 'tr.reg.err.already', too_many_attempts: 'tr.reg.err.tooMany', code_rate_limited: 'tr.reg.err.tooMany',
  registration_busy: 'tr.reg.err.busy', code_not_sent: 'tr.reg.err.notSent', one_phone_or_email_required: 'tr.reg.err.contact', code_resend_too_soon: 'tr.reg.err.resendSoon',
  code_required: 'tr.reg.err.codeMissing', code_not_found_or_expired: 'tr.reg.err.codeExpired', code_attempts_exceeded: 'tr.reg.err.codeLocked',
};

/**
 * Register as a trainer on the web (the app's sign-up and trainer registration): prove a mobile number or email with a
 * code, choose a four-digit PIN, then accept the partner agreement and fill in the profile. The PIN and the code are
 * held only in this page's fields until they are sent, and are never stored or put in an address. Someone who already
 * has an account is sent to sign in. Flag NEXT_PUBLIC_TRAINER_REGISTRATION.
 */
export default function TrainerRegisterPage() {
  const { token, user, ready, t } = useApp();
  if (!TRAINER_REGISTRATION) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (!ready) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  // Signed in as a trainer: the account exists, so only the agreement and profile are left.
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 p-4" data-testid="tr-register">
      <h1 className="text-xl font-semibold text-[var(--color-fg-primary)]">{t('tr.reg.title')}</h1>
      {token && user?.userType === 'trainer' ? <ProfileStep /> : <AccountSteps />}
    </div>
  );
}

const StepLabel = ({ n }: { n: number }) => { const { t } = useApp(); return <p className="text-xs uppercase tracking-wide text-[var(--color-fg-quaternary)]" data-testid="tr-reg-step">{fmt(t('tr.reg.step'), { n })}</p>; };
const SignInLine = () => { const { t } = useApp(); return <p className="text-sm text-[var(--color-fg-tertiary)]">{t('tr.reg.haveAccount')} <Link className="underline" href="/login/" data-testid="tr-reg-signin">{t('tr.reg.signIn')}</Link></p>; };

/** Steps 1 and 2, signed out: the contact and its code, then the name and the PIN. */
function AccountSteps() {
  const { t, locale, signIn } = useApp();
  const [options, setOptions] = useState<{ sms: boolean; email: boolean } | null | 'off'>(null);
  const [kind, setKind] = useState<'phone' | 'email'>('phone');
  const [value, setValue] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  // The registration token lives in memory only: a reload starts again.
  const [regToken, setRegToken] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [already, setAlready] = useState(false);
  const [unsure, setUnsure] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let live = true;
    trainerRegistration.options()
      .then(o => { if (!live) return; const sms = o?.smsCodes === true, email = o?.emailCodes === true; if (o?.pinLogin !== true || (!sms && !email)) setOptions('off'); else { setOptions({ sms, email }); setKind(sms ? 'phone' : 'email'); } })
      .catch(() => { if (live) setOptions('off'); });
    return () => { live = false; };
  }, []);
  useEffect(() => { if (waitUntil <= now) return; const id = window.setTimeout(() => setNow(Date.now()), 1000); return () => window.clearTimeout(id); }, [waitUntil, now]);

  if (options === null) return <div className="flex min-h-[30vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (options === 'off') return <div data-testid="tr-reg-off"><EmptyState title={t('tr.reg.unavailable.title')} body={t('tr.reg.unavailable.body')} /><div className="mt-4 text-center"><SignInLine /></div></div>;

  const contact = (): Contact => (kind === 'phone' ? { phone: value.trim() } : { email: value.trim() });
  const refuse = (err: unknown, fallback: MessageKey = 'tr.err.generic') => {
    const c = errorCode(err) ?? '';
    setAlready(c === 'already_registered' || c === 'identifier_in_use');
    if (c === 'code_incorrect') { const left = errorBody<{ attemptsLeft?: number }>(err)?.attemptsLeft; return setError(typeof left === 'number' ? fmt(t('tr.reg.err.codeWrong'), { n: left }) : t('tr.reg.err.codeWrongPlain')); }
    // The server has no registration (its PIN sign-in is off): nothing to try again here.
    if (err instanceof ApiError && (err.status === 404 || c === 'pin_not_configured')) return setOptions('off');
    setError(t(err instanceof ApiError ? CODE_ERRORS[c] ?? fallback : 'tr.err.network'));
  };
  const once = async (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null); setAlready(false);
    try { await work(); } catch (err) { refuse(err); } finally { lock.current = false; setBusy(false); }
  };

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const v = value.trim();
    if (!v || (kind === 'email' && !EMAIL_RE.test(v)) || (kind === 'phone' && v.replace(/\D/g, '').length < 9)) return setError(t('tr.reg.err.contact'));
    void once(async () => {
      const r = await trainerRegistration.start(contact(), locale);
      setSentTo(r.identifierValue || v); setCode('');
      setWaitUntil(Date.now() + (r.resendAfterSeconds ?? 60) * 1000); setNow(Date.now());
    });
  };
  const verify = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setError(t('tr.reg.err.codeMissing'));
    void once(async () => { const r = await trainerRegistration.confirm(contact(), code.trim()); setCode(''); setRegToken(r.registrationToken); });
  };
  async function create(e: FormEvent) {
    e.preventDefault();
    if (lock.current || !regToken) return;
    if (!name.trim()) return setError(t('tr.reg.err.name'));
    if (!PIN_RE.test(pin)) return setError(t('tr.reg.err.pin'));
    if (pin !== pin2) return setError(t('tr.reg.err.pinMatch'));
    const chosen = pin;
    lock.current = true; setBusy(true); setError(null); setAlready(false);
    // The PIN leaves this page in the request below and is cleared whatever the answer.
    setPin(''); setPin2('');
    try {
      const r = await trainerRegistration.complete(regToken, chosen, name.trim());
      setRegToken(null);
      signIn(r.token, r.user as Parameters<typeof signIn>[1]);
    } catch (err) {
      if (err instanceof ApiError) {
        const c = errorCode(err);
        if (c === 'registration_token_invalid') { setRegToken(null); setSentTo(null); setError(t('tr.reg.err.tookTooLong')); }
        else if (c === 'pin_must_be_4_digits') setError(t('tr.reg.err.pin'));
        else refuse(err);
      // No answer: the account may exist. Creating it again is not offered; signing in is.
      } else { setRegToken(null); setUnsure(true); }
    } finally { lock.current = false; setBusy(false); }
  }

  const errorLine = error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-reg-error">{error}{already && <> <Link className="underline" href="/login/">{t('tr.reg.signIn')}</Link></>}</p>;
  const shown = sentTo ?? value.trim();
  if (unsure) return <div data-testid="tr-reg-unsure" className="space-y-3"><Alert tone="warning">{fmt(t('tr.reg.err.unsureAccount'), { to: shown })}</Alert><Link href="/login/"><Button className="min-h-11">{t('tr.reg.signIn')}</Button></Link></div>;

  if (regToken) {
    return (
      <Card>
        <CardHeader><StepLabel n={2} /><h2 className="font-semibold">{t('tr.reg.s2.title')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{fmt(t('tr.reg.s2.body'), { to: shown })}</p></CardHeader>
        <CardContent>
          <form onSubmit={create} noValidate className="space-y-4" data-testid="tr-reg-pin-form">
            <Field label={t('tr.reg.name')} required><Input value={name} onChange={e => { setName(e.target.value); setError(null); }} maxLength={120} autoComplete="name" data-testid="tr-reg-name" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('tr.reg.pin')} required><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setError(null); }} data-testid="tr-reg-pin" /></Field>
              <Field label={t('tr.reg.pin2')} required><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin2} onChange={e => { setPin2(e.target.value.replace(/\D/g, '')); setError(null); }} data-testid="tr-reg-pin2" /></Field>
            </div>
            {errorLine}
            <Button type="submit" className="min-h-11" disabled={busy} data-testid="tr-reg-create">{busy && <Spinner className="h-4 w-4" />}{t('tr.reg.create')}</Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  const waitSeconds = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  return (
    <>
      <Card>
        <CardHeader><StepLabel n={1} /><h2 className="font-semibold">{t('tr.reg.s1.title')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{t('tr.reg.s1.body')}</p></CardHeader>
        <CardContent className="space-y-4">
          {!sentTo ? (
            <form onSubmit={send} noValidate className="space-y-4" data-testid="tr-reg-contact-form">
              {options.sms && options.email && (
                <div className="flex gap-2" role="radiogroup" aria-label={t('tr.reg.s1.title')}>
                  {(['phone', 'email'] as const).map(k => (
                    <Button key={k} type="button" size="sm" role="radio" aria-checked={kind === k} variant={kind === k ? 'primary' : 'secondary'} className="min-h-11" onClick={() => { setKind(k); setValue(''); setError(null); setAlready(false); }} data-testid={`tr-reg-kind-${k}`}>{t(`tr.reg.kind.${k}` as MessageKey)}</Button>
                  ))}
                </div>
              )}
              {kind === 'phone'
                ? <Field label={t('tr.reg.phone')} hint={t('tr.reg.phoneHint')} required><Input type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={value} onChange={e => { setValue(e.target.value); setError(null); }} data-testid="tr-reg-contact" /></Field>
                : <Field label={t('tr.reg.email')} required><Input type="email" autoComplete="email" maxLength={160} value={value} onChange={e => { setValue(e.target.value); setError(null); }} data-testid="tr-reg-contact" /></Field>}
              {errorLine}
              <Button type="submit" className="min-h-11" disabled={busy} data-testid="tr-reg-send">{busy && <Spinner className="h-4 w-4" />}{t('tr.reg.send')}</Button>
            </form>
          ) : (
            <form onSubmit={verify} noValidate className="space-y-4" data-testid="tr-reg-code-form">
              <p className="text-sm" data-testid="tr-reg-sent">{fmt(t('tr.reg.sentTo'), { to: sentTo })}</p>
              <Field label={t('tr.reg.code')} required><Input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={e => { setCode(e.target.value.replace(/\s/g, '')); setError(null); }} data-testid="tr-reg-code" /></Field>
              {errorLine}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" className="min-h-11" disabled={busy} data-testid="tr-reg-verify">{busy && <Spinner className="h-4 w-4" />}{t('tr.reg.verify')}</Button>
                <Button type="button" variant="secondary" className="min-h-11" disabled={busy || waitSeconds > 0} onClick={() => send()} data-testid="tr-reg-resend">{t('tr.reg.resend')}</Button>
              </div>
              {waitSeconds > 0 && <p className="text-xs text-[var(--color-fg-quaternary)]">{fmt(t('tr.reg.resendIn'), { n: waitSeconds })}</p>}
              <Button type="button" variant="link" className="h-auto min-h-11 px-0" onClick={() => { setSentTo(null); setCode(''); setError(null); setAlready(false); }} data-testid="tr-reg-change">{t('tr.reg.change')}</Button>
            </form>
          )}
        </CardContent>
      </Card>
      <SignInLine />
    </>
  );
}

type Draft = { name: string; nickname: string; gender: string; bio: string; rate: string; specialties: string[]; photo: string; dob: string; instagram: string; facebook: string; twitter: string };

/** Step 3, signed in as the new trainer: the partner agreement and the profile members see. */
function ProfileStep() {
  const { token, user, t, locale } = useApp();
  const router = useRouter();
  const [terms, setTerms] = useState<TermsText | null>(null);
  const [termsFailed, setTermsFailed] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [askDob, setAskDob] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>({ name: user?.displayName ?? '', nickname: '', gender: '', bio: '', rate: '', specialties: [], photo: '', dob: '', instagram: '', facebook: '', twitter: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const file = useRef<HTMLInputElement>(null);
  // The version this page has already put on record, so a profile that is refused afterwards does not accept it again.
  const acceptedVersion = useRef<string | null>(null);

  const loadTerms = useCallback(async () => {
    if (!token) return;
    setTermsFailed(false);
    try { const next = await trainerRegistration.terms(token, locale); setTerms(next); setAgreed(false); } catch { setTermsFailed(true); }
  }, [token, locale]);
  useEffect(() => { void loadTerms(); }, [loadTerms]);
  useEffect(() => {
    if (!token) return;
    let live = true;
    // A trainer who already has a profile has nothing to register: on to the workspace.
    trainerApi.me(token).then(() => { if (live) router.replace('/trainer/'); }).catch(() => { if (live) setChecking(false); });
    trainerRegistration.personalDetails(token).then(d => { if (live) setAskDob(d?.ask === true); }).catch(() => undefined);
    trainerApi.specialties().then(r => { if (live) setOptions(Array.isArray(r) ? r.filter(s => typeof s === 'string') : []); }).catch(() => undefined);
    return () => { live = false; };
  }, [token, router]);

  if (checking) return <div className="flex min-h-[30vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const set = (patch: Partial<Draft>, clear?: string) => { setDraft(d => ({ ...d, ...patch })); setFormError(null); if (clear) setErrors(e => { const n = { ...e }; delete n[clear]; return n; }); };
  async function pickPhoto(f: File | undefined) {
    if (!f) return;
    const out = await fileToPhoto(f, PHOTO_SHARED_MAX_BYTES);
    if ('problem' in out) return setErrors(e => ({ ...e, photo: t(out.problem === 'tooBig' ? 'vw.profile.photoTooBig' : 'vw.profile.photoBad') }));
    set({ photo: out.src }, 'photo');
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    if (!token || !terms || lock.current) return;
    const errs: Record<string, string> = {};
    const nick = draft.nickname.trim();
    if (!draft.name.trim()) errs.name = t('tr.reg.err.name');
    if (nick && (nick.length < 2 || nick.length > 30)) errs.nickname = t('tr.profile.err.nickname');
    if (!draft.photo) errs.photo = t('tr.profile.photoRequired');
    if (!draft.gender) errs.gender = t('tr.reg.err.gender');
    if (!draft.bio.trim()) errs.bio = t('tr.reg.err.bio');
    if (!WHOLE.test(draft.rate.trim())) errs.rate = t('tr.reg.err.rate');
    if (askDob && !/^\d{4}-\d{2}-\d{2}$/.test(draft.dob)) errs.dob = t('tr.reg.err.dob');
    if (!agreed) errs.agree = t('tr.reg.err.agree');
    setErrors(errs);
    if (Object.keys(errs).length) return setFormError(t('tr.profile.fix'));
    lock.current = true; setBusy(true); setFormError(null);
    try {
      // The agreement is put on record first, as in the app. Accepting it again changes nothing.
      if (!terms.accepted && acceptedVersion.current !== terms.version) { await trainerRegistration.acceptTerms(token, terms.version); acceptedVersion.current = terms.version; }
      await trainerRegistration.profile(token, {
        displayName: draft.name.trim(), ...(nick ? { nickname: nick } : {}), photoUrl: draft.photo, gender: draft.gender, bio: draft.bio.trim(),
        hourlyRateTzs: Number(draft.rate.trim()), specialties: draft.specialties,
        socialLinks: { instagram: draft.instagram.trim(), facebook: draft.facebook.trim(), twitter: draft.twitter.trim() },
        ...(askDob ? { dateOfBirth: draft.dob } : {}),
      });
      router.replace('/trainer/');
    } catch (err) {
      if (err instanceof ApiError) {
        const c = errorCode(err);
        if (c === 'terms_version_outdated') { await loadTerms(); setFormError(t('tr.reg.err.termsChanged')); }
        else if (c === 'partner_under_18') setErrors({ dob: t('tr.reg.err.under18') });
        else if (c === 'invalid_field' && errorBody<{ field?: string }>(err)?.field === 'dateOfBirth') setErrors({ dob: t('tr.reg.err.dobInvalid') });
        else if (c === 'invalid_nickname') setErrors({ nickname: t('tr.profile.err.nickname') });
        else if (c === 'gender_required') setErrors({ gender: t('tr.reg.err.gender') });
        else if (c === 'photoUrl_required') setErrors({ photo: t('tr.profile.photoRequired') });
        else if (c === 'invalid_social_handle') setFormError(t('tr.reg.err.social'));
        else setFormError(t(err.status === 413 ? 'tr.profile.err.tooLarge' : 'tr.err.generic'));
      } else setFormError(t('tr.reg.err.unsureProfile'));
    } finally { lock.current = false; setBusy(false); }
  }

  return (
    <form onSubmit={finish} noValidate className="space-y-5" data-testid="tr-reg-profile-form">
      <div><StepLabel n={3} /><h2 className="font-semibold">{t('tr.reg.s3.title')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{t('tr.reg.s3.body')}</p></div>
      <Card>
        <CardHeader><h3 className="font-semibold" data-testid="tr-reg-terms-title">{terms?.title ?? ''}</h3>{terms && <p className="text-xs text-[var(--color-fg-quaternary)]">{fmt(t('tr.reg.terms.version'), { v: terms.version })}</p>}{terms && <p className="text-xs text-[var(--color-fg-quaternary)]" data-testid="tr-reg-terms-draft">{t('tr.reg.terms.draftNote')}</p>}</CardHeader>
        <CardContent className="space-y-3">
          {termsFailed ? <Alert tone="error">{t('tr.reg.terms.failed')} <button type="button" className="underline" onClick={loadTerms}>{t('tr.retry')}</button></Alert>
            : !terms ? <Spinner className="h-5 w-5" />
            : (
              <>
                <div className="max-h-64 space-y-3 overflow-y-auto rounded-xl border border-[var(--color-border-secondary)] p-3 text-sm" tabIndex={0} data-testid="tr-reg-terms">
                  {terms.sections.map((s, i) => <div key={i}>{s.heading && <p className="font-medium">{s.heading}</p>}<p className="whitespace-pre-wrap text-[var(--color-fg-tertiary)]">{s.text}</p></div>)}
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={e => { setAgreed(e.target.checked); setErrors(x => { const n = { ...x }; delete n.agree; return n; }); }} data-testid="tr-reg-agree" />{t('tr.reg.terms.agree')}</label>
                {errors.agree && <p className="text-sm text-[var(--color-error-700)]" role="alert">{errors.agree}</p>}
              </>
            )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label={t('tr.profile.name')} required error={errors.name}><Input value={draft.name} onChange={e => set({ name: e.target.value }, 'name')} maxLength={120} data-testid="tr-reg-pname" /></Field>
          <Field label={t('tr.profile.nickname')} hint={t('tr.profile.nicknameHint')} error={errors.nickname}><Input value={draft.nickname} maxLength={30} onChange={e => set({ nickname: e.target.value }, 'nickname')} data-testid="tr-reg-nickname" /></Field>
          <Field label={t('tr.reg.gender')} required error={errors.gender}>
            <Select value={draft.gender} onChange={e => set({ gender: e.target.value }, 'gender')} data-testid="tr-reg-gender">
              <option value="">{t('tr.reg.gender.choose')}</option>
              {(['male', 'female', 'other'] as const).map(g => <option key={g} value={g}>{t(`tr.reg.gender.${g}` as MessageKey)}</option>)}
            </Select>
          </Field>
          <Field label={t('tr.profile.rate')} required error={errors.rate}><Input inputMode="numeric" autoComplete="off" value={draft.rate} maxLength={9} onChange={e => set({ rate: e.target.value }, 'rate')} data-testid="tr-reg-rate" /></Field>
          {askDob && <Field label={t('tr.reg.dob')} hint={t('tr.reg.dobHint')} required error={errors.dob}><Input type="date" value={draft.dob} onChange={e => set({ dob: e.target.value }, 'dob')} data-testid="tr-reg-dob" /></Field>}
          <div className="sm:col-span-2"><Field label={t('tr.profile.bio')} required error={errors.bio}><Textarea value={draft.bio} maxLength={1000} onChange={e => set({ bio: e.target.value }, 'bio')} data-testid="tr-reg-bio" /></Field></div>
          <div className="space-y-2 sm:col-span-2">
            <p className="text-sm font-medium">{t('tr.reg.photo')} <span className="text-[var(--color-error-600)]">*</span></p>
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {draft.photo && <img src={draft.photo} alt="" className="h-20 w-20 rounded-2xl object-cover" data-testid="tr-reg-photo-preview" />}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} data-testid="tr-reg-photo-file" />
              <Button type="button" variant="secondary" className="min-h-11" onClick={() => file.current?.click()}>{t(draft.photo ? 'tr.reg.photoChange' : 'tr.profile.photoAdd')}</Button>
            </div>
            {errors.photo && <p className="text-sm text-[var(--color-error-700)]" role="alert">{errors.photo}</p>}
          </div>
        </CardContent>
      </Card>
      {options.length > 0 && (
        <Card>
          <CardHeader><h3 className="font-semibold">{t('tr.profile.specialties')}</h3></CardHeader>
          <CardContent><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {options.map(s => <label key={s} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={draft.specialties.includes(s)} data-testid={`tr-reg-specialty-${s}`} onChange={e => set({ specialties: e.target.checked ? [...draft.specialties, s] : draft.specialties.filter(x => x !== s) })} />{s}</label>)}
          </div></CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><h3 className="font-semibold">{t('tr.profile.social')}</h3></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {(['instagram', 'facebook', 'twitter'] as const).map(k => <Field key={k} label={k === 'twitter' ? 'X (Twitter)' : k[0].toUpperCase() + k.slice(1)}><Input value={draft[k]} maxLength={120} onChange={e => set({ [k]: e.target.value } as Partial<Draft>)} data-testid={`tr-reg-${k}`} /></Field>)}
        </CardContent>
      </Card>
      <Alert tone="info"><span data-testid="tr-reg-verify-note">{t(PARTNER_VERIFICATION ? 'tr.ver.next' : 'tr.reg.verifyNext')}</span></Alert>
      {formError && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-reg-form-error">{formError}</p>}
      <Button type="submit" className="min-h-11" disabled={busy || !terms} data-testid="tr-reg-finish">{busy && <Spinner className="h-4 w-4" />}{t('tr.reg.finish')}</Button>
    </form>
  );
}
