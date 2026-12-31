'use client';
import { useApp } from '../../app/providers';
import type { SubscriptionTierConfig } from '@/lib/api';
import { Button, Input, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { AGREED_PLANS, LEVEL_KEYS, PASS_BUDGET, PASS_LEVELS, PASS_MAX_VISITS, allGymsValid, planPreview } from '@/lib/pass-visits';

const whole = (s: string) => (s.trim() === '' ? null : Number(s));

/**
 * Settings, FitFlex staff only: the total each pass has when passes open every gym level (PASS_ALL_GYMS), with what a
 * member would get at each level worked out beside it. The rows are the tiers of the table above.
 */
export function PassAllGymsEditor({ tiers, update }: {
  tiers: SubscriptionTierConfig[];
  update: (idx: number, patch: Partial<SubscriptionTierConfig>) => void;
}) {
  const { t } = useApp();
  const fill = () => tiers.forEach((row, i) => { const p = AGREED_PLANS[row.key?.trim() ?? '']; if (p) update(i, { allGyms: { ...p } }); });
  return (
    <section className="space-y-3 border-t border-[var(--color-border-secondary)] pt-4" aria-labelledby="pass-all-gyms" data-testid="pass-all-gyms-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id="pass-all-gyms" className="text-sm font-semibold text-[var(--color-fg-primary)]">{t('plv.set.title')}</h4>
        <Button variant="secondary" size="sm" onClick={fill} data-testid="pass-all-gyms-fill">{t('plv.set.fill')}</Button>
      </div>
      <p className="max-w-3xl text-sm text-[var(--color-fg-secondary)]">{t('plv.set.intro')}</p>
      <p className="max-w-3xl text-sm text-[var(--color-fg-tertiary)]">{t('plv.set.off')}</p>
      <Table aria-label={t('plv.set.title')} className="ui-table-dense [&_th]:!whitespace-normal">
        <THead>
          <Tr>
            <Th>{t('plv.set.pass')}</Th>
            <Th>{t('plv.set.budget')}</Th>
            <Th>{t('plv.set.maxVisits')}</Th>
            <Th>{t('plv.set.maxLuxury')}</Th>
            {PASS_LEVELS.map(l => <Th key={l} className="!text-right">{t(LEVEL_KEYS[l])}</Th>)}
            <Th className="w-10"><span className="sr-only">{t('plv.set.clear')}</span></Th>
          </Tr>
        </THead>
        <TBody>
          {tiers.map((row, i) => {
            const plan = row.allGyms ?? null;
            const preview = planPreview(row);
            const set = (patch: Partial<NonNullable<SubscriptionTierConfig['allGyms']>>) => {
              const { maxLuxury, ...rest } = { budget: plan?.budget ?? null, maxVisits: plan?.maxVisits ?? null, maxLuxury: plan?.maxLuxury ?? null, ...patch };
              // An empty Luxury limit is no limit, so it is left out.
              const next = maxLuxury === null ? rest : { ...rest, maxLuxury };
              update(i, { allGyms: Object.values(next).every(v => v === null) ? null : next });
            };
            const number = (field: 'budget' | 'maxVisits' | 'maxLuxury', range: { min: number; max: number }) => (
              // Fixed-width wrapper: .ui-input is width 100%, so a width class on the input itself doesn't hold.
              <div className="w-24">
                <Input size="sm" className="text-right font-mono tabular-nums" type="number" min={range.min} max={range.max} step={1}
                  aria-label={`${row.label || row.key}: ${t(`plv.set.${field}`)}`} aria-invalid={!allGymsValid(row)}
                  value={plan?.[field] ?? ''} onChange={e => set({ [field]: whole(e.target.value) })} data-testid={`all-gyms-${i}-${field}`} />
              </div>
            );
            return (
              <Tr key={i} data-testid={`all-gyms-row-${i}`}>
                <Td>
                  {row.label || row.key}
                  {!allGymsValid(row) && <p className="mt-1 max-w-[14rem] text-xs text-[var(--color-error-700)]" data-testid={`all-gyms-${i}-error`}>{t('plv.set.err')}</p>}
                </Td>
                <Td>{number('budget', PASS_BUDGET)}</Td>
                <Td>{number('maxVisits', PASS_MAX_VISITS)}</Td>
                <Td>{number('maxLuxury', PASS_MAX_VISITS)}</Td>
                {PASS_LEVELS.map(l => <Td key={l} className="text-right tabular-nums" data-testid={`all-gyms-${i}-${l}`}>{preview ? preview[l] : '—'}</Td>)}
                <Td>{plan && <Button variant="ghost" size="sm" onClick={() => update(i, { allGyms: null })} data-testid={`all-gyms-${i}-clear`}>{t('plv.set.clear')}</Button>}</Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
    </section>
  );
}
