'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api, ApiError, type VendorEnquiry } from '@/lib/api';
import { VENDOR_WORKSPACE } from '@/lib/flags';
import { MessageKey, messages } from '@/lib/i18n';
import { errorCode, fmt } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, EmptyState, Field, Input, PageHeader, Spinner, Textarea } from '@/components/shared';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

const MESSAGE_MAX = 1000;

/**
 * Vendor, or staff with `customers`: conversations customers started about the shop or a product; reply and mark as
 * resolved (the app's Enquiries tab). Flag NEXT_PUBLIC_VENDOR_WORKSPACE.
 */
export default function VendorEnquiriesPage() {
  const { token, locale, t } = useApp();
  const vendor = useVendor();
  const ready = VENDOR_WORKSPACE && !!token && vendor.status === 'ready' && vendor.can('customers');
  const dateLocale = locale === 'sw' ? 'sw-TZ' : 'en-GB';
  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  /** A refusal this page can explain itself (shown inline); anything else goes to the shared vendor handler. */
  const known = (err: unknown) => err instanceof ApiError && `vw.enq.err.${errorCode(err)}` in messages.en;
  const errorText = (err: unknown) => {
    if (!(err instanceof ApiError)) return t('vw.err.network');
    const key = `vw.enq.err.${errorCode(err)}`;
    return key in messages.en ? t(key as MessageKey) : t('vw.err.generic');
  };

  const [rows, setRows] = useState<VendorEnquiry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  useEffect(() => { const id = setTimeout(() => setSearch(searchInput.trim()), 300); return () => clearTimeout(id); }, [searchInput]);

  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!ready || !token) return;
    const mine = ++seq.current;
    setFailed(false);
    try {
      const list = await api.vendorEnquiries(token, search);
      if (mine === seq.current) setRows(Array.isArray(list) ? list : []);
    } catch (err) {
      if (mine !== seq.current) return;
      if (!vendor.handleError(err)) setFailed(true);
      setRows(current => current ?? []);
    }
  }, [ready, token, search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  // The open conversation lives in the URL so it survives a refresh.
  useEffect(() => {
    const sync = () => setOpenId(new URLSearchParams(window.location.search).get('id'));
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const open = (id: string | null) => {
    history.pushState(null, '', id ? `?id=${encodeURIComponent(id)}` : window.location.pathname);
    setOpenId(id); setReply(''); setError(null); setNotice(null);
  };
  const replace = (e: VendorEnquiry) => setRows(list => (list ?? []).map(r => (r.id === e.id ? e : r)));

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!token || !openId || busy) return;
    const message = reply.trim();
    if (!message) { setError(t('vw.enq.replyRequired')); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      replace(await api.vendorReplyEnquiry(token, openId, message));
      setReply(''); setNotice({ tone: 'success', text: t('vw.enq.sent') });
    } catch (err) {
      if (err instanceof ApiError) { if (known(err) || !vendor.handleError(err)) setError(errorText(err)); }
      else {
        // No answer: the reply may have been saved. Read the conversation again instead of sending twice.
        setNotice({ tone: 'warning', text: t('vw.enq.unsure') });
        await load();
      }
    } finally { setBusy(false); }
  }

  async function resolve() {
    if (!token || !openId || busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      replace(await api.vendorResolveEnquiry(token, openId));
      setNotice({ tone: 'success', text: t('vw.enq.resolved') });
    } catch (err) { if (known(err) || !vendor.handleError(err)) setError(errorText(err)); } finally { setBusy(false); }
  }

  if (!VENDOR_WORKSPACE) return <EmptyState title={t('vw.off.title')} body={t('vw.off.body')} />;
  if (!ready) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const statusBadge = (s: string) => <Badge tone={s === 'resolved' ? 'gray' : 'brand'}>{t(s === 'resolved' ? 'vw.enq.status.resolved' : 'vw.enq.status.open')}</Badge>;
  const subject = (e: VendorEnquiry) => e.subject?.trim() || t('vw.enq.noSubject');

  if (openId) {
    const e = (rows ?? []).find(r => r.id === openId) ?? null;
    return (
      <div className="space-y-6" data-testid="enq-thread">
        <button onClick={() => open(null)} className="flex min-h-11 items-center gap-1.5 text-sm text-[var(--color-fg-tertiary)] hover:text-[var(--color-fg-primary)]" data-testid="enq-back"><ArrowLeft className="h-4 w-4" />{t('vw.enq.back')}</button>
        {notice && <div role="status" data-testid="enq-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
        {rows == null ? <Spinner className="h-6 w-6" /> : !e ? <Alert tone="error">{t('vw.enq.err.enquiry_not_found')}</Alert> : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><h1 className="text-xl font-semibold text-[var(--color-fg-primary)] break-words" data-testid="enq-subject">{subject(e)}</h1><p className="mt-1" data-testid="enq-status">{statusBadge(e.status)}</p></div>
              {e.status !== 'resolved' && <Button variant="secondary" onClick={resolve} loading={busy} data-testid="enq-resolve">{t('vw.enq.resolve')}</Button>}
            </div>
            <Card><CardContent>
              <ul className="space-y-3" data-testid="enq-messages">
                {(e.messages ?? []).map((m, i) => {
                  const mine = m.senderRole === 'vendor';
                  return (
                    <li key={i} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-[var(--radius-lg)] px-3.5 py-2.5 text-sm ${mine ? 'bg-[var(--color-brand-50)]' : 'bg-[var(--color-bg-secondary)]'}`}>
                        <p className="text-xs font-medium text-[var(--color-fg-tertiary)]">{t(mine ? 'vw.enq.you' : 'vw.enq.customer')}{m.at ? ` · ${when(m.at)}` : ''}</p>
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-[var(--color-fg-primary)]">{m.message}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent></Card>
            {e.status === 'resolved' && <p className="text-sm text-[var(--color-fg-quaternary)]">{t('vw.enq.resolvedNote')}</p>}
            <form onSubmit={sendReply} className="space-y-3" noValidate>
              {error && <Alert tone="error">{error}</Alert>}
              <Field label={t('vw.enq.reply')} required>
                <Textarea value={reply} maxLength={MESSAGE_MAX} onChange={ev => { setReply(ev.target.value); setError(null); }} data-testid="enq-reply" />
              </Field>
              <Button type="submit" loading={busy} data-testid="enq-send">{t('vw.enq.send')}</Button>
            </form>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('vw.enq.title')} description={t('vw.enq.subtitle')} />
      <Input type="search" aria-label={t('vw.enq.search')} placeholder={t('vw.enq.search')} value={searchInput} onChange={e => setSearchInput(e.target.value)} data-testid="enq-search" />
      {failed && <div data-testid="enq-error"><Alert tone="error">{t('vw.enq.loadFailed')} <button className="underline" onClick={load}>{t('vw.retry')}</button></Alert></div>}
      {rows == null ? <Spinner className="h-6 w-6" /> : rows.length === 0 ? (!failed && <EmptyState title={t(search ? 'vw.enq.none' : 'vw.enq.empty')} body={search ? undefined : t('vw.enq.emptyHint')} />) : (
        <Card><CardContent className="p-0">
          <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="enq-list">
            {rows.map(e => {
              const n = e.messages?.length ?? 0;
              const last = e.messages?.[n - 1];
              return (
                <li key={e.id}>
                  <button className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--color-bg-secondary)]" onClick={() => open(e.id)} data-testid={`enq-open-${e.id}`}>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-[var(--color-fg-primary)]">{subject(e)}</span>
                      {last && <span className="block truncate text-sm text-[var(--color-fg-quaternary)]">{last.message}</span>}
                      <span className="block text-xs text-[var(--color-fg-tertiary)]">{n === 1 ? t('vw.enq.oneMessage') : fmt(t('vw.enq.messages'), { n })}{e.updatedAt ? ` · ${when(e.updatedAt)}` : ''}</span>
                    </span>
                    {statusBadge(e.status)}
                  </button>
                </li>
              );
            })}
          </ul>
        </CardContent></Card>
      )}
    </div>
  );
}
