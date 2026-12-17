'use client';
import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * A row of numbered steps. A step is clickable once it has been reached
 * (`maxReached`), so an admin can go back to change an earlier answer but is
 * not let past a step that is not valid yet.
 *
 * Every step shows its name. On a narrow screen the row stays on one line and scrolls sideways, and it is
 * scrolled so the current step is in view (an organizer looking for "Kit & collection" must not see only numbers).
 */
export function Stepper({ steps, current, maxReached, onStep }: {
  /** `ariaSuffix` is read by assistive tech only (e.g. "has errors"); the visible label stays as is. */
  steps: Array<{ key: string; label: string; ariaSuffix?: string }>; current: number; maxReached: number; onStep: (index: number) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  // Bring the current step into the row's view by scrolling the row only (never the page).
  useEffect(() => {
    const list = listRef.current;
    const item = list?.children[current] as HTMLElement | undefined;
    if (!list || !item || list.scrollWidth <= list.clientWidth) return;
    const box = list.getBoundingClientRect(); const it = item.getBoundingClientRect();
    list.scrollLeft = Math.max(0, list.scrollLeft + (it.left - box.left) - (box.width - it.width) / 2);
  }, [current]);
  return (
    <div>
    <ol ref={listRef} className="flex gap-1 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:gap-x-1 sm:gap-y-2 sm:overflow-visible" aria-label="Steps" data-testid="stepper">
      {steps.map((s, i) => {
        const done = i < current;
        const reachable = i <= maxReached;
        return (
          <li key={s.key} className="shrink-0">
            <button type="button" disabled={!reachable} onClick={() => onStep(i)} aria-current={i === current ? 'step' : undefined}
              data-testid={`step-${s.key}`} aria-label={`${i + 1}. ${s.label}${s.ariaSuffix ? ` · ${s.ariaSuffix}` : ''}`}
              className={cn(
                'flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 text-sm transition-colors',
                i === current ? 'bg-[var(--color-brand-600)] font-semibold text-white'
                  : reachable ? 'bg-[var(--color-bg-secondary)] text-[var(--color-fg-secondary)] hover:bg-[var(--color-bg-tertiary)]'
                    : 'text-[var(--color-fg-quaternary)]',
              )}>
              <span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums',
                i === current ? 'bg-white/25' : done ? 'bg-[var(--color-brand-600)] text-white' : 'bg-[var(--color-bg-tertiary)]')}>
                {done ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span>{s.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
    <p className="mt-2 text-sm font-medium sm:hidden" aria-hidden data-testid="stepper-current">{current + 1} / {steps.length} · {steps[current]?.label}</p>
    </div>
  );
}
