'use client';
import { useEffect, useState } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { useApp } from '../../providers';
import { api, SocialReport, SocialReportStatus } from '@/lib/api';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, PageHeader, SkeletonText, tabListKeys } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { oldestFirst, waitingText } from '@/lib/waiting';

const TABS: { value: SocialReportStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'actioned', label: 'Removed' },
  { value: 'dismissed', label: 'Dismissed' },
];
const REMOVE_LABEL: Record<SocialReport['targetType'], string> = {
  comment: 'Remove comment',
  group: 'Close group',
  activity: 'Stop sharing it',
  user: 'Noted',
};

function describe(r: SocialReport) {
  const t = r.target;
  if (!t) return 'No longer exists';
  switch (r.targetType) {
    case 'comment': return `“${t.text ?? ''}” by ${t.author ?? 'a member'}${t.authorUsername ? ` (@${t.authorUsername})` : ''}${t.removed ? ' (removed)' : ''}`;
    case 'group': return `Group “${t.name ?? ''}”${t.archived ? ' (closed)' : ''}`;
    case 'activity': return `${t.owner ?? 'A member'}'s ${t.type ?? 'activity'}${t.title ? ` “${t.title}”` : ''}`;
    default: return `Member ${t.displayName ?? ''}${t.username ? ` (@${t.username})` : ''}`;
  }
}

/** Admin: reports members made about comments, activities, people and groups. */
export default function AdminSocialPage() {
  const { token, t } = useApp();
  const [tab, setTab] = useState<SocialReportStatus>('open');
  const [rows, setRows] = useState<SocialReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Phase 2B S7: the list failed to load (shown with a retry, never as "Nothing here"), and the action
  // waiting on the portal's own confirm dialog.
  const [loadFailed, setLoadFailed] = useState(false);
  const [asking, setAsking] = useState<{ report: SocialReport; action: 'remove' | 'clear_username' } | null>(null);

  const load = async () => {
    if (!token) return;
    setError(null);
    try { setRows((await api.socialReports(token, tab)).reports); setLoadFailed(false); } catch { setLoadFailed(true); setRows([]); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [token, tab]);

  const resolve = async (r: SocialReport, action: 'remove' | 'dismiss' | 'clear_username', confirmed = false) => {
    if (!token) return;
    if (action !== 'dismiss' && !confirmed) { setAsking({ report: r, action }); return; }
    try { await api.resolveSocialReport(token, r.id, action); await load(); } catch { setError('Could not update that report.'); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Moderation"
        description="Reports from members about comments, shared activities, people and groups."
        actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" />Refresh</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {loadFailed && (
        <div data-testid="reports-load-error">
          <ErrorState title="Reports could not be loaded" message={t('adminLoad.listBody')} onRetry={load} retryLabel={t('common.tryAgain')} />
        </div>
      )}
      <ConfirmDialog
        open={!!asking}
        onClose={() => setAsking(null)}
        onConfirm={() => { const a = asking; setAsking(null); if (a) void resolve(a.report, a.action, true); }}
        title={asking?.action === 'clear_username' ? `Clear @${asking.report.target?.username}?` : asking ? `${REMOVE_LABEL[asking.report.targetType]}?` : ''}
        description={asking?.action === 'clear_username' ? 'The member keeps their name and can pick another username, but never this one. This is logged.' : 'This is logged.'}
        confirmLabel={asking?.action === 'clear_username' ? 'Clear username' : asking ? REMOVE_LABEL[asking.report.targetType] : undefined}
        cancelLabel="Cancel"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" onKeyDown={tabListKeys} aria-label="Report status" className="flex max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
          {TABS.map(x => (
            <button key={x.value} role="tab" aria-selected={tab === x.value} onClick={() => setTab(x.value)}
              className={`flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold ${tab === x.value ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
              {x.label}
            </button>
          ))}
        </div>
        {tab === 'open' && (rows ?? []).length > 0 && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="reports-order-note">{t('wait.oldestFirst')}</p>}
      </div>
      {loadFailed ? null : (
      <Card>
        <CardContent className="p-0">
          {rows == null ? <div className="space-y-4 p-4" aria-busy="true" data-testid="reports-loading"><SkeletonText lines={3} /><SkeletonText lines={3} /></div> : rows.length === 0 ? (
            <div className="p-4"><EmptyState title="Nothing here." /></div>
          ) : (
            <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="report-list">
              {/* Open reports: longest-waiting first. Decided ones keep the server's order. */}
              {(tab === 'open' ? oldestFirst(rows, r => r.createdAt) : rows).map(r => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-[min(100%,16rem)] flex-1">
                    <p className="flex items-center gap-2"><Badge tone="gray">{r.targetType}</Badge><span className="font-medium">{describe(r)}</span></p>
                    <p className="mt-1 text-xs text-[var(--color-fg-quaternary)]">
                      Reported by {r.reporter ?? 'a member'} · {new Date(r.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                      {r.reason ? ` · “${r.reason}”` : ''}
                    </p>
                    {r.status === 'open' && waitingText(r.createdAt, t) && (
                      <p className="mt-1 text-xs font-medium text-[var(--color-fg-primary)]" data-testid={`report-wait-${r.id}`}>{t('wait.column')}: {waitingText(r.createdAt, t)}</p>
                    )}
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-2">
                      {r.targetType !== 'user' && <Button size="sm" onClick={() => resolve(r, 'remove')}>{REMOVE_LABEL[r.targetType]}</Button>}
                      {r.targetType === 'user' && r.target?.username && <Button size="sm" data-testid="clear-username" onClick={() => resolve(r, 'clear_username')}>Clear username</Button>}
                      <Button size="sm" variant="secondary" onClick={() => resolve(r, 'dismiss')}>Dismiss</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      )}
      <p className="flex items-start gap-2 text-xs text-[var(--color-fg-quaternary)]">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Reports show only what was reported. Routes, calories and other members’ activity are never shown here.
      </p>
    </div>
  );
}
