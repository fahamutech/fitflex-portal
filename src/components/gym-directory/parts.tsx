'use client';
import { ReactNode, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Field, Input, Radio, Textarea, useToast } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { joinedDate } from '@/components/person-profile-panel';
import type { MessageKey } from '@/lib/i18n';
import { Basis, Listing, ListingRow, Match, Operating, PairGym, areaText, directoryApi, errorKey } from '@/lib/gym-directory';

/** t() with {placeholders} filled in. */
export function useText() {
  const { t } = useApp();
  return (key: string, vars: Record<string, string | number> = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(key as MessageKey));
}

export function ListingBadges({ row }: { row: Pick<ListingRow, 'listingVisibility' | 'mergedIntoGymId' | 'possibleDuplicate'> }) {
  const tx = useText();
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {row.mergedIntoGymId ? <Badge tone="gray">{tx('gd.status.merged')}</Badge>
        : <Badge tone={row.listingVisibility === 'published' ? 'success' : 'gray'}>{tx(`gd.status.${row.listingVisibility}`)}</Badge>}
      {row.possibleDuplicate && <Badge tone="warning">{tx('gd.view.duplicate')}</Badge>}
    </span>
  );
}
export function Checked({ row }: { row: Pick<ListingRow, 'infoVerifiedAt' | 'dueCheck'> }) {
  const tx = useText();
  return <span className="inline-flex flex-wrap items-center gap-1.5">{joinedDate(row.infoVerifiedAt) ?? tx('gd.never')}{row.dueCheck && <Badge tone="warning">{tx('gd.view.due')}</Badge>}</span>;
}
export function Operates({ status }: { status: Operating }) {
  const tx = useText();
  return status === 'permanently_closed' ? <Badge tone="danger">{tx(`gd.op.${status}`)}</Badge> : <>{tx(`gd.op.${status}`)}</>;
}
export const reasonsText = (tx: ReturnType<typeof useText>, m: { reasons: string[]; metres: number | null }) => m.reasons.map(r => tx(`gd.dup.reason.${r}`, { m: m.metres ?? '' })).join(', ');

/** A dialog that ends in one action. `fields` is told whether the person has tried, so it can mark what is missing. */
export function ActionDialog({ title, body, confirm, tone = 'primary', ready, run, done, onClose, children, size = 'md', testId, extra }: {
  title: ReactNode; body?: ReactNode; confirm: string; tone?: 'primary' | 'destructive'; ready: boolean; run: () => Promise<void>; done?: string; onClose: () => void;
  children?: (tried: boolean) => ReactNode; size?: 'md' | 'lg' | 'xl'; testId: string; extra?: ReactNode;
}) {
  const { t } = useApp(); const tx = useText(); const toast = useToast();
  const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false); const [error, setError] = useState<string | null>(null);
  async function go() {
    setTried(true);
    if (!ready) { setTimeout(() => document.querySelector<HTMLElement>(`[data-testid="${testId}"] [aria-invalid="true"]`)?.focus(), 0); return; }
    setBusy(true); setError(null);
    try { await run(); if (done) toast.success(done); onClose(); } catch (e) { setError(tx(errorKey(e))); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={title} description={body} size={size} testId={testId} sheetOnMobile>
      <div className="space-y-4">{children?.(tried)}{error && <Alert tone="error">{error}</Alert>}</div>
      <DialogFooter className="flex-wrap">
        {extra && <div className="mr-auto">{extra}</div>}
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="button" variant={tone} onClick={go} loading={busy} data-testid={`${testId}-confirm`}>{confirm}</Button>
      </DialogFooter>
    </Dialog>
  );
}
export function ReasonInput({ value, onChange, tried }: { value: string; onChange: (v: string) => void; tried: boolean }) {
  const tx = useText();
  return <Field label={tx('gd.reason')} hint={tx('gd.reason.hint')} required error={tried && !value.trim() ? tx('gd.required') : undefined}><Textarea rows={2} maxLength={500} value={value} onChange={e => onChange(e.target.value)} data-testid="gd-reason" /></Field>;
}

type Acted = (l: Listing) => void;
const BASES: Basis[] = ['owner_consent', 'public_source', 'admin_decision'];
export function PublishDialog({ listing, token, onDone, onClose }: { listing: Listing; token: string; onDone: Acted; onClose: () => void }) {
  const tx = useText();
  const [basis, setBasis] = useState<Basis | ''>(''); const [note, setNote] = useState(''); const [reason, setReason] = useState('');
  return (
    <ActionDialog testId="gd-publish" title={tx('gd.pub.title', { name: listing.name })} body={tx('gd.pub.body')} confirm={tx('gd.publish')} done={tx('gd.status.published')} onClose={onClose}
      ready={!!basis && !!note.trim() && !!reason.trim()}
      run={async () => onDone(await directoryApi.act(token, listing.id, 'visibility', { listingVisibility: 'published', publicationBasis: basis, publicationBasisNote: note, reason, version: listing.version }))}>
      {tried => <>
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm font-medium">{tx('gd.pub.why')}</legend>
          {BASES.map(b => <Radio key={b} name="gd-basis" value={b} label={tx(`gd.basis.${b}`)} description={tx(`gd.basis.${b}.hint`)} checked={basis === b} invalid={tried && !basis} onChange={() => setBasis(b)} />)}
        </fieldset>
        <Field label={tx('gd.pub.note')} required error={tried && !note.trim() ? tx('gd.required') : undefined}><Input value={note} maxLength={500} onChange={e => setNote(e.target.value)} data-testid="gd-basis-note" /></Field>
        <ReasonInput value={reason} onChange={setReason} tried={tried} />
      </>}
    </ActionDialog>
  );
}
export function UnpublishDialog({ listing, token, onDone, onClose }: { listing: Listing; token: string; onDone: Acted; onClose: () => void }) {
  const tx = useText(); const [reason, setReason] = useState('');
  return (
    <ActionDialog testId="gd-unpublish" title={tx('gd.unpub.title', { name: listing.name })} body={tx('gd.unpub.body')} confirm={tx('gd.unpublish')} done={tx('gd.status.unlisted')} onClose={onClose} ready={!!reason.trim()}
      run={async () => onDone(await directoryApi.act(token, listing.id, 'visibility', { listingVisibility: 'unlisted', reason, version: listing.version }))}>
      {tried => <ReasonInput value={reason} onChange={setReason} tried={tried} />}
    </ActionDialog>
  );
}
const OPERATING: Operating[] = ['open', 'temporarily_closed', 'permanently_closed'];
export function OperatingDialog({ listing, token, onDone, onClose }: { listing: Listing; token: string; onDone: Acted; onClose: () => void }) {
  const tx = useText(); const [to, setTo] = useState<Operating>(listing.operatingStatus); const [reason, setReason] = useState('');
  return (
    <ActionDialog testId="gd-operating" title={tx('gd.op.title', { name: listing.name })} body={tx('gd.opStatus.hint')} confirm={tx('gd.save')} done={tx('gd.saved')} onClose={onClose} ready={!!reason.trim()}
      run={async () => onDone(await directoryApi.act(token, listing.id, 'operating', { operatingStatus: to, reason, version: listing.version }))}>
      {tried => <>
        <fieldset className="flex flex-col"><legend className="sr-only">{tx('gd.opStatus')}</legend>{OPERATING.map(o => <Radio key={o} name="gd-operating" value={o} label={tx(`gd.op.${o}`)} checked={to === o} onChange={() => setTo(o)} />)}</fieldset>
        <ReasonInput value={reason} onChange={setReason} tried={tried} />
      </>}
    </ActionDialog>
  );
}
export function SeparateDialog({ listing, token, onDone, onClose }: { listing: Listing; token: string; onDone: Acted; onClose: () => void }) {
  const tx = useText(); const [reason, setReason] = useState('');
  return (
    <ActionDialog testId="gd-separate" title={tx('gd.separate.title')} body={tx('gd.separate.body', { name: listing.mergedInto?.name ?? '' })} confirm={tx('gd.separate')} done={tx('gd.h.gym_directory_separated')} onClose={onClose} ready={!!reason.trim()}
      run={async () => onDone(await directoryApi.act(token, listing.id, 'separate', { reason, version: listing.version }))}>
      {tried => <ReasonInput value={reason} onChange={setReason} tried={tried} />}
    </ActionDialog>
  );
}

export const asPairGym = (l: Listing): PairGym => ({ id: l.id, name: l.name, kind: 'listing', area: l.area, location: l.location, publicPhone: l.publicPhone, listingVisibility: l.listingVisibility, infoVerifiedAt: l.infoVerifiedAt, createdAt: l.createdAt });

/** Compare two gyms and merge one listing into the other. A partner is always kept; between two listings the older is preselected. */
export function MergeDialog({ gyms, why, token, onMerged, onDifferent, onClose }: {
  gyms: [PairGym, PairGym]; why: { reasons: string[]; metres: number | null }; token: string; onMerged: (from: Listing, keptId: string) => void; onDifferent: (l: Listing) => void; onClose: () => void;
}) {
  const tx = useText(); const toast = useToast();
  const partner = gyms.find(g => g.kind === 'partner');
  const older = (gyms[0].createdAt ?? '9') <= (gyms[1].createdAt ?? '9') ? gyms[0] : gyms[1];
  const [keep, setKeep] = useState((partner ?? older).id); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const away = gyms.find(g => g.id !== keep)!;
  const listing = gyms.find(g => g.kind === 'listing')!;
  async function different() {
    setBusy(true); setError(null);
    try { onDifferent(await directoryApi.act(token, listing.id, 'not-duplicate', { gymId: gyms.find(g => g.id !== listing.id)!.id })); toast.success(tx('gd.dup.remembered')); onClose(); } catch (e) { setError(tx(errorKey(e))); } finally { setBusy(false); }
  }
  const rows: [string, (g: PairGym) => ReactNode][] = [
    [tx('gd.f.name'), g => g.name], [tx('gd.merge.type'), g => (g.kind === 'partner' ? <Badge tone="success">{tx('gd.kind.partner')}</Badge> : <Badge tone="gray">{tx('gd.kind.listing')}, {tx(`gd.status.${g.listingVisibility}`)}</Badge>)],
    [tx('gd.area'), g => areaText(g.area) || tx('gd.f.notSet')], [tx('gd.f.location'), g => g.location || tx('gd.f.notSet')], [tx('gd.f.phone'), g => g.publicPhone || tx('gd.f.notSet')],
    [tx('gd.merge.added'), g => joinedDate(g.createdAt) ?? tx('gd.f.notSet')], [tx('gd.col.checked'), g => joinedDate(g.infoVerifiedAt) ?? tx('gd.never')],
  ];
  return (
    <ActionDialog testId="gd-merge" size="lg" title={tx('gd.merge.title')} body={<><span className="inline-block first-letter:uppercase">{reasonsText(tx, why)}.</span> {tx('gd.merge.body')}</>} confirm={tx('gd.merge.do')} done={tx('gd.merge.done')} onClose={onClose} ready={!!reason.trim()}
      extra={<Button type="button" variant="secondary" onClick={different} loading={busy} data-testid="gd-merge-different">{tx('gd.dup.not')}</Button>}
      run={async () => onMerged(await directoryApi.act(token, away.id, 'merge', { intoGymId: keep, reason }), keep)}>
      {tried => <>
        <div className="overflow-x-auto" role="region" aria-label={tx('gd.merge.title')} tabIndex={0}>
          <table className="w-full text-left text-sm">
            <thead><tr><th scope="col"><span className="sr-only">{tx('gd.merge.type')}</span></th>{gyms.map(g => (
              <th key={g.id} scope="col" className="p-2 align-top font-medium">
                {partner && g !== partner ? <span className="text-[var(--color-fg-tertiary)]">{tx('gd.merge.cannotKeep')}</span>
                  : <Radio name="gd-keep" value={g.id} aria-label={tx('gd.merge.keep', { name: g.name })} label={tx('gd.merge.keepShort')} checked={keep === g.id} onChange={() => setKeep(g.id)} />}
              </th>))}</tr></thead>
            <tbody>{rows.map(([label, cell]) => <tr key={label} className="border-t border-[var(--color-border-secondary)]"><th scope="row" className="p-2 align-top font-normal text-[var(--color-fg-tertiary)]">{label}</th>{gyms.map(g => <td key={g.id} className="p-2 align-top [overflow-wrap:anywhere]">{cell(g)}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {partner && <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.merge.partner')}</p>}
        <ReasonInput value={reason} onChange={setReason} tried={tried} />
        {error && <Alert tone="error">{error}</Alert>}
      </>}
    </ActionDialog>
  );
}

/** The gyms a save looked like. Nothing is saved until the person says none of them is the same. */
export function FoundDialog({ matches, busy, onOpen, onSave, onClose }: { matches: Match[]; busy: boolean; onOpen: (m: Match) => void; onSave: () => void; onClose: () => void }) {
  const tx = useText();
  return (
    <Dialog open onClose={onClose} title={tx('gd.dup.found.title')} description={tx('gd.dup.found.body')} testId="gd-found" size="lg" sheetOnMobile>
      <ul className="divide-y divide-[var(--color-border-secondary)]">
        {matches.map(m => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0"><div className="font-semibold [overflow-wrap:anywhere]">{m.name}</div>
              <div className="text-sm text-[var(--color-fg-tertiary)]">{[tx(`gd.kind.${m.kind}`), areaText(m.area), reasonsText(tx, m)].filter(Boolean).join(' · ')}</div></div>
            {m.kind === 'listing' && <Button type="button" size="sm" variant="secondary" onClick={() => onOpen(m)} aria-label={tx('gd.openNamed', { name: m.name })}>{tx('gd.open')}</Button>}
          </li>))}
      </ul>
      <DialogFooter className="flex-wrap">
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{tx('gd.dup.goBack')}</Button>
        <Button type="button" onClick={onSave} loading={busy} data-testid="gd-found-save">{tx('gd.dup.saveAnyway')}</Button>
      </DialogFooter>
    </Dialog>
  );
}
