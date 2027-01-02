'use client';
// Revenue → Billing details (P6.1 §6). FitFlex finance reviews the business billing details partners send: approve, or ask
// for a correction (the reason is shown to the partner). Approving a requested tax configuration only FILES the existing
// two-person tax_jurisdiction_change request; nothing else changes. partner_finance_view reads; partner_billing reviews.
import { useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Card, CardContent, Field, Segmented, Table, TBody, Td, Th, THead, Tr, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { setupAdminApi, type BillingSetup } from '@/lib/partner-centre';
import { Button, Load, Small, day, refusal, usePcc } from './common';

export function AdminSetupsView() {
  const { token, tp, locale } = usePcc();
  const { hasPermission } = useApp();
  const canReview = hasPermission('partner_billing');
  const [status, setStatus] = useState('submitted');
  const [open, setOpen] = useState<BillingSetup | null>(null);
  const [n, setN] = useState(0);
  return (
    <div className="space-y-3" data-testid="pcc-admin-setups">
      <Alert tone="info">{tp('pcc.sadm.note')}</Alert>
      {!canReview && <Small>{tp('pcc.sadm.readOnly')}</Small>}
      <Segmented value={status} onChange={setStatus} options={[['submitted', tp('pcc.sadm.filter.submitted')], ['correction_required', tp('pcc.sadm.filter.correction_required')], ['approved', tp('pcc.sadm.filter.approved')], ['needs_filing', tp('pcc.sadm.filter.needs_filing')]]} />
      <Card><CardContent className="pt-5">
        <Load load={() => setupAdminApi.list(token!, status)} deps={[token, status, n]}>
          {(d) => d.setups.length === 0 ? <Small>{tp('pcc.none')}</Small> : (
            <Table aria-label={tp('pcc.sadm.title')}>
              <THead><Tr><Th>{tp('pcc.setup.reference')}</Th><Th>{tp('pcc.adm.partner')}</Th><Th>{tp('pcc.setup.legalName')}</Th><Th>{tp('pcc.sadm.submitted')}</Th><Th>{tp('pcc.bill.status')}</Th><Th><span className="sr-only">{tp('pcc.bill.open')}</span></Th></Tr></THead>
              <TBody>
                {d.setups.map(x => (
                  <Tr key={x.id} data-testid={`pcc-sadm-${x.reference}`}>
                    <Td>{x.reference}</Td><Td>{x.partner?.name ?? '—'}</Td><Td>{x.legalName}</Td><Td>{day(x.submittedAt, locale)}</Td>
                    <Td><Badge tone={x.state === 'approved' ? 'success' : x.state === 'correction_required' ? 'warning' : 'info'}>{tp(`pcc.setup.state.${x.state}`)}</Badge></Td>
                    <Td><Button size="sm" variant="ghost" onClick={() => setOpen(x)}>{tp('pcc.bill.open')}</Button></Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Load>
      </CardContent></Card>
      {open && <Review s={open} canReview={canReview} onClose={() => { setOpen(null); setN(x => x + 1); }} />}
    </div>
  );
}

function Review({ s, canReview, onClose }: { s: BillingSetup; canReview: boolean; onClose: () => void }) {
  const { token, tp, has } = usePcc();
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const run = async (fn: () => Promise<{ jurisdiction?: { filed: boolean; reason?: string } } | object>, ok: (r: { jurisdiction?: { filed: boolean; reason?: string } }) => string) => {
    setNote(null);
    try { const r = (await fn()) as { jurisdiction?: { filed: boolean; reason?: string } }; setDone(true); setNote({ tone: 'success', text: ok(r) }); } catch (e) { setNote({ tone: 'error', text: refusal(tp, has, e) }); }
  };
  const live = canReview && s.state === 'pending_review' && !done;
  // P7.0 L-3: an approved setup whose requested tax configuration was not filed can be filed (or linked) here.
  const fileable = canReview && s.state === 'approved' && Boolean(s.requestedJurisdiction) && !done;
  type Filed = { jurisdiction?: { filed: boolean; reason?: string; alreadyFiled?: boolean; linked?: boolean } };
  const filedText = (r: Filed) => tp(r.jurisdiction?.alreadyFiled ? 'pcc.sadm.alreadyFiled' : r.jurisdiction?.filed ? 'pcc.sadm.filed'
    : r.jurisdiction?.reason === 'commercial_maker_required' ? 'pcc.sadm.approvedNeedsCommercial' : r.jurisdiction?.reason === 'already_applies' ? 'pcc.sadm.alreadyApplies' : 'pcc.sadm.nothingToFile');
  return (
    <Dialog open onClose={onClose} title={tp('pcc.sadm.title')} size="lg" sheetOnMobile testId="pcc-sadm-review">
      <div className="space-y-2 text-sm">
        <p><strong>{s.reference}</strong> · {s.partner?.name ?? '—'}</p>
        <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          <div><dt>{tp('pcc.setup.legalName')}</dt><dd>{s.legalName}</dd></div>
          {s.tradingName && <div><dt>{tp('pcc.setup.tradingName')}</dt><dd>{s.tradingName}</dd></div>}
          <div><dt>{tp('pcc.setup.tin')}</dt><dd>{s.tin ?? '—'}</dd></div>
          <div><dt>{tp('pcc.setup.vrn')}</dt><dd>{s.vrn ?? '—'}</dd></div>
          <div><dt>{tp('pcc.setup.address')}</dt><dd>{s.addressLine}, {s.region}</dd></div>
          <div><dt>{tp('pcc.setup.jurisdiction')}</dt><dd>{s.requestedJurisdiction ?? tp('pcc.setup.notSure')}</dd></div>
        </dl>
        {s.correctionReason && <Alert tone="warning">{tp('pcc.setup.correction')}: {s.correctionReason}</Alert>}
        {live && <Field label={tp('pcc.sadm.reason')}><Textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} maxLength={500} data-testid="pcc-sadm-reason" /></Field>}
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>{tp('pcc.close')}</Button>
          {live && <Button variant="secondary" disabled={reason.trim().length < 5} onClick={() => void run(() => setupAdminApi.correction(token!, s.id, reason.trim()), () => tp('pcc.sadm.corrected'))} data-testid="pcc-sadm-correct">{tp('pcc.sadm.correct')}</Button>}
          {fileable && <Button variant="secondary" onClick={() => void run(() => setupAdminApi.fileJurisdiction(token!, s.id), r => filedText(r as Filed))} data-testid="pcc-sadm-file">{tp('pcc.sadm.file')}</Button>}
          {live && <Button onClick={() => void run(() => setupAdminApi.approve(token!, s.id), r => tp(r.jurisdiction?.filed ? 'pcc.sadm.approvedFiled' : r.jurisdiction?.reason === 'commercial_maker_required' ? 'pcc.sadm.approvedNeedsCommercial' : 'pcc.sadm.approved'))} data-testid="pcc-sadm-approve">{tp('pcc.sadm.approve')}</Button>}
        </DialogFooter>
      </div>
    </Dialog>
  );
}
