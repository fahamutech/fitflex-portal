'use client';
// Commercial Management Centre: partners, the simulator, cohorts, arrangements, overrides, approvals and history.
// Every action here creates a REQUEST. Nothing changes until a different person approves it.
import { ReactNode, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import {
  Arrangement, Cohort, commercialApi, CommercialEvent, CommercialRequest, Feature, PartnerRow, PartnerType, Plan, Simulation, SUBJECT_OF, SubjectType,
} from '@/lib/partner-commercial';
import { Alert, Badge, Button, Card, CardContent, Checkbox, EmptyState, Field, Input, Select, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import {
  day, dayTime, fromDateField, Loadable, PartnerPicker, refusal, RequestDialog, row, StateBadge, tableHead, td, th, tzs, useCom, versionChoices, WarningList, windowText,
} from './common';
import { DatesCard } from './sections-insights';
import { ArrangementAmendDialog, ArrangementEndDialog, CohortEditDialog, FeatureGrantPicker, GrantTerms, RequestSummary } from './extras';

export type Subject = { subjectType: SubjectType; subjectId: string; name: string; partnerType: PartnerType };
const PARTNER_TYPES: PartnerType[] = ['gym', 'trainer', 'vendor'];
const CHARGES = ['plan', 'addon', 'usage', 'one_time'] as const;
const sectionTitle = 'text-base font-semibold text-[var(--color-fg-primary)]';
const show = (tc: (k: string) => string, v: unknown) => (v === true ? tc('com.yes') : v === false ? tc('com.no') : v === -1 ? tc('com.unlimited') : v === null || v === undefined ? '—' : String(v));

/* ── Partner subscriptions: find a partner ─────────────────────────────────── */

export function PartnersSection({ onOpen }: { onOpen: (s: Subject) => void }) {
  const pick = (p: PartnerRow) => onOpen({ subjectType: p.subjectType, subjectId: p.subjectId, name: p.name, partnerType: p.partnerType });
  return <Card><CardContent><PartnerPicker onPick={pick} autoSearch /></CardContent></Card>;
}

/* ── Simulator (and the place a partner's access is managed from) ──────────── */

type SimData = { sim: Simulation; plans: Plan[]; features: Feature[]; cohorts: Cohort[] };

export function SimulatorSection({ subject, onPick }: { subject: Subject | null; onPick: (s: Subject | null) => void }) {
  const { token, tc, locale, canPrepare } = useCom();
  const [at, setAt] = useState('');
  const [preview, setPreview] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: 'grant' } | { kind: 'override' } | { kind: 'arrangement' } | { kind: 'cohort' }
    | { kind: 'extend'; id: string } | { kind: 'cancel'; id: string } | { kind: 'revoke'; id: string } | { kind: 'endArr'; a: Arrangement } | { kind: 'amend'; a: Arrangement } | { kind: 'removeMember'; id: string; protected: boolean }
    | { kind: 'owner'; gymId: string } | null>(null);
  if (!token) return null;
  if (!subject) {
    return (
      <Card><CardContent className="space-y-4">
        <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="com-sim-pick">{tc('com.sim.pick')}</p>
        <PartnerPicker onPick={p => onPick({ subjectType: p.subjectType, subjectId: p.subjectId, name: p.name, partnerType: p.partnerType })} />
      </CardContent></Card>
    );
  }
  return (
    <Loadable<SimData> tc={tc} testId="com-sim" deps={[token, subject.subjectType, subject.subjectId, at, preview]}
      load={async () => {
        const [sim, plans, features, cohorts] = await Promise.all([
          commercialApi.simulate(token, subject.subjectType, subject.subjectId, { at: at ? fromDateField(at) ?? undefined : undefined, previewVersionId: preview || undefined }),
          commercialApi.plans(token), commercialApi.features(token), commercialApi.cohorts(token),
        ]);
        return { sim, plans: plans.plans, features: features.features, cohorts: cohorts.cohorts };
      }}>
      {({ sim, plans, features, cohorts }, reload) => {
        const sent = () => { setDialog(null); setNotice(tc('com.sent')); reload(); };
        const close = () => setDialog(null);
        const myFeatures = features.filter(f => f.partnerTypes.includes(subject.partnerType) && f.status === 'active');
        const sourceText = (f: Simulation['features'][number]) => `${tc(`com.source.${f.source.source}`)}${f.source.via ? ` · ${tc(`com.via.${f.source.via}`)}` : ''}`;
        const actions = (children: ReactNode) => (canPrepare ? <div className="flex flex-wrap justify-end gap-2">{children}</div> : null);
        return (
          <div className="space-y-4" data-testid="com-sim-view">
            <Alert tone="info"><span data-testid="com-sim-readonly">{tc('com.sim.readOnly')}</span></Alert>
            {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
            <Card>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-[var(--color-fg-primary)]" data-testid="com-sim-name">{sim.partner.name}</h2>
                    <p className="text-sm text-[var(--color-fg-tertiary)]">{tc(`com.subject.${sim.partner.subjectType}`)}{sim.partner.email ? ` · ${sim.partner.email}` : ''}</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => onPick(null)} data-testid="com-sim-change">{tc('com.partners.find')}</Button>
                </div>
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.sim.billing')}</dt><dd className="text-sm font-medium">{tc(`com.subject.${sim.partner.subjectType}`)}</dd></div>
                  <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.sim.account')}</dt><dd className="break-all text-sm font-medium" data-testid="com-sim-account">{sim.billingAccountId ?? tc('com.sim.noAccount')}</dd></div>
                  <div>
                    <dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.sim.plan')}</dt>
                    <dd className="text-sm font-medium" data-testid="com-sim-plan">{tc('com.sim.planLine', { name: sim.plan.name, n: sim.plan.version })} <Badge tone="gray">{tc(`com.source.${sim.plan.source.source}`)}</Badge></dd>
                    <dd className="text-xs text-[var(--color-fg-tertiary)]" data-testid="com-sim-price">{sim.plan.priceTzs > 0 ? tc('com.sim.listPrice', { price: `${tzs(sim.plan.priceTzs, locale)} · ${tc(`com.period.${sim.plan.billingPeriod}`)}` }) : tc('com.plans.free')}</dd>
                  </div>
                </dl>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={tc('com.sim.at')}><Input type="date" value={at} onChange={e => setAt(e.target.value)} data-testid="com-sim-at" /></Field>
                  <Field label={tc('com.sim.preview')}>
                    <Select value={preview} onChange={e => setPreview(e.target.value)} data-testid="com-sim-preview">
                      <option value="">{tc('com.sim.previewNone')}</option>
                      {versionChoices(plans, subject.partnerType, { retired: true, drafts: true }).map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                    </Select>
                  </Field>
                </div>
                {sim.preview && <Alert tone="warning"><span data-testid="com-sim-previewing">{tc('com.sim.previewing', { plan: sim.preview.planKey, n: sim.preview.version })}</span></Alert>}
                {actions(<>
                  <Button size="sm" onClick={() => setDialog({ kind: 'grant' })} data-testid="com-sim-grant">{tc('com.sim.grant')}</Button>
                  <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'override' })} data-testid="com-sim-override">{tc('com.sim.override')}</Button>
                  <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'cohort' })} data-testid="com-sim-cohort">{tc('com.sim.addCohort')}</Button>
                  <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'arrangement' })} data-testid="com-sim-arrangement">{tc('com.sim.arrange')}</Button>
                </>)}
              </CardContent>
            </Card>

            {sim.dates && <DatesCard dates={sim.dates as unknown as Record<string, string | null>} subject={subject} onSent={sent} />}

            {sim.conflicts.length > 0 && (
              <Alert tone="warning">
                <p className="font-semibold">{tc('com.sim.conflicts')}</p>
                <ul className="mt-1 list-disc pl-5 font-normal" data-testid="com-sim-conflicts">{sim.conflicts.map((c, i) => <li key={`${c.code}-${i}`}>{tc(`com.conflict.${c.code}`)}</li>)}</ul>
              </Alert>
            )}

            <Card>
              <CardContent className="overflow-x-auto p-0">
                <h3 className={`${sectionTitle} px-4 pt-4`}>{tc('com.sim.features')}</h3>
                <table className="mt-2 w-full text-sm" data-testid="com-sim-features">
                  <thead className={tableHead}><tr><th scope="col" className={th}>{tc('com.sim.col.feature')}</th><th scope="col" className={th}>{tc('com.sim.col.value')}</th><th scope="col" className={th}>{tc('com.sim.col.source')}</th></tr></thead>
                  <tbody>
                    {sim.features.map(f => (
                      <tr key={f.key} className={row} data-testid={`com-sim-feature-${f.key}`}>
                        <td className={td}><span className="font-medium text-[var(--color-fg-primary)]">{f.nameEn}</span> <span className="font-mono text-xs text-[var(--color-fg-tertiary)]">{f.key}</span></td>
                        <td className={`${td} tabular-nums`} data-testid={`com-sim-value-${f.key}`}>
                          {f.type === 'boolean' ? <Badge tone={f.value ? 'success' : 'gray'}>{tc(f.value ? 'com.yes' : 'com.no')}</Badge> : f.unlimited ? tc('com.unlimited') : `${f.value}${f.unit ? ` · ${f.unit}` : ''}`}
                        </td>
                        <td className={`${td} text-xs text-[var(--color-fg-tertiary)]`}>{sourceText(f)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <SimList title={tc('com.sim.subscriptions')} testId="com-sim-subscriptions" empty={!sim.subscriptions.length}>
              {sim.subscriptions.map(s => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid={`com-sim-sub-${s.id}`}>
                  <div className="min-w-0 text-sm">
                    <span className="font-medium">{s.plan ? `${s.plan.name} v${s.plan.version}` : '—'}</span> <Badge tone="gray">{tc(`com.grant.${s.source}`).split(' (')[0]}</Badge> <StateBadge state={s.state} tc={tc} />
                    <div className="text-xs text-[var(--color-fg-tertiary)]">{windowText(s.startsAt, s.endsAt, locale, tc)}</div>
                  </div>
                  {(s.state === 'in_force' || s.state === 'scheduled') && actions(<>
                    {s.endsAt && <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'extend', id: s.id })} data-testid={`com-sub-extend-${s.id}`}>{tc('com.sim.extend')}</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'cancel', id: s.id })} data-testid={`com-sub-cancel-${s.id}`}>{tc('com.sim.cancelSub')}</Button>
                  </>)}
                </li>
              ))}
            </SimList>

            <SimList title={tc('com.sim.cohorts')} testId="com-sim-cohorts" empty={!sim.cohorts.length}>
              {sim.cohorts.map(m => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 text-sm"><span className="font-medium">{m.name}</span> {m.protected && <Badge tone="brand">{tc('com.cohort.protected')}</Badge>} <StateBadge state={m.state} tc={tc} />
                    <div className="text-xs text-[var(--color-fg-tertiary)]">{windowText(m.startsAt, m.endsAt, locale, tc)}</div></div>
                  {m.state !== 'ended' && actions(<Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'removeMember', id: m.id, protected: m.protected === true })} data-testid={`com-member-remove-${m.id}`}>{tc('com.sim.removeMember')}</Button>)}
                </li>
              ))}
            </SimList>

            <SimList title={tc('com.sim.arrangements')} testId="com-sim-arrangements" empty={!sim.arrangements.length}>
              {sim.arrangements.map(a => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <ArrangementLine a={a} />
                  {a.status === 'approved' && a.scope === 'account' && actions(<>
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'amend', a })} data-testid={`com-arr-amend-${a.id}`}>{tc('com.arr.amend')}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'endArr', a })} data-testid={`com-arr-end-${a.id}`}>{tc('com.sim.endArr')}</Button>
                  </>)}
                </li>
              ))}
            </SimList>

            {sim.commercialTerms.length > 0 && (
              <SimList title={tc('com.sim.terms')} testId="com-sim-terms" empty={false}>
                {sim.commercialTerms.map(t => (
                  <li key={t.arrangementId} className="px-4 py-3 text-sm">
                    <span className="font-medium">{tc(`com.arr.kind.${t.kind}`)}</span>{typeof t.terms.percent === 'number' ? ` ${t.terms.percent}%` : ''} · {(t.terms.charges as string[] | undefined)?.map(c => tc(`com.arr.charge.${c}`)).join(', ')}
                    <div className="text-xs text-[var(--color-fg-tertiary)]">{windowText(t.startsAt, t.endsAt, locale, tc)}</div>
                  </li>
                ))}
              </SimList>
            )}

            <SimList title={tc('com.sim.overrides')} testId="com-sim-overrides" empty={!sim.overrides.length}>
              {sim.overrides.map(o => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid={`com-sim-override-${o.id}`}>
                  <div className="min-w-0 text-sm"><span className="font-mono text-xs">{o.key}</span> = <span className="font-medium">{show(tc, o.value)}</span> <StateBadge state={o.state} tc={tc} />
                    <div className="text-xs text-[var(--color-fg-tertiary)]">{windowText(o.startsAt, o.expiresAt, locale, tc)} · {o.reason}</div></div>
                  {(o.state === 'in_force' || o.state === 'scheduled') && actions(<Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'revoke', id: o.id })} data-testid={`com-override-revoke-${o.id}`}>{tc('com.sim.revoke')}</Button>)}
                </li>
              ))}
            </SimList>

            {sim.gyms.length > 0 && (
              <SimList title={tc('com.sim.gyms')} testId="com-sim-gyms" empty={false}>
                {sim.gyms.map(g => (
                  <li key={g.gymId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 text-sm"><span className="font-medium">{g.name}</span> <Badge tone={g.billedToThisOwner ? 'success' : 'gray'}>{tc(g.billedToThisOwner ? 'com.sim.gymBilled' : 'com.sim.gymNotBilled')}</Badge>
                      <div className="text-xs text-[var(--color-fg-tertiary)]">{tc(`com.basis.${g.basis}`)}</div></div>
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'owner', gymId: g.gymId })} data-testid={`com-gym-owner-${g.gymId}`}>{tc('com.sim.billingOwner')}</Button>
                  </li>
                ))}
              </SimList>
            )}

            {sim.pendingRequests.length > 0 && (
              <SimList title={tc('com.sim.pending')} testId="com-sim-pending" empty={false}>
                {sim.pendingRequests.map(r => <li key={r.id} className="px-4 py-3 text-sm"><span className="font-medium">{tc(`com.kind.${r.kind}`)}</span> · {r.reason}</li>)}
              </SimList>
            )}

            {dialog?.kind === 'grant' && <GrantDialog subject={subject} plans={plans} onClose={close} onSent={sent} />}
            {dialog?.kind === 'override' && <OverrideDialog subject={subject} features={myFeatures} onClose={close} onSent={sent} />}
            {dialog?.kind === 'arrangement' && <ArrangementDialog subject={subject} plans={plans} cohorts={cohorts} features={features} onClose={close} onSent={sent} />}
            {dialog?.kind === 'cohort' && <AddMemberDialog subject={subject} cohorts={cohorts.filter(c => c.status === 'active' && c.partnerTypes.includes(subject.partnerType))} onClose={close} onSent={sent} />}
            {dialog?.kind === 'extend' && <DateRequest title={tc('com.extend.title')} kind="subscription_extend" label={tc('com.extend.ends')} required payload={d => ({ subscriptionId: dialog.id, endsAt: d })} onClose={close} onSent={sent} />}
            {dialog?.kind === 'cancel' && <DateRequest title={tc('com.cancel.title')} kind="subscription_cancel" label={tc('com.cancel.ends')} payload={d => ({ subscriptionId: dialog.id, endsAt: d })} onClose={close} onSent={sent} />}
            {dialog?.kind === 'endArr' && <ArrangementEndDialog arrangement={dialog.a} onClose={close} onSent={sent} />}
            {dialog?.kind === 'amend' && <ArrangementAmendDialog arrangement={dialog.a} features={myFeatures} onClose={close} onSent={sent} />}
            {dialog?.kind === 'revoke' && <RequestDialog title={tc('com.kind.override_revoke')} kind="override_revoke" payload={() => ({ overrideId: dialog.id })} onClose={close} onSent={sent} />}
            {dialog?.kind === 'removeMember' && <MemberRemoveDialog memberId={dialog.id} isProtected={dialog.protected} onClose={close} onSent={sent} />}
            {dialog?.kind === 'owner' && <BillingOwnerDialog gymId={dialog.gymId} onClose={close} onSent={sent} />}
          </div>
        );
      }}
    </Loadable>
  );
}

function SimList({ title, children, empty, testId }: { title: string; children: ReactNode; empty: boolean; testId: string }) {
  const { tc } = useCom();
  return (
    <Card>
      <CardContent className="p-0">
        <h3 className={`${sectionTitle} px-4 pt-4`}>{title}</h3>
        {empty ? <p className="px-4 pb-4 pt-1 text-sm text-[var(--color-fg-tertiary)]">{tc('com.none')}</p> : <ul className="mt-2 divide-y divide-[var(--color-border-secondary)]" data-testid={testId}>{children}</ul>}
      </CardContent>
    </Card>
  );
}

function ArrangementLine({ a }: { a: Arrangement }) {
  const { tc, locale } = useCom();
  return (
    <div className="min-w-0 text-sm">
      <span className="font-medium">{a.title}</span> <Badge tone="gray">{tc(`com.arr.kind.${a.kind}`)}</Badge> {a.protected && <Badge tone="brand">{tc('com.cohort.protected')}</Badge>} {a.state && <StateBadge state={a.state} tc={tc} />}
      <div className="text-xs text-[var(--color-fg-tertiary)]">
        {a.window?.waitingFor ? tc(`com.arr.waiting.${a.window.waitingFor}`) : windowText(a.window?.startsAt ?? a.startsAt, a.window?.endsAt ?? a.endsAt, locale, tc)}
        {a.cohortKey ? ` · ${a.cohortKey}` : ''}{a.agreementRef ? ` · ${a.agreementRef}` : ''}
      </div>
    </div>
  );
}

/** A request whose only field is a date. */
function DateRequest({ title, kind, label, payload, onClose, onSent, required = false }: { title: string; kind: string; label: string; payload: (iso: string | null) => Record<string, unknown>; onClose: () => void; onSent: () => void; required?: boolean }) {
  const [date, setDate] = useState('');
  return (
    <RequestDialog title={title} kind={kind} valid={!required || Boolean(date)} payload={() => payload(fromDateField(date))} onClose={onClose} onSent={onSent}>
      <Field label={label} required={required}><Input type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="com-request-date" /></Field>
    </RequestDialog>
  );
}

function GrantDialog({ subject, plans, onClose, onSent }: { subject: Subject; plans: Plan[]; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const [source, setSource] = useState('comp');
  const choices = versionChoices(plans, subject.partnerType, { retired: source === 'grandfathered' });
  const [version, setVersion] = useState('');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [agreement, setAgreement] = useState('');
  const picked = choices.some(c => c.id === version) ? version : '';
  return (
    <RequestDialog title={tc('com.grant.title', { name: subject.name })} kind="subscription_grant" note={tc('com.grant.note')} valid={Boolean(picked) && (source !== 'promo' || Boolean(ends))}
      payload={() => ({ subjectType: subject.subjectType, subjectId: subject.subjectId, planVersionId: picked, source, startsAt: fromDateField(starts), endsAt: fromDateField(ends), agreementRef: agreement.trim() || undefined })}
      onClose={onClose} onSent={onSent}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('com.grant.source')} required>
          <Select value={source} onChange={e => setSource(e.target.value)} data-testid="com-grant-source">
            {(['comp', 'promo', 'grandfathered'] as const).map(s => <option key={s} value={s}>{tc(`com.grant.${s}`)}</option>)}
          </Select>
        </Field>
        <Field label={tc('com.grant.version')} required>
          <Select value={picked} onChange={e => setVersion(e.target.value)} data-testid="com-grant-version">
            <option value="">—</option>
            {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label={tc('com.grant.starts')} hint={tc('com.now')}><Input type="date" value={starts} onChange={e => setStarts(e.target.value)} data-testid="com-grant-starts" /></Field>
        <Field label={tc('com.grant.ends')} required={source === 'promo'}><Input type="date" value={ends} onChange={e => setEnds(e.target.value)} data-testid="com-grant-ends" /></Field>
      </div>
      <Field label={tc('com.grant.agreement')}><Input value={agreement} maxLength={120} onChange={e => setAgreement(e.target.value)} data-testid="com-grant-agreement" /></Field>
    </RequestDialog>
  );
}

function OverrideDialog({ subject, features, onClose, onSent }: { subject: Subject; features: Feature[]; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const usable = features.filter(f => f.availability === 'implemented');
  const [key, setKey] = useState(usable[0]?.key ?? '');
  const f = usable.find(x => x.key === key);
  const [bool, setBool] = useState('on');
  const [limit, setLimit] = useState('');
  const [starts, setStarts] = useState('');
  const [expires, setExpires] = useState('');
  const isLimit = f?.entitlementType === 'limit';
  const limitOk = limit.trim() !== '' && Number.isInteger(Number(limit)) && Number(limit) >= -1;
  return (
    <RequestDialog title={tc('com.ovr.title', { name: subject.name })} kind="override_grant" valid={Boolean(f) && (!isLimit || limitOk)}
      payload={() => ({ subjectType: subject.subjectType, subjectId: subject.subjectId, key: `${isLimit ? 'limit' : 'feature'}:${key}`, value: isLimit ? Number(limit) : bool === 'on', startsAt: fromDateField(starts), expiresAt: fromDateField(expires) })}
      onClose={onClose} onSent={onSent}>
      <Field label={tc('com.ovr.feature')} required>
        <Select value={key} onChange={e => setKey(e.target.value)} data-testid="com-override-feature">
          {usable.map(x => <option key={x.key} value={x.key}>{x.nameEn} ({x.key})</option>)}
        </Select>
      </Field>
      {isLimit ? (
        <Field label={tc('com.ovr.limit')} required><Input type="number" min={-1} step={1} value={limit} onChange={e => setLimit(e.target.value)} data-testid="com-override-limit" /></Field>
      ) : (
        <Field label={tc('com.ovr.value')} required>
          <Select value={bool} onChange={e => setBool(e.target.value)} data-testid="com-override-value"><option value="on">{tc('com.yes')}</option><option value="off">{tc('com.no')}</option></Select>
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('com.ovr.starts')} hint={tc('com.now')}><Input type="date" value={starts} onChange={e => setStarts(e.target.value)} /></Field>
        <Field label={tc('com.ovr.expires')}><Input type="date" value={expires} onChange={e => setExpires(e.target.value)} data-testid="com-override-expires" /></Field>
      </div>
    </RequestDialog>
  );
}

function AddMemberDialog({ subject, cohorts, cohort, onClose, onSent }: { subject: Subject | null; cohorts: Cohort[]; cohort?: Cohort; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const [cohortId, setCohortId] = useState(cohort?.id ?? cohorts[0]?.id ?? '');
  const [who, setWho] = useState<Subject | null>(subject);
  const [evidence, setEvidence] = useState('');
  const chosen = cohort ?? cohorts.find(c => c.id === cohortId);
  return (
    <RequestDialog title={chosen ? tc('com.cohort.add.title', { cohort: chosen.name }) : tc('com.sim.addCohort')} kind="cohort_member_add" valid={Boolean(chosen && who)}
      payload={() => ({ cohortId: chosen!.id, subjectType: who!.subjectType, subjectId: who!.subjectId, evidenceRef: evidence.trim() || undefined })} onClose={onClose} onSent={onSent}>
      {!cohort && (
        <Field label={tc('com.arr.field.cohort')} required>
          <Select value={cohortId} onChange={e => setCohortId(e.target.value)} data-testid="com-member-cohort">
            {!cohorts.length && <option value="">—</option>}
            {cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      )}
      {!subject && (who
        ? <p className="text-sm">{tc('com.arr.field.partner')}: <span className="font-medium" data-testid="com-member-picked">{who.name}</span> <button type="button" className="underline" onClick={() => setWho(null)}>{tc('com.partners.find')}</button></p>
        : <PartnerPicker onPick={p => setWho({ subjectType: p.subjectType, subjectId: p.subjectId, name: p.name, partnerType: p.partnerType })} />)}
      <Field label={tc('com.cohort.add.evidence')} hint={tc('com.cohort.add.evidenceHint')}><Input value={evidence} maxLength={120} onChange={e => setEvidence(e.target.value)} data-testid="com-member-evidence" /></Field>
    </RequestDialog>
  );
}

/** Leaving a cohort. A protected cohort needs the document that allows it. */
function MemberRemoveDialog({ memberId, isProtected, onClose, onSent }: { memberId: string; isProtected: boolean; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const [doc, setDoc] = useState('');
  return (
    <RequestDialog title={tc('com.member.remove.title')} kind="cohort_member_remove" valid={!isProtected || Boolean(doc.trim())}
      payload={() => ({ memberId, documentRef: doc.trim() || undefined })} onClose={onClose} onSent={onSent}>
      {isProtected && <Alert tone="warning">{tc('com.arr.protectedNote')}</Alert>}
      <Field label={tc('com.arr.field.document')} hint={tc('com.arr.field.documentHint')} required={isProtected}><Input value={doc} maxLength={120} onChange={e => setDoc(e.target.value)} data-testid="com-request-document" /></Field>
    </RequestDialog>
  );
}

function ArrangementDialog({ subject, plans, cohorts, features: registry, cohort, onClose, onSent }: { subject: Subject | null; plans: Plan[]; cohorts: Cohort[]; features: Feature[]; cohort?: Cohort; onClose: () => void; onSent: () => void }) {
  const { tc } = useCom();
  const [scope, setScope] = useState<'account' | 'cohort'>(cohort || !subject ? 'cohort' : 'account');
  const [cohortId, setCohortId] = useState(cohort?.id ?? cohorts[0]?.id ?? '');
  const [kind, setKind] = useState('fee_exemption');
  const [title, setTitle] = useState('');
  const [version, setVersion] = useState('');
  const [grant, setGrant] = useState<GrantTerms>({ features: {}, limits: {} });
  const [charges, setCharges] = useState<string[]>(['plan']);
  const [percent, setPercent] = useState('');
  const [basis, setBasis] = useState('fixed');
  const [startsAt, setStartsAt] = useState('');
  const [offset, setOffset] = useState('0');
  const [duration, setDuration] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [agreement, setAgreement] = useState('');
  const [prot, setProt] = useState(false);
  const chosenCohort = cohort ?? cohorts.find(c => c.id === cohortId);
  const partnerType = scope === 'account' ? subject?.partnerType ?? null : chosenCohort?.partnerTypes.length === 1 ? chosenCohort.partnerTypes[0] : null;
  const planKind = kind === 'plan_grant' || kind === 'grandfather';
  const choices = versionChoices(plans, partnerType, { retired: kind === 'grandfather' }).filter(c => scope === 'account' || !chosenCohort || chosenCohort.partnerTypes.includes(c.partnerType));
  const terms = (): Record<string, unknown> => {
    if (planKind) return { planVersionId: version };
    if (kind === 'feature_grant') return grant;
    return kind === 'discount' ? { percent: Number(percent), charges } : { charges };
  };
  const valid = Boolean(title.trim()) && (scope === 'account' ? Boolean(subject) : Boolean(chosenCohort)) && (!planKind || Boolean(version)) && (basis !== 'fixed' || Boolean(startsAt))
    && (kind !== 'discount' || (Number.isInteger(Number(percent)) && Number(percent) >= 1 && Number(percent) <= 100)) && (kind !== 'feature_grant' || Object.keys(grant.features).length + Object.keys(grant.limits).length > 0);
  return (
    <RequestDialog title={tc('com.arr.title')} kind="arrangement_create" valid={valid} note={kind === 'fee_exemption' || kind === 'discount' ? tc('com.arr.noCharge') : undefined}
      payload={() => ({
        scope, ...(scope === 'account' ? { subjectType: subject!.subjectType, subjectId: subject!.subjectId } : { cohortId: chosenCohort!.id }), kind, title: title.trim(), terms: terms(),
        startBasis: basis, startsAt: basis === 'fixed' ? fromDateField(startsAt) : null, startOffsetDays: basis === 'fixed' ? 0 : Number(offset) || 0,
        durationDays: duration.trim() ? Number(duration) : null, endsAt: fromDateField(endsAt), agreementRef: agreement.trim() || undefined, protected: prot,
      })} onClose={onClose} onSent={onSent}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!cohort && subject && (
          <Field label={tc('com.arr.field.scope')}>
            <Select value={scope} onChange={e => setScope(e.target.value as 'account' | 'cohort')} data-testid="com-arr-scope">
              <option value="account">{tc('com.arr.scope.account')}: {subject.name}</option>
              <option value="cohort">{tc('com.arr.scope.cohort')}</option>
            </Select>
          </Field>
        )}
        {scope === 'cohort' && !cohort && (
          <Field label={tc('com.arr.field.cohort')} required>
            <Select value={cohortId} onChange={e => setCohortId(e.target.value)} data-testid="com-arr-cohort">
              {!cohorts.length && <option value="">—</option>}
              {cohorts.filter(c => c.status === 'active').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label={tc('com.arr.field.kind')} required>
          <Select value={kind} onChange={e => setKind(e.target.value)} data-testid="com-arr-kind">
            {(['fee_exemption', 'discount', 'plan_grant', 'grandfather', 'feature_grant'] as const).map(k => <option key={k} value={k}>{tc(`com.arr.kind.${k}`)}</option>)}
          </Select>
        </Field>
        <Field label={tc('com.arr.field.title')} required><Input value={title} maxLength={120} onChange={e => setTitle(e.target.value)} data-testid="com-arr-title" /></Field>
      </div>
      {planKind && (
        <Field label={tc('com.arr.field.version')} required>
          <Select value={version} onChange={e => setVersion(e.target.value)} data-testid="com-arr-version"><option value="">—</option>{choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
        </Field>
      )}
      {kind === 'feature_grant' && (
        <FeatureGrantPicker features={registry} partnerTypes={scope === 'account' ? (subject ? [subject.partnerType] : null) : chosenCohort?.partnerTypes ?? null} value={grant} onChange={setGrant} />
      )}
      {(kind === 'fee_exemption' || kind === 'discount') && (
        <fieldset>
          <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.arr.field.charges')}</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {CHARGES.map(c => <Checkbox key={c} checked={charges.includes(c)} onChange={() => setCharges(x => (x.includes(c) ? x.filter(y => y !== c) : [...x, c]))} label={tc(`com.arr.charge.${c}`)} />)}
          </div>
        </fieldset>
      )}
      {kind === 'discount' && <Field label={tc('com.arr.field.percent')} required><Input type="number" min={1} max={100} value={percent} onChange={e => setPercent(e.target.value)} data-testid="com-arr-percent" /></Field>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('com.arr.field.basis')}>
          <Select value={basis} onChange={e => setBasis(e.target.value)} data-testid="com-arr-basis">
            {(['fixed', 'activation', 'verification', 'registration', 'commercial_launch'] as const).map(b => <option key={b} value={b}>{tc(`com.arr.basis.${b}`)}</option>)}
          </Select>
        </Field>
        {basis === 'fixed'
          ? <Field label={tc('com.arr.field.startsAt')} required><Input type="date" value={startsAt} onChange={e => setStartsAt(e.target.value)} data-testid="com-arr-starts" /></Field>
          : <Field label={tc('com.arr.field.offset')}><Input type="number" min={0} value={offset} onChange={e => setOffset(e.target.value)} /></Field>}
        <Field label={tc('com.arr.field.duration')}><Input type="number" min={1} value={duration} onChange={e => setDuration(e.target.value)} data-testid="com-arr-duration" /></Field>
        <Field label={tc('com.arr.field.endsAt')}><Input type="date" value={endsAt} onChange={e => setEndsAt(e.target.value)} data-testid="com-arr-ends" /></Field>
        <Field label={tc('com.arr.field.agreement')}><Input value={agreement} maxLength={120} onChange={e => setAgreement(e.target.value)} data-testid="com-arr-agreement" /></Field>
      </div>
      <Checkbox checked={prot} onChange={() => setProt(v => !v)} label={tc('com.arr.field.protected')} />
    </RequestDialog>
  );
}

function BillingOwnerDialog({ gymId, onClose, onSent }: { gymId: string; onClose: () => void; onSent: () => void }) {
  const { token, tc, locale, canPrepare } = useCom();
  const [owner, setOwner] = useState('');
  const [asking, setAsking] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  if (!token) return null;
  if (asking && owner) {
    return (
      <RequestDialog title={tc('com.owner.change')} kind="billing_owner_set" effectiveField note={tc('com.owner.note')} payload={() => ({ gymId, ownerUserId: owner, ...(reviewed ? { commitmentsReviewed: true } : {}) })} onClose={onClose} onSent={onSent}>
        <Checkbox checked={reviewed} onChange={() => setReviewed(v => !v)} label={tc('com.owner.reviewed')} description={tc('com.owner.reviewedHint')} data-testid="com-owner-reviewed" />
      </RequestDialog>
    );
  }
  return (
    <Dialog open onClose={onClose} title={tc('com.sim.billingOwner')} size="lg" testId="com-owner-dialog">
      <Loadable tc={tc} deps={[gymId]} load={() => commercialApi.gymBillingOwner(token, gymId)}>
        {b => (
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.owner.note')}</p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.owner.current')}</dt><dd className="text-sm font-medium" data-testid="com-owner-current">{b.billingOwnerName ?? '—'} <Badge tone="gray">{tc(`com.basis.${b.basis}`)}</Badge></dd></div>
              <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tc('com.owner.payout')}</dt><dd className="text-sm font-medium">{b.owners.find(o => o.id === b.payoutOwnerId)?.name ?? '—'}</dd></div>
            </dl>
            <div>
              <h3 className="text-sm font-semibold">{tc('com.owner.history')}</h3>
              {!b.history.length ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.owner.noHistory')}</p> : (
                <ul className="mt-1 divide-y divide-[var(--color-border-secondary)] text-sm" data-testid="com-owner-history">
                  {b.history.map(h => <li key={h.id} className="py-2"><span className="font-medium">{h.ownerName}</span> · {windowText(h.startsAt, h.endsAt, locale, tc)}<div className="text-xs text-[var(--color-fg-tertiary)]">{h.reason}</div></li>)}
                </ul>
              )}
            </div>
            {canPrepare && b.owners.length > 1 && (
              <Field label={tc('com.owner.new')}>
                <Select value={owner} onChange={e => setOwner(e.target.value)} data-testid="com-owner-new">
                  <option value="">—</option>
                  {b.owners.filter(o => !(b.basis === 'designated' && o.id === b.billingOwnerId)).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </Select>
              </Field>
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>{tc('com.close')}</Button>
              {canPrepare && b.owners.length > 1 && <Button disabled={!owner} onClick={() => setAsking(true)} data-testid="com-owner-change">{tc('com.owner.change')}</Button>}
            </DialogFooter>
          </div>
        )}
      </Loadable>
    </Dialog>
  );
}

/* ── Cohorts ──────────────────────────────────────────────────────────────── */

export function CohortsSection() {
  const { token, tc, locale, canPrepare } = useCom();
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'edit'; cohort: Cohort } | { kind: 'member'; cohort: Cohort } | { kind: 'arrangement'; cohort: Cohort } | { kind: 'remove'; id: string; protected: boolean } | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-cohorts" deps={[token]} load={async () => ({ ...(await commercialApi.cohorts(token)), plans: (await commercialApi.plans(token)).plans, features: (await commercialApi.features(token)).features })}>
      {(data, reload) => {
        const done = (text: string) => { setDialog(null); setNotice(text); reload(); };
        return (
          <div className="space-y-4">
            {!canPrepare && <Alert tone="info">{tc('com.readOnly')}</Alert>}
            {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
            {canPrepare && <div className="flex justify-end"><Button size="sm" onClick={() => setDialog({ kind: 'new' })} data-testid="com-cohort-new"><Plus className="h-4 w-4" />{tc('com.cohort.new')}</Button></div>}
            {!data.cohorts.length && <EmptyState title={tc('com.cohort.empty')} />}
            {data.cohorts.map(c => (
              <Card key={c.id} data-testid={`com-cohort-${c.key}`}>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className={sectionTitle}>{c.name} <span className="font-mono text-xs font-normal text-[var(--color-fg-tertiary)]">{c.key}</span></h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-fg-tertiary)]">
                        <Badge tone="gray">{tc(`com.cohort.kind.${c.kind}`)}</Badge>
                        {c.protected && <Badge tone="brand">{tc('com.cohort.protected')}</Badge>}
                        {c.status === 'retired' && <StateBadge state="retired" tc={tc} />}
                        <span>{c.partnerTypes.map(p => tc(`com.pt.${p}`)).join(', ')}</span>
                        <span>{tc('com.cohort.priority', { n: c.priority })}</span>
                        <span data-testid={`com-cohort-members-${c.key}`}>{tc('com.cohort.members', { n: c.members ?? 0 })}</span>
                        <span>{tc('com.cohort.arrangements', { n: c.arrangements ?? 0 })}</span>
                      </div>
                      {c.description && <p className="mt-1 text-sm text-[var(--color-fg-tertiary)]">{c.description}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} data-testid={`com-cohort-open-${c.key}`}>{tc('com.cohort.detail')}</Button>
                      {canPrepare && <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'edit', cohort: c })} data-testid={`com-cohort-edit-${c.key}`} aria-label={`${tc('com.cohort.edit')}: ${c.name}`}>{tc('com.cohort.edit')}</Button>}
                      {canPrepare && c.status === 'active' && <>
                        <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'member', cohort: c })} data-testid={`com-cohort-add-${c.key}`}>{tc('com.cohort.addMember')}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'arrangement', cohort: c })} data-testid={`com-cohort-arr-${c.key}`}>{tc('com.arr.new')}</Button>
                      </>}
                    </div>
                  </div>
                  {open === c.id && (
                    <Loadable tc={tc} deps={[c.id, notice]} load={() => commercialApi.cohort(token, c.id)}>
                      {detail => (
                        <div className="space-y-3 border-t border-[var(--color-border-secondary)] pt-3" data-testid={`com-cohort-detail-${c.key}`}>
                          {!detail.members.length ? <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.cohort.noMembers')}</p> : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-sm">
                                <thead className={tableHead}><tr>{(['partner', 'window', 'state'] as const).map(k => <th key={k} scope="col" className={th}>{tc(`com.cohort.col.${k}`)}</th>)}<th scope="col" className={th} /></tr></thead>
                                <tbody>
                                  {detail.members.map(m => (
                                    <tr key={m.id} className={row}>
                                      <td className={td}>{m.name ?? m.subjectId}</td>
                                      <td className={`${td} text-xs`}>{windowText(m.startsAt, m.endsAt, locale, tc)}</td>
                                      <td className={td}><StateBadge state={m.state} tc={tc} /></td>
                                      <td className={`${td} text-right`}>{canPrepare && m.state !== 'ended' && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'remove', id: m.id, protected: c.protected })}>{tc('com.sim.removeMember')}</Button>}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                          {detail.arrangements.length > 0 && <ul className="divide-y divide-[var(--color-border-secondary)]">{detail.arrangements.map(a => <li key={a.id} className="py-2"><ArrangementLine a={a} /></li>)}</ul>}
                        </div>
                      )}
                    </Loadable>
                  )}
                </CardContent>
              </Card>
            ))}
            {dialog?.kind === 'new' && <CohortDialog kinds={data.kinds} onClose={() => setDialog(null)} onSaved={() => done(tc('com.saved'))} />}
            {dialog?.kind === 'member' && <AddMemberDialog subject={null} cohorts={[]} cohort={dialog.cohort} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />}
            {dialog?.kind === 'arrangement' && <ArrangementDialog subject={null} plans={data.plans} cohorts={data.cohorts} features={data.features} cohort={dialog.cohort} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />}
            {dialog?.kind === 'edit' && <CohortEditDialog cohort={dialog.cohort} onClose={() => setDialog(null)} onSaved={() => done(tc('com.saved'))} />}
            {dialog?.kind === 'remove' && <MemberRemoveDialog memberId={dialog.id} isProtected={dialog.protected} onClose={() => setDialog(null)} onSent={() => done(tc('com.sent'))} />}
          </div>
        );
      }}
    </Loadable>
  );
}

function CohortDialog({ kinds, onClose, onSaved }: { kinds: string[]; onClose: () => void; onSaved: () => void }) {
  const { token, tc } = useCom();
  const [f, setF] = useState({ key: '', name: '', description: '', kind: 'custom', partnerTypes: ['gym'] as PartnerType[], priority: '0', protected: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await commercialApi.createCohort(token, { key: f.key.trim(), name: f.name.trim(), description: f.description.trim() || null, kind: f.kind, partnerTypes: f.partnerTypes, priority: Number(f.priority) || 0, protected: f.protected });
      onSaved();
    } catch (err) { setError(refusal(tc, err)); setBusy(false); }
  };
  const toggle = (p: PartnerType) => setF(x => ({ ...x, partnerTypes: x.partnerTypes.includes(p) ? x.partnerTypes.filter(y => y !== p) : [...x.partnerTypes, p] }));
  return (
    <Dialog open onClose={onClose} title={tc('com.cohort.new')} size="lg" testId="com-cohort-dialog">
      <form onSubmit={save} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="com-form-error">{error}</span></Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('com.cohort.field.key')} hint={tc('com.plans.field.keyHint')} required><Input value={f.key} pattern="[a-z0-9_]{2,60}" onChange={e => setF({ ...f, key: e.target.value })} data-testid="com-cohort-key" /></Field>
          <Field label={tc('com.cohort.field.name')} required><Input value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} data-testid="com-cohort-name" /></Field>
          <Field label={tc('com.cohort.field.kind')}>
            <Select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })} data-testid="com-cohort-kind">{kinds.map(k => <option key={k} value={k}>{tc(`com.cohort.kind.${k}`)}</option>)}</Select>
          </Field>
          <Field label={tc('com.cohort.field.priority')} hint={tc('com.cohort.field.priorityHint')}><Input type="number" min={0} max={1000} value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })} data-testid="com-cohort-priority" /></Field>
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tc('com.cohort.field.partnerTypes')}</legend>
          <div className="mt-2 flex flex-wrap gap-4">{PARTNER_TYPES.map(p => <Checkbox key={p} checked={f.partnerTypes.includes(p)} onChange={() => toggle(p)} label={tc(`com.pt.${p}`)} />)}</div>
        </fieldset>
        <Field label={tc('com.cohort.field.description')}><Textarea rows={2} maxLength={300} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field>
        <div>
          <Checkbox checked={f.protected} onChange={() => setF(x => ({ ...x, protected: !x.protected }))} label={tc('com.cohort.protected')} />
          <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{tc('com.cohort.protectedHint')}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={!f.key.trim() || !f.name.trim() || !f.partnerTypes.length} data-testid="com-cohort-save">{tc('com.save')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/* ── Arrangements ─────────────────────────────────────────────────────────── */

export function ArrangementsSection() {
  const { token, tc, canPrepare } = useCom();
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'end'; a: Arrangement } | { kind: 'amend'; a: Arrangement } | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-arrangements" deps={[token]}
      load={async () => { const [a, c, p, f] = await Promise.all([commercialApi.arrangements(token), commercialApi.cohorts(token), commercialApi.plans(token), commercialApi.features(token)]); return { ...a, cohorts: c.cohorts, plans: p.plans, features: f.features }; }}>
      {(data, reload) => {
        const sent = () => { setDialog(null); setNotice(tc('com.sent')); reload(); };
        return (
          <div className="space-y-4">
            {!canPrepare && <Alert tone="info">{tc('com.readOnly')}</Alert>}
            {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
            <Alert tone="info">{tc('com.arr.noCharge')}</Alert>
            {canPrepare && <div className="flex justify-end"><Button size="sm" onClick={() => setDialog({ kind: 'new' })} data-testid="com-arr-new"><Plus className="h-4 w-4" />{tc('com.arr.new')}</Button></div>}
            {!data.items.length ? <EmptyState title={tc('com.arr.empty')} /> : (
              <Card><CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm" data-testid="com-arrangements-table">
                  <thead className={tableHead}><tr>{(['title', 'for', 'state'] as const).map(k => <th key={k} scope="col" className={th}>{tc(`com.arr.col.${k}`)}</th>)}<th scope="col" className={th} /></tr></thead>
                  <tbody>
                    {data.items.map(a => (
                      <tr key={a.id} className={row} data-testid={`com-arr-row-${a.id}`}>
                        <td className={td}><ArrangementLine a={{ ...a, state: undefined }} /></td>
                        <td className={td}>{a.scope === 'cohort' ? `${tc('com.arr.scope.cohort')}: ${a.cohortName ?? a.cohortKey}` : a.partnerName ?? a.subjectId}</td>
                        <td className={td}>{a.state && <StateBadge state={a.state} tc={tc} />}</td>
                        <td className={`${td} text-right`}>{canPrepare && a.status === 'approved' && (
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'amend', a })} data-testid={`com-arr-amend-${a.id}`}>{tc('com.arr.amend')}</Button>
                            <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'end', a })} data-testid={`com-arr-end-${a.id}`}>{tc('com.sim.endArr')}</Button>
                          </div>
                        )}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent></Card>
            )}
            {dialog?.kind === 'new' && <ArrangementDialog subject={null} plans={data.plans} cohorts={data.cohorts} features={data.features} onClose={() => setDialog(null)} onSent={sent} />}
            {dialog?.kind === 'end' && <ArrangementEndDialog arrangement={dialog.a} onClose={() => setDialog(null)} onSent={sent} />}
            {dialog?.kind === 'amend' && <ArrangementAmendDialog arrangement={dialog.a} features={data.features} onClose={() => setDialog(null)} onSent={sent} />}
          </div>
        );
      }}
    </Loadable>
  );
}

/* ── Overrides ────────────────────────────────────────────────────────────── */

export function OverridesSection({ onOpen }: { onOpen: (s: Subject) => void }) {
  const { token, tc, locale, canPrepare } = useCom();
  const [state, setState] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<string | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-overrides" deps={[token, state]} load={() => commercialApi.overrides(token, state || undefined)}>
      {(data, reload) => (
        <div className="space-y-4">
          {notice && <Alert tone="success"><span data-testid="com-notice">{notice}</span></Alert>}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-48">
              <Field label={tc('com.ovr.col.state')}>
                <Select value={state} onChange={e => setState(e.target.value)} data-testid="com-overrides-state">
                  <option value="">{tc('com.ovr.all')}</option>
                  {(['in_force', 'scheduled', 'expired', 'revoked'] as const).map(s => <option key={s} value={s}>{tc(`com.state.${s}`)}</option>)}
                </Select>
              </Field>
            </div>
            <p className="max-w-md text-sm text-[var(--color-fg-tertiary)]">{tc('com.sim.pick')}</p>
          </div>
          {!data.items.length ? <EmptyState title={tc('com.ovr.empty')} /> : (
            <Card><CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm" data-testid="com-overrides-table">
                <thead className={tableHead}><tr>{(['partner', 'key', 'value', 'window', 'state'] as const).map(k => <th key={k} scope="col" className={th}>{tc(`com.ovr.col.${k}`)}</th>)}<th scope="col" className={th} /></tr></thead>
                <tbody>
                  {data.items.map(o => (
                    <tr key={o.id} className={row} data-testid={`com-override-row-${o.id}`}>
                      <td className={td}>
                        <button type="button" className="text-left font-medium underline-offset-2 hover:underline" onClick={() => o.subjectType && o.subjectId && onOpen({ subjectType: o.subjectType, subjectId: o.subjectId, name: o.partnerName ?? o.subjectId, partnerType: (Object.keys(SUBJECT_OF) as PartnerType[]).find(p => SUBJECT_OF[p] === o.subjectType)! })}>{o.partnerName ?? o.subjectId}</button>
                        <div className="text-xs text-[var(--color-fg-tertiary)]">{o.reason}</div>
                      </td>
                      <td className={`${td} font-mono text-xs`}>{o.key}</td>
                      <td className={td}>{show(tc, o.value)}</td>
                      <td className={`${td} text-xs`}>{windowText(o.startsAt, o.expiresAt, locale, tc)}</td>
                      <td className={td}><StateBadge state={o.state} tc={tc} /></td>
                      <td className={`${td} text-right`}>{canPrepare && (o.state === 'in_force' || o.state === 'scheduled') && <Button size="sm" variant="ghost" onClick={() => setRevoke(o.id)} data-testid={`com-override-revoke-${o.id}`}>{tc('com.sim.revoke')}</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent></Card>
          )}
          {revoke && <RequestDialog title={tc('com.kind.override_revoke')} kind="override_revoke" payload={() => ({ overrideId: revoke })} onClose={() => setRevoke(null)} onSent={() => { setRevoke(null); setNotice(tc('com.sent')); reload(); }} />}
        </div>
      )}
    </Loadable>
  );
}

/* ── Approvals ────────────────────────────────────────────────────────────── */

export function ApprovalsSection({ onChanged }: { onChanged: () => void }) {
  const { token, tc, locale, canApprove, userId } = useCom();
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [deciding, setDeciding] = useState<{ request: CommercialRequest; decision: 'approve' | 'reject' } | null>(null);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-approvals" deps={[token, filter]} load={() => commercialApi.requests(token, { status: filter === 'pending' ? 'pending' : undefined, limit: 100 })}>
      {(data, reload) => {
        const after = (text: string) => { setDeciding(null); setNotice({ tone: 'success', text }); reload(); onChanged(); };
        const withdraw = async (r: CommercialRequest) => {
          try { await commercialApi.withdraw(token, r.id); after(tc('com.appr.done.withdraw')); } catch (e) { setNotice({ tone: 'error', text: refusal(tc, e) }); }
        };
        return (
          <div className="space-y-4">
            {notice && <Alert tone={notice.tone}><span data-testid="com-approval-notice">{notice.text}</span></Alert>}
            {!canApprove && <Alert tone="info">{tc('com.appr.noScope')}</Alert>}
            <Tabs idBase="com-appr" label={tc('com.tab.approvals')} value={filter} onChange={setFilter} items={[{ key: 'pending', label: tc('com.appr.pending') }, { key: 'all', label: tc('com.appr.all') }]} />
            {!data.items.length && <EmptyState title={tc(filter === 'pending' ? 'com.appr.empty' : 'com.appr.emptyAll')} />}
            <ul className="space-y-3" data-testid="com-approvals-list">
              {data.items.map((r) => {
                const own = r.requestedBy === userId;
                return (
                  <li key={r.id}>
                    <Card data-testid={`com-request-${r.id}`}>
                      <CardContent className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className={sectionTitle}>{tc(`com.kind.${r.kind}`)} <StateBadge state={r.status} tc={tc} /></h2>
                            <p className="mt-0.5 text-sm text-[var(--color-fg-tertiary)]">{tc('com.appr.by', { who: r.requestedByName ?? r.requestedBy, date: dayTime(r.requestedAt, locale) })}{r.effectiveFrom ? ` · ${tc('com.appr.effective', { date: day(r.effectiveFrom, locale) })}` : ''}</p>
                            {r.decidedBy && <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.appr.decided', { status: tc(`com.state.${r.status}`), who: r.decidedByName ?? r.decidedBy, date: dayTime(r.decidedAt, locale) })}{r.decisionNote ? ` · ${r.decisionNote}` : ''}</p>}
                          </div>
                          {r.status === 'pending' && (
                            <div className="flex flex-wrap gap-2">
                              {own
                                ? <Button size="sm" variant="secondary" onClick={() => void withdraw(r)} data-testid={`com-request-withdraw-${r.id}`}>{tc('com.appr.withdraw')}</Button>
                                : canApprove && <>
                                  <Button size="sm" onClick={() => setDeciding({ request: r, decision: 'approve' })} data-testid={`com-request-approve-${r.id}`}>{tc('com.appr.approve')}</Button>
                                  <Button size="sm" variant="secondary" onClick={() => setDeciding({ request: r, decision: 'reject' })} data-testid={`com-request-reject-${r.id}`}>{tc('com.appr.reject')}</Button>
                                </>}
                            </div>
                          )}
                        </div>
                        <p className="text-sm"><span className="font-medium">{tc('com.reason')}:</span> {r.reason}</p>
                        <RequestSummary request={r} />
                        {r.status === 'pending' && own && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid={`com-request-own-${r.id}`}>{tc('com.appr.own')}</p>}
                        {r.status === 'pending' && <WarningList warnings={r.warnings} tc={tc} />}
                        <details className="text-sm">
                          <summary className="cursor-pointer text-[var(--color-fg-secondary)]">{tc('com.appr.details')}</summary>
                          <pre className="mt-2 max-h-64 overflow-auto rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] p-3 text-xs" data-testid={`com-request-payload-${r.id}`}>{JSON.stringify(r.status === 'approved' ? { before: r.before, after: r.after } : r.payload, null, 2)}</pre>
                        </details>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
            {deciding && <DecisionDialog request={deciding.request} decision={deciding.decision} onClose={() => setDeciding(null)} onDone={() => after(tc(`com.appr.done.${deciding.decision}`))} />}
          </div>
        );
      }}
    </Loadable>
  );
}

function DecisionDialog({ request, decision, onClose, onDone }: { request: CommercialRequest; decision: 'approve' | 'reject'; onClose: () => void; onDone: () => void }) {
  const { token, tc } = useCom();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (decision === 'reject' && !note.trim()) { setError(tc('com.reasonRequired')); return; }
    setBusy(true); setError(null);
    try { await commercialApi.decide(token, request.id, decision, note.trim() || undefined); onDone(); } catch (err) { setError(refusal(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={`${tc(decision === 'approve' ? 'com.appr.approveTitle' : 'com.appr.rejectTitle')}: ${tc(`com.kind.${request.kind}`)}`} size="md" testId="com-decision-dialog">
      <form onSubmit={go} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="com-decision-error">{error}</span></Alert>}
        {decision === 'approve' && <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('com.appr.approveBody')}</p>}
        {decision === 'approve' && <WarningList warnings={request.warnings} tc={tc} />}
        <Field label={tc(decision === 'reject' ? 'com.appr.rejectNote' : 'com.appr.note')} required={decision === 'reject'}>
          <Textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} data-testid="com-decision-note" />
        </Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" variant={decision === 'reject' ? 'destructive' : 'primary'} loading={busy} data-testid="com-decision-confirm">{tc(decision === 'approve' ? 'com.appr.approve' : 'com.appr.reject')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/* ── Audit history ────────────────────────────────────────────────────────── */

export function HistorySection() {
  const { token, tc, locale } = useCom();
  const [extra, setExtra] = useState<CommercialEvent[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  if (!token) return null;
  return (
    <Loadable tc={tc} testId="com-history" deps={[token]} load={() => commercialApi.events(token, { limit: 50 })}>
      {(first) => {
        const items = [...first.items, ...extra];
        const next = cursor === undefined ? first.nextCursor : cursor;
        const more = async () => { const r = await commercialApi.events(token, { limit: 50, cursor: next ?? undefined }); setExtra(x => [...x, ...r.items]); setCursor(r.nextCursor); };
        return (
          <div className="space-y-4">
            <div className="flex justify-end"><Link href="/admin/audit" className="text-sm font-medium text-[var(--color-brand-700)] underline-offset-4 hover:underline">{tc('com.hist.auditLink')}</Link></div>
            {!items.length ? <EmptyState title={tc('com.hist.empty')} /> : (
              <Card><CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm" data-testid="com-history-table">
                  <thead className={tableHead}><tr>{(['when', 'what', 'who', 'reason'] as const).map(k => <th key={k} scope="col" className={th}>{tc(`com.hist.col.${k}`)}</th>)}</tr></thead>
                  <tbody>
                    {items.map(e => (
                      <tr key={e.id} className={row} data-testid={`com-event-${e.kind}`}>
                        <td className={`${td} whitespace-nowrap text-xs`}>{dayTime(e.at, locale)}</td>
                        <td className={td}><span className="font-medium">{e.kind.replace(/_/g, ' ')}</span><div className="font-mono text-xs text-[var(--color-fg-tertiary)]">{e.entityType} · {e.entityId}</div></td>
                        <td className={`${td} text-xs`}>{e.actor === 'system' ? tc('com.hist.system') : e.actorName ?? e.actor}{e.approver ? ` / ${e.approverName ?? e.approver}` : ''}</td>
                        <td className={`${td} text-xs`}>{e.reason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent></Card>
            )}
            {next && <div className="flex justify-center"><Button variant="secondary" size="sm" onClick={() => void more()} data-testid="com-history-more">{tc('com.hist.more')}</Button></div>}
          </div>
        );
      }}
    </Loadable>
  );
}
