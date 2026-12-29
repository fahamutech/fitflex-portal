'use client';
import { ReactNode, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Field, Input, Select, Textarea, useToast } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { joinedDate, useText } from '@/components/gym-directory/parts';
import { errorCode } from '@/lib/gym-directory';
import { Conversion, Evidence, Milestone, Row, relationError } from '@/lib/partner-relationships';

export { joinedDate, useText };
type Tx = ReturnType<typeof useText>;

/** A dialog that ends in one action. `children` is told whether the person has tried, so it can mark what is missing. */
export function ActDialog({ title, body, confirm, tone = 'primary', ready, run, done, onClose, onStale, children, testId, size = 'md' }: {
  title: ReactNode; body?: ReactNode; confirm: string; tone?: 'primary' | 'destructive'; ready: boolean; run: () => Promise<void>; done?: string; onClose: () => void; /** Someone else changed it first: load the latest behind the dialog. */ onStale?: () => void; children?: (tried: boolean) => ReactNode; testId: string; size?: 'md' | 'lg';
}) {
  const { t } = useApp(); const tx = useText(); const toast = useToast();
  const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false); const [error, setError] = useState<string | null>(null);
  async function go() {
    setTried(true);
    if (!ready) { setTimeout(() => document.querySelector<HTMLElement>(`[data-testid="${testId}"] [aria-invalid="true"]`)?.focus(), 0); return; }
    setBusy(true); setError(null);
    try { await run(); if (done) toast.success(done); onClose(); } catch (e) { setError(relationError(tx, e)); if (errorCode(e) === 'version_conflict') onStale?.(); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={title} description={body} size={size} testId={testId} sheetOnMobile>
      <div className="space-y-4">{children?.(tried)}{error && <Alert tone="error">{error}</Alert>}</div>
      <DialogFooter className="flex-wrap">
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="button" variant={tone} onClick={go} loading={busy} data-testid={`${testId}-confirm`}>{confirm}</Button>
      </DialogFooter>
    </Dialog>
  );
}

/** One of a fixed list. Without `empty` the person must choose. */
export function Pick({ label, value, onChange, options, name, empty, required, error, hint, testId }: { label: string; value: string; onChange: (v: string) => void; options: readonly string[]; name: (v: string) => string; empty?: string; required?: boolean; error?: string; hint?: ReactNode; testId: string }) {
  return <Field label={label} required={required} error={error} hint={hint}><Select value={value} onChange={e => onChange(e.target.value)} data-testid={testId}>{empty !== undefined && <option value="">{empty}</option>}{options.map(o => <option key={o} value={o}>{name(o)}</option>)}</Select></Field>;
}
export function Note({ label, value, onChange, required, tried, hint, max = 2000, testId }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; tried?: boolean; hint?: string; max?: number; testId: string }) {
  const tx = useText();
  return <Field label={label} hint={hint} required={required} error={required && tried && !value.trim() ? tx('prel.needed') : undefined}><Textarea rows={3} maxLength={max} value={value} onChange={e => onChange(e.target.value)} data-testid={testId} /></Field>;
}
export function Text({ label, value, onChange, required, tried, hint, max = 200, testId, type, inputMode }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; tried?: boolean; hint?: string; max?: number; testId: string; type?: string; inputMode?: 'tel' | 'email' | 'numeric' }) {
  const tx = useText();
  return <Field label={label} hint={hint} required={required} error={required && tried && !value.trim() ? tx('prel.needed') : undefined}><Input type={type} inputMode={inputMode} maxLength={max} value={value} onChange={e => onChange(e.target.value)} data-testid={testId} /></Field>;
}

export const placeText = (tx: Tx, r: { area: { region: string | null; district: string | null }; areaText?: string | null; address?: string | null }) => [r.areaText ?? r.address, r.area.district, r.area.region].filter((v, i, all) => v && all.indexOf(v) === i).join(', ') || tx('prel.noArea');
export const officerText = (tx: Tx, r: Pick<Row, 'officer'>) => (r.officer ? r.officer.name ?? tx('prel.officer.unnamed') : tx('prel.officer.none'));
export const conversionText = (tx: Tx, c: Conversion) => tx(`prel.conversion.${c.state}`, { n: c.activated, total: c.total });
export function Next({ next }: { next: Row['nextFollowUp'] }) {
  const tx = useText();
  if (!next) return <span className="text-[var(--color-fg-tertiary)]">{tx('prel.next.none')}</span>;
  const date = joinedDate(next.dueOn) ?? next.dueOn;
  return next.overdue ? <Badge tone="danger">{tx('prel.next.overdue', { date })}</Badge> : <>{date}</>;
}
export function StatusBadges({ r, stage = true }: { r: Pick<Row, 'stage' | 'disposition' | 'priority'>; stage?: boolean }) {
  const tx = useText();
  if (!stage && r.disposition === 'open' && r.priority === 'normal') return null;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {stage && <Badge tone={r.stage === 'converted' ? 'success' : 'info'}>{tx(`prel.stage.${r.stage}`)}</Badge>}
      {r.disposition !== 'open' && <Badge tone={r.disposition === 'on_hold' ? 'warning' : 'gray'}>{tx(`prel.status.${r.disposition}`)}</Badge>}
      {r.priority !== 'normal' && <Badge tone={r.priority === 'high' ? 'warning' : 'gray'}>{tx('prel.field.priority')}: {tx(`prel.priority.${r.priority}`)}</Badge>}
    </span>
  );
}

/** The four things a first transaction must not blur: paid, earned, settled, recognized. */
function MoneyRecords({ items }: { items: Evidence[] }) {
  const tx = useText();
  const says = (e: Evidence) => (e.state !== 'recorded' ? tx(`prel.ev.${e.state}`) : [tx(`prel.ev.type.${e.type}`), joinedDate(e.at) ?? tx('prel.ms.noDate'), e.refunded && tx('prel.ev.refunded')].filter(Boolean).join(', '));
  return (
    <details className="mt-1" data-testid="prel-evidence">
      <summary className="inline-flex min-h-11 cursor-pointer items-center underline">{tx('prel.ev.title')}</summary>
      <p className="text-[var(--color-fg-tertiary)]">{tx('prel.ev.about')}</p>
      <dl className="mt-2 space-y-1">{items.map(e => <div key={e.kind} data-testid={`prel-ev-${e.kind}`}><dt className="text-[var(--color-fg-tertiary)]">{tx(`prel.ev.${e.kind}`)}</dt><dd>{says(e)}</dd></div>)}</dl>
    </details>
  );
}

/** Where one gym stands: what is so now, what once was, and when. Read from the gym's own records each time. */
export function Milestones({ items, name }: { items: Milestone[]; name: string }) {
  const tx = useText();
  const note = (m: Milestone) => {
    if (m.key === 'bookable' && m.now && !m.passVisits) return tx('prel.ms.bookable.plans');
    if (m.key === 'onboarding_completed' && m.missing?.length) return tx('prel.ms.missing', { list: m.missing.map(p => tx(`prel.ms.part.${p}`)).join(', ') });
    const key = `prel.ms.note.${m.note}`; const text = m.note ? tx(key) : key; // a code with no sentence of its own (a platform rule) is not shown
    return text === key ? null : text;
  };
  return (
    <ol className="divide-y divide-[var(--color-border-secondary)]" aria-label={tx('prel.gym.where', { name })}>
      {items.map((m) => {
        const is = !m.applies ? 'na' : m.now ? 'now' : m.reached ? 'was' : 'not'; const said = note(m);
        return (
          <li key={m.key} className="flex items-start justify-between gap-3 py-2 text-sm" data-testid={`prel-ms-${m.key}`} data-is={is}>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="font-medium">{tx(`prel.ms.${m.key}`)}</span>{said && <p className="text-[var(--color-fg-tertiary)]">{said}</p>}{m.reached && m.evidence && <MoneyRecords items={m.evidence} />}</div>
            <div className="shrink-0 text-right"><Badge tone={is === 'now' ? 'success' : is === 'was' ? 'warning' : 'gray'}>{tx(`prel.ms.is.${is === 'not' && m.key === 'bookable' ? 'no' : is}`)}</Badge>{m.reached && m.key !== 'bookable' && <p className="mt-0.5 text-[var(--color-fg-tertiary)]">{joinedDate(m.reachedAt) ?? tx('prel.ms.noDate')}</p>}</div>
          </li>
        );
      })}
    </ol>
  );
}
