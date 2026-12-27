'use client';
// Flexi · AI Assistant Management (AI-2C): one article. Content editor, lifecycle steps, translation, version
// comparison and history. The server enforces every rule (who may approve whose work, sensitive content, immutability
// after approval); this screen only asks and shows the answer. Text is always drawn as plain text, never as HTML.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, CardContent, Checkbox, EmptyState, ErrorState, Field, FormSection, Input, KeyValueList, Segmented, Select, SkeletonCard, TabPanel, Table, Tabs, TBody, Td, Textarea, Th, THead, Tr, useToast } from '@/components/shared';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { arr, ArticleFull, ControlsInput, DraftPreview, fromEatInput, hasPlural, knowledgeApi, pluralPreview, LifecycleAction, lines, Options, Perm, placeholderProblems, placeholdersOf, refusal, toEatInput, VersionFull, WordsInput } from '@/lib/assistant-knowledge';
import type { AkKey } from '@/lib/i18n-assistant-knowledge';
import { errorText, has, HistoryTable, LangBadge, muted, Query, sectionTitle, StateBadge, SyntheticBadge, useAk } from './common';

type Form = {
  articleKey: string; categoryKey: string; title: string; question: string; answer: string; alt: string; keywords: string; productKey: string; audience: string; roles: string[];
  flags: string[]; sensitivity: string; capability: string; sourceRef: string; sourceVersion: string; sourceVerified: string; effective: string; expires: string;
};
const EMPTY: Form = { articleKey: '', categoryKey: '', title: '', question: '', answer: '', alt: '', keywords: '', productKey: '', audience: 'public', roles: [], flags: [], sensitivity: 'public', capability: 'explain',
  sourceRef: '', sourceVersion: '', sourceVerified: '', effective: '', expires: '' };
const EDITABLE = ['draft', 'changes_requested'];
/** A complete label for a version in a picker: number, state, each language's standing and its dates. */
function useVersionLabel() {
  const { k, kx, when } = useAk();
  return (v: VersionFull, inForce: boolean) => {
    const lang = (locale: string) => `${locale.toUpperCase()} ${kx('ak.lv.', v.translations.find(t => t.locale === locale)?.reviewStatus ?? 'missing')}`;
    return [`${k('ak.art.version')} ${v.version}`, kx('ak.state.', v.displayState), inForce ? k('ak.art.inForce') : '', lang('en'), lang('sw'),
      v.effectiveAt ? `${k('ak.ver.label.starts')} ${when(v.effectiveAt)}` : '', v.expiresAt ? `${k('ak.ver.label.ends')} ${when(v.expiresAt)}` : ''].filter(Boolean).join(' · ');
  };
}
const GLOSSARY: { en: string; sw: string; proposed: boolean }[] = [
  // In docs/localization/fitflex-terminology-glossary.md (owner-decided or recommended there).
  { en: 'Gym', sw: 'gym', proposed: false }, { en: 'Trainer', sw: 'Trainer', proposed: false }, { en: 'Membership', sw: 'uanachama', proposed: false },
  { en: 'Plan', sw: 'mpango', proposed: false }, { en: 'Pass', sw: 'pasi', proposed: false },
  // Proposed by the owner on 2026-12-24 for native review; not in the glossary.
  { en: 'Subscription package', sw: 'Kifurushi', proposed: true }, { en: 'Training plan', sw: 'Mpango wa mazoezi', proposed: true }, { en: 'Gym pass', sw: 'Pasi ya gym', proposed: true },
];
const OPEN = ['draft', 'pending_review', 'changes_requested', 'approved', 'scheduled'];
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const formOf = (articleKey: string, categoryKey: string, v: VersionFull): Form => {
  const en = v.translations.find(t => t.locale === 'en');
  return {
    articleKey, categoryKey, title: en?.title ?? '', question: en?.question ?? '', answer: en?.answer ?? '', alt: arr(en?.alternativeQuestions).join('\n'), keywords: arr(en?.keywords).join('\n'),
    productKey: v.productKey, audience: v.audience, roles: arr(v.authorisedRoles), flags: arr(v.requiredFlags), sensitivity: v.sensitivity, capability: v.capability, sourceRef: v.sourceRef ?? '',
    sourceVersion: v.sourceVersion ?? '', sourceVerified: toEatInput(v.sourceVerifiedAt).slice(0, 10), effective: toEatInput(v.effectiveAt), expires: toEatInput(v.expiresAt),
  };
};
const controlsOf = (f: Form): ControlsInput => ({
  audience: f.audience, authorisedRoles: f.audience === 'roles' ? f.roles : [], productKey: f.productKey, requiredFlags: f.flags, sensitivity: f.sensitivity, capability: f.capability,
  sourceRef: f.sourceRef.trim(), sourceVersion: f.sourceVersion.trim() || null, sourceVerifiedAt: f.sourceVerified ? fromEatInput(`${f.sourceVerified}T00:00`) : null,
  effectiveAt: fromEatInput(f.effective), expiresAt: fromEatInput(f.expires),
});
const wordsOf = (f: Form): WordsInput => ({ title: f.title.trim(), question: f.question.trim(), answer: f.answer.trim(), alternativeQuestions: lines(f.alt), keywords: lines(f.keywords) });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function problemsOf(f: Form, k: (key: AkKey) => string, isNew: boolean): Partial<Record<keyof Form, string>> {
  const p: Partial<Record<keyof Form, string>> = {};
  const need = (name: keyof Form) => { if (!String(f[name]).trim()) p[name] = k('ak.f.required'); };
  if (isNew) { need('articleKey'); if (f.articleKey && !KEY.test(f.articleKey)) p.articleKey = k('ak.f.keyFormat'); need('categoryKey'); }
  (['title', 'question', 'answer', 'productKey', 'sourceRef'] as const).forEach(need);
  if (f.audience === 'roles' && f.roles.length === 0) p.roles = k('ak.f.required');
  if (f.effective && f.expires && f.expires <= f.effective) p.expires = k('ak.f.expiresBefore');
  return p;
}

/** The fields of an article, shared by "new" and "edit". `locked` shows them read-only. */
function Fields({ form, set, options, problems, locked, isNew }: { form: Form; set: (patch: Partial<Form>) => void; options: Options; problems: Partial<Record<keyof Form, string>>; locked: boolean; isNew: boolean }) {
  const { k, kx } = useAk();
  const toggle = (name: 'roles' | 'flags', value: string) => set({ [name]: form[name].includes(value) ? form[name].filter(x => x !== value) : [...form[name], value] } as Partial<Form>);
  return (
    <div className="space-y-6">
      <FormSection title={k('ak.art.sec.identity')} description={k('ak.art.sec.identity.d')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={k('ak.f.key')} hint={isNew ? k('ak.f.key.hint') : undefined} error={problems.articleKey} required={isNew}>
            <Input value={form.articleKey} onChange={e => set({ articleKey: e.target.value.toLowerCase() })} disabled={!isNew} maxLength={80} data-testid="ak-f-key" />
          </Field>
          <Field label={k('ak.f.category')} error={problems.categoryKey} required={isNew}>
            <Select value={form.categoryKey} onChange={e => set({ categoryKey: e.target.value })} disabled={!isNew} data-testid="ak-f-category">
              <option value="" />
              {options.categories.map(c => <option key={c.key} value={c.key}>{c.key} {c.name}</option>)}
            </Select>
          </Field>
        </div>
      </FormSection>
      <FormSection title={k('ak.art.sec.words')} description={k('ak.art.sec.words.d')}>
        <div className="space-y-4">
          <Field label={k('ak.f.title')} error={problems.title} required><Input value={form.title} onChange={e => set({ title: e.target.value })} disabled={locked} maxLength={200} data-testid="ak-f-title" /></Field>
          <Field label={k('ak.f.question')} error={problems.question} required><Input value={form.question} onChange={e => set({ question: e.target.value })} disabled={locked} maxLength={400} data-testid="ak-f-question" /></Field>
          <Field label={k('ak.f.answer')} error={problems.answer} required><Textarea rows={6} value={form.answer} onChange={e => set({ answer: e.target.value })} disabled={locked} maxLength={2000} data-testid="ak-f-answer" /></Field>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label={k('ak.f.alt')} hint={k('ak.f.alt.hint')}><Textarea rows={4} value={form.alt} onChange={e => set({ alt: e.target.value })} disabled={locked} data-testid="ak-f-alt" /></Field>
            <Field label={k('ak.f.keywords')} hint={k('ak.f.keywords.hint')}><Textarea rows={4} value={form.keywords} onChange={e => set({ keywords: e.target.value })} disabled={locked} data-testid="ak-f-keywords" /></Field>
          </div>
        </div>
      </FormSection>
      <FormSection title={k('ak.art.sec.audience')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={k('ak.f.product')} error={problems.productKey} required>
            <Select value={form.productKey} onChange={e => set({ productKey: e.target.value })} disabled={locked} data-testid="ak-f-product">
              <option value="" />
              {options.products.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label={k('ak.f.audience')}>
            <Select value={form.audience} onChange={e => set({ audience: e.target.value })} disabled={locked} data-testid="ak-f-audience">
              {options.audiences.map(a => <option key={a} value={a}>{kx('ak.audience.', a)}</option>)}
            </Select>
          </Field>
          <Field label={k('ak.f.sensitivity')}>
            <Select value={form.sensitivity} onChange={e => set({ sensitivity: e.target.value })} disabled={locked} data-testid="ak-f-sensitivity">
              {options.sensitivities.map(s => <option key={s} value={s}>{kx('ak.sens.', s)}</option>)}
            </Select>
          </Field>
          <Field label={k('ak.f.capability')}>
            <Select value={form.capability} onChange={e => set({ capability: e.target.value })} disabled={locked} data-testid="ak-f-capability">
              {options.capabilities.map(c => <option key={c} value={c}>{kx('ak.cap.', c)}</option>)}
            </Select>
          </Field>
        </div>
        {form.audience === 'roles' && (
          <fieldset className="mt-4" data-testid="ak-f-roles">
            <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.f.roles')}</legend>
            <p className="text-xs text-[var(--color-fg-quaternary)]">{k('ak.f.roles.hint')}</p>
            <div className="flex flex-wrap gap-x-5">{options.roles.filter(r => r !== 'admin').map(r => <Checkbox key={r} label={kx('ak.role.', r)} checked={form.roles.includes(r)} onChange={() => toggle('roles', r)} disabled={locked} />)}</div>
            {problems.roles && <p className="text-sm text-[var(--color-error-700)]" role="alert">{problems.roles}</p>}
          </fieldset>
        )}
        <fieldset className="mt-4" data-testid="ak-f-flags">
          <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{k('ak.f.flags')}</legend>
          <p className="text-xs text-[var(--color-fg-quaternary)]">{k('ak.f.flags.hint')}</p>
          <div className="flex flex-wrap gap-x-5">{options.requiredFlags.map(name => <Checkbox key={name} label={<code className="text-xs">{name}</code>} checked={form.flags.includes(name)} onChange={() => toggle('flags', name)} disabled={locked} />)}</div>
        </fieldset>
      </FormSection>
      <FormSection title={k('ak.art.sec.source')} description={k('ak.art.sec.source.d')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2"><Field label={k('ak.f.sourceRef')} error={problems.sourceRef} required><Input value={form.sourceRef} onChange={e => set({ sourceRef: e.target.value })} disabled={locked} maxLength={300} data-testid="ak-f-source" /></Field></div>
          <Field label={k('ak.f.sourceVersion')}><Input value={form.sourceVersion} onChange={e => set({ sourceVersion: e.target.value })} disabled={locked} maxLength={80} /></Field>
          <Field label={k('ak.f.sourceVerified')}><Input type="date" value={form.sourceVerified} onChange={e => set({ sourceVerified: e.target.value })} disabled={locked} data-testid="ak-f-verified" /></Field>
        </div>
      </FormSection>
      <FormSection title={k('ak.art.sec.dates')} description={k('ak.art.sec.dates.d')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={k('ak.f.effective')} hint={k('ak.f.effective.hint')}><Input type="datetime-local" value={form.effective} onChange={e => set({ effective: e.target.value })} disabled={locked} data-testid="ak-f-effective" /></Field>
          <Field label={k('ak.f.expires')} hint={k('ak.f.expires.hint')} error={problems.expires}><Input type="datetime-local" value={form.expires} onChange={e => set({ expires: e.target.value })} disabled={locked} data-testid="ak-f-expires" /></Field>
        </div>
      </FormSection>
    </div>
  );
}

/** How the answer would read to a customer. Plain text in a pre-wrapped block: markup in the text is shown as typed. */
function Preview({ title, answer }: { title: string; answer: string }) {
  const { k } = useAk();
  return (
    <Card data-testid="ak-preview"><CardContent>
      <h3 className={sectionTitle}>{k('ak.art.preview')}</h3>
      <p className={muted}>{k('ak.art.preview.hint')}</p>
      {answer.trim() ? (
        <div className="mt-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-4">
          {title.trim() && <p className="text-sm font-semibold text-[var(--color-fg-primary)]">{title}</p>}
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--color-fg-secondary)]" data-testid="ak-preview-answer">{answer}</p>
        </div>
      ) : <p className={`${muted} mt-3`}>{k('ak.art.preview.empty')}</p>}
    </CardContent></Card>
  );
}

export function NewArticle({ options, permissions, onCreated, onBack }: { options: Options; permissions: Perm[]; onCreated: (id: string) => void; onBack: () => void }) {
  const ak = useAk();
  const { k } = ak;
  const toast = useToast();
  const [form, setForm] = useState<Form>(EMPTY);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = useRef(false);
  const leave = useUnsavedGuard(() => !saved.current && !same(form, EMPTY));
  const problems = tried ? problemsOf(form, k, true) : {};
  const canWrite = has(permissions, 'knowledge_author');
  const create = async () => {
    setTried(true); setError(null);
    if (Object.keys(problemsOf(form, k, true)).length) return;
    setBusy(true);
    try {
      const out = await knowledgeApi.create(ak.token, { articleKey: form.articleKey.trim(), categoryKey: form.categoryKey, ...controlsOf(form), translations: [{ locale: 'en', ...wordsOf(form) }] });
      saved.current = true;
      toast.success(k('ak.art.created'));
      if (out.articleId) onCreated(out.articleId);
    } catch (e) { setError(errorText(ak, e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6" data-testid="ak-new-article">
      <button type="button" className="text-sm font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => leave(onBack)} data-testid="ak-back">← {k('ak.back')}</button>
      <h2 className="text-xl font-bold text-[var(--color-fg-primary)]">{k('ak.art.newTitle')}</h2>
      {!canWrite && <Alert tone="warning">{k('ak.art.readonly')}</Alert>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2"><Fields form={form} set={patch => setForm(f => ({ ...f, ...patch }))} options={options} problems={problems} locked={!canWrite} isNew /></div>
        <div className="space-y-4"><Preview title={form.title} answer={form.answer} /></div>
      </div>
      {error && <Alert tone="error"><span role="alert" data-testid="ak-form-error">{error}</span></Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={create} loading={busy} disabled={!canWrite} data-testid="ak-create">{k('ak.art.create')}</Button>
        <Button variant="secondary" onClick={() => leave(onBack)}>{k('ak.back')}</Button>
      </div>
    </div>
  );
}

type Step = { key: string; label: AkKey; needs: Perm; mode: 'confirm' | 'reason'; text: AkKey; variant?: 'primary' | 'secondary' | 'destructive'; why?: AkKey | null; run: (reason?: string) => Promise<unknown> };

export function ArticleView({ id, q, options, permissions, onBack }: { id: string; q: Query; options: Options; permissions: Perm[]; onBack: () => void }) {
  const ak = useAk();
  const { k, kx, when, token } = ak;
  const versionLabel = useVersionLabel();
  const toast = useToast();
  const [full, setFull] = useState<ArticleFull | null>(null);
  const [loadError, setLoadError] = useState<{ notFound: boolean; text: string } | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [base, setBase] = useState<Form>(EMPTY);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(false);
  const [stepBusy, setStepBusy] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);

  const version = useMemo(() => (full ? full.versions.find(v => v.id === q.get('v')) ?? full.versions[0] : null), [full, q]);
  const load = useCallback(async (keepForm = false) => {
    setLoadError(null);
    try {
      const out = await knowledgeApi.article(token, id);
      setFull(out);
      if (!keepForm) setConflict(false);
      return out;
    } catch (e) { const r = refusal(e); setLoadError({ notFound: r.status === 404, text: errorText(ak, e) }); return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);
  useEffect(() => { void load(); }, [load]);
  // The form follows the version shown; reloading after a save resets it, a conflict leaves the typed text alone.
  const shownKey = version ? `${version.id}:${version.revision}` : '';
  useEffect(() => {
    if (!full || !version || conflict) return;
    const next = formOf(full.article.articleKey, full.article.categoryKey, version);
    setForm(next); setBase(next); setTried(false); setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey, conflict]);
  const dirty = !same(form, base);
  const leave = useUnsavedGuard(() => dirty);

  if (loadError) return loadError.notFound
    ? <div data-testid="ak-article-missing"><EmptyState title={k('ak.art.notFound.title')} body={k('ak.art.notFound.body')} action={<Button variant="secondary" onClick={onBack}>{k('ak.back')}</Button>} /></div>
    : <ErrorState title={k('ak.error.title')} message={loadError.text} onRetry={() => load()} retryLabel={k('ak.retry')} />;
  if (!full || !version) return <div className="space-y-3"><SkeletonCard lines={2} /><SkeletonCard lines={6} /></div>;

  const state = version.displayState;
  // The stored status lags the dates until the next change to the article: a scheduled version whose start date has passed IS
  // the published one, and the version it replaced is archived. The server settles this before any step it is asked for.
  const status = version.status === 'scheduled' && state === 'published' ? 'published' : state === 'archived' ? 'archived' : version.status;
  const canWrite = has(permissions, 'knowledge_author');
  const editable = EDITABLE.includes(status);
  const locked = !editable || !canWrite;
  const en = version.translations.find(t => t.locale === 'en');
  const sw = version.translations.find(t => t.locale === 'sw');
  // The server's own verdict is in the library row; here "out of date" is told from the invalidation event.
  const lastSw = [...full.events].reverse().find(e => e.versionId === version.id && /^translation_/.test(e.action) && (e as { locale?: string }).locale === 'sw');
  const outdatedSw = lastSw?.action === 'translation_invalidated';
  const problems = tried ? problemsOf(form, k, false) : {};
  const hasOpen = full.versions.some(v => OPEN.includes(v.status));
  const future = Boolean(version.effectiveAt && +new Date(version.effectiveAt) > Date.now());
  const versionNumbers = Object.fromEntries(full.versions.map(v => [v.id, v.version]));
  const name = (uid: string | null) => (uid ? full.actors[uid] ?? k('ak.hist.unknown') : '');
  const tab = ['content', 'translation', 'compare', 'preview', 'history'].includes(q.get('tab')) ? q.get('tab') : 'content';

  const save = async () => {
    setTried(true); setError(null);
    if (Object.keys(problemsOf(form, k, false)).length) return;
    setBusy(true);
    try {
      let revision = version.revision;
      if (!same(controlsOf(form), controlsOf(base))) revision = (await knowledgeApi.saveControls(token, version.id, { ...controlsOf(form), expectedRevision: revision })).revision ?? revision + 1;
      if (!same(wordsOf(form), wordsOf(base))) await knowledgeApi.saveWords(token, version.id, 'en', { ...wordsOf(form), expectedRevision: revision });
      setConflict(false);
      await load();
      toast.success(k('ak.art.saved'));
    } catch (e) {
      if (refusal(e).code === 'stale_revision') setConflict(true); else setError(errorText(ak, e));
    } finally { setBusy(false); }
  };

  const act = (action: LifecycleAction, extra: { effectiveAt?: string } = {}) => (why?: string) => knowledgeApi.act(token, version.id, action, { ...(why ? { reason: why } : {}), ...extra, expectedRevision: version.revision });
  const S = (key: LifecycleAction, needs: Perm, mode: Step['mode'], variant: Step['variant'] = 'secondary', why: AkKey | null = null, extra: { effectiveAt?: string } = {}): Step =>
    ({ key, label: `ak.act.${key}` as AkKey, needs, mode, text: (mode === 'reason' ? `ak.reason.${key}` : `ak.confirm.${key}`) as AkKey, variant, why, run: act(key, extra) });
  const steps: Step[] = [];
  if (en && en.reviewStatus !== 'approved' && OPEN.includes(status)) {
    steps.push({ key: 'approveEnglish', label: 'ak.act.approveEnglish', needs: 'knowledge_translation_review', mode: 'confirm', text: 'ak.confirm.approveEnglish', variant: 'secondary', why: null, run: () => knowledgeApi.approveWords(token, version.id, 'en', version.revision) });
  }
  if (editable) steps.push(S('submit', 'knowledge_author', 'confirm', 'primary'));
  if (status === 'pending_review') steps.push(S('approve', 'knowledge_review', 'confirm', 'primary'), S('request-changes', 'knowledge_review', 'reason'));
  if (status === 'approved') {
    steps.push(S('publish', 'knowledge_publish', 'confirm', 'primary', future ? 'ak.why.future' : null));
    steps.push(S('schedule', 'knowledge_publish', 'confirm', future ? 'primary' : 'secondary', future ? null : 'ak.why.noFuture', { effectiveAt: version.effectiveAt ?? undefined }));
    steps.push(S('reopen', 'knowledge_author', 'reason'));
  }
  if (status === 'scheduled') steps.push(S('unschedule', 'knowledge_publish', 'reason'));
  if (status === 'published') steps.push(S('suspend', 'knowledge_publish', 'reason'));
  if (status === 'suspended') steps.push(S('resume', 'knowledge_publish', 'confirm', 'primary'));
  if (['published', 'suspended', 'scheduled'].includes(status)) steps.push(S('withdraw', 'knowledge_publish', 'reason', 'destructive'));
  if (status === 'withdrawn') steps.push(S('archive', 'knowledge_publish', 'confirm'));
  if (['draft', 'changes_requested', 'pending_review', 'approved'].includes(status)) steps.push(S('discard', 'knowledge_author', 'reason', 'destructive'));
  if (['published', 'suspended'].includes(status) && version.id === full.versions[0].id) {
    steps.push({ key: 'newVersion', label: 'ak.act.newVersion', needs: 'knowledge_author', mode: 'confirm', text: 'ak.confirm.newVersion', variant: 'secondary', why: hasOpen ? 'ak.why.openVersion' : null, run: () => knowledgeApi.newVersion(token, id) });
  }
  if (['archived', 'withdrawn'].includes(status)) {
    steps.push({ key: 'restore', label: 'ak.act.restore', needs: 'knowledge_author', mode: 'confirm', text: 'ak.confirm.restore', variant: 'secondary', why: hasOpen ? 'ak.why.openVersion' : null, run: () => knowledgeApi.newVersion(token, id, version.id) });
  }
  const whyNot = (s: Step): string | null => (!has(permissions, s.needs) ? `${k('ak.needs')} ${kx('ak.scope.', s.needs)}` : s.why ? k(s.why) : dirty ? k('ak.why.unsaved') : null);
  const open = (s: Step) => { setStep(s); setReason(''); setReasonError(false); setStepError(null); };
  const runStep = async () => {
    if (!step) return;
    if (step.mode === 'reason' && !reason.trim()) { setReasonError(true); return; }
    setStepBusy(true); setStepError(null);
    try {
      const out = await step.run(reason.trim() || undefined) as { versionId?: string } | undefined;
      setStep(null);
      toast.success(k('ak.done'));
      // A new version opens on its own; anything else shows the same version, now changed.
      if (['newVersion', 'restore'].includes(step.key) && out?.versionId) q.set({ v: out.versionId, tab: 'content' });
      await load();
    } catch (e) { setStepError(errorText(ak, e)); } finally { setStepBusy(false); }
  };

  return (
    <div className="space-y-5" data-testid="ak-article" data-status={status} data-version={version.version}>
      <button type="button" className="text-sm font-semibold text-[var(--color-brand-700)] underline-offset-4 hover:underline" onClick={() => leave(onBack)} data-testid="ak-back">← {k('ak.back')}</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-bold text-[var(--color-fg-primary)]" data-testid="ak-article-title">{en?.title ?? full.article.articleKey}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--color-fg-tertiary)]">
            <code data-testid="ak-article-key">{full.article.articleKey}</code>
            <StateBadge state={state} />
            {full.inForceVersionId === version.id && <Badge tone="success">{k('ak.art.inForce')}</Badge>}
            <Badge tone={version.approvalPolicy === 'enhanced' ? 'warning' : 'gray'}>{kx('ak.policy.', version.approvalPolicy)}</Badge>
            {full.synthetic && <SyntheticBadge />}
            <LangBadge locale="en" view={en ? en.reviewStatus : 'missing'} />
            <LangBadge locale="sw" view={!sw ? 'missing' : outdatedSw ? 'outdated' : sw.reviewStatus} />
          </p>
        </div>
        <div className="w-full sm:w-56">
          <Field label={k('ak.art.versionPick')}>
            <Select value={version.id} onChange={e => leave(() => q.set({ v: e.target.value }))} data-testid="ak-version-pick">
              {full.versions.map(v => <option key={v.id} value={v.id}>{versionLabel(v, full.inForceVersionId === v.id)}</option>)}
            </Select>
          </Field>
        </div>
      </div>
      {version.approvalPolicy === 'enhanced' && <Alert tone="warning"><span data-testid="ak-sensitive-note">{k('ak.art.sensitiveNote')} {k('ak.art.ownLanguage')}</span></Alert>}

      <Tabs idBase="ak-art" label={k('ak.art.tabs')} value={tab} onChange={v => leave(() => q.set({ tab: v === 'content' ? null : v }))}
        items={[{ key: 'content', label: k('ak.art.tab.content') }, { key: 'translation', label: k('ak.art.tab.translation') }, { key: 'compare', label: k('ak.art.tab.compare') }, { key: 'preview', label: k('ak.art.tab.preview') }, { key: 'history', label: k('ak.art.tab.history'), count: full.events.length }]} />

      <TabPanel idBase="ak-art" tabKey="content" active={tab === 'content'}>
        <div className="space-y-5">
          {!canWrite && <Alert tone="info">{k('ak.art.readonly')}</Alert>}
          {canWrite && !editable && <Alert tone="info"><span data-testid="ak-locked">{k('ak.art.locked')}</span></Alert>}
          {conflict && (
            <Alert tone="warning">
              <div data-testid="ak-conflict" role="alert">
                <p className="font-semibold">{k('ak.art.conflict.title')}</p><p>{k('ak.art.conflict.body')}</p>
                <Button size="sm" variant="secondary" className="mt-2" onClick={() => { setConflict(false); void load(); }} data-testid="ak-conflict-reload">{k('ak.art.conflict.reload')}</Button>
              </div>
            </Alert>
          )}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <Fields form={form} set={patch => setForm(f => ({ ...f, ...patch }))} options={options} problems={problems} locked={locked} isNew={false} />
              {error && <Alert tone="error" className="mt-4"><span role="alert" data-testid="ak-form-error">{error}</span></Alert>}
              {!locked && (
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <Button onClick={save} loading={busy} disabled={!dirty} data-testid="ak-save">{k('ak.art.saveDraft')}</Button>
                  {dirty && <span className="text-sm text-[var(--color-warning-700)]" role="status" data-testid="ak-unsaved">{k('ak.art.unsaved')}</span>}
                </div>
              )}
            </div>
            <div className="space-y-4">
              <Card data-testid="ak-steps"><CardContent>
                <h3 className={sectionTitle}>{k('ak.act.title')}</h3>
                {steps.length === 0 ? <p className={`${muted} mt-2`}>{k('ak.act.none')}</p> : (
                  <ul className="mt-3 space-y-2">
                    {steps.map(s => {
                      const why = whyNot(s);
                      return (
                        <li key={s.key}>
                          <Button variant={why ? 'secondary' : s.variant} size="sm" disabled={Boolean(why)} onClick={() => open(s)} data-testid={`ak-step-${s.key}`} aria-describedby={why ? `ak-why-${s.key}` : undefined}>{k(s.label)}</Button>
                          {why && <p id={`ak-why-${s.key}`} className="mt-0.5 text-xs text-[var(--color-fg-tertiary)]" data-testid={`ak-why-${s.key}`}>{why}</p>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent></Card>
              <Preview title={form.title} answer={form.answer} />
              <Card><CardContent>
                <h3 className={sectionTitle}>{k('ak.art.sourceInfo')}</h3>
                <KeyValueList className="mt-2" items={[
                  { label: k('ak.f.sourceRef'), value: version.sourceRef ?? '' },
                  { label: k('ak.f.sourceVersion'), value: version.sourceVersion ?? k('ak.notSet') },
                  { label: k('ak.f.sourceVerified'), value: version.sourceVerifiedAt ? when(version.sourceVerifiedAt) : <span data-testid="ak-unverified">{k('ak.f.verified.no')}</span> },
                  { label: k('ak.art.author'), value: name(version.authorId) },
                  { label: k('ak.art.reviewer'), value: name(version.reviewerId) || k('ak.notSet') },
                  { label: k('ak.art.publisher'), value: name(version.publishedBy) || k('ak.notSet') },
                  { label: k('ak.art.published'), value: version.publishedAt ? when(version.publishedAt) : k('ak.notSet') },
                  { label: k('ak.f.effective'), value: version.effectiveAt ? when(version.effectiveAt) : k('ak.notSet') },
                  { label: k('ak.f.expires'), value: version.expiresAt ? when(version.expiresAt) : k('ak.notSet') },
                ]} />
              </CardContent></Card>
            </div>
          </div>
        </div>
      </TabPanel>

      <TabPanel idBase="ak-art" tabKey="translation" active={tab === 'translation'}>
        {tab === 'translation' && <TranslationPanel key={shownKey} full={full} version={version} permissions={permissions} outdated={outdatedSw} onChanged={() => load()} versionNumbers={versionNumbers} onOpenArticle={other => leave(() => q.set({ article: other, tab: 'translation', v: null }))} />}
      </TabPanel>
      <TabPanel idBase="ak-art" tabKey="compare" active={tab === 'compare'}>
        {tab === 'compare' && <Compare full={full} options={options} />}
      </TabPanel>
      <TabPanel idBase="ak-art" tabKey="preview" active={tab === 'preview'}>
        {tab === 'preview' && <DraftPreviewPanel key={shownKey} versionId={version.id} permissions={permissions} />}
      </TabPanel>
      <TabPanel idBase="ak-art" tabKey="history" active={tab === 'history'}>
        <HistoryTable events={full.events} actors={full.actors} versions={versionNumbers} label={k('ak.hist.table')} empty={k('ak.hist.empty')} />
        <p className={`${muted} mt-2`}>{k('ak.times')}</p>
      </TabPanel>

      <ConfirmDialog open={Boolean(step && step.mode === 'confirm')} onClose={() => setStep(null)} onConfirm={runStep} busy={stepBusy} tone="primary"
        title={step ? k(step.label) : ''} confirmLabel={step ? k(step.label) : undefined}
        description={<span data-testid="ak-confirm-text">{step ? k(step.text) : ''}{stepError && <span className="mt-2 block font-semibold text-[var(--color-error-700)]" role="alert" data-testid="ak-step-error">{stepError}</span>}</span>} />
      <Dialog open={Boolean(step && step.mode === 'reason')} onClose={() => setStep(null)} title={step ? k(step.label) : ''} description={step ? k(step.text) : undefined} testId="ak-reason-dialog">
        <Field label={k('ak.act.reason')} hint={k('ak.act.reason.hint')} error={reasonError ? k('ak.act.reason.required') : undefined} required>
          <Textarea rows={4} value={reason} onChange={e => { setReason(e.target.value); setReasonError(false); }} maxLength={500} data-testid="ak-reason" />
        </Field>
        {stepError && <Alert tone="error" className="mt-3"><span role="alert" data-testid="ak-step-error">{stepError}</span></Alert>}
        <DialogFooter>
          <Button variant="secondary" onClick={() => setStep(null)}>{k('ak.no')}</Button>
          <Button variant={step?.variant === 'destructive' ? 'destructive' : 'primary'} onClick={runStep} loading={stepBusy} data-testid="ak-reason-confirm">{step ? k(step.label) : ''}</Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}

/** English beside Kiswahili. A person writes the translation; a different person approves it. Nothing is generated. */
function TranslationPanel({ full, version, permissions, outdated, onChanged, versionNumbers, onOpenArticle }: { full: ArticleFull; version: VersionFull; permissions: Perm[]; outdated: boolean; onChanged: () => Promise<unknown>; versionNumbers: Record<string, number>; onOpenArticle: (id: string) => void }) {
  const ak = useAk();
  const { k, kx, token } = ak;
  const toast = useToast();
  const en = version.translations.find(t => t.locale === 'en');
  const sw = version.translations.find(t => t.locale === 'sw');
  const start = { title: sw?.title ?? '', question: sw?.question ?? '', answer: sw?.answer ?? '', alt: arr(sw?.alternativeQuestions).join('\n'), keywords: arr(sw?.keywords).join('\n') };
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const dirty = !same(form, start);
  useUnsavedGuard(() => dirty);
  const canWrite = has(permissions, 'knowledge_translate');
  const canApprove = has(permissions, 'knowledge_translation_review');
  const openVersion = OPEN.includes(version.status) || ['published', 'suspended'].includes(version.status);
  const locked = !canWrite || !openVersion;
  const english = `${en?.title ?? ''}\n${en?.question ?? ''}\n${en?.answer ?? ''}`;
  const mine = `${form.title}\n${form.question}\n${form.answer}`;
  const found = placeholderProblems(english, mine);
  const braces = (names: string[]) => names.map(n => (n.startsWith('{') ? n : `{${n}}`));
  const ph = { missing: braces(found.missing), extra: braces(found.extra) };
  const phBad = ph.missing.length > 0 || ph.extra.length > 0;
  const pluralMissing = hasPlural(english) && !hasPlural(mine) && mine.trim().length > 2;
  const filled = form.title.trim() && form.question.trim() && form.answer.trim();
  const previous = full.versions.find(v => v.version === version.version - 1)?.translations.find(t => t.locale === 'en');
  const events = full.events.filter(e => e.versionId === version.id && /^translation_/.test(e.action) && (e as { locale?: string }).locale === 'sw');
  const [nextNone, setNextNone] = useState(false);
  const next = async () => {
    setError(null); setNextNone(false); setBusy('next');
    try {
      const page = await knowledgeApi.list(token, { locale: 'sw', translation: 'missing', limit: 5 });
      const other = page.articles.find(a => a.id !== full.article.id);
      if (other) onOpenArticle(other.id); else setNextNone(true);
    } catch (e) { setError(errorText(ak, e)); } finally { setBusy(null); }
  };
  const fieldRows: [string, string, string | undefined][] = [[k('ak.f.title'), form.title, en?.title], [k('ak.f.question'), form.question, en?.question], [k('ak.f.answer'), form.answer, en?.answer]];
  const save = async (forNativeReview: boolean) => {
    setError(null); setBusy(forNativeReview ? 'send' : 'save');
    try {
      await knowledgeApi.saveWords(token, version.id, 'sw', { title: form.title.trim(), question: form.question.trim(), answer: form.answer.trim(), alternativeQuestions: lines(form.alt), keywords: lines(form.keywords), expectedRevision: version.revision, forNativeReview });
      toast.success(k('ak.art.saved'));
      await onChanged();
    } catch (e) { setError(errorText(ak, e)); } finally { setBusy(null); }
  };
  const approve = async () => {
    setError(null); setBusy('approve');
    try { await knowledgeApi.approveWords(token, version.id, 'sw', version.revision); setConfirm(false); toast.success(k('ak.done')); await onChanged(); }
    catch (e) { setConfirm(false); setError(errorText(ak, e)); } finally { setBusy(null); }
  };
  const read = 'whitespace-pre-wrap break-words rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] p-3 text-sm text-[var(--color-fg-secondary)]';
  const writeWhy = !canWrite ? `${k('ak.needs')} ${k('ak.scope.knowledge_translate')}` : !openVersion ? k('ak.tr.locked') : phBad ? `${k('ak.tr.ph.missing')} ${[...ph.missing, ...ph.extra].join(', ')}` : !filled ? k('ak.f.required') : null;
  const approveWhy = !canApprove ? `${k('ak.needs')} ${k('ak.scope.knowledge_translation_review')}` : !sw ? kx('ak.lv.', 'missing') : dirty ? k('ak.why.unsaved') : sw.reviewStatus === 'approved' && !outdated ? kx('ak.lv.', 'approved') : null;
  return (
    <div className="space-y-4" data-testid="ak-translation">
      {!en && <Alert tone="warning">{k('ak.tr.noEnglish')}</Alert>}
      {en && en.reviewStatus !== 'approved' && <Alert tone="info"><span data-testid="ak-tr-en-pending">{k('ak.tr.englishNotApproved')}</span></Alert>}
      {outdated && <Alert tone="warning"><span data-testid="ak-tr-outdated">{k('ak.tr.outdated')}</span></Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-2" data-testid="ak-tr-fields">
          {fieldRows.map(([label, mine_, source]) => { const missing = Boolean(source?.trim()) && !mine_.trim(); return (
            <li key={label} data-missing={missing}><Badge tone={missing ? 'warning' : 'success'}>{label}: {missing ? k('ak.tr.field.missing') : k('ak.tr.field.done')}</Badge></li>
          ); })}
        </ul>
        <div className="text-right">
          <Button variant="secondary" size="sm" onClick={next} loading={busy === 'next'} disabled={dirty} data-testid="ak-tr-next">{k('ak.tr.next')}</Button>
          {dirty && <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]">{k('ak.why.unsaved')}</p>}
          {nextNone && <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]" role="status" data-testid="ak-tr-next-none">{k('ak.tr.next.none')}</p>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="ak-tr-src" className="space-y-3" lang="en">
          <h3 id="ak-tr-src" className={sectionTitle}>{k('ak.tr.source')} <LangBadge locale="en" view={en ? en.reviewStatus : 'missing'} /></h3>
          <div><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.f.title')}</p><p className={read} data-testid="ak-tr-en-title">{en?.title ?? ''}</p></div>
          <div><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.f.question')}</p><p className={read}>{en?.question ?? ''}</p></div>
          <div><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.f.answer')}</p><p className={read} data-testid="ak-tr-en-answer">{en?.answer ?? ''}</p></div>
          <div><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.f.alt')}</p><p className={read}>{arr(en?.alternativeQuestions).join('\n')}</p></div>
          <div><p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{k('ak.f.keywords')}</p><p className={read}>{arr(en?.keywords).join('\n')}</p></div>
        </section>
        <section aria-labelledby="ak-tr-dst" className="space-y-3">
          <h3 id="ak-tr-dst" className={sectionTitle}>{k('ak.tr.target')} <LangBadge locale="sw" view={!sw ? 'missing' : outdated ? 'outdated' : sw.reviewStatus} /></h3>
          <Field label={k('ak.f.title')} required><Input lang="sw" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} disabled={locked} maxLength={200} data-testid="ak-tr-title" /></Field>
          <Field label={k('ak.f.question')} required><Input lang="sw" value={form.question} onChange={e => setForm(f => ({ ...f, question: e.target.value }))} disabled={locked} maxLength={400} data-testid="ak-tr-question" /></Field>
          <Field label={k('ak.f.answer')} required><Textarea lang="sw" rows={6} value={form.answer} onChange={e => setForm(f => ({ ...f, answer: e.target.value }))} disabled={locked} maxLength={2000} data-testid="ak-tr-answer" /></Field>
          <Field label={k('ak.f.alt')} hint={k('ak.f.alt.hint')}><Textarea lang="sw" rows={3} value={form.alt} onChange={e => setForm(f => ({ ...f, alt: e.target.value }))} disabled={locked} /></Field>
          <Field label={k('ak.f.keywords')} hint={k('ak.f.keywords.hint')}><Textarea lang="sw" rows={3} value={form.keywords} onChange={e => setForm(f => ({ ...f, keywords: e.target.value }))} disabled={locked} /></Field>
        </section>
      </div>
      <Card data-testid="ak-tr-checks"><CardContent>
        <h3 className={sectionTitle}>{k('ak.tr.ph.title')}</h3>
        {placeholdersOf(english).length === 0 && !phBad ? <p className={muted} data-testid="ak-ph-none">{k('ak.tr.ph.none')}</p>
          : !phBad ? <p className="text-sm text-[var(--color-success-700)]" data-testid="ak-ph-ok">{k('ak.tr.ph.ok')}</p>
          : <div role="alert" className="text-sm text-[var(--color-error-700)]" data-testid="ak-ph-bad">
              {ph.missing.length > 0 && <p>{k('ak.tr.ph.missing')} <code>{ph.missing.join(', ')}</code></p>}
              {ph.extra.length > 0 && <p>{k('ak.tr.ph.extra')} <code>{ph.extra.join(', ')}</code></p>}
            </div>}
        {hasPlural(english) && <p className={`${muted} mt-2`} data-testid="ak-plural">{k('ak.tr.plural')}</p>}
        {pluralMissing && <p className="mt-1 text-sm text-[var(--color-error-700)]" role="alert" data-testid="ak-plural-missing">{k('ak.tr.pluralMissing')}</p>}
        <h3 className={`${sectionTitle} mt-4`}>{k('ak.tr.plural.preview')}</h3>
        {!hasPlural(english) && !hasPlural(mine) ? <p className={muted} data-testid="ak-plural-none">{k('ak.tr.plural.none')}</p> : (
          <Table aria-label={k('ak.tr.plural.preview')} className="mt-2" data-testid="ak-plural-preview">
            <THead><Tr><Th><span className="sr-only">{k('ak.tr.plural.preview')}</span></Th><Th>{k('ak.tr.source')}</Th><Th>{k('ak.tr.target')}</Th></Tr></THead>
            <TBody>{([[k('ak.tr.plural.one'), 1], [k('ak.tr.plural.many'), 5]] as [string, number][]).map(([label, n]) => (
              <Tr key={n}><Th scope="row">{label}</Th><Td className="whitespace-pre-wrap break-words" lang="en">{pluralPreview(en?.answer ?? '', n) ?? en?.answer ?? ''}</Td><Td className="whitespace-pre-wrap break-words" lang="sw">{pluralPreview(form.answer, n) ?? form.answer}</Td></Tr>
            ))}</TBody>
          </Table>
        )}
      </CardContent></Card>
      {error && <Alert tone="error"><span role="alert" data-testid="ak-tr-error">{error}</span></Alert>}
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => save(false)} loading={busy === 'save'} disabled={Boolean(writeWhy) || pluralMissing} data-testid="ak-tr-save">{k('ak.tr.save')}</Button>
            <Button onClick={() => save(true)} loading={busy === 'send'} disabled={Boolean(writeWhy) || pluralMissing} data-testid="ak-tr-send">{k('ak.tr.send')}</Button>
          </div>
          {writeWhy && <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-tr-write-why">{writeWhy}</p>}
        </div>
        <div>
          <Button variant="secondary" onClick={() => setConfirm(true)} disabled={Boolean(approveWhy)} data-testid="ak-tr-approve">{k('ak.tr.approve')}</Button>
          {approveWhy && <p className="mt-1 text-xs text-[var(--color-fg-tertiary)]" data-testid="ak-tr-approve-why">{approveWhy}</p>}
        </div>
      </div>
      <KeyValueList items={[{ label: k('ak.tr.by'), value: sw?.translatedBy ? full.actors[sw.translatedBy] ?? k('ak.hist.unknown') : k('ak.notSet') }, { label: k('ak.tr.reviewedBy'), value: sw?.reviewedBy ? full.actors[sw.reviewedBy] ?? k('ak.hist.unknown') : k('ak.notSet') }]} />
      <section className="space-y-2" data-testid="ak-tr-compare">
        <h3 className={sectionTitle}>{k('ak.tr.compare')}</h3>
        {!previous ? <p className={muted}>{k('ak.tr.previous.none')}</p> : previous.answer === en?.answer && previous.title === en?.title && previous.question === en?.question
          ? <p className={muted} data-testid="ak-tr-prev-same">{k('ak.tr.previous.same')}</p>
          : (
            <Table aria-label={k('ak.tr.compare')} data-testid="ak-tr-prev">
              <THead><Tr><Th>{k('ak.cmp.field')}</Th><Th>{k('ak.tr.compare.prev')}</Th><Th>{k('ak.tr.compare.now')}</Th><Th><span className="sr-only">{k('ak.tr.compare.changed')}</span></Th></Tr></THead>
              <TBody>{([[k('ak.f.title'), previous.title, en?.title ?? ''], [k('ak.f.question'), previous.question, en?.question ?? ''], [k('ak.f.answer'), previous.answer, en?.answer ?? '']] as [string, string, string][]).map(([label, before, now]) => (
                <Tr key={label} data-changed={before !== now}><Th scope="row">{label}</Th><Td className="whitespace-pre-wrap break-words" lang="en">{before}</Td><Td className="whitespace-pre-wrap break-words" lang="en">{now}</Td>
                  <Td><Badge tone={before !== now ? 'warning' : 'gray'}>{before !== now ? k('ak.tr.compare.changed') : k('ak.tr.compare.same')}</Badge></Td></Tr>
              ))}</TBody>
            </Table>
          )}
      </section>
      <section className="space-y-2" data-testid="ak-tr-comments">
        <h3 className={sectionTitle}>{k('ak.tr.comments')}</h3>
        <p className={muted}>{k('ak.tr.comments.none')}</p>
      </section>
      <details className="rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] p-4" data-testid="ak-tr-glossary">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--color-fg-primary)]">{k('ak.tr.glossary')}</summary>
        <p className={`${muted} mt-2`}>{k('ak.tr.glossary.sub')}</p>
        <Table aria-label={k('ak.tr.glossary')} className="mt-2">
          <THead><Tr><Th>{k('ak.tr.glossary.term')}</Th><Th>{k('ak.tr.glossary.sw')}</Th><Th>{k('ak.tr.glossary.status')}</Th></Tr></THead>
          <TBody>{GLOSSARY.map(g => <Tr key={g.en} data-proposed={g.proposed}><Td lang="en">{g.en}</Td><Td lang="sw">{g.sw}</Td><Td><Badge tone={g.proposed ? 'warning' : 'success'}>{g.proposed ? k('ak.tr.glossary.proposed') : k('ak.tr.glossary.approved')}</Badge></Td></Tr>)}</TBody>
        </Table>
      </details>
      <section className="space-y-2">
        <h3 className={sectionTitle}>{k('ak.tr.history')}</h3>
        <HistoryTable events={events} actors={full.actors} versions={versionNumbers} label={k('ak.tr.history')} empty={k('ak.tr.history.empty')} />
      </section>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={approve} busy={busy === 'approve'} tone="primary" title={k('ak.tr.approve')} description={k('ak.tr.confirmApprove')} confirmLabel={k('ak.tr.approve')} />
    </div>
  );
}

/** Two versions side by side, field by field. */
/**
 * Draft preview (AI-2D1): this version's own words, as a customer would read them, from the server's preview route.
 * It is not a simulation: no question is matched and nothing can be served from here. View-only staff do not get it.
 */
function DraftPreviewPanel({ versionId, permissions }: { versionId: string; permissions: Perm[] }) {
  const { k, kx, token } = useAk();
  const allowed = has(permissions, 'knowledge_author', 'knowledge_review', 'knowledge_publish', 'knowledge_translate', 'knowledge_translation_review');
  const [locale, setLocale] = useState<'en' | 'sw'>('en');
  const [data, setData] = useState<DraftPreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!allowed) return undefined;
    let live = true;
    setData(null); setFailed(null);
    knowledgeApi.previewDraft(token, versionId, locale).then(d => { if (live) setData(d); }).catch(e => { if (live) setFailed(errorText(e, k)); });
    return () => { live = false; };
  }, [allowed, token, versionId, locale, k]);
  if (!allowed) return <Alert tone="info"><span data-testid="ak-dp-why">{k('ak.dp.why')}</span></Alert>;
  return (
    <div className="space-y-4" data-testid="ak-dp" data-mode={data?.mode ?? ''} data-eligible={data ? String(data.customerEligible) : ''} data-class={data?.classification ?? ''}>
      <div>
        <h3 className={sectionTitle}>{k('ak.dp.title')}</h3>
        <p className={muted}>{k('ak.dp.sub')}</p>
      </div>
      <div role="group" aria-label={k('ak.dp.language')} data-testid="ak-dp-locale">
        <Segmented value={locale} options={[['en', k('ak.lang.en')], ['sw', k('ak.lang.sw')]]} onChange={v => setLocale(v === 'sw' ? 'sw' : 'en')} />
      </div>
      {failed && <ErrorState title={k('ak.dp.failed')} message={failed} />}
      {!failed && !data && <SkeletonCard />}
      {data && (
        <>
          {data.mode === 'draft_preview'
            ? <Alert tone="warning"><strong data-testid="ak-dp-banner">{k('ak.dp.banner')}</strong></Alert>
            : <Alert tone="success"><span data-testid="ak-dp-inforce">{k('ak.dp.tag.inForce')}</span></Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={data.mode === 'draft_preview' ? 'warning' : 'success'}><span data-testid="ak-dp-tag">{data.mode === 'draft_preview' ? k('ak.dp.tag.draft') : k('ak.dp.tag.inForce')}</span></Badge>
            <StateBadge state={data.version.displayState} />
            <Badge tone={data.classification === 'customer_eligible' ? 'success' : 'gray'}><span data-testid="ak-dp-class" title={kx('ak.class.why.', data.classification)}>{k('ak.class.label')}: {kx('ak.class.', data.classification)}</span></Badge>
            <span className={muted} data-testid="ak-dp-kind">{data.synthetic ? k('ak.dp.synthetic') : k('ak.dp.proposed')}</span>
          </div>
          {data.response
            ? <Preview title={data.response.title} answer={data.response.text} />
            : <Alert tone="info"><span data-testid="ak-dp-missing">{k('ak.dp.missing')}</span></Alert>}
          <Card><CardContent>
            <h3 className={sectionTitle}>{k('ak.dp.outstanding')}</h3>
            {data.outstanding.length
              ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--color-fg-secondary)]" data-testid="ak-dp-outstanding">{data.outstanding.map(o => <li key={o} data-code={o}>{kx('ak.dp.out.', o, o)}</li>)}</ul>
              : <p className={`${muted} mt-2`} data-testid="ak-dp-outstanding-none">{k('ak.dp.outstanding.none')}</p>}
          </CardContent></Card>
        </>
      )}
    </div>
  );
}

function Compare({ full, options }: { full: ArticleFull; options: Options }) {
  const { k, kx, when } = useAk();
  const versionLabel = useVersionLabel();
  const [left, setLeft] = useState(full.versions[1]?.id ?? '');
  const [right, setRight] = useState(full.versions[0]?.id ?? '');
  if (full.versions.length < 2) return <p className={muted} data-testid="ak-compare-one">{k('ak.cmp.one')}</p>;
  const a = full.versions.find(v => v.id === left) ?? full.versions[1];
  const b = full.versions.find(v => v.id === right) ?? full.versions[0];
  const product = (key: string) => options.products.find(p => p.key === key)?.name ?? key;
  const text = (v: VersionFull, locale: string, field: 'title' | 'question' | 'answer') => v.translations.find(t => t.locale === locale)?.[field] ?? '';
  const list = (v: VersionFull, locale: string, field: 'alternativeQuestions' | 'keywords') => arr(v.translations.find(t => t.locale === locale)?.[field]).join('\n');
  const rows: [string, string, string][] = [
    [k('ak.lib.col.state'), kx('ak.state.', a.displayState), kx('ak.state.', b.displayState)],
    [`${k('ak.f.title')} (EN)`, text(a, 'en', 'title'), text(b, 'en', 'title')], [`${k('ak.f.question')} (EN)`, text(a, 'en', 'question'), text(b, 'en', 'question')],
    [`${k('ak.f.answer')} (EN)`, text(a, 'en', 'answer'), text(b, 'en', 'answer')], [`${k('ak.f.alt')} (EN)`, list(a, 'en', 'alternativeQuestions'), list(b, 'en', 'alternativeQuestions')],
    [`${k('ak.f.keywords')} (EN)`, list(a, 'en', 'keywords'), list(b, 'en', 'keywords')],
    [`${k('ak.f.title')} (SW)`, text(a, 'sw', 'title'), text(b, 'sw', 'title')], [`${k('ak.f.answer')} (SW)`, text(a, 'sw', 'answer'), text(b, 'sw', 'answer')],
    [k('ak.f.product'), product(a.productKey), product(b.productKey)], [k('ak.f.audience'), kx('ak.audience.', a.audience), kx('ak.audience.', b.audience)],
    [k('ak.f.roles'), arr(a.authorisedRoles).map(r => kx('ak.role.', r)).join(', '), arr(b.authorisedRoles).map(r => kx('ak.role.', r)).join(', ')],
    [k('ak.f.flags'), arr(a.requiredFlags).join(', '), arr(b.requiredFlags).join(', ')], [k('ak.f.sensitivity'), kx('ak.sens.', a.sensitivity), kx('ak.sens.', b.sensitivity)],
    [k('ak.f.capability'), kx('ak.cap.', a.capability), kx('ak.cap.', b.capability)], [k('ak.f.sourceRef'), a.sourceRef ?? '', b.sourceRef ?? ''],
    [k('ak.f.sourceVerified'), when(a.sourceVerifiedAt), when(b.sourceVerifiedAt)], [k('ak.f.effective'), when(a.effectiveAt), when(b.effectiveAt)], [k('ak.f.expires'), when(a.expiresAt), when(b.expiresAt)],
  ];
  const pick = (value: string, set: (v: string) => void, label: string, testId: string) => (
    <Field label={label}><Select value={value} onChange={e => set(e.target.value)} data-testid={testId}>{full.versions.map(v => <option key={v.id} value={v.id}>{versionLabel(v, full.inForceVersionId === v.id)}</option>)}</Select></Field>
  );
  return (
    <div className="space-y-4" data-testid="ak-compare">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{pick(a.id, setLeft, k('ak.cmp.left'), 'ak-cmp-left')}{pick(b.id, setRight, k('ak.cmp.right'), 'ak-cmp-right')}</div>
      <Table aria-label={k('ak.cmp.table')}>
        <THead><Tr><Th>{k('ak.cmp.field')}</Th><Th>{k('ak.art.version')} {a.version}</Th><Th>{k('ak.art.version')} {b.version}</Th><Th><span className="sr-only">{k('ak.cmp.changed')}</span></Th></Tr></THead>
        <TBody>{rows.map(([label, x, y]) => (
          <Tr key={label} data-testid="ak-cmp-row" data-changed={x !== y}>
            <Th scope="row">{label}</Th><Td className="max-w-[22rem] whitespace-pre-wrap break-words align-top">{x}</Td><Td className="max-w-[22rem] whitespace-pre-wrap break-words align-top">{y}</Td>
            <Td>{x !== y ? <Badge tone="warning">{k('ak.cmp.changed')}</Badge> : <span className="text-xs text-[var(--color-fg-tertiary)]">{k('ak.cmp.same')}</span>}</Td>
          </Tr>
        ))}</TBody>
      </Table>
    </div>
  );
}
