'use client';
import { useEffect, useState } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { useApp } from '../../providers';
import { api, SocialReport, SocialReportStatus } from '@/lib/api';
import type { Locale, MessageKey } from '@/lib/i18n';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, PageHeader, SkeletonText, tabListKeys } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { oldestFirst, waitingText } from '@/lib/waiting';

const TABS: { value: SocialReportStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'actioned', label: 'Removed' },
  { value: 'dismissed', label: 'Dismissed' },
];
type LegacyType = 'comment' | 'group' | 'activity' | 'user';
type ReviewType = 'gym_review' | 'trainer_review' | 'product_review';
type ThreadType = 'trainer_enquiry' | 'shop_enquiry';
const REMOVE_LABEL: Record<LegacyType, string> = {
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
    case 'user': return `Member ${t.displayName ?? ''}${t.username ? ` (@${t.username})` : ''}`;
    default: return '';
  }
}

// R8-B: reported reviews and enquiry threads (server flag UGC_REPORTS_EXTENDED; no portal flag, the types simply
// never arrive while it is off). A type this page does not know is 'unknown': a neutral row, Dismiss only.
const isLegacy = (type: string): type is LegacyType => type === 'comment' || type === 'group' || type === 'activity' || type === 'user';
const isReview = (type: string): type is ReviewType => type === 'gym_review' || type === 'trainer_review' || type === 'product_review';
const isThread = (type: string): type is ThreadType => type === 'trainer_enquiry' || type === 'shop_enquiry';

type T = (key: MessageKey) => string;
const REVIEW_STATUS: Record<string, { key: MessageKey; tone: 'success' | 'warning' | 'gray' }> = {
  published: { key: 'socialReports.review.status.published', tone: 'success' },
  flagged: { key: 'socialReports.review.status.flagged', tone: 'warning' },
  hidden: { key: 'socialReports.review.status.hidden', tone: 'gray' },
};
const THREAD_STATUS: Record<string, MessageKey> = {
  new: 'socialReports.thread.status.new',
  read: 'socialReports.thread.status.read',
  replied: 'socialReports.thread.status.replied',
  closed: 'socialReports.thread.status.closed',
  open: 'socialReports.thread.status.open',
  resolved: 'socialReports.thread.status.resolved',
};
const ROLE: Record<string, MessageKey> = {
  member: 'socialReports.role.member',
  trainer: 'socialReports.role.trainer',
  customer: 'socialReports.role.customer',
  vendor: 'socialReports.role.vendor',
};
/** The server keeps the last 50 messages of a reported thread (UGC_REPORTS.md). */
const THREAD_MESSAGE_LIMIT = 50;
const dateLocale = (locale: Locale) => (locale === 'sw' ? 'sw-TZ' : 'en-GB');

function ReportedReview({ r, t }: { r: SocialReport; t: T }) {
  const target = r.target;
  if (!target || !isReview(r.targetType)) return null;
  const status = REVIEW_STATUS[target.status ?? ''];
  return (
    <div className="mt-2 space-y-1.5" data-testid={`report-review-${r.id}`}>
      <p className="text-[var(--color-fg-secondary)]">
        {t(`socialReports.review.of.${r.targetType}`)}: <span className="font-medium text-[var(--color-fg-primary)]">{target.subjectName || t('socialReports.review.subjectMissing')}</span>
      </p>
      <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-fg-tertiary)]">
        <span>{typeof target.rating === 'number' ? t('socialReports.review.rating').replace('{rating}', String(target.rating)) : t('socialReports.review.noRating')}</span>
        <span aria-hidden="true">·</span>
        <span>{target.author ? t('socialReports.review.author').replace('{name}', target.author) : t('socialReports.review.authorUnknown')}</span>
        <span aria-hidden="true">·</span>
        <span>{t('socialReports.review.status')}:</span>
        <Badge tone={status?.tone ?? 'gray'}>{status ? t(status.key) : t('socialReports.status.unknown')}</Badge>
      </p>
      {target.text
        ? <blockquote className="whitespace-pre-wrap break-words rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] px-3 py-2 text-[var(--color-fg-primary)]">{target.text}</blockquote>
        : <p className="text-xs text-[var(--color-fg-tertiary)]">{t('socialReports.review.noText')}</p>}
    </div>
  );
}

function ReportedThread({ r, t, locale }: { r: SocialReport; t: T; locale: Locale }) {
  const target = r.target;
  if (!target || !isThread(r.targetType)) return null;
  const parties = target.parties ?? [];
  const messages = target.messages ?? [];
  const roleLabel = (role: string) => (ROLE[role] ? t(ROLE[role]) : role);
  const nameOf = (role: string) => parties.find(p => p.role === role)?.name ?? null;
  const statusKey = THREAD_STATUS[target.status ?? ''];
  return (
    <div className="mt-2 space-y-2" data-testid={`report-thread-${r.id}`}>
      <p className="flex items-start gap-2 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] px-3 py-2 text-xs text-[var(--color-fg-secondary)]" data-testid={`report-private-notice-${r.id}`}>
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {t('socialReports.thread.privateNotice')}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-[var(--color-fg-tertiary)]">{t('socialReports.thread.between')}</dt>
        <dd className="text-[var(--color-fg-primary)]" data-testid={`report-parties-${r.id}`}>
          {parties.map((p, i) => (
            <span key={`${p.role}-${i}`}>{i > 0 ? ' · ' : ''}{roleLabel(p.role)}: <span className="font-medium">{p.name || t('socialReports.role.nameMissing')}</span></span>
          ))}
        </dd>
        {r.targetType === 'shop_enquiry' && target.subject ? (
          <>
            <dt className="text-[var(--color-fg-tertiary)]">{t('socialReports.thread.subject')}</dt>
            <dd className="break-words text-[var(--color-fg-primary)]">{target.subject}</dd>
          </>
        ) : null}
        <dt className="text-[var(--color-fg-tertiary)]">{t('socialReports.thread.status')}</dt>
        <dd><Badge tone="gray">{statusKey ? t(statusKey) : t('socialReports.status.unknown')}</Badge></dd>
      </dl>
      {messages.length === 0 ? (
        <p className="text-xs text-[var(--color-fg-tertiary)]">{t('socialReports.thread.noMessages')}</p>
      ) : (
        <>
          {/* Focusable so the list can be scrolled from the keyboard. */}
          <ol tabIndex={0} aria-label={t('socialReports.thread.messages')} data-testid={`report-messages-${r.id}`}
            className="max-h-72 space-y-2 overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-3">
            {messages.map((m, i) => (
              <li key={i}>
                <p className="text-xs text-[var(--color-fg-tertiary)]">
                  <span className="font-semibold text-[var(--color-fg-secondary)]">{roleLabel(m.from)}{nameOf(m.from) ? ` · ${nameOf(m.from)}` : ''}</span>
                  {' · '}
                  {m.at ? <time dateTime={m.at}>{new Date(m.at).toLocaleString(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' })}</time> : t('socialReports.thread.noTime')}
                </p>
                <p className="whitespace-pre-wrap break-words text-[var(--color-fg-primary)]">{m.text || t('socialReports.thread.noText')}</p>
              </li>
            ))}
          </ol>
          {messages.length >= THREAD_MESSAGE_LIMIT && <p className="text-xs text-[var(--color-fg-tertiary)]">{t('socialReports.thread.lastMessages')}</p>}
        </>
      )}
    </div>
  );
}

/** Admin: reports members made about comments, activities, people and groups. */
export default function AdminSocialPage() {
  const { token, t, locale } = useApp();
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

  /** The "take it down" action for a report, in words; null when this page has none for the type. */
  const removeLabel = (r: SocialReport): string | null => {
    if (isReview(r.targetType)) return t('socialReports.action.hideReview');
    if (isThread(r.targetType)) return t('socialReports.action.closeThread');
    return isLegacy(r.targetType) && r.targetType !== 'user' ? REMOVE_LABEL[r.targetType] : null;
  };
  const typeLabel = (type: string) => (isReview(type) || isThread(type) ? t(`socialReports.type.${type}`) : isLegacy(type) ? type : t('socialReports.type.other'));
  const askingType = asking?.report.targetType ?? '';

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
        title={asking?.action === 'clear_username' ? `Clear @${asking.report.target?.username}?`
          : isReview(askingType) ? t('socialReports.confirm.hideReview.title')
          : isThread(askingType) ? t('socialReports.confirm.closeThread.title')
          : asking ? `${removeLabel(asking.report) ?? ''}?` : ''}
        description={asking?.action === 'clear_username' ? 'The member keeps their name and can pick another username, but never this one. This is logged.'
          : isReview(askingType) ? t('socialReports.confirm.hideReview.body')
          : isThread(askingType) ? t('socialReports.confirm.closeThread.body')
          : 'This is logged.'}
        confirmLabel={asking?.action === 'clear_username' ? 'Clear username' : asking ? removeLabel(asking.report) ?? undefined : undefined}
        cancelLabel={isReview(askingType) || isThread(askingType) ? t('common.cancel') : 'Cancel'}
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
              {(tab === 'open' ? oldestFirst(rows, r => r.createdAt) : rows).map(r => {
                const legacy = isLegacy(r.targetType);
                const extended = isReview(r.targetType) || isThread(r.targetType);
                const remove = removeLabel(r);
                return (
                <li key={r.id} data-testid={`report-${r.id}`} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-[min(100%,16rem)] flex-1">
                    <p className="flex items-center gap-2">
                      <Badge tone="gray">{typeLabel(r.targetType)}</Badge>
                      <span className="font-medium">
                        {legacy ? describe(r) : extended ? (r.target ? null : t('socialReports.gone')) : t('socialReports.unknown.body')}
                      </span>
                    </p>
                    <ReportedReview r={r} t={t} />
                    <ReportedThread r={r} t={t} locale={locale} />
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
                      {remove && <Button size="sm" data-testid={extended ? `report-remove-${r.id}` : undefined} onClick={() => resolve(r, 'remove')}>{remove}</Button>}
                      {r.targetType === 'user' && r.target?.username && <Button size="sm" data-testid="clear-username" onClick={() => resolve(r, 'clear_username')}>Clear username</Button>}
                      <Button size="sm" variant="secondary" onClick={() => resolve(r, 'dismiss')}>Dismiss</Button>
                    </div>
                  )}
                </li>
                );
              })}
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
