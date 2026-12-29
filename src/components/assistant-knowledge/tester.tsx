'use client';
// Flexi · the UAT tester's workspace (AI-3B.2), made for a phone first.
// Try Flexi · My scenarios · Report a problem · My work. Nothing else: no knowledge, no approvals, no settings, no
// provider. Which scenarios, personas and modes a tester sees comes from the server, which checks the account on every
// call. A scenario counts as tested only when a person records what happened; nothing here fills a result in.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, Field, Input, PageHeader, Select, SkeletonCard, TabPanel, Tabs, Textarea } from '@/components/shared';
import { refusal, TesterMe, TesterScenario, testerApi, TesterScenarios } from '@/lib/assistant-knowledge';
import { errorText, muted, sectionTitle, Tone, useAk } from './common';
import { CustomerPreview, PreviewClient, ReportedReply } from './preview';

const CLIENT: PreviewClient = { load: testerApi.preview, message: testerApi.message, feedback: testerApi.feedback, event: testerApi.event };
const TABS = ['try', 'scenarios', 'report', 'mine'] as const;
type Tab = typeof TABS[number];
const RESULTS = ['pass', 'fail', 'blocked', 'retest_required'] as const;
const SEVERITIES = ['blocker', 'major', 'minor', 'wording'] as const;
const RESULT_TONE: Record<string, Tone> = { pending: 'gray', pass: 'success', fail: 'danger', blocked: 'warning', retest_required: 'info' };
type Prefill = (ReportedReply & { scenarioId?: string }) | { scenarioId: string } | null;
/** The device in a few words, so a tester does not have to type it. They can change it. */
const deviceName = () => { const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent; const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other'; return typeof window === 'undefined' ? kind : `${kind}, ${window.innerWidth} px`; };

function DefectForm({ prefill, scenarios, onDone }: { prefill: Prefill; scenarios: TesterScenarios | null; onDone: (reference: string, scenarioId: string | null) => void }) {
  const ak = useAk();
  const { k } = ak;
  const reply = prefill && 'replyKind' in prefill ? prefill : null;
  const [summary, setSummary] = useState(''); const [severity, setSeverity] = useState('');
  const [scenarioId, setScenarioId] = useState(prefill?.scenarioId ?? '');
  const [steps, setSteps] = useState(reply?.asked ?? ''); const [expected, setExpected] = useState(''); const [actual, setActual] = useState(reply?.actual ?? '');
  const [device, setDevice] = useState(deviceName);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const save = async () => {
    setError(null); setDone(null);
    if (summary.trim().length < 5) { setError(k('ak.ts.d.needSummary')); return; }
    if (!severity) { setError(k('ak.ts.d.needSeverity')); return; }
    setBusy(true);
    try {
      const out = await testerApi.reportDefect(ak.token, { summary: summary.trim(), severity, ...(scenarioId ? { scenarioId } : {}), ...(steps.trim() ? { steps: steps.trim() } : {}), ...(expected.trim() ? { expected: expected.trim() } : {}), ...(actual.trim() ? { actual: actual.trim() } : {}), ...(device.trim() ? { device: device.trim() } : {}),
        ...(reply ? { locale: reply.locale, persona: reply.persona, mode: reply.mode, ...(reply.replyKind ? { replyKind: reply.replyKind } : {}), ...(reply.matchedArticleKey ? { matchedArticleKey: reply.matchedArticleKey } : {}) } : {}) });
      setDone(out.reference); setSummary(''); setSeverity(''); setSteps(''); setExpected(''); setActual(''); onDone(out.reference, scenarioId || null);
    } catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-3" noValidate onSubmit={e => { e.preventDefault(); void save(); }} data-testid="ak-ts-defect">
      <h2 className={sectionTitle}>{k('ak.ts.d.title')}</h2><p className={muted}>{k('ak.ts.d.sub')}</p>
      <Field label={k('ak.ts.d.summary')} required><Input value={summary} maxLength={300} onChange={e => setSummary(e.target.value)} data-testid="ak-ts-d-summary" /></Field>
      <Field label={k('ak.ts.d.severity')} required><Select value={severity} onChange={e => setSeverity(e.target.value)} data-testid="ak-ts-d-severity"><option value="">{k('ak.ts.choose')}</option>{SEVERITIES.map(s => <option key={s} value={s}>{k(`ak.ts.sev.${s}`)}</option>)}</Select></Field>
      <Field label={k('ak.ts.d.scenario')}><Select value={scenarioId} onChange={e => setScenarioId(e.target.value)} data-testid="ak-ts-d-scenario"><option value="">{k('ak.none')}</option>{(scenarios?.items ?? []).map(s => <option key={s.id} value={s.id}>{s.id} · {s.title}</option>)}</Select></Field>
      <Field label={k('ak.ts.d.steps')}><Textarea rows={2} value={steps} maxLength={2000} onChange={e => setSteps(e.target.value)} data-testid="ak-ts-d-steps" /></Field>
      <Field label={k('ak.ts.d.expected')}><Textarea rows={2} value={expected} maxLength={1000} onChange={e => setExpected(e.target.value)} data-testid="ak-ts-d-expected" /></Field>
      <Field label={k('ak.ts.d.actual')}><Textarea rows={3} value={actual} maxLength={1000} onChange={e => setActual(e.target.value)} data-testid="ak-ts-d-actual" /></Field>
      <Field label={k('ak.ts.device')}><Input value={device} maxLength={80} onChange={e => setDevice(e.target.value)} data-testid="ak-ts-d-device" /></Field>
      <p className={muted}>{k('ak.ts.noPersonal')}</p>
      {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-ts-d-error">{error}</p>}
      {done && <p className="text-sm font-semibold text-[var(--color-success-700)]" role="status" data-testid="ak-ts-d-done" data-reference={done}>{k('ak.ts.d.done')} {done}</p>}
      <Button type="submit" loading={busy} data-testid="ak-ts-d-send">{k('ak.ts.d.send')}</Button>
    </form>
  );
}

function ScenarioView({ id, onBack, onRecorded, onReport, defects }: { id: string; onBack: () => void; onRecorded: () => void; onReport: (id: string) => void; defects: string[] }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [s, setS] = useState<TesterScenario | null>(null); const [past, setPast] = useState<{ id: string; decision: string; reason: string; at: string }[]>([]);
  const [result, setResult] = useState(''); const [what, setWhat] = useState(''); const [evidence, setEvidence] = useState(''); const [device, setDevice] = useState(deviceName); const [defect, setDefect] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [saved, setSaved] = useState(false);
  const load = useCallback(() => testerApi.scenario(ak.token, id).then(r => { setS(r.scenario); setPast(r.myResults); }).catch(e => setError(errorText(ak, e))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ak.token, id]);
  useEffect(() => { void load(); }, [load]);
  const save = async () => {
    setError(null); setSaved(false);
    if (!result) { setError(k('ak.ts.r.need')); return; }
    if (what.trim().length < 3) { setError(k('ak.ts.r.needWhat')); return; }
    if (result === 'fail' && !defect) { setError(k('ak.ts.r.needDefect')); return; }
    setBusy(true);
    try {
      await testerApi.record(ak.token, id, { result, whatHappened: what.trim(), ...(evidence.trim() ? { evidence: evidence.trim() } : {}), ...(device.trim() ? { device: device.trim() } : {}), ...(result === 'fail' ? { defectReference: defect } : {}) });
      setResult(''); setWhat(''); setEvidence(''); setDefect(''); setSaved(true); await load(); onRecorded();
    } catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  const row = (label: string, value: string | null | undefined) => (value ? <div><dt className="text-xs font-medium text-[var(--color-fg-tertiary)]">{label}</dt><dd className="whitespace-pre-wrap break-words text-sm text-[var(--color-fg-primary)]">{value}</dd></div> : null);
  return (
    <div className="space-y-4" data-testid="ak-ts-scenario" data-id={id}>
      <Button variant="secondary" onClick={onBack} data-testid="ak-ts-back">{k('ak.back')}</Button>
      {s && <Card><CardContent className="space-y-3">
        <div><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{s.id}</p><h2 className={sectionTitle}>{s.title}</h2></div>
        <dl className="space-y-3">{row(k('ak.ts.s.persona'), s.persona ? kx('ak.cp.role.', s.persona, s.persona) : null)}{row(k('ak.cp.language'), s.language ? kx('ak.lang.', s.language, s.language) : null)}{row(k('ak.cp.mode'), kx('ak.cp.mode.', s.mode, s.mode))}{row(k('ak.ts.s.ask'), s.turns?.length ? s.turns.join('\n') : s.ask)}{row(k('ak.ts.s.steps'), s.steps)}{row(k('ak.ts.s.expected'), s.expected)}{row(k('ak.ts.s.evidence'), s.evidenceRequired)}</dl>
      </CardContent></Card>}
      <Card><CardContent>
        <form className="space-y-3" noValidate onSubmit={e => { e.preventDefault(); void save(); }} data-testid="ak-ts-result">
          <h3 className={sectionTitle}>{k('ak.ts.r.title')}</h3><p className={muted}>{k('ak.ts.r.sub')}</p>
          <Field label={k('ak.ts.r.result')} required><Select value={result} onChange={e => setResult(e.target.value)} data-testid="ak-ts-r-result"><option value="">{k('ak.ts.choose')}</option>{RESULTS.map(r => <option key={r} value={r}>{k(`ak.ts.res.${r}`)}</option>)}</Select></Field>
          <Field label={k('ak.ts.r.what')} required><Textarea rows={3} value={what} maxLength={500} onChange={e => setWhat(e.target.value)} data-testid="ak-ts-r-what" /></Field>
          {result === 'fail' && <div className="space-y-2"><Field label={k('ak.ts.r.defect')} required><Select value={defect} onChange={e => setDefect(e.target.value)} data-testid="ak-ts-r-defect"><option value="">{k('ak.ts.choose')}</option>{defects.map(d => <option key={d} value={d}>{d}</option>)}</Select></Field><Button type="button" variant="secondary" onClick={() => onReport(id)} data-testid="ak-ts-r-report">{k('ak.ts.r.reportFirst')}</Button></div>}
          <Field label={k('ak.ts.r.evidence')} hint={k('ak.ts.r.evidence.hint')}><Input value={evidence} maxLength={400} onChange={e => setEvidence(e.target.value)} data-testid="ak-ts-r-evidence" /></Field>
          <Field label={k('ak.ts.device')}><Input value={device} maxLength={80} onChange={e => setDevice(e.target.value)} data-testid="ak-ts-r-device" /></Field>
          {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-ts-r-error">{error}</p>}
          {saved && <p className="text-sm font-semibold text-[var(--color-success-700)]" role="status" data-testid="ak-ts-r-saved">{k('ak.ts.r.saved')}</p>}
          <Button type="submit" loading={busy} data-testid="ak-ts-r-save">{k('ak.ts.r.save')}</Button>
        </form>
        {past.length > 0 && <ul className="mt-4 space-y-2 border-t border-[var(--color-border-secondary)] pt-3 text-sm" data-testid="ak-ts-r-past">{past.map(p => <li key={p.id}><Badge tone={RESULT_TONE[p.decision] ?? 'gray'}>{kx('ak.ts.res.', p.decision, p.decision)}</Badge> <span className="text-xs text-[var(--color-fg-tertiary)]">{ak.when(p.at)}</span><span className="block break-words">{p.reason}</span></li>)}</ul>}
      </CardContent></Card>
    </div>
  );
}

export function AssistantTester() {
  const ak = useAk();
  const { k, kx } = ak;
  const [me, setMe] = useState<TesterMe | null>(null);
  const [gate, setGate] = useState<'loading' | 'ready' | 'denied' | 'off' | 'error'>('loading'); const [why, setWhy] = useState('');
  const [tab, setTab] = useState<Tab>('try');
  const [list, setList] = useState<TesterScenarios | null>(null);
  const [mine, setMine] = useState<Awaited<ReturnType<typeof testerApi.mine>> | null>(null);
  const [openId, setOpenId] = useState<string | null>(null); const [filter, setFilter] = useState('');
  const [prefill, setPrefill] = useState<{ n: number; of: Prefill }>({ n: 0, of: null });
  const refresh = useCallback(() => { void testerApi.scenarios(ak.token).then(setList).catch(() => undefined); void testerApi.mine(ak.token).then(setMine).catch(() => undefined); }, [ak.token]);
  const load = useCallback(() => {
    if (!ak.token) return;
    setGate('loading');
    testerApi.me(ak.token).then(m => { setMe(m); setGate('ready'); refresh(); }).catch(e => { const r = refusal(e); setWhy(errorText(ak, e)); setGate(r.status === 403 || r.status === 401 ? 'denied' : r.status === 404 ? 'off' : 'error'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, refresh]);
  useEffect(() => { load(); }, [load]);
  if (gate === 'loading') return <div aria-busy="true" data-testid="ak-ts-loading"><span className="sr-only" role="status">{k('ak.loading')}</span><SkeletonCard lines={4} /></div>;
  if (gate === 'denied') return <div data-testid="ak-ts-denied"><EmptyState pageHeading title={k('ak.ts.denied.title')} body={k('ak.ts.denied.body')} /></div>;
  if (gate === 'off') return <div data-testid="ak-ts-off"><EmptyState pageHeading title={k('ak.ts.off.title')} body={k('ak.ts.off.body')} /></div>;
  if (gate === 'error' || !me) return <ErrorState pageHeading title={k('ak.error.title')} message={why} onRetry={load} retryLabel={k('ak.retry')} />;
  const report = (of: Prefill) => { setPrefill(p => ({ n: p.n + 1, of })); setTab('report'); window.scrollTo?.({ top: 0 }); };
  const shown = (list?.items ?? []).filter(i => !filter || i.state === filter);
  return (
    <div className="mx-auto max-w-4xl space-y-4" data-testid="ak-ts" data-account={me.account}>
      <PageHeader title={k('ak.ts.pageTitle')} description={k('ak.ts.subtitle')} />
      <Alert tone="info"><span data-testid="ak-ts-note">{k('ak.ts.note')}</span></Alert>
      <Tabs idBase="akts" label={k('ak.ts.tabs')} value={tab} onChange={v => setTab(v as Tab)} items={TABS.map(v => ({ key: v, label: k(`ak.ts.tab.${v}`) }))} />
      {/* The conversation stays while the tester looks at a scenario, so the two can be compared. */}
      <div role="tabpanel" id="akts-panel-try" aria-labelledby="akts-tab-try" hidden={tab !== 'try'}><CustomerPreview permissions={[]} client={CLIENT} tester onReport={report} /></div>
      <TabPanel idBase="akts" tabKey="scenarios" active={tab === 'scenarios'}>
        {openId ? <ScenarioView key={openId} id={openId} onBack={() => setOpenId(null)} onRecorded={refresh} onReport={id => report({ scenarioId: id })} defects={(mine?.defects ?? []).map(d => d.reference)} />
          : list && <div className="space-y-3">
            <p className="text-sm text-[var(--color-fg-secondary)]" data-testid="ak-ts-count" data-total={list.total} data-not-tested={list.notTested}>{list.total} {k('ak.ts.assigned')} · {list.notTested} {k('ak.ts.notTested')} · {list.passed} {k('ak.ts.res.pass')} · {list.failed} {k('ak.ts.res.fail')}</p><p className={muted}>{k('ak.ts.countsWhen')}</p>
            <Field label={k('ak.ts.show')}><Select value={filter} onChange={e => setFilter(e.target.value)} data-testid="ak-ts-filter"><option value="">{k('ak.kr.check.all')}</option>{['pending', ...RESULTS].map(s => <option key={s} value={s}>{kx('ak.ts.res.', s, s)}</option>)}</Select></Field>
            {shown.length === 0 ? <p className={muted} data-testid="ak-ts-none">{k('ak.ts.none')}</p> : <ul className="space-y-2">{shown.map(i => <li key={i.id}><button type="button" onClick={() => setOpenId(i.id)} className="flex min-h-11 w-full items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] p-3 text-left hover:bg-[var(--color-brand-50)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-600)]" data-testid="ak-ts-item" data-id={i.id} data-state={i.state}><span className="min-w-0"><span className="block text-xs text-[var(--color-fg-tertiary)]">{i.id}</span><span className="block break-words text-sm font-medium text-[var(--color-fg-primary)]">{i.title}</span></span><Badge tone={RESULT_TONE[i.state] ?? 'gray'}>{kx('ak.ts.res.', i.state, i.state)}</Badge></button></li>)}</ul>}
          </div>}
      </TabPanel>
      <TabPanel idBase="akts" tabKey="report" active={tab === 'report'}><Card><CardContent><DefectForm key={prefill.n} prefill={prefill.of} scenarios={list} onDone={refresh} /></CardContent></Card></TabPanel>
      <TabPanel idBase="akts" tabKey="mine" active={tab === 'mine'}>
        <div className="space-y-4" data-testid="ak-ts-mine">
          <Card><CardContent><h2 className={sectionTitle}>{k('ak.ts.m.results')}</h2>{!mine?.results.length ? <p className={muted}>{k('ak.ts.m.noResults')}</p> : <ul className="mt-2 space-y-2 text-sm">{mine.results.map((r, i) => <li key={`${r.scenarioId}-${i}`} data-testid="ak-ts-m-result"><Badge tone={RESULT_TONE[r.result] ?? 'gray'}>{kx('ak.ts.res.', r.result, r.result)}</Badge> {r.scenarioId} <span className="text-xs text-[var(--color-fg-tertiary)]">{ak.when(r.at)}</span></li>)}</ul>}</CardContent></Card>
          <Card><CardContent><h2 className={sectionTitle}>{k('ak.ts.m.defects')}</h2>{!mine?.defects.length ? <p className={muted}>{k('ak.ts.m.noDefects')}</p> : <ul className="mt-2 space-y-2 text-sm">{mine.defects.map(d => <li key={d.reference} data-testid="ak-ts-m-defect" data-reference={d.reference}><strong>{d.reference}</strong> · {kx('ak.ts.sev.', d.severity, d.severity)}<span className="block break-words">{d.summary}</span></li>)}</ul>}</CardContent></Card>
          <Card><CardContent className="space-y-2 text-sm"><h2 className={sectionTitle}>{k('ak.ts.may')}</h2><p className="text-[var(--color-fg-secondary)]">{k('ak.ts.may.body')}</p><p className="text-[var(--color-fg-secondary)]" data-testid="ak-ts-maynot">{k('ak.ts.mayNot.body')}</p></CardContent></Card>
        </div>
      </TabPanel>
    </div>
  );
}
