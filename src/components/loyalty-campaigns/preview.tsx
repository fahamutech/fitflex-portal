'use client';
import { useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Segmented, Spinner } from '@/components/shared';
import { campaignApi, type FieldError, type MemberPreview } from '@/lib/loyalty-campaigns';
import { explain, fieldError, useTx } from './common';

/** The server's D-R102 worked examples (R.standardPreviewScenarios). */
const SCN = ['E1_pass_visits_in_window', 'E2_pass_ended_visits_in_window', 'E3_direct_member', 'E4_direct_and_pass', 'E5_old_visits_only', 'E5b_old_visits_plus_one_new', 'E6_rejoin'];
/** memberEligibility reasons a preview can give (R.MEMBER_ELIGIBILITY). */
const REASONS = ['visits_required', 'programme_unavailable', 'gym_unavailable', 'campaign_unavailable', 'campaign_expired', 'enrolment_closed', 'campaign_paused',
  'administrative_restriction', 'membership_required', 'membership_expired', 'category_excluded', 'already_enrolled', 'already_rewarded', 'campaign_full'];

/**
 * M7-2 item 16 (D-R89, D-R102): what members will see, in English and Swahili, and how the join rules treat example
 * members — computed by the server with the same rules members get. Also the "ready to send?" check (validate, dry run).
 * Never shows the partner cost or inventory figures.
 */
export function MemberPreviewPanel({ gymId, campaignId, version }: { gymId: string; campaignId: string; version: number | null }) {
  const { token, locale } = useApp(); const tx = useTx();
  const [lang, setLang] = useState<'en' | 'sw'>(locale === 'sw' ? 'sw' : 'en');
  const [p, setP] = useState<MemberPreview | null>(null); const [check, setCheck] = useState<{ valid: boolean; fields: FieldError[] } | null>(null);
  const [err, setErr] = useState<string | null>(null); const [n, setN] = useState(0);
  useEffect(() => {
    if (!token) return;
    let gone = false;
    setErr(null);
    Promise.all([campaignApi.memberPreview(token, gymId, campaignId), campaignApi.validate(token, gymId, campaignId)])
      .then(([pv, v]) => { if (!gone) { setP(pv); setCheck(v); } })
      .catch(e => { if (!gone) setErr(explain(e, tx).message); });
    return () => { gone = true; };
  }, [token, gymId, campaignId, version, n, tx]);

  if (err) return <Alert tone="error">{err} <Button size="sm" variant="secondary" className="ms-3" onClick={() => setN(x => x + 1)}>{tx('pc.retry')}</Button></Alert>;
  if (!p || !check) return <p className="flex items-center gap-2 text-sm"><Spinner className="h-4 w-4" /> {tx('pc.p.loading')}</p>;
  const m = p.member;
  const text = (v: { en: string; sw: string }) => (lang === 'sw' ? v.sw || v.en : v.en);
  const swMissing = [m.name, m.description, m.rewardName, m.rewardDescription, m.terms].some(v => !v.sw?.trim());
  const dir = m.eligibleCategories.includes('direct'); const pass = m.eligibleCategories.includes('platform_pass');

  return (
    <div className="space-y-6" data-testid="pc-preview">
      <div className={`rounded-[var(--radius-lg)] p-4 ${check.valid ? 'bg-[var(--color-success-50)]' : 'bg-[var(--color-warning-50)]'}`} data-testid="pc-check" data-valid={String(check.valid)}>
        <p className="font-semibold">{tx('pc.check.title')}</p>
        <p className="text-sm">{tx(check.valid ? 'pc.check.ok' : 'pc.check.bad')}</p>
        {!check.valid && <ul className="mt-2 list-disc ps-5 text-sm">{check.fields.map(f => <li key={f.path}>{tx(`pc.f.${f.path.split('.')[0] === 'stampsRequired' ? 'stamps' : f.path.split('.')[0]}`)}: {fieldError([f], f.path, tx)}</li>)}</ul>}
        <Button size="sm" variant="ghost" onClick={() => setN(x => x + 1)}>{tx('pc.check.run')}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium">{tx('pc.p.lang')}</span>
        <Segmented value={lang} onChange={v => setLang(v as 'en' | 'sw')} options={[['en', tx('pc.f.en')], ['sw', tx('pc.f.sw')]]} />
      </div>
      {lang === 'sw' && swMissing && <Alert tone="warning">{tx('pc.p.missingSw')}</Alert>}
      <article lang={lang} className="mx-auto max-w-sm space-y-3 rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] p-5 shadow-[var(--shadow-sm)]" data-testid="pc-member-card" aria-label={tx('pc.p.title')}>
        <p className="text-xs uppercase tracking-wide text-[var(--color-fg-quaternary)]">{tx('pc.p.title')}</p>
        <h3 className="text-lg font-bold" data-testid="pc-pv-name">{text(m.name)}</h3>
        <p className="text-sm">{text(m.description)}</p>
        <div className="flex flex-wrap gap-1.5" aria-hidden>{Array.from({ length: Math.min(m.stampsRequired, 20) }, (_, i) =>
          <span key={i} className={`h-6 w-6 rounded-full border-2 ${i < m.welcomeCredits ? 'border-[var(--color-brand-600)] bg-[var(--color-brand-100)]' : 'border-[var(--color-border-primary)]'}`} />)}</div>
        <p className="font-semibold">{tx('pc.p.stamps', { n: m.stampsRequired })}: {text(m.rewardName)}</p>
        <p className="text-sm">{text(m.rewardDescription)}</p>
        <p className="text-xs text-[var(--color-fg-tertiary)]">{tx('pc.p.validity', { n: m.rewardValidityDays })} {tx('pc.p.oneADay')}</p>
        <p className="whitespace-pre-line text-xs text-[var(--color-fg-tertiary)]">{text(m.terms)}</p>
      </article>
      <section className="space-y-2" aria-labelledby="pc-pv-who">
        <h3 id="pc-pv-who" className="font-semibold">{tx('pc.p.who')}</h3>
        {dir && <p className="text-sm">{tx('pc.who.direct.rule')}</p>}
        {pass && <p className="text-sm">{tx('pc.who.pass.rule', { visits: m.passVisitsRequired, days: m.passWindowDays })}</p>}
        {m.welcomeCredits > 0 && <p className="text-sm">{tx('pc.p.welcomeUpTo', { n: m.welcomeCredits })}</p>}
      </section>
      <section className="space-y-2" aria-labelledby="pc-pv-ex">
        <h3 id="pc-pv-ex" className="font-semibold">{tx('pc.p.examples')}</h3>
        <p className="text-xs text-[var(--color-fg-quaternary)]">{tx('pc.p.examples.hint')}</p>
        <ul className="space-y-2" data-testid="pc-scenarios">
          {p.scenarios.map(s => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border-secondary)] p-3 text-sm" data-testid="pc-scenario" data-id={s.id} data-eligible={String(s.eligible)}>
              <span className="flex-1">{tx(`pc.p.scn.${SCN.includes(s.id) ? s.id : 'other'}`)}</span>
              <Badge tone={s.eligible ? 'success' : 'gray'}>{tx(s.eligible ? 'pc.p.can' : 'pc.p.cannot')}</Badge>
              {s.eligible && s.welcomeCreditsUpTo > 0 && <Badge tone="brand">{tx('pc.p.welcomeUpTo', { n: s.welcomeCreditsUpTo })}</Badge>}
              {!s.eligible && REASONS.includes(s.reason) && <span className="w-full text-xs text-[var(--color-fg-tertiary)]">{tx('pc.p.reason', { reason: tx(`pc.r.${s.reason}`) })}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
