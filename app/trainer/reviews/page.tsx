'use client';
import { useCallback, useEffect, useState } from 'react';
import { TRAINER_PORTAL } from '@/lib/flags';
import { trainerWork, type TrainerReview } from '@/lib/trainer';
import { eatDay, fmt } from '@/lib/vendor';
import { Alert, Card, CardContent, EmptyState, PageHeader, Spinner } from '@/components/shared';
import { ReviewSummaryPanel, Stars } from '@/components/reviews';
import { useApp } from '../../providers';

type Data = Awaited<ReturnType<typeof trainerWork.reviews>>;

/** A trainer's own reviews (the app's reviews page): the rating summary and what members wrote. Read-only. Flag NEXT_PUBLIC_TRAINER_PORTAL. */
export default function TrainerReviewsPage() {
  const { token, t, locale } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setData(await trainerWork.reviews(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  return (
    <div className="space-y-6" data-testid="tr-reviews">
      <PageHeader title={t('tr.rev.title')} description={t('tr.rev.subtitle')} />
      {failed ? <div data-testid="tr-failed"><Alert tone="error">{t('tr.rev.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>
        : !data ? <div className="flex min-h-[30vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>
        : (
          <>
            <Card><CardContent><ReviewSummaryPanel summary={data.summary} labels={{ none: t('tr.rev.none'), reviews: n => fmt(t('tr.rev.count'), { n }) }} /></CardContent></Card>
            {data.reviews.length > 0 && (
              <ul className="space-y-3" data-testid="tr-review-list">
                {data.reviews.map((r: TrainerReview) => (
                  <li key={r.id}>
                    <Card>
                      <CardContent className="space-y-1 text-sm" data-testid={`tr-review-${r.id}`}>
                        <p className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{r.memberName || t('tr.pay.noName')}</span>
                          <span className="text-xs text-[var(--color-fg-quaternary)]">{eatDay(r.createdAt, locale)}</span>
                        </p>
                        <Stars rating={r.rating} />
                        <p className={r.text ? '' : 'text-[var(--color-fg-quaternary)]'}>{r.text || t('tr.rev.noText')}</p>
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
    </div>
  );
}
