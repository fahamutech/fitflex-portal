'use client';
// Billing details (P6.1 §6). The account owner sends business billing details for FitFlex finance to review: legal name,
// optional TIN/VRN, address and region, and (optionally) one of the tax configurations FitFlex has approved. Nothing is
// inferred from location. Sending, or not sending, never changes what the account can do today (operational Free access).
import { useState } from 'react';
import { Alert, Badge, Card, CardContent, Field, Input, Select } from '@/components/shared';
import { centreApi, type BillingSetupInput, type BillingSetupView, type SetupState } from './types';
import { Button, Load, SectionTitle, Small, day, refusal, usePcc } from './common';

const TONE: Record<SetupState, 'gray' | 'info' | 'warning' | 'success'> = { not_started: 'gray', pending_review: 'info', correction_required: 'warning', approved: 'success' };

export function BillingSetupCard({ onChanged }: { onChanged: () => void }) {
  const { token, tp } = usePcc();
  const [n, setN] = useState(0);
  return (
    <Card data-testid="pcc-setup">
      <CardContent className="pt-5">
        <SectionTitle>{tp('pcc.setup.title')}</SectionTitle>
        <Load load={() => centreApi.billingSetup(token!)} deps={[token, n]} testId="pcc-setup-load">
          {(v) => <SetupBody v={v} onSent={() => { setN(x => x + 1); onChanged(); }} />}
        </Load>
      </CardContent>
    </Card>
  );
}

function SetupBody({ v, onSent }: { v: BillingSetupView; onSent: () => void }) {
  const { tp, locale } = usePcc();
  const [editing, setEditing] = useState(false);
  const c = v.current;
  const showForm = v.canSubmit && (v.state === 'not_started' || v.state === 'correction_required' || editing);
  return (
    <div className="space-y-3 text-sm">
      <p>{tp('pcc.setup.intro')}</p>
      <p><span data-testid="pcc-setup-state"><Badge tone={TONE[v.state]}>{tp(`pcc.setup.state.${v.state}`)}</Badge></span>
        {c && <Small> · {tp('pcc.setup.reference')} {c.reference} · {day(c.submittedAt, locale)}</Small>}</p>
      {v.state === 'correction_required' && c?.correctionReason && (
        <Alert tone="warning"><span data-testid="pcc-setup-correction"><strong>{tp('pcc.setup.correction')}:</strong> {c.correctionReason}</span></Alert>
      )}
      <Small>{tp(v.taxConfigured ? 'pcc.setup.taxConfigured' : 'pcc.setup.taxNotConfigured')}</Small>
      {c && !showForm && (
        <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2" data-testid="pcc-setup-summary">
          <div><dt className="text-[var(--color-text-secondary)]">{tp('pcc.setup.legalName')}</dt><dd>{c.legalName}</dd></div>
          {c.tin && <div><dt className="text-[var(--color-text-secondary)]">{tp('pcc.setup.tin')}</dt><dd>{c.tin}</dd></div>}
          <div><dt className="text-[var(--color-text-secondary)]">{tp('pcc.setup.address')}</dt><dd>{c.addressLine}, {c.region}</dd></div>
          <div><dt className="text-[var(--color-text-secondary)]">{tp('pcc.setup.jurisdiction')}</dt><dd>{c.requestedJurisdiction ?? tp('pcc.setup.notSure')}</dd></div>
        </dl>
      )}
      {showForm && <SetupForm v={v} onSent={() => { setEditing(false); onSent(); }} />}
      {!showForm && v.canSubmit && v.state === 'approved' && <Button variant="ghost" size="sm" onClick={() => setEditing(true)} data-testid="pcc-setup-edit">{tp('pcc.setup.edit')}</Button>}
    </div>
  );
}

function SetupForm({ v, onSent }: { v: BillingSetupView; onSent: () => void }) {
  const { token, tp, has } = usePcc();
  const c = v.current;
  const [f, setF] = useState<BillingSetupInput>({
    legalName: c?.legalName ?? '', tradingName: c?.tradingName ?? '', tin: c?.tin ?? '', vrn: c?.vrn ?? '', addressLine: c?.addressLine ?? '', region: c?.region ?? '',
    requestedJurisdiction: c?.requestedJurisdiction ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const set = (k: keyof BillingSetupInput) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  const ready = f.legalName.trim().length >= 2 && f.addressLine.trim().length >= 3 && f.region.trim().length >= 2;
  const send = async () => {
    setBusy(true); setNote(null);
    try {
      const clean = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, typeof x === 'string' && x.trim() === '' ? undefined : x])) as BillingSetupInput;
      await centreApi.submitBillingSetup(token!, clean);
      setNote({ tone: 'success', text: tp('pcc.setup.sent') });
      onSent();
    } catch (e) { setNote({ tone: 'error', text: refusal(tp, has, e) }); } finally { setBusy(false); }
  };
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="pcc-setup-form">
      <Field label={tp('pcc.setup.legalName')}><Input value={f.legalName} onChange={set('legalName')} maxLength={200} data-testid="pcc-setup-legal" /></Field>
      <Field label={tp('pcc.setup.tradingName')}><Input value={f.tradingName ?? ''} onChange={set('tradingName')} maxLength={200} /></Field>
      <Field label={tp('pcc.setup.tin')}><Input value={f.tin ?? ''} onChange={set('tin')} inputMode="numeric" maxLength={11} data-testid="pcc-setup-tin" /></Field>
      <Field label={tp('pcc.setup.vrn')}><Input value={f.vrn ?? ''} onChange={set('vrn')} maxLength={20} /></Field>
      <Field label={tp('pcc.setup.address')}><Input value={f.addressLine} onChange={set('addressLine')} maxLength={300} data-testid="pcc-setup-address" /></Field>
      <Field label={tp('pcc.setup.region')}><Input value={f.region} onChange={set('region')} maxLength={80} data-testid="pcc-setup-region" /></Field>
      <div className="sm:col-span-2">
        <Field label={tp('pcc.setup.jurisdiction')} hint={tp('pcc.setup.jurisdictionHelp')}>
          <Select value={f.requestedJurisdiction ?? ''} onChange={set('requestedJurisdiction')} data-testid="pcc-setup-jurisdiction">
            <option value="">{tp('pcc.setup.notSure')}</option>
            {v.jurisdictions.map(j => <option key={j} value={j}>{j}</option>)}
          </Select>
        </Field>
      </div>
      {note && <div className="sm:col-span-2"><Alert tone={note.tone}>{note.text}</Alert></div>}
      <div className="sm:col-span-2"><Button disabled={!ready || busy} onClick={() => void send()} data-testid="pcc-setup-send">{tp(v.state === 'correction_required' ? 'pcc.setup.resend' : 'pcc.setup.send')}</Button></div>
    </div>
  );
}
