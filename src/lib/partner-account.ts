// A partner's own account details on the web (flag NEXT_PUBLIC_PARTNER_ACCOUNT): name and profile number, and the
// mobile numbers and emails they sign in with (see, prove, replace). The routes the app's "Edit details" and
// "Mobile number and email" screens call.
import { request } from './api';

export interface AccountUser { id?: string; displayName?: string | null; phone?: string | null; email?: string | null; userType?: string | null }
export interface Identifier { type: 'email' | 'phone'; value: string; verified?: boolean }
export interface Identifiers { identifiers: Identifier[]; unverified: Identifier[]; secondContact: { missing: 'email' | 'phone' } | null }
export interface CodeSent { sent?: boolean; channel?: string; identifierType?: string; identifierValue?: string; expiresInSeconds?: number; resendAfterSeconds?: number }
export type SignInOptions = { pinLogin?: boolean; pinReset?: boolean; recovery?: boolean; smsCodes?: boolean; emailCodes?: boolean };

const PIN_REFUSALS = new Set(['pin_incorrect', 'invalid_credentials', 'too_many_attempts', 'pin_reset_required', 'pin_not_set', 'pin_not_configured']);
const contact = (type: 'email' | 'phone', value: string) => (type === 'email' ? { email: value } : { phone: value });
const post = <T>(path: string, body: unknown, token: string) => request<T>(path, { method: 'POST', body: JSON.stringify(body) }, token);

export const partnerAccountApi = {
  me: (token: string) => request<{ user?: AccountUser } & AccountUser>('/me', {}, token),
  /** Only the name and the profile number are sent; nothing else on the profile changes. */
  saveProfile: (token: string, data: { displayName: string; phone: string }) => post<unknown>('/me/profile', data, token),
  /** What the sign-in screens may offer: which code channels work, and whether a contact can be replaced (`recovery`). */
  options: () => request<SignInOptions>('/auth/options'),
  /** 404 while the server has verified contacts switched off. */
  identifiers: (token: string) => request<Identifiers>('/me/identifiers', {}, token),
  /** Sends a code to a number (SMS) or email the person wants to prove is theirs. */
  requestCode: (token: string, type: 'email' | 'phone', value: string, locale: string) => post<CodeSent>('/me/identifiers/verify/request', { ...contact(type, value), locale }, token),
  confirmCode: (token: string, type: 'email' | 'phone', value: string, code: string) => post<unknown>('/me/identifiers/verify/confirm', { ...contact(type, value), code }, token),
  /** Replace the number or email they sign in with: their PIN and the new value; a code goes to the new value. A wrong PIN counts toward the sign-in lockout. */
  requestChange: (token: string, type: 'email' | 'phone', value: string, pin: string, locale: string) =>
    // A refused PIN is an answer about the PIN, never a dead session: it must not sign the person out, whatever status it carries.
    request<CodeSent>('/me/identifiers/change/request', { method: 'POST', body: JSON.stringify({ ...contact(type, value), pin, locale }) }, token,
      body => PIN_REFUSALS.has(String((body as { error?: unknown } | null)?.error ?? ''))),
  confirmChange: (token: string, type: 'email' | 'phone', value: string, code: string, locale: string) => post<unknown>('/me/identifiers/change/confirm', { ...contact(type, value), code, locale }, token),
};

/** The same support line the app's Help opens (WhatsApp). */
export const SUPPORT_WHATSAPP_URL = 'https://wa.me/255786670499';
