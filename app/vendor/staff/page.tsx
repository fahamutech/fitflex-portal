'use client';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, ApiError, type VendorStaffMember } from '@/lib/api';
import { VENDOR_WORKSPACE } from '@/lib/flags';
import { MessageKey, messages } from '@/lib/i18n';
import { errorCode, fmt } from '@/lib/vendor';
import { ConfirmDialog, Dialog, DialogFooter } from '@/components/dialog';
import { Alert, Badge, Button, Card, CardContent, EmptyState, Field, Input, PageHeader, Select, Spinner } from '@/components/shared';
import { useVendor } from '@/components/vendor-context';
import { useApp } from '../../providers';

const ROLES = ['inventory_manager', 'orders_manager', 'sales', 'customer_care', 'admin'] as const;
const EMPTY = { name: '', email: '', phone: '', password: '', role: 'inventory_manager', permissions: ['products'] as string[] };

/**
 * Vendor, or staff with `staff`: the shop's staff and what each may use. The business owner adds staff and turns
 * them off (the app's Staff tab). Flag NEXT_PUBLIC_VENDOR_WORKSPACE.
 */
export default function VendorStaffPage() {
  const { token, user, t, invitesEnabled } = useApp();
  const vendor = useVendor();
  const ready = VENDOR_WORKSPACE && !!token && vendor.status === 'ready' && vendor.can('staff');
  const isOwner = user?.userType === 'vendor';
  const tools = vendor.me?.tools;
  // The same permissions the app offers: a tool's permission only while that tool is switched on.
  const PERMS = ['products', 'orders', ...(tools?.walkInSales ? ['sales'] : []), ...(tools?.customers ? ['customers'] : []), 'reports', 'payments', 'staff', ...(tools?.import ? ['import'] : []), ...(tools?.purchases ? ['purchases'] : [])];
  const label = (prefix: string, value: string | null | undefined) => (value && `${prefix}.${value}` in messages.en ? t(`${prefix}.${value}` as MessageKey) : value || '—');
  /** A refusal this page can explain itself (shown inline); anything else goes to the shared vendor handler. */
  const known = (err: unknown) => err instanceof ApiError && `vw.staff.err.${errorCode(err)}` in messages.en;
  const errorText = (err: unknown) => {
    if (!(err instanceof ApiError)) return t('vw.err.network');
    const key = `vw.staff.err.${errorCode(err)}`;
    return key in messages.en ? t(key as MessageKey) : t('vw.err.generic');
  };
  const nameOf = (s: VendorStaffMember) => s.displayName || s.email || '';

  const [rows, setRows] = useState<VendorStaffMember[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [turnOff, setTurnOff] = useState<VendorStaffMember | null>(null);

  const load = useCallback(async () => {
    if (!ready || !token) return;
    setFailed(false);
    try { const list = await api.vendorStaffList(token); setRows(Array.isArray(list) ? list : []); }
    catch (err) { if (!vendor.handleError(err)) setFailed(true); setRows(current => current ?? []); }
  }, [ready, token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  async function submitAdd(event: FormEvent) {
    event.preventDefault();
    if (!token || busy) return;
    const body = { ...draft, name: draft.name.trim(), email: draft.email.trim(), phone: draft.phone.trim(), permissions: draft.role === 'admin' ? [] : draft.permissions };
    if (!body.name || !body.email || !body.phone || !body.password) { setError(t('vw.staff.form.required')); return; }
    setBusy(true); setError(null);
    try {
      await api.vendorCreateStaff(token, body);
      setAdding(false); setDraft(EMPTY);
      setNotice({ tone: 'success', text: fmt(t('vw.staff.added'), { name: body.name }) });
      await load();
    } catch (err) {
      if (err instanceof ApiError) { if (known(err) || !vendor.handleError(err)) setError(errorText(err)); }
      else {
        // No answer: they may have been added. Show the list instead of adding them twice.
        setAdding(false);
        setNotice({ tone: 'warning', text: fmt(t('vw.staff.unsure'), { name: body.name }) });
        await load();
      }
    } finally { setBusy(false); }
  }

  async function confirmOff() {
    if (!token || !turnOff || busy) return;
    setBusy(true); setError(null);
    try {
      const row = await api.vendorDisableStaff(token, turnOff.id);
      setRows(list => (list ?? []).map(s => (s.id === row.id ? row : s)));
      setNotice({ tone: 'success', text: fmt(t('vw.staff.offDone'), { name: nameOf(turnOff) }) });
      setTurnOff(null);
    } catch (err) { if (known(err) || !vendor.handleError(err)) setError(errorText(err)); } finally { setBusy(false); }
  }

  if (!VENDOR_WORKSPACE) return <EmptyState title={t('vw.off.title')} body={t('vw.off.body')} />;
  if (!ready) return <div className="flex min-h-[40vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>;

  const canAdd = isOwner && !invitesEnabled;
  return (
    <div className="space-y-6">
      <PageHeader title={t('vw.staff.title')} description={t('vw.staff.subtitle')}
        actions={canAdd ? <Button onClick={() => { setDraft(EMPTY); setError(null); setNotice(null); setAdding(true); }} data-testid="staff-add">{t('vw.staff.add')}</Button> : undefined} />
      {isOwner && invitesEnabled && <div data-testid="staff-invite-only"><Alert tone="info">{t('vw.staff.inviteOnly')}</Alert></div>}
      {!isOwner && <p className="text-sm text-[var(--color-fg-quaternary)]" data-testid="staff-owner-only">{t('vw.staff.ownerOnly')}</p>}
      {notice && <div role="status" data-testid="staff-notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {failed && <div data-testid="staff-error"><Alert tone="error">{t('vw.staff.loadFailed')} <button className="underline" onClick={load}>{t('vw.retry')}</button></Alert></div>}
      {rows == null ? <Spinner className="h-6 w-6" /> : rows.length === 0 ? (!failed && <EmptyState title={t('vw.staff.empty')} body={t('vw.staff.emptyHint')} />) : (
        <Card><CardContent className="p-0">
          <ul className="divide-y divide-[var(--color-border-secondary)]" data-testid="staff-list">
            {rows.map(s => {
              const off = s.accountStatus === 'suspended';
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid={`staff-row-${s.id}`}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--color-fg-primary)]">{nameOf(s) || '—'} <span className="font-normal text-[var(--color-fg-tertiary)]">· {label('vw.staff.role', s.vendorRole)}</span></p>
                    <p className="truncate text-xs text-[var(--color-fg-quaternary)]">{[s.email, s.phone].filter(Boolean).join(' · ')}</p>
                    <p className="text-xs text-[var(--color-fg-tertiary)]">{t('vw.staff.col.can')}: {s.vendorRole === 'admin' ? t('vw.staff.all') : (s.vendorPermissions ?? []).map(p => label('vw.staff.perm', p)).join(', ') || '—'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={off ? 'gray' : 'success'}>{t(off ? 'vw.staff.status.suspended' : 'vw.staff.status.active')}</Badge>
                    {isOwner && !off && <Button variant="destructive" size="sm" className="min-h-11" onClick={() => { setError(null); setNotice(null); setTurnOff(s); }} data-testid={`staff-off-${s.id}`}>{t('vw.staff.off')}</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent></Card>
      )}

      <Dialog open={adding} onClose={() => { if (!busy) setAdding(false); }} title={t('vw.staff.form.title')} sheetOnMobile testId="staff-form">
        <form id="vendor-staff-form" onSubmit={submitAdd} noValidate className="space-y-4 px-6 py-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label={t('vw.staff.form.name')} required><Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} data-testid="staff-name" /></Field>
          <Field label={t('vw.staff.form.email')} required><Input type="email" autoComplete="off" value={draft.email} onChange={e => setDraft({ ...draft, email: e.target.value })} data-testid="staff-email" /></Field>
          <Field label={t('vw.staff.form.phone')} required><Input type="tel" value={draft.phone} onChange={e => setDraft({ ...draft, phone: e.target.value })} data-testid="staff-phone" /></Field>
          <Field label={t('vw.staff.form.password')} required hint={t('vw.staff.form.passwordHint')}><Input type="password" autoComplete="new-password" value={draft.password} onChange={e => setDraft({ ...draft, password: e.target.value })} data-testid="staff-password" /></Field>
          <Field label={t('vw.staff.form.role')} required>
            <Select value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value })} data-testid="staff-role">{ROLES.map(r => <option key={r} value={r}>{t(`vw.staff.role.${r}`)}</option>)}</Select>
          </Field>
          {draft.role === 'admin' ? <p className="text-sm text-[var(--color-fg-quaternary)]">{t('vw.staff.form.adminAll')}</p> : (
            <fieldset className="space-y-2"><legend className="text-sm font-medium text-[var(--color-fg-secondary)]">{t('vw.staff.form.perms')}</legend>
              {PERMS.map(p => <label key={p} className="flex min-h-8 items-center gap-2 text-sm"><input type="checkbox" data-testid={`staff-perm-${p}`} checked={draft.permissions.includes(p)} onChange={e => setDraft({ ...draft, permissions: e.target.checked ? [...draft.permissions, p] : draft.permissions.filter(x => x !== p) })} />{label('vw.staff.perm', p)}</label>)}
            </fieldset>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => setAdding(false)} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="vendor-staff-form" loading={busy} data-testid="staff-submit">{t('vw.staff.form.submit')}</Button>
        </DialogFooter>
      </Dialog>

      <ConfirmDialog open={!!turnOff} onClose={() => { if (!busy) setTurnOff(null); }} onConfirm={confirmOff} busy={busy}
        title={fmt(t('vw.staff.offTitle'), { name: turnOff ? nameOf(turnOff) : '' })}
        description={<>{t('vw.staff.offBody')}{error && !adding && <span className="mt-2 block text-[var(--color-error-700)]" role="alert">{error}</span>}</>}
        confirmLabel={t('vw.staff.off')} cancelLabel={t('common.cancel')} />
    </div>
  );
}
