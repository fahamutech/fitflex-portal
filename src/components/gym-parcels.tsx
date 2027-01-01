'use client';
// Parcels (/owner/parcels; NEXT_PUBLIC_GYM_PARCELS): shop orders members collect at a gym. The front desk takes a parcel
// in, types the member's code, checks the items with them and hands it over. Gym owner, and staff with the check-ins
// permission; the server checks both, and the gym, on every call. What is typed is sent once and kept nowhere.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useApp } from '../../app/providers';
import { api, type Gym } from '@/lib/api';
import { gymParcelsApi, NO_CODE_REASONS, PARCEL_PROBLEMS, parcelError, type Parcel, type ParcelDesk, type ParcelItem, type ParcelMatch, type ParcelProof } from '@/lib/gym-parcels';
import type { MessageKey } from '@/lib/i18n';
import { pickGymId, rememberGymId } from '@/lib/selected-gym';
import { fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, Checkbox, EmptyState, Field, Input, PageHeader, Radio, Select, Spinner } from './shared';
import { TabPanel, Tabs } from './ui/kit';

type Tone = 'success' | 'info' | 'warning' | 'error';
type Notice = { tone: Tone; text: string } | null;
type Tab = 'here' | 'coming' | 'collected';

/** t() for the gp.* keys, with {placeholders}. */
function useGp() {
  const { t, locale } = useApp();
  const tx = useCallback((key: string, vars: Record<string, string | number> = {}) => fmt(t(key as MessageKey), vars), [t]);
  const when = useCallback((iso?: string | null) => (iso ? new Date(iso).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' }) : ''), [locale]);
  const problem = useCallback((e: unknown) => { const { key, minutes } = parcelError(e); return tx(key, minutes ? { minutes } : {}); }, [tx]);
  return { tx, when, problem };
}

export function GymParcels() {
  const { token, user, hasPermission } = useApp(); const { tx } = useGp();
  const [gyms, setGyms] = useState<Gym[] | null>(null); const [failed, setFailed] = useState(false); const [gymId, setGymId] = useState('');
  const allowed = user?.userType === 'gym_operator' || (user?.userType === 'gym_staff' && hasPermission('checkins'));
  const load = useCallback(() => {
    if (!token || !allowed) return;
    setFailed(false);
    api.ownerGyms(token).then(list => { setGyms(list); setGymId(pickGymId(list)); }).catch(() => setFailed(true));
  }, [token, allowed]);
  useEffect(load, [load]);

  if (!allowed) return <EmptyState title={tx('gp.noAccess')} body={tx('gp.noAccessBody')} pageHeading />;
  if (failed) return <EmptyState title={tx('gp.err.offline')} action={<Button type="button" onClick={load}>{tx('gp.retry')}</Button>} pageHeading />;
  if (!gyms) return <div className="p-8"><Spinner /></div>;
  if (!gyms.length) return <EmptyState title={tx('gp.noGyms')} pageHeading />;
  return (
    <div className="space-y-5" data-testid="gp-page">
      <PageHeader title={tx('gp.title')} description={tx('gp.subtitle')} />
      {gyms.length > 1 && <div className="w-full sm:w-72"><Field label={tx('gp.gym')}>
        <Select value={gymId} onChange={e => { setGymId(e.target.value); rememberGymId(e.target.value); }} data-testid="gp-gym">{gyms.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
      </Field></div>}
      <Desk key={gymId} gymId={gymId} />
    </div>
  );
}

/** One gym's desk. Keyed by the gym, so nothing typed or shown for one gym is ever seen under another. */
function Desk({ gymId }: { gymId: string }) {
  const { token } = useApp(); const { tx, problem } = useGp();
  const [desk, setDesk] = useState<ParcelDesk | null>(null); const [failed, setFailed] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null); const [tab, setTab] = useState<Tab>('here'); const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!token) return;
    try { setDesk(await gymParcelsApi.desk(token, gymId)); setFailed(null); } catch (e) { setFailed(problem(e)); }
  }, [token, gymId, problem]);
  useEffect(() => { void load(); }, [load]);

  async function accept(on: boolean) {
    if (!token || busy) return;
    setBusy('accept'); setNotice(null);
    try {
      const r = await gymParcelsApi.setAccepts(token, gymId, on);
      setDesk(d => (d ? { ...d, accepts: r.accepts } : d));
      if (!r.accepts && desk && (desk.atGym.length || desk.coming.length)) setNotice({ tone: 'info', text: tx('gp.acceptStopped') });
    } catch (e) { setNotice({ tone: 'error', text: problem(e) }); } finally { setBusy(null); }
  }
  async function receive(p: Parcel) {
    if (!token || busy) return;
    setBusy(p.id); setNotice(null);
    try { await gymParcelsApi.receive(token, gymId, p.id); await load(); setNotice({ tone: 'success', text: tx('gp.received') }); }
    catch (e) { setNotice({ tone: 'error', text: problem(e) }); void load(); } finally { setBusy(null); }
  }

  if (!desk) return failed
    ? <EmptyState title={failed} action={<Button type="button" onClick={() => void load()} data-testid="gp-retry">{tx('gp.retry')}</Button>} />
    : <div className="p-8"><Spinner /></div>;
  const any = desk.accepts || desk.atGym.length + desk.coming.length + desk.collected.length > 0;
  const lists: Record<Tab, Parcel[]> = { here: desk.atGym, coming: desk.coming, collected: desk.collected };
  return (
    <div className="space-y-5">
      <Card><CardContent>
        {desk.canChange
          ? <Checkbox checked={desk.accepts} disabled={busy === 'accept'} onChange={e => void accept(e.target.checked)} label={tx('gp.accept')} description={tx('gp.acceptHint')} data-testid="gp-accept" />
          : <p className="text-sm" data-testid="gp-accept-state">{desk.accepts ? tx('gp.accept') : `${tx('gp.acceptOff')} ${tx('gp.acceptAskOwner')}`}</p>}
      </CardContent></Card>
      <div aria-live="polite">{notice && <Alert tone={notice.tone}><span data-testid="gp-notice">{notice.text}</span></Alert>}</div>
      {failed && <Alert tone="warning">{failed}</Alert>}
      {any && <>
        {desk.atGym.length > 0 && <HandOver gymId={gymId} onStart={() => setNotice(null)} onDone={text => { setNotice({ tone: 'success', text }); void load(); }} />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs<Tab> label={tx('gp.tabs')} idBase="gp" value={tab} onChange={setTab} items={[
            { key: 'here', label: tx('gp.tab.here'), count: desk.atGym.length }, { key: 'coming', label: tx('gp.tab.coming'), count: desk.coming.length }, { key: 'collected', label: tx('gp.tab.collected') },
          ]} />
          <Button type="button" variant="secondary" size="sm" onClick={() => void load()} data-testid="gp-refresh">{tx('gp.refresh')}</Button>
        </div>
        {(['here', 'coming', 'collected'] as const).map(k => (
          <TabPanel key={k} idBase="gp" tabKey={k} active={tab === k}>
            {lists[k].length === 0 ? <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid={`gp-none-${k}`}>{tx(`gp.${k}.none`)}</p>
              : <ul className="space-y-3">{lists[k].map(p => <li key={p.id}><Row p={p} busy={busy === p.id} onReceive={k === 'coming' ? () => void receive(p) : null} /></li>)}</ul>}
          </TabPanel>
        ))}
      </>}
    </div>
  );
}

function Items({ items }: { items: ParcelItem[] }) {
  return <ul className="text-sm">{items.map((i, n) => <li key={n}>{i.qty} × {i.name ?? '?'}{i.variant ? `, ${i.variant}` : ''}</li>)}</ul>;
}

function Row({ p, busy, onReceive }: { p: Parcel; busy: boolean; onReceive: (() => void) | null }) {
  const { tx, when } = useGp();
  const small = 'text-sm text-[var(--color-fg-tertiary)]';
  return (
    <Card data-testid={`gp-row-${p.id}`}><CardContent className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{p.memberName ?? '—'} <span className="font-mono text-sm font-normal">{tx('gp.row.order', { ref: p.orderRef })}</span></p>
        <Items items={p.items} />
        {p.sellerName && <p className={small}>{tx('gp.row.from', { seller: p.sellerName })}</p>}
        {p.status === 'at_gym' && <p className={small}>{tx('gp.row.received', { when: when(p.receivedAt), who: p.receivedBy ?? tx('gp.row.someone') })}</p>}
        {p.status === 'collected' && <p className={small}>{tx('gp.row.collected', { when: when(p.collectedAt), who: p.handedBy ?? tx('gp.row.someone') })}</p>}
        {p.handOver === false && <p className="text-sm font-semibold text-[var(--color-error-700)]" data-testid={`gp-back-${p.id}`}>{tx('gp.row.back')}</p>}
        {p.collectorName && <p className={small}>{tx('gp.row.takenBy', { name: p.collectorName })}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {p.status === 'expected' && <Badge tone={p.stage === 'on_the_way' ? 'brand' : 'gray'}>{tx(p.stage === 'on_the_way' ? 'gp.row.onWay' : 'gp.row.preparing')}</Badge>}
        {p.problem && p.status === 'at_gym' && <Badge tone="warning">{tx('gp.row.problem', { reason: tx(`gp.problem.${p.problem.reason}`) })}</Badge>}
        {p.proof === 'phone' && <Badge tone="warning">{tx('gp.row.noCode', { reason: tx(`gp.hand.reason.${p.noCodeReason ?? 'other'}`) })}</Badge>}
        {onReceive && <Button type="button" variant={p.stage === 'on_the_way' ? 'primary' : 'secondary'} loading={busy} onClick={onReceive} data-testid={`gp-receive-${p.id}`}>{tx('gp.row.receive')}</Button>}
      </div>
    </CardContent></Card>
  );
}

/** Prove, look at it together, hand over. */
function HandOver({ gymId, onStart, onDone }: { gymId: string; onStart: () => void; onDone: (text: string) => void }) {
  const { token } = useApp(); const { tx, problem } = useGp();
  const [noPhone, setNoPhone] = useState(false); const [code, setCode] = useState(''); const [ref, setRef] = useState(''); const [phone, setPhone] = useState(''); const [reason, setReason] = useState('');
  const [match, setMatch] = useState<{ m: ParcelMatch; proof: ParcelProof } | null>(null);
  const [other, setOther] = useState(false); const [name, setName] = useState(''); const [wrong, setWrong] = useState(false);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (match) title.current?.focus(); }, [match]);
  const clear = () => { setMatch(null); setCode(''); setRef(''); setPhone(''); setReason(''); setNoPhone(false); setOther(false); setName(''); setWrong(false); setError(null); };

  async function check(e: FormEvent) {
    e.preventDefault();
    if (!token || busy) return;
    onStart(); setError(null);
    if (noPhone && !reason) { setError(tx('gp.err.reason')); return; }
    const proof: ParcelProof = noPhone ? { orderRef: ref.trim(), phone: phone.trim() } : { code: code.trim() };
    setBusy(true);
    try { setMatch({ m: await gymParcelsApi.check(token, gymId, proof), proof }); } catch (err) { setError(problem(err)); } finally { setBusy(false); }
  }
  async function give() {
    if (!token || busy || !match) return;
    if (other && name.trim().length < 2) { setError(tx('gp.err.collectorName')); return; }
    setBusy(true); setError(null);
    try {
      await gymParcelsApi.handOver(token, gymId, {
        parcelIds: match.m.parcels.map(p => p.id), collector: other ? 'other' : 'self', ...(other ? { collectorName: name.trim() } : {}), ...(match.m.proof === 'phone' ? { noCodeReason: reason } : {}), ...match.proof,
      });
      const who = match.m.memberName; clear();
      onDone(who ? tx('gp.done', { name: who }) : tx('gp.doneUnnamed'));
    } catch (err) { setError(problem(err)); } finally { setBusy(false); }
  }

  if (match && wrong) return <Wrong gymId={gymId} parcels={match.m.parcels} onBack={() => setWrong(false)} onDone={() => { clear(); onDone(tx('gp.problem.done')); }} />;
  if (match) {
    const { m } = match;
    return (
      <Card data-testid="gp-match"><CardContent className="space-y-4">
        <div>
          <h2 ref={title} tabIndex={-1} className="text-2xl font-semibold outline-none">{m.memberName ? tx('gp.match.title', { name: m.memberName }) : tx('gp.match.unnamed')}</h2>
          <p className="font-mono text-sm">{tx('gp.row.order', { ref: m.orderRef })}</p>
        </div>
        <div className="space-y-2 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4">{m.parcels.map(p => <Items key={p.id} items={p.items} />)}</div>
        <p className="text-sm">{tx('gp.match.open')}</p>
        {m.stillComing > 0 && <Alert tone="warning">{tx('gp.match.stillComing')}</Alert>}
        {m.proof === 'phone' ? <p className="text-sm" data-testid="gp-phone-only">{tx('gp.match.phoneOnly')}</p> : (
          <fieldset className="flex flex-col">
            <legend className="text-sm font-medium">{tx('gp.match.who')}</legend>
            <Radio name="gp-who" checked={!other} onChange={() => setOther(false)} label={tx('gp.match.self')} />
            <Radio name="gp-who" checked={other} onChange={() => setOther(true)} label={tx('gp.match.other')} data-testid="gp-other" />
            {other && <div className="max-w-sm"><Field label={tx('gp.match.otherName')}><Input value={name} maxLength={60} autoComplete="off" onChange={e => setName(e.target.value)} data-testid="gp-other-name" /></Field></div>}
          </fieldset>
        )}
        {error && <Alert tone="error"><span data-testid="gp-error">{error}</span></Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" loading={busy} onClick={() => void give()} data-testid="gp-give">{tx('gp.match.give')}</Button>
          <Button type="button" size="lg" variant="secondary" disabled={busy} onClick={() => { setError(null); setWrong(true); }} data-testid="gp-wrong">{tx('gp.match.problem')}</Button>
          <Button type="button" size="lg" variant="ghost" disabled={busy} onClick={clear} data-testid="gp-back">{tx('gp.match.back')}</Button>
        </div>
      </CardContent></Card>
    );
  }
  return (
    <Card data-testid="gp-hand"><CardContent className="space-y-4">
      <h2 className="text-lg font-semibold">{tx('gp.hand.title')}</h2>
      <form className="space-y-4" onSubmit={check} autoComplete="off">
        {noPhone ? <div className="grid gap-4 sm:grid-cols-3">
          <Field label={tx('gp.hand.ref')} hint={tx('gp.hand.refHint')}><Input value={ref} maxLength={8} autoCapitalize="characters" spellCheck={false} onChange={e => setRef(e.target.value.toUpperCase())} className="font-mono" data-testid="gp-ref" /></Field>
          <Field label={tx('gp.hand.phone')} hint={tx('gp.hand.phoneHint')}><Input value={phone} maxLength={20} inputMode="tel" autoComplete="off" onChange={e => setPhone(e.target.value)} data-testid="gp-phone" /></Field>
          <Field label={tx('gp.hand.reason')}><Select value={reason} onChange={e => setReason(e.target.value)} data-testid="gp-reason"><option value="" disabled />{NO_CODE_REASONS.map(r => <option key={r} value={r}>{tx(`gp.hand.reason.${r}`)}</option>)}</Select></Field>
        </div> : <div className="max-w-xs">
          <Field label={tx('gp.hand.code')} hint={tx('gp.hand.codeHint')}><Input value={code} maxLength={7} inputMode="numeric" autoComplete="off" onChange={e => setCode(e.target.value.replace(/[^\d ]/g, ''))} className="h-14 text-2xl tracking-widest" data-testid="gp-code" /></Field>
        </div>}
        {error && <Alert tone="error"><span data-testid="gp-error">{error}</span></Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="lg" loading={busy} disabled={noPhone ? !ref.trim() || !phone.trim() : !code.trim()} data-testid="gp-check">{tx('gp.hand.check')}</Button>
          <Button type="button" size="lg" variant="ghost" onClick={() => { setNoPhone(n => !n); setError(null); }} data-testid="gp-no-phone">{tx(noPhone ? 'gp.hand.haveCode' : 'gp.hand.noPhone')}</Button>
        </div>
      </form>
    </CardContent></Card>
  );
}

/** Something is wrong with it: it stays here, and the seller is told. */
function Wrong({ gymId, parcels, onBack, onDone }: { gymId: string; parcels: Parcel[]; onBack: () => void; onDone: () => void }) {
  const { token } = useApp(); const { tx, problem } = useGp();
  const [id, setId] = useState(parcels[0]?.id ?? ''); const [reason, setReason] = useState(''); const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function send() {
    if (!token || busy) return;
    setBusy(true); setError(null);
    try { await gymParcelsApi.problem(token, gymId, { parcelId: id, reason, ...(note.trim() ? { note: note.trim() } : {}) }); onDone(); }
    catch (e) { setError(problem(e)); setBusy(false); }
  }
  return (
    <Card data-testid="gp-problem"><CardContent className="space-y-4">
      {parcels.length > 1 && <div className="max-w-sm"><Field label={tx('gp.problem.which')}><Select value={id} onChange={e => setId(e.target.value)}>{parcels.map(p => <option key={p.id} value={p.id}>{p.items.map(i => i.name).join(', ')}</option>)}</Select></Field></div>}
      <fieldset className="flex flex-col">
        <legend className="text-lg font-semibold">{tx('gp.problem.title')}</legend>
        {PARCEL_PROBLEMS.map(r => <Radio key={r} name="gp-problem" checked={reason === r} onChange={() => setReason(r)} label={tx(`gp.problem.${r}`)} data-testid={`gp-problem-${r}`} />)}
      </fieldset>
      <div className="max-w-lg"><Field label={tx('gp.problem.note')}><Input value={note} maxLength={200} onChange={e => setNote(e.target.value)} data-testid="gp-problem-note" /></Field></div>
      {error && <Alert tone="error"><span data-testid="gp-error">{error}</span></Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="lg" loading={busy} disabled={!reason || (reason === 'other' && !note.trim())} onClick={() => void send()} data-testid="gp-problem-send">{tx('gp.problem.send')}</Button>
        <Button type="button" size="lg" variant="ghost" disabled={busy} onClick={onBack}>{tx('gp.match.back')}</Button>
      </div>
    </CardContent></Card>
  );
}
