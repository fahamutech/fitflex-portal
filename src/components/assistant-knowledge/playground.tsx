'use client';
// Flexi · AI Assistant Management (AI-2C): the knowledge testing playground. It asks the server's deterministic
// retrieval what Flexi WOULD say to a made-up caller. No AI model is connected. Every assumption travels in the one
// request and is forgotten after it: no switch, product, permission or article is changed, no member record is read,
// nothing is sent and nothing is paid. Match points are shown as points, never as a probability.
import { useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, Field, FormSection, Input, KeyValueList, Segmented, Select, Table, TBody, Td, Textarea, Th, THead, Tr } from '@/components/shared';
import { EligibilityClass, knowledgeApi, Options, Simulation, SimulationRequest } from '@/lib/assistant-knowledge';
import { AkKey, assistantKnowledgeMessages } from '@/lib/i18n-assistant-knowledge';
import { errorText, LangBadge, muted, sectionTitle, useAk } from './common';

const KINDS = ['answer', 'clarify', 'say_more', 'no_answer', 'sign_in_required', 'not_for_role', 'not_available', 'unavailable_now', 'unsupported', 'handoff'];
type Tri = '' | 'yes' | 'no';
const tri = (v: Tri) => (v === '' ? undefined : v === 'yes');

function Advanced({ options }: { options: Options }) {
  const ak = useAk();
  const { k, kx, when } = ak;
  const [query, setQuery] = useState('');
  const [locale, setLocale] = useState('en');
  const [signedIn, setSignedIn] = useState(false);
  const roles = options.simulatedCallers.filter(r => r !== 'guest');
  const [role, setRole] = useState(roles[0] ?? 'member');
  const [product, setProduct] = useState('');
  const [pilot, setPilot] = useState<Tri>('');
  const [eligible, setEligible] = useState<Tri>('');
  const [commercial, setCommercial] = useState<Tri>('');
  const [environment, setEnvironment] = useState('');
  const [switches, setSwitches] = useState<Record<string, Tri>>({});
  const [simProduct, setSimProduct] = useState('');
  const [simClass, setSimClass] = useState('');
  const [simLevel, setSimLevel] = useState('');
  const [proposal, setProposal] = useState(false);
  const pilotProposal = options.pilotProposal;
  const [expectKind, setExpectKind] = useState('');
  const [expectKey, setExpectKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Simulation | null>(null);
  const [asked, setAsked] = useState<{ kind: string; key: string } | null>(null);

  const run = async () => {
    setError(null);
    if (!query.trim()) { setError(k('ak.pg.need')); return; }
    const controls = Object.fromEntries(Object.entries(switches).filter(([, v]) => v !== '').map(([name, v]) => [name, v === 'yes']));
    const assume: NonNullable<SimulationRequest['assume']> = {
      ...(environment ? { environment } : {}), ...(Object.keys(controls).length ? { controls } : {}),
      // The proposed educational pilot first; a product chosen by hand below overrides it for that product.
      ...((proposal && pilotProposal) || (simProduct && (simClass || simLevel)) ? { products: {
        ...(proposal && pilotProposal ? pilotProposal.assume.products : {}),
        ...(simProduct && (simClass || simLevel) ? { [simProduct]: { ...(simClass ? { classification: simClass } : {}), ...(simLevel ? { confirmationLevel: simLevel } : {}) } } : {}),
      } } : {}),
      ...(tri(pilot) !== undefined ? { pilotMember: tri(pilot) } : {}), ...(tri(eligible) !== undefined ? { eligible: tri(eligible) } : {}),
      ...(tri(commercial) !== undefined ? { commerciallyAvailable: tri(commercial) } : {}),
    };
    setBusy(true);
    try {
      const out = await knowledgeApi.simulate(ak.token, { query: query.trim(), locale, as: signedIn ? role : 'guest', ...(product ? { filters: { productKey: product } } : {}), ...(Object.keys(assume).length ? { assume } : {}) });
      setResult(out); setAsked({ kind: expectKind, key: expectKey.trim() });
    } catch (e) { setResult(null); setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  const overrides = [proposal ? 'x' : '', pilot, eligible, commercial, environment, simProduct && (simClass || simLevel) ? 'x' : '', ...Object.values(switches)].filter(Boolean).length;
  const resetAll = () => { setProposal(false); setPilot(''); setEligible(''); setCommercial(''); setEnvironment(''); setSwitches({}); setSimProduct(''); setSimClass(''); setSimLevel(''); };
  const triSelect = (label: string, value: Tri, set: (v: Tri) => void, testId: string, yes = k('ak.yes'), no = k('ak.no')) => (
    <Field label={label}><Select value={value} onChange={e => set(e.target.value as Tri)} data-testid={testId}><option value="">{k('ak.pg.asReal')}</option><option value="yes">{yes}</option><option value="no">{no}</option></Select></Field>
  );
  const productName = (key: string | null | undefined) => (key ? options.products.find(p => p.key === key)?.name ?? key : '');
  const r = result;
  const reply = r?.proposedCustomerResponse;
  const checks: [string, string, string, boolean][] = !r || !asked ? [] : [
    ...(asked.kind ? [[k('ak.pg.cmp.kind'), kx('ak.kind.', asked.kind), kx('ak.kind.', reply!.kind), asked.kind === reply!.kind] as [string, string, string, boolean]] : []),
    ...(asked.key ? [[k('ak.pg.cmp.article'), asked.key, r.matched?.articleKey ?? k('ak.none'), asked.key === r.matched?.articleKey] as [string, string, string, boolean]] : []),
  ];
  return (
    <div className="space-y-5" data-testid="ak-pg-advanced">
      {overrides > 0 ? (
        <Alert tone="warning"><div className="flex flex-wrap items-center justify-between gap-3" data-testid="ak-pg-overrides" data-count={overrides}>
          <span><strong>{k('ak.pg.overrides')} ({overrides}).</strong> {k('ak.pg.overrides.sub')}</span>
          <Button type="button" size="sm" variant="secondary" onClick={resetAll} data-testid="ak-pg-reset-all">{k('ak.pg.resetAll')}</Button>
        </div></Alert>
      ) : <p className={muted} data-testid="ak-pg-no-overrides">{k('ak.pg.noOverrides')}</p>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <form className="space-y-5 xl:col-span-2" onSubmit={e => { e.preventDefault(); void run(); }} noValidate>
          <Field label={k('ak.pg.enquiry')} hint={k('ak.pg.enquiry.hint')} required><Textarea rows={3} value={query} onChange={e => setQuery(e.target.value)} maxLength={1000} data-testid="ak-pg-query" /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={k('ak.pg.language')}><Select value={locale} onChange={e => setLocale(e.target.value)} data-testid="ak-pg-locale">{options.locales.map(l => <option key={l} value={l}>{l === 'en' ? 'English' : l === 'sw' ? 'Kiswahili' : l}</option>)}</Select></Field>
            <Field label={k('ak.pg.auth')}><Select value={signedIn ? 'in' : 'out'} onChange={e => setSignedIn(e.target.value === 'in')} data-testid="ak-pg-auth"><option value="out">{k('ak.pg.auth.out')}</option><option value="in">{k('ak.pg.auth.in')}</option></Select></Field>
            <Field label={k('ak.pg.role')}><Select value={signedIn ? role : 'guest'} onChange={e => setRole(e.target.value)} disabled={!signedIn} data-testid="ak-pg-role">
              {!signedIn && <option value="guest">{k('ak.pg.role.guest')}</option>}{roles.map(x => <option key={x} value={x}>{kx('ak.pg.role.', x, x)}</option>)}
            </Select></Field>
            <Field label={k('ak.pg.product')}><Select value={product} onChange={e => setProduct(e.target.value)} data-testid="ak-pg-product"><option value="">{k('ak.lib.f.all')}</option>{options.products.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
          </div>
          <FormSection title={k('ak.pg.assume')}>
            {pilotProposal ? (
              <div className="mb-4 rounded-lg border border-[var(--color-border)] p-3" data-testid="ak-pg-proposal">
                <label className="flex items-start gap-2 text-sm font-medium">
                  <input type="checkbox" className="mt-1" checked={proposal} onChange={e => setProposal(e.target.checked)} data-testid="ak-pg-proposal-on" />
                  <span>{k('ak.pg.proposal')}</span>
                </label>
                <p className="mt-1 text-xs text-[var(--color-fg-secondary)]">{k('ak.pg.proposal.note')}</p>
                <details className="mt-2 text-xs" data-testid="ak-pg-proposal-detail">
                  <summary className="cursor-pointer">{k('ak.pg.proposal.what')}</summary>
                  <p className="mt-2">{pilotProposal.effect}</p>
                  <p className="mt-2 font-medium">{k('ak.pg.proposal.areas')}</p>
                  <ul className="mt-1 list-disc pl-5">{pilotProposal.areas.map(a => <li key={a.area} data-testid="ak-pg-proposal-area">{a.area}{a.note ? `: ${a.note}` : ''}</li>)}</ul>
                  <p className="mt-2 font-medium">{k('ak.pg.proposal.kept')}</p>
                  <ul className="mt-1 list-disc pl-5">{pilotProposal.keptRestricted.map(r => <li key={r.productKey} data-testid="ak-pg-proposal-kept">{r.name}: {r.reason}</li>)}</ul>
                </details>
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {triSelect(k('ak.pg.pilot'), pilot, setPilot, 'ak-pg-pilot')}
              {triSelect(k('ak.pg.eligible'), eligible, setEligible, 'ak-pg-eligible')}
              {triSelect(k('ak.pg.commercial'), commercial, setCommercial, 'ak-pg-commercial')}
              <Field label={k('ak.pg.env')}><Select value={environment} onChange={e => setEnvironment(e.target.value)} data-testid="ak-pg-env"><option value="">{k('ak.pg.asReal')}</option>{options.environments.map(x => <option key={x} value={x}>{x}</option>)}</Select></Field>
            </div>
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.pg.switches')}</legend>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {options.requiredFlags.map(name => (
                  <Field key={name} label={<code className="text-xs">{name}</code>}>
                    <Select size="sm" value={switches[name] ?? ''} onChange={e => setSwitches(s => ({ ...s, [name]: e.target.value as Tri }))} data-testid={`ak-pg-switch-${name}`}>
                      <option value="">{k('ak.pg.asReal')}</option><option value="yes">{k('ak.pg.switch.on')}</option><option value="no">{k('ak.pg.switch.off')}</option>
                    </Select>
                  </Field>
                ))}
              </div>
            </fieldset>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label={k('ak.pg.simProduct')}><Select value={simProduct} onChange={e => setSimProduct(e.target.value)} data-testid="ak-pg-sim-product"><option value="" />{options.products.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
              <Field label={k('ak.pg.simClass')}><Select value={simClass} onChange={e => setSimClass(e.target.value)} disabled={!simProduct} data-testid="ak-pg-sim-class"><option value="">{k('ak.pg.asReal')}</option>{options.classifications.map(x => <option key={x} value={x}>{x}</option>)}</Select></Field>
              <Field label={k('ak.pg.simLevel')}><Select value={simLevel} onChange={e => setSimLevel(e.target.value)} disabled={!simProduct} data-testid="ak-pg-sim-level"><option value="">{k('ak.pg.asReal')}</option>{options.confirmationLevels.map(x => <option key={x} value={x}>{kx('ak.pr.lvl.', x, x)}</option>)}</Select></Field>
            </div>
          </FormSection>
          <FormSection title={k('ak.pg.expected')}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={k('ak.pg.expectedKind')}><Select value={expectKind} onChange={e => setExpectKind(e.target.value)} data-testid="ak-pg-expect-kind"><option value="" />{KINDS.map(x => <option key={x} value={x}>{kx('ak.kind.', x)}</option>)}</Select></Field>
              <Field label={k('ak.pg.expectedKey')}><Input value={expectKey} onChange={e => setExpectKey(e.target.value)} data-testid="ak-pg-expect-key" /></Field>
            </div>
          </FormSection>
          {error && <Alert tone="error"><span role="alert" data-testid="ak-pg-error">{error}</span></Alert>}
          <Button type="submit" loading={busy} data-testid="ak-pg-run">{k('ak.pg.run')}</Button>
        </form>

        <div className="space-y-4 xl:col-span-3" aria-live="polite">
          {!r || !reply ? <Card><CardContent><p className={muted} data-testid="ak-pg-empty">{k('ak.pg.empty')}</p></CardContent></Card> : (
            <>
              <Card data-testid="ak-pg-a" data-kind={reply.kind}><CardContent>
                <h3 className={sectionTitle}>A · {k('ak.pg.a')}</h3>
                <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{k('ak.pg.label')}</p>
                <div className="mt-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4" lang={reply.locale}>
                  {reply.notice && <p className="mb-2 text-xs italic text-[var(--color-fg-tertiary)]" data-testid="ak-pg-notice">{reply.notice}</p>}
                  <p className="whitespace-pre-wrap break-words text-sm text-[var(--color-fg-primary)]" data-testid="ak-pg-answer">{reply.text}</p>
                  {reply.options.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm" data-testid="ak-pg-options">{reply.options.map(o => <li key={o.articleKey}>{o.title}</li>)}</ul>}
                </div>
                <KeyValueList className="mt-3" items={[
                  { label: k('ak.pg.kind'), value: <Badge tone={reply.kind === 'answer' ? 'success' : 'gray'}>{kx('ak.kind.', reply.kind)}</Badge> },
                  { label: k('ak.pg.display'), value: <span data-testid="ak-pg-display" data-served={String(r.customerDisplay.eligible)}>{r.customerDisplay.eligible ? k('ak.yes') : k('ak.no')}</span> },
                  { label: k('ak.class.label'), value: (
                    <span data-testid="ak-pg-class" data-class={r.customerDisplay.classification} data-customer-eligible={String(r.customerDisplay.actualCustomerEligible)}>
                      <Badge tone={classTone(r.customerDisplay.classification)}>{kx('ak.class.', r.customerDisplay.classification)}</Badge>
                      <span className="mt-1 block text-xs text-[var(--color-fg-tertiary)]">{kx('ak.class.why.', r.customerDisplay.classification)}</span>
                      <ul className="mt-1 space-y-0.5 text-xs text-[var(--color-fg-secondary)]" data-testid="ak-pg-class-checks">
                        {([['served', r.customerDisplay.checks.servedByKnowledgeRules], ['actual', r.customerDisplay.checks.actualRecord], ['real', r.customerDisplay.checks.realConditions], ['channel', r.customerDisplay.checks.customerChannel]] as const).map(([id, pass]) => (
                          <li key={id} data-check={id} data-pass={String(pass)}>{pass ? k('ak.yes') : k('ak.no')} · {kx('ak.class.check.', id)}</li>
                        ))}
                      </ul>
                    </span>
                  ) },
                  { label: k('ak.pg.replyLanguage'), value: reply.locale.toUpperCase() },
                  { label: k('ak.pg.notice'), value: reply.notice ?? k('ak.none') },
                  { label: k('ak.pg.clarify'), value: reply.options.length ? String(reply.options.length) : k('ak.none') },
                  { label: k('ak.pg.actions'), value: reply.actions.length ? reply.actions.join(', ') : k('ak.none') },
                  { label: k('ak.pg.fallback'), value: <span data-testid="ak-pg-fallback">{reply.kind === 'handoff' || reply.actions.some(a => /support/i.test(a)) ? k('ak.yes') : k('ak.no')}</span> },
                ]} />
              </CardContent></Card>

              <Diagnostics r={r} options={options} />

              <Card data-testid="ak-pg-d"><CardContent>
                <h3 className={sectionTitle}>D · {k('ak.pg.d')}</h3>
                {checks.length === 0 ? <p className={`${muted} mt-2`}>{k('ak.pg.cmp.none')}</p> : (
                  <Table aria-label={k('ak.pg.cmp.table')} className="mt-2">
                    <THead><Tr><Th>{k('ak.cmp.field')}</Th><Th>{k('ak.pg.cmp.expected')}</Th><Th>{k('ak.pg.cmp.actual')}</Th><Th><span className="sr-only">{k('ak.pg.d')}</span></Th></Tr></THead>
                    <TBody>{checks.map(([label, want, got, ok]) => (
                      <Tr key={label} data-testid="ak-pg-check" data-pass={ok}><Th scope="row">{label}</Th><Td>{want}</Td><Td>{got}</Td><Td><Badge tone={ok ? 'success' : 'danger'}>{ok ? k('ak.pg.cmp.pass') : k('ak.pg.cmp.fail')}</Badge></Td></Tr>
                    ))}</TBody>
                  </Table>
                )}
              </CardContent></Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Panels B and C: how the reply was reached. Staff only; none of it is part of what a customer would receive. */
function Diagnostics({ r, options }: { r: Simulation; options: Options }) {
  const { k, kx, when } = useAk();
  const productName = (key: string | null | undefined) => (key ? options.products.find(p => p.key === key)?.name ?? key : '');
  const others = r.candidates.filter(c => !(r.matched && c.articleKey === r.matched.articleKey));
  return (
    <>
              <Card data-testid="ak-pg-b" data-outcome={r.outcome}><CardContent>
                <h3 className={sectionTitle}>B · {k('ak.pg.b')}</h3>
                {r.matched ? (
                  <KeyValueList className="mt-2" items={[
                    { label: k('ak.pg.matched'), value: <code data-testid="ak-pg-matched">{r.matched.articleKey}</code> },
                    { label: k('ak.art.version'), value: String(r.matched.version) },
                    { label: k('ak.pg.source'), value: r.subject?.sourceRef ?? k('ak.notSet') },
                    { label: k('ak.f.sourceVerified'), value: r.subject?.sourceVerifiedAt ? when(r.subject.sourceVerifiedAt) : k('ak.f.verified.no') },
                    { label: k('ak.pg.method'), value: r.matched.matchReason.replace(/_/g, ' ') },
                    { label: k('ak.pg.points'), value: <span data-testid="ak-pg-points">{r.matched.matchPoints} / 100</span> },
                  ]} />
                ) : <p className={`${muted} mt-2`} data-testid="ak-pg-nomatch">{k('ak.pg.noMatch')}</p>}
                <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-pg-points-hint">{k('ak.pg.points.hint')}</p>
                <KeyValueList className="mt-3" items={[
                  { label: k('ak.pg.outcome'), value: r.outcome.replace(/_/g, ' ') },
                  { label: k('ak.pg.reason'), value: r.reasonCodes.length ? r.reasonCodes.map(c => c.replace(/_/g, ' ')).join(', ') : k('ak.none') },
                  { label: k('ak.pg.considered'), value: String(r.considered) },
                  { label: k('ak.pg.showable'), value: String(r.showable) },
                ]} />
                <h4 className="mt-4 text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.pg.alternatives')}</h4>
                {others.length === 0 ? <p className={muted}>{k('ak.pg.alternatives.none')}</p> : (
                  <Table aria-label={k('ak.pg.alternatives')} data-testid="ak-pg-candidates">
                    <THead><Tr><Th>{k('ak.pg.cmp.article')}</Th><Th>{k('ak.f.product')}</Th><Th>{k('ak.pg.method')}</Th><Th>{k('ak.pg.points')}</Th></Tr></THead>
                    <TBody>{others.map(c => <Tr key={`${c.articleKey}-${c.version}`}><Td><code>{c.articleKey}</code> v{c.version}</Td><Td>{productName(c.productKey)}</Td><Td>{c.matchReason.replace(/_/g, ' ')}</Td><Td>{c.score}</Td></Tr>)}</TBody>
                  </Table>
                )}
                {r.restrictions.length > 0 && (
                  <>
                    <h4 className="mt-4 text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.pg.blocked')}</h4>
                    <Table aria-label={k('ak.pg.blocked')} data-testid="ak-pg-restrictions">
                      <THead><Tr><Th>{k('ak.pg.cmp.article')}</Th><Th>{k('ak.f.product')}</Th><Th>{k('ak.pg.points')}</Th><Th>{k('ak.pg.restriction')}</Th></Tr></THead>
                      <TBody>{r.restrictions.map(c => <Tr key={`${c.articleKey}-${c.version}`}><Td><code>{c.articleKey}</code> v{c.version}</Td><Td>{productName(c.productKey)}</Td><Td>{c.matchPoints}</Td><Td>{c.reasons.map(x => x.replace(/_/g, ' ')).join(', ')}</Td></Tr>)}</TBody>
                    </Table>
                  </>
                )}
              </CardContent></Card>

              <Card data-testid="ak-pg-c"><CardContent>
                <h3 className={sectionTitle}>C · {k('ak.pg.c')}</h3>
                {!r.subject ? <p className={`${muted} mt-2`} data-testid="ak-pg-noproduct">{k('ak.pg.noProduct')}</p> : (
                  <>
                    <KeyValueList className="mt-2" items={[
                      { label: k('ak.f.product'), value: <span data-testid="ak-pg-subject-product">{productName(r.subject.productKey)}</span> },
                      { label: k('ak.pg.classification'), value: r.subject.classification ?? '' },
                      { label: k('ak.pg.confirmation'), value: <span data-testid="ak-pg-confirmation">{kx('ak.pr.conf.', r.subject.confirmation, r.subject.confirmation ?? '')} · {kx('ak.pr.lvl.', r.subject.confirmationLevel, r.subject.confirmationLevel ?? '')}</span> },
                      { label: k('ak.pg.permission'), value: r.subject.capability ? kx('ak.cap.', r.subject.capability) : '' },
                      { label: k('ak.pg.runtime'), value: Object.keys(r.subject.controls).length ? <ul>{Object.entries(r.subject.controls).map(([name, on]) => <li key={name}><code>{name}</code>: {on ? k('ak.pr.enabled.on') : k('ak.pr.enabled.off')}{name in r.assumptions.controlsAssumed ? ` (${k('ak.pg.assume')})` : ''}</li>)}</ul> : k('ak.pr.enabled.noSwitch') },
                      { label: k('ak.pg.eligibility'), value: <span data-testid="ak-pg-allowed" data-allowed={r.availability?.allowed ?? false}>{r.availability ? (r.availability.allowed ? k('ak.pr.allowed') : k('ak.pr.refused')) : k('ak.none')}</span> },
                      { label: k('ak.pg.restriction'), value: <span data-testid="ak-pg-restriction">{[...(r.availability?.reasons ?? []), ...r.restrictions.flatMap(x => x.reasons)].filter((x, i, a) => a.indexOf(x) === i).map(x => x.replace(/_/g, ' ')).join(', ') || k('ak.none')}</span> },
                      { label: k('ak.pg.translation'), value: r.subject.languageStatus ? <span className="flex flex-wrap gap-1.5">{Object.entries(r.subject.languageStatus).map(([l, v]) => <LangBadge key={l} locale={l} view={v} />)}</span> : '' },
                    ]} />
                    {r.productPermissions && (
                      <>
                        <h4 className="mt-4 text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.pg.perms')}</h4>
                        <Table aria-label={k('ak.pg.perms')} data-testid="ak-pg-perms">
                          <THead><Tr><Th>{k('ak.pg.permission')}</Th><Th>{k('ak.pg.eligibility')}</Th><Th>{k('ak.pg.restriction')}</Th></Tr></THead>
                          <TBody>{Object.entries(r.productPermissions).map(([name, d]) => <Tr key={name} data-allowed={d.allowed}><Td>{kx('ak.cap.', name)}</Td><Td><Badge tone={d.allowed ? 'success' : 'gray'}>{d.allowed ? k('ak.pr.allowed') : k('ak.pr.refused')}</Badge></Td><Td>{d.reasons.map(x => x.replace(/_/g, ' ')).join(', ')}</Td></Tr>)}</TBody>
                        </Table>
                      </>
                    )}
                  </>
                )}
              </CardContent></Card>
    </>
  );
}

const SUGGESTED: AkKey[] = ['ak.pg.q.1', 'ak.pg.q.2', 'ak.pg.q.3', 'ak.pg.q.4', 'ak.pg.q.5', 'ak.pg.q.6', 'ak.pg.q.7', 'ak.pg.q.8', 'ak.pg.q.9'];
type Turn = { id: number; question: string; result: Simulation | null; error: string | null };

/**
 * Basic mode: a chat-style preview. Each question is one independent request with no assumptions; the list on screen
 * is a record of what was asked, not a memory the rules use.
 */
function Basic({ options }: { options: Options }) {
  const ak = useAk();
  const { k, kx } = ak;
  const [locale, setLocale] = useState('en');
  const [persona, setPersona] = useState('guest');
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [need, setNeed] = useState(false);
  const ask = async (body: { query?: string; key?: string }, shown: string) => {
    setBusy(true);
    let turn: Turn;
    try { turn = { id: Date.now(), question: shown, result: await knowledgeApi.simulate(ak.token, { ...body, locale, as: persona }), error: null }; }
    catch (e) { turn = { id: Date.now(), question: shown, result: null, error: errorText(ak, e) }; }
    setTurns(list => [...list, turn]); setBusy(false);
  };
  const submit = () => { const query = text.trim(); if (!query) { setNeed(true); return; } setNeed(false); setText(''); void ask({ query }, query); };
  const personas = ['guest', ...options.simulatedCallers.filter(x => x !== 'guest')];
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3" data-testid="ak-pg-basic">
      <div className="space-y-4 xl:col-span-1">
        <p className={muted}>{k('ak.pg.basic.intro')}</p>
        <Field label={k('ak.pg.language')}><Select value={locale} onChange={e => setLocale(e.target.value)} data-testid="ak-pg-basic-locale">{options.locales.map(l => <option key={l} value={l}>{l === 'en' ? 'English' : l === 'sw' ? 'Kiswahili' : l}</option>)}</Select></Field>
        <Field label={k('ak.pg.persona')}><Select value={persona} onChange={e => setPersona(e.target.value)} data-testid="ak-pg-basic-persona">{personas.map(x => <option key={x} value={x}>{x === 'guest' ? k('ak.pg.persona.guest') : kx('ak.pg.role.', x, x)}</option>)}</Select></Field>
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.pg.suggested')}</h3>
          <p className="text-xs text-[var(--color-fg-tertiary)]">{k('ak.pg.suggested.note')}</p>
          <ul className="mt-2 flex flex-wrap gap-2" data-testid="ak-pg-suggested">
            {SUGGESTED.map(key => { const question = assistantKnowledgeMessages.en[key]; return (
              <li key={key}><Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => ask({ query: question }, question)} data-testid="ak-pg-suggestion"><span lang="en">{question}</span></Button></li>
            ); })}
          </ul>
        </div>
      </div>
      <div className="space-y-4 xl:col-span-2">
        <p className={muted} data-testid="ak-pg-independent">{k('ak.pg.basic.independent')}</p>
        <ol className="space-y-4" aria-label={k('ak.pg.chat.label')} aria-live="polite" data-testid="ak-pg-chat">
          {turns.length === 0 && <li><Card><CardContent><p className={muted} data-testid="ak-pg-chat-empty">{k('ak.pg.chat.empty')}</p></CardContent></Card></li>}
          {turns.map(turn => {
            const reply = turn.result?.proposedCustomerResponse;
            return (
              <li key={turn.id} className="space-y-2" data-testid="ak-pg-turn">
                <div className="ml-auto max-w-[85%] rounded-[var(--radius-xl)] bg-[var(--color-brand-50)] p-3">
                  <p className="text-xs font-semibold text-[var(--color-fg-tertiary)]">{k('ak.pg.you')}</p>
                  <p className="whitespace-pre-wrap break-words text-sm text-[var(--color-fg-primary)]" data-testid="ak-pg-turn-question">{turn.question}</p>
                </div>
                <div className="max-w-[85%] rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] p-3 shadow-[var(--shadow-sm)]" data-testid="ak-pg-turn-reply" data-kind={reply?.kind ?? 'error'}>
                  <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--color-fg-tertiary)]">{k('ak.pg.flexi')}
                    {reply && <Badge tone="gray">{kx('ak.kind.', reply.kind)}</Badge>}</p>
                  {turn.error ? <p className="text-sm text-[var(--color-error-700)]" role="alert">{turn.error}</p> : reply && (
                    <div lang={reply.locale}>
                      {reply.notice && <p className="mt-1 text-xs italic text-[var(--color-fg-tertiary)]" data-testid="ak-pg-turn-notice">{reply.notice}</p>}
                      <p className="mb-1 flex flex-wrap gap-1" data-testid="ak-pg-turn-tags"><Badge tone="gray">{k('ak.pg.tag.simulated')}</Badge>{turn.result && <Badge tone={classTone(turn.result.customerDisplay.classification)}><span data-testid="ak-pg-turn-class" data-class={turn.result.customerDisplay.classification} data-customer-eligible={String(turn.result.customerDisplay.actualCustomerEligible)} title={kx('ak.class.why.', turn.result.customerDisplay.classification)}>{kx('ak.class.', turn.result.customerDisplay.classification)}</span></Badge>}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--color-fg-primary)]" data-testid="ak-pg-turn-text">{reply.text}</p>
                      {reply.options.length > 0 && (
                        <div className="mt-2">
                          <p className="text-xs font-semibold text-[var(--color-fg-tertiary)]">{k('ak.pg.choose')}</p>
                          <ul className="mt-1 flex flex-wrap gap-2" data-testid="ak-pg-turn-options">
                            {reply.options.map(o => <li key={o.articleKey}><Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => ask({ key: o.articleKey }, o.title)} data-testid="ak-pg-turn-option">{o.title}</Button></li>)}
                          </ul>
                        </div>
                      )}
                      {reply.actions.length > 0 && (
                        <div className="mt-2" data-testid="ak-pg-turn-actions">
                          <p className="text-xs text-[var(--color-fg-tertiary)]">{k('ak.pg.quick.note')}</p>
                          <ul className="mt-1 flex flex-wrap gap-1.5">{reply.actions.map(a => <li key={a}><Badge tone="brand">{a.replace(/_/g, ' ')}</Badge></li>)}</ul>
                        </div>
                      )}
                    </div>
                  )}
                  {turn.result && (
                    <Button type="button" size="sm" variant="ghost" className="mt-2" aria-expanded={open === turn.id} onClick={() => setOpen(open === turn.id ? null : turn.id)} data-testid="ak-pg-turn-details">
                      {open === turn.id ? k('ak.pg.details.hide') : k('ak.pg.details')}
                    </Button>
                  )}
                </div>
                {turn.result && open === turn.id && <div className="space-y-4" data-testid="ak-pg-turn-diagnostics"><Diagnostics r={turn.result} options={options} /></div>}
              </li>
            );
          })}
        </ol>
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); submit(); }} noValidate>
          <Field label={k('ak.pg.message')} error={need ? k('ak.pg.need') : undefined}><Textarea rows={2} value={text} onChange={e => setText(e.target.value)} maxLength={1000} data-testid="ak-pg-basic-query"
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} /></Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy} data-testid="ak-pg-basic-ask">{k('ak.pg.ask')}</Button>
            <Button type="button" variant="secondary" disabled={turns.length === 0 || busy} onClick={() => { setTurns([]); setOpen(null); }} data-testid="ak-pg-basic-reset">{k('ak.pg.reset')}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Only an actual customer-eligible reply is green. Synthetic and simulated results never are. */
const classTone = (c: EligibilityClass): 'success' | 'warning' | 'gray' => (c === 'customer_eligible' ? 'success' : c === 'eligible_under_simulated_conditions' || c === 'approved_but_restricted' ? 'warning' : 'gray');

export function Playground({ options }: { options: Options }) {
  const { k } = useAk();
  const [mode, setMode] = useState<'basic' | 'advanced'>('basic');
  return (
    <div className="space-y-5" data-testid="ak-playground" data-mode={mode}>
      <Alert tone="warning"><strong data-testid="ak-pg-label">{k('ak.pg.label')}</strong> <span data-testid="ak-pg-deterministic">{k('ak.pg.deterministic')}</span> <span>{k('ak.pg.intro')}</span></Alert>
      <p className={muted} data-testid="ak-pg-views">{k('ak.pg.views')}</p>
      <div role="group" aria-label={k('ak.pg.mode')} data-testid="ak-pg-mode">
        <Segmented value={mode} options={[['basic', k('ak.pg.mode.basic')], ['advanced', k('ak.pg.mode.advanced')]]} onChange={v => setMode(v as 'basic' | 'advanced')} />
      </div>
      {/* Both stay mounted so switching modes loses nothing. */}
      <div hidden={mode !== 'basic'}><Basic options={options} /></div>
      <div hidden={mode !== 'advanced'}><Advanced options={options} /></div>
    </div>
  );
}
