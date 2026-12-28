'use client';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import { useApp } from '../../providers';
import { api, ApiError, SocialReport, SocialReportStatus } from '@/lib/api';
import type { Locale, MessageKey } from '@/lib/i18n';
import { Alert, Badge, Button, Card, CardContent, EmptyState, ErrorState, PageHeader, SkeletonText, tabListKeys, useToast } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { fmt } from '@/lib/vendor';
import { oldestFirst, waitingText } from '@/lib/waiting';

const TABS: SocialReportStatus[] = ['open', 'actioned', 'dismissed'];
type LegacyType = 'comment' | 'group' | 'activity' | 'user';
type ReviewType = 'gym_review' | 'trainer_review' | 'product_review';
type ThreadType = 'trainer_enquiry' | 'shop_enquiry';
type T = (key: MessageKey) => string;
/** The "take it down" action of the original types; a reported person has none (Dismiss, or Clear username). */
const REMOVE_LABEL: Record<Exclude<LegacyType, 'user'>, MessageKey> = {
  comment: 'socialReports.action.removeComment',
  group: 'socialReports.action.closeGroup',
  activity: 'socialReports.action.stopSharing',
};
/** Reports asked for at a time (the server allows up to 200); "Load more" fetches the next page. */
const PAGE_SIZE = 50;

function describe(r: SocialReport, t: T) {
  const x = r.target;
  if (!x) return t('socialReports.legacy.gone');
  const handle = (u?: string | null) => (u ? ` (@${u})` : '');
  switch (r.targetType) {
    case 'comment': return `${fmt(t('socialReports.legacy.comment'), { text: x.text ?? '', author: x.author ?? t('socialReports.legacy.aMember') })}${handle(x.authorUsername)}${x.removed ? ` ${t('socialReports.legacy.comment.removed')}` : ''}`;
    case 'group': return `${fmt(t('socialReports.legacy.group'), { name: x.name ?? '' })}${x.archived ? ` ${t('socialReports.legacy.group.closed')}` : ''}`;
    case 'activity': return `${fmt(t('socialReports.legacy.activity'), { owner: x.owner ?? t('socialReports.legacy.aMemberStart'), type: x.type ?? t('socialReports.legacy.activity.type') })}${x.title ? ` “${x.title}”` : ''}`;
    case 'user': return `${fmt(t('socialReports.legacy.user'), { name: x.displayName ?? '' }).trimEnd()}${handle(x.username)}`;
    default: return '';
  }
}

// R8-B: reported reviews and enquiry threads (server flag UGC_REPORTS_EXTENDED; no portal flag, the types simply
// never arrive while it is off). A type this page does not know is 'unknown': a neutral row, Dismiss only.
const isLegacy = (type: string): type is LegacyType => type === 'comment' || type === 'group' || type === 'activity' || type === 'user';
const isReview = (type: string): type is ReviewType => type === 'gym_review' || type === 'trainer_review' || type === 'product_review';
const isThread = (type: string): type is ThreadType => type === 'trainer_enquiry' || type === 'shop_enquiry';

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
const REPORTER_ROLE: Record<string, MessageKey> = {
  member: 'socialReports.reporterRole.member',
  trainer: 'socialReports.reporterRole.trainer',
  vendor: 'socialReports.reporterRole.vendor',
  vendor_staff: 'socialReports.reporterRole.vendor_staff',
  gym_operator: 'socialReports.reporterRole.gym_operator',
  gym_staff: 'socialReports.reporterRole.gym_staff',
  corporate_hr: 'socialReports.reporterRole.corporate_hr',
  event_organizer: 'socialReports.reporterRole.event_organizer',
  organizer_staff: 'socialReports.reporterRole.organizer_staff',
  admin: 'socialReports.reporterRole.admin',
};
const REPORTER_PARTY: Record<string, MessageKey> = {
  member: 'socialReports.reporterParty.member',
  trainer: 'socialReports.reporterParty.trainer',
  customer: 'socialReports.reporterParty.customer',
  vendor: 'socialReports.reporterParty.vendor',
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
  // An admin may read a thread only while its report is open: afterwards the server sends neither `messages` nor
  // `subject` (UGC_REPORTS.md). Nothing written is drawn for a closed report, whatever arrives.
  const readable = r.status === 'open';
  const messages = readable && Array.isArray(target.messages) ? target.messages : [];
  const roleLabel = (role: string) => (ROLE[role] ? t(ROLE[role]) : role);
  const nameOf = (role: string) => parties.find(p => p.role === role)?.name ?? null;
  const statusKey = THREAD_STATUS[target.status ?? ''];
  return (
    <div className="mt-2 space-y-2" data-testid={`report-thread-${r.id}`}>
      {readable ? (
        <p className="flex items-start gap-2 rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] px-3 py-2 text-xs text-[var(--color-fg-secondary)]" data-testid={`report-private-notice-${r.id}`}>
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('socialReports.thread.privateNotice')}
        </p>
      ) : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-[var(--color-fg-tertiary)]">{t('socialReports.thread.between')}</dt>
        <dd className="text-[var(--color-fg-primary)]" data-testid={`report-parties-${r.id}`}>
          {parties.map((p, i) => (
            <span key={`${p.role}-${i}`}>{i > 0 ? ' · ' : ''}{roleLabel(p.role)}: <span className="font-medium">{p.name || t('socialReports.role.nameMissing')}</span></span>
          ))}
        </dd>
        {readable && r.targetType === 'shop_enquiry' && target.subject ? (
          <>
            <dt className="text-[var(--color-fg-tertiary)]">{t('socialReports.thread.subject')}</dt>
            <dd className="break-words text-[var(--color-fg-primary)]">{target.subject}</dd>
          </>
        ) : null}
        <dt className="text-[var(--color-fg-tertiary)]">{t('socialReports.thread.status')}</dt>
        <dd><Badge tone="gray">{statusKey ? t(statusKey) : t('socialReports.status.unknown')}</Badge></dd>
      </dl>
      {!readable ? (
        <p className="flex items-start gap-2 text-xs text-[var(--color-fg-tertiary)]" data-testid={`report-thread-closed-${r.id}`}>
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('socialReports.thread.closedNotice')}
        </p>
      ) : messages.length === 0 ? (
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

/** Who filed a report on a review or a conversation: their role, which side of a thread, and the caution for a reviewed business. */
function ReporterContext({ r, t }: { r: SocialReport; t: T }) {
  if (!isReview(r.targetType) && !isThread(r.targetType)) return null;
  const role = r.reporterRole === undefined ? null
    : r.reporterRole === null ? t('socialReports.reporterRole.gone')
    : t(REPORTER_ROLE[r.reporterRole] ?? 'socialReports.reporterRole.other');
  const party = isThread(r.targetType) && r.reporterParty ? REPORTER_PARTY[r.reporterParty] : undefined;
  const ownReview = isReview(r.targetType) && r.reporterIsSubjectOwner === true;
  if (!role && !party && !ownReview) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {ownReview && isReview(r.targetType) ? (
        <div role="note" data-testid={`report-owner-caution-${r.id}`}
          className="flex items-start gap-2 rounded-[var(--radius-lg)] border border-[var(--color-warning-300)] bg-[var(--color-warning-50)] px-3 py-2 text-xs text-[var(--color-warning-700)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p><span className="font-semibold">{t(`socialReports.ownerCaution.${r.targetType}`)}</span> {t('socialReports.ownerCaution.body')}</p>
        </div>
      ) : null}
      {(role || party) && (
        <p className="text-xs text-[var(--color-fg-secondary)]" data-testid={`report-reporter-${r.id}`}>
          {role ? fmt(t('socialReports.reporterRole'), { role }) : null}
          {role && party ? ' · ' : null}
          {party ? t(party) : null}
        </p>
      )}
    </div>
  );
}

/** Admin: the report queue — comments, activities, people and groups, and (server flag on) reviews and enquiry threads. */
export default function AdminSocialPage() {
  const { token, t, locale } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState<SocialReportStatus>('open');
  const [rows, setRows] = useState<SocialReport[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  // Phase 2B S7: the list failed to load (shown with a retry, never as "Nothing here"), and the action
  // waiting on the portal's own confirm dialog.
  const [loadFailed, setLoadFailed] = useState(false);
  const [asking, setAsking] = useState<{ report: SocialReport; action: 'remove' | 'clear_username' | 'restore_review' } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Only the latest list request may write to the page (a slow answer for another tab is dropped).
  const requestRef = useRef(0);

  /** The first page of the current tab. */
  const load = async () => {
    if (!token) return;
    const mine = ++requestRef.current;
    setError(null);
    try {
      const out = await api.socialReports(token, tab, { limit: PAGE_SIZE });
      if (mine !== requestRef.current) return;
      setRows(out.reports ?? []); setNextCursor(out.nextCursor ?? null); setLoadFailed(false);
    } catch {
      if (mine !== requestRef.current) return;
      setLoadFailed(true); setRows([]); setNextCursor(null);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setRows(null); setNextCursor(null); load(); }, [token, tab]);

  /** The next page, added under the rows already shown. */
  const loadMore = async () => {
    if (!token || !nextCursor || loadingMore) return;
    const mine = ++requestRef.current;
    setError(null); setLoadingMore(true);
    try {
      const out = await api.socialReports(token, tab, { limit: PAGE_SIZE, cursor: nextCursor });
      if (mine !== requestRef.current) return;
      setRows(cur => { const seen = new Set((cur ?? []).map(x => x.id)); return [...(cur ?? []), ...(out.reports ?? []).filter(x => !seen.has(x.id))]; });
      setNextCursor(out.nextCursor ?? null);
    } catch {
      if (mine === requestRef.current) setError('socialReports.error.loadMore');
    } finally { setLoadingMore(false); }
  };

  const resolve = async (r: SocialReport, action: 'remove' | 'dismiss' | 'clear_username', confirmed = false) => {
    if (!token) return;
    if (action !== 'dismiss' && !confirmed) { setAsking({ report: r, action }); return; }
    setError(null); setBusyId(r.id);
    try {
      await api.resolveSocialReport(token, r.id, action);
      // A resolved report leaves the open list. The pages already loaded stay; an emptied page with more behind it is asked for again.
      const left = (rows ?? []).filter(x => x.id !== r.id);
      if (left.length === 0 && nextCursor) { setRows(null); await load(); } else setRows(left);
    } catch { setError('socialReports.error.update'); } finally { setBusyId(null); }
  };

  /** Put a hidden product review back (POST /admin/product-reviews/:id/moderate). The report itself does not change. */
  const restoreReview = async (r: SocialReport) => {
    if (!token) return;
    setError(null); setBusyId(r.id);
    try {
      const out = await api.moderateProductReview(token, r.targetId, 'restore');
      setRows(cur => (cur ?? []).map(x => (x.targetType === 'product_review' && x.targetId === r.targetId && x.target ? { ...x, target: { ...x.target, status: out?.status ?? 'published' } } : x)));
      toast.success(t('socialReports.restore.done'));
    } catch (err) {
      const gone = err instanceof ApiError && err.status === 404 && (err.body as { error?: string } | null)?.error === 'review_not_found';
      setError(gone ? 'socialReports.restore.gone' : 'socialReports.restore.failed');
    } finally { setBusyId(null); }
  };

  /** The "take it down" action for a report, in words; null when this page has none for the type. */
  const removeLabel = (r: SocialReport): string | null => {
    if (isReview(r.targetType)) return t('socialReports.action.hideReview');
    if (isThread(r.targetType)) return t('socialReports.action.closeThread');
    return isLegacy(r.targetType) && r.targetType !== 'user' ? t(REMOVE_LABEL[r.targetType]) : null;
  };
  const typeLabel = (type: string) => (isReview(type) || isThread(type) || isLegacy(type) ? t(`socialReports.type.${type}`) : t('socialReports.type.other'));
  const askingType = asking?.report.targetType ?? '';
  const confirm: { title: string; description: string; confirmLabel?: string; tone?: 'danger' | 'primary' } = !asking ? { title: '', description: '' }
    : asking.action === 'restore_review' ? { title: t('socialReports.confirm.restoreReview.title'), description: t('socialReports.confirm.restoreReview.body'), confirmLabel: t('socialReports.action.restoreReview'), tone: 'primary' }
    : asking.action === 'clear_username' ? { title: fmt(t('socialReports.confirm.clearUsername.title'), { username: asking.report.target?.username ?? '' }), description: t('socialReports.confirm.clearUsername.body'), confirmLabel: t('socialReports.action.clearUsername') }
    : isReview(askingType) ? { title: t('socialReports.confirm.hideReview.title'), description: t('socialReports.confirm.hideReview.body'), confirmLabel: removeLabel(asking.report) ?? undefined }
    : isThread(askingType) ? { title: t('socialReports.confirm.closeThread.title'), description: t('socialReports.confirm.closeThread.body'), confirmLabel: removeLabel(asking.report) ?? undefined }
    : { title: fmt(t('socialReports.confirm.legacy.title'), { action: removeLabel(asking.report) ?? '' }), description: t('socialReports.confirm.legacy.body'), confirmLabel: removeLabel(asking.report) ?? undefined };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('socialReports.title')}
        description={t('socialReports.description')}
        actions={<Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" aria-hidden="true" />{t('socialReports.refresh')}</Button>}
      />
      {error && <Alert tone="error"><span data-testid="reports-error">{t(error)}</span></Alert>}
      {loadFailed && (
        <div data-testid="reports-load-error">
          <ErrorState title={t('socialReports.loadError.title')} message={t('adminLoad.listBody')} onRetry={load} retryLabel={t('common.tryAgain')} />
        </div>
      )}
      <ConfirmDialog
        open={!!asking}
        onClose={() => setAsking(null)}
        onConfirm={() => {
          const a = asking; setAsking(null);
          if (!a) return;
          if (a.action === 'restore_review') void restoreReview(a.report); else void resolve(a.report, a.action, true);
        }}
        title={confirm.title}
        description={confirm.description}
        confirmLabel={confirm.confirmLabel}
        cancelLabel={t('common.cancel')}
        tone={confirm.tone}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" onKeyDown={tabListKeys} aria-label={t('socialReports.tabs.label')} className="flex max-w-full flex-wrap gap-1 rounded-[var(--radius-2xl)] bg-[var(--color-bg-tertiary)] p-1">
          {TABS.map(x => (
            <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)}
              className={`flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold ${tab === x ? 'bg-[var(--color-bg-primary)] text-[var(--color-fg-primary)] shadow-[var(--shadow-sm)]' : 'text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]'}`}>
              {t(`socialReports.tab.${x}`)}
            </button>
          ))}
        </div>
        {/* The server's order: open reports longest-waiting first, decided ones newest first. */}
        {(rows ?? []).length > 0 && <p className="text-sm text-[var(--color-fg-tertiary)]" data-testid="reports-order-note">{t(tab === 'open' ? 'wait.oldestFirst' : 'socialReports.order.newestFirst')}</p>}
      </div>
      {loadFailed ? null : (
      <Card>
        <CardContent className="p-0">
          {rows == null ? <div className="space-y-4 p-4" aria-busy="true" data-testid="reports-loading"><SkeletonText lines={3} /><SkeletonText lines={3} /></div> : rows.length === 0 ? (
            <div className="p-4"><EmptyState title={t('socialReports.empty')} /></div>
          ) : (
            <>
            <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="report-list">
              {/* Open reports: longest-waiting first (the server's order, kept across pages). Decided ones keep the server's order. */}
              {(tab === 'open' ? oldestFirst(rows, r => r.createdAt) : rows).map(r => {
                const legacy = isLegacy(r.targetType);
                const extended = isReview(r.targetType) || isThread(r.targetType);
                const remove = removeLabel(r);
                // A hidden product review can be put back from its resolved report (gym and trainer reviews: the Reviews page).
                const restorable = r.status !== 'open' && r.targetType === 'product_review' && r.target?.status === 'hidden';
                const reporter = r.reporter ?? t(legacy ? 'socialReports.reporter.member' : 'socialReports.reporter.someone');
                return (
                <li key={r.id} data-testid={`report-${r.id}`} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-[min(100%,16rem)] flex-1">
                    <p className="flex items-center gap-2">
                      <Badge tone="gray">{typeLabel(r.targetType)}</Badge>
                      <span className="font-medium">
                        {legacy ? describe(r, t) : extended ? (r.target ? null : t('socialReports.gone')) : t('socialReports.unknown.body')}
                      </span>
                    </p>
                    <ReportedReview r={r} t={t} />
                    <ReportedThread r={r} t={t} locale={locale} />
                    <ReporterContext r={r} t={t} />
                    <p className="mt-1 text-xs text-[var(--color-fg-quaternary)]">
                      {fmt(t('socialReports.reportedBy'), { name: reporter })} · {new Date(r.createdAt).toLocaleString(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' })}
                      {r.reason ? ` · “${r.reason}”` : ''}
                    </p>
                    {r.status === 'open' && waitingText(r.createdAt, t) && (
                      <p className="mt-1 text-xs font-medium text-[var(--color-fg-primary)]" data-testid={`report-wait-${r.id}`}>{t('wait.column')}: {waitingText(r.createdAt, t)}</p>
                    )}
                  </div>
                  {r.status === 'open' && (
                    <div className="flex flex-wrap gap-2">
                      {remove && <Button size="sm" disabled={busyId === r.id} data-testid={extended ? `report-remove-${r.id}` : undefined} onClick={() => resolve(r, 'remove')}>{remove}</Button>}
                      {r.targetType === 'user' && r.target?.username && <Button size="sm" disabled={busyId === r.id} data-testid="clear-username" onClick={() => resolve(r, 'clear_username')}>{t('socialReports.action.clearUsername')}</Button>}
                      <Button size="sm" variant="secondary" disabled={busyId === r.id} onClick={() => resolve(r, 'dismiss')}>{t('socialReports.action.dismiss')}</Button>
                    </div>
                  )}
                  {restorable && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" disabled={busyId === r.id} data-testid={`report-restore-${r.id}`} onClick={() => setAsking({ report: r, action: 'restore_review' })}>{t('socialReports.action.restoreReview')}</Button>
                    </div>
                  )}
                </li>
                );
              })}
            </ul>
            {nextCursor && (
              <div className="flex justify-center border-t border-[var(--color-border-secondary)] p-3">
                <Button variant="secondary" size="sm" loading={loadingMore} onClick={loadMore} data-testid="reports-load-more">{t('socialReports.loadMore')}</Button>
              </div>
            )}
            </>
          )}
        </CardContent>
      </Card>
      )}
      <p className="flex items-start gap-2 text-xs text-[var(--color-fg-quaternary)]">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {t('socialReports.footer')}
      </p>
    </div>
  );
}
