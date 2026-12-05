'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { isPlainId, trainerPeople, type Enquiry } from '@/lib/trainer';
import { eatDay, errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, EmptyState, PageHeader, Spinner, Textarea } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { useApp } from '../../providers';

type Notice = { tone: 'success' | 'warning' | 'error'; text: string };
const MAX = 1000;

/**
 * Member enquiries for a trainer (the app's Enquiries page): open and closed conversations, reading one (which marks
 * it read), replying and closing. ?id=<enquiryId> opens one. A reply is sent once per click and never resent when the
 * answer is lost. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerEnquiriesPage() {
  const { token, t, locale } = useApp();
  const [rows, setRows] = useState<Enquiry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [closedTab, setClosedTab] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const marked = useRef<string | null>(null);

  useEffect(() => {
    const sync = () => { const id = new URLSearchParams(window.location.search).get('id'); setOpenId(isPlainId(id) ? id : null); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const open = (id: string | null) => {
    history.pushState(null, '', id ? `?id=${encodeURIComponent(id)}` : window.location.pathname);
    setOpenId(id); setText(''); setError(null); if (id) setNotice(null);
  };

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setRows(await trainerPeople.enquiries(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const current = openId ? rows?.find(r => r.id === openId) ?? null : null;
  const put = (e: Enquiry) => setRows(list => (list ?? []).map(r => (r.id === e.id ? e : r)));

  // Opening an unread conversation marks it read, once.
  useEffect(() => {
    if (!token || !current?.unread || marked.current === current.id) return;
    marked.current = current.id;
    trainerPeople.read(token, current.id).then(r => put(r.engagement)).catch(() => undefined);
  }, [token, current]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;
  if (failed) return <div data-testid="tr-failed"><Alert tone="error">{t('tr.enq.loadFailed')} <button className="underline" onClick={load}>{t('tr.retry')}</button></Alert></div>;
  if (!rows) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const nameOf = (e: Enquiry) => e.member?.displayName || t('tr.member');
  const refusal = (err: ApiError) => t(({ message_required: 'tr.enq.err.empty', message_too_long: 'tr.enq.err.long', not_found: 'tr.enq.err.notFound' } as Record<string, MessageKey>)[errorCode(err) ?? ''] ?? 'tr.err.generic');

  async function act(kind: 'reply' | 'close') {
    if (!token || !current || lock.current) return;
    const message = text.trim();
    if (kind === 'reply' && !message) return setError(t('tr.enq.err.empty'));
    if (kind === 'reply' && message.length > MAX) return setError(t('tr.enq.err.long'));
    lock.current = true; setBusy(true); setError(null); setNotice(null);
    try {
      const r = kind === 'reply' ? await trainerPeople.reply(token, current.id, message) : await trainerPeople.close(token, current.id);
      put(r.engagement);
      if (kind === 'reply') setText('');
      setNotice({ tone: 'success', text: t(kind === 'reply' ? 'tr.enq.sent' : 'tr.enq.closed') });
    } catch (err) {
      if (err instanceof ApiError) setError(refusal(err));
      // No answer: it may have been sent. Not sent again by the page; the conversation is reloaded.
      else { setNotice({ tone: 'warning', text: t('tr.unsure') }); await load(); }
    } finally { setAsking(false); lock.current = false; setBusy(false); }
  }

  if (openId) {
    const back = <Button variant="link" className="h-auto min-h-11 px-0 text-sm font-semibold" onClick={() => open(null)} data-testid="tr-enq-back"><ArrowLeft aria-hidden="true" className="h-4 w-4" />{t('tr.enq.back')}</Button>;
    if (!current) return <div className="space-y-4" data-testid="tr-enq-missing">{back}<Alert tone="warning">{t('tr.enq.err.notFound')}</Alert></div>;
    const closed = current.status === 'closed';
    return (
      <div className="space-y-5" data-testid="tr-enquiry">
        {back}
        <PageHeader title={nameOf(current)} actions={!closed && <Button variant="secondary" className="min-h-11" onClick={() => setAsking(true)} data-testid="tr-enq-close">{t('tr.enq.close')}</Button>} />
        {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
        <Card>
          <CardContent className="space-y-3" data-testid="tr-enq-thread">
            {current.messages.length === 0 && <p className="text-sm text-[var(--color-fg-tertiary)]">{t('tr.enq.interested')}</p>}
            {current.messages.map(m => (
              <div key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${m.from === 'trainer' ? 'ml-auto bg-[var(--color-brand-50)]' : 'bg-[var(--color-bg-secondary)]'}`} data-from={m.from}>
                <p className="text-xs text-[var(--color-fg-quaternary)]">{m.from === 'trainer' ? t('tr.enq.you') : nameOf(current)} · {eatDay(m.at, locale)}</p>
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
              </div>
            ))}
          </CardContent>
        </Card>
        {closed && <Alert tone="info">{t('tr.enq.closedNote')}</Alert>}
        <Card>
          <CardContent className="space-y-3">
            <label className="block text-sm font-medium" htmlFor="tr-enq-text">{t('tr.enq.reply')}</label>
            <Textarea id="tr-enq-text" rows={3} maxLength={MAX} value={text} onChange={e => { setText(e.target.value); setError(null); }} data-testid="tr-enq-text" />
            {error && <p className="text-sm text-[var(--color-error-700)]" role="alert" data-testid="tr-error">{error}</p>}
            <Button className="min-h-11" onClick={() => act('reply')} disabled={busy} data-testid="tr-enq-send">{busy && <Spinner className="h-4 w-4" />}{t('tr.enq.send')}</Button>
          </CardContent>
        </Card>
        {asking && (
          <ConfirmDialog open onClose={() => { if (!busy) setAsking(false); }} onConfirm={() => act('close')} busy={busy} tone="primary"
            title={t('tr.enq.close.title')} description={fmt(t('tr.enq.close.body'), { name: nameOf(current) })} confirmLabel={t('tr.enq.close')} cancelLabel={t('common.cancel')} />
        )}
      </div>
    );
  }

  const listed = rows.filter(r => (r.status === 'closed') === closedTab);
  return (
    <div className="space-y-5" data-testid="tr-enquiries">
      <PageHeader title={t('tr.enq.title')} description={t('tr.enq.subtitle')} />
      {notice && <div data-testid="tr-notice" data-tone={notice.tone}><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <div className="flex gap-2" role="tablist" aria-label={t('tr.enq.title')}>
        {[false, true].map(c => (
          <Button key={String(c)} role="tab" aria-selected={closedTab === c} size="sm" variant={closedTab === c ? 'primary' : 'secondary'} className="min-h-11" onClick={() => setClosedTab(c)} data-testid={c ? 'tr-enq-tab-closed' : 'tr-enq-tab-open'}>{t(c ? 'tr.enq.tab.closed' : 'tr.enq.tab.open')}</Button>
        ))}
      </div>
      {listed.length === 0 ? <div data-testid="tr-enq-empty"><EmptyState title={t('tr.enq.none')} /></div> : (
        <ul className="space-y-3" data-testid="tr-enq-list">
          {listed.map(e => {
            const last = e.messages[e.messages.length - 1];
            return (
              <li key={e.id}>
                <Card className="p-0">
                  <button type="button" className="block w-full space-y-1 p-4 text-left" onClick={() => open(e.id)} data-testid={`tr-enq-${e.id}`}>
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{nameOf(e)}</span>
                      <span className="flex items-center gap-2 text-xs text-[var(--color-fg-quaternary)]">{e.unread && <Badge tone="brand">{t('tr.enq.new')}</Badge>}{eatDay(e.lastMessageAt ?? e.createdAt, locale)}</span>
                    </span>
                    <span className="line-clamp-2 block text-sm text-[var(--color-fg-tertiary)]">{last ? `${last.from === 'trainer' ? `${t('tr.enq.you')}: ` : ''}${last.text}` : t('tr.enq.interested')}</span>
                  </button>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
