'use client';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '../providers';
import { api, ApiError, ORG_BILLING_ROLES, ORG_PEOPLE_ROLES, VENDOR_USER_TYPES, isPin, type PersonaSummary, type PinLoginResult } from '@/lib/api';
import { fmt } from '@/lib/vendor';
import {
  signInWithGoogleIdToken,
  signInWithEmailPasswordIdToken,
  currentFirebaseEmail,
  isWrongPassword,
  sendVerificationEmail,
  verifiedIdTokenOrNull,
  signOutFirebase,
} from '@/lib/firebase';
import { Button, Card, CardContent, Alert, Spinner, Field } from '@/components/shared';
import { PhotoPanel, LOGIN_HERO_PHOTO } from '@/components/photo-panel';
import { EVENTS_MODULE, GYM_CLAIMS, HERO_IMAGES_REMOTE, MEMBER_PORTAL, PHOTO_HERO_UI, companyRequestUrl, createAccountUrl } from '@/lib/flags';
import { adoptPinSignIn } from '@/lib/member-api';
import { CLAIM_GYM_PATH, GYM_SIGN_IN_PATH, canClaimGym, isGymSignIn } from '@/lib/gym-owner-entry';
import { ORGANIZER_REQUEST_PATH, ORGANIZER_SIGN_IN_PATH, canRequestOrganizer, isOrganizerSignIn } from '@/lib/organizer-entry';
import { TRAINER_PORTAL, TRAINER_REGISTRATION } from '@/lib/flags';

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary in the static export.
  return <Suspense fallback={null}><LoginScreen /></Suspense>;
}

function LoginScreen() {
  const { t, signIn, locale } = useApp();
  const router = useRouter();
  // /login/?for=organizer: someone who wants to run events. After signing in they land on the request form.
  const params = useSearchParams();
  const forOrganizer = isOrganizerSignIn(params);
  // /login/?for=gym: someone whose gym is already listed. After signing in they land on the claim page.
  const forGym = isGymSignIn(params);
  const forRequest = forOrganizer || forGym;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<'choose' | 'email' | 'hr' | 'verify' | 'pin'>('choose');
  const [notice, setNotice] = useState<string | null>(null);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Business sign-in (number or email + PIN): offered only when the server says it is on.
  const [pinLogin, setPinLogin] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    api.authOptions()
      .then(o => { if (!cancelled) setPinLogin(o?.pinLogin === true); })
      .catch(() => { if (!cancelled) setPinLogin(false); });
    return () => { cancelled = true; };
  }, []);

  function handleSuccess(token: string, user: { id: string; userType: string; gymId?: string; portalUser?: boolean; aclPermissions?: string[]; email?: string; organizationUser?: boolean; organizationRoles?: string[]; organizationIds?: string[] }) {
    signIn(token, user);
    // An organisation user lands on what their role is for: its people, else its billing, else its programmes.
    const roles = user.organizationRoles ?? [];
    // The frame (Shell) sends them to the same page, so the two never disagree.
    if (forOrganizer && !VENDOR_USER_TYPES.has(user.userType) && !(TRAINER_PORTAL && user.userType === 'trainer') && canRequestOrganizer(user)) { router.replace(ORGANIZER_REQUEST_PATH); return; }
    if (forGym && canClaimGym(user)) { router.replace(CLAIM_GYM_PATH); return; }
    const orgHome = roles.some(r => ORG_PEOPLE_ROLES.has(r)) ? '/org/people' : roles.some(r => ORG_BILLING_ROLES.has(r)) ? '/org' : '/org/programmes';
    router.replace(VENDOR_USER_TYPES.has(user.userType) ? '/vendor/' : TRAINER_PORTAL && user.userType === 'trainer' ? '/trainer/' : user.userType === 'admin' ? '/admin' : user.organizationUser ? orgHome : user.userType === 'corporate_hr' ? '/hr' : '/dashboard');
  }

  // Google or email: a business, gym, organisation or FitFlex role opens the portal; a plain member opens their member
  // area, with the member session only (as after PIN sign-in). The Firebase sign-in is dropped: /m does not use it, and
  // on a shared computer it must not outlive the member session.
  async function openPortalSession(session: Awaited<ReturnType<typeof api.portalSession>>) {
    if (!session.memberOnly) { handleSuccess(session.token, session.user); return; }
    // A member who wants to organize events or claim a gym: that page needs the portal session.
    if (forRequest) { await signOutFirebase().catch(() => undefined); handleSuccess(session.token, session.user); return; }
    const member = await adoptPinSignIn({ token: session.token, user: session.user });
    await signOutFirebase().catch(() => undefined);
    if (member.ok) router.replace('/m/');
    else setError(t('member.login.noAccount'));
  }

  // Portal personas a member or trainer session can move to, the business first.
  // With the trainer workspace on, a trainer persona is the last resort: a business or gym role comes first.
  // An organizer comes after a business or gym role, as with Google and email; first when that is what they came for.
  const ORGANIZER_ROLES = EVENTS_MODULE ? ['event_organizer', 'organizer_staff'] : [];
  const PIN_SWITCH_ORDER = [...(forOrganizer ? ORGANIZER_ROLES : forGym ? ['gym_operator'] : []), 'vendor', 'vendor_staff', 'gym_operator', 'gym_staff', 'corporate_hr', ...(forOrganizer ? [] : ORGANIZER_ROLES), ...(TRAINER_PORTAL ? ['trainer'] : [])];
  const PORTAL_TYPES = new Set(['admin', 'gym_operator', 'gym_staff', 'corporate_hr', 'vendor', 'vendor_staff', ...ORGANIZER_ROLES]);

  async function onPinSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setNotice(null); setPinError(null);
    if (!isPin(pin)) { setPinError(t('login.pinFormat')); pinRef.current?.focus(); return; }
    await signInWithPin(identifier.trim(), pin);
  }

  /** Sign in with a number or email and the PIN that FitFlex keeps. */
  async function signInWithPin(id: string, pin: string) {
    setBusy(true);
    try {
      const res: PinLoginResult = await api.pinLogin({ ...(id.includes('@') ? { email: id } : { phone: id }), pin });
      if (res.setupRequired) { setNotice(t('login.pinSetupInApp')); return; }
      if (res.startPin || res.onboarding || !res.token || !res.user) { setNotice(t('login.pinNoBusiness')); return; }
      if (PORTAL_TYPES.has(res.user.userType)) { handleSuccess(res.token, res.user); return; }
      // A member or trainer session: move to a portal persona of the same person, or refuse (nothing stored).
      const personas: PersonaSummary[] = Array.isArray(res.personas) ? res.personas : [];
      const usable = personas.filter(p => !p.portalOnly && p.accountStatus !== 'suspended' && p.approvalStatus !== 'rejected');
      const target = PIN_SWITCH_ORDER.map(type => usable.find(p => p.userType === type)).find(p => p && p.id !== res.user!.id);
      // Already signed in as the trainer and no business or gym role to prefer: open the trainer workspace.
      if (!target && TRAINER_PORTAL && res.user.userType === 'trainer') { handleSuccess(res.token, res.user); return; }
      if (target) {
        const switched = await api.switchPersona(res.token, target.id);
        handleSuccess(switched.token, switched.user);
        return;
      }
      // No portal persona: someone who looks after a company (B2B organisation) opens its area, as with Google/email.
      const organizations = await api.myOrganizations(res.token).then(r => r?.organizations ?? []).catch(() => []);
      if (organizations.length) {
        handleSuccess(res.token, { ...res.user, organizationUser: true, organizationRoles: [...new Set(organizations.map(o => o.role))] });
        return;
      }
      // A member who wants to organize events or claim a gym: on to that page, with the portal session.
      if (forRequest && res.user.userType === 'member') { handleSuccess(res.token, res.user); return; }
      // A member with no business or organisation role: open their member area (/m), the one sign-in for everyone.
      if (MEMBER_PORTAL) {
        const member = await adoptPinSignIn(res as unknown as Record<string, unknown>);
        if (member.ok) { router.replace('/m/'); return; }
      }
      // Nothing usable: say why, and store nothing.
      const off = (type: string) => personas.some(p => p.userType === type && p.accountStatus === 'suspended');
      setError(off('vendor') ? t('login.suspendedBusiness') : off('vendor_staff') ? t('login.vendorStaffDisabled') : t('login.pinNoAccess'));
    } catch (err) {
      const code = err instanceof ApiError ? (err.body as { error?: string } | null)?.error : undefined;
      const status = err instanceof ApiError ? err.status : 0;
      if (code === 'invalid_credentials') {
        setError(t('login.pinWrong'));
        setPin('');
        pinRef.current?.focus();
      } else if (code === 'too_many_attempts') {
        const seconds = Number((err as ApiError).body && ((err as ApiError).body as { retryAfterSeconds?: number }).retryAfterSeconds) || 60;
        setError(fmt(t('login.pinTooMany'), { minutes: Math.max(1, Math.ceil(seconds / 60)) }));
      } else if (code === 'pin_reset_required') {
        setError(t('login.pinLocked'));
      } else if (code === 'vendor_staff_inactive') {
        setError(t('login.vendorStaffDisabled'));
      } else if (code === 'no_profile') {
        setError(t('login.pinNoAccess'));
      } else if (code === 'account_suspended') {
        setError(t('login.suspendedBusiness'));
      } else if (code === 'person_not_active') {
        setError(t('login.suspended'));
      } else if (status === 404 || code === 'pin_not_configured') {
        // Switched off on the server: hide the method and send them back to the other options.
        setPinLogin(false);
        setMethod('choose');
        setError(t('login.pinUnavailable'));
      } else {
        setError(t('login.error'));
      }
    } finally {
      setBusy(false);
    }
  }

  function mapError(err: unknown): string {
    if (err instanceof ApiError) {
      const body = err.body as any;
      if (body?.error === 'admin_self_registration_not_allowed' || body?.error === 'profile_not_found')
        return t(MEMBER_PORTAL ? 'member.login.noAccount' : 'login.adminRequired');
      if (body?.error === 'vendor_staff_inactive')
        return t('login.vendorStaffDisabled');
      if (body?.error === 'session_ended')
        return t('login.sessionEnded');
      if (body?.error === 'vendor_account_suspended')
        return t('login.suspendedBusiness');
      if (body?.error === 'account_suspended')
        return t('login.suspended');
      return t('login.error');
    }
    const authCode = typeof err === 'object' && err && 'code' in err ? String((err as { code?: string }).code) : '';
    const message = err instanceof Error ? err.message : '';
    if (
      authCode === 'auth/popup-blocked' ||
      authCode === 'auth/web-storage-unsupported' ||
      message.includes('Google sign-in could not be loaded') ||
      message.includes('Google sign-in is unavailable')
    ) {
      return t('login.googleUnavailable');
    }
    if (
      authCode === 'auth/popup-closed-by-user' ||
      message.includes('cancelled') ||
      message.includes('popup_closed') ||
      message.includes('access_denied')
    ) {
      return t('login.cancelled');
    }
    return message || t('login.error');
  }

  async function onGoogleSignIn() {
    setError(null);
    setBusy(true);
    try {
      const idToken = await signInWithGoogleIdToken();
      await openPortalSession(await api.portalSession(idToken));
    } catch (err) {
      if (needsEmailVerification(err)) return startVerification();
      await endStaleFirebaseSession(err);
      setError(mapError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const idToken = await signInWithEmailPasswordIdToken(email, password);
      await openPortalSession(await api.portalSession(idToken));
    } catch (err) {
      if (needsEmailVerification(err)) return startVerification();
      // An email account made with a FitFlex code has no Firebase password: FitFlex keeps its PIN.
      if (pinLogin && isPin(password) && isWrongPassword(err)) return await signInWithPin(email.trim(), password);
      await endStaleFirebaseSession(err);
      setError(mapError(err));
    } finally {
      setBusy(false);
    }
  }

  // 401 session_ended: this Firebase sign-in is older than the account's last password change (for
  // example a Firebase session cached in this browser). Drop it so the next try signs in afresh.
  async function endStaleFirebaseSession(err: unknown) {
    if (err instanceof ApiError && (err.body as { error?: string } | null)?.error === 'session_ended') {
      await signOutFirebase().catch(() => undefined);
      setPassword('');
      setMethod(m => (m === 'verify' ? 'choose' : m));
      setNotice(null);
    }
  }

  // The backend refuses a sign-in (409 email_verification_required) when an
  // unverified email would claim a FitFlex account this Firebase login
  // doesn't own. Keep the Firebase session, send the link, and retry after.
  function needsEmailVerification(err: unknown) {
    return err instanceof ApiError && (err.body as any)?.error === 'email_verification_required';
  }

  async function startVerification() {
    setError(null);
    setVerifyEmail(currentFirebaseEmail() ?? email);
    setMethod('verify');
    await resendVerification();
  }

  async function resendVerification() {
    try {
      await sendVerificationEmail();
      setNotice(t('login.verifySent'));
    } catch {
      setNotice(t('login.verifySendFailed'));
    }
  }

  async function onVerifiedContinue() {
    setError(null);
    setBusy(true);
    try {
      const idToken = await verifiedIdTokenOrNull();
      if (!idToken) {
        setNotice(t('login.verifyNotYet'));
        return;
      }
      await openPortalSession(await api.portalSession(idToken));
    } catch (err) {
      if (needsEmailVerification(err)) setNotice(t('login.verifyNotYet'));
      else { await endStaleFirebaseSession(err); setError(mapError(err)); }
    } finally {
      setBusy(false);
    }
  }

  async function useOtherAccount() {
    try {
      await signOutFirebase();
    } catch {
      // Leaving the verify step matters more than a failed sign-out.
    }
    setNotice(null);
    setError(null);
    setMethod('choose');
  }

  // Company HR signs in with the email + password FitFlex set up (not Firebase).
  async function onHrSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { token, user } = await api.hrLogin(email.trim(), password);
      handleSuccess(token, user);
    } catch (err) {
      const code = err instanceof ApiError ? (err.body as any)?.error : null;
      setError(code === 'invalid_credentials' ? t('login.hrInvalid') : code === 'account_suspended' ? t('login.suspended') : t('login.error'));
    } finally {
      setBusy(false);
    }
  }

  const signInColumn = (
      <div className="w-full max-w-sm">
        {/* No brand mark here: the login header already carries the logo (spec §12, F-7). */}
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold text-[var(--color-fg-primary)]">{t(forOrganizer ? 'login.organizer.heading' : forGym ? 'login.gym.heading' : MEMBER_PORTAL ? 'member.login.heading' : 'login.heading')}</h1>
          <p className="mt-1.5 text-sm text-[var(--color-fg-quaternary)]">
            {t(forOrganizer ? 'login.organizer.sub' : forGym ? 'login.gym.sub' : MEMBER_PORTAL ? 'member.login.sub' : 'login.assignedAccount')}
          </p>
        </div>

        <Card>
          <CardContent className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}

            {method === 'choose' && (
              <>
                {/* Google sign-in */}
                <Button
                  type="button"
                  size="lg"
                  disabled={busy}
                  className="w-full"
                  data-testid="google-submit"
                  onClick={onGoogleSignIn}
                >
                  {busy ? (
                    <><Spinner className="h-4 w-4 text-white" /> {t('login.signingIn')}</>
                  ) : (
                    <>
                      <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#fff" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                        <path fill="#fff" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                        <path fill="rgba(255,255,255,0.7)" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
                        <path fill="rgba(255,255,255,0.7)" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                      </svg>
                      {t('login.google')}
                    </>
                  )}
                </Button>

                {/* Divider */}
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-[var(--color-border-secondary)]" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-[var(--color-bg-primary)] px-2 text-[var(--color-fg-quaternary)]">{t('login.or')}</span>
                  </div>
                </div>

                {/* Email/password option */}
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="w-full"
                  data-testid="email-method-btn"
                  onClick={() => setMethod('email')}
                >
                  {t('login.emailMethod')}
                </Button>
                {pinLogin && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    className="w-full h-auto min-h-11 whitespace-normal py-2"
                    data-testid="pin-method-btn"
                    onClick={() => { setMethod('pin'); setError(null); setNotice(null); setPinError(null); }}
                  >
                    {t(MEMBER_PORTAL ? 'login.pinHeading' : 'login.pinMethod')}
                  </Button>
                )}
                {/* A company HR login can't become an organizer or a gym owner: not offered to someone who came for that. */}
                {!forRequest && (
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => { setMethod('hr'); setError(null); }}
                    className="h-auto w-full px-0 text-sm font-medium"
                    data-testid="hr-method-btn"
                  >
                    {t('login.hrMethod')}
                  </Button>
                )}
              </>
            )}

            {method === 'hr' && (
              <form onSubmit={onHrSignIn} className="space-y-4" data-testid="hr-login-form">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('login.hrHeading')}</p>
                  <p className="text-xs text-[var(--color-fg-quaternary)]">{t('login.hrHint')}</p>
                </div>
                <Field label={t('login.email')}>
                  <input type="email" className="ui-input" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required data-testid="hr-email-input" />
                </Field>
                <Field label={t('login.password')}>
                  <input type="password" className="ui-input" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required data-testid="hr-password-input" />
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={busy} data-testid="hr-submit">
                  {busy ? <><Spinner className="h-4 w-4 text-white" /> {t('login.signingIn')}</> : t('login.submit')}
                </Button>
                <Button
                  type="button"
                  variant="link"
                  onClick={() => { setMethod('choose'); setError(null); }}
                  className="h-auto w-full px-0 text-xs font-normal text-[var(--color-fg-quaternary)] hover:text-[var(--color-fg-secondary)] hover:no-underline"
                >
                  {t('login.back')}
                </Button>
              </form>
            )}

            {method === 'pin' && (
              <form onSubmit={onPinSignIn} className="space-y-4" data-testid="pin-login-form" noValidate>
                <div>
                  <p className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('login.pinHeading')}</p>
                  <p className="text-xs text-[var(--color-fg-quaternary)]">{t('login.pinHint')}</p>
                </div>
                {notice && <Alert tone="info">{notice}</Alert>}
                <Field label={t('login.identifier')} required>
                  <input
                    type="text"
                    inputMode="email"
                    className="ui-input"
                    value={identifier}
                    onChange={e => setIdentifier(e.target.value)}
                    autoComplete="username"
                    required
                    data-testid="pin-identifier-input"
                  />
                </Field>
                <Field label={t('login.pin')} required error={pinError ?? undefined}>
                  <input
                    ref={pinRef}
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    className="ui-input"
                    value={pin}
                    onChange={e => { setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); setPinError(null); }}
                    autoComplete="current-password"
                    required
                    data-testid="pin-input"
                  />
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={busy || !identifier.trim()} data-testid="pin-submit">
                  {busy ? <><Spinner className="h-4 w-4 text-white" /> {t('login.signingIn')}</> : t('login.submit')}
                </Button>
                <p className="text-xs text-[var(--color-fg-quaternary)]">{t('login.pinForgot')}</p>
                <Button
                  type="button"
                  variant="link"
                  onClick={() => { setMethod('choose'); setError(null); setNotice(null); }}
                  className="h-auto w-full px-0 text-xs font-normal text-[var(--color-fg-quaternary)] hover:text-[var(--color-fg-secondary)] hover:no-underline"
                >
                  {t('login.back')}
                </Button>
              </form>
            )}

            {method === 'verify' && (
              <div className="space-y-4" data-testid="verify-email-step">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('login.verifyTitle')}</p>
                  <p className="text-xs text-[var(--color-fg-quaternary)]">{t('login.verifyBody').replace('{email}', verifyEmail)}</p>
                </div>
                {notice && <Alert tone="info">{notice}</Alert>}
                <Button type="button" size="lg" className="w-full" disabled={busy} onClick={onVerifiedContinue} data-testid="verify-email-continue">
                  {busy ? <><Spinner className="h-4 w-4 text-white" /> {t('login.signingIn')}</> : t('login.verifyContinue')}
                </Button>
                <Button
                  type="button"
                  variant="link"
                  onClick={resendVerification}
                  disabled={busy}
                  className="h-auto w-full px-0 text-sm font-medium"
                  data-testid="verify-email-resend"
                >
                  {t('login.verifyResend')}
                </Button>
                <Button
                  type="button"
                  variant="link"
                  onClick={useOtherAccount}
                  className="h-auto w-full px-0 text-xs font-normal text-[var(--color-fg-quaternary)] hover:text-[var(--color-fg-secondary)] hover:no-underline"
                  data-testid="verify-email-other-account"
                >
                  {t('login.verifyOtherAccount')}
                </Button>
              </div>
            )}

            {method === 'email' && (
              <form onSubmit={onEmailSignIn} className="space-y-4">
                <Field label={t('login.email')}>
                  <input
                    type="email"
                    className="ui-input"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                    data-testid="email-input"
                  />
                </Field>
                <Field label={t('login.password')}>
                  <input
                    type="password"
                    className="ui-input"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    data-testid="password-input"
                  />
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={busy} data-testid="email-submit">
                  {busy ? <><Spinner className="h-4 w-4 text-white" /> {t('login.signingIn')}</> : t('login.submit')}
                </Button>
                <Button
                  type="button"
                  variant="link"
                  onClick={() => { setMethod('choose'); setError(null); }}
                  className="h-auto w-full px-0 text-xs font-normal text-[var(--color-fg-quaternary)] hover:text-[var(--color-fg-secondary)] hover:no-underline"
                >
                  {t('login.back')}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        {/* New customers register in the web app; the portal creates no accounts. Someone who came to organize events or claim a gym keeps
            this page open while they register, then signs in here. */}
        {MEMBER_PORTAL && (
          <div className="mt-6 text-center" data-testid="login-create-account">
            <p className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('member.login.newHere')}</p>
            {forRequest && <p className="mt-1 text-sm text-[var(--color-fg-secondary)]" data-testid={forGym ? 'login-gym-new' : 'login-organizer-new'}>{t(forGym ? 'login.gym.newHere' : 'login.organizer.newHere')}</p>}
            <a
              href={createAccountUrl(locale, { memberOnly: forRequest })}
              {...(forRequest ? { target: '_blank', rel: 'noopener' } : {})}
              className="mt-2.5 inline-flex h-11 w-full items-center justify-center rounded-full border border-[var(--color-border-input)] bg-[var(--color-bg-primary)] px-5 text-base font-semibold text-[var(--color-fg-primary)] transition-colors duration-100 hover:bg-[var(--color-bg-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2"
              data-testid="login-create-account-link"
            >
              {t('member.login.create')}
            </a>
          </div>
        )}
        {forRequest ? (
          <p className="mt-5 text-center text-sm">
            <Link href="/login/" className="text-[var(--color-brand-700)] underline-offset-4 hover:underline" data-testid={forGym ? 'login-gym-back' : 'login-organizer-back'}>{t('login.organizer.back')}</Link>
          </p>
        ) : (
          <>
            {/* Everyone who doesn't start as a member: what to do, in one place. */}
            {(EVENTS_MODULE || TRAINER_REGISTRATION || MEMBER_PORTAL || GYM_CLAIMS) && (
              <section className="mt-8" aria-labelledby="login-partners-title" data-testid="login-partners">
                <h2 id="login-partners-title" className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('login.partners.title')}</h2>
                <ul className="mt-2 divide-y divide-[var(--color-border-canvas)] border-y border-[var(--color-border-canvas)]">
                  {EVENTS_MODULE && <EntryLink href={ORGANIZER_SIGN_IN_PATH} title={t('login.organizerLink')} body={t('login.organizerHint')} testId="login-organizer-link" />}
                  {GYM_CLAIMS && <EntryLink href={GYM_SIGN_IN_PATH} title={t('login.gymLink')} body={t('login.gymHint')} testId="login-gym-link" />}
                  {MEMBER_PORTAL && <EntryLink href={companyRequestUrl(locale)} title={t('login.companyLink')} body={t('login.companyHint')} testId="login-company-link" />}
                  {TRAINER_REGISTRATION && <EntryLink href="/trainer/register/" title={t('tr.reg.link')} testId="login-trainer-register" />}
                </ul>
              </section>
            )}
            <p className="mt-4 text-center text-xs text-[var(--color-fg-quaternary)]">
              {t(MEMBER_PORTAL ? 'member.login.partnerAccounts' : 'login.noSelfRegistration')}
            </p>
          </>
        )}
      </div>
  );

  // Photo hero layout (spec photo-hero-screens §12), dormant unless
  // NEXT_PUBLIC_PHOTO_HERO_UI=true at build time. The card is unchanged.
  if (PHOTO_HERO_UI) {
    return (
      <div className="flex min-h-[calc(100vh-4rem)] flex-col lg:flex-row" data-testid="login-photo-layout">
        <PhotoPanel
          photo={LOGIN_HERO_PHOTO}
          eyebrow={t(MEMBER_PORTAL ? 'member.login.hero.eyebrow' : 'login.hero.eyebrow')}
          headlineLead={t(MEMBER_PORTAL ? 'member.login.hero.lead' : 'login.hero.lead')}
          headlineAccent={t(MEMBER_PORTAL ? 'member.login.hero.accent' : 'login.hero.accent')}
          subline={t(MEMBER_PORTAL ? 'member.login.hero.sub' : 'login.hero.sub')}
          remoteSlot={HERO_IMAGES_REMOTE ? 'portalLogin' : undefined}
          data-testid="login-photo-panel"
        />
        <div className="flex flex-1 items-center justify-center p-4 lg:p-8">{signInColumn}</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-4">
      {signInColumn}
    </div>
  );
}

/** One row under "For partners and companies": what it is, and one line on what happens next. */
function EntryLink({ href, title, body, testId }: { href: string; title: string; body?: string; testId: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-11 items-center justify-between gap-3 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2" data-testid={testId}>
        <span>
          <span className="block text-sm font-semibold text-[var(--color-brand-700)]">{title}</span>
          {body && <span className="mt-0.5 block text-sm text-[var(--color-fg-secondary)]">{body}</span>}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--color-fg-quaternary)]" aria-hidden="true" />
      </Link>
    </li>
  );
}
