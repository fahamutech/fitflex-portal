'use client';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useApp } from '../../../app/providers';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Radio, Skeleton } from '@/components/shared';
import { Listing, ListingPhoto, PhotoPermission, directoryApi, errorKey } from '@/lib/gym-directory';
import { ActionDialog, ReasonInput, useText } from './parts';

const PERMISSIONS: PhotoPermission[] = ['taken_with_permission', 'supplied_by_gym', 'licensed'];

/** The pictures have no public address: each is fetched with the session token and held only while it is on screen. */
function PhotoImage({ listingId, photo }: { listingId: string; photo: ListingPhoto }) {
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

/** Add a photo, or change its description and who allowed it. */
function PhotoDialog({ listing, photo, token, onDone, onClose }: { listing: Listing; photo?: ListingPhoto; token: string; onDone: (l: Listing) => void; onClose: () => void }) {
  const tx = useText();
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState<string | null>(null);
  const [description, setDescription] = useState(photo?.description ?? ''); const [permission, setPermission] = useState<PhotoPermission | ''>(photo?.permission ?? '');
  const [note, setNote] = useState(photo?.permissionNote ?? ''); const [people, setPeople] = useState(!!photo);
  useEffect(() => {
    if (!file) { setPreview(null); return undefined; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const filled = !!description.trim() && !!permission && !!note.trim();
  return (
    <ActionDialog testId="gd-photo" title={tx(photo ? 'gd.photo.edit.title' : 'gd.photo.add.title')} body={photo ? undefined : tx('gd.photo.add.body')} confirm={tx(photo ? 'gd.save' : 'gd.photo.add')} done={tx('gd.saved')} onClose={onClose}
      ready={filled && (!!photo || (!!file && people))}
      run={async () => {
        if (photo) { onDone(await directoryApi.editPhoto(token, listing.id, photo.id, { description, permission, permissionNote: note })); return; }
        const form = new FormData();
        // The words first: the server reads the form in order.
        for (const [k, v] of Object.entries({ description, permission, permissionNote: note, peopleConfirmed: 'true' })) form.append(k, v);
        form.append('file', file!);
        onDone(await directoryApi.addPhoto(token, listing.id, form));
      }}>
      {tried => <>
        {!photo && <>
          <Field label={tx('gd.photo.file')} hint={tx('gd.photo.file.hint')} required error={tried && !file ? tx('gd.required') : undefined}>
            <Input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" onChange={e => setFile(e.target.files?.[0] ?? null)} data-testid="gd-photo-file" />
          </Field>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview && <img src={preview} alt={tx('gd.photo.preview')} className="max-h-48 w-full rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] object-contain" />}
        </>}
        <Field label={tx('gd.photo.description')} hint={tx('gd.photo.description.hint')} required error={tried && !description.trim() ? tx('gd.required') : undefined}><Input value={description} maxLength={200} onChange={e => setDescription(e.target.value)} data-testid="gd-photo-description" /></Field>
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm font-medium">{tx('gd.photo.who')}</legend>
          {PERMISSIONS.map(p => <Radio key={p} name="gd-permission" value={p} label={tx(`gd.perm.${p}`)} checked={permission === p} invalid={tried && !permission}
            onChange={() => { if (photo && p !== photo.permission && note === photo.permissionNote) setNote(''); setPermission(p); }} />)}
        </fieldset>
        <Field label={tx('gd.photo.note')} required error={tried && !note.trim() ? tx('gd.required') : undefined}><Input value={note} maxLength={500} onChange={e => setNote(e.target.value)} data-testid="gd-photo-note" /></Field>
        {!photo && <Checkbox label={tx('gd.photo.people')} checked={people} invalid={tried && !people} onChange={e => setPeople(e.target.checked)} data-testid="gd-photo-people" />}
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
  const { photos, photoLimit } = listing; const merged = !!listing.mergedIntoGymId;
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
        {!merged && <Button type="button" variant="secondary" disabled={photos.length >= photoLimit} onClick={() => setOpen({ kind: 'add' })} data-testid="gd-photo-add">{tx('gd.photo.add')}</Button>}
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
                {!merged && <>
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
