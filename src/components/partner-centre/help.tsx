'use client';
// Help & terms tab (account owner): enquiries to FitFlex (own records only; an enquiry changes nothing financial), the
// prepared updates (shown here only; nothing is sent), and how billing works (draft wording, nothing to accept).
import { useState } from 'react';
import { Alert, Badge, Card, CardContent, Field, Select, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { centreApi, ENQUIRY_CATEGORIES, type Enquiry, type EnquiryCategory } from './types';
import { Button, Load, SectionTitle, Small, day, refusal, usePcc } from './common';

const STATUS_TONE: Record<string, 'warning' | 'success' | 'gray'> = { open: 'warning', answered: 'success', closed: 'gray' };

export function HelpTab() {
  const { token, tp, locale } = usePcc();
  const [n, setN] = useState(0);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  return (
    <div className="space-y-4" data-testid="pcc-help">
      {sent && <Alert tone="success">{sent}</Alert>}
      <Card>
        <CardContent className="pt-5">
          <SectionTitle action={<Button size="sm" onClick={() => setCreating(true)} data-testid="pcc-enquiry-new">{tp('pcc.help.new')}</Button>}>{tp('pcc.help.enquiries')}</SectionTitle>
          <Small>{tp('pcc.help.noEffect')}</Small>
          <Load load={() => centreApi.enquiries(token!)} deps={[token, n]} testId="pcc-enquiries">
            {(d) => d.enquiries.length === 0 ? <p className="mt-2 text-sm">{tp('pcc.help.noEnquiries')}</p> : (
              <ul className="mt-2 space-y-2">
                {d.enquiries.map(e => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span><strong>{e.reference}</strong> · {tp(`pcc.help.cat.${e.category}`)} · {day(e.updatedAt, locale)}</span>
                    <span className="flex items-center gap-2"><Badge tone={STATUS_TONE[e.status]}>{tp(`pcc.help.status.${e.status}`)}</Badge><Button size="sm" variant="ghost" onClick={() => setOpen(e.id)}>{tp('pcc.bill.open')}</Button></span>
                  </li>
                ))}
              </ul>
            )}
          </Load>
        </CardContent>
      </Card>
      <Notices />
      <Terms />
      {creating && <NewEnquiry onClose={() => setCreating(false)} onSent={(ref) => { setCreating(false); setSent(tp('pcc.help.sent', { ref })); setN(x => x + 1); }} />}
      {open && <EnquiryThread id={open} onClose={() => { setOpen(null); setN(x => x + 1); }} />}
    </div>
  );
}

/** Opens an enquiry. A context link (invoice, payment, add-on …) can be passed by the tab that opens it. */
export function NewEnquiry({ onClose, onSent, category: initial, relatedType, relatedId }: { onClose: () => void; onSent: (ref: string) => void; category?: EnquiryCategory; relatedType?: Enquiry['relatedType']; relatedId?: string }) {
  const { token, tp, has } = usePcc();
  const [category, setCategory] = useState<EnquiryCategory>(initial ?? 'payment_not_confirmed');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try {
      const r = await centreApi.openEnquiry(token!, { category, message: message.trim(), ...(relatedType && relatedId ? { relatedType, relatedId } : {}) });
      onSent(r.enquiry.reference);
    } catch (e) { setError(refusal(tp, has, e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.help.new')} size="md" sheetOnMobile testId="pcc-enquiry-dialog">
      <div className="space-y-3 text-sm">
        <Field label={tp('pcc.help.category')}><Select value={category} onChange={e => setCategory(e.target.value as EnquiryCategory)} data-testid="pcc-enquiry-category">
          {ENQUIRY_CATEGORIES.map(c => <option key={c} value={c}>{tp(`pcc.help.cat.${c}`)}</option>)}
        </Select></Field>
        {relatedType && <p>{tp('pcc.help.about')}: {tp(`pcc.help.related.${relatedType}`)}</p>}
        <Field label={tp('pcc.help.message')} hint={tp('pcc.help.messageHint')} required>
          <Textarea rows={4} value={message} onChange={e => setMessage(e.target.value)} maxLength={2000} data-testid="pcc-enquiry-message" />
        </Field>
        <Small>{tp('pcc.help.noEffect')}</Small>
        {error && <Alert tone="error">{error}</Alert>}
        <DialogFooter><Button variant="secondary" onClick={onClose}>{tp('pcc.cancel')}</Button><Button onClick={send} loading={busy} disabled={message.trim().length < 10} data-testid="pcc-enquiry-send">{tp('pcc.help.send')}</Button></DialogFooter>
      </div>
    </Dialog>
  );
}

function EnquiryThread({ id, onClose }: { id: string; onClose: () => void }) {
  const { token, tp, has, locale } = usePcc();
  const [reply, setReply] = useState('');
  const [n, setN] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setError(null);
    try { await centreApi.replyEnquiry(token!, id, reply.trim()); setReply(''); setN(x => x + 1); } catch (e) { setError(refusal(tp, has, e)); }
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.help.enquiries')} size="md" sheetOnMobile testId="pcc-enquiry-thread">
      <Load load={() => centreApi.enquiry(token!, id)} deps={[id, n]}>
        {({ enquiry: e }) => (
          <div className="space-y-3 text-sm">
            <p><strong>{e.reference}</strong> · {tp(`pcc.help.cat.${e.category}`)} · <Badge tone={STATUS_TONE[e.status]}>{tp(`pcc.help.status.${e.status}`)}</Badge></p>
            {e.relatedType && <p>{tp('pcc.help.about')}: {tp(`pcc.help.related.${e.relatedType}`)}</p>}
            <ul className="space-y-2">
              {(e.messages ?? []).map(m => (
                <li key={m.id} className={m.author === 'fitflex' ? 'rounded-[var(--radius-md)] bg-[var(--color-bg-secondary)] p-2' : 'p-2'}>
                  <Small>{m.author === 'fitflex' ? tp('pcc.help.fitflex') : tp('pcc.help.you')} · {day(m.createdAt, locale)}</Small>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                </li>
              ))}
            </ul>
            {e.status !== 'closed' && (
              <Field label={tp('pcc.help.reply')}><Textarea rows={2} value={reply} onChange={x => setReply(x.target.value)} maxLength={2000} /></Field>
            )}
            {error && <Alert tone="error">{error}</Alert>}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>{tp('pcc.close')}</Button>
              {e.status !== 'closed' && <Button onClick={send} disabled={reply.trim().length < 2}>{tp('pcc.help.send')}</Button>}
            </DialogFooter>
          </div>
        )}
      </Load>
    </Dialog>
  );
}

function Notices() {
  const { token, tp, has, locale } = usePcc();
  return (
    <Card>
      <CardContent className="pt-5">
        <SectionTitle>{tp('pcc.notice.title')}</SectionTitle>
        <Small>{tp('pcc.notice.deliveryOff')}</Small>
        <Load load={() => centreApi.notifications(token!)} deps={[token]} testId="pcc-notices">
          {(d) => d.notifications.length === 0 ? <p className="mt-2 text-sm">{tp('pcc.none')}</p> : (
            <ul className="mt-2 space-y-1 text-sm">
              {d.notifications.map(x => <li key={x.id}>{has(`pcc.notice.${x.template}`) ? tp(`pcc.notice.${x.template}`) : x.template} <span className="text-[var(--color-fg-tertiary)]">· {day(x.createdAt, locale)}</span></li>)}
            </ul>
          )}
        </Load>
      </CardContent>
    </Card>
  );
}

function Terms() {
  const { token, tp } = usePcc();
  return (
    <Card>
      <CardContent className="pt-5">
        <SectionTitle>{tp('pcc.terms.title')}</SectionTitle>
        <Load load={() => centreApi.terms(token!)} deps={[token]} testId="pcc-terms">
          {(t) => (
            <div className="space-y-2 text-sm">
              <Alert tone="warning">{tp('pcc.terms.draft')}</Alert>
              <ul className="list-disc space-y-1 pl-5">
                {t.policy && t.policy.trialDays > 0 && <li>{tp('pcc.terms.trial', { days: t.policy.trialDays })}</li>}
                {t.policy && <li>{tp('pcc.terms.due', { days: t.policy.invoiceDueDays })}</li>}
                {t.policy && t.policy.graceDays > 0 && <li>{tp('pcc.terms.grace', { days: t.policy.graceDays })}</li>}
                <li>{tp('pcc.terms.noProration')}</li>
                <li>{tp('pcc.terms.upgrade')}</li>
                <li>{tp('pcc.terms.downgrade')}</li>
                <li>{tp('pcc.terms.credit')}</li>
                <li>{tp('pcc.terms.verify')}</li>
                <li>{tp('pcc.terms.disputes')}</li>
                <li>{tp('pcc.terms.documents')}</li>
              </ul>
            </div>
          )}
        </Load>
      </CardContent>
    </Card>
  );
}
