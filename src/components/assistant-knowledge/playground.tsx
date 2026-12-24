'use client';
// Flexi · AI Assistant Management (AI-2C): the knowledge testing playground. It asks the server's deterministic
// retrieval what Flexi WOULD say to a made-up caller. No AI model is connected. Every assumption travels in the one
// request and is forgotten after it: no switch, product, permission or article is changed, no member record is read,
// nothing is sent and nothing is paid. Match points are shown as points, never as a probability.
import { useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, Field, FormSection, Input, KeyValueList, Select, Table, TBody, Td, Textarea, Th, THead, Tr } from '@/components/shared';
import { knowledgeApi, Options, Simulation, SimulationRequest } from '@/lib/assistant-knowledge';
import { errorText, LangBadge, muted, sectionTitle, useAk } from './common';

const KINDS = ['answer', 'clarify', 'say_more', 'no_answer', 'sign_in_required', 'not_for_role', 'not_available', 'unavailable_now', 'unsupported', 'handoff'];
type Tri = '' | 'yes' | 'no';
const tri = (v: Tri) => (v === '' ? undefined : v === 'yes');

export function Playground({ options }: { options: Options }) {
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
      ...(simProduct && (simClass || simLevel) ? { products: { [simProduct]: { ...(simClass ? { classification: simClass } : {}), ...(simLevel ? { confirmationLevel: simLevel } : {}) } } } : {}),
      ...(tri(pilot) !== undefined ? { pilotMember: tri(pilot) } : {}), ...(tri(eligible) !== undefined ? { eligible: tri(eligible) } : {}),
      ...(tri(commercial) !== undefined ? { commerciallyAvailable: tri(commercial) } : {}),
    };
    setBusy(true);
    try {
      const out = await knowledgeApi.simulate(ak.token, { query: query.trim(), locale, as: signedIn ? role : 'guest', ...(product ? { filters: { productKey: product } } : {}), ...(Object.keys(assume).length ? { assume } : {}) });
      setResult(out); setAsked({ kind: expectKind, key: expectKey.trim() });
    } catch (e) { setResult(null); setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  const triSelect = (label: string, value: Tri, set: (v: Tri) => void, testId: string, yes = k('ak.yes'), no = k('ak.no')) => (
    <Field label={label}><Select value={value} onChange={e => set(e.target.value as Tri)} data-testid={testId}><option value="">{k('ak.pg.asReal')}</option><option value="yes">{yes}</option><option value="no">{no}</option></Select></Field>
  );
  const productName = (key: string | null | undefined) => (key ? options.products.find(p => p.key === key)?.name ?? key : '');
  const r = result;
  const reply = r?.proposedCustomerResponse;
  const others = r ? r.candidates.filter(c => !(r.matched && c.articleKey === r.matched.articleKey)) : [];
  const checks: [string, string, string, boolean][] = !r || !asked ? [] : [
    ...(asked.kind ? [[k('ak.pg.cmp.kind'), kx('ak.kind.', asked.kind), kx('ak.kind.', reply!.kind), asked.kind === reply!.kind] as [string, string, string, boolean]] : []),
    ...(asked.key ? [[k('ak.pg.cmp.article'), asked.key, r.matched?.articleKey ?? k('ak.none'), asked.key === r.matched?.articleKey] as [string, string, string, boolean]] : []),
  ];
  return (
    <div className="space-y-5" data-testid="ak-playground">
      <Alert tone="warning"><strong data-testid="ak-pg-label">{k('ak.pg.label')}</strong> <span>{k('ak.pg.intro')}</span></Alert>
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
                  { label: k('ak.pg.display'), value: <span data-testid="ak-pg-display" data-eligible={r.customerDisplay.eligible}>{r.customerDisplay.eligible ? k('ak.yes') : k('ak.no')}</span> },
                  { label: k('ak.pg.replyLanguage'), value: reply.locale.toUpperCase() },
                  { label: k('ak.pg.notice'), value: reply.notice ?? k('ak.none') },
                  { label: k('ak.pg.clarify'), value: reply.options.length ? String(reply.options.length) : k('ak.none') },
                  { label: k('ak.pg.actions'), value: reply.actions.length ? reply.actions.join(', ') : k('ak.none') },
                  { label: k('ak.pg.fallback'), value: <span data-testid="ak-pg-fallback">{reply.kind === 'handoff' || reply.actions.some(a => /support/i.test(a)) ? k('ak.yes') : k('ak.no')}</span> },
                ]} />
              </CardContent></Card>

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
