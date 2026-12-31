'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, FilterChip, Input, PageHeader, Pager, Select, SkeletonTable, Table, TBody, Td, Th, THead, Tr, useToast } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { joinedDate, useText } from '@/components/gym-directory/parts';
import { isOff } from '@/lib/gym-directory';
import { ActivationGym, ActivationList, ActivationRow, Check, RATES, STAGES, Stage, activationApi, activationError } from '@/lib/gym-activation';

const TONE: Record<Stage, 'info' | 'warning' | 'success' | 'gray'> = { claimed: 'info', setup: 'warning', live: 'success', paused: 'gray' };
const FIELDS = ['commissionRate', ...RATES] as const;
const OPTIONAL = new Set<string>(['ratePerWeek', 'ratePerMonth']);
/** The prices the owner asked for before set-up, as text for the form: staff can change them. */
const asked = (g: ActivationGym): Record<string, string> => Object.fromEntries(Object.entries(g.ownerPrices ?? {}).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
const placeOf = (g: { address: string | null; area?: { region: string | null; district: string | null } }) => [g.address, g.area?.district, g.area?.region].filter(Boolean).join(', ');

function TermsForm({ gym, onSaved }: { gym: ActivationGym; onSaved: (g: ActivationGym) => void }) {
  const { token } = useApp(); const tx = useText(); const toast = useToast();
  const [form, setForm] = useState<Record<string, string>>(() => asked(gym)); const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [wrong, setWrong] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => { setForm(f => ({ ...f, [k]: e.target.value })); setWrong(null); };
  const needed = ['tier', ...FIELDS].filter(k => !OPTIONAL.has(k));
  const problem = (k: string) => (wrong === k ? tx('gc.err.field') : tried && !OPTIONAL.has(k) && !form[k]?.trim() ? tx('gc.required') : undefined);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setTried(true); setError(null); setWrong(null);
    if (!token || needed.some(k => !form[k]?.trim())) return;
    setBusy(true);
    try { const saved = await activationApi.start(token, gym.id, form); toast.success(tx('ga.terms.saved')); onSaved(saved); } catch (err) { const { key, field } = activationError(err); if (field && field in form) setWrong(field); else setError(tx(key)); } finally { setBusy(false); }
  }
  return (
    <Card className="p-5" data-testid="ga-terms">
      <form onSubmit={save} noValidate className="max-w-2xl space-y-4"><h2 className="font-semibold">{tx('ga.terms.start')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx('ga.terms.about')}</p>
        {gym.ownerPrices && <p className="text-sm" data-testid="ga-owner-prices">{tx('ga.terms.ownerPrices')}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tx('ga.terms.tier')} required error={problem('tier')}><Select value={form.tier ?? ''} onChange={set('tier')} data-testid="ga-tier"><option value="">{tx('ga.terms.choose')}</option>{gym.tiers.map(t => <option key={t} value={t}>{tx(`ga.tier.${t}`)}</option>)}</Select></Field>
          {FIELDS.map(k => <Field key={k} label={tx(`ga.terms.${k}`)} required={!OPTIONAL.has(k)} error={problem(k)}><Input type="number" inputMode="decimal" min={0} max={k === 'commissionRate' ? 100 : undefined} step={k === 'commissionRate' ? 'any' : 1} value={form[k] ?? ''} onChange={set(k)} data-testid={`ga-${k}`} /></Field>)}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" loading={busy} data-testid="ga-start">{tx('ga.terms.save')}</Button>
      </form>
    </Card>
  );
}

function CheckRow({ check }: { check: Check }) {
  const tx = useText();
  const more = check.ok ? null : check.key === 'profile' && check.missing?.length ? tx('ga.check.missing', { list: check.missing.map(m => tx(`ga.part.${m}`)).join(', ') }) : check.key === 'tier' && check.vettedTier ? tx('ga.check.vetted', { tier: tx(`ga.tier.${check.vettedTier}`) }) : null;
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-sm" data-testid={`ga-check-${check.key}`}>
      <div className="min-w-0"><div className="font-medium">{tx(`ga.check.${check.key}`)}</div>{more && <div className="text-[var(--color-fg-tertiary)]">{more}</div>}</div>
      <Badge tone={check.ok ? 'success' : 'warning'}>{tx(check.ok ? 'ga.check.done' : 'ga.check.todo')}</Badge>
    </li>
  );
}

function OpenGym({ gym, onSaved }: { gym: ActivationGym; onSaved: (g: ActivationGym) => void }) {
  const { token, t } = useApp(); const tx = useText(); const toast = useToast();
  const [note, setNote] = useState(''); const [tried, setTried] = useState(false); const [asking, setAsking] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const paused = gym.stage === 'paused';
  async function open() {
    if (!token) return;
    setBusy(true); setError(null);
    try { const saved = await activationApi.activate(token, gym.id, note); toast.success(tx('ga.activate.saved')); onSaved(saved); } catch (e) { setError(tx(activationError(e).key)); } finally { setBusy(false); setAsking(false); }
  }
  return (
    <Card className="space-y-4 p-5" data-testid="ga-open"><h2 className="font-semibold">{tx('ga.activate')}</h2><p className="text-sm text-[var(--color-fg-tertiary)]">{tx(gym.can.activate ? 'ga.activate.about' : 'ga.activate.wait')}</p>
      {paused && gym.can.activate && <Field label={tx('ga.activate.note')} required error={tried && !note.trim() ? tx('gc.required') : undefined}><Input maxLength={300} value={note} onChange={e => setNote(e.target.value)} data-testid="ga-note" /></Field>}
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="button" disabled={!gym.can.activate} onClick={() => { setTried(true); if (!paused || note.trim()) setAsking(true); }} data-testid="ga-activate">{tx('ga.activate')}</Button>
      <ConfirmDialog open={asking} busy={busy} tone="primary" onClose={() => setAsking(false)} onConfirm={() => { void open(); }} title={tx('ga.activate.confirm', { name: gym.name })} description={tx('ga.activate.about')} confirmLabel={tx('ga.activate')} cancelLabel={t('common.cancel')} />
    </Card>
  );
}

function GymDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { token, t, hasPermission } = useApp(); const tx = useText();
  const [gym, setGym] = useState<ActivationGym | null>(null); const [failed, setFailed] = useState(false);
  const load = useCallback(() => { if (token) { setFailed(false); activationApi.get(token, id).then(setGym).catch(() => setFailed(true)); } }, [token, id]);
  useEffect(() => { load(); }, [load]);
  const back = <Button type="button" variant="secondary" onClick={onBack} data-testid="ga-back">{tx('ga.back')}</Button>;
  if (failed) return <div className="space-y-4">{back}<ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /></div>;
  if (!gym) return <SkeletonTable rows={5} columns={2} />;
  const money = (n: number) => `TSh ${n.toLocaleString('en-US')}`;
  return (
    <div className="space-y-5" data-testid="ga-gym">
      <PageHeader title={gym.name} description={placeOf(gym)} actions={back} />
      <div data-testid="ga-stage"><Badge tone={TONE[gym.stage]}>{tx(`ga.view.${gym.stage}`)}</Badge></div>
      <Card className="space-y-3 p-5"><h2 className="font-semibold">{tx('ga.owner')}</h2>
        {!gym.owners.length ? <p className="text-sm">{tx('ga.owner.none')}</p> : <ul className="space-y-2 text-sm">{gym.owners.map(o => <li key={o.id} className="[overflow-wrap:anywhere]"><span className="font-medium">{o.name ?? o.id}</span> {o.verified && <Badge tone="success">{tx('ga.owner.verified')}</Badge>}<div className="text-[var(--color-fg-tertiary)]">{[o.phone, o.email].filter(Boolean).join(' · ')}</div></li>)}</ul>}
        {gym.kycCaseId && hasPermission('kyc') && <Link href={`/admin/kyc?case=${encodeURIComponent(gym.kycCaseId)}`} className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-brand-700)] underline">{tx('ga.owner.case')}</Link>}</Card>
      {gym.stage === 'claimed' ? gym.can.start && <TermsForm gym={gym} onSaved={setGym} /> : <>
        {gym.terms && <Card className="space-y-3 p-5"><h2 className="font-semibold">{tx('ga.terms')}</h2><dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[18rem_1fr]">
          {([[tx('ga.terms.tier'), tx(`ga.tier.${gym.terms.tier}`)], [tx('ga.terms.commissionRate'), `${gym.terms.commissionRate}%`], ...RATES.map(k => [tx(`ga.terms.${k}`), money(gym.terms![k])])] as [string, string][]).map(([k, v]) => <div key={k} className="contents"><dt className="text-[var(--color-fg-tertiary)]">{k}</dt><dd>{v}</dd></div>)}</dl></Card>}
        <Card className="p-5"><div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-semibold">{tx('ga.checks')}</h2><span className="text-sm text-[var(--color-fg-tertiary)]" data-testid="ga-checks-count">{tx('ga.checks.count', { n: gym.checks.filter(c => c.ok).length, total: gym.checks.length })}</span></div>
          <ul className="mt-2 divide-y divide-[var(--color-border-secondary)]">{gym.checks.map(c => <CheckRow key={c.key} check={c} />)}</ul></Card>
        {gym.stage !== 'live' && <OpenGym gym={gym} onSaved={setGym} />}</>}
    </div>
  );
}

/** Staff who manage partner gyms: gyms on their way from the directory to partner, and one of them at a time. */
export function GymActivation() {
  const { token, t } = useApp(); const tx = useText();
  // ?gym=<id>: a query, not a path, because the portal is a static export.
  const [one, setOne] = useState<string | null>(null); const [stage, setStage] = useState<Stage>('claimed'); const [page, setPage] = useState(1); const [data, setData] = useState<ActivationList | null>(null); const [state, setState] = useState<'ok' | 'failed' | 'off'>('ok');
  const asked = useRef(0);
  useEffect(() => { const sync = () => setOne(new URLSearchParams(window.location.search).get('gym')); sync(); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync); }, []);
  const go = (id: string | null) => { window.history.pushState(null, '', `${window.location.pathname}${id ? `?gym=${encodeURIComponent(id)}` : ''}`); setOne(id); window.scrollTo(0, 0); };
  const load = useCallback(() => {
    if (!token || one) return;
    const n = ++asked.current; setState('ok');
    activationApi.list(token, stage, page).then(r => { if (n === asked.current) setData(r); }).catch(e => { if (n === asked.current) setState(isOff(e) ? 'off' : 'failed'); });
  }, [token, stage, page, one]);
  useEffect(() => { load(); }, [load]);

  if (state === 'off') return <EmptyState title={tx('ga.off.title')} body={tx('ga.off.body')} pageHeading />;
  if (one) return <GymDetail key={one} id={one} onBack={() => go(null)} />;
  const view = (g: ActivationRow) => <Button type="button" size="sm" variant="secondary" aria-label={tx('ga.openNamed', { name: g.name })} onClick={() => go(g.id)}>{tx('ga.open')}</Button>;
  const tier = (g: ActivationRow) => (g.tier ? tx(`ga.tier.${g.tier}`) : '–');
  return (
    <div className="space-y-5">
      <PageHeader title={tx('ga.title')} description={tx('ga.subtitle')} />
      <div role="group" aria-label={tx('ga.show')} className="flex flex-wrap gap-2">{STAGES.map(s => <FilterChip key={s} selected={stage === s} count={data?.counts[s]} onClick={() => { setStage(s); setPage(1); }} data-testid={`ga-view-${s}`}>{tx(`ga.view.${s}`)}</FilterChip>)}</div>
      {state === 'failed' ? <ErrorState title={t('common.somethingWrong')} message={t('common.errorBody')} onRetry={load} retryLabel={t('common.tryAgain')} /> : <Card className="p-5">
        {!data ? <SkeletonTable rows={5} columns={4} /> : !data.gyms.length ? <EmptyState title={tx('ga.none')} /> : <>
          <div className="hidden md:block"><Table aria-label={tx('ga.title')}><THead><Tr><Th>{tx('ga.col.gym')}</Th><Th>{tx('ga.col.tier')}</Th><Th>{tx('ga.col.since')}</Th><Th><span className="sr-only">{t('common.actions')}</span></Th></Tr></THead>
            <TBody>{data.gyms.map(g => <Tr key={g.id} data-testid="ga-row"><Td><div className="font-semibold [overflow-wrap:anywhere]">{g.name}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{placeOf(g)}</div></Td><Td>{tier(g)}</Td><Td>{joinedDate(g.since)}</Td><Td>{view(g)}</Td></Tr>)}</TBody></Table></div>
          <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.gyms.map(g => <li key={g.id} className="space-y-1.5 py-4 text-sm" data-testid="ga-card"><div className="text-base font-semibold [overflow-wrap:anywhere]">{g.name}</div><div>{placeOf(g)}</div><div>{tx('ga.col.since')}: {joinedDate(g.since)}</div>{view(g)}</li>)}</ul>
          <Pager className="mt-4" from={(data.page - 1) * data.limit + 1} to={Math.min(data.page * data.limit, data.total)} total={data.total} page={data.page} pages={Math.ceil(data.total / data.limit)} onPage={setPage} testId="ga-pager" /></>}
      </Card>}
    </div>
  );
}
