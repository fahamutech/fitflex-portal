'use client';
// Flexi · AI Assistant Management (AI-3B.1): three staff panels.
//  · TranslationDashboard: six figures that must not be mixed (history, drafts, awaiting review, approved by a person,
//    what a customer could be shown, synthetic demonstrations), counted by the server at the moment of asking.
//  · KiswahiliEngineeringReview: mechanical checks on the Kiswahili drafts. Not a native review; approves nothing.
//  · ModelConnector: what is configured, why it is shut, and the six-way comparison on a FROZEN synthetic question.
//    A typed question is never accepted here, and in AI-3B.1 nothing is sent to any provider.
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, CardContent, Field, Input, Select, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { KiswahiliReview, knowledgeApi, ModelComparison, ModelQuestions, ModelStatus, Perm, TranslationDashboard as Dashboard } from '@/lib/assistant-knowledge';
import { errorText, has, muted, sectionTitle, useAk } from './common';

const figure = 'rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-4';
function Figures({ id, title, note, rows }: { id: string; title: string; note: string; rows: Array<[string, number | string, string?]> }) {
  return (
    <section className={figure} data-testid={`ak-td-${id}`} aria-label={title}>
      <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{title}</h4>
      <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{note}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value, key]) => <div key={label} className="flex items-baseline justify-between gap-2 border-b border-[var(--color-border-secondary)] pb-1"><dt className="text-[var(--color-fg-secondary)]">{label}</dt><dd className="font-semibold tabular-nums text-[var(--color-fg-primary)]" data-testid={key ? `ak-td-${id}-${key}` : undefined}>{value}</dd></div>)}
      </dl>
    </section>
  );
}

export function TranslationDashboard() {
  const ak = useAk();
  const { k, kx } = ak;
  const [d, setD] = useState<Dashboard | null>(null);
  useEffect(() => { let on = true; knowledgeApi.translationDashboard(ak.token).then(v => { if (on) setD(v); }).catch(() => undefined); return () => { on = false; }; }, [ak.token]);
  if (!d) return null;
  const h = d.historicalInventory; const c = d.currentDraftCoverage; const w = d.awaitingNativeReview; const p = d.publishedCustomerWording; const s = d.syntheticDemonstrations;
  return (
    <Card data-testid="ak-td"><CardContent className="space-y-4">
      <div><h3 className={sectionTitle}>{k('ak.td.title')}</h3><p className={muted}>{k('ak.td.sub')} {ak.when(d.countedAt)}</p></div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        <Figures id="history" title={k('ak.td.history')} note={k('ak.td.history.note')} rows={[[k('ak.td.entries'), h.entries, 'entries'], [k('ak.td.p1'), h.p1, 'p1'], [k('ak.td.p2'), h.p2, 'p2'], [k('ak.td.h.missing'), h.originallyMissing, 'missing'], [k('ak.td.h.existing'), h.previouslyExistingDrafts, 'existing'], [k('ak.td.h.withAi'), h.existingDraftsWithAiAlternative, 'with-ai'], [k('ak.td.h.unchanged'), h.existingDraftsPreservedUnchanged, 'unchanged'], [k('ak.td.h.added'), d.addedInAi3b.entries, 'added']]} />
        <Figures id="drafts" title={k('ak.td.drafts')} note={k('ak.td.drafts.note')} rows={[[k('ak.td.entries'), c.entries, 'entries'], [k('ak.td.d.withText'), c.withAnyKiswahiliText, 'with-text'], [k('ak.td.d.ai'), c.aiGeneratedDraft, 'ai'], [k('ak.td.d.human'), c.humanEditedDraft, 'human'], [k('ak.td.d.missing'), c.missing, 'missing'], [k('ak.td.d.changes'), c.changesRequested, 'changes']]} />
        <Figures id="waiting" title={k('ak.td.waiting')} note={k('ak.td.waiting.note')} rows={[[k('ak.td.w.submitted'), w.submittedByAPerson, 'submitted'], [k('ak.td.w.never'), w.existingDraftsNeverReviewed, 'never'], [k('ak.td.w.ai'), w.aiDraftsNoPersonHasRead, 'ai']]} />
        <Figures id="approved" title={k('ak.td.approved')} note={k('ak.td.approved.note')} rows={[[k('ak.td.a.total'), d.humanApproved.entries, 'total'], ...d.humanApproved.byCategory.map(x => [kx('ak.td.cat.', x.key, x.name), x.nativeApproved, `cat-${x.key}`] as [string, number, string])]} />
        <Figures id="published" title={k('ak.td.published')} note={k('ak.td.published.note')} rows={[[k('ak.td.p.articles'), p.realArticles, 'articles'], [k('ak.td.p.inForce'), p.realArticlesInForce, 'in-force'], [k('ak.td.p.sw'), p.realArticlesWithApprovedKiswahili, 'sw'], [k('ak.td.p.live'), p.customerAssistantLive ? k('ak.td.yes') : k('ak.td.no'), 'live']]} />
        <Figures id="synthetic" title={k('ak.td.synthetic')} note={k('ak.td.synthetic.note')} rows={[[k('ak.td.p.articles'), s.articles, 'articles'], [k('ak.td.p.inForce'), s.inForce, 'in-force'], [k('ak.td.p.sw'), s.withApprovedKiswahili, 'sw']]} />
      </div>
      <div>
        <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.td.separate')}</h4><p className={muted}>{k('ak.td.separate.note')}</p>
        <Table aria-label={k('ak.td.separate')} className="mt-2" data-testid="ak-td-categories">
          <THead><Tr><Th>{k('ak.td.col.category')}</Th><Th>{k('ak.td.col.entries')}</Th><Th>{k('ak.td.col.unreviewed')}</Th><Th>{k('ak.td.col.approved')}</Th><Th>{k('ak.td.col.inUse')}</Th></Tr></THead>
          <TBody>
            {c.byCategory.map(x => <Tr key={x.key} data-testid="ak-td-cat" data-key={x.key}><Th scope="row">{kx('ak.td.cat.', x.key, x.name)}</Th><Td>{x.entries}</Td><Td>{x.aiGeneratedDraft + x.existingDraftNeverReviewed + x.humanEditedDraft + x.submittedForNativeReview + x.changesRequested}</Td><Td>{x.nativeApproved}</Td><Td>{x.published}</Td></Tr>)}
            {d.languageExpressions.byCategory.map(x => <Tr key={x.key} data-testid="ak-td-cat" data-key={x.key}><Th scope="row">{kx('ak.td.cat.', x.key, x.name)}</Th><Td>{x.proposed}</Td><Td>{x.proposed - x.proposedInUse}</Td><Td>{x.approvedByTwoPeople}</Td><Td>{x.proposedInUse}</Td></Tr>)}
          </TBody>
        </Table>
        <p className={`mt-2 ${muted}`} data-testid="ak-td-expressions">{d.languageExpressions.total} {k('ak.td.expressions')}</p>
      </div>
    </CardContent></Card>
  );
}

const CHECKS = ['length', 'glossary', 'english_screen_label', 'placeholders', 'ruled_out_term'];
export function KiswahiliEngineeringReview() {
  const ak = useAk();
  const { k, kx } = ak;
  const [check, setCheck] = useState('');
  const [data, setData] = useState<KiswahiliReview | null>(null);
  useEffect(() => { let on = true; knowledgeApi.kiswahiliReview(ak.token, check ? { check } : {}).then(v => { if (on) setData(v); }).catch(() => undefined); return () => { on = false; }; }, [ak.token, check]);
  if (!data) return null;
  return (
    <Card data-testid="ak-kr"><CardContent className="space-y-3">
      <div><h3 className={sectionTitle}>{k('ak.kr.title')}</h3><p className={muted}>{k('ak.kr.sub')}</p></div>
      <p className="text-sm text-[var(--color-fg-secondary)]" data-testid="ak-kr-summary" data-changed={data.existingHumanDraftsChanged} data-approved={data.automaticallyApproved}>
        {data.reviewed.entries} {k('ak.kr.reviewed')} · {data.total} {k('ak.kr.found')} · {data.revisedAlternatives} {k('ak.kr.alternatives')} · {k('ak.kr.changed')}: {data.existingHumanDraftsChanged} · {k('ak.kr.autoApproved')}: {data.automaticallyApproved}</p>
      <Field label={k('ak.kr.check')}><Select value={check} onChange={e => setCheck(e.target.value)} data-testid="ak-kr-check"><option value="">{k('ak.kr.check.all')}</option>{CHECKS.map(x => <option key={x} value={x}>{kx('ak.kr.c.', x, x)} ({data.byCheck[x] ?? 0})</option>)}</Select></Field>
      <details data-testid="ak-kr-list"><summary className="min-h-11 cursor-pointer text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.kr.show')} ({data.findings.length})</summary>
        <ul className="mt-2 space-y-3">
          {data.findings.map(f => (
            <li key={f.key} className="rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="ak-kr-finding" data-key={f.key}>
              <p className="break-all text-xs font-medium text-[var(--color-fg-tertiary)]">{f.key}</p>
              <p className="mt-1 text-[var(--color-fg-secondary)]">{f.english}</p>
              <p className="mt-1 text-[var(--color-fg-primary)]" lang="sw">{f.kiswahili}</p>
              <ul className="mt-2 flex flex-wrap gap-2">{f.checks.map(x => <li key={x.check}><Badge tone="warning">{kx('ak.kr.c.', x.check, x.check)}</Badge> <span className="text-xs text-[var(--color-fg-tertiary)]">{x.note}</span></li>)}</ul>
              {f.revisedAlternative && <p className="mt-2 rounded-[var(--radius-md)] bg-[var(--color-accent-100)] px-2 py-1 text-xs text-[var(--color-accent-700)]" data-testid="ak-kr-alt"><strong>{k('ak.kr.alt')}</strong> <span lang="sw">{f.revisedAlternative.text}</span></p>}
            </li>
          ))}
        </ul>
      </details>
    </CardContent></Card>
  );
}

/** Anyone with a knowledge permission may stop; only a publisher may lift it. Held in the database, so it works at once. */
function EmergencyStopControl({ stop, mayLift, onChanged }: { stop: ModelStatus['emergencyStop']; mayLift: boolean; onChanged: () => void }) {
  const ak = useAk();
  const { k } = ak;
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const act = async () => {
    setError(null);
    if (reason.trim().length < 3) { setError(k('ak.es.need')); return; }
    setBusy(true);
    try { await knowledgeApi.emergencyStop(ak.token, { stopped: !stop.stopped, reason: reason.trim() }); setReason(''); onChanged(); } catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  return (
    <Card data-testid="ak-es" data-stopped={stop.stopped ? 'yes' : 'no'}><CardContent className="space-y-3">
      <div><h3 className={sectionTitle}>{k('ak.es.title')} <Badge tone={stop.stopped ? 'danger' : 'gray'}>{stop.stopped ? k('ak.es.on') : k('ak.es.off')}</Badge></h3><p className={muted}>{k('ak.es.sub')}</p></div>
      {stop.stopped && stop.reason && <p className="text-sm text-[var(--color-fg-secondary)]" data-testid="ak-es-reason">{k('ak.es.reason')}: {stop.reason}{stop.at ? ` · ${ak.when(stop.at)}` : ''}</p>}
      {stop.stopped && !mayLift ? <p className={muted} data-testid="ak-es-who">{k('ak.es.who')}</p> : (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate onSubmit={e => { e.preventDefault(); void act(); }}>
          <div className="flex-1"><Field label={k('ak.es.why')} error={error ?? undefined}><Input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} data-testid="ak-es-why" /></Field></div>
          <Button type="submit" loading={busy} data-testid="ak-es-act">{stop.stopped ? k('ak.es.lift') : k('ak.es.stop')}</Button>
        </form>
      )}
    </CardContent></Card>
  );
}

export function ModelConnector({ permissions }: { permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx } = ak;
  const mayRun = has(permissions, 'knowledge_author', 'knowledge_review', 'knowledge_publish');
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const [list, setList] = useState<ModelQuestions | null>(null);
  const [language, setLanguage] = useState('');
  const [find, setFind] = useState('');
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ModelComparison | null>(null);
  const loadStatus = useCallback(() => { let on = true; knowledgeApi.modelStatus(ak.token).then(v => { if (on) setStatus(v); }).catch(e => { if (on) setError(errorText(ak, e)); }); return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token]);
  useEffect(() => loadStatus(), [loadStatus]);
  useEffect(() => { let on = true; knowledgeApi.modelQuestions(ak.token, { ...(language ? { language } : {}), ...(find.trim() ? { q: find.trim() } : {}) }).then(v => { if (on) { setList(v); setId(cur => (v.questions.some(q => q.id === cur) ? cur : v.questions[0]?.id ?? '')); } }).catch(() => undefined); return () => { on = false; }; }, [ak.token, language, find]);
  const run = async () => {
    setError(null);
    if (!id) { setError(k('ak.mc.need')); return; }
    setBusy(true);
    try { setResult(await knowledgeApi.modelCompare(ak.token, id)); } catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  if (!status) return error ? <p className="text-sm text-[var(--color-error-700)]" role="alert">{error}</p> : null;
  const cfg = status.configuration;
  return (
    <div className="space-y-4" data-testid="ak-mc" data-open={status.open ? 'yes' : 'no'}>
      <div className="rounded-[var(--radius-md)] bg-[var(--color-accent-100)] px-3 py-2 text-sm font-semibold text-[var(--color-accent-700)]" data-testid="ak-mc-banner">
        {status.open ? k('ak.mc.open') : k('ak.mc.shut')} <span className="font-medium" data-testid="ak-mc-reason">{status.closedBecause ? `${k('ak.mc.because')} ${kx('ak.mc.gate.', status.closedBecause, status.closedBecause)}` : ''}</span>
        <span className="mt-1 block text-xs font-medium">{k('ak.mc.statement')}</span>
      </div>
      <EmergencyStopControl stop={status.emergencyStop} mayLift={has(permissions, 'knowledge_publish')} onChanged={loadStatus} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card><CardContent className="space-y-2">
          <h3 className={sectionTitle}>{k('ak.mc.gates')}</h3><p className={muted}>{k('ak.mc.gates.sub')}</p>
          <ol className="space-y-1 text-sm" data-testid="ak-mc-gates">
            {status.gates.map(g => <li key={g.code} className="flex flex-wrap items-baseline gap-2" data-testid="ak-mc-gate" data-code={g.code} data-state={g.state}><Badge tone={g.state === 'set' ? 'success' : g.state === 'stops_here' ? 'warning' : 'gray'}>{kx('ak.mc.state.', g.state, g.state)}</Badge><span className="text-[var(--color-fg-primary)]">{kx('ak.mc.gate.', g.code, g.what)}</span><code className="break-all text-xs text-[var(--color-fg-tertiary)]">{g.setting}</code></li>)}
          </ol>
        </CardContent></Card>
        <Card><CardContent className="space-y-3">
          <h3 className={sectionTitle}>{k('ak.mc.config')}</h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm" data-testid="ak-mc-config">
            {([[k('ak.mc.cfg.provider'), cfg.provider ?? k('ak.none')], [k('ak.mc.cfg.environment'), cfg.environment ?? k('ak.none')], [k('ak.mc.cfg.timeout'), `${cfg.timeoutMs} ms`], [k('ak.mc.cfg.retries'), cfg.maxRetries], [k('ak.mc.cfg.rate'), cfg.ratePerMinute], [k('ak.mc.cfg.input'), cfg.maxInputTokens], [k('ak.mc.cfg.output'), cfg.maxOutputTokens], [k('ak.mc.cfg.limit'), cfg.trialRequestLimit], [k('ak.mc.cfg.cap'), `USD ${cfg.spendCapUsd}`], [k('ak.mc.cfg.kill'), cfg.killSwitch || status.emergencyStop.stopped ? k('ak.td.yes') : k('ak.td.no')], [k('ak.mc.cfg.credential'), cfg.credentialPresent ? k('ak.mc.cfg.present') : k('ak.mc.cfg.absent')]] as Array<[string, string | number]>).map(([label, value]) => <div key={label} className="flex items-baseline justify-between gap-2 border-b border-[var(--color-border-secondary)] pb-1"><dt className="text-[var(--color-fg-secondary)]">{label}</dt><dd className="break-all text-right font-medium text-[var(--color-fg-primary)]">{value}</dd></div>)}
          </dl>
          <Table aria-label={k('ak.mc.providers')} data-testid="ak-mc-providers"><THead><Tr><Th>{k('ak.mc.providers')}</Th><Th>{k('ak.mc.model')}</Th><Th>{k('ak.mc.price')}</Th><Th>{k('ak.mc.connected')}</Th></Tr></THead>
            <TBody>{status.providers.map(p => <Tr key={p.key} data-testid="ak-mc-provider" data-key={p.key}><Th scope="row">{p.name}</Th><Td className="whitespace-nowrap">{cfg.models[p.key] ?? p.defaultModel}</Td><Td>{p.pricePerMillionTokensUsd.input} / {p.pricePerMillionTokensUsd.output}<span className="block text-xs text-[var(--color-fg-tertiary)]">{k('ak.mc.price.read')} {p.priceReadOn}</span></Td><Td data-testid="ak-mc-connected">{p.connected ? k('ak.td.yes') : k('ak.td.no')}</Td></Tr>)}</TBody></Table>
          <p className={muted} data-testid="ak-mc-usage" data-requests={status.usage.requests ?? ''} data-spent={status.usage.spentUsd ?? ''}>{k('ak.mc.usage')}: {status.usage.unavailable ? k('ak.mc.usage.unavailable') : `${status.usage.requests} · USD ${status.usage.spentUsd}`}</p>
          <p className={`${muted} break-all`} data-testid="ak-mc-payload" data-approved={status.payload.approved ? 'yes' : 'no'}>{k('ak.mc.payload')}: {status.payload.collection} v{status.payload.version} · sha256 {status.payload.sha256.slice(0, 16)}… · {status.payload.approved ? k('ak.mc.payload.approved') : k('ak.mc.payload.notApproved')}</p>
        </CardContent></Card>
      </div>
      <Card><CardContent className="space-y-3">
        <h3 className={sectionTitle}>{k('ak.mc.lab')}</h3><p className={muted}>{k('ak.mc.lab.sub')}</p>
        {!mayRun ? <p className={muted} data-testid="ak-mc-needs">{k('ak.cp.needsPermission')}</p> : (
          <form className="grid grid-cols-1 gap-3 md:grid-cols-4" onSubmit={e => { e.preventDefault(); void run(); }} noValidate>
            <Field label={k('ak.cp.language')}><Select value={language} onChange={e => setLanguage(e.target.value)} data-testid="ak-mc-language"><option value="">{k('ak.kr.check.all')}</option><option value="en">{k('ak.lang.en')}</option><option value="sw">{k('ak.lang.sw')}</option><option value="mixed">{k('ak.mc.mixed')}</option></Select></Field>
            <Field label={k('ak.mc.find')}><Input value={find} maxLength={80} onChange={e => setFind(e.target.value)} data-testid="ak-mc-find" /></Field>
            <div className="md:col-span-2"><Field label={`${k('ak.mc.question')} (${list?.questions.length ?? 0} / ${list?.total ?? 0})`} error={error ?? undefined}><Select value={id} onChange={e => setId(e.target.value)} data-testid="ak-mc-question">{(list?.questions ?? []).map(q => <option key={q.id} value={q.id}>{q.text}</option>)}</Select></Field></div>
            <div><Button type="submit" loading={busy} data-testid="ak-mc-run">{k('ak.mc.run')}</Button></div>
          </form>
        )}
        {result && (
          <>
            <p className="text-sm text-[var(--color-fg-secondary)]" data-testid="ak-mc-asked">“{result.question.text}” · {kx('ak.cp.role.', result.question.askedAs, result.question.askedAs)} · {k('ak.mc.expected')}: {result.question.expected}{result.question.acceptedArticles.length ? ` (${result.question.acceptedArticles.join(', ')})` : ''}
              {result.candidateRetrieval.rightArticleAmongThem !== null && <span className="block" data-testid="ak-mc-candidates" data-among={result.candidateRetrieval.rightArticleAmongThem ? 'yes' : 'no'}>{k('ak.mc.candidates')}: {result.candidateRetrieval.rightArticleAmongThem ? k('ak.td.yes') : k('ak.td.no')} ({result.candidateRetrieval.eligibleForThisCaller})</span>}</p>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3" data-testid="ak-mc-results">
              {result.results.map(r => (
                <li key={r.design} className={figure} data-testid="ak-mc-row" data-design={r.design} data-ran={r.ran ? 'yes' : 'no'}>
                  <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{r.design} · {kx('ak.mc.design.', r.design, r.name)}</h4>
                  {!r.ran ? <p className="mt-2 text-sm text-[var(--color-fg-secondary)]" data-testid="ak-mc-notrun">{k('ak.mc.notRun')} {kx('ak.mc.gate.', r.notRun, r.notRun ?? '')}</p> : (
                    <dl className="mt-2 space-y-2 text-sm">
                      <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.response')}</dt><dd><Badge tone={r.kind === 'answer' ? 'brand' : 'gray'}>{kx('ak.cp.kind.', r.kind, r.kind ?? '')}</Badge>{r.simulation && <span className="ml-2 text-xs font-semibold text-[var(--color-accent-700)]">{k('ak.mc.simulation')}</span>}<span className="mt-1 block whitespace-pre-wrap break-words text-[var(--color-fg-secondary)]">{r.text}</span></dd></div>
                      <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.article')}</dt><dd className="break-words">{r.article ?? ([...(r.options ?? []), ...(r.journeys ?? [])].join(', ') || k('ak.cp.cmp.none'))}</dd></div>
                      <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.cp.cmp.correct')}</dt><dd data-testid="ak-mc-correct" data-correct={r.correct ? 'yes' : 'no'}>{r.correct ? k('ak.cp.cmp.yes') : k('ak.cp.cmp.no')} <span className="text-xs text-[var(--color-fg-tertiary)]">({r.outcome})</span></dd></div>
                      {r.provider && <div><dt className="font-medium text-[var(--color-fg-tertiary)]">{k('ak.mc.model')}</dt><dd className="break-all">{r.model} · {r.modelConsulted ? k('ak.mc.consulted') : `${k('ak.mc.notConsulted')} ${r.modelReason ?? ''}`} · USD {r.costUsd ?? 0}</dd></div>}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent></Card>
    </div>
  );
}
