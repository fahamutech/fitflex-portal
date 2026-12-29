'use client';
// Flexi · AI Assistant Management (AI-3B.2): Usage and Cost.
// One traffic class at a time. Staff trying the preview, UAT testers, automated tests, the independent evaluation,
// made-up figures and (future) customers are never added together, and the class shown is named above the figures.
// Everything is counted by the server from codes; no question, reply, name or number is stored. A cost appears only when
// a provider reported one: where nothing was measured the screen says "Not measured", never 0.
// AI-3B.3: a short summary first; then how questions, model consultations and provider requests fit together.
import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, Field, Input, MetricCard, Segmented, Select, SkeletonCard, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { ExchangeRate, Expenditure, knowledgeApi, Money, Perm, UsageReport } from '@/lib/assistant-knowledge';
import { errorText, has, muted, sectionTitle, useAk } from './common';

const CLASSES = ['customer', 'staff_simulation', 'uat_tester', 'automated_test', 'provider_evaluation', 'independent_evaluation', 'synthetic_fixture'] as const;
const PERIODS = ['day', 'week', 'month', 'custom'] as const;
const DEFINED = ['conversation', 'reset', 'identifiedUser', 'anonymousSession', 'deduplication', 'llmRequest', 'confirmedResolved', 'cost', 'conversion'] as const;
const DAY = 86_400_000;

/** Every day of the range, so a day without questions shows as a gap and not as if it did not exist. */
function everyDay(from: string, to: string, rows: UsageReport['adoption']['daily']) {
  const found = new Map(rows.map(r => [r.day, r]));
  const out: UsageReport['adoption']['daily'] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`) && out.length < 400; t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push(found.get(day) ?? { day, conversations: 0, questions: 0, identifiedUsers: 0, anonymousSessions: 0 });
  }
  return out;
}

function DailyChart({ report }: { report: UsageReport }) {
  const { k, locale } = useAk();
  const [at, setAt] = useState<number | null>(null);
  const days = everyDay(report.range.from, report.range.to, report.adoption.daily);
  const max = Math.max(1, ...days.map(d => d.questions));
  const short = (day: string) => new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  const every = Math.max(1, Math.ceil(days.length / 6));
  const d = at === null ? null : days[at];
  return (
    <div data-testid="ak-us-daily">
      <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.us.daily')}</h4>
      <p className="min-h-5 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-us-daily-read">{d ? `${short(d.day)}: ${d.questions} ${k('ak.us.questions').toLowerCase()}, ${d.conversations} ${k('ak.us.conversations').toLowerCase()}` : k('ak.us.daily.hint')}</p>
      <div className="mt-2 flex gap-2">
        <div className="flex h-40 flex-col justify-between text-right text-[11px] tabular-nums text-[var(--color-fg-tertiary)]" aria-hidden="true"><span>{max}</span><span>0</span></div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="flex h-40 items-end border-b border-t border-[var(--color-border-secondary)]" style={{ minWidth: days.length * 6 }} role="img" aria-label={`${k('ak.us.daily')}: ${report.range.from} – ${report.range.to}`} onMouseLeave={() => setAt(null)}>
            {days.map((x, i) => (
              <div key={x.day} className="flex h-full flex-1 items-end justify-center px-px hover:bg-[var(--color-brand-50)]" onMouseEnter={() => setAt(i)}>
                <div className="w-full max-w-6 rounded-t bg-[var(--color-brand-500)]" style={{ height: `${(x.questions / max) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="flex text-[11px] text-[var(--color-fg-tertiary)]" style={{ minWidth: days.length * 6 }} aria-hidden="true">{days.map((x, i) => <span key={x.day} className="flex-1 overflow-visible whitespace-nowrap text-center" style={{ width: 0 }}>{i % every === 0 ? short(x.day) : ''}</span>)}</div>
        </div>
      </div>
      <details className="mt-2"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-[var(--color-brand-700)]">{k('ak.us.asTable')}</summary>
        <Table aria-label={k('ak.us.daily')} data-testid="ak-us-daily-table"><THead><Tr><Th>{k('ak.us.day')}</Th><Th>{k('ak.us.questions')}</Th><Th>{k('ak.us.conversations')}</Th><Th>{k('ak.us.identified')}</Th><Th>{k('ak.us.anonymous')}</Th></Tr></THead>
          <TBody>{days.map(x => <Tr key={x.day}><Th scope="row">{x.day}</Th><Td>{x.questions}</Td><Td>{x.conversations}</Td><Td>{x.identifiedUsers}</Td><Td>{x.anonymousSessions}</Td></Tr>)}</TBody></Table>
      </details>
    </div>
  );
}

function RateForm({ onSaved }: { onSaved: () => void }) {
  const ak = useAk();
  const { k } = ak;
  const [rate, setRate] = useState(''); const [from, setFrom] = useState(''); const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    if (!(Number(rate) > 0) || !from || source.trim().length < 3) { setError(k('ak.us.rate.need')); return; }
    setBusy(true);
    try { await knowledgeApi.setUsageRate(ak.token, { effectiveFrom: from, tzsPerUsd: Number(rate), source: source.trim() }); setRate(''); setFrom(''); setSource(''); onSaved(); }
    catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  return (
    <form className="grid grid-cols-1 gap-3 md:grid-cols-4 md:items-end" noValidate onSubmit={e => { e.preventDefault(); void save(); }} data-testid="ak-us-rate-form">
      <Field label={k('ak.us.rate.value')}><Input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} data-testid="ak-us-rate-value" /></Field>
      <Field label={k('ak.us.rate.from')}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} data-testid="ak-us-rate-from" /></Field>
      <Field label={k('ak.us.rate.source')}><Input value={source} maxLength={120} onChange={e => setSource(e.target.value)} data-testid="ak-us-rate-source" /></Field>
      <Button type="submit" loading={busy} data-testid="ak-us-rate-save">{k('ak.us.rate.save')}</Button>
      {error && <p className="text-sm text-[var(--color-error-700)] md:col-span-4" role="alert">{error}</p>}
    </form>
  );
}

export function UsageAndCost({ permissions }: { permissions: Perm[] }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [period, setPeriod] = useState<string>('week');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [cls, setCls] = useState<string>('staff_simulation');
  const [report, setReport] = useState<UsageReport | null>(null);
  const [rates, setRates] = useState<ExchangeRate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ready = period !== 'custom' || (from !== '' && to !== '');
  const load = useCallback(() => {
    if (!ready) return () => undefined;
    let on = true; setError(null);
    knowledgeApi.usageReport(ak.token, { period, trafficClass: cls, ...(period === 'custom' ? { from, to } : {}) }).then(r => { if (on) setReport(r); }).catch(e => { if (on) { setReport(null); setError(errorText(ak, e)); } });
    knowledgeApi.usageRates(ak.token).then(r => { if (on) setRates(r.rates); }).catch(() => undefined);
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak.token, period, cls, from, to, ready]);
  useEffect(() => load(), [load]);

  const pct = (v: number | null) => (v === null ? k('ak.us.none') : `${Math.round(v * 1000) / 10}%`);
  const num = (v: number) => new Intl.NumberFormat(ak.locale === 'sw' ? 'sw-TZ' : 'en-GB').format(v);
  const money = (m: Money) => (m.usd === null ? k('ak.us.notMeasured') : `USD ${m.usd.toFixed(m.usd === 0 || m.usd >= 1 ? 2 : m.usd >= 0.01 ? 4 : 6)}${m.tzs === null ? '' : ` · TZS ${num(Math.round(m.tzs * 100) / 100)}`}`);
  const r = report; const a = r?.adoption; const n = r?.intelligence; const f = r?.financial; const s = r?.founder; const x = r?.reconciliation;
  const orNot = (v: number | null) => (v === null ? k('ak.us.notMeasured') : num(v));
  const list = (rows: Array<[string, string | number, string]>, id: string) => (
    <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2" data-testid={`ak-us-${id}`}>
      {rows.map(([label, value, key]) => <div key={key} className="flex items-baseline justify-between gap-3 border-b border-[var(--color-border-secondary)] py-2 text-sm"><dt className="text-[var(--color-fg-secondary)]">{label}</dt><dd className="text-right font-semibold tabular-nums text-[var(--color-fg-primary)]" data-testid={`ak-us-v-${key}`}>{value}</dd></div>)}
    </dl>
  );
  const ofAnswered = (v: number | null) => (v === null || !n ? k('ak.us.notMeasured') : `${num(v)} / ${num(n.resolution.conversationsAnswering)}`);
  const spending = (e: Expenditure, label: string, id: string) => (
    <div className="space-y-1"><h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{label}</h4>
      {list((['reported', 'estimated', 'reserved', 'counted'] as const).map(p => [k(`ak.us.exp.${p}`), money(e[p]), `${id}-${p}`]), `exp-${id}`)}</div>
  );
  const topics = (rows: { topic: string; questions: number }[], label: string, id: string) => (
    <div data-testid={`ak-us-${id}`}><h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{label}</h4>
      {rows.length === 0 ? <p className={muted}>{k('ak.us.none')}</p> : <ol className="mt-1 text-sm text-[var(--color-fg-secondary)]">{rows.map(t => <li key={t.topic} className="flex justify-between gap-3 py-1"><span>{kx('ak.us.t.', t.topic, t.topic)}</span><span className="tabular-nums">{num(t.questions)}</span></li>)}</ol>}</div>
  );
  const split = (rows: Record<string, number>, prefix: string, label: string) => (
    <div><h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{label}</h4>
      {Object.keys(rows).length === 0 ? <p className={muted}>{k('ak.us.none')}</p> : <ul className="mt-1 text-sm text-[var(--color-fg-secondary)]">{Object.entries(rows).map(([key, v]) => <li key={key} className="flex justify-between gap-3 py-1"><span>{kx(prefix, key, key)}</span><span className="tabular-nums">{num(v)}</span></li>)}</ul>}</div>
  );

  return (
    <div className="space-y-5" data-testid="ak-us" data-class={cls} data-period={period}>
      <div><h2 className={sectionTitle}>{k('ak.us.title')}</h2><p className={muted}>{k('ak.us.sub')}</p></div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4 xl:items-end">
        <div role="group" aria-label={k('ak.us.period')} data-testid="ak-us-period"><span className="mb-1 block text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.us.period')}</span><Segmented value={period} options={PERIODS.map(p => [p, k(`ak.us.p.${p}`)])} onChange={setPeriod} className="flex-wrap" /></div>
        <Field label={k('ak.us.class')}><Select value={cls} onChange={e => setCls(e.target.value)} data-testid="ak-us-class">{CLASSES.map(c => <option key={c} value={c}>{k(`ak.us.c.${c}`)}</option>)}</Select></Field>
        {period === 'custom' && <><Field label={k('ak.us.from')}><Input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} data-testid="ak-us-from" /></Field><Field label={k('ak.us.to')}><Input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} data-testid="ak-us-to" /></Field></>}
      </div>
      <Alert tone={cls === 'synthetic_fixture' ? 'warning' : 'info'}><span data-testid="ak-us-class-note">{k(`ak.us.cn.${cls as typeof CLASSES[number]}`)}</span></Alert>
      {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-us-error">{error}</p>}
      {!ready && <p className={muted} data-testid="ak-us-pick">{k('ak.us.pick')}</p>}
      {ready && !r && !error && <SkeletonCard lines={4} />}
      {r && a && n && f && s && x && ready && (
        <>
          <p className={muted} data-testid="ak-us-range">{r.range.from} – {r.range.to} · {k('ak.times')}</p>
          <section aria-label={k('ak.us.founder')} className="space-y-3" data-testid="ak-us-founder">
            <h3 className={sectionTitle}>{k('ak.us.founder')}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="ak-us-tiles">
              <MetricCard label={k('ak.us.users')} value={num(s.identifiedUsers)} sub={`${num(s.anonymousSessions)} ${k('ak.us.users.sub')}`} />
              <MetricCard label={k('ak.us.conversations')} value={num(s.conversations)} /><MetricCard label={k('ak.us.questions')} value={num(s.questions)} />
              <MetricCard label={k('ak.us.resolutions')} value={ofAnswered(s.confirmedResolutions)} sub={n.resolution.measured ? `${k('ak.us.resolutions.of')} · ${num(n.resolution.unknown)} ${k('ak.us.resolutions.unknown')}` : k('ak.us.resolutions.sub')} />
              <MetricCard label={k('ak.us.aiRate')} value={pct(s.modelConsultationRate)} /><MetricCard label={k('ak.us.spend')} value={money({ usd: s.expenditure.usd, tzs: null })} sub={s.expenditure.tzs === null ? undefined : `TZS ${num(s.expenditure.tzs)}`} />
            </div>
            <Card><CardContent className="space-y-2"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{topics(s.topTopics, k('ak.us.topTopics'), 'top')}{topics(s.topUnresolvedTopics, k('ak.us.unresolvedTopics'), 'unresolved')}</div>
              {s.questionsWithoutATopic > 0 && <p className={muted}>{num(s.questionsWithoutATopic)} {k('ak.us.noTopic')}</p>}</CardContent></Card>
          </section>
          <section aria-label={k('ak.us.adoption')} className="space-y-3">
            <h3 className={sectionTitle}>{k('ak.us.adoption')}</h3>
            <Card><CardContent className="space-y-4">
              {a.questions === 0 ? <p className={muted} data-testid="ak-us-empty">{k('ak.us.empty')}</p> : <DailyChart report={r} />}
              {list([[k('ak.us.opened'), num(a.sessionsOpened), 'opened'], [k('ak.us.emptyOpenings'), num(a.emptyOpenings), 'empty'], [k('ak.us.responses'), num(a.responses), 'responses'], [k('ak.us.noReply'), num(a.questionsWithoutAReply), 'no-reply'], [k('ak.us.resets'), num(a.resets), 'resets'], [k('ak.us.perConversation'), a.questionsPerConversation === null ? k('ak.us.none') : num(Math.round(a.questionsPerConversation * 10) / 10), 'per-conversation']], 'adoption')}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{split(a.questions ? a.byQuestionLanguage : {}, 'ak.us.ql.', k('ak.us.byQuestionLanguage'))}{split(a.byLanguage, 'ak.lang.', k('ak.us.byScreenLanguage'))}{split(a.byPersona, 'ak.cp.role.', k('ak.us.byPersona'))}</div>
            </CardContent></Card>
          </section>
          <section aria-label={k('ak.us.intelligence')} className="space-y-3">
            <h3 className={sectionTitle}>{k('ak.us.intelligence')}</h3>
            <Card><CardContent className="space-y-3">
              {list([[k('ak.us.byRules'), num(n.answeredByRules), 'by-rules'], [k('ak.us.clarify'), `${num(n.clarifications)} (${pct(n.clarificationRate)})`, 'clarify'], [k('ak.us.noMatch'), `${num(n.noMatch)} (${pct(n.noMatchRate)})`, 'no-match'],
                [k('ak.us.unsupported'), num(n.unsupported), 'unsupported'], [k('ak.us.handovers'), num(n.handovers), 'handovers'], [k('ak.us.enquiries'), num(n.partnershipEnquiries), 'enquiries'], [k('ak.us.coverage'), pct(n.knowledgeCoverage.rate), 'coverage'], [k('ak.us.articles'), num(n.knowledgeCoverage.articlesUsed), 'articles'],
                [k('ak.us.helpful'), n.feedback.total ? `${num(n.feedback.helpful)} / ${num(n.feedback.total)} (${pct(n.feedback.satisfactionRate)})` : k('ak.us.notMeasured'), 'satisfaction'], [k('ak.us.participation'), n.feedback.participationRate === null ? k('ak.us.notMeasured') : `${num(n.feedback.repliesRated)} / ${num(n.feedback.repliesRated + n.feedback.repliesNotRated)} (${pct(n.feedback.participationRate)})`, 'participation'],
                [k('ak.us.unhelpful'), n.feedback.total ? num(n.feedback.unhelpful + n.feedback.incorrect) : k('ak.us.notMeasured'), 'unhelpful'], [k('ak.us.notRated'), num(n.feedback.repliesNotRated), 'not-rated'],
                [k('ak.us.solved'), ofAnswered(n.resolution.solved), 'solved'], [k('ak.us.notSolved'), ofAnswered(n.resolution.notSolved), 'not-solved'], [k('ak.us.unknownResolution'), `${num(n.resolution.unknown)} / ${num(n.resolution.conversations)}`, 'unknown-resolution'],
                [k('ak.us.escalations'), num(n.support.requested), 'escalations'], [k('ak.us.handoverDone'), orNot(n.support.handoverCompleted), 'handover-done'],
                [k('ak.us.repeated'), `${num(n.repeatedUnresolved.conversations)} ${k('ak.us.conversationsUnit')}`, 'repeated']], 'intelligence')}
              <p className={muted}>{k('ak.us.shownNotResolved')}</p>
            </CardContent></Card>
          </section>
          <section aria-label={k('ak.us.financial')} className="space-y-3">
            <h3 className={sectionTitle}>{k('ak.us.financial')}</h3>
            <Card><CardContent className="space-y-4">
              <p data-testid="ak-us-measured" data-measured={!f.measured ? 'no' : cls === 'synthetic_fixture' ? 'made-up' : 'yes'}><Badge tone={!f.measured ? 'gray' : cls === 'synthetic_fixture' ? 'warning' : 'success'}>{!f.measured ? k('ak.us.notMeasured') : cls === 'synthetic_fixture' ? k('ak.us.c.synthetic_fixture') : k('ak.us.measured')}</Badge> <span className={muted}>{f.measured ? k(cls === 'synthetic_fixture' ? 'ak.us.madeUp.note' : 'ak.us.measured.note') : k('ak.us.notMeasured.note')}</span></p>
              {list([[k('ak.us.cost'), money(f.cost), 'cost'], [k('ak.us.tokens'), `${num(f.inputTokens)} / ${num(f.cachedInputTokens)} / ${num(f.outputTokens)}`, 'tokens'],
                [k('ak.us.cpc'), money(f.costPerConversation), 'cpc'], [k('ak.us.cpq'), money(f.costPerQuestion), 'cpq'], [k('ak.us.cpu'), money(f.costPerIdentifiedUser), 'cpu'], [k('ak.us.cpr'), money(f.costPerConfirmedResolved), 'cpr'], [k('ak.us.mtd'), money(f.monthToDate), 'mtd'], [k('ak.us.projected'), money(f.projectedMonthEnd), 'projected']], 'financial')}
              <p className={muted}>{k('ak.us.projected.note')}</p>
              {f.measured && spending(f.expenditure, k('ak.us.exp.period'), 'period')}
              <div className="space-y-2" data-testid="ak-us-recon" data-balanced={x.balanced ? 'yes' : 'no'}>
                <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.us.recon')}</h4>
                {x.consultations > 0 && list([[k('ak.us.r.questions'), num(x.customerQuestions), 'r-questions'], [k('ak.us.r.replies'), num(x.repliesThatConsultedAModel), 'r-replies'], [k('ak.us.r.consultations'), num(x.consultations), 'r-consultations'], ...(x.consultationsOutsideAConversation ? [[k('ak.us.r.outside'), num(x.consultationsOutsideAConversation), 'r-outside'] as [string, string, string]] : []),
                  [k('ak.us.r.requests'), num(x.providerRequests), 'requests'], [k('ak.us.r.retries'), num(x.retries), 'retries'], [k('ak.us.r.stopped'), num(x.stoppedBeforeSending), 'r-stopped'], ...(x.inFlight ? [[k('ak.us.r.inFlight'), num(x.inFlight), 'r-inflight'] as [string, string, string]] : []),
                  [k('ak.us.r.successful'), num(x.successful), 'r-successful'], [k('ak.us.r.failed'), num(x.failed), 'r-failed'], [k('ak.us.r.timedOut'), num(x.timedOut), 'r-timedout'], ...(x.outcomeNotRecorded ? [[k('ak.us.r.noDetail'), num(x.outcomeNotRecorded), 'r-nodetail'] as [string, string, string]] : []),
                  [k('ak.us.r.billable'), num(x.billable), 'r-billable'], [k('ak.us.r.unresolved'), num(x.billingUnresolved), 'r-unresolved']], 'recon-list')}
                <p className={muted} data-testid="ak-us-recon-why">{kx('ak.us.x.', x.explanation, x.explanation)}{x.billingUnresolved > 0 ? ` ${k('ak.us.x.unresolvedCost')}` : ''}</p>
                {!x.balanced && <p className="text-sm font-semibold text-[var(--color-error-700)]" role="alert">{k('ak.us.x.unbalanced')}</p>}
              </div>
              {f.byProviderModel.length > 0 && <Table aria-label={k('ak.us.byProvider')} data-testid="ak-us-providers"><THead><Tr><Th>{k('ak.mc.providers')}</Th><Th>{k('ak.mc.model')}</Th><Th>{k('ak.us.requests')}</Th><Th>{k('ak.us.retries')}</Th><Th>{k('ak.us.cost')}</Th></Tr></THead><TBody>{f.byProviderModel.map(x => <Tr key={`${x.provider}-${x.model}`}><Th scope="row">{x.provider}</Th><Td className="whitespace-nowrap">{x.model}</Td><Td>{x.providerRequests}</Td><Td>{x.retries}</Td><Td>{money(x.cost)}</Td></Tr>)}</TBody></Table>}
              <div data-testid="ak-us-budget" data-set={f.budget.set ? 'yes' : 'no'}>
                <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.us.budget')}</h4>
                {f.budget.set ? <><p className="mt-1 text-sm text-[var(--color-fg-secondary)]">{money(f.budget.used)} / USD {f.budget.capUsd.toFixed(2)} ({f.budget.percentConsumed ?? 0}%) · {f.budget.requestsUsed} / {f.budget.requestLimit} {k('ak.us.requests').toLowerCase()}</p>
                  <div className="mt-2 h-2 max-w-md overflow-hidden rounded-full bg-[var(--color-brand-100)]" aria-hidden="true"><div className="h-full rounded-full bg-[var(--color-brand-500)]" style={{ width: `${Math.min(100, f.budget.percentConsumed ?? 0)}%` }} /></div></>
                  : <p className={muted}>{k('ak.us.budget.unset')}</p>}
                {f.budget.set && <div className="mt-3">{spending(f.budget.expenditure, k('ak.us.exp.cap'), 'cap')}</div>}
                <p className={muted}>{k('ak.us.budget.note')}</p>
              </div>
              <div className="space-y-3 border-t border-[var(--color-border-secondary)] pt-4" data-testid="ak-us-rate" data-set={f.exchangeRate ? 'yes' : 'no'}>
                <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.us.rate')}</h4>
                <p className={muted}>{f.exchangeRate ? `USD 1 = TZS ${num(f.exchangeRate.tzsPerUsd)} · ${k('ak.us.rate.since')} ${f.exchangeRate.effectiveFrom} · ${f.exchangeRate.source}` : k('ak.us.rate.unset')}{rates.length > 1 ? ` · ${rates.length} ${k('ak.us.rate.recorded')}` : ''}</p>
                {has(permissions, 'knowledge_publish') ? <RateForm onSaved={load} /> : <p className={muted}>{k('ak.us.rate.who')}</p>}
              </div>
            </CardContent></Card>
          </section>
          <section aria-label={k('ak.us.commercial')} className="space-y-3">
            <h3 className={sectionTitle}>{k('ak.us.commercial')}</h3>
            <Card><CardContent className="space-y-3">
              <Alert tone="info"><span data-testid="ak-us-no-conversion">{k('ak.us.noConversion')}</span></Alert>
              {list(r.commercial.signals.map(s => [kx('ak.us.s.', s.signal, s.signal), num(s.shown), `s-${s.signal}`]), 'signals')}
              <p className={muted}>{k('ak.us.needed')}</p>
            </CardContent></Card>
          </section>
          <details data-testid="ak-us-definitions"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-[var(--color-brand-700)]">{k('ak.us.definitions')}</summary>
            <dl className="space-y-2 text-sm">{DEFINED.map(d => <div key={d}><dt className="font-semibold text-[var(--color-fg-primary)]">{k(`ak.us.dt.${d}`)}</dt><dd className="text-[var(--color-fg-secondary)]">{k(`ak.us.dd.${d}`)}</dd></div>)}</dl>
            <Table aria-label={k('ak.us.allClasses')} className="mt-3" data-testid="ak-us-classes"><THead><Tr><Th>{k('ak.us.class')}</Th><Th>{k('ak.us.questions')}</Th><Th>{k('ak.us.conversations')}</Th><Th>{k('ak.us.requests')}</Th><Th>{k('ak.us.cost')}</Th></Tr></THead><TBody>{r.byClass.map(c => <Tr key={c.trafficClass}><Th scope="row">{kx('ak.us.c.', c.trafficClass, c.trafficClass)}</Th><Td>{c.questions}</Td><Td>{c.conversations}</Td><Td>{c.providerRequests}</Td><Td>{money({ usd: c.costUsd, tzs: null })}</Td></Tr>)}</TBody></Table>
          </details>
        </>
      )}
    </div>
  );
}
