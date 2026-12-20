// Which backend a portal build talks to, decided once when it is built or started (Scope C2, owner approval 2026-12-15;
// docs/gym-directory/32-portal-environments.md). Plain JavaScript so next.config.mjs and the tests share it.
//
//   NEXT_PUBLIC_API_BASE     the backend address. REQUIRED: there is no default any more, so nothing silently uses the live one.
//   NEXT_PUBLIC_FITFLEX_ENV  production | staging | uat | test | development (optional, see below).
//
// Rules:
//   1. No API address, or not an http(s) address: refused.
//   2. An environment name that is not on the list: refused.
//   3. A non-production environment pointed at the live backend: refused.
//   4. Declared production pointed at any other backend: refused.
//   5. Nothing declared: a production BUILD of the live address is production (how the deploy workflow builds today, so
//      production behaviour is unchanged). A development server on the live address is refused unless production is
//      declared on purpose. Any other address is development.
// Every environment but production shows a banner naming it and the backend.
export const PRODUCTION_API = 'https://fitflex-faas.bfast.smartstock.co.tz';
export const ENVIRONMENTS = ['production', 'staging', 'uat', 'test', 'development'];

const hostOf = (u) => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.host.toLowerCase() : null; } catch { return null; } };
export const isProductionApi = (u) => hostOf(u) === hostOf(PRODUCTION_API);

/**
 * @param {{ apiBase?: string, declared?: string, building: boolean }} input
 * @returns {{ ok: true, env: string, apiBase: string } | { ok: false, code: string, message: string }}
 */
export function resolveEnvironment({ apiBase, declared, building }) {
  const api = (apiBase ?? '').trim().replace(/\/+$/, '');
  const name = (declared ?? '').trim().toLowerCase();
  const no = (code, message) => ({ ok: false, code, message: `[portal] ${message}` });
  if (!api) return no('api_base_missing', 'NEXT_PUBLIC_API_BASE is not set. Set it to the backend this build must use (a local or test backend for anything but production).');
  if (!hostOf(api)) return no('api_base_invalid', `NEXT_PUBLIC_API_BASE "${api}" is not an http(s) address.`);
  if (name && !ENVIRONMENTS.includes(name)) return no('environment_unknown', `NEXT_PUBLIC_FITFLEX_ENV "${name}" is not one of ${ENVIRONMENTS.join(', ')}.`);
  const live = isProductionApi(api);
  if (name && name !== 'production' && live) return no('non_production_on_live_api', `A ${name} build cannot use the live backend ${api}. Point NEXT_PUBLIC_API_BASE at a ${name} backend.`);
  if (name === 'production' && !live) return no('production_on_other_api', `A production build must use the live backend, not ${api}.`);
  if (!name && live && !building) return no('development_on_live_api', `This development server would use the live backend ${api}. Point NEXT_PUBLIC_API_BASE at a local or test backend, or set NEXT_PUBLIC_FITFLEX_ENV=production on purpose.`);
  return { ok: true, env: name || (live ? 'production' : 'development'), apiBase: api };
}
