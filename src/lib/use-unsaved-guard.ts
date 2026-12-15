'use client';
import { useEffect, useRef } from 'react';
import { useApp } from '../../app/providers';

/**
 * Asks before the person leaves a page that still holds typed work: closing or reloading the tab (the browser's own
 * question) and following a link to another page of the portal (ours). `isDirty` is read at that moment, so a ref works.
 * Returns `leave`, for buttons that navigate without a link.
 */
export function useUnsavedGuard(isDirty: () => boolean) {
  const { t } = useApp();
  const dirty = useRef(isDirty); dirty.current = isDirty;
  const question = t('common.unsavedLeave');
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current()) e.preventDefault(); };
    // Capture phase on the document: runs before the link's own client-side navigation.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !dirty.current()) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const to = new URL(a.href, window.location.href);
      // Another site or a file reloads the page, so the browser's question covers it; a "#" link stays here.
      if (to.origin !== window.location.origin || (to.pathname === window.location.pathname && to.search === window.location.search)) return;
      if (!window.confirm(question)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [question]);
  return (go: () => void) => { if (!dirty.current() || window.confirm(question)) go(); };
}
