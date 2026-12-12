'use client';
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useApp } from '../../providers';
import { api, AdminReview, ReviewAction, ReviewKind, ReviewStatus } from '@/lib/api';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, PageHeader, Segmented, SkeletonText, tabListKeys } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { Stars } from '@/components/reviews';

type Tab = 'all' | ReviewStatus;
const TABS: [Tab, string][] = [['all', 'All'], ['published', 'Published'], ['flagged', 'Flagged'], ['hidden', 'Hidden']];
const STATUS_TONE: Record<ReviewStatus, 'success' | 'warning' | 'gray'> = { published: 'success', flagged: 'warning', hidden: 'gray' };
// What each state allows. Flagged and hidden reviews don't count toward a rating.
const ACTIONS: Record<ReviewStatus, [ReviewAction, string][]> = {
  published: [['flag', 'Flag'], ['hide', 'Hide']],
  flagged: [['restore', 'Restore'], ['hide', 'Hide']],
  hidden: [['restore', 'Restore']],
};

/** Admin: member reviews of gyms and trainers — hide, flag or restore. */
export default function AdminReviewsPage() {
  const { token, t } = useApp();
  const [kind, setKind] = useState<ReviewKind>('gym');
  const [tab, setTab] = useState<Tab>('all');
  const [rows, setRows] = useState<AdminReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Phase 2B S7: the list failed to load (shown with a retry, never as "No reviews here"), and the
  // review an admin asked to hide while the portal's own confirm dialog is open.
  const [loadFailed, setLoadFailed] = useState(false);
  const [hiding, setHiding] = useState<AdminReview | null>(null);

  const load = async () => {
    if (!token) return;
    setError(null);
    setRows(null);
    try { setRows(await api.adminReviews(token, kind, tab === 'all' ? undefined : tab)); setLoadFailed(false); } catch { setLoadFailed(true); setRows([]); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [token, kind, tab]);

  const moderate = async (r: AdminReview, action: ReviewAction, confirmed = false) => {
    if (!token) return;
    if (action === 'hide' && !confirmed) { setHiding(r); return; }
    setBusyId(r.id);
    try { await api.moderateReview(token, kind, r.id, action); await load(); } catch { setError('Could not update that review.'); } finally { setBusyId(null); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reviews"
        description="What members say about gyms and trainers. Flagged and hidden reviews don’t count toward ratings."
        actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" />Refresh</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {loadFailed && (
        <div data-testid="reviews-load-error">
          <ErrorState title="Reviews could not be loaded" message={t('adminLoad.listBody')} onRetry={load} retryLabel={t('common.tryAgain')} />
        </div>
      )}
      <ConfirmDialog
        open={!!hiding}
        onClose={() => setHiding(null)}
        onConfirm={() => { const r = hiding; setHiding(null); if (r) void moderate(r, 'hide', true); }}
        title="Hide this review?"
        description="It disappears from the app and stops counting toward the rating. This is logged."
        confirmLabel="Hide review"
        cancelLabel="Keep review"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={kind} options={[['gym', 'Gyms'], ['trainer', 'Trainers']]} onChange={v => setKind(v as ReviewKind)} />
        <div role="tablist" onKeyDown={tabListKeys} aria-label="Review status" className="flex max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
          {TABS.map(([value, label]) => (
            <button key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
              className={`flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold ${tab === value ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {loadFailed ? null : (
      <Card>
        <CardContent className="p-0">
          {rows == null ? <div className="space-y-4 p-4" aria-busy="true" data-testid="reviews-loading"><SkeletonText lines={3} /><SkeletonText lines={3} /></div> : rows.length === 0 ? (
            <div className="p-4"><EmptyState title="No reviews here." /></div>
          ) : (
            <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="review-list">
              {rows.map(r => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-[min(100%,16rem)] flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                      <Stars rating={r.rating} />
                      <span className="font-medium">{(kind === 'gym' ? r.gymName : r.trainerName) ?? 'Removed'}</span>
                    </p>
                    {r.text && <p className="mt-1 whitespace-pre-line">“{r.text}”</p>}
                    <p className="mt-1 text-xs text-[var(--color-fg-quaternary)]">
                      {r.memberName ?? 'A member'} · {new Date(r.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                      {r.moderatedAt ? ` · last moderated ${new Date(r.moderatedAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {ACTIONS[r.status].map(([action, label]) => (
                      <Button key={action} size="sm" variant={action === 'hide' ? 'destructive' : 'secondary'}
                        disabled={busyId === r.id} onClick={() => moderate(r, action)}>{label}</Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      )}
    </div>
  );
}
