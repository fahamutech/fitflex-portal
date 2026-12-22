'use client';
import { TRAINER_PORTAL } from '@/lib/flags';
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { Locale, MessageKey, t as translate } from '@/lib/i18n';
import { api, ApiError, setOnPasswordChangeRequired, setOnUnauthorized, tokenRequiresPasswordChange, type PersonaSummary } from '@/lib/api';
import { wipeAllListsOnSignOut } from '@/components/organizer/kit-desk-offline/desk-store';
import { PwaRegistration } from '@/components/pwa-registration';
import { clearSession as clearMemberSession } from '@/lib/member-api';
import { clearAllPurchaseDrafts } from '@/lib/vendor-purchases';
import { clearAllDrafts } from '@/lib/gym-directory-draft';
import { pendingStore as rewardsRecovery } from '@/lib/loyalty-partner';
import { endUatSessionOnServer } from '@/lib/uat-sign-in';
import { ToastProvider } from '@/components/ui/toast';
import { VendorProvider } from '@/components/vendor-context';
import { OrganizerProvider } from '@/components/organizer-context';

/** Session user types the portal knows (events S2 added event_organizer and organizer_staff, D3). */
export type PortalUserType = 'admin' | 'gym_operator' | 'gym_staff' | 'vendor' | 'vendor_staff' | 'corporate_hr' | 'member' | 'event_organizer' | 'organizer_staff';

export interface PortalAppUser {
  id: string;
  userType: PortalUserType | (string & {});
  gymId?: string;
  email?: string;
  portalUser?: boolean;
  aclPermissions?: string[];
  /** Signed in to look after a B2B organisation's billing (not FitFlex staff, not a gym). */
  organizationUser?: boolean;
  /** Their roles across the organisations they belong to (which screens to offer; the server decides what each shows). */
  organizationRoles?: string[];
  /** Sign-in says this session must replace a start credential first (admins: password; gym staff: PIN). */
  passwordChangeRequired?: boolean;
  /** The account's display name as the sign-in answer gave it (vendor reports name exported files with it). */
  displayName?: string | null;
  /** The organisations those roles are in (B5a: a company HR login's sign-in says so while ORG_ONLY_SPONSORS is on). */
  organizationIds?: string[];
}

interface AppCtx {
  ready: boolean;
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey) => string;
  token: string | null;
  user: PortalAppUser | null;
  signIn: (token: string, user: PortalAppUser) => void;
  signOut: () => void;
  hasPermission: (scope: string) => boolean;
  /** Identity V2: personas this portal session can switch to (empty when V2 is off). */
  switchablePersonas: PersonaSummary[];
  switchPersona: (personaId: string) => Promise<PortalAppUser>;
  /** Identity V2: people join a gym by invitation; the forms that set a PIN for them are replaced. */
  invitesEnabled: boolean;
  /** This session must replace a start credential before anything else (token `pwc`, user.passwordChangeRequired or a 403 password_change_required). */
  passwordChangeRequired: boolean;
}

// Only personas the portal has screens for; members and trainers use the app,
// and admin personas are never switched into. Vendors have a web area (S2).
const PORTAL_PERSONA_TYPES = new Set(['gym_operator', 'gym_staff', 'corporate_hr', 'vendor', 'vendor_staff', 'event_organizer', 'organizer_staff', ...(TRAINER_PORTAL ? ['trainer'] : [])]);

const Ctx = createContext<AppCtx | null>(null);

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp must be inside <Providers>');
  return c;
}

export function Providers({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AppCtx['user']>(null);
  const [ready, setReady] = useState(false);
  const [personas, setPersonas] = useState<PersonaSummary[]>([]);
  const [invitesEnabled, setInvitesEnabled] = useState(false);
  // Set when the server refuses a request with 403 password_change_required (the token claim is read too).
  const [pwcRefused, setPwcRefused] = useState(false);

  useEffect(() => {
    const l = (typeof localStorage !== 'undefined' && localStorage.getItem('locale')) as Locale | null;
    if (l === 'en' || l === 'sw') setLocaleState(l);
    const t = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const u = typeof localStorage !== 'undefined' ? localStorage.getItem('user') : null;
    if (t && u) { setToken(t); setUser(JSON.parse(u)); }
    setReady(true);
  }, []);

  // Keep the document language in step with the chosen language (screen
  // readers, hyphenation, browser translation prompts).
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const setLocale = (l: Locale) => { localStorage.setItem('locale', l); setLocaleState(l); };
  const signIn = (tk: string, u: AppCtx['user']) => {
    // A staff sign-in on this browser ends any member portal session here (shared front-desk computers).
    clearMemberSession();
    localStorage.setItem('token', tk);
    localStorage.setItem('user', JSON.stringify(u));
    setToken(tk); setUser(u); setPwcRefused(false);
  };
  const signOut = useCallback(() => {
    // Events S7 §3.11: signing out removes any saved offline ticket list from this browser. Unsent scans are kept (never lost to a sign-out).
    void wipeAllListsOnSignOut();
    // Vendor S9 §4.9: receive-stock drafts hold cost figures; they go with the session.
    clearAllPurchaseDrafts();
    // Gym directory Quick Add drafts (gym-directory-draft.ts) go with the session too.
    clearAllDrafts();
    clearMemberSession();
    // Rewards D-R73: an unanswered reward confirmation is never inherited by the next person to sign in on this tab.
    rewardsRecovery.clear();
    // UAT test staff (one-time links): end the session on the UAT backend too, not only in this browser.
    endUatSessionOnServer(localStorage.getItem('token'), localStorage.getItem('user'));
    localStorage.removeItem('token'); localStorage.removeItem('user');
    setToken(null); setUser(null); setPersonas([]); setPwcRefused(false);
  }, []);

  // Identity V2: the Person's personas; a 404 means V2 is off.
  useEffect(() => {
    if (!token) { setPersonas([]); return; }
    let cancelled = false;
    api.myPersonas(token)
      .then(r => { if (!cancelled) setPersonas(Array.isArray(r.personas) ? r.personas : []); })
      .catch(() => { if (!cancelled) setPersonas([]); });
    return () => { cancelled = true; };
  }, [token]);

  // Identity V2: /me/invitations answers only while invitations are switched on.
  useEffect(() => {
    if (!token) { setInvitesEnabled(false); return; }
    let cancelled = false;
    api.myInvitations(token)
      .then(r => { if (!cancelled) setInvitesEnabled(Array.isArray(r?.invitations)); })
      // 'user_not_found' is the route answering for an account with no Person yet: still on.
      .catch(e => { if (!cancelled) setInvitesEnabled(e instanceof ApiError && e.status === 404 && (e.body as { error?: string } | null)?.error === 'user_not_found'); });
    return () => { cancelled = true; };
  }, [token]);

  const switchablePersonas = personas.filter(p =>
    p.id !== user?.id && PORTAL_PERSONA_TYPES.has(p.userType) && !p.portalOnly
    && p.accountStatus !== 'suspended' && p.approvalStatus !== 'rejected');

  const switchPersona = useCallback(async (personaId: string) => {
    if (!token) throw new Error('not signed in');
    const res = await api.switchPersona(token, personaId);
    localStorage.setItem('token', res.token);
    localStorage.setItem('user', JSON.stringify(res.user));
    setToken(res.token); setUser(res.user);
    if (Array.isArray(res.personas)) setPersonas(res.personas);
    return res.user;
  }, [token]);

  // Super-admins (no portalUser flag or empty aclPermissions) can access everything.
  // Portal staff users with aclPermissions have granular access.
  const hasPermission = useCallback((scope: string): boolean => {
    if (!user) return false;
    if (user.userType === 'admin' && !user.portalUser) return true;
    return (user.aclPermissions ?? []).includes(scope);
  }, [user]);

  // Auto-logout on 401 from any API call
  useEffect(() => {
    setOnUnauthorized(signOut);
    return () => setOnUnauthorized(null);
  }, [signOut]);

  // Any request refused with 403 password_change_required sends the person to choose their own password (or PIN).
  useEffect(() => {
    setOnPasswordChangeRequired(() => setPwcRefused(true));
    return () => setOnPasswordChangeRequired(null);
  }, []);
  // The session user carries it too (sign-in and the change itself say so); the change route stores false.
  const passwordChangeRequired = !!token && (pwcRefused || tokenRequiresPasswordChange(token) || user?.passwordChangeRequired === true);

  return (
    <Ctx.Provider value={{ ready, locale, setLocale, t: (k) => translate(locale, k), token, user, signIn, signOut, hasPermission, switchablePersonas, switchPersona, invitesEnabled, passwordChangeRequired }}>
      <PwaRegistration />
      <ToastProvider><VendorProvider><OrganizerProvider>{children}</OrganizerProvider></VendorProvider></ToastProvider>
    </Ctx.Provider>
  );
}
