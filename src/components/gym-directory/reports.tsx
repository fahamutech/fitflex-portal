'use client';
// Gym directory · team report and exports (Scope A; definitions: docs/gym-directory/30-reporting-and-completeness.md in the
// parent repo). Supervisors only: the server refuses anyone else, whatever this screen shows.
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, EmptyState, ErrorState, Field, Input, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { ExportKind, ListParams, TeamFigures, TeamReport, directoryApi, errorBody, errorKey } from '@/lib/gym-directory';
import { useText } from './parts';

/** Save a file the server built. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A button that asks the server for a CSV of every matching record and saves it. */
export function ExportButton({ kind, params, label, testId }: { kind: ExportKind; params: Omit<ListParams, 'page'>; label: string; testId: string }) {
  const { token } = useApp(); const tx = useText();
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const run = async () => {
    if (!token) return;
    setBusy(true); setFailed(null); setDone(null);
    try {
      const { blob, fileName } = await directoryApi.exportCsv(token, kind, params);
      saveFile(blob, fileName); setDone(fileName);
    } catch (e) { setFailed(tx(errorKey(e))); } finally { setBusy(false); }
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" variant="secondary" size="sm" onClick={run} loading={busy} data-testid={testId}>{label}</Button>
      <span role="status" className="text-xs text-[var(--color-fg-tertiary)]">{failed ?? (done ? tx('gd.export.saved', { name: done }) : '')}</span>
    </span>
  );
}

const COLUMNS: (keyof TeamFigures)[] = ['added', 'checks', 'gymsChecked', 'published', 'ofTheirsPublished', 'addedWithGps', 'duplicatesCreated', 'consentGranted', 'consentDeclined', 'consentWithdrawn',
  'draftsOpen', 'consentPending', 'overdue', 'avgDaysToPublish', 'avgCompleteness', 'lastActivityAt'];
const NOW: (keyof TeamFigures)[] = ['draftsOpen', 'consentPending', 'overdue'];

export function TeamReportView() {
  const { token, t, locale } = useApp(); const tx = useText();
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [asked, setAsked] = useState<{ from?: string; to?: string }>({});
  const [data, setData] = useState<TeamReport | null>(null); const [failed, setFailed] = useState<string | null>(null); const [rangeError, setRangeError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!token) return;
    setFailed(null); setRangeError(null);
    directoryApi.team(token, asked).then(setData).catch((e) => {
      const b = errorBody(e);
      if (b.error === 'invalid_filter') setRangeError(tx(b.reason === 'range_too_long' ? 'gd.team.range.tooLong' : b.reason === 'after_to' ? 'gd.team.range.order' : 'gd.team.range.bad'));
      else setFailed(tx(errorKey(e)));
    });
  }, [token, asked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const cell = (k: keyof TeamFigures, v: TeamFigures[keyof TeamFigures]) => {
    if (v === null || v === undefined) return '—';
    if (k === 'lastActivityAt') return new Date(String(v)).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'short' });
    if (k === 'avgCompleteness') return `${v}%`;
    return String(v);
  };
  return (
    <div className="space-y-5" data-testid="gd-team">
      <Card className="p-5">
        <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); setAsked({ from: from || undefined, to: to || undefined }); }}>
          <div className="w-full sm:w-44"><Field label={tx('gd.team.from')}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} data-testid="gd-team-from" /></Field></div>
          <div className="w-full sm:w-44"><Field label={tx('gd.team.to')}><Input type="date" value={to} onChange={e => setTo(e.target.value)} data-testid="gd-team-to" /></Field></div>
          <Button type="submit" data-testid="gd-team-show">{tx('gd.team.show')}</Button>
          <div className="flex flex-wrap gap-3 sm:ml-auto">
            <ExportButton kind="team" params={asked} label={tx('gd.export.team')} testId="gd-export-team" />
            <ExportButton kind="incomplete" params={{}} label={tx('gd.export.incomplete')} testId="gd-export-incomplete" />
          </div>
        </form>
        <p className="mt-3 text-sm text-[var(--color-fg-tertiary)]">{data ? tx('gd.team.range', { from: data.from, to: data.to, days: data.days }) : tx('gd.team.range.default')}</p>
        {rangeError && <Alert tone="error" className="mt-3">{rangeError}</Alert>}
      </Card>
      {failed ? <ErrorState title={failed} onRetry={load} retryLabel={t('common.tryAgain')} /> : !data ? <SkeletonTable rows={4} columns={6} /> : !data.people.length ? <EmptyState title={tx('gd.team.none')} /> : (
        <Card className="min-w-0 p-5">
          <p className="mb-3 text-sm text-[var(--color-fg-tertiary)]">{tx('gd.team.about')}</p>
          <div className="overflow-auto"><Table aria-label={tx('gd.team.title')}>
            <THead><Tr><Th>{tx('gd.team.person')}</Th>{COLUMNS.map(k => <Th key={k} className="text-right"><span title={tx(`gd.team.def.${k}`)}>{tx(`gd.team.col.${k}`)}{NOW.includes(k) && ' *'}</span></Th>)}</Tr></THead>
            <TBody>
              {data.people.map(p => <Tr key={p.personId ?? 'unknown'} data-testid="gd-team-row"><Td className="font-semibold">{p.name ?? tx('gd.team.unknown')}</Td>{COLUMNS.map(k => <Td key={k} className="text-right tabular-nums">{cell(k, p[k])}</Td>)}</Tr>)}
              <Tr data-testid="gd-team-total"><Td className="font-semibold">{tx('gd.team.total')}</Td>{COLUMNS.map(k => <Td key={k} className="text-right font-semibold tabular-nums">{cell(k, data.totals[k])}</Td>)}</Tr>
            </TBody>
          </Table></div>
          <p className="mt-2 text-xs text-[var(--color-fg-tertiary)]">{tx('gd.team.now')}</p>
        </Card>)}
      <details className="rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] p-4" data-testid="gd-team-defs">
        <summary className="cursor-pointer font-semibold">{tx('gd.team.defs')}</summary>
        <dl className="mt-3 space-y-2 text-sm">
          {COLUMNS.map(k => <div key={k}><dt className="font-semibold">{tx(`gd.team.col.${k}`)}</dt><dd className="text-[var(--color-fg-secondary)]">{tx(`gd.team.def.${k}`)}</dd></div>)}
          <div><dt className="font-semibold">{tx('gd.team.def.rules.title')}</dt><dd className="text-[var(--color-fg-secondary)]">{tx('gd.team.def.rules')}</dd></div>
        </dl>
      </details>
    </div>
  );
}
