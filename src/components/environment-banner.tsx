'use client';
import { useEffect, useRef } from 'react';
import { useApp } from '../../app/providers';
import { API_BASE, FITFLEX_ENV } from '@/lib/api';
import type { MessageKey } from '@/lib/i18n';

/**
 * Says, on every screen of a non-production portal, which environment it is and which backend it uses (Scope C2;
 * config/environment.mjs). A small fixed strip at the bottom: it takes no room from the page and lets clicks through.
 * Production shows nothing.
 */
export function EnvironmentBanner() {
  const { t } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  // Publishes its height as --env-banner-h so sticky action bars sit above the strip instead of under it (D-R114).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty('--env-banner-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty('--env-banner-h'); };
  }, []);
  if (FITFLEX_ENV === 'production') return null;
  let api = API_BASE;
  try { api = new URL(API_BASE).host; } catch { /* shown as set */ }
  const text = t('env.banner').replace('{env}', t(`env.name.${FITFLEX_ENV}` as MessageKey)).replace('{api}', api);
  return (
    <div ref={ref} data-testid="env-banner" data-env={FITFLEX_ENV}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] bg-[var(--color-warning-50)] px-3 py-1 text-center text-xs font-semibold text-[var(--color-warning-700)] ring-1 ring-[var(--color-warning-200)] [overflow-wrap:anywhere]">
      {/* At most two lines (large text, narrow phones) so it never takes the screen; the full text stays for screen readers. */}
      <span className="line-clamp-2">{text}</span>
    </div>
  );
}
