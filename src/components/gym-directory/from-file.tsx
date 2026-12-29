'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, FilterChip, Input, Pager, SkeletonTable, useToast } from '@/components/shared';
import { isOff } from '@/lib/gym-directory';
import { GymImport, IMPORT_COLUMNS, ImportPage, OUTCOMES, Outcome, columnOf, importApi, importError, rowReasonKey } from '@/lib/gym-import';
import { ActionDialog, ReasonInput, joinedDate, useText } from './parts';

const TONE = { ready: 'info', duplicate: 'warning', error: 'danger', added: 'success', kept: 'gray', undone: 'gray' } as const;
const STATUS_TONE = { checked: 'info', adding: 'warning', added: 'success', undone: 'gray' } as const;
const range = (d: { page: number; limit: number; total: number }) => ({ from: d.total ? (d.page - 1) * d.limit + 1 : 0, to: Math.min(d.page * d.limit, d.total), total: d.total, page: d.page, pages: Math.max(Math.ceil(d.total / d.limit), 1) });
const useSay = () => { const tx = useText(); return (e: unknown) => { const { key, column } = importError(e); return tx(key, { column: column ?? '' }); }; };

function template() {
  const url = URL.createObjectURL(new Blob(['\uFEFF', `${IMPORT_COLUMNS.join(',')}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'fitflex-gyms.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Upload({ onChecked }: { onChecked: (i: GymImport, ignored: string[]) => void }) {
  const { token } = useApp(); const tx = useText(); const say = useSay();
  const [file, setFile] = useState<File | null>(null); const [source, setSource] = useState(''); const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function check(e: React.FormEvent) {
    e.preventDefault(); setTried(true); setError(null);
    if (!file || !source.trim() || !token) return;
    setBusy(true);
    try { const r = await importApi.check(token, file, source); onChecked(r.import, r.ignoredColumns); } catch (err) { setError(say(err)); } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-4 p-5" data-testid="gi-upload"><div><h2 className="font-semibold">{tx('gi.title')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gi.about')}</p></div>
      <form onSubmit={check} noValidate className="space-y-4">
        <Field label={tx('gi.file')} hint={tx('gi.file.hint')} required error={tried && !file ? tx('gi.required') : undefined}><Input type="file" accept=".csv,text/csv" onChange={e => { setFile(e.target.files?.[0] ?? null); setError(null); }} data-testid="gi-file" /></Field>
        <Field label={tx('gi.source')} hint={tx('gi.source.hint')} required error={tried && !source.trim() ? tx('gi.required') : undefined}><Input maxLength={300} value={source} onChange={e => setSource(e.target.value)} data-testid="gi-source" /></Field>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy} data-testid="gi-check">{tx('gi.check')}</Button><Button type="button" variant="secondary" onClick={template} data-testid="gi-template">{tx('gi.template')}</Button></div>
      </form>
    </Card>
  );
}

function UndoDialog({ id, onClose, onUndone }: { id: string; onClose: () => void; onUndone: () => void }) {
  const { token } = useApp(); const tx = useText(); const [why, setWhy] = useState('');
  return (
    <ActionDialog title={tx('gi.undo.title')} body={tx('gi.undo.body')} confirm={tx('gi.undo')} tone="destructive" ready={!!why.trim()} run={async () => { if (token) { await importApi.undo(token, id, why); onUndone(); } }} onClose={onClose} testId="gi-undo-dialog">
      {tried => <ReasonInput value={why} onChange={setWhy} tried={tried} />}
    </ActionDialog>
  );
}

function OneFile({ id, ignored, onOpen, onBack, onOff }: { id: string; ignored: string[]; onOpen: (gymId: string) => void; onBack: () => void; onOff: () => void }) {
  const { token, t } = useApp(); const tx = useText(); const toast = useToast(); const say = useSay();
  const [outcome, setOutcome] = useState<Outcome | ''>(''); const [page, setPage] = useState(1); const [data, setData] = useState<ImportPage | null>(null); const [failed, setFailed] = useState(false);
  const [left, setLeft] = useState<number | null>(null); const [error, setError] = useState<string | null>(null); const [undoing, setUndoing] = useState(false); const asked = useRef(0); const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const load = useCallback(() => { if (!token) return; const n = ++asked.current; setFailed(false); importApi.get(token, id, outcome, page).then(r => { if (n === asked.current) setData(r); }).catch(e => { if (n !== asked.current) return; if (isOff(e)) onOff(); else setFailed(true); }); }, [token, id, outcome, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  /** A few lines a call, until none is left. Leaving the page stops it between two calls; it can go on later. */
  async function add() {
    if (!token || !data) return;
    setError(null); setLeft(data.import.counts.ready);
    try {
      for (let more = true; more && here.current;) {
        const r = await importApi.run(token, id); // eslint-disable-line no-await-in-loop
        setLeft(r.left); more = r.left > 0;
        if (!more) toast.success(tx('gi.done', { n: r.import.counts.added }));
      }
    } catch (e) { setError(say(e)); } finally { if (here.current) { setLeft(null); setOutcome(''); setPage(1); load(); } }
  }
  const back = <Button type="button" variant="secondary" size="sm" onClick={onBack} disabled={left !== null} data-testid="gi-back">{tx('gi.back')}</Button>;
  if (failed) return <div className="space-y-4">{back}<ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /></div>;
  if (!data) return <SkeletonTable rows={5} columns={2} />;
  const i = data.import; const all = OUTCOMES.reduce((n, o) => n + i.counts[o], 0);
  return (
    <Card className="space-y-4 p-5" data-testid="gi-one">
      <div className="flex flex-wrap items-center gap-2">{back}<h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{i.fileName}</h2><span data-testid="gi-status"><Badge tone={STATUS_TONE[i.status]}>{tx(`gi.status.${i.status}`)}</Badge></span></div>
      {!!ignored.length && <Alert tone="info">{tx('gi.ignored', { list: ignored.join(', ') })}</Alert>}
      {i.status === 'undone' && <Alert tone="info">{tx('gi.undone', { undone: i.counts.undone, kept: i.counts.kept })}{i.undoReason && ` · ${i.undoReason}`}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {left !== null ? <p role="status" className="text-sm font-medium" data-testid="gi-left">{tx('gi.adding', { n: left })}</p> : (
        <div className="flex flex-wrap items-center gap-2">
          {['checked', 'adding'].includes(i.status) && (i.counts.ready || i.status === 'adding' ? <Button type="button" onClick={add} data-testid="gi-add">{tx(i.status === 'adding' ? 'gi.goOn' : 'gi.add', { n: i.counts.ready })}</Button> : <p className="text-sm">{tx('gi.none.ready')}</p>)}
          {['adding', 'added'].includes(i.status) && !!i.counts.added && <Button type="button" variant="secondary" onClick={() => setUndoing(true)} data-testid="gi-undo">{tx('gi.undo')}</Button>}
        </div>)}
      <div role="group" aria-label={i.fileName} className="flex flex-wrap gap-2"><FilterChip selected={!outcome} count={all} onClick={() => { setOutcome(''); setPage(1); }}>{tx('gi.all')}</FilterChip>
        {OUTCOMES.filter(o => i.counts[o]).map(o => <FilterChip key={o} selected={outcome === o} count={i.counts[o]} onClick={() => { setOutcome(o); setPage(1); }} data-testid={`gi-view-${o}`}>{tx(`gi.outcome.${o}`)}</FilterChip>)}</div>
      <ul className="divide-y divide-[var(--color-border-secondary)]">{data.rows.map(r => (
        <li key={r.rowNo} className="space-y-1 py-3 text-sm" data-testid="gi-row">
          <div className="flex flex-wrap items-center gap-2"><span className="tabular-nums text-[var(--color-fg-tertiary)]">{tx('gi.line', { n: r.rowNo })}</span>
            {r.gymId && r.outcome !== 'undone' ? <button type="button" className="min-h-11 text-left font-semibold text-[var(--color-brand-700)] underline [overflow-wrap:anywhere]" onClick={() => onOpen(r.gymId as string)}>{r.name}</button> : <span className="font-semibold [overflow-wrap:anywhere]">{r.name ?? tx('gi.noname')}</span>}
            <Badge tone={TONE[r.outcome]}>{tx(`gi.outcome.${r.outcome}`)}</Badge></div>
          {r.outcome === 'error' && r.detail && <div className="[overflow-wrap:anywhere]">{r.detail.field ? tx('gi.fix', { column: columnOf(r.detail.field) ?? '', reason: tx(rowReasonKey(r.detail.reason)) }) : tx('gi.fix.line', { reason: tx(rowReasonKey(r.detail.reason)) })}{r.detail.value && ` (${r.detail.value})`}</div>}
          {r.outcome === 'duplicate' && r.detail?.matches?.map(m => <div key={m.id ?? `line-${m.rowNo}`} className="[overflow-wrap:anywhere]">{m.id ? <>{tx('gi.match.gym')} <button type="button" className="min-h-11 text-left font-medium text-[var(--color-brand-700)] underline" onClick={() => onOpen(m.id as string)}>{m.name}</button></> : tx('gi.match.line', { n: m.rowNo ?? 0, name: m.name })}</div>)}
        </li>))}</ul>
      {data.total > data.limit && <Pager {...range(data)} onPage={setPage} testId="gi-pager" />}
      {undoing && <UndoDialog id={id} onClose={() => setUndoing(false)} onUndone={() => { setOutcome(''); setPage(1); load(); }} />}
    </Card>
  );
}

function History({ onPick, onOff }: { onPick: (id: string) => void; onOff: () => void }) {
  const { token, t } = useApp(); const tx = useText();
  const [page, setPage] = useState(1); const [data, setData] = useState<{ imports: GymImport[]; total: number; page: number; limit: number } | null>(null); const [failed, setFailed] = useState(false); const asked = useRef(0);
  const load = useCallback(() => { if (!token) return; const n = ++asked.current; setFailed(false); importApi.list(token, page).then(r => { if (n === asked.current) setData(r); }).catch(e => { if (n !== asked.current) return; if (isOff(e)) onOff(); else setFailed(true); }); }, [token, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return (
    <Card className="space-y-4 p-5" data-testid="gi-history"><h2 className="font-semibold">{tx('gi.history')}</h2>
      {failed ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : !data ? <SkeletonTable rows={3} columns={2} /> : !data.imports.length ? <EmptyState title={tx('gi.history.none')} /> : <>
        <ul className="divide-y divide-[var(--color-border-secondary)]">{data.imports.map(i => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 py-3 text-sm" data-testid="gi-file-row"><button type="button" className="min-h-11 text-left font-semibold text-[var(--color-brand-700)] underline [overflow-wrap:anywhere]" aria-label={tx('gi.openNamed', { name: i.fileName })} onClick={() => onPick(i.id)}>{i.fileName}</button>
            <Badge tone={STATUS_TONE[i.status]}>{tx(`gi.status.${i.status}`)}</Badge><span className="text-[var(--color-fg-tertiary)]">{tx('gi.history.by', { who: i.createdBy ?? tx('gd.team.unknown'), when: joinedDate(i.createdAt) ?? '' })}</span></li>))}</ul>
        {data.total > data.limit && <Pager {...range(data)} onPage={setPage} testId="gi-files-pager" />}</>}
    </Card>
  );
}

/** Add many gyms from one CSV file: check it, add the ready lines as drafts, undo the whole file. Supervisors only. */
export function FromFile({ onOpen, onChanged }: { onOpen: (id: string) => void; onChanged: () => void }) {
  const tx = useText(); const [off, setOff] = useState(false); const [picked, setPicked] = useState<{ id: string; ignored: string[] } | null>(null);
  if (off) return <EmptyState title={tx('gd.off.title')} body={tx('gi.off')} />;
  if (picked) return <OneFile key={picked.id} {...picked} onOpen={onOpen} onBack={() => { setPicked(null); onChanged(); }} onOff={() => setOff(true)} />;
  return <div className="space-y-5"><Upload onChecked={(i, ignored) => setPicked({ id: i.id, ignored })} /><History onPick={id => setPicked({ id, ignored: [] })} onOff={() => setOff(true)} /></div>;
}
