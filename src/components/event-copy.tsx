'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { errorKey } from '@/lib/events';
import { Button, Field, useToast } from '@/components/shared';
import { DateTimeInput } from '@/components/datetime-input';
import { Dialog, DialogFooter } from '@/components/dialog';
import { useApp } from '../../app/providers';

/**
 * A new draft from an earlier event (a weekly spinning class, a monthly meet-up). The server moves every date with the
 * start and copies no registrations; without a start it takes the next free week, same day and time.
 */
export function CopyEventDialog({ event, onClose, onCopied }: { event: { id: string; title: string }; onClose: () => void; onCopied: (id: string) => void }) {
  const { t, token } = useApp();
  const toast = useToast();
  const [startsAt, setStartsAt] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!token) return;
    setBusy(true);
    try {
      const copy = await api.copyOrganizerEvent(token, event.id, startsAt ? { startsAt } : {});
      toast.success(t('events.copy.done'));
      onCopied(copy.id);
    } catch (err) { toast.error(t(errorKey(err))); setBusy(false); }
  }
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} title={t('events.copy.title')} description={event.title} size="md">
      <div className="space-y-4" data-testid="copy-dialog">
        <p className="text-sm text-[var(--color-fg-secondary)]">{t('events.copy.body')}</p>
        <Field label={t('events.copy.startsAt')} hint={t('events.copy.startsAtHint')}>
          <DateTimeInput value={startsAt} onChange={setStartsAt} data-testid="copy-starts" />
        </Field>
      </div>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button loading={busy} onClick={() => void go()} data-testid="copy-confirm">{t('events.copy.confirm')}</Button>
      </DialogFooter>
    </Dialog>
  );
}
