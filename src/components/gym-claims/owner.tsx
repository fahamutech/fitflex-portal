'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, FormHeading, Input, ListSearch, PageHeader, Radio, Select, SkeletonTable, Textarea, useToast } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { joinedDate, useText } from '@/components/gym-directory/parts';
import { isOff } from '@/lib/gym-directory';
import { GYM_DEMAND } from '@/lib/flags';
import { INTERESTS, OwnerDemand, demandApi } from '@/lib/gym-demand';
import { CLAIM_ROLES, ClaimRole, ClaimStatus, ClaimableGym, EVIDENCE_KINDS, Evidence, EvidenceKind, OwnClaim, claimError, claimsApi, placeText } from '@/lib/gym-claims';

export const STATUS_TONE: Record<ClaimStatus, 'info' | 'warning' | 'success' | 'danger' | 'gray'> = { submitted: 'info', info_requested: 'warning', approved: 'success', rejected: 'danger', withdrawn: 'gray' };
export const PAPER_TONE: Record<Evidence['status'], 'gray' | 'success' | 'danger'> = { pending: 'gray', accepted: 'success', rejected: 'danger' };
/** The sentence for an error, with the date in it when the server gave one. */
export function useClaimError() {
  const tx = useText();
  return (e: unknown) => { const { key, until } = claimError(e); return tx(key, { date: joinedDate(until) ?? '' }); };
}

function ClaimFormCard({ gym, onSent, onBack }: { gym: ClaimableGym; onSent: () => void; onBack: () => void }) {
  const { token } = useApp(); const tx = useText(); const toast = useToast(); const say = useClaimError();
  const [role, setRole] = useState<ClaimRole | ''>(''); const [phone, setPhone] = useState(''); const [email, setEmail] = useState(''); const [message, setMessage] = useState('');
  const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [wrong, setWrong] = useState<string | null>(null);
  async function send(e: React.FormEvent) {
    e.preventDefault(); setTried(true); setError(null); setWrong(null);
    if (!token || !role || !phone.trim()) return;
    setBusy(true);
    try {
      await claimsApi.submit(token, { gymId: gym.id, role, contactPhone: phone, ...(email.trim() ? { contactEmail: email } : {}), ...(message.trim() ? { message } : {}) });
      toast.success(tx('gc.form.sent')); onSent();
    } catch (err) {
      const { field } = claimError(err);
      if (field === 'contactPhone' || field === 'contactEmail') setWrong(field); else setError(say(err));
    } finally { setBusy(false); }
  }
  const need = (ok: boolean) => (tried && !ok ? tx('gc.required') : undefined);
  return (
    <Card className="p-5" data-testid="gc-form">
      <form onSubmit={send} noValidate className="max-w-xl space-y-4">
        <div><FormHeading first>{tx('gc.form.title', { name: gym.name })}</FormHeading><p className="text-sm text-[var(--color-fg-tertiary)]">{placeText(gym)}</p></div>
        <fieldset className="flex flex-col"><legend className="mb-1 text-sm font-medium">{tx('gc.form.role')}</legend>
          {CLAIM_ROLES.map(r => <Radio key={r} name="gc-role" value={r} label={tx(`gc.form.role.${r}`)} checked={role === r} invalid={tried && !role} onChange={() => setRole(r)} />)}
          {tried && !role && <span className="text-xs text-[var(--color-error-700)]">{tx('gc.required')}</span>}</fieldset>
        <Field label={tx('gc.form.phone')} hint={tx('gc.form.phone.hint')} required error={wrong === 'contactPhone' ? tx('gc.err.field.contactPhone') : need(!!phone.trim())}><Input type="tel" autoComplete="tel" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} data-testid="gc-phone" /></Field>
        <Field label={tx('gc.form.email')} error={wrong === 'contactEmail' ? tx('gc.err.field.contactEmail') : undefined}><Input type="email" autoComplete="email" maxLength={160} value={email} onChange={e => setEmail(e.target.value)} data-testid="gc-email" /></Field>
        <Field label={tx('gc.form.message')}><Textarea rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} data-testid="gc-message" /></Field>
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gc.form.next')}</p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3"><Button type="submit" loading={busy} data-testid="gc-send">{tx('gc.form.send')}</Button><Button type="button" variant="secondary" disabled={busy} onClick={onBack}>{tx('gc.back')}</Button></div>
      </form>
    </Card>
  );
}

function AddPaper({ claim, onDone }: { claim: OwnClaim; onDone: (c: OwnClaim) => void }) {
  const { token } = useApp(); const tx = useText(); const toast = useToast(); const say = useClaimError();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<EvidenceKind>('business_licence'); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function add(file: File | undefined) {
    if (!file || !token) return;
    setBusy(true); setError(null);
    try { onDone(await claimsApi.addEvidence(token, claim.id, kind, file)); toast.success(tx('gc.papers.added')); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-60"><Field label={tx('gc.papers.kind')}><Select value={kind} disabled={busy} onChange={e => setKind(e.target.value as EvidenceKind)} data-testid="gc-paper-kind">{EVIDENCE_KINDS.map(k => <option key={k} value={k}>{tx(`gc.kind.${k}`)}</option>)}</Select></Field></div>
        <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="gc-paper-file" onChange={e => { void add(e.target.files?.[0]); e.target.value = ''; }} />
        <Button type="button" variant="secondary" loading={busy} onClick={() => input.current?.click()} data-testid="gc-paper-add">{tx('gc.papers.add')}</Button>
      </div>
      <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('gc.papers.rules')}</p>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

type Wanted = { gym: OwnerDemand; minimum: number };
/** How many members want this gym, and for what. Never who; while few have asked the server sends no figure at all. */
function WantedByMembers({ gym, minimum }: Wanted) {
  const tx = useText(); const wants = INTERESTS.filter(i => gym.interests?.[i]).sort((a, b) => gym.interests![b] - gym.interests![a]);
  return (
    <section className="space-y-2 text-sm" aria-label={tx('gm.own')} data-testid="gm-own"><h4 className="font-semibold">{tx('gm.own')}</h4>
      <p>{gym.few ? tx('gm.own.few', { min: minimum }) : tx('gm.own.count', { n: gym.requests ?? 0 })}</p>
      {!!wants.length && <div><p className="font-medium">{tx('gm.own.wants')}</p><ul>{wants.map(i => <li key={i}>{tx(`gm.interest.${i}`)}: <span className="tabular-nums">{gym.interests![i]}</span></li>)}</ul></div>}
      <p className="text-[var(--color-fg-tertiary)]">{tx('gm.own.private')}</p>
    </section>
  );
}

function ClaimCard({ claim, wanted, onChanged }: { claim: OwnClaim; wanted?: Wanted; onChanged: (c: OwnClaim) => void }) {
  const { token, t } = useApp(); const tx = useText(); const toast = useToast(); const say = useClaimError();
  const [answer, setAnswer] = useState(''); const [busy, setBusy] = useState(false); const [asking, setAsking] = useState(false); const [error, setError] = useState<string | null>(null);
  async function act(run: () => Promise<OwnClaim>, done: string) {
    setBusy(true); setError(null);
    try { onChanged(await run()); toast.success(tx(done)); setAnswer(''); } catch (e) { setError(say(e)); } finally { setBusy(false); setAsking(false); }
  }
  const { status } = claim; const open = status === 'submitted' || status === 'info_requested';
  return (
    <Card className="space-y-4 p-5" data-testid="gc-claim">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h3 className="font-semibold [overflow-wrap:anywhere]">{claim.gym.name ?? claim.gym.id}</h3>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{[placeText(claim.gym), tx('gc.sentOn', { date: joinedDate(claim.createdAt) ?? '' })].filter(Boolean).join(' · ')}</p></div>
        <span data-testid="gc-claim-status"><Badge tone={STATUS_TONE[status]}>{tx(`gc.status.${status}`)}</Badge></span>
      </div>
      <div className="space-y-1 text-sm">
        {(status === 'info_requested' || status === 'rejected') && <p>{tx(`gc.why.${claim.reasonCode ?? 'other'}`)}</p>}
        {['submitted', 'approved', 'withdrawn'].includes(status) && <p>{tx(status === 'approved' && claim.stage && claim.stage !== 'linked' ? `ga.stage.${claim.stage}` : `gc.about.${status}`)}</p>}
        {claim.note && <p className="[overflow-wrap:anywhere]"><span className="font-medium">{tx('gc.note')}:</span> {claim.note}</p>}
      </div>
      {wanted && <WantedByMembers {...wanted} />}
      {(open || !!claim.evidence.length) && (
        <section className="space-y-3" aria-label={tx('gc.papers')}>
          <h4 className="text-sm font-semibold">{tx('gc.papers')}</h4>
          {!claim.evidence.length ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gc.papers.none')}</p> : (
            <ul className="divide-y divide-[var(--color-border-secondary)]">{claim.evidence.map(p => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-testid="gc-paper"><span className="min-w-0 [overflow-wrap:anywhere]">{tx(`gc.kind.${p.kind}`)} <span className="text-[var(--color-fg-tertiary)]">{p.fileName}</span></span><Badge tone={PAPER_TONE[p.status]}>{tx(`gc.paper.${p.status}`)}</Badge></li>))}</ul>)}
          {claim.can.addEvidence && <AddPaper claim={claim} onDone={onChanged} />}
        </section>)}
      {claim.can.reply && <div className="space-y-3">
        <Field label={tx('gc.reply')}><Textarea rows={2} maxLength={500} value={answer} onChange={e => setAnswer(e.target.value)} data-testid="gc-answer" /></Field>
        <Button type="button" loading={busy && !asking} onClick={() => token && act(() => claimsApi.reply(token, claim.id, answer), 'gc.reply.sent')} data-testid="gc-reply">{tx('gc.reply.send')}</Button></div>}
      {error && <Alert tone="error">{error}</Alert>}
      {claim.can.withdraw && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking(true)} data-testid="gc-withdraw">{tx('gc.withdraw')}</Button>}
      <ConfirmDialog open={asking} busy={busy} onClose={() => setAsking(false)} onConfirm={() => { if (token) void act(() => claimsApi.withdraw(token, claim.id), 'gc.withdraw.done'); }} title={tx('gc.withdraw.title')} description={tx('gc.withdraw.body')} confirmLabel={tx('gc.withdraw')} cancelLabel={t('common.cancel')} />
    </Card>
  );
}

/** A gym owner: my claims, then find a listing and claim it. */
export function OwnerGymClaims() {
  const { token, t } = useApp(); const tx = useText(); const say = useClaimError();
  const [claims, setClaims] = useState<OwnClaim[] | null>(null); const [state, setState] = useState<'ok' | 'failed' | 'off'>('ok');
  const [q, setQ] = useState(''); const [found, setFound] = useState<ClaimableGym[] | null>(null); const [searchError, setSearchError] = useState<string | null>(null); const [chosen, setChosen] = useState<ClaimableGym | null>(null);
  const [wanted, setWanted] = useState<{ gyms: OwnerDemand[]; minimum: number } | null>(null); const asked = useRef(0); const term = q.trim();
  const load = useCallback(() => { if (token) { setState('ok'); claimsApi.mine(token).then(setClaims).catch(e => setState(isOff(e) ? 'off' : 'failed')); } }, [token]);
  useEffect(() => { load(); }, [load]);
  const linked = !!claims?.some(c => c.status === 'approved');
  // An extra on the claim: if the server has it switched off or it fails, the claim is shown without it.
  useEffect(() => { if (GYM_DEMAND && token && linked) demandApi.own(token).then(setWanted).catch(() => setWanted(null)); }, [token, linked]);
  const wantedFor = (c: OwnClaim) => { const gym = c.status === 'approved' ? wanted?.gyms.find(g => g.id === c.gym.id) : undefined; return gym && wanted ? { gym, minimum: wanted.minimum } : undefined; };
  const search = useCallback(() => {
    const n = ++asked.current; setSearchError(null);
    if (!token || term.length < 2) { setFound(null); return; }
    claimsApi.search(token, term).then(r => { if (n === asked.current) setFound(r); }).catch(e => { if (n === asked.current) { setFound(null); setSearchError(say(e)); } });
  }, [token, term]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = setTimeout(search, 350); return () => clearTimeout(id); }, [search]);
  const changed = (c: OwnClaim) => { setClaims(all => (all ?? []).map(x => (x.id === c.id ? c : x))); search(); };

  if (state === 'off') return <EmptyState title={tx('gc.off.title')} body={tx('gc.off.body')} pageHeading />;
  return (
    <div className="space-y-6">
      <PageHeader title={tx('gc.title')} description={tx('gc.subtitle')} />
      {state === 'failed' ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : !claims ? <SkeletonTable rows={2} columns={2} /> : <>
        {!!claims.length && <section className="space-y-3" aria-label={tx('gc.mine')}><h2 className="text-lg font-semibold">{tx('gc.mine')}</h2>{claims.map(c => <ClaimCard key={c.id} claim={c} wanted={wantedFor(c)} onChanged={changed} />)}</section>}
        <section className="space-y-3" aria-label={tx('gc.find')}><h2 className="text-lg font-semibold">{tx('gc.find')}</h2>
          {chosen ? <ClaimFormCard gym={chosen} onBack={() => setChosen(null)} onSent={() => { setChosen(null); setQ(''); load(); window.scrollTo(0, 0); }} /> : (
            <Card className="space-y-4 p-5">
              <ListSearch label={tx('gc.find.label')} value={q} onChange={setQ} testId="gc-search" className="sm:max-w-md" />
              {searchError ? <Alert tone="error">{searchError}</Alert> : !found ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gc.find.hint')}</p> : !found.length ? <EmptyState title={tx('gc.find.none.title')} body={tx('gc.find.none.body')} /> : <>
                <p role="status" className="text-sm text-[var(--color-fg-tertiary)]">{tx('gc.find.count', { n: found.length })}</p>
                <ul className="divide-y divide-[var(--color-border-secondary)]">{found.map(g => (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="gc-found">
                    <div className="min-w-0"><div className="font-semibold [overflow-wrap:anywhere]">{g.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{placeText(g)}</div></div>
                    {g.claimedByMe ? <Badge tone="info">{tx('gc.find.claimed')}</Badge> : <Button type="button" size="sm" variant="secondary" aria-label={tx('gc.find.claimNamed', { name: g.name })} onClick={() => setChosen(g)}>{tx('gc.find.claim')}</Button>}
                  </li>))}</ul></>}
            </Card>)}
        </section></>}
    </div>
  );
}
