'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, FilterChip, PageHeader, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr, useToast } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { ListSearch, Tabs } from '@/components/ui/kit';
import { AreaFields } from '@/components/gym-directory/area-fields';
import { type Area, isOff } from '@/lib/gym-directory';
import { DISPOSITIONS, Filters, FollowUpPage, FoundRelationship, INBOX_KINDS, InboxGym, InboxKind, InboxPage, Milestone, NO_FILTERS, PARTNER_TYPES, PRIORITIES, Page, RESPONSES, Relationship, Row, STAGES, Stage, WHEN, relationError, relationsApi } from '@/lib/partner-relationships';
import { AddDialog, LinkToDialog } from './dialogs';
import { RelationshipDetail } from './detail';
import { Milestones, Next, Pick, StatusBadges, conversionText, joinedDate, officerText, placeText, useText } from './parts';

const VIEWS = ['work', 'inbox', 'list', 'board'] as const; type View = typeof VIEWS[number];
const nameOf = (tx: ReturnType<typeof useText>, r: { name: string | null }) => r.name ?? tx('prel.noName');

/** Asks again whenever `ask` changes and keeps only the newest answer. `ask` is null while there is nothing to ask. */
function useAsked<T>(ask: (() => Promise<T>) | null) {
  const tx = useText(); const [data, setData] = useState<T | null>(null); const [failed, setFailed] = useState<string | null>(null); const [off, setOff] = useState(false); const n = useRef(0);
  const load = useCallback(() => { if (!ask) return; const me = ++n.current; setFailed(null); ask().then(d => { if (me === n.current) setData(d); }).catch(e => { if (me !== n.current) return; if (isOff(e)) setOff(true); else setFailed(relationError(tx, e)); }); }, [ask]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { data, failed, off, load };
}
function Failed({ text, onRetry }: { text: string; onRetry: () => void }) { const { t } = useApp(); return <ErrorState title={text} onRetry={onRetry} retryLabel={t('common.tryAgain')} />; }
const pager = (d: { page: number; limit: number; total: number }) => ({ from: (d.page - 1) * d.limit + 1, to: Math.min(d.page * d.limit, d.total), total: d.total, page: d.page, pages: Math.ceil(d.total / d.limit) });

// ── Follow-ups ──────────────────────────────────────────────────────────────
function Work({ token, manager, onOpen }: { token: string; manager: boolean; onOpen: (id: string) => void }) {
  const tx = useText(); const toast = useToast(); const [when, setWhen] = useState(''); const [who, setWho] = useState('me'); const [page, setPage] = useState(1); const [busy, setBusy] = useState('');
  const ask = useCallback((): Promise<FollowUpPage> => relationsApi.followUps(token, { when, who, page }), [token, when, who, page]); const { data, failed, load } = useAsked(ask);
  async function done(id: string, relationshipId: string) { setBusy(id); try { await relationsApi.child(token, relationshipId, 'follow-ups', id, 'close', { status: 'done' }); toast.success(tx('prel.saved')); load(); } catch (e) { toast.error(relationError(tx, e)); load(); } finally { setBusy(''); } }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div role="group" aria-label={tx('prel.show')} className="flex flex-wrap gap-2"><FilterChip selected={!when} onClick={() => { setWhen(''); setPage(1); }}>{tx('prel.all')}</FilterChip>{WHEN.map(w => <FilterChip key={w} selected={when === w} count={data?.counts[w]} onClick={() => { setWhen(w); setPage(1); }} data-testid={`prel-when-${w}`}>{tx(`prel.work.when.${w}`)}</FilterChip>)}</div>
        {manager && <div role="group" aria-label={tx('prel.work.whose')} className="flex flex-wrap gap-2">{(['me', 'all'] as const).map(w => <FilterChip key={w} selected={who === w} onClick={() => { setWho(w); setPage(1); }} data-testid={`prel-who-${w}`}>{tx(w === 'me' ? 'prel.work.mine' : 'prel.work.everyone')}</FilterChip>)}</div>}
      </div>
      {failed ? <Failed text={failed} onRetry={load} /> : <Card className="p-5">{!data ? <SkeletonTable rows={4} columns={3} /> : !data.followUps.length ? <EmptyState title={tx('prel.work.empty')} body={tx('prel.work.empty.body')} /> : <>
        <ul className="divide-y divide-[var(--color-border-secondary)]">{data.followUps.map((f) => { const name = nameOf(tx, f.relationship); return (
          <li key={f.id} className="flex flex-wrap items-start justify-between gap-3 py-4 text-sm" data-testid="prel-work-row">
            <div className="min-w-0 flex-1 basis-60 space-y-1"><div className="text-base font-semibold [overflow-wrap:anywhere]">{name}</div><div className="flex flex-wrap items-center gap-2"><span>{tx(`prel.kind.${f.kind}`)}</span><Next next={f} />{who === 'all' && <span className="text-[var(--color-fg-tertiary)]">{officerText(tx, { officer: f.assignedTo })}</span>}</div><div className="text-[var(--color-fg-tertiary)]">{placeText(tx, f.relationship)}</div>{f.note && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{f.note}</p>}</div>
            <div className="flex gap-2"><Button type="button" size="sm" variant="secondary" aria-label={tx('prel.openNamed', { name })} onClick={() => onOpen(f.relationship.id)}>{tx('prel.open')}</Button><Button type="button" size="sm" loading={busy === f.id} aria-label={tx('prel.follow.doneNamed', { name })} onClick={() => done(f.id, f.relationship.id)}>{tx('prel.follow.done')}</Button></div>
          </li>); })}</ul>
        <Pager className="mt-4" {...pager(data)} onPage={setPage} /></>}</Card>}
    </div>
  );
}

// ── Inbox ───────────────────────────────────────────────────────────────────
function Review({ gym, token, onOpen, onAdd, onLink, onClose }: { gym: { id: string; name: string }; token: string; onOpen: (id: string) => void; onAdd: (g: InboxGym) => void; onLink: (g: InboxGym) => void; onClose: () => void }) {
  const { t } = useApp(); const tx = useText(); const ask = useCallback((): Promise<{ gym: InboxGym & { milestones: Milestone[] }; matches: FoundRelationship[] }> => relationsApi.inboxGym(token, gym.id), [token, gym.id]); const { data, failed } = useAsked(ask);
  return (
    <Dialog open onClose={onClose} title={data?.gym.name ?? gym.name} description={data ? `${tx(`prel.inbox.is.${data.gym.kind}`)}. ${placeText(tx, data.gym)}` : undefined} size="lg" sheetOnMobile testId="prel-review" focusTitle>
      {failed ? <Alert tone="error">{failed}</Alert> : !data ? <SkeletonTable rows={5} columns={2} /> : <div className="space-y-4">
        {data.matches.length > 0 && <Alert tone="warning"><p className="font-medium">{tx('prel.inbox.matches')}</p><ul>{data.matches.map((m, i) => <li key={m.id ?? i} className="flex flex-wrap items-center gap-2">{nameOf(tx, m)}. {tx('prel.officer.one', { name: m.officer ?? tx('prel.officer.none') })}{m.id && <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.openNamed', { name: nameOf(tx, m) })} onClick={() => onOpen(m.id!)}>{tx('prel.open')}</Button>}</li>)}</ul></Alert>}
        <Milestones items={data.gym.milestones} name={data.gym.name} /></div>}
      <DialogFooter className="flex-wrap"><Button type="button" variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>{data && <><Button type="button" variant="secondary" onClick={() => onLink(data.gym)} data-testid="prel-review-link">{tx('prel.inbox.link')}</Button><Button type="button" onClick={() => onAdd(data.gym)} data-testid="prel-review-add">{tx('prel.inbox.create')}</Button></>}</DialogFooter>
    </Dialog>
  );
}
function Inbox({ token, areas, onReview }: { token: string; areas: Area[]; onReview: (g: InboxGym) => void }) {
  const tx = useText(); const [kind, setKind] = useState<InboxKind | ''>(''); const [q, setQ] = useState(''); const [asked, setAsked] = useState(''); const [place, setPlace] = useState({ adminRegionId: '', adminDistrictId: '', adminWardId: '' }); const [page, setPage] = useState(1);
  useEffect(() => { const w = setTimeout(() => { setAsked(q.trim()); setPage(1); }, 300); return () => clearTimeout(w); }, [q]);
  const ask = useCallback((): Promise<InboxPage> => relationsApi.inbox(token, { kind, q: asked, region: place.adminRegionId, district: place.adminDistrictId, page }), [token, kind, asked, place, page]); const { data, failed, load } = useAsked(ask);
  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.inbox.about')}</p>
      <div className="grid gap-4 sm:grid-cols-3"><ListSearch label={tx('prel.search')} value={q} onChange={setQ} testId="prel-inbox-search" className="max-w-none" /><AreaFields areas={areas} value={place} onChange={p => { setPlace(p); setPage(1); }} wards={false} empty={tx('prel.any')} testId="prel-inbox" /></div>
      <div role="group" aria-label={tx('prel.show')} className="flex flex-wrap gap-2"><FilterChip selected={!kind} onClick={() => { setKind(''); setPage(1); }}>{tx('prel.all')}</FilterChip>{INBOX_KINDS.map(k => <FilterChip key={k} selected={kind === k} count={data?.counts[k]} onClick={() => { setKind(k); setPage(1); }} data-testid={`prel-kind-${k}`}>{tx(`prel.inbox.${k}`)}</FilterChip>)}</div>
      {failed ? <Failed text={failed} onRetry={load} /> : <Card className="p-5">{!data ? <SkeletonTable rows={5} columns={3} /> : !data.gyms.length ? <EmptyState title={tx(asked || kind || place.adminRegionId ? 'prel.list.noMatch' : 'prel.inbox.empty')} /> : <>
        <ul className="divide-y divide-[var(--color-border-secondary)]">{data.gyms.map(g => (
          <li key={g.id} className="flex flex-wrap items-start justify-between gap-3 py-4 text-sm" data-testid="prel-inbox-row">
            <div className="min-w-0 flex-1 basis-60 space-y-1"><div className="text-base font-semibold [overflow-wrap:anywhere]">{g.name}</div><div className="flex flex-wrap gap-1.5"><Badge tone={g.kind === 'open_claim' ? 'info' : 'gray'}>{tx(`prel.inbox.is.${g.kind}`)}</Badge>{['owner_registration', 'existing_partner'].includes(g.kind) && <Badge tone={g.ownerVerified ? 'success' : 'warning'}>{tx(g.ownerVerified ? 'prel.inbox.verified' : 'prel.inbox.notVerified')}</Badge>}</div><div className="text-[var(--color-fg-tertiary)]">{placeText(tx, g)}{g.since && `. ${tx('prel.inbox.since', { date: joinedDate(g.since) ?? '' })}`}</div></div>
            <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.inbox.reviewNamed', { name: g.name })} onClick={() => onReview(g)}>{tx('prel.inbox.review')}</Button>
          </li>))}</ul>
        <Pager className="mt-4" {...pager(data)} onPage={setPage} /></>}</Card>}
    </div>
  );
}

// ── List and board ──────────────────────────────────────────────────────────
function FilterBar({ value, onChange, areas, token, manager, board }: { value: Filters; onChange: (f: Filters) => void; areas: Area[]; token: string; manager: boolean; board: boolean }) {
  const tx = useText(); const [q, setQ] = useState(value.q); const latest = useRef(value); latest.current = value; const [people, setPeople] = useState<{ id: string; name: string | null }[]>([]);
  useEffect(() => { if (q.trim() === latest.current.q) return; const w = setTimeout(() => onChange({ ...latest.current, q: q.trim() }), 300); return () => clearTimeout(w); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (manager) relationsApi.officers(token).then(setPeople).catch(() => setPeople([])); }, [manager, token]);
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch }); const used = Object.entries(value).filter(([k, v]) => v && k !== 'q' && !(board && k === 'stage')).length;
  const pick = (key: keyof Filters, label: string, options: readonly string[], name: (v: string) => string, empty = tx('prel.any')) => <Pick label={tx(label)} value={value[key]} onChange={v => set({ [key]: v })} options={options} name={name} empty={empty} testId={`prel-f-${key}`} />;
  return (
    <div className="space-y-3">
      <ListSearch label={tx('prel.search')} value={q} onChange={setQ} testId="prel-search" className="max-w-md" />
      <details data-testid="prel-filters"><summary className="w-fit cursor-pointer py-3 text-sm font-semibold">{tx('prel.filters')}{used > 0 && ` (${used})`}</summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AreaFields areas={areas} value={{ adminRegionId: value.region, adminDistrictId: value.district, adminWardId: '' }} onChange={p => set({ region: p.adminRegionId, district: p.adminDistrictId })} wards={false} empty={tx('prel.any')} testId="prel-f" />
          {!board && pick('stage', 'prel.field.stage', STAGES, v => tx(`prel.stage.${v}`))}
          {pick('priority', 'prel.field.priority', PRIORITIES, v => tx(`prel.priority.${v}`))}
          {pick('officer', 'prel.field.officer', ['me', 'none', ...people.map(p => p.id)], v => (v === 'me' || v === 'none' ? tx(`prel.officer.${v}`) : people.find(p => p.id === v)?.name ?? tx('prel.officer.unnamed')))}
          {pick('disposition', 'prel.field.status', [...DISPOSITIONS.slice(1), 'all'], v => tx(`prel.status.${v}`), tx('prel.status.open'))}
          {pick('partnerType', 'prel.field.type', PARTNER_TYPES, v => tx(`prel.type.${v}`))}
          {pick('responseStatus', 'prel.field.response', ['none', ...RESPONSES], v => tx(`prel.answer.${v}`))}
        </div>
        {used > 0 && <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={() => onChange({ ...NO_FILTERS, q: value.q })} data-testid="prel-f-clear">{tx('prel.filters.clear')}</Button>}
      </details>
    </div>
  );
}
function List({ token, filters, page, onPage, onOpen }: { token: string; filters: Filters; page: number; onPage: (p: number) => void; onOpen: (id: string) => void }) {
  const { t } = useApp(); const tx = useText(); const ask = useCallback((): Promise<Page<'relationships', Row>> => relationsApi.list(token, filters, page), [token, filters, page]); const { data, failed, load } = useAsked(ask);
  const open = (r: Row) => <Button type="button" size="sm" variant="secondary" aria-label={tx('prel.openNamed', { name: nameOf(tx, r) })} onClick={() => onOpen(r.id)}>{tx('prel.open')}</Button>;
  if (failed) return <Failed text={failed} onRetry={load} />;
  return (
    <Card className="p-5">{!data ? <SkeletonTable rows={6} columns={5} /> : !data.relationships.length ? (Object.values(filters).some(Boolean) ? <EmptyState title={tx('prel.list.noMatch')} /> : <EmptyState title={tx('prel.list.empty')} body={tx('prel.list.empty.body')} />) : <>
      <div className="hidden md:block"><Table aria-label={tx('prel.title')}><THead><Tr><Th>{tx('prel.field.name')}</Th><Th>{tx('prel.field.stage')}</Th><Th>{tx('prel.field.officer')}</Th><Th>{tx('prel.field.next')}</Th><Th><span className="sr-only">{t('common.actions')}</span></Th></Tr></THead>
        <TBody>{data.relationships.map(r => <Tr key={r.id} data-testid="prel-row"><Td><div className="font-semibold [overflow-wrap:anywhere]">{nameOf(tx, r)}</div><div className="text-sm text-[var(--color-fg-tertiary)]">{tx(`prel.type.${r.partnerType}`)}. {placeText(tx, r)}</div>{r.branches > 0 && <div className="text-sm text-[var(--color-fg-tertiary)]">{conversionText(tx, r.conversion)}</div>}</Td><Td><StatusBadges r={r} /></Td><Td>{officerText(tx, r)}</Td><Td><Next next={r.nextFollowUp} /></Td><Td>{open(r)}</Td></Tr>)}</TBody></Table></div>
      <ul className="divide-y divide-[var(--color-border-secondary)] md:hidden">{data.relationships.map(r => <li key={r.id} className="space-y-1.5 py-4 text-sm" data-testid="prel-card"><div className="text-base font-semibold [overflow-wrap:anywhere]">{nameOf(tx, r)}</div><StatusBadges r={r} /><div className="text-[var(--color-fg-tertiary)]">{tx(`prel.type.${r.partnerType}`)}. {placeText(tx, r)}</div><div>{tx('prel.officer.one', { name: officerText(tx, r) })}</div><div className="flex flex-wrap items-center justify-between gap-2"><Next next={r.nextFollowUp} />{open(r)}</div></li>)}</ul>
      <Pager className="mt-4" {...pager(data)} onPage={onPage} testId="prel-pager" /></>}</Card>
  );
}
function Board({ token, filters, onOpen, onMore }: { token: string; filters: Filters; onOpen: (id: string) => void; onMore: (s: Stage) => void }) {
  const tx = useText(); const ask = useCallback(() => relationsApi.board(token, { ...filters, stage: '' }), [token, filters]); const { data, failed, load } = useAsked(ask);
  if (failed) return <Failed text={failed} onRetry={load} />; if (!data) return <SkeletonTable rows={5} columns={4} />;
  return (
    <div className="overflow-x-auto pb-3" role="region" aria-label={tx('prel.view.board')} tabIndex={0} data-testid="prel-board">
      <div className="flex w-max items-start gap-4">{data.columns.map(c => (
        <section key={c.stage} aria-label={tx('prel.board.column', { stage: tx(`prel.stage.${c.stage}`), n: c.total })} className="w-64 rounded-[var(--radius-xl)] bg-[var(--color-bg-tertiary)] p-3" data-testid={`prel-col-${c.stage}`}>
          <h2 className="mb-3 flex items-center justify-between text-sm font-semibold"><span>{tx(`prel.stage.${c.stage}`)}</span><span className="tabular-nums">{c.total}</span></h2>
          <ul className="space-y-3">{c.relationships.map(r => (
            <li key={r.id}><button type="button" onClick={() => onOpen(r.id)} className="w-full space-y-1.5 rounded-[var(--radius-lg)] bg-[var(--color-bg-primary)] p-3 text-left text-sm shadow-[var(--shadow-xs)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-forest)]" data-testid="prel-board-card">
              <span className="block font-semibold [overflow-wrap:anywhere]">{nameOf(tx, r)}</span><span className="block text-[var(--color-fg-tertiary)]">{placeText(tx, r)}</span><StatusBadges r={r} stage={false} /><span className="block">{officerText(tx, r)}</span><span className="block"><Next next={r.nextFollowUp} /></span>{r.conversion.state === 'partial' && <span className="block">{conversionText(tx, r.conversion)}</span>}
            </button></li>))}
            {!c.total && <li className="text-sm text-[var(--color-fg-tertiary)]">{tx('prel.board.empty')}</li>}</ul>
          {c.total > c.relationships.length && <Button type="button" size="sm" variant="secondary" className="mt-3 w-full" onClick={() => onMore(c.stage)}>{tx('prel.board.more', { n: c.total - c.relationships.length })}</Button>}
        </section>))}</div>
    </div>
  );
}

// ── The page ────────────────────────────────────────────────────────────────
export function PartnerRelationships() {
  const { token, hasPermission } = useApp(); const tx = useText(); const toast = useToast(); const manager = hasPermission('partner_relations_manage');
  // ?view= and ?id=: a query, not a path, because the portal is a static export.
  const [at, setAt] = useState<{ view: View; id: string | null } | null>(null); const [filters, setFilters] = useState<Filters>(NO_FILTERS); const [page, setPage] = useState(1);
  const [review, setReview] = useState<{ id: string; name: string } | null>(null); const [add, setAdd] = useState<{ gym?: InboxGym } | null>(null); const [linkTo, setLinkTo] = useState<InboxGym | null>(null);
  useEffect(() => { const sync = () => { const q = new URLSearchParams(window.location.search); const v = q.get('view') as View; setAt({ view: VIEWS.includes(v) ? v : 'work', id: q.get('id') }); }; sync(); window.addEventListener('popstate', sync); return () => window.removeEventListener('popstate', sync); }, []);
  const go = (view: View, id: string | null = null) => { window.history.pushState(null, '', `${window.location.pathname}?view=${view}${id ? `&id=${encodeURIComponent(id)}` : ''}`); setAt({ view, id }); setReview(null); setAdd(null); setLinkTo(null); window.scrollTo(0, 0); };
  const ask = useCallback((): Promise<Area[]> => relationsApi.areas(token!), [token]); const { data: areas, failed, off, load } = useAsked(token ? ask : null);

  if (off) return <EmptyState title={tx('prel.off.title')} body={tx('prel.off.body')} pageHeading />;
  if (failed && !areas) return <Failed text={failed} onRetry={load} />;
  if (!token || !at || !areas) return <SkeletonTable rows={6} columns={4} />;
  const open = (id: string) => go(at.view, id); const saved = (r: Relationship, done: string) => { toast.success(done); open(r.id); };
  if (at.id) return <RelationshipDetail key={at.id} id={at.id} areas={areas} onBack={() => go(at.view)} />;
  return (
    <div className="space-y-5">
      <PageHeader title={tx('prel.title')} description={tx('prel.subtitle')} actions={<Button type="button" onClick={() => setAdd({})} data-testid="prel-do-add">{tx('prel.add')}</Button>} />
      <Tabs idBase="prel" label={tx('prel.views')} value={at.view} onChange={v => go(v)} items={VIEWS.map(key => ({ key, label: tx(`prel.view.${key}`) }))} />
      <div role="tabpanel" id={`prel-panel-${at.view}`} aria-labelledby={`prel-tab-${at.view}`} className="space-y-5">
        {(at.view === 'list' || at.view === 'board') && <FilterBar value={filters} onChange={f => { setFilters(f); setPage(1); }} areas={areas} token={token} manager={manager} board={at.view === 'board'} />}
        {at.view === 'work' && <Work token={token} manager={manager} onOpen={open} />}
        {at.view === 'inbox' && <Inbox token={token} areas={areas} onReview={setReview} />}
        {at.view === 'list' && <List token={token} filters={filters} page={page} onPage={setPage} onOpen={open} />}
        {at.view === 'board' && <Board token={token} filters={filters} onOpen={open} onMore={(stage) => { setFilters({ ...filters, stage }); setPage(1); go('list'); }} />}
      </div>
      {review && <Review gym={review} token={token} onOpen={open} onAdd={(gym) => { setReview(null); setAdd({ gym }); }} onLink={(gym) => { setReview(null); setLinkTo(gym); }} onClose={() => setReview(null)} />}
      {add && <AddDialog key={add.gym?.id ?? 'new'} gym={add.gym} areas={areas} token={token} onSaved={r => saved(r, tx('prel.add.done'))} onOpen={open} onUseGym={(id) => { setAdd(null); setReview({ id, name: '' }); }} onClose={() => setAdd(null)} />}
      {linkTo && <LinkToDialog gym={linkTo} token={token} onSaved={r => open(r.id)} onClose={() => setLinkTo(null)} />}
    </div>
  );
}
