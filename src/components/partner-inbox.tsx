'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MessageKey, messages } from '@/lib/i18n';
import { partnerInboxApi, partnerLinkFor, portalRouteFor, setPartnerUnread, type InboxMessage, type PartnerSide } from '@/lib/partner-inbox';
import { fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, EmptyState, Spinner } from '@/components/shared';
import { useApp } from '../../app/providers';

/** "Check-in notifications" (gym owner and staff, each for themselves). Hidden until the choice has loaded: a switch that might show the wrong state is worse than none. */
function CheckinAlerts() {
  const { t, token } = useApp();
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!token) return;
    // Servers from before the switch existed send nothing: it is on.
    partnerInboxApi.prefs(token).then(r => setOn(r?.preferences?.gymCheckinAlerts !== false)).catch(() => setOn(null));
  }, [token]);
  async function set(value: boolean) {
    if (!token || saving || on === null) return;
    const before = on;
    setOn(value); setSaving(true); setFailed(false);
    try { await partnerInboxApi.setCheckinAlerts(token, value); }
    catch { setOn(before); setFailed(true); } // put it back: what the page shows must be what is saved
    finally { setSaving(false); }
  }
  if (on === null) return null;
  return (
    <Card data-testid="pin-alerts">
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p id="pin-alerts-label" className="text-sm font-medium text-[var(--color-fg-primary)]">{t('pin.alerts.title')}</p>
          <p className="text-sm text-[var(--color-fg-quaternary)]">{t(on ? 'pin.alerts.on' : 'pin.alerts.off')}</p>
          {failed && <p className="text-sm text-[var(--color-error-700)]" role="alert">{t('pin.alerts.failed')}</p>}
        </div>
        <input type="checkbox" role="switch" aria-labelledby="pin-alerts-label" aria-checked={on} checked={on} disabled={saving} onChange={e => void set(e.target.checked)} className="h-6 w-6" data-testid="pin-alerts-switch" />
      </CardContent>
    </Card>
  );
}

/**
 * A partner's notifications (the app's inbox under the bell): newest first, unread marked, each with a button to the
 * portal page it is about when there is one. Opening a message marks it read; nothing here can fail the reader.
 */
export function PartnerInbox({ side }: { side: PartnerSide }) {
  const { t, token, locale } = useApp();
  const router = useRouter();
  const [rows, setRows] = useState<InboxMessage[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(locale === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const count = (n: number) => { setUnread(n); setPartnerUnread(n); };

  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try {
      const r = await partnerInboxApi.list(token);
      setRows(Array.isArray(r?.notifications) ? r.notifications : []);
      count(Number(r?.unread) || 0);
    } catch { setFailed(true); setRows(current => current ?? []); }
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  function markRead(m: InboxMessage) {
    if (!token || m.readAt) return;
    const now = new Date().toISOString();
    setRows(list => (list ?? []).map(r => (r.id === m.id ? { ...r, readAt: now } : r)));
    count(Math.max(0, unread - 1));
    // Reading must never fail for the reader; the server catches up on the next load.
    partnerInboxApi.markRead(token, m.id).catch(() => {});
  }
  function toggle(m: InboxMessage) { setOpenId(id => (id === m.id ? null : m.id)); markRead(m); }
  function follow(m: InboxMessage, route: string) {
    if (!token) return;
    if (!m.readAt) { setRows(list => (list ?? []).map(r => (r.id === m.id ? { ...r, readAt: new Date().toISOString() } : r))); count(Math.max(0, unread - 1)); }
    partnerInboxApi.click(token, m.id).catch(() => {});
    router.push(route);
  }
  async function markAll() {
    if (!token || marking) return;
    setMarking(true);
    const now = new Date().toISOString();
    const before = rows; const beforeUnread = unread;
    setRows(list => (list ?? []).map(r => (r.readAt ? r : { ...r, readAt: now }))); count(0);
    try { await partnerInboxApi.markRead(token, 'all'); }
    catch { setRows(before); count(beforeUnread); }
    finally { setMarking(false); }
  }

  return (
    <div className="space-y-6" data-testid="pin-root">
      {side === 'gym' && <CheckinAlerts />}
      {failed && <div data-testid="pin-failed"><Alert tone="error">{t('pin.loadFailed')} <button className="underline" onClick={load}>{t('pin.retry')}</button></Alert></div>}
      {rows == null ? <Spinner className="h-6 w-6" /> : rows.length === 0 ? (!failed && <EmptyState title={t('pin.empty')} body={t('pin.emptyHint')} />) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="pin-unread">{unread > 0 ? fmt(t('pin.unread'), { n: unread }) : t('pin.allRead')}</p>
            {unread > 0 && <Button variant="secondary" size="sm" className="min-h-11" loading={marking} onClick={markAll} data-testid="pin-mark-all">{t('pin.markAll')}</Button>}
          </div>
          <Card><CardContent className="p-0">
            <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="pin-list">
              {rows.map(m => {
                const route = portalRouteFor(side, m);
                const link = partnerLinkFor(side, m.type);
                const labelKey = `pin.open.${link || 'message'}`;
                const open = openId === m.id;
                return (
                  <li key={m.id} data-testid={`pin-row-${m.id}`}>
                    <button className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--color-bg-secondary)]" aria-expanded={open} onClick={() => toggle(m)} data-testid={`pin-open-${m.id}`}>
                      <span className="min-w-0">
                        <span className={`block text-sm text-[var(--color-fg-primary)] ${m.readAt ? '' : 'font-semibold'}`}>{m.title?.trim() || t('pin.noTitle')}</span>
                        <span className={`block text-sm text-[var(--color-fg-quaternary)] ${open ? 'whitespace-pre-wrap break-words' : 'truncate'}`}>{m.body}</span>
                        <span className="block text-xs text-[var(--color-fg-tertiary)]">{when(m.createdAt)}</span>
                      </span>
                      {!m.readAt && <Badge tone="brand">{t('pin.new')}</Badge>}
                    </button>
                    {open && route && (
                      <div className="px-4 pb-3">
                        <Button size="sm" className="min-h-11" onClick={() => follow(m, route)} data-testid={`pin-go-${m.id}`}>{t((labelKey in messages.en ? labelKey : 'pin.open.message') as MessageKey)}</Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent></Card>
        </>
      )}
    </div>
  );
}
