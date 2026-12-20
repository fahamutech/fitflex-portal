'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../providers';
import { API_BASE, FITFLEX_ENV } from '@/lib/api';
import { Alert, Spinner } from '@/components/shared';
import { codeFromHash, landingFor, staffFromRedeem, uatSignInAllowed } from '@/lib/uat-sign-in';

type State = 'checking' | 'not_available' | 'missing' | 'refused' | 'error';

// Signing in swaps the portal frame (signed-out to staff), which mounts this page again with the link already wiped.
// Kept outside the component so that second mount knows the link worked and waits for the page change.
let signedInHere = false;

/** Opens a one-time test sign-in link from scripts/uat-staff.mjs (src/lib/uat-sign-in.ts). UAT, test and development builds only. */
export default function UatSignInPage() {
  const { t, signIn } = useApp();
  const [state, setState] = useState<State>('checking');
  const started = useRef(false);

  useEffect(() => {
    if (started.current || signedInHere) return;
    started.current = true;
    const code = codeFromHash(window.location.hash);
    // The link is a password until it is used: never leave it in the address bar or the history.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (!uatSignInAllowed(FITFLEX_ENV)) { setState('not_available'); return; }
    if (!code) { setState('missing'); return; }
    // The code goes once, in a POST body (never in an address), with no referrer and no caching.
    fetch(`${API_BASE}/auth/uat/redeem`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
      cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit',
    })
      .then(async r => {
        if (r.status === 400 || r.status === 401 || r.status === 403) { setState('refused'); return; }
        if (r.status === 404) { setState('not_available'); return; }
        if (!r.ok) { setState('error'); return; }
        const body = await r.json().catch(() => null);
        const staff = staffFromRedeem(body);
        const token = typeof body?.token === 'string' ? body.token : null;
        if (!staff || !token) { setState('error'); return; }
        signedInHere = true;
        signIn(token, staff);
        // A full page change: the portal starts afresh with the new session.
        window.location.replace(landingFor(staff));
      })
      .catch(() => setState('error'));
  }, [signIn]);

  return (
    <div data-testid="uat-sign-in" data-state={state} className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold text-[var(--color-fg-primary)]">{t('uatSignIn.title')}</h1>
      {state === 'checking' ? (
        <p className="flex items-center gap-2 text-sm text-[var(--color-fg-quaternary)]"><Spinner />{t('uatSignIn.checking')}</p>
      ) : (
        <>
          <Alert tone={state === 'error' ? 'warning' : 'error'}>{t(`uatSignIn.${state}`)}</Alert>
          <Link href="/login/" className="text-sm font-semibold text-[var(--color-brand-700)] underline">{t('uatSignIn.toLogin')}</Link>
        </>
      )}
    </div>
  );
}
