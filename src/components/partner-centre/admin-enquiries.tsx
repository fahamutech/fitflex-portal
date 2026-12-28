'use client';
// Revenue → Partner enquiries (P6f). FitFlex finance reads partner billing enquiries and answers them as "FitFlex". A reply or
// a close changes no invoice, payment, credit or case; money is acted on through the usual two-person requests.
// partner_finance_view reads; partner_billing replies and closes (the server checks both on every call).
import { useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Card, CardContent, Field, Segmented, Table, TBody, Td, Th, THead, Tr, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { enquiryAdminApi } from '@/lib/partner-centre';
import { Button, Load, Small, day, refusal, usePcc } from './common';

const TONE: Record<string, 'warning' | 'success' | 'gray'> = { open: 'warning', answered: 'success', closed: 'gray' };

export function AdminEnquiriesView() {
  const { token, tp, locale } = usePcc();
  const { hasPermission } = useApp();
  const canReply = hasPermission('partner_billing');
  const [status, setStatus] = useState('open');
  const [open, setOpen] = useState<string | null>(null);
  const [n, setN] = useState(0);
  return (
    <div className="space-y-3" data-testid="pcc-admin-enquiries">
      <Alert tone="info">{tp('pcc.adm.note')}</Alert>
      {!canReply && <Small>{tp('pcc.adm.readOnly')}</Small>}
      <Segmented value={status} onChange={setStatus} options={[['open', tp('pcc.adm.filter.open')], ['answered', tp('pcc.adm.filter.answered')], ['closed', tp('pcc.adm.filter.closed')]]} />
      <Card><CardContent className="pt-5">
        <Load load={() => enquiryAdminApi.list(token!, status)} deps={[token, status, n]}>
          {(d) => d.enquiries.length === 0 ? <Small>{tp('pcc.none')}</Small> : (
            <Table aria-label={tp('pcc.adm.title')}>
              <THead><Tr><Th>{tp('pcc.bill.number')}</Th><Th>{tp('pcc.adm.partner')}</Th><Th>{tp('pcc.adm.queue')}</Th><Th>{tp('pcc.help.category')}</Th><Th>{tp('pcc.adm.updated')}</Th><Th>{tp('pcc.bill.status')}</Th><Th><span className="sr-only">{tp('pcc.bill.open')}</span></Th></Tr></THead>
              <TBody>
                {d.enquiries.map(e => (
                  <Tr key={e.id} data-testid={`pcc-adm-enq-${e.reference}`}>
                    <Td>{e.reference}</Td><Td>{e.partner?.name ?? '—'}</Td><Td>{e.queue ? <Badge tone={e.queue === 'finance' ? 'warning' : 'gray'}>{tp(`pcc.adm.queue.${e.queue}`)}</Badge> : '—'}</Td><Td>{tp(`pcc.help.cat.${e.category}`)}</Td><Td>{day(e.updatedAt, locale)}</Td>
                    <Td><Badge tone={TONE[e.status]}>{tp(`pcc.help.status.${e.status}`)}</Badge></Td>
                    <Td><Button size="sm" variant="ghost" onClick={() => setOpen(e.id)}>{tp('pcc.bill.open')}</Button></Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Load>
      </CardContent></Card>
      {open && <Thread id={open} canReply={canReply} onClose={() => { setOpen(null); setN(x => x + 1); }} />}
    </div>
  );
}

function Thread({ id, canReply, onClose }: { id: string; canReply: boolean; onClose: () => void }) {
  const { token, tp, has, locale } = usePcc();
  const [reply, setReply] = useState('');
  const [n, setN] = useState(0);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setNote(null);
    try { await fn(); setReply(''); setN(x => x + 1); setNote({ tone: 'success', text: ok }); } catch (e) { setNote({ tone: 'error', text: refusal(tp, has, e) }); }
  };
  return (
    <Dialog open onClose={onClose} title={tp('pcc.adm.title')} size="lg" sheetOnMobile testId="pcc-adm-thread">
      <Load load={() => enquiryAdminApi.get(token!, id)} deps={[id, n]}>
        {({ enquiry: e }) => (
          <div className="space-y-3 text-sm">
            <p><strong>{e.reference}</strong> · {e.partner?.name ?? '—'} · {tp(`pcc.help.cat.${e.category}`)} · <Badge tone={TONE[e.status]}>{tp(`pcc.help.status.${e.status}`)}</Badge></p>
            {e.relatedType && <p>{tp('pcc.help.about')}: {tp(`pcc.help.related.${e.relatedType}`)} <code>{e.relatedId}</code></p>}
            <ul className="space-y-2">
              {(e.messages ?? []).map(m => (
                <li key={m.id} className={m.author === 'fitflex' ? 'rounded-[var(--radius-md)] bg-[var(--color-bg-secondary)] p-2' : 'p-2'}>
                  <Small>{m.author === 'fitflex' ? tp('pcc.help.fitflex') : tp('pcc.adm.partner')} · {day(m.createdAt, locale)}</Small>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                </li>
              ))}
            </ul>
            {canReply && e.status !== 'closed' && <Field label={tp('pcc.adm.reply')}><Textarea rows={3} value={reply} onChange={x => setReply(x.target.value)} maxLength={2000} data-testid="pcc-adm-reply" /></Field>}
            {note && <Alert tone={note.tone}>{note.text}</Alert>}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>{tp('pcc.close')}</Button>
              {canReply && e.status !== 'closed' && <Button variant="secondary" onClick={() => void run(() => enquiryAdminApi.close(token!, id), tp('pcc.adm.closed'))}>{tp('pcc.adm.close')}</Button>}
              {canReply && e.status !== 'closed' && <Button disabled={reply.trim().length < 2} onClick={() => void run(() => enquiryAdminApi.reply(token!, id, reply.trim()), tp('pcc.adm.replied'))} data-testid="pcc-adm-send">{tp('pcc.help.send')}</Button>}
            </DialogFooter>
          </div>
        )}
      </Load>
    </Dialog>
  );
}
