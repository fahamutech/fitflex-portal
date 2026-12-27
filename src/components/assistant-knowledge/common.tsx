'use client';
// Flexi · AI Assistant Management (AI-2C): pieces shared by its sections.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Badge, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import type { MessageKey } from '@/lib/i18n';
import { AkKey, isAkKey } from '@/lib/i18n-assistant-knowledge';
import { eat, KbEvent, LangView, Perm, refusal } from '@/lib/assistant-knowledge';

export type Tone = 'default' | 'success' | 'danger' | 'warning' | 'brand' | 'gray' | 'info';
/** The module's own strings, typed: `k('ak.title')`; `kx('ak.state.', value)` for a server value, falling back to the value. */
export function useAk() {
  const { t, token, locale, user } = useApp();
  const k = useCallback((key: AkKey) => t(key as MessageKey), [t]);
  const kx = useCallback((prefix: string, value: string | null | undefined, fallback?: string) => {
    const key = `${prefix}${value ?? ''}`;
    return isAkKey(key) ? t(key as MessageKey) : (fallback ?? String(value ?? ''));
  }, [t]);
  const when = useCallback((value: string | null | undefined) => eat(value, locale), [locale]);
  return { k, kx, when, token: token ?? '', locale, user };
}
export type Ak = ReturnType<typeof useAk>;

/** A refusal from the server in words. Unknown codes get the general sentence with the code, so support can be told. */
export function errorText(ak: Pick<Ak, 'k' | 'kx'>, e: unknown): string {
  const r = refusal(e);
  if (r.code === 'network') return ak.k('ak.err.network');
  const known = ak.kx('ak.err.', r.code, '');
  const problems = Array.isArray(r.body.problems) ? ` ${(r.body.problems as unknown[]).map(String).join(', ')}` : '';
  if (known) return `${known}${problems}`;
  if (r.status === 409 && /key/i.test(r.code)) return ak.k('ak.err.article_key_taken');
  return `${ak.k('ak.err.generic')} (${r.code})`;
}

const STATE_TONE: Record<string, Tone> = { draft: 'gray', pending_review: 'info', changes_requested: 'warning', approved: 'brand', scheduled: 'info', published: 'success', suspended: 'warning', withdrawn: 'danger', archived: 'gray', expired: 'danger' };
export function StateBadge({ state }: { state: string | null | undefined }) {
  const { kx } = useAk();
  if (!state) return null;
  return <span data-testid="ak-state" data-state={state}><Badge tone={STATE_TONE[state] ?? 'default'} dot>{kx('ak.state.', state)}</Badge></span>;
}
const LANG_TONE: Record<LangView, Tone> = { missing: 'gray', draft: 'gray', pending_native_review: 'warning', approved: 'success', outdated: 'danger' };
export function LangBadge({ locale, view }: { locale: string; view: LangView }) {
  const { kx } = useAk();
  return <span data-testid={`ak-lang-${locale}`} data-view={view}><Badge tone={LANG_TONE[view] ?? 'default'}>{locale.toUpperCase()}: {kx('ak.lv.', view)}</Badge></span>;
}
export function SyntheticBadge() {
  const { k } = useAk();
  return <span title={k('ak.synthetic.hint')} data-testid="ak-synthetic"><Badge tone="warning">{k('ak.synthetic')}</Badge></span>;
}
export const has = (permissions: Perm[], ...needed: Perm[]) => needed.some(p => permissions.includes(p));

/**
 * The page's state in the address (?view=…&q=…): a link can be shared and Back works. Kept with the History API so the
 * statically exported page needs no server.
 */
export function useQueryState() {
  const read = () => (typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search));
  const [params, setParams] = useState<URLSearchParams>(() => new URLSearchParams());
  useEffect(() => {
    setParams(read());
    const onPop = () => setParams(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const set = useCallback((patch: Record<string, string | null | undefined>, { replace = false, reset = false }: { replace?: boolean; reset?: boolean } = {}) => {
    const next = reset ? new URLSearchParams() : read();
    for (const [key, value] of Object.entries(patch)) { if (value == null || value === '') next.delete(key); else next.set(key, value); }
    const search = next.toString();
    const url = `${window.location.pathname}${search ? `?${search}` : ''}`;
    if (replace) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
    setParams(next);
  }, []);
  const get = useCallback((key: string) => params.get(key) ?? '', [params]);
  return useMemo(() => ({ get, set, params }), [get, set, params]);
}
export type Query = ReturnType<typeof useQueryState>;

/** Who did what, when. Times in East Africa Time. */
export function HistoryTable({ events, actors, versions, label, empty }: { events: KbEvent[]; actors: Record<string, string | null>; versions?: Record<string, number>; label: string; empty: string }) {
  const { k, kx, when } = useAk();
  if (!events.length) return <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="ak-history-empty">{empty}</p>;
  const who = (id: string | null) => (!id ? k('ak.hist.system') : id === 'system' ? k('ak.hist.system') : actors[id] ?? k('ak.hist.unknown'));
  return (
    <Table aria-label={label} data-testid="ak-history">
      <THead><Tr><Th>{k('ak.hist.when')}</Th><Th>{k('ak.hist.who')}</Th><Th>{k('ak.hist.what')}</Th>{versions && <Th>{k('ak.hist.version')}</Th>}<Th>{k('ak.hist.change')}</Th><Th>{k('ak.hist.reason')}</Th></Tr></THead>
      <TBody>
        {[...events].reverse().map(e => ({ ...e, action: e.action === 'publish' && e.toStatus === 'scheduled' ? 'schedule' : e.action })).map((e, i) => (
          <Tr key={`${e.at}-${e.action}-${i}`} data-testid="ak-history-row" data-action={e.action}>
            <Td className="whitespace-nowrap">{when(e.at)}</Td>
            <Td>{who(e.actorId)}</Td>
            <Td>{kx('ak.ev.', e.action, e.action.replace(/_/g, ' '))}{e.articleKey ? <span className="block text-xs text-[var(--color-fg-tertiary)]">{e.articleKey}{e.synthetic ? ` · ${k('ak.synthetic')}` : ''}</span> : null}</Td>
            {versions && <Td>{e.versionId && versions[e.versionId] ? versions[e.versionId] : ''}</Td>}
            <Td>{e.toStatus ? `${e.fromStatus ? `${kx('ak.state.', e.fromStatus)} → ` : ''}${kx('ak.state.', e.toStatus)}` : ''}</Td>
            <Td className="max-w-[24rem] whitespace-pre-wrap break-words">{e.reason ?? ''}</Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}
export const sectionTitle = 'text-base font-semibold text-[var(--color-fg-primary)]';
export const muted = 'text-sm text-[var(--color-fg-tertiary)]';
