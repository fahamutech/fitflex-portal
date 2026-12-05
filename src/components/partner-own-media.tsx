'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { MessageKey } from '@/lib/i18n';
import {
  acceptFor, autoPlate, checkFileBasics, checkFileSize, DEFAULT_LIMITS, errorCode, fillTemplate as fill, partnerMediaErrorText, reasonPartnerKey,
  type PartnerMediaItem, type PartnerMediaKind, type PartnerMediaLimits, type PlateChoice, type PlateTone,
} from '@/lib/partner-media';
import { partnerOwnMediaApi, type PartnerOwnMedia as Overview } from '@/lib/partner-own-media';
import { ConfirmDialog } from '@/components/dialog';
import { FocalPointPicker } from '@/components/hero-image-manager';
import { BothPlates, LogoPlate } from '@/components/partner-media-shared';
import { Alert, Badge, Button, Card, CardContent, CardHeader, Checkbox, Segmented, Spinner } from '@/components/shared';
import { useApp } from '../../app/providers';

type Chosen = { file: File; url: string; width: number; height: number; autoTone: PlateTone };
const FILE_CODES = new Set(['image_too_small', 'unsupported_file_type', 'svg_not_allowed', 'file_too_large', 'no_file_provided', 'variant_over_budget', 'image_taken_down_before']);

/** The picked file as the browser reads it: its size, and for a logo the plate the automatic choice would give. */
function readImage(file: File): Promise<Omit<Chosen, 'file'> | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let autoTone: PlateTone = 'light';
      try {
        const c = document.createElement('canvas');
        const s = Math.min(1, 128 / Math.max(img.naturalWidth, img.naturalHeight));
        c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        const ctx = c.getContext('2d');
        if (ctx) { ctx.drawImage(img, 0, 0, c.width, c.height); autoTone = autoPlate(ctx.getImageData(0, 0, c.width, c.height).data); }
      } catch { /* keep light */ }
      resolve({ url, width: img.naturalWidth, height: img.naturalHeight, autoTone });
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

/** A live item's own file, fetched with the session (the file route is for signed-in readers of that partner only). */
function useLiveFile(item: PartnerMediaItem | null, variant: string) {
  const { token } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const path = item?.files?.[variant] ?? null;
  useEffect(() => {
    setUrl(null);
    if (!token || !path) return;
    const ctrl = new AbortController();
    let made: string | null = null;
    partnerOwnMediaApi.fileUrl(token, path, ctrl.signal).then(u => { made = u; setUrl(u); }).catch(() => setUrl(null));
    return () => { ctrl.abort(); if (made) URL.revokeObjectURL(made); };
  }, [token, path]);
  return url;
}

function Slot({ kind, data, gymId, onChanged, onUnsure }: { kind: PartnerMediaKind; data: Overview; gymId?: string; onChanged: (text: string) => void; onUnsure: () => void }) {
  const { t, token, locale } = useApp();
  const lang = locale === 'sw' ? 'sw' : 'en';
  const slot = data[kind];
  const live = slot.live;
  const limits: PartnerMediaLimits = data.limits ?? DEFAULT_LIMITS;
  const liveUrl = useLiveFile(live, kind === 'hero' ? 'x1' : 'logo256');
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [focal, setFocal] = useState({ x: 0, y: 0 });
  const [plate, setPlate] = useState<PlateChoice>('auto');
  const [rights, setRights] = useState(false);
  const [ownLogo, setOwnLogo] = useState(false);
  const [wordingChanged, setWordingChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (chosen) URL.revokeObjectURL(chosen.url); }, [chosen]);

  const reset = () => { setEditing(false); setChosen(null); setFileError(null); setGeneral(null); setRights(false); setOwnLogo(false); setWordingChanged(false); setFocal({ x: 0, y: 0 }); setPlate('auto'); };

  async function pick(file: File | undefined) {
    if (!file || busy) return;
    setGeneral(null); setChosen(null);
    const basic = checkFileBasics(kind, file, limits);
    if (!basic.ok) { setFileError(fill(t(basic.key), basic.vars ?? {})); return; }
    const img = await readImage(file);
    if (!img) { setFileError(t('partnerMedia.error.unsupported_file_type')); return; }
    const size = checkFileSize(kind, img, limits);
    if (!size.ok) { URL.revokeObjectURL(img.url); setFileError(fill(t(size.key), size.vars ?? {})); return; }
    setFileError(null); setFocal({ x: 0, y: 0 });
    setChosen({ file, ...img });
  }

  const valid = !!chosen && !fileError && rights && (kind === 'hero' || ownLogo);
  async function submit() {
    if (!token || !chosen || !valid || busy) return;
    setBusy(true); setGeneral(null);
    try {
      await partnerOwnMediaApi.upload(token, kind, chosen.file, {
        confirmationVersion: data.confirmation.version, rightsConfirmed: rights, ownLogoConfirmed: kind === 'logo' ? ownLogo : undefined,
        focal: kind === 'hero' ? focal : undefined, plate: kind === 'logo' ? plate : undefined, gymId,
      });
      reset();
      onChanged(t(kind === 'hero' ? 'pom.saved.hero' : 'pom.saved.logo'));
    } catch (e) {
      const code = errorCode(e);
      if (!(e instanceof ApiError)) { reset(); onUnsure(); } // no answer: it may be live already
      else if (code === 'confirmation_version_mismatch') { setRights(false); setOwnLogo(false); setWordingChanged(true); onChanged(''); }
      else if (code && FILE_CODES.has(code)) setFileError(partnerMediaErrorText(t, e, kind));
      else setGeneral(partnerMediaErrorText(t, e, kind));
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!token || !live || busy) return;
    setBusy(true); setGeneral(null);
    try { await partnerOwnMediaApi.remove(token, live.id); setRemoving(false); onChanged(t(kind === 'hero' ? 'pom.removed.hero' : 'pom.removed.logo')); }
    catch (e) {
      setRemoving(false);
      // Already gone (replaced or removed elsewhere): show what is there now.
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) onChanged('');
      else setGeneral(partnerMediaErrorText(t, e, kind));
    } finally { setBusy(false); }
  }

  const tone: PlateTone = plate === 'auto' ? chosen?.autoTone ?? 'light' : plate;
  const toneLabel = t(tone === 'dark' ? 'partnerMedia.plate.dark' : 'partnerMedia.plate.light').toLocaleLowerCase(lang);
  const name = t(kind === 'hero' ? 'partnerMedia.kind.hero' : 'partnerMedia.kind.logo');
  return (
    <Card data-testid={`pom-${kind}`}>
      <CardHeader><h2 className="font-semibold">{name}</h2></CardHeader>
      <CardContent className="space-y-4">
        {general && <Alert tone="error">{general}</Alert>}
        {live ? (
          <div className="space-y-2">
            <p className="text-xs text-[var(--color-fg-tertiary)]">{t(kind === 'hero' ? 'pom.current.hero' : 'pom.current.logo')}</p>
            {kind === 'hero'
              ? <div className="flex aspect-[3/1] w-full max-w-xl items-center justify-center overflow-hidden rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {liveUrl ? <img src={liveUrl} alt={name} className="h-full w-full object-cover" style={{ objectPosition: `${50 + (live.focal?.x ?? 0) * 50}% ${50 + (live.focal?.y ?? 0) * 50}%` }} data-testid="pom-hero-img" /> : <Spinner className="h-5 w-5" />}
                </div>
              : <LogoPlate src={liveUrl ?? undefined} tone={live.plate === 'dark' ? 'dark' : 'light'} large alt={name} testId="pom-logo-img" />}
            <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-fg-quaternary)]">
              {live.origin === 'fitflex' && <Badge tone="gray">{t('pom.byFitflex')}</Badge>}
              {live.origin !== 'fitflex' && live.review?.state === 'to_review' && <span>{t('pom.inReview')}</span>}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid={`pom-${kind}-none`}>{t(kind === 'hero' ? 'partnerMedia.none.hero' : 'partnerMedia.none.logo')}</p>
            {slot.lastTakedown?.takedown && (
              <div data-testid={`pom-${kind}-takedown`}><Alert tone="warning">
                <span className="font-semibold">{t('pom.takenDown')}</span> {t(reasonPartnerKey(slot.lastTakedown.takedown.reason))}
                {slot.lastTakedown.takedown.note && <span className="mt-1 block">{fill(t('pom.takenDownNote'), { note: slot.lastTakedown.takedown.note })}</span>}
              </Alert></div>
            )}
          </div>
        )}

        {data.canEdit && !editing && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="min-h-11" onClick={() => { reset(); setEditing(true); }} data-testid={`pom-${kind}-change`}>{t((live ? `pom.change.${kind}` : `pom.add.${kind}`) as MessageKey)}</Button>
            {live && <Button variant="destructive" className="min-h-11" onClick={() => { setGeneral(null); setRemoving(true); }} data-testid={`pom-${kind}-remove`}>{t('pom.remove')}</Button>}
          </div>
        )}

        {data.canEdit && editing && (
          <form className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] p-4" onSubmit={e => { e.preventDefault(); void submit(); }} noValidate data-testid={`pom-${kind}-form`}>
            <div className="space-y-1.5">
              <input ref={input} type="file" accept={acceptFor(kind, limits)} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} data-testid={`pom-${kind}-file`} />
              <Button type="button" variant="secondary" className="min-h-11" disabled={busy} onClick={() => input.current?.click()} data-testid={`pom-${kind}-choose`}>{t('partnerMedia.file.choose')}</Button>
              {chosen && <p className="text-sm font-medium text-[var(--color-fg-primary)] [overflow-wrap:anywhere]" data-testid={`pom-${kind}-chosen`}>{fill(t('partnerMedia.file.chosen'), { name: chosen.file.name, size: `${Math.max(1, Math.round(chosen.file.size / 1024))} KB`, w: chosen.width, h: chosen.height })}</p>}
              {fileError
                ? <p className="text-xs text-[var(--color-error-700)]" role="alert" data-testid={`pom-${kind}-file-error`}>{fileError}</p>
                : <p className="text-xs text-[var(--color-fg-quaternary)]">{t(kind === 'hero' ? 'partnerMedia.file.hintHero' : 'partnerMedia.file.hintLogo')}</p>}
            </div>
            {chosen && kind === 'hero' && (
              <div className="max-w-xl space-y-1.5">
                <FocalPointPicker src={chosen.url} value={focal} onChange={setFocal} alt={name} />
                <p className="text-xs text-[var(--color-fg-quaternary)]">{t('pom.focal')}</p>
              </div>
            )}
            {chosen && kind === 'logo' && (
              <div className="space-y-3">
                <fieldset className="space-y-1.5">
                  <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('partnerMedia.plate')}</legend>
                  <Segmented value={plate} onChange={v => setPlate(v as PlateChoice)} className="w-fit max-w-full overflow-x-auto"
                    options={[['auto', plate === 'auto' ? fill(t('partnerMedia.plate.autoIs'), { tone: toneLabel }) : t('partnerMedia.plate.auto')], ['light', t('partnerMedia.plate.light')], ['dark', t('partnerMedia.plate.dark')]]} />
                </fieldset>
                <BothPlates src={chosen.url} alt={name} />
              </div>
            )}
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('partnerMedia.confirmations')}<span aria-hidden="true" className="text-[var(--color-error-600)]"> *</span></legend>
              {wordingChanged && <Alert tone="warning">{t('partnerMedia.confirmChanged')}</Alert>}
              <Checkbox checked={rights} onChange={e => setRights(e.target.checked)} disabled={busy} label={data.confirmation.rights[lang]} aria-required data-testid={`pom-${kind}-rights`} />
              {kind === 'logo' && <Checkbox checked={ownLogo} onChange={e => setOwnLogo(e.target.checked)} disabled={busy} label={data.confirmation.ownLogo[lang]} aria-required data-testid="pom-logo-own" />}
              <p className="text-xs text-[var(--color-fg-quaternary)]">{t('pom.draftNote')}</p>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="min-h-11" disabled={!valid} loading={busy} data-testid={`pom-${kind}-save`}>{t('pom.save')}</Button>
              <Button type="button" variant="secondary" className="min-h-11" disabled={busy} onClick={reset}>{t('common.cancel')}</Button>
            </div>
          </form>
        )}
        <ConfirmDialog open={removing} onClose={() => { if (!busy) setRemoving(false); }} onConfirm={remove} busy={busy}
          title={t(kind === 'hero' ? 'pom.removeTitle.hero' : 'pom.removeTitle.logo')} description={t(kind === 'hero' ? 'pom.removeBody.hero' : 'pom.removeBody.logo')} confirmLabel={t('pom.remove')} cancelLabel={t('common.cancel')} />
      </CardContent>
    </Card>
  );
}

/**
 * A partner's own home photo and logo (the app's "Home photo and logo" page): what is live, replacing it and removing
 * it. Gym roles name the gym. The server says who may edit (`canEdit`); everyone else who can read sees it read-only.
 */
export function PartnerOwnMedia({ gymId }: { gymId?: string }) {
  const { t, token } = useApp();
  const [data, setData] = useState<Overview | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'off' | 'failed'>('loading');
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try { setData(await partnerOwnMediaApi.overview(token, gymId)); setState('ready'); }
    catch (e) { setState(errorCode(e) === 'feature_disabled' || (e instanceof ApiError && e.status === 404) ? 'off' : 'failed'); }
  }, [token, gymId]);
  useEffect(() => { setState('loading'); setData(null); setNotice(null); void load(); }, [load]);

  if (state === 'loading') return <div className="flex min-h-[30vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  if (state === 'off') return <div data-testid="pom-server-off"><Alert tone="info">{t('pom.serverOff')}</Alert></div>;
  if (state === 'failed' || !data) return <div data-testid="pom-failed"><Alert tone="error">{t('pom.loadFailed')} <button className="underline" onClick={load}>{t('pom.retry')}</button></Alert></div>;

  const changed = (text: string) => { setNotice(text ? { tone: 'success', text } : null); void load(); };
  const unsure = () => { setNotice({ tone: 'warning', text: t('pom.unsure') }); void load(); };
  return (
    <div className="space-y-6" data-testid="pom-root">
      {!data.canEdit && <div data-testid="pom-read-only"><Alert tone="info">{t('pom.readOnly')}</Alert></div>}
      {notice && <div role="status" data-testid="pom-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      <Slot key={`hero:${data.hero.live?.id ?? 'none'}`} kind="hero" data={data} gymId={gymId} onChanged={changed} onUnsure={unsure} />
      <Slot key={`logo:${data.logo.live?.id ?? 'none'}`} kind="logo" data={data} gymId={gymId} onChanged={changed} onUnsure={unsure} />
    </div>
  );
}
