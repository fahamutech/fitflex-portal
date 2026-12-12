'use client';
/*
 * Phase 2B S1: layout pieces the page slices (S2 onward) build with.
 * Presentation only: no data loading, no strings of their own (every label is passed in, so the
 * caller supplies English and Swahili; Pager alone reads the shared `common.*` paging keys), no new
 * dependencies.
 * Import from '@/components/shared'.
 */
import { ButtonHTMLAttributes, HTMLAttributes, ReactNode, useEffect, useId, useState, KeyboardEvent } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { useApp } from '../../../app/providers';

/* ── Toolbar: one row for search, filters and page actions; wraps on narrow screens ── */
export function Toolbar({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn('flex flex-wrap items-center gap-2', className)}>
      {children}
    </div>
  );
}

/* ── FilterChip: a pressable filter. Selected = forest fill, so it never competes with the lime
      primary button. State is exposed with aria-pressed, not colour alone. ── */
export function FilterChip({
  selected = false,
  count,
  compact = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  selected?: boolean;
  count?: number;
  /** A 24px-tall chip for a dense table toolbar. It still answers taps over 44px (hit-target). */
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      aria-pressed={selected}
      className={cn(
        'hit-target inline-flex items-center gap-1.5 rounded-full border font-semibold transition-colors',
        compact ? 'px-3 py-[3px] text-xs' : 'min-h-9 px-3.5 text-sm',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        selected
          ? 'border-[var(--color-forest)] bg-[var(--color-forest)] text-white'
          : 'border-[var(--color-border-input)] bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] hover:bg-[var(--color-bg-secondary)]',
        className,
      )}
    >
      {children}
      {typeof count === 'number' && <span className="tabular-nums">{count}</span>}
    </button>
  );
}

/* ── Tabs: splits a page that holds several tables. The caller owns the state. ── */
export type TabItem<K extends string = string> = { key: K; label: ReactNode; count?: number };

export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  idBase,
  className,
}: {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Names the tab list for assistive tech. */
  label: string;
  /** Prefix shared with TabPanel so each tab and its panel point at each other. */
  idBase: string;
  className?: string;
}) {
  const move = (from: number, step: number) => {
    const next = items[(from + step + items.length) % items.length];
    onChange(next.key);
    // The tab exists already (only its selected state changes), so focus can move at once.
    document.getElementById(`${idBase}-tab-${next.key}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={cn('inline-flex max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1', className)}>
      {items.map((item, i) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            id={`${idBase}-tab-${item.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`${idBase}-panel-${item.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={e => {
              if (e.key === 'ArrowRight') { e.preventDefault(); move(i, 1); }
              if (e.key === 'ArrowLeft')  { e.preventDefault(); move(i, -1); }
            }}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2',
              selected
                ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]',
            )}
          >
            {item.label}
            {typeof item.count === 'number' && <span className="tabular-nums">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idBase, tabKey, active, children, className }: { idBase: string; tabKey: string; active: boolean; children: ReactNode; className?: string }) {
  return (
    <div role="tabpanel" id={`${idBase}-panel-${tabKey}`} aria-labelledby={`${idBase}-tab-${tabKey}`} hidden={!active} className={className}>
      {active ? children : null}
    </div>
  );
}

/* ── KeyValueList: record detail as label and value pairs; one column on phones ── */
export function KeyValueList({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(7rem,auto)_1fr]', className)}>
      {items.map((item, i) => (
        <div key={i} className="contents">
          <dt className="text-[var(--color-fg-tertiary)]">{item.label}</dt>
          <dd className="m-0 font-semibold text-[var(--color-fg-primary)] [overflow-wrap:anywhere] max-sm:mb-2">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ── FeatureCard: the one lime card on a page (the thing that matters most right now).
      Use at most one per page; everything inside it is forest text or a white tile. ── */
export function FeatureCard({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('flex flex-col gap-4 rounded-[var(--radius-2xl)] bg-[var(--color-lime)] p-5 text-[var(--color-on-lime)]', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="text-xl font-semibold leading-7">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/* ── QueueCard: a "needs attention" tile. A count never stands alone: it carries its label and,
      when known, the age of the oldest item. Zero is drawn quieter, not hidden. ── */
export function QueueCard({ href, count, label, note }: { href: string; count: number; label: ReactNode; note?: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        'flex min-h-[5.75rem] flex-col gap-1 rounded-[var(--radius-xl)] px-4 py-3.5 text-[var(--color-fg-primary)] transition-shadow hover:shadow-[var(--shadow-md)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2',
        count > 0 ? 'bg-[var(--color-bg-primary)]' : 'bg-white/55',
      )}
    >
      <span className="text-[1.75rem] font-extrabold leading-[2.125rem] tracking-tight tabular-nums">{count}</span>
      <span className="text-sm font-semibold">{label}</span>
      {note && <span className="text-[0.8125rem] leading-[1.125rem] text-[var(--color-fg-tertiary)]">{note}</span>}
    </Link>
  );
}

/* ── FormSection: a titled block of a long form ── */
export function FormSection({ title, description, children, className }: { title: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('flex flex-col gap-4 border-t border-[var(--color-border-secondary)] pt-6 first:border-t-0 first:pt-0', className)}>
      <div>
        <h2 id={headingId} className="text-base font-semibold text-[var(--color-fg-primary)]">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-[var(--color-fg-tertiary)]">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/* ── usePagedSearch + ListSearch + Pager (Phase 2B S5): search and paging in the browser, over rows
      a page has already loaded. Nothing is sent to the server. Totals a page shows must be taken
      from `matching` (every row that matches), never from `shown` (one page of them). ── */
export function usePagedSearch<T>(
  items: T[],
  /** The text of a row that the search looks in. */
  textOf: (item: T) => Array<string | null | undefined>,
  /** Rows a page. */
  pageSize = 25,
  /** When this changes (a status tab, a period), paging goes back to the first page. */
  resetKey?: unknown,
) {
  const [query, setQueryRaw] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [resetKey]);
  const q = query.trim().toLowerCase();
  const matching = q ? items.filter(item => textOf(item).some(v => (v ?? '').toLowerCase().includes(q))) : items;
  const pages = Math.max(1, Math.ceil(matching.length / pageSize));
  const current = Math.min(page, pages);
  const shown = matching.slice((current - 1) * pageSize, current * pageSize);
  return {
    query,
    setQuery: (value: string) => { setQueryRaw(value); setPage(1); },
    matching,
    shown,
    page: current,
    pages,
    setPage,
    from: matching.length === 0 ? 0 : (current - 1) * pageSize + 1,
    to: Math.min(current * pageSize, matching.length),
  };
}

/** A labelled search box for a list. The caller supplies the label (English and Swahili). */
export function ListSearch({ label, value, onChange, testId, className }: { label: string; value: string; onChange: (value: string) => void; testId?: string; className?: string }) {
  const id = useId();
  return (
    <div className={cn('flex w-full max-w-xs flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-[var(--color-fg-secondary)]">{label}</label>
      <input id={id} type="search" className="ui-input" value={value} onChange={e => onChange(e.target.value)} data-testid={testId} />
    </div>
  );
}

/** "1–25 of 80" with Previous and Next. Draws nothing while everything fits on one page. */
export function Pager({ from, to, total, page, pages, onPage, testId, className }: { from: number; to: number; total: number; page: number; pages: number; onPage: (page: number) => void; testId?: string; className?: string }) {
  const { t } = useApp();
  if (pages <= 1) return null;
  const button = 'inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--color-border-input)] bg-[var(--color-bg-primary)] px-3.5 text-sm font-semibold text-[var(--color-fg-primary)] transition-colors hover:bg-[var(--color-bg-secondary)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)] focus-visible:ring-offset-2';
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-fg-tertiary)]', className)} data-testid={testId}>
      <span role="status">{from}–{to} {t('common.of')} {total}</span>
      <div className="flex gap-2">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>{t('common.previousPage')}</button>
        <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('common.nextPage')}</button>
      </div>
    </div>
  );
}

/* ── FormHeading (Phase 2B S6): a heading between groups of fields in a long dialog form. The fields
      themselves stay where they are; `first` drops the rule above the first group. ── */
export function FormHeading({ children, first = false, className }: { children: ReactNode; first?: boolean; className?: string }) {
  return (
    <h3 className={cn('text-sm font-semibold text-[var(--color-fg-primary)]', !first && 'border-t border-[var(--color-border-secondary)] pt-4', className)}>
      {children}
    </h3>
  );
}

/* ── tabListKeys (Phase 2B S9): arrow keys for a tab list a page draws itself. Put it on the element
      with role="tablist": Left and Right move to the neighbouring tab and select it, Home and End go
      to the first and last. Clicking and Tab still work as before. ── */
export function tabListKeys(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
  const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])'));
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : tabs[(at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  next.focus();
  next.click();
}
