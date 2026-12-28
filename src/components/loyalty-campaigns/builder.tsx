'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Button, Card, CardContent, Field, Input, Radio, Segmented, Select, Spinner, Textarea } from '@/components/shared';
import {
  blankForm, bodyOf, campaignApi, costPlan, editableTerms, fieldLabelKey, formatTzs, formFrom, rejectionOf, REVISABLE, sameForm, TEMPLATE_VALUES, TEMPLATES, unsaved,
  type Audience, type Bi, type Campaign, type FieldError, type Form, type Settings, type TemplateKey,
} from '@/lib/loyalty-campaigns';
import { explain, fieldError, fmtTime, useTx, type Tx } from './common';
import { MemberPreviewPanel } from './preview';

const STEPS = ['start', 'basics', 'who', 'reward', 'dates', 'preview'] as const;
type Step = typeof STEPS[number];
/** Which step shows a server field (for "take me to the problem"). */
const STEP_OF: Record<string, Step> = {
  objective: 'start', name: 'basics', description: 'basics', eligibleCategories: 'who', passVisitsRequired: 'who', passWindowDays: 'who', welcomeCredits: 'who',
  stampsRequired: 'reward', rewardName: 'reward', rewardDescription: 'reward', rewardValidityDays: 'reward', terms: 'reward', rewardType: 'reward',
  inventoryTotal: 'dates', startsAt: 'dates', endsAt: 'dates', estimatedCostTzs: 'dates',
};

/**
 * M7-2 items 3–18: the step-by-step builder. Progressive disclosure: one subject per step, sensible defaults within the
 * server's limits, the rarely changed Pass settings behind a "change" link. Every save goes to the server with the
 * version it was based on; a refused or failed save keeps the form in this browser for recovery.
 */
export function Builder({ gymId, campaignId, settings, onBack, onSaved, onDone, focusField = null }: {
  gymId: string; campaignId: string | null; settings: Settings; onBack: () => void; onSaved: (id: string) => void; onDone: (id: string) => void;
  /** D-R129: the field a required change names; the builder opens its step and repeats what FitFlex asked. */
  focusField?: string | null;
}) {
  const { token, locale } = useApp(); const tx = useTx();
  const [id, setId] = useState<string | null>(campaignId);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [form, setForm] = useState<Form | null>(campaignId ? null : blankForm(settings));
  const [server, setServer] = useState<Form | null>(null); // the form as the server last had it
  const [version, setVersion] = useState<number | null>(null);
  const [step, setStep] = useState<Step>((focusField && STEP_OF[focusField]) || (campaignId ? 'basics' : 'start'));
  const [fields, setFields] = useState<FieldError[]>([]);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'warning'; text: string } | null>(null);
  const [conflict, setConflict] = useState(false); const [saving, setSaving] = useState(false); const [savedAt, setSavedAt] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<{ form: Form; savedAt: string } | null>(null);
  const [template, setTemplate] = useState<TemplateKey | null>(null); const [loadErr, setLoadErr] = useState<string | null>(null);
  const [notEditable, setNotEditable] = useState(false);
  // M7-3 item 9: preparing a change to approved terms. The first save creates the revision with its changes (the server
  // refuses an empty one); later saves edit that revision draft like any other.
  const [revising, setRevising] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstTerms = !campaign || campaign.status === 'draft'; // dates and inventory are set on the first terms only

  const loadLatest = useCallback(async (cid: string) => {
    if (!token) return;
    setLoadErr(null);
    try {
      const c = await campaignApi.detail(token, gymId, cid);
      const open = editableTerms(c);
      const canStart = !open && !c.openTerms && !!c.currentTerms && REVISABLE.includes(c.status) && !c.enrolmentClosed && !c.terminated
        && settings.you.capabilities.includes('campaign.manage');
      const t = open ?? (canStart ? c.currentTerms : null);
      setCampaign(c); setVersion(c.version); setRevising(canStart);
      if (!t) { setNotEditable(true); return; }
      const f = formFrom(c, t);
      setForm(f); setServer(f); setConflict(false);
      const u = unsaved.read(gymId, cid);
      setRecovery(u && !sameForm(u.form, f) ? { form: u.form, savedAt: u.savedAt } : null);
      if (u && sameForm(u.form, f)) unsaved.clear(gymId, cid);
    } catch (e) { setLoadErr(explain(e, tx).message); }
  }, [token, gymId, tx, settings]);
  useEffect(() => {
    if (campaignId) { void loadLatest(campaignId); return; }
    const u = unsaved.read(gymId, null);
    if (u) setRecovery({ form: u.form, savedAt: u.savedAt });
  }, [campaignId, gymId, loadLatest]);

  // Keep unsaved work in this browser (draft recovery, item 17).
  const dirty = !!form && (!server || !sameForm(form, server));
  useEffect(() => {
    if (!form || !dirty || recovery) return;
    const h = setTimeout(() => unsaved.write(gymId, id, form, version), 400);
    return () => clearTimeout(h);
  }, [form, dirty, gymId, id, version, recovery]);
  // After a step change the new step's heading takes focus (screen readers announce it). One frame later, so a step
  // picker (select) does not keep focus during its change event; and again if the heading is re-rendered before the
  // person does anything else (a slow load), so focus is never dropped onto the page body.
  const focusPending = useRef(false);
  const headingRef = useCallback((el: HTMLHeadingElement | null) => {
    heading.current = el;
    if (el && focusPending.current && document.activeElement !== el) requestAnimationFrame(() => { if (focusPending.current) el.focus(); });
  }, []);
  useEffect(() => {
    focusPending.current = true;
    const f = requestAnimationFrame(() => heading.current?.focus());
    const stop = () => { focusPending.current = false; };
    const t = setTimeout(() => {
      document.addEventListener('keydown', stop, { once: true, capture: true });
      document.addEventListener('pointerdown', stop, { once: true, capture: true });
    }, 0);
    return () => { cancelAnimationFrame(f); clearTimeout(t); document.removeEventListener('keydown', stop, true); document.removeEventListener('pointerdown', stop, true); };
  }, [step]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => (f ? { ...f, [k]: v } : f));
  const setBi = (k: 'name' | 'description' | 'rewardName' | 'rewardDescription' | 'terms', lang: keyof Bi, v: string) => setForm(f => (f ? { ...f, [k]: { ...f[k], [lang]: v } } : f));

  const save = async (): Promise<string | null> => {
    if (!token || !form) return null;
    setSaving(true); setMsg(null); setFields([]);
    try {
      const body = bodyOf(form, settings, { isNew: firstTerms });
      const c = revising && id ? (await campaignApi.revise(token, gymId, id, { ...body, version })).campaign
        : id ? await campaignApi.edit(token, gymId, id, { ...body, version }) : await campaignApi.create(token, gymId, body);
      if (revising) setRevising(false);
      const t = editableTerms(c);
      const f = t ? formFrom(c, t) : form;
      unsaved.clear(gymId, id); unsaved.clear(gymId, c.id);
      setCampaign(c); setVersion(c.version); setServer(f); setForm(f); setSavedAt(new Date().toISOString());
      if (!id) { setId(c.id); onSaved(c.id); }
      setMsg({ tone: 'success', text: tx('pc.b.saved') });
      return c.id;
    } catch (e) {
      const x = explain(e, tx);
      unsaved.write(gymId, id, form, version);
      if (x.code === 'version_conflict') setConflict(true);
      setFields(x.fields);
      setMsg({ tone: 'error', text: x.code === 'network' || x.code.startsWith('http_5') ? tx('pc.err.save') : x.fields.length ? tx('pc.b.fixFields') : x.message });
      const first = x.fields.map(f => STEP_OF[f.path.split('.')[0]]).find(Boolean);
      if (first) setStep(first);
      return null;
    } finally { setSaving(false); }
  };

  const applyTemplate = (k: TemplateKey | null) => {
    setTemplate(k);
    if (!k || !form) return;
    const v = TEMPLATE_VALUES[k];
    const audience: Audience = v.audience === 'both' && !(settings.availableCategories.includes('direct') && settings.availableCategories.includes('platform_pass')) ? 'direct' : v.audience;
    const start = new Date(`${form.startsAt}T00:00:00+03:00`);
    const end = new Date(+start + (v.days - 1) * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);
    setForm({ ...form, objective: v.objective, stampsRequired: String(v.stampsRequired), rewardValidityDays: String(v.rewardValidityDays), audience, endsAt: end });
  };

  if (loadErr) return <Alert tone="error">{loadErr} <Button size="sm" variant="secondary" className="ms-3" onClick={() => campaignId && void loadLatest(campaignId)}>{tx('pc.retry')}</Button></Alert>;
  if (notEditable) return <div className="space-y-3"><Alert tone="warning">{tx('pc.b.notEditable')}</Alert><Button variant="secondary" onClick={onBack}>{tx('pc.back')}</Button></div>;
  if (!form) return <div className="p-8"><Spinner /></div>;
  const n = STEPS.indexOf(step);
  // D-R129: what FitFlex asked for on the last rejected version, while it is newer than anything approved.
  // (Plain value, not a hook: this runs after the early returns above.)
  const lastRejected = [...(campaign?.termsVersions ?? [])].reverse().find(t => t.status === 'rejected');
  const asked = lastRejected && lastRejected.version > (campaign?.currentTerms?.version ?? 0) ? rejectionOf(lastRejected)?.requiredChanges ?? [] : [];
  const fe = (p: string) => fieldError(fields, p, tx);
  const go = async (to: Step) => {
    if (to === 'preview' && (dirty || !id)) { const ok = await save(); if (!ok) return; }
    setStep(to);
  };
  // D-R114: "Save and exit" keeps the work (a failed save stays here with its message) and returns to the campaigns.
  const saveAndExit = async () => {
    if (dirty || !id) { const ok = await save(); if (!ok) return; }
    onBack();
  };

  return (
    // Bottom space so the last field clears the action bar and the environment strip (D-R114).
    <div className="space-y-5 pb-[calc(var(--env-banner-h,0px)+1rem)]" data-testid="pc-builder">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="link" onClick={onBack}>← {tx('pc.back')}</Button>
      </div>
      <h1 className="text-2xl font-bold">{tx(campaign?.currentTerms ? 'pc.l.b.title' : campaignId || id ? 'pc.b.title.edit' : 'pc.b.title.new')}</h1>
      {campaign?.currentTerms && <Alert tone="info"><span data-testid="pc-b-revising">{tx('pc.l.b.revising')}</span></Alert>}

      <nav aria-label={tx('pc.b.steps')}>
        {/* D-R114: narrow screens get one compact progress line and a step picker instead of rows of buttons. */}
        <div className="space-y-2 sm:hidden" data-testid="pc-steps-compact">
          <p className="text-sm font-semibold" data-testid="pc-step-of">{tx('pc.b.stepOf', { n: n + 1, total: STEPS.length, name: tx(`pc.s.${step}`) })}</p>
          <div role="progressbar" aria-label={tx('pc.b.progress')} aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={n + 1}
            aria-valuetext={tx('pc.b.stepOf', { n: n + 1, total: STEPS.length, name: tx(`pc.s.${step}`) })}
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-secondary)]">
            <div className="h-full rounded-full bg-[var(--color-brand-600)]" style={{ width: `${((n + 1) / STEPS.length) * 100}%` }} />
          </div>
          <Field label={tx('pc.b.goto')}>
            <Select value={step} onChange={e => void go(e.target.value as Step)} data-testid="pc-step-select">
              {STEPS.map((s, i) => <option key={s} value={s}>{i + 1}. {tx(`pc.s.${s}`)}</option>)}
            </Select>
          </Field>
        </div>
        <ol className="hidden flex-wrap gap-2 sm:flex" data-testid="pc-steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" onClick={() => void go(s)} aria-current={s === step ? 'step' : undefined}
                className={`min-h-11 rounded-full px-3 py-1.5 text-sm font-medium ${s === step ? 'bg-[var(--color-brand-600)] text-white' : 'bg-[var(--color-bg-secondary)] text-[var(--color-fg-secondary)]'}`}>
                {i + 1}. {tx(`pc.s.${s}`)}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {recovery && <Alert tone="info"><div className="space-y-2" data-testid="pc-recover">
        <p className="font-semibold">{tx('pc.b.recover.title')}</p>
        <p>{tx('pc.b.recover.body', { time: fmtTime(recovery.savedAt, locale) })}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => { setForm(recovery.form); setRecovery(null); }} data-testid="pc-recover-use">{tx('pc.b.recover.use')}</Button>
          <Button size="sm" variant="secondary" onClick={() => { unsaved.clear(gymId, id); setRecovery(null); }}>{tx('pc.b.recover.discard')}</Button>
        </div>
      </div></Alert>}
      {conflict && <Alert tone="warning"><div className="space-y-2" data-testid="pc-conflict">
        <p className="font-semibold">{tx('pc.b.conflict.title')}</p><p>{tx('pc.b.conflict.body')}</p>
        <Button size="sm" onClick={() => id && void loadLatest(id)} data-testid="pc-conflict-load">{tx('pc.b.conflict.load')}</Button>
      </div></Alert>}
      {msg && <Alert tone={msg.tone}><span data-testid="pc-msg">{msg.text}</span></Alert>}
      {asked.filter(r => STEP_OF[r.field ?? ''] === step || (!r.field && step === 'basics')).map((r, i) => (
        <Alert key={i} tone="warning"><span data-testid="pc-asked" data-field={r.field ?? 'campaign'}>{tx('pc.rj.focus', { field: r.field ? tx(fieldLabelKey(r.field)) : tx('pc.rj.scope.campaign'), message: r.message })}</span></Alert>
      ))}

      {/* scroll-margin keeps a focused field above the phone action bar when the on-screen keyboard opens */}
      <Card><CardContent className="space-y-5 p-4 sm:p-6 [&_input]:scroll-mb-40 [&_select]:scroll-mb-40 [&_textarea]:scroll-mb-40">
        <p className="text-sm text-[var(--color-fg-quaternary)]">{tx('pc.b.step', { n: n + 1, total: STEPS.length })}</p>
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none" data-testid="pc-step-title">{tx(`pc.s.${step}`)}</h2>
        {step === 'start' && <StartStep form={form} set={set} settings={settings} template={template} applyTemplate={applyTemplate} tx={tx} />}
        {step === 'basics' && <div className="space-y-4">
          <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('pc.basics.lang')}</p>
          <BiField label={tx('pc.f.name')} hint={tx('pc.f.name.hint')} value={form.name} onChange={(l, v) => setBi('name', l, v)} max={settings.limits.nameMax} error={fe('name')} tx={tx} testId="pc-name" />
          <BiField label={tx('pc.f.description')} hint={tx('pc.f.description.hint')} value={form.description} onChange={(l, v) => setBi('description', l, v)} max={settings.limits.descriptionMax} error={fe('description')} tx={tx} multiline testId="pc-desc" />
        </div>}
        {step === 'who' && <WhoStep form={form} set={set} settings={settings} fe={fe} tx={tx} />}
        {step === 'reward' && <div className="space-y-4">
          <Field label={tx('pc.f.stamps')} hint={tx('pc.f.stamps.hint', { min: settings.limits.stampsRequired[0], max: settings.limits.stampsRequired[1] })} error={fe('stampsRequired')} required>
            <Input type="number" inputMode="numeric" min={settings.limits.stampsRequired[0]} max={settings.limits.stampsRequired[1]} value={form.stampsRequired} onChange={e => set('stampsRequired', e.target.value)} data-testid="pc-stamps" className="max-w-40" />
          </Field>
          <fieldset className="space-y-2"><legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{tx('pc.f.rewardType')}</legend>
            {settings.rewardTypes.map(rt => <Radio key={rt} name="pc-reward-type" checked readOnly label={tx(`pc.rt.${rt}`)} />)}
            <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.rewardType.rules')}</p>
          </fieldset>
          <BiField label={tx('pc.f.rewardName')} hint={tx('pc.f.rewardName.hint')} value={form.rewardName} onChange={(l, v) => setBi('rewardName', l, v)} max={settings.limits.nameMax} error={fe('rewardName')} tx={tx} testId="pc-reward" />
          <BiField label={tx('pc.f.rewardDescription')} hint={tx('pc.f.rewardDescription.hint')} value={form.rewardDescription} onChange={(l, v) => setBi('rewardDescription', l, v)} max={settings.limits.descriptionMax} error={fe('rewardDescription')} tx={tx} multiline testId="pc-reward-desc" />
          <Field label={tx('pc.f.validity')} hint={tx('pc.f.validity.hint', { min: settings.limits.rewardValidityDays[0], max: settings.limits.rewardValidityDays[1] })} error={fe('rewardValidityDays')} required>
            <Input type="number" inputMode="numeric" value={form.rewardValidityDays} onChange={e => set('rewardValidityDays', e.target.value)} data-testid="pc-validity" className="max-w-40" />
          </Field>
          <BiField label={tx('pc.f.terms')} hint={tx('pc.f.terms.hint')} value={form.terms} onChange={(l, v) => setBi('terms', l, v)} max={settings.limits.termsMax} error={fe('terms')} tx={tx} multiline testId="pc-terms" />
        </div>}
        {step === 'dates' && <DatesStep form={form} set={set} settings={settings} firstTerms={firstTerms} fe={fe} tx={tx} locale={locale} />}
        {step === 'preview' && id && <MemberPreviewPanel gymId={gymId} campaignId={id} version={version} />}
      </CardContent></Card>

      {/* D-R114: Back / Continue stay in reach at every width (sticky, above the environment strip); saving sits below. */}
      <div className="sticky z-10 -mx-4 flex flex-nowrap items-center gap-3 border-t border-[var(--color-border-secondary)] bg-[var(--color-bg-primary)] px-4 py-3 sm:mx-0 sm:px-0"
        style={{ bottom: 'var(--env-banner-h, 0px)' }} data-testid="pc-actions">
        {n > 0 && <Button variant="secondary" className="min-h-11 min-w-0 flex-1 whitespace-normal sm:flex-none" onClick={() => void go(STEPS[n - 1])} data-testid="pc-prev">{tx('pc.b.prev')}</Button>}
        {n < STEPS.length - 1 && <Button className="min-h-11 min-w-0 flex-1 whitespace-normal sm:flex-none" onClick={() => void go(STEPS[n + 1])} loading={saving && STEPS[n + 1] === 'preview'} data-testid="pc-next">{tx('pc.b.next')}</Button>}
        {step === 'preview' && id && <Button className="min-h-11 min-w-0 flex-1 whitespace-normal sm:flex-none" onClick={() => onDone(id)} data-testid="pc-done">{tx('pc.b.continue')}</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-3" data-testid="pc-save-row">
        <Button variant="secondary" className="min-h-11" onClick={() => void save()} loading={saving} disabled={!dirty && !!id} data-testid="pc-save">{saving ? tx('pc.b.saving') : tx('pc.b.save')}</Button>
        <Button variant="ghost" className="min-h-11" onClick={() => void saveAndExit()} disabled={saving} data-testid="pc-save-exit">{tx('pc.b.saveExit')}</Button>
        <span className="text-xs text-[var(--color-fg-quaternary)]" aria-live="polite" data-testid="pc-save-state">
          {dirty ? tx('pc.b.unsavedChanges') : savedAt ? tx('pc.b.savedAt', { time: fmtTime(savedAt, locale) }) : ''}
        </span>
      </div>
    </div>
  );
}

function BiField({ label, hint, value, onChange, max, error, tx, multiline = false, testId }: {
  label: string; hint: string; value: Bi; onChange: (lang: keyof Bi, v: string) => void; max: number; error?: string; tx: Tx; multiline?: boolean; testId: string;
}) {
  const C = multiline ? Textarea : Input;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{label} <span aria-hidden="true" className="text-[var(--color-error-600)]">*</span></legend>
      <p className="text-xs text-[var(--color-fg-quaternary)]">{hint}</p>
      <div className="grid gap-3 md:grid-cols-2">
        {(['en', 'sw'] as const).map(l => (
          <Field key={l} label={`${tx(`pc.f.${l}`)}`} error={error && !value[l].trim() ? error : undefined} required>
            <C maxLength={max} value={value[l]} onChange={(e: { target: { value: string } }) => onChange(l, e.target.value)} data-testid={`${testId}-${l}`} {...(multiline ? { rows: 3 } : {})} />
          </Field>
        ))}
      </div>
      {error && value.en.trim() && value.sw.trim() ? <p className="text-xs text-[var(--color-error-700)]">{error}</p> : null}
    </fieldset>
  );
}

function StartStep({ form, set, settings, template, applyTemplate, tx }: {
  form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; settings: Settings; template: TemplateKey | null; applyTemplate: (k: TemplateKey | null) => void; tx: Tx;
}) {
  return (
    <div className="space-y-6">
      <Field label={tx('pc.start.goal')} hint={tx('pc.start.goal.hint')}>
        <Select value={form.objective} onChange={e => set('objective', e.target.value)} data-testid="pc-objective" className="max-w-md">
          <option value="">{tx('pc.start.goal.none')}</option>
          {settings.objectives.map(o => <option key={o} value={o}>{tx(`pc.obj.${o}`)}</option>)}
        </Select>
      </Field>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">{tx('pc.start.template')}</legend>
        <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.start.template.hint')}</p>
        <div className="grid gap-3 md:grid-cols-2" data-testid="pc-templates">
          <Radio name="pc-template" checked={!template} onChange={() => applyTemplate(null)} label={tx('pc.start.blank')} />
          {TEMPLATES.map(k => <Radio key={k} name="pc-template" checked={template === k} onChange={() => applyTemplate(k)} label={tx(`pc.tpl.${k}`)} description={tx(`pc.tpl.${k}.d`)} data-testid={`pc-tpl-${k}`} />)}
        </div>
        {template && <p className="text-sm" aria-live="polite">{tx('pc.tpl.chosen', { name: tx(`pc.tpl.${template}`) })}</p>}
      </fieldset>
    </div>
  );
}

function WhoStep({ form, set, settings, fe, tx }: { form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; settings: Settings; fe: (p: string) => string | undefined; tx: Tx }) {
  const can = (a: Audience) => (a === 'both' ? ['direct', 'platform_pass'] : [a]).every(c => settings.availableCategories.includes(c));
  const [more, setMore] = useState(false);
  const pass = form.audience !== 'direct';
  const stamps = Number(form.stampsRequired) || 0;
  const welcomeMax = Math.max(0, Math.min(settings.welcomeMax, stamps > 1 ? stamps - 1 : settings.welcomeMax));
  return (
    <div className="space-y-6">
      <fieldset className="space-y-2" aria-describedby="pc-who-err">
        <legend className="text-sm font-semibold">{tx('pc.who.title')}</legend>
        {(['direct', 'platform_pass', 'both'] as Audience[]).map(a => {
          const key = a === 'platform_pass' ? 'pass' : a;
          return <Radio key={a} name="pc-audience" value={a} checked={form.audience === a} disabled={!can(a)} onChange={() => set('audience', a)}
            label={tx(`pc.who.${key}`)} description={can(a) ? tx(`pc.who.${key}.d`) : tx('pc.who.notAllowed')} data-testid={`pc-aud-${a}`} />;
        })}
        {fe('eligibleCategories') && <p id="pc-who-err" className="text-xs text-[var(--color-error-700)]">{fe('eligibleCategories')}</p>}
      </fieldset>
      <div className="space-y-2 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4 text-sm" data-testid="pc-who-rules" aria-live="polite">
        {form.audience !== 'platform_pass' && <p>{tx('pc.who.direct.rule')}</p>}
        {pass && <p>{tx('pc.who.pass.rule', { visits: form.passVisitsRequired, days: form.passWindowDays })}</p>}
      </div>
      {pass && <div className="space-y-3">
        {!more ? <Button variant="link" onClick={() => setMore(true)} data-testid="pc-pass-more">{tx('pc.who.pass.more')}</Button> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tx('pc.f.passVisits')} error={fe('passVisitsRequired')}>
              <Select value={form.passVisitsRequired} onChange={e => set('passVisitsRequired', e.target.value)} data-testid="pc-pass-visits">
                {Array.from({ length: 10 }, (_, i) => String(i + 1)).map(v => <option key={v} value={v}>{v}</option>)}
              </Select>
            </Field>
            <Field label={tx('pc.f.passWindow')} error={fe('passWindowDays')}>
              <Select value={form.passWindowDays} onChange={e => set('passWindowDays', e.target.value)} data-testid="pc-pass-window">
                {settings.passWindows.map(d => <option key={d} value={String(d)}>{tx('pc.f.days', { n: d })}</option>)}
              </Select>
            </Field>
          </div>
        )}
      </div>}
      <section className="space-y-2" aria-labelledby="pc-welcome-h">
        <h3 id="pc-welcome-h" className="text-sm font-semibold">{tx('pc.welcome.title')}</h3>
        {settings.features.welcomeCredits ? <>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('pc.welcome.body', { max: welcomeMax })}</p>
          <Field label={tx('pc.f.welcome')} error={fe('welcomeCredits')}>
            <Select value={form.welcomeCredits} onChange={e => set('welcomeCredits', e.target.value)} data-testid="pc-welcome" className="max-w-40">
              {Array.from({ length: welcomeMax + 1 }, (_, i) => String(i)).map(v => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.welcome.example')}</p>
        </> : <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="pc-welcome-off">{tx('pc.welcome.off')}</p>}
      </section>
    </div>
  );
}

function DatesStep({ form, set, settings, firstTerms, fe, tx, locale }: {
  form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; settings: Settings; firstTerms: boolean; fe: (p: string) => string | undefined; tx: Tx; locale: string;
}) {
  const [percent, setPercent] = useState(50);
  const plan = useMemo(() => costPlan(Number(form.estimatedCostTzs), Number(form.inventoryTotal), percent), [form.estimatedCostTzs, form.inventoryTotal, percent]);
  return (
    <div className="space-y-6">
      <Field label={tx('pc.f.inventory')} hint={firstTerms ? tx('pc.f.inventory.hint') : tx('pc.f.inventory.locked')} error={fe('inventoryTotal')} required>
        <Input type="number" inputMode="numeric" value={form.inventoryTotal} disabled={!firstTerms} onChange={e => set('inventoryTotal', e.target.value)} data-testid="pc-inventory" className="max-w-40" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tx('pc.f.startsAt')} hint={firstTerms ? tx('pc.f.dates.hint', { days: settings.limits.maxCampaignDays }) : tx('pc.f.startsAt.locked')} error={fe('startsAt')} required>
          <Input type="date" value={form.startsAt} disabled={!firstTerms} onChange={e => set('startsAt', e.target.value)} data-testid="pc-start" />
        </Field>
        <Field label={tx('pc.f.endsAt')} error={fe('endsAt')} required>
          <Input type="date" value={form.endsAt} min={form.startsAt} onChange={e => set('endsAt', e.target.value)} data-testid="pc-end" />
        </Field>
      </div>
      <Field label={tx('pc.f.cost')} hint={tx('pc.f.cost.hint')} error={fe('estimatedCostTzs')} required>
        <Input type="number" inputMode="numeric" min={0} value={form.estimatedCostTzs} onChange={e => set('estimatedCostTzs', e.target.value)} data-testid="pc-cost" className="max-w-52" />
      </Field>
      <section aria-labelledby="pc-calc-h" className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-4" data-testid="pc-calc">
        <h3 id="pc-calc-h" className="font-semibold">{tx('pc.calc.title')}</h3>
        <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.calc.note')}</p>
        <Field label={tx('pc.calc.percent.label')}>
          <Segmented value={String(percent)} onChange={v => setPercent(Number(v))} options={[25, 50, 75, 100].map(p => [String(p), `${p}%`] as [string, string])} />
        </Field>
        {plan ? <dl className="grid gap-2 sm:grid-cols-2" aria-live="polite">
          <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tx('pc.calc.max')}</dt><dd className="text-lg font-semibold" data-testid="pc-calc-max">{formatTzs(plan.max, locale)}</dd></div>
          <div><dt className="text-xs text-[var(--color-fg-tertiary)]">{tx('pc.calc.percent', { percent: plan.percent })}</dt><dd className="text-lg font-semibold" data-testid="pc-calc-expected">{formatTzs(plan.expected, locale)}</dd></div>
        </dl> : <p className="text-sm text-[var(--color-fg-quaternary)]">{tx('pc.calc.missing')}</p>}
      </section>
    </div>
  );
}
