'use client';
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, Checkbox, EmptyState, ErrorState, Field, FilterChip, Input, PageHeader, Pager, Radio, Select, SkeletonTable, Spinner, Table, TBody, Td, Textarea, Th, THead, Tr, useToast } from '@/components/shared';
import { Dialog } from '@/components/dialog';
import { joinedDate, useText } from '@/components/gym-directory/parts';
import { isOff } from '@/lib/gym-directory';
import { CLAIM_CHECKS, ClaimCheck, ClaimQueue, ClaimStatus, Decision, Evidence, INFO_REASONS, QueueRow, REJECT_REASONS, StaffClaim, claimsApi, placeText } from '@/lib/gym-claims';
import { PAPER_TONE, STATUS_TONE, useClaimError } from './owner';

type View = 'open' | ClaimStatus;
const VIEWS: View[] = ['open', 'submitted', 'info_requested', 'approved', 'rejected', 'withdrawn'];
const DECISIONS = ['approve', 'request_info', 'reject'] as const;

/** Opens a paper from private storage with the reviewer's session, never by a public link. The server records it. */
function PaperViewer({ claimId, paper, onClose }: { claimId: string; paper: Evidence; onClose: () => void }) {
  const { token } = useApp(); const tx = useText(); const say = useClaimError();
  const [url, setUrl] = useState<string | null>(null); const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!token) return;
    let made: string | null = null; let gone = false;
    claimsApi.evidenceFile(token, claimId, paper.id).then(b => { if (gone) return; made = URL.createObjectURL(b); setUrl(made); }).catch(e => { if (!gone) setError(say(e)); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [token, claimId, paper.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open onClose={onClose} title={tx(`gc.kind.${paper.kind}`)} description={paper.fileName} size="xl" testId="gc-viewer">
      <div className="space-y-3">
        {error ? <Alert tone="error">{error}</Alert> : !url ? <Spinner className="h-6 w-6" /> : paper.mimeType === 'application/pdf' ? <iframe src={url} title={paper.fileName} className="h-[70vh] w-full rounded-[var(--radius-md)] border border-[var(--color-border-secondary)]" />
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={url} alt={paper.fileName} className="mx-auto max-h-[70vh] rounded-[var(--radius-md)]" />}
        <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('gc.a.paper.recorded')}</p>
      </div>
    </Dialog>
  );
}

function PaperRow({ claim, paper, onSaved }: { claim: StaffClaim; paper: Evidence; onSaved: (c: StaffClaim) => void }) {
  const { token } = useApp(); const tx = useText(); const say = useClaimError();
  const [open, setOpen] = useState(false); const [refusing, setRefusing] = useState(false); const [why, setWhy] = useState(''); const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function review(decision: 'accept' | 'reject') {
    if (!token) return;
    if (decision === 'reject') { setTried(true); if (!why.trim()) return; }
    setBusy(true); setError(null);
    try { onSaved(await claimsApi.reviewEvidence(token, claim.id, paper.id, decision, decision === 'reject' ? why : undefined)); setRefusing(false); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }
  return (
    <li className="space-y-2 py-3 text-sm" data-testid="gc-a-paper">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]"><span className="font-medium">{tx(`gc.kind.${paper.kind}`)}</span> <span className="text-[var(--color-fg-tertiary)]">{paper.fileName}</span></div>
        <Badge tone={PAPER_TONE[paper.status]}>{tx(`gc.paper.${paper.status}`)}</Badge>
      </div>
      {paper.reviewNote && <p className="text-[var(--color-fg-tertiary)] [overflow-wrap:anywhere]">{paper.reviewNote}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" aria-label={tx('gc.a.paper.viewNamed', { name: paper.fileName })} onClick={() => setOpen(true)}>{tx('gc.a.paper.view')}</Button>
        {claim.can.decide && paper.status !== 'accepted' && <Button type="button" size="sm" variant="secondary" loading={busy && !refusing} onClick={() => review('accept')} data-testid="gc-a-paper-accept">{tx('gc.a.paper.accept')}</Button>}
        {claim.can.decide && paper.status !== 'rejected' && !refusing && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setRefusing(true)} data-testid="gc-a-paper-reject">{tx('gc.a.paper.reject')}</Button>}
      </div>
      {refusing && <div className="space-y-2"><Field label={tx('gc.a.paper.why')} required error={tried && !why.trim() ? tx('gc.required') : undefined}><Input maxLength={500} value={why} onChange={e => setWhy(e.target.value)} data-testid="gc-a-paper-why" /></Field>
        <Button type="button" size="sm" variant="destructive" loading={busy} onClick={() => review('reject')} data-testid="gc-a-paper-reject-save">{tx('gc.a.paper.reject')}</Button></div>}
      {error && <Alert tone="error">{error}</Alert>}
      {open && <PaperViewer claimId={claim.id} paper={paper} onClose={() => setOpen(false)} />}
    </li>
  );
}

function DecisionForm({ claim, onSaved }: { claim: StaffClaim; onSaved: (c: StaffClaim) => void }) {
  const { token } = useApp(); const tx = useText(); const toast = useToast(); const say = useClaimError();
  const [decision, setDecision] = useState<typeof DECISIONS[number] | ''>(''); const [checks, setChecks] = useState<ClaimCheck[]>([]); const [reason, setReason] = useState(''); const [note, setNote] = useState(''); const [internal, setInternal] = useState('');
  const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const ready = decision === 'approve' ? !!checks.length : !!decision && !!reason && (decision === 'reject' || !!note.trim());
  async function save(e: React.FormEvent) {
    e.preventDefault(); setTried(true); setError(null);
    if (!ready || !decision || !token) return;
    const more = internal.trim() ? { internalNote: internal } : {};
    const body: Decision = decision === 'approve' ? { decision, checks, ...more } : { decision, reasonCode: reason, ...(note.trim() ? { note } : {}), ...more };
    setBusy(true);
    try { const saved = await claimsApi.decide(token, claim.id, body); toast.success(tx(`gc.a.saved.${decision}`)); onSaved(saved); } catch (err) { setError(say(err)); } finally { setBusy(false); }
  }
  const need = (ok: boolean) => (tried && !ok ? tx('gc.required') : undefined);
  return (
    <Card className="p-5" data-testid="gc-a-decision">
      <form onSubmit={save} noValidate className="space-y-4">
        <fieldset className="flex flex-col"><legend className="mb-1 font-semibold">{tx('gc.a.decide')}</legend>
          {DECISIONS.map(d => <Radio key={d} name="gc-decision" value={d} label={tx(`gc.a.decide.${d}`)} description={tx(`gc.a.decide.${d}.hint`)} checked={decision === d} invalid={tried && !decision} onChange={() => { setDecision(d); setReason(''); setTried(false); setError(null); }} />)}</fieldset>
        {decision === 'approve' && <fieldset className="flex flex-col"><legend className="text-sm font-medium">{tx('gc.a.checks')}</legend><p className="mb-1 text-xs text-[var(--color-fg-tertiary)]">{tx('gc.a.checks.hint')}</p>
          {CLAIM_CHECKS.map(c => <Checkbox key={c} label={tx(`gc.a.check.${c}`)} checked={checks.includes(c)} invalid={tried && !checks.length} disabled={(c === 'called_listed_phone' && !claim.gym.publicPhone) || (c === 'document' && !claim.evidence.some(p => p.status === 'accepted'))}
            onChange={e => setChecks(all => (e.target.checked ? [...all, c] : all.filter(x => x !== c)))} data-testid={`gc-a-check-${c}`} />)}</fieldset>}
        {(decision === 'reject' || decision === 'request_info') && <>
          <Field label={tx('gc.a.reason')} required error={need(!!reason)}><Select value={reason} onChange={e => setReason(e.target.value)} data-testid="gc-a-reason"><option value="">{tx('gc.a.reason.choose')}</option>{(decision === 'reject' ? REJECT_REASONS : INFO_REASONS).map(r => <option key={r} value={r}>{tx(`gc.a.reason.${r}`)}</option>)}</Select></Field>
          <Field label={tx(decision === 'reject' ? 'gc.a.note' : 'gc.a.note.need')} required={decision === 'request_info'} error={need(decision === 'reject' || !!note.trim())}><Textarea rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} data-testid="gc-a-note" /></Field></>}
        {decision && <Field label={tx('gc.a.internal')}><Textarea rows={2} maxLength={500} value={internal} onChange={e => setInternal(e.target.value)} data-testid="gc-a-internal" /></Field>}
        {error && <Alert tone="error">{error}</Alert>}
        {decision && <Button type="submit" variant={decision === 'reject' ? 'destructive' : 'primary'} loading={busy} data-testid="gc-a-save">{tx(`gc.a.save.${decision}`)}</Button>}
      </form>
    </Card>
  );
}

const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[11rem_1fr]">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-[var(--color-fg-tertiary)]">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>;

function ClaimDetail({ id, onBack, onOpen }: { id: string; onBack: () => void; onOpen: (id: string) => void }) {
  const { token, t, locale } = useApp(); const tx = useText();
  const [claim, setClaim] = useState<StaffClaim | null>(null); const [failed, setFailed] = useState(false);
  const load = useCallback(() => { if (token) { setFailed(false); setClaim(null); claimsApi.get(token, id).then(setClaim).catch(() => setFailed(true)); } }, [token, id]);
  useEffect(() => { load(); }, [load]);
  const back = <Button type="button" variant="secondary" onClick={onBack} data-testid="gc-a-back">{tx('gc.a.back')}</Button>;
  if (failed) return <div className="space-y-4">{back}<ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /></div>;
  if (!claim) return <SkeletonTable rows={5} columns={2} />;
  const { gym, claimant } = claim; const when = (at: string) => new Date(at).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="space-y-5" data-testid="gc-a-claim">
      <PageHeader title={gym.name ?? gym.id} description={placeText(gym)} actions={back} />
      <div className="flex flex-wrap items-center gap-2 text-sm"><span data-testid="gc-a-status"><Badge tone={STATUS_TONE[claim.status]}>{tx(`gc.a.view.${claim.status}`)}</Badge></span>{gym.ownershipStatus === 'disputed' && <Badge tone="warning">{tx('gc.a.contested')}</Badge>}<span className="text-[var(--color-fg-tertiary)]">{tx('gc.sentOn', { date: joinedDate(claim.createdAt) ?? '' })}</span></div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-3 p-5"><h2 className="font-semibold">{tx('gc.a.person')}</h2>
          {!claimant && <Alert tone="warning">{tx('gc.a.gone')}</Alert>}
          <Facts rows={[[tx('gc.a.claimant'), claimant?.name ?? tx('gc.a.unknown')], [tx('gc.a.person.role'), tx(`gc.a.role.${claim.role}`)], [tx('gc.a.person.phone'), claim.contactPhone], [tx('gc.a.person.email'), claim.contactEmail],
            [tx('gc.a.person.account'), [claimant?.phone, claimant?.email].filter(Boolean).join(', ')], [tx('gc.a.person.since'), joinedDate(claimant?.since)], [tx('gc.a.person.message'), claim.message]]} /></Card>
        <Card className="space-y-3 p-5"><h2 className="font-semibold">{tx('gc.a.listing')}</h2>
          {!gym.publicPhone && <Alert tone="info">{tx('gc.a.listing.nophone')}</Alert>}
          <Facts rows={[[tx('gc.a.gym'), gym.name], [tx('gc.a.listing.phone'), gym.publicPhone], [tx('gc.a.listing.email'), gym.publicEmail]]} />
          {!!claim.otherClaims.length && <div className="space-y-1"><h3 className="text-sm font-medium">{tx('gc.a.others')}</h3><ul className="space-y-1 text-sm">{claim.otherClaims.map(o => <li key={o.id} className="flex flex-wrap items-center gap-2"><button type="button" className="min-h-11 font-medium text-[var(--color-brand-700)] underline" onClick={() => onOpen(o.id)}>{o.claimant ?? tx('gc.a.unknown')}</button><Badge tone={STATUS_TONE[o.status]}>{tx(`gc.a.view.${o.status}`)}</Badge></li>)}</ul></div>}</Card>
      </div>
      <Card className="p-5"><h2 className="font-semibold">{tx('gc.a.documents')}</h2>
        {!claim.evidence.length ? <p className="mt-2 text-sm text-[var(--color-fg-tertiary)]">{tx('gc.a.papers.none')}</p> : <ul className="divide-y divide-[var(--color-border-secondary)]">{claim.evidence.map(p => <PaperRow key={p.id} claim={claim} paper={p} onSaved={setClaim} />)}</ul>}</Card>
      {claim.can.decide ? <DecisionForm claim={claim} onSaved={setClaim} /> : (claim.reasonCode || claim.note || claim.internalNote || !!claim.checks.length) && <Card className="space-y-3 p-5"><h2 className="font-semibold">{tx('gc.a.decide')}</h2>
        <Facts rows={[[tx('gc.a.checks'), claim.checks.map(c => tx(`gc.a.check.${c}`)).join('; ')], [tx('gc.a.reason'), claim.reasonCode && tx(`gc.a.reason.${claim.reasonCode}`)], [tx('gc.a.note'), claim.note], [tx('gc.a.internal'), claim.internalNote]]} /></Card>}
      <Card className="p-5" data-testid="gc-a-history"><h2 className="font-semibold">{tx('gc.a.history')}</h2>
        <ul className="mt-2 divide-y divide-[var(--color-border-secondary)] text-sm">{claim.history.map((h, i) => <li key={`${h.at}-${i}`} className="py-2"><span className="font-medium">{tx(`gc.a.h.${h.action}`)}</span> <span className="text-[var(--color-fg-tertiary)]">{[h.by, when(h.at)].filter(Boolean).join(' · ')}</span>{h.reason && <div className="[overflow-wrap:anywhere]">{h.reason}</div>}</li>)}</ul></Card>
    </div>
  );
}

/** Directory supervisors: the claims, oldest open one first, and one claim at a time. */
export function GymClaimsAdmin() {
  const { token, t } = useApp(); const tx = useText();
  // ?claim=<id>: a query, not a path, because the portal is a static export.
  const [one, setOne] = useState<string | null>(null); const [view, setView] = useState<View>('open'); const [page, setPage] = useState(1); const [data, setData] = useState<ClaimQueue | null>(null); const [state, setState] = useState<'ok' | 'failed' | 'off'>('ok');
  const asked = useRef(0);
  useEffect(() => { const sync = () => setOne(new URLSearchParams(window.location.search).get('claim')); sync(); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync); }, []);
  const go = (id: string | null) => { window.history.pushState(null, '', `${window.location.pathname}${id ? `?claim=${encodeURIComponent(id)}` : ''}`); setOne(id); window.scrollTo(0, 0); };
  const load = useCallback(() => {
    if (!token || one) return;
    const n = ++asked.current; setState('ok');
    claimsApi.queue(token, view, page).then(r => { if (n === asked.current) setData(r); }).catch(e => { if (n === asked.current) setState(isOff(e) ? 'off' : 'failed'); });
  }, [token, view, page, one]);
  useEffect(() => { load(); }, [load]);

  if (state === 'off') return <EmptyState title={tx('gc.off.title')} body={tx('gc.off.body')} pageHeading />;
  if (one) return <ClaimDetail key={one} id={one} onBack={() => go(null)} onOpen={go} />;
  const count = (v: View) => (!data ? undefined : v === 'open' ? data.counts.submitted + data.counts.info_requested : data.counts[v]);
  const badges = (c: QueueRow) => <span className="flex flex-wrap gap-1.5"><Badge tone={STATUS_TONE[c.status]}>{tx(`gc.a.view.${c.status}`)}</Badge>{c.contested && <Badge tone="warning">{tx('gc.a.contested')}</Badge>}</span>;
  const check = (c: QueueRow) => <Button type="button" size="sm" variant="secondary" aria-label={tx('gc.a.openNamed', { name: c.gym.name })} onClick={() => go(c.id)}>{tx('gc.a.open')}</Button>;
  return (
    <div className="space-y-5">
      <PageHeader title={tx('gc.a.title')} description={tx('gc.a.subtitle')} />
      <div role="group" aria-label={tx('gc.a.show')} className="flex flex-wrap gap-2">{VIEWS.map(v => <FilterChip key={v} selected={view === v} count={count(v)} onClick={() => { setView(v); setPage(1); }} data-testid={`gc-a-view-${v}`}>{tx(`gc.a.view.${v}`)}</FilterChip>)}</div>
      {state === 'failed' ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : <Card className="p-5">
        {!data ? <SkeletonTable rows={5} columns={5} /> : !data.claims.length ? <EmptyState title={tx('gc.a.none')} /> : <>
          <div className="hidden md:block"><Table aria-label={tx('gc.a.title')}>
            <THead><Tr><Th>{tx('gc.a.gym')}</Th><Th>{tx('gc.a.claimant')}</Th><Th>{tx('gc.a.documents')}</Th><Th>{tx('gc.a.sent')}</Th><Th><span className="sr-only">{t('common.actions')}</span></Th></Tr></THead>
            <TBody>{data.claims.map(c => <Tr key={c.id} data-testid="gc-a-row"><Td><div className="font-semibold [overflow-wrap:anywhere]">{c.gym.name}</div>{badges(c)}</Td><Td>{c.claimant ?? tx('gc.a.unknown')}<div className="text-sm text-[var(--color-fg-tertiary)]">{tx(`gc.a.role.${c.role}`)}</div></Td><Td>{c.documents}</Td><Td>{joinedDate(c.createdAt)}</Td><Td>{check(c)}</Td></Tr>)}</TBody>
          </Table></div>
          <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.claims.map(c => <li key={c.id} className="space-y-1.5 py-4 text-sm" data-testid="gc-a-card"><div className="text-base font-semibold [overflow-wrap:anywhere]">{c.gym.name}</div>{badges(c)}<div>{c.claimant ?? tx('gc.a.unknown')}, {tx(`gc.a.role.${c.role}`)}</div><div>{tx('gc.a.documents')}: {c.documents} · {tx('gc.sentOn', { date: joinedDate(c.createdAt) ?? '' })}</div>{check(c)}</li>)}</ul>
          <Pager className="mt-4" from={(data.page - 1) * data.limit + 1} to={Math.min(data.page * data.limit, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.limit)} onPage={setPage} testId="gc-a-pager" /></>}
      </Card>}
    </div>
  );
}
