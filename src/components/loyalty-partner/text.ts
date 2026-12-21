'use client';
import { useCallback } from 'react';
import { useApp } from '../../../app/providers';
import type { MessageKey } from '@/lib/i18n';

/** t() with {placeholders}, for the M6e Rewards screens. */
export function useTx() {
  const { t } = useApp();
  return useCallback((key: string, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(key as MessageKey)), [t]);
}
