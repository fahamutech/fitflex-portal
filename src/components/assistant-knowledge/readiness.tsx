'use client';
// Flexi · AI Assistant Management (AI-2C): readiness and gaps. Planning data from the approved FAQ inventory, kept
// apart from knowledge articles. Totals are computed by the server from that list; none is typed in here.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Badge, EmptyState, ErrorState, Field, MetricCard, Select, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { knowledgeApi, PlanItem, Readiness as ReadinessData } from '@/lib/assistant-knowledge';
import { errorText, muted, Query, sectionTitle, StateBadge, useAk } from './common';

export function Readiness({ q, onOpenArticle }: { q: Query; onOpenArticle: (id: string) => void }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [data, setData] = useState<ReadinessData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await knowledgeApi.readiness(ak.token)); } catch (e) { setError(errorText(ak, e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => { void load(); }, [load]);
  const [readiness, owner, category, decision, stage] = [q.get('readiness'), q.get('owner'), q.get('category'), q.get('decision'), q.get('stage')];
  // Where one planned question stands. "Awaiting a business decision" (nothing may be written yet) is kept apart from
  // "awaiting review" (written, with a reviewer).
  const stageOf = (i: PlanItem) => (i.planningState === 'blocked' ? 'awaiting_decision' : i.planningState === 'awaiting_drafting' ? 'ready_to_draft'
    : i.article?.inForce ? 'published' : i.article?.state === 'pending_review' ? 'awaiting_review' : i.article?.state === 'approved' ? 'approved' : 'drafted');
  const rows = useMemo(() => (data?.items ?? []).filter(i => (!readiness || i.readiness === readiness) && (!owner || i.businessOwner === owner) && (!category || i.categoryKey === category)
    && (!decision || i.decisionId === decision) && (!stage || stageOf(i) === stage)), [data, readiness, owner, category, decision, stage]);
  if (error) return <ErrorState title={k('ak.error.title')} message={error} onRetry={load} retryLabel={k('ak.retry')} />;
  if (!data) return <SkeletonTable rows={8} columns={5} />;
  const t = data.totals;
  const tile = (id: string, label: string, value: number) => <div data-testid={`ak-rd-${id}`} data-value={value}><MetricCard wrapLabel label={label} value={value} /></div>;
  const tally = (title: string, counts: Record<string, number>, name: (key: string) => string, id: string) => (
    <section className="space-y-2">
      <h3 className={sectionTitle}>{title}</h3>
      <Table aria-label={title} data-testid={`ak-rd-${id}`}>
        <THead><Tr><Th>{title}</Th><Th>{k('ak.col.count')}</Th></Tr></THead>
        <TBody>{Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([key, n]) => <Tr key={key}><Td>{name(key)}</Td><Td>{n}</Td></Tr>)}</TBody>
      </Table>
    </section>
  );
  const categoryName = (key: string) => `${key} ${data.items.find(i => i.categoryKey === key)?.categoryName ?? ''}`;
  const filter = (name: string, label: string, options: [string, string][]) => (
    <Field label={label}><Select value={q.get(name)} onChange={e => q.set({ [name]: e.target.value || null })} data-testid={`ak-rd-filter-${name}`}><option value="">{k('ak.lib.f.all')}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</Select></Field>
  );
  return (
    <div className="space-y-6" data-testid="ak-readiness">
      <Alert tone="info"><span data-testid="ak-rd-planning">{k('ak.rd.planning')}</span></Alert>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tile('planned', k('ak.rd.planned'), t.planned)}{tile('drafted', k('ak.rd.drafted'), t.drafted)}{tile('ready', k('ak.rd.awaitingDrafting'), t.awaitingDrafting)}{tile('blocked', k('ak.rd.blocked'), t.blocked)}
        {tile('returned', k('ak.rd.returned'), t.returnedToBlocked)}{tile('missing-decision', k('ak.rd.missingDecision'), t.missingDecision)}
        {tile('missing-source', k('ak.rd.missingSource'), t.missingSource)}{tile('in-force', k('ak.rd.inForce'), t.inForce)}{tile('needs-sw', k('ak.rd.needsSw'), t.needsKiswahili)}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {tally(k('ak.rd.byOwner'), data.byOwner, key => key, 'by-owner')}
        {tally(k('ak.rd.bySensitivity'), data.bySensitivity, key => key.replace(/[-_]/g, ' '), 'by-sensitivity')}
        {tally(k('ak.rd.byCategory'), data.byCategory, categoryName, 'by-category')}
      </div>
      <p className={muted}>{k('ak.rd.owner.hint')}</p>
      {(data.decisions ?? []).length > 0 && (
        <section className="space-y-2">
          <h3 className={sectionTitle}>{k('ak.rd.dec.title')}</h3>
          <p className={muted}>{k('ak.rd.dec.sub')}</p>
          <Table aria-label={k('ak.rd.dec.title')} data-testid="ak-rd-decisions">
            <THead><Tr><Th>{k('ak.rd.dec.id')}</Th><Th>{k('ak.rd.dec.question')}</Th><Th>{k('ak.rd.dec.owners')}</Th><Th>{k('ak.rd.dec.blocked')}</Th><Th>{k('ak.rd.dec.drafted')}</Th></Tr></THead>
            <TBody>{(data.decisions ?? []).map(d => (
              <Tr key={d.id} data-testid="ak-rd-decision" data-decision={d.id} data-blocked={d.blocked}>
                <Td><button type="button" className="whitespace-nowrap text-left font-medium text-[var(--color-brand-700)] underline-offset-4 hover:underline" data-testid={`ak-rd-decision-open-${d.id}`} onClick={() => q.set({ decision: d.id, readiness: null, stage: null })}>{d.id}</button><span className="block text-xs text-[var(--color-fg-tertiary)]">{k('ak.rd.dec.wave')} {d.wave}</span></Td>
                <Td className="min-w-[16rem]">{d.question}</Td>
                <Td>{d.owners.join(', ')}</Td>
                <Td>{d.blocked}{d.blocked > 1 && <span className="ml-2"><Badge tone="warning">{k('ak.rd.dec.many')}</Badge></span>}</Td>
                <Td>{d.drafted}</Td>
              </Tr>
            ))}</TBody>
          </Table>
        </section>
      )}
      <section className="space-y-3">
        <h3 className={sectionTitle}>{k('ak.rd.table')}</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {filter('decision', k('ak.rd.f.decision'), (data.decisions ?? []).slice().sort((a, b) => (a.id < b.id ? -1 : 1)).map(d => [d.id, `${d.id} (${d.blocked})`]))}
          {filter('stage', k('ak.rd.f.stage'), ['awaiting_decision', 'ready_to_draft', 'drafted', 'awaiting_review', 'approved', 'published'].map(v => [v, kx('ak.rd.stage.', v)]))}
          {filter('readiness', k('ak.rd.f.readiness'), [['ready_to_draft', k('ak.rd.s.ready_to_draft')], ['blocked', k('ak.rd.s.blocked')]])}
          {filter('owner', k('ak.rd.f.owner'), Object.keys(data.byOwner).sort().map(o => [o, o]))}
          {filter('category', k('ak.rd.f.category'), Object.keys(data.byCategory).sort().map(c => [c, categoryName(c)]))}
        </div>
        <p className={muted} role="status" data-testid="ak-rd-count" data-value={rows.length}>{rows.length} {k('ak.rd.count')}</p>
        {rows.length === 0 ? <EmptyState title={k('ak.rd.none')} /> : (
          <Table aria-label={k('ak.rd.table')} data-testid="ak-rd-table">
            <THead><Tr><Th>#</Th><Th>{k('ak.rd.col.question')}</Th><Th>{k('ak.rd.col.readiness')}</Th><Th>{k('ak.rd.col.missing')}</Th><Th>{k('ak.rd.col.source')}</Th><Th>{k('ak.rd.col.owner')}</Th><Th>{k('ak.rd.col.sensitivity')}</Th><Th>{k('ak.rd.col.article')}</Th></Tr></THead>
            <TBody>{rows.map(i => (
              <Tr key={i.articleKey} data-testid="ak-rd-row" data-readiness={i.readiness} data-planning-state={i.planningState}>
                <Td>{i.number}</Td>
                <Td className="min-w-[16rem]">{i.question}<span className="block text-xs text-[var(--color-fg-tertiary)]"><code>{i.articleKey}</code> · {i.categoryKey} {i.categoryName}</span></Td>
                <Td data-stage={stageOf(i)}><Badge tone={i.planningState === 'blocked' ? 'warning' : i.planningState === 'drafted' ? 'gray' : 'success'}>{kx('ak.rd.stage.', stageOf(i))}</Badge></Td>
                <Td className="max-w-[16rem]">{i.decisionId && <span className="mb-1 block"><Badge tone="gray">{i.decisionId}</Badge></span>}{i.missingDecision ?? ''}
                  {(i.statusHistory ?? []).map(h => <span key={h.date + h.to} className="mt-1 block text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-rd-history">{k('ak.rd.history')} {h.date}{h.decision ? ` (${h.decision})` : ''}.</span>)}</Td>
                <Td className="max-w-[16rem] text-xs">{i.sourceRef}</Td>
                <Td>{i.businessOwner}</Td>
                <Td className="capitalize">{i.sensitivity.replace(/[-_]/g, ' ')}</Td>
                <Td>{i.article ? <button type="button" className="text-left text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => onOpenArticle(i.article!.id)}><StateBadge state={i.article.state} /></button> : <span className="text-[var(--color-fg-tertiary)]">{k('ak.rd.notWritten')}</span>}</Td>
              </Tr>
            ))}</TBody>
          </Table>
        )}
      </section>
    </div>
  );
}
