'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Radio, Skeleton } from '@/components/shared';
import { Listing, ListingPhoto, PhotoPermission, directoryApi, errorKey } from '@/lib/gym-directory';
import { preparePhoto } from '@/lib/photo-prepare';
import { ActionDialog, ReasonInput, useText } from './parts';

const PERMISSIONS: PhotoPermission[] = ['taken_with_permission', 'supplied_by_gym', 'licensed'];

/** The pictures have no public address: each is fetched with the session token and held only while it is on screen. */
export function PhotoImage({ listingId, photo }: { listingId: string; photo: ListingPhoto }) {
  const { token } = useApp(); const tx = useText();
  const [src, setSrc] = useState<string | null>(null); const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!token) return undefined;
    let url: string | null = null; let gone = false;
    setSrc(null); setFailed(false);
    directoryApi.photoFile(token, listingId, photo.id, 'small').then(b => { if (gone) return; url = URL.createObjectURL(b); setSrc(url); }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [token, listingId, photo.id]);
  const frame = 'aspect-[3/2] w-full rounded-[var(--radius-lg)]';
  if (failed) return <div className={`${frame} grid place-items-center bg-[var(--color-bg-tertiary)] p-3 text-center text-sm text-[var(--color-fg-tertiary)]`}>{tx('gd.photo.failed')}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={photo.description} className={`${frame} object-cover`} /> : <Skeleton className={frame} />;
}

export type PhotoWords = { description: string; permission: PhotoPermission | ''; note: string; people: boolean };
export const NO_WORDS: PhotoWords = { description: '', permission: '', note: '', people: false };
export const wordsReady = (w: PhotoWords) => !!w.description.trim() && !!w.permission && !!w.note.trim() && w.people;

/** Take or choose a picture. It is made ready at once, so a file that cannot be used is said so before anything is typed. */
export function PhotoPicker({ photo, onPhoto, missing, optional = false }: { photo: Blob | null; onPhoto: (b: Blob | null) => void; missing?: boolean; optional?: boolean }) {
  const tx = useText(); const take = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const turn = useRef(0);
  useEffect(() => {
    if (!photo) { setPreview(null); return undefined; }
    const url = URL.createObjectURL(photo); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  async function chosen(file: File | undefined) {
    const n = ++turn.current;
    setError(null); onPhoto(null);
    if (!file) return;
    setBusy(true);
    try { const ready = await preparePhoto(file); if (n === turn.current) onPhoto(ready); } catch (e) { if (n === turn.current) setError(tx(errorKey(e))); } finally { if (n === turn.current) setBusy(false); }
  }
  return (
    <div className="space-y-3">
      <Field label={tx('gd.photo.file')} hint={tx('gd.photo.file.hint')} required={!optional} error={error ?? (missing && !busy ? tx('gd.required') : undefined)}>
        <Input type="file" accept="image/*" onChange={e => chosen(e.target.files?.[0])} data-testid="gd-photo-file" />
      </Field>
      {/* On a phone this opens the camera. A computer has no such thing to open, so it is offered on touch screens only. */}
      <input ref={take} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden="true" tabIndex={-1} onChange={e => chosen(e.target.files?.[0])} data-testid="gd-photo-camera" />
      <Button type="button" variant="secondary" className="hidden pointer-coarse:inline-flex" onClick={() => take.current?.click()}>{tx('gd.photo.take')}</Button>
      <div role="status" className="text-sm text-[var(--color-fg-tertiary)] empty:hidden">{busy ? tx('gd.photo.preparing') : ''}</div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview && <img src={preview} alt={tx('gd.photo.preview')} className="max-h-48 w-full rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] object-contain" data-testid="gd-photo-preview" />}
    </div>
  );
}

/** What it shows and who allowed it: needed for every photo, whatever the owner said about the listing itself. */
export function PhotoWordsFields({ value, onChange, tried, askPeople = true }: { value: PhotoWords; onChange: (w: PhotoWords) => void; tried: boolean; askPeople?: boolean }) {
  const tx = useText(); const set = (patch: Partial<PhotoWords>) => onChange({ ...value, ...patch });
  return (
    <>
      <Field label={tx('gd.photo.description')} hint={tx('gd.photo.description.hint')} required error={tried && !value.description.trim() ? tx('gd.required') : undefined}><Input value={value.description} maxLength={200} onChange={e => set({ description: e.target.value })} data-testid="gd-photo-description" /></Field>
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-medium">{tx('gd.photo.who')}</legend>
        {PERMISSIONS.map(p => <Radio key={p} name="gd-permission" value={p} label={tx(`gd.perm.${p}`)} checked={value.permission === p} invalid={tried && !value.permission} onChange={() => set({ permission: p })} />)}
      </fieldset>
      <Field label={tx('gd.photo.note')} required error={tried && !value.note.trim() ? tx('gd.required') : undefined}><Input value={value.note} maxLength={500} onChange={e => set({ note: e.target.value })} data-testid="gd-photo-note" /></Field>
      {askPeople && <Checkbox label={tx('gd.photo.people')} checked={value.people} invalid={tried && !value.people} onChange={e => set({ people: e.target.checked })} data-testid="gd-photo-people" />}
    </>
  );
}

/** Add a photo, or change its description and who allowed it. */
function PhotoDialog({ listing, photo, token, onDone, onClose }: { listing: Listing; photo?: ListingPhoto; token: string; onDone: (l: Listing) => void; onClose: () => void }) {
  const tx = useText();
  const [file, setFile] = useState<Blob | null>(null);
  const [words, setWords] = useState<PhotoWords>(photo ? { description: photo.description, permission: photo.permission, note: photo.permissionNote, people: true } : NO_WORDS);
  const known = useRef(listing.photos.map(p => p.id)); const tries = useRef(0);
  // A different person allowed it: the note about who said yes must be written again.
  const change = (w: PhotoWords) => setWords(photo && w.permission !== words.permission && w.permission !== photo.permission && w.note === photo.permissionNote ? { ...w, note: '' } : w);
  return (
    <ActionDialog testId="gd-photo" title={tx(photo ? 'gd.photo.edit.title' : 'gd.photo.add.title')} body={photo ? undefined : tx('gd.photo.add.body')} confirm={tx(photo ? 'gd.save' : 'gd.photo.add')} done={tx('gd.saved')} onClose={onClose}
      ready={wordsReady(words) && (!!photo || !!file)}
      run={async () => {
        const { description, permission, note: permissionNote } = words;
        onDone(photo ? await directoryApi.editPhoto(token, listing.id, photo.id, { description, permission, permissionNote })
          : await directoryApi.addPhoto(token, listing.id, { file: file!, description, permission, permissionNote }, known.current, tries.current++ > 0));
      }}>
      {tried => <>
        {!photo && <PhotoPicker photo={file} onPhoto={setFile} missing={tried && !file} />}
        <PhotoWordsFields value={words} onChange={change} tried={tried} askPeople={!photo} />
      </>}
    </ActionDialog>
  );
}

function RemoveDialog({ listing, photo, token, onDone, onClose }: { listing: Listing; photo: ListingPhoto; token: string; onDone: (l: Listing) => void; onClose: () => void }) {
  const tx = useText(); const [reason, setReason] = useState('');
  return (
    <ActionDialog testId="gd-photo-remove" tone="destructive" title={tx('gd.photo.remove.title')} body={tx('gd.photo.remove.body')} confirm={tx('gd.photo.remove')} done={tx('gd.h.gym_directory_photo_removed')} onClose={onClose} ready={!!reason.trim()}
      run={async () => onDone(await directoryApi.removePhoto(token, listing.id, photo.id, reason))}>
      {tried => <ReasonInput value={reason} onChange={setReason} tried={tried} />}
    </ActionDialog>
  );
}

export function Photos({ listing, token, onChange }: { listing: Listing; token: string; onChange: (l: Listing) => void }) {
  const tx = useText();
  const [open, setOpen] = useState<{ kind: 'add' } | { kind: 'edit' | 'remove'; photo: ListingPhoto } | null>(null);
  const [moving, setMoving] = useState(false); const [error, setError] = useState<string | null>(null);
  const { photos, photoLimit } = listing; const locked = !listing.can.edit;
  async function move(p: ListingPhoto, position: number) {
    setMoving(true); setError(null);
    try { onChange(await directoryApi.editPhoto(token, listing.id, p.id, { position })); } catch (e) { setError(tx(errorKey(e))); } finally { setMoving(false); }
  }
  const close = () => setOpen(null);
  return (
    <Card className="p-5" data-testid="gd-photos">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">{tx('gd.photos')}</h2>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{tx('gd.photos.count', { n: photos.length, max: photoLimit })}</p></div>
        {!locked && <Button type="button" variant="secondary" disabled={photos.length >= photoLimit} onClick={() => setOpen({ kind: 'add' })} data-testid="gd-photo-add">{tx('gd.photo.add')}</Button>}
      </div>
      {error && <Alert tone="error" className="mt-3">{error}</Alert>}
      {!photos.length ? <p className="mt-4 text-sm text-[var(--color-fg-tertiary)]">{tx('gd.photos.none')}</p> : (
        <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {photos.map((p, i) => (
            <li key={p.id} data-testid="gd-photo-item">
              <PhotoImage listingId={listing.id} photo={p} />
              <div className="mt-2 flex flex-wrap items-center gap-2 font-semibold [overflow-wrap:anywhere]">{p.description}{i === 0 && <Badge tone="success">{tx('gd.photo.main')}</Badge>}</div>
              <p className="text-sm text-[var(--color-fg-tertiary)] [overflow-wrap:anywhere]">{tx(`gd.perm.${p.permission}`)}. {p.permissionNote}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {!locked && <>
                  <Button type="button" size="sm" variant="secondary" disabled={i === 0 || moving} aria-label={tx('gd.photo.earlier', { name: p.description })} onClick={() => move(p, i - 1)}><ArrowLeft className="h-4 w-4" /></Button>
                  <Button type="button" size="sm" variant="secondary" disabled={i === photos.length - 1 || moving} aria-label={tx('gd.photo.later', { name: p.description })} onClick={() => move(p, i + 1)}><ArrowRight className="h-4 w-4" /></Button>
                  <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.photo.editNamed', { name: p.description })} onClick={() => setOpen({ kind: 'edit', photo: p })}>{tx('gd.photo.edit')}</Button>
                </>}
                <Button type="button" size="sm" variant="secondary" aria-label={tx('gd.photo.removeNamed', { name: p.description })} onClick={() => setOpen({ kind: 'remove', photo: p })}>{tx('gd.photo.remove')}</Button>
              </div>
            </li>))}
        </ul>)}
      {open?.kind === 'add' && <PhotoDialog listing={listing} token={token} onDone={onChange} onClose={close} />}
      {open?.kind === 'edit' && <PhotoDialog listing={listing} photo={open.photo} token={token} onDone={onChange} onClose={close} />}
      {open?.kind === 'remove' && <RemoveDialog listing={listing} photo={open.photo} token={token} onDone={onChange} onClose={close} />}
    </Card>
  );
}
