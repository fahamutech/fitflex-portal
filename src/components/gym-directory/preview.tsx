'use client';
import { Badge } from '@/components/shared';
import { Dialog } from '@/components/dialog';
import { DAYS, Listing, SOCIALS, areaText, shownPhotos } from '@/lib/gym-directory';
import { PhotoImage } from './photos';
import { useText } from './parts';

/** "https://www.instagram.com/gymname" → "instagram.com/gymname". Only https links on the allowed sites reach here (backend). */
const shortLink = (href: string) => href.replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/\/$/, '');

/** Only what people outside FitFlex would be shown: no notes, source, permission or history, and nothing to buy. */
export function PreviewDialog({ listing: l, onClose }: { listing: Listing; onClose: () => void }) {
  const tx = useText(); const open = DAYS.filter(d => l.operatingHours?.[d]);
  const contact = [l.publicPhone, l.publicEmail, l.publicWebsite].filter(Boolean) as string[]; const social = SOCIALS.filter(k => l.socialLinks?.[k]);
  const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section><h3 className="font-semibold">{title}</h3><div className="text-sm [overflow-wrap:anywhere]">{children}</div></section>;
  return (
    <Dialog open onClose={onClose} title={tx('gd.preview')} description={tx('gd.preview.body')} size="md" testId="gd-preview" sheetOnMobile>
      <div className="space-y-4 rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] p-4">
        {shownPhotos(l.photos)[0] && <PhotoImage listingId={l.id} photo={shownPhotos(l.photos)[0]} />}
        <div><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{l.name}</h2>
          <p className="text-sm text-[var(--color-fg-tertiary)]">{[areaText(l.area), l.location].filter(Boolean).join('. ')}</p>
          <div className="mt-2 flex flex-wrap gap-2"><Badge tone="gray">{tx('gd.preview.info')}</Badge>{l.operatingStatus !== 'open' && <Badge tone={l.operatingStatus === 'permanently_closed' ? 'danger' : 'warning'}>{tx(`gd.op.${l.operatingStatus}`)}</Badge>}</div></div>
        {l.description && <p className="text-sm [overflow-wrap:anywhere]">{l.description}</p>}
        {l.amenities.length > 0 && <Part title={tx('gd.f.amenities')}>{l.amenities.join(', ')}</Part>}
        <Part title={tx('gd.hours')}>{open.length ? <ul>{DAYS.map(d => <li key={d}>{tx(`gd.day.${d}`)}: {l.operatingHours?.[d] ? `${l.operatingHours[d]!.open}–${l.operatingHours[d]!.close}` : tx('gd.preview.closed')}</li>)}</ul> : tx('gd.preview.ask')}</Part>
        {contact.length > 0 && <Part title={tx('gd.contact')}>{contact.join(', ')}</Part>}
        {social.length > 0 && <Part title={tx('gd.social')}><ul data-testid="gd-preview-social">{social.map(k => (
          // The address itself, as people outside FitFlex would see it (UAT 17 Dec: the site's name alone said nothing).
          <li key={k}>{tx(`gd.social.${k}`)}: <a href={l.socialLinks![k]!} target="_blank" rel="noopener noreferrer nofollow" className="text-[var(--color-brand-700)] underline">{shortLink(l.socialLinks![k]!)}</a></li>
        ))}</ul></Part>}
        {shownPhotos(l.photos).length > 1 && <div className="grid grid-cols-2 gap-3">{shownPhotos(l.photos).slice(1).map(p => <PhotoImage key={p.id} listingId={l.id} photo={p} />)}</div>}
      </div>
    </Dialog>
  );
}
