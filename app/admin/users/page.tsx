'use client';
import { useEffect, useState } from 'react';
import {
  Plus, Trash2, RefreshCw, ShieldCheck, ShieldOff, Pencil, Lock,
} from 'lucide-react';
import { useApp } from '../../providers';
import { api, PortalUser, ApiError } from '@/lib/api';
import { Button, PageHeader, Alert, Spinner, Card, Badge, ErrorState, Field, ListSearch, Pager, SkeletonTable, Table, TBody, Td, Th, THead, Tr, usePagedSearch } from '@/components/shared';
import { ConfirmDialog } from '@/components/dialog';
import { ACQUISITION_GATEWAY, PARTNER_RELATIONSHIPS, AI_KNOWLEDGE_ADMIN, EVENTS_MODULE, GYM_DIRECTORY, HERO_IMAGES_ADMIN, LOYALTY_REDEMPTION_CASES, PARTNER_BILLING_ADMIN, PARTNER_BILLING_LOOKUP_ADMIN, PARTNER_COMMERCIAL_ADMIN, PARTNER_MEDIA_ADMIN } from '@/lib/flags';
import { fmt } from '@/lib/vendor';
import type { MessageKey } from '@/lib/i18n';

const ALL_ACL_SCOPES = [
  { key: 'gyms',      label: 'Gyms' },
  { key: 'owners',    label: 'Owners' },
  { key: 'trainers',  label: 'Trainers' },
  { key: 'members',   label: 'Members' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'challenges', label: 'Challenges' },
  { key: 'rewards', label: 'Rewards' },
  { key: 'social', label: 'Community moderation' },
  { key: 'corporate', label: 'Companies' },
  { key: 'b2b',       label: 'B2B organisations' },
  { key: 'b2b_billing', label: 'B2B billing: invoices and agreements' },
  { key: 'b2b_billing_approve', label: 'B2B billing: approve notes and reversals' },
  { key: 'b2b_payments', label: 'B2B billing: record payments' },
  { key: 'vendors',   label: 'Vendor outreach' },
  { key: 'shop',      label: 'Products' },
  { key: 'payments',  label: 'Payments' },
  { key: 'settlements_prepare', label: 'Settlements: prepare' },
  { key: 'settlements_approve', label: 'Settlements: approve' },
  { key: 'settlements_pay',     label: 'Settlements: pay' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'kyc',       label: 'Partner verification' },
  { key: 'account_recovery', label: 'Account recovery' },
  // Security reports (S4b, /admin/security-incidents). Its label is translated (secInc.scope) where it is drawn.
  { key: 'security_incidents', label: 'Security reports: unrecognised check-ins' },
  { key: 'exercises', label: 'Exercises' },
  // Events S2: the moderation queue (/admin/events). Only offered in builds with NEXT_PUBLIC_EVENTS_MODULE=true.
  { key: 'events',    label: 'Events' },
  { key: 'settings',  label: 'Settings' },
  { key: 'users',     label: 'Portal Users' },
  { key: 'communications', label: 'Messages' },
  { key: 'moderation', label: 'Moderation: view' },
  { key: 'moderation_decide', label: 'Moderation: approve, reject, suspend, hide' },
  { key: 'promotions', label: 'Promotions: create and run' },
  { key: 'promotions_approve', label: 'Promotions: approve and activate' },
  { key: 'campaigns', label: 'Campaigns and placement limits' },
  { key: 'promotion_analytics', label: 'Promotion analytics' },
  // App photos (spec photo-hero-screens §36). Offered only in builds with NEXT_PUBLIC_HERO_IMAGES_ADMIN=true;
  // its label is translated (admin.nav.heroImages) where it is drawn.
  { key: 'brand_media', label: 'App photos' },
  // Phase 1: refund deciding and paying are separate grants once REFUND_SPLIT_SCOPES is on; `audit` is the read-only audit log.
  // Labels are translated (refundMoney.scope.*) where they are drawn.
  { key: 'refunds_approve', label: 'Refunds: approve or reject' },
  { key: 'refunds_pay', label: 'Refunds: record payment' },
  { key: 'audit', label: 'Audit log' },
  // Gym directory. Offered only in builds with NEXT_PUBLIC_GYM_DIRECTORY=true; its label is translated (gd.scope) where it is drawn.
  // `directory` adds and edits drafts (field staff); `directory_manage` also publishes, merges and archives. Neither opens partner gyms.
  { key: 'directory', label: 'Gym directory: add and edit drafts' },
  { key: 'directory_manage', label: 'Gym directory: publish, merge and archive' },
  // Partner relationships (partner growth P1). Offered only in builds with NEXT_PUBLIC_PARTNER_RELATIONSHIPS=true; labels are translated (prel.scope.*).
  // `partner_relations` sees own and unassigned ones; `partner_relations_manage` sees and assigns everyone's.
  { key: 'partner_relations', label: 'Partner relationships: own and unassigned' },
  { key: 'partner_relations_manage', label: 'Partner relationships: manage everyone’s' },
  // Growth & acquisition (/admin/growth). Offered only in builds with NEXT_PUBLIC_ACQUISITION_GATEWAY=true; its label is translated (growth.scope) where it is drawn.
  { key: 'growth', label: 'Growth & acquisition' },
  // FitFlex Rewards (M6b reward cases). Offered only in builds with NEXT_PUBLIC_LOYALTY_REDEMPTION_CASES=true; labels are translated (lc.scope*).
  // `loyalty_redemption_admin` decides reward cases. It is never given automatically, including to super-admins: grant it on purpose.
  { key: 'loyalty', label: 'FitFlex Rewards: programmes, campaigns and reward cases' },
  { key: 'loyalty_redemption_admin', label: 'FitFlex Rewards: decide redemption corrections and disputes' },
  // Flexi · AI knowledge (AI-2C). Offered only in builds with NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN=true; labels are translated (ak.scope.*).
  // Never part of a role preset and never given automatically, super-admins included. The three approval permissions can be granted
  // by a super-admin only (the server refuses anyone else).
  { key: 'knowledge_view', label: 'AI knowledge: view' },
  { key: 'knowledge_author', label: 'AI knowledge: write and edit articles' },
  { key: 'knowledge_translate', label: 'AI knowledge: write translations' },
  { key: 'knowledge_translation_review', label: 'AI knowledge: approve language versions' },
  { key: 'knowledge_review', label: 'AI knowledge: review and approve articles' },
  { key: 'knowledge_publish', label: 'AI knowledge: publish, schedule and withdraw' },
  // Commercial Management Centre (partner plans P2). Offered only in builds with NEXT_PUBLIC_PARTNER_COMMERCIAL=true. Viewing, preparing
  // and approving are separate grants; nobody approves their own request. Labels are translated (com.scope.*) where they are drawn.
  { key: 'partner_plans', label: 'Commercial: view' },
  { key: 'partner_commercial', label: 'Commercial: prepare changes' },
  { key: 'partner_commercial_approve', label: 'Commercial: approve changes' },
  // Revenue (partner billing P4). Offered only in builds with NEXT_PUBLIC_PARTNER_BILLING=true. Finance is separate from commercial
  // configuration, and every maker is separate from its checker: nobody verifies, approves or decides their own work.
  { key: 'partner_finance_view', label: 'Revenue: view' },
  { key: 'partner_billing', label: 'Revenue: billing administrator' },
  { key: 'partner_billing_verify', label: 'Revenue: verify payments' },
  { key: 'partner_billing_approve', label: 'Revenue: approve payments' },
  { key: 'partner_finance_adjust', label: 'Revenue: prepare adjustments' },
  { key: 'partner_finance_approve', label: 'Revenue: approve adjustments' },
  // P5b (BL-50). Offered only in builds with NEXT_PUBLIC_PARTNER_BILLING_LOOKUP=true. Grants the finance-only billing-account lookup
  // (business name, type, status, currency, tax jurisdiction, billing email) and nothing else.
  { key: 'partner_billing_lookup', label: 'Revenue: billing-account lookup' },
] as const;

type AclScope = typeof ALL_ACL_SCOPES[number]['key'];
const COMMERCIAL_SCOPES = new Set<string>(['partner_plans', 'partner_commercial', 'partner_commercial_approve']);
const BILLING_SCOPES = new Set<string>(['partner_finance_view', 'partner_billing', 'partner_billing_verify', 'partner_billing_approve', 'partner_finance_adjust', 'partner_finance_approve']);
// brand_media is also what sets a partner's photo or logo (Partner photos, NEXT_PUBLIC_PARTNER_MEDIA_ADMIN), so either flag offers it.
const KNOWLEDGE_SCOPES = new Set<string>(['knowledge_view', 'knowledge_author', 'knowledge_translate', 'knowledge_translation_review', 'knowledge_review', 'knowledge_publish']);
const KNOWLEDGE_APPROVAL_SCOPES = new Set<string>(['knowledge_translation_review', 'knowledge_review', 'knowledge_publish']);
const ACL_SCOPES = ALL_ACL_SCOPES.filter(s => (!KNOWLEDGE_SCOPES.has(s.key) || AI_KNOWLEDGE_ADMIN) && (s.key !== 'brand_media' || HERO_IMAGES_ADMIN || PARTNER_MEDIA_ADMIN) && (s.key !== 'events' || EVENTS_MODULE) && (!['directory', 'directory_manage'].includes(s.key) || GYM_DIRECTORY) && (!['partner_relations', 'partner_relations_manage'].includes(s.key) || PARTNER_RELATIONSHIPS) && (s.key !== 'growth' || ACQUISITION_GATEWAY) && (!['loyalty', 'loyalty_redemption_admin'].includes(s.key) || LOYALTY_REDEMPTION_CASES) && (!COMMERCIAL_SCOPES.has(s.key) || PARTNER_COMMERCIAL_ADMIN) && (!BILLING_SCOPES.has(s.key) || PARTNER_BILLING_ADMIN) && (s.key !== 'partner_billing_lookup' || PARTNER_BILLING_LOOKUP_ADMIN));

const ROLE_PRESETS = [
  { key: 'custom',      label: 'Custom',      scopes: [] as AclScope[] },
  { key: 'sales',       label: 'Sales Person', scopes: ['gyms', 'owners', 'trainers', 'members'] as AclScope[] },
  { key: 'finance',     label: 'Finance',      scopes: ['payments', 'approvals', 'b2b_payments'] as AclScope[] },
  { key: 'operations',  label: 'Operations',   scopes: ['gyms', 'trainers', 'members', 'approvals', 'kyc'] as AclScope[] },
] as const;

type RolePreset = typeof ROLE_PRESETS[number]['key'];

interface CreateForm {
  email: string;
  password: string;
  displayName: string;
  aclPermissions: AclScope[];
}

const EMPTY_FORM: CreateForm = { email: '', password: '', displayName: '', aclPermissions: [] };

export default function PortalUsersPage() {
  const { token, user, t, hasPermission } = useApp();
  const scopeLabel = (s: typeof ALL_ACL_SCOPES[number]) => (KNOWLEDGE_SCOPES.has(s.key) ? t(`ak.scope.${s.key}` as MessageKey) : COMMERCIAL_SCOPES.has(s.key) || BILLING_SCOPES.has(s.key) ? t(`com.scope.${s.key}` as MessageKey) : s.key === 'brand_media' ? t('admin.nav.heroImages') : s.key === 'security_incidents' ? t('secInc.scope') : s.key === 'partner_relations' || s.key === 'partner_relations_manage' ? t(`prel.scope.${s.key}`) : s.key === 'growth' ? t('growth.scope') : s.key === 'directory' ? t('gd.scope') : s.key === 'directory_manage' ? t('gd.scope.manage') : s.key === 'loyalty' ? t('lc.scope') : s.key === 'loyalty_redemption_admin' ? t('lc.scope.decide') : s.key === 'refunds_approve' || s.key === 'refunds_pay' || s.key === 'audit' ? t(`refundMoney.scope.${s.key}` as MessageKey) : s.label);
  const [users, setUsers]           = useState<PortalUser[]>([]);
  const [loading, setLoading]       = useState(true);
  // Phase 2B S8: the list failed to load. Shown with a retry, never as "No portal users yet".
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError]           = useState<string | null>(null);
  const [success, setSuccess]       = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm]             = useState<CreateForm>(EMPTY_FORM);
  const [creating, setCreating]     = useState(false);
  const [rolePreset, setRolePreset] = useState<RolePreset>('custom');
  const [editRolePreset, setEditRolePreset] = useState<RolePreset>('custom');
  const [editTarget, setEditTarget]       = useState<PortalUser | null>(null);
  const [editPerms, setEditPerms]          = useState<AclScope[]>([]);
  const [editStatus, setEditStatus]        = useState<'active' | 'suspended'>('active');
  const [editIsPortalUser, setEditIsPortalUser] = useState(true);
  const [saving, setSaving]           = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PortalUser | null>(null);
  const [deleting, setDeleting]         = useState(false);

  const isSuperAdmin = user?.userType === 'admin' && !user?.portalUser;
  // Staff may only give or take away scopes they hold themselves (functions#217); super-admins any.
  // The knowledge approval permissions are a super-admin's to give, whoever else holds them.
  const canGrant = (scope: string) => isSuperAdmin || (!KNOWLEDGE_APPROVAL_SCOPES.has(scope) && hasPermission(scope));
  const notHeldTitle = t('users.scope.notHeld');
  /** Refusals from the portal-users routes in the reader's language; anything else as before. */
  function accessRefusal(err: unknown): string | null {
    const body = err instanceof ApiError ? (err.body as { error?: string; exceeding?: string[] } | null) : null;
    switch (body?.error) {
      case 'cannot_change_own_access': return t('users.error.cannotChangeOwnAccess');
      case 'super_admin_required': return t('users.error.superAdminRequired');
      case 'actor_not_found': return t('users.error.actorNotFound');
      case 'acl_grant_exceeds_own': {
        const names = (body.exceeding ?? []).map(k => {
          const s = ALL_ACL_SCOPES.find(x => x.key === k);
          return s ? scopeLabel(s) : k;
        });
        return fmt(t('users.error.aclGrantExceedsOwn'), { scopes: names.join(', ') });
      }
      default: return null;
    }
  }

  async function load() {
    if (!token) return;
    setLoading(true);
    try {
      const list = await api.listPortalUsers(token);
      setUsers(list);
      setError(null);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [token]);

  function flash(msg: string) {
    setSuccess(msg);
    setTimeout(() => setSuccess(null), 3500);
  }

  function applyRolePreset(key: RolePreset, target: 'create' | 'edit') {
    const preset = ROLE_PRESETS.find(p => p.key === key);
    if (!preset) return;
    if (target === 'create') {
      setRolePreset(key);
      if (key !== 'custom') setForm(f => ({ ...f, aclPermissions: [...f.aclPermissions.filter(p => !canGrant(p)), ...preset.scopes.filter(canGrant)] as AclScope[] }));
    } else {
      setEditRolePreset(key);
      if (key !== 'custom') setEditPerms(prev => [...prev.filter(p => !canGrant(p)), ...preset.scopes.filter(canGrant)] as AclScope[]);
    }
  }

  function toggleFormPerm(scope: AclScope) {
    if (!canGrant(scope)) return;
    setRolePreset('custom');
    setForm(f => ({
      ...f,
      aclPermissions: f.aclPermissions.includes(scope)
        ? f.aclPermissions.filter(p => p !== scope)
        : [...f.aclPermissions, scope],
    }));
  }

  function toggleEditPerm(scope: AclScope) {
    if (!canGrant(scope)) return;
    setEditRolePreset('custom');
    setEditPerms(prev =>
      prev.includes(scope) ? prev.filter(p => p !== scope) : [...prev, scope]
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setCreating(true);
    setError(null);
    try {
      const created = await api.createPortalUser(token, {
        email: form.email,
        password: form.password,
        displayName: form.displayName || undefined,
        aclPermissions: form.aclPermissions,
      });
      setUsers(prev => [...prev, created]);
      setForm(EMPTY_FORM);
      setShowCreate(false);
      flash(`Portal user ${created.email} created successfully. ${t('users.startPassword.hint')}`);
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as any) : null;
      setError(accessRefusal(err) ?? (body?.error === 'email_already_exists'
        ? 'A user with this email already exists.'
        : body?.error === 'start_password_not_configured'
          ? t('users.startPassword.notConfigured')
        : body?.error === 'firebase_user_creation_failed'
          ? `Firebase error: ${body?.detail}`
          : (err instanceof Error ? err.message : 'Failed to create user')));
    } finally {
      setCreating(false);
    }
  }

  function openEdit(u: PortalUser) {
    setEditTarget(u);
    setEditPerms(u.aclPermissions as AclScope[]);
    setEditStatus(u.accountStatus);
    setEditIsPortalUser(u.portalUser);
    setEditRolePreset('custom');
  }

  async function handleSaveEdit() {
    if (!token || !editTarget) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updatePortalUser(token, editTarget.id, {
        aclPermissions: editPerms,
        accountStatus: editStatus,
        portalUser: editIsPortalUser,
      });
      setUsers(prev => prev.map(u => u.id === updated.id ? updated : u));
      setEditTarget(null);
      flash('Permissions updated.');
    } catch (err) {
      setError(accessRefusal(err) ?? (err instanceof Error ? err.message : 'Failed to update user'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!token || !isSuperAdmin || !deleteTarget) return;
    setDeleting(true);
    try {
      await api.deletePortalUser(token, deleteTarget.id);
      setUsers(prev => prev.filter(x => x.id !== deleteTarget.id));
      flash(`User ${deleteTarget.email} deleted.`);
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    } finally {
      setDeleting(false);
    }
  }

  // Phase 2B S8: search by name or email and 25 a page, in the browser over the users already loaded.
  const list = usePagedSearch(users, u => [u.displayName, u.email], 25);

  if (!token || user?.userType !== 'admin') return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portal Users"
        description="Manage staff accounts that can access this admin portal. Only super-admins can create or delete portal users."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={load} disabled={loading} aria-label="Refresh" title="Refresh">
              <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
            {isSuperAdmin && (
              <Button variant="primary" size="sm" onClick={() => setShowCreate(v => !v)}>
                <Plus className="h-4 w-4" /> New user
              </Button>
            )}
          </div>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}
      {success && <Alert tone="success">{success}</Alert>}

      {/* Create form */}
      {showCreate && isSuperAdmin && (
        <Card>
          <div className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">Create portal staff user</h3>
            <p className="text-xs text-[var(--color-fg-quaternary)]">
              This will register the user in Firebase with email/password and store them with the selected ACL permissions.
              They will sign in using their email and password on the login page.
            </p>
            <form onSubmit={handleCreate} className="space-y-4">
              {/* Phase 2B S8: two headings split the form; the fields are unchanged. */}
              <h4 className="text-sm font-semibold text-[var(--color-fg-primary)]">Account</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Email" hint="Used to log in">
                  <input
                    type="email"
                    className="ui-input"
                    value={form.email}
                    onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                    required
                  />
                </Field>
                <Field label={t('users.startPassword.label')} hint={t('users.startPassword.hint')}>
                  <input
                    type="password"
                    className="ui-input"
                    value={form.password}
                    onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                    minLength={8}
                    required
                  />
                </Field>
                <Field label="Display name" hint="Optional">
                  <input
                    type="text"
                    className="ui-input"
                    value={form.displayName}
                    onChange={e => setForm(f => ({ ...f, displayName: e.target.value }))}
                  />
                </Field>
              </div>

              <h4 className="border-t border-[var(--color-border-secondary)] pt-4 text-sm font-semibold text-[var(--color-fg-primary)]">Access</h4>
              <div>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-medium text-[var(--color-fg-secondary)]">Role preset:</p>
                    {ROLE_PRESETS.map(rp => (
                      <button
                        key={rp.key}
                        type="button"
                        onClick={() => applyRolePreset(rp.key as RolePreset, 'create')}
                        className={`px-3 py-1 text-xs rounded-full font-medium border transition-colors ${
                          rolePreset === rp.key
                            ? 'bg-[var(--color-brand-600)] text-white border-[var(--color-brand-600)]'
                            : 'border-[var(--color-border-secondary)] text-[var(--color-fg-tertiary)] hover:bg-[var(--color-bg-tertiary)]'
                        }`}
                      >
                        {rp.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="refund-scopes-hint">{t('refundMoney.scopeHint')}</p>
{AI_KNOWLEDGE_ADMIN && <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="knowledge-scopes-hint">{t('ak.scope.hint')}</p>}
                  <p className="text-xs font-medium text-[var(--color-fg-secondary)]">ACL Permissions</p>
                  <div className="flex flex-wrap gap-2">
                    {ACL_SCOPES.map(s => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => toggleFormPerm(s.key)}
                        disabled={!canGrant(s.key)}
                        title={!canGrant(s.key) ? notHeldTitle : undefined}
                        aria-pressed={form.aclPermissions.includes(s.key)}
                        data-testid={`scope-toggle-${s.key}`}
                        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          form.aclPermissions.includes(s.key)
                            ? 'bg-[var(--color-brand-600)] border-[var(--color-brand-600)] text-white'
                            : 'border-[var(--color-border-secondary)] text-[var(--color-fg-tertiary)] hover:border-[var(--color-brand-400)]'
                        }`}
                      >
                        {form.aclPermissions.includes(s.key)
                          ? <ShieldCheck className="h-3 w-3" />
                          : <ShieldOff className="h-3 w-3" />}
                        {scopeLabel(s)}
                      </button>
                    ))}
                  </div>
                  {form.aclPermissions.length === 0 && (
                    <p className="mt-1.5 text-xs text-[var(--color-warning-700)]">No permissions selected — user can log in but will see no data.</p>
                  )}
                </div>
              </div>

              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={creating}>
                  {creating ? <><Spinner className="h-3.5 w-3.5" /> Creating…</> : 'Create user'}
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => { setShowCreate(false); setForm(EMPTY_FORM); setError(null); }}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </Card>
      )}

      {/* Edit permissions dialog */}
      {editTarget && (
        <Card>
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--color-fg-primary)]">
                Edit permissions — <span className="font-mono text-[var(--color-brand-600)]">{editTarget.email}</span>
              </h3>
              <Button variant="ghost" size="sm" onClick={() => setEditTarget(null)}>Discard</Button>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-[var(--color-fg-secondary)]">Role preset:</p>
                {ROLE_PRESETS.map(rp => (
                  <button
                    key={rp.key}
                    type="button"
                    onClick={() => applyRolePreset(rp.key as RolePreset, 'edit')}
                    className={`px-3 py-1 text-xs rounded-full font-medium border transition-colors ${
                      editRolePreset === rp.key
                        ? 'bg-[var(--color-brand-600)] text-white border-[var(--color-brand-600)]'
                        : 'border-[var(--color-border-secondary)] text-[var(--color-fg-tertiary)] hover:bg-[var(--color-bg-tertiary)]'
                    }`}
                  >
                    {rp.label}
                  </button>
                ))}
              </div>
              <p className="text-xs font-medium text-[var(--color-fg-secondary)]">ACL Permissions</p>
              <div className="flex flex-wrap gap-2">
                {ACL_SCOPES.map(s => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => toggleEditPerm(s.key)}
                        disabled={!canGrant(s.key)}
                        title={!canGrant(s.key) ? notHeldTitle : undefined}
                        aria-pressed={editPerms.includes(s.key)}
                        data-testid={`scope-toggle-${s.key}`}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      editPerms.includes(s.key)
                        ? 'bg-[var(--color-brand-600)] border-[var(--color-brand-600)] text-white'
                        : 'border-[var(--color-border-secondary)] text-[var(--color-fg-tertiary)] hover:border-[var(--color-brand-400)]'
                    }`}
                  >
                    {editPerms.includes(s.key)
                      ? <ShieldCheck className="h-3 w-3" />
                      : <ShieldOff className="h-3 w-3" />}
                    {scopeLabel(s)}
                  </button>
                ))}
              </div>
              <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="refund-scopes-hint">{t('refundMoney.scopeHint')}</p>
{AI_KNOWLEDGE_ADMIN && <p className="text-xs text-[var(--color-fg-tertiary)]" data-testid="knowledge-scopes-hint">{t('ak.scope.hint')}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-[var(--color-fg-secondary)]">Account status</label>
                <select
                  className="ui-input !w-auto !py-1 !text-xs"
                  value={editStatus}
                  onChange={e => setEditStatus(e.target.value as 'active' | 'suspended')}
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              {isSuperAdmin && (
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-[var(--color-fg-secondary)]">User type</label>
                  <select
                    className="ui-input !w-auto !py-1 !text-xs"
                    value={editIsPortalUser ? 'portal' : 'super_admin'}
                    onChange={e => setEditIsPortalUser(e.target.value === 'portal')}
                  >
                    <option value="portal">Portal staff (ACL-scoped)</option>
                    <option value="super_admin">Super admin (all access)</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <Button variant="primary" size="sm" onClick={handleSaveEdit} disabled={saving}>
                {saving ? <><Spinner className="h-3.5 w-3.5" /> Saving…</> : 'Save changes'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setEditTarget(null)}>Cancel</Button>
            </div>
          </div>
        </Card>
      )}

      {/* Users table */}
      {loadFailed && <div data-testid="users-load-error"><ErrorState title="Portal users could not be loaded" message={t('adminLoad.listBody')} onRetry={load} retryLabel={t('common.tryAgain')} /></div>}
      {users.length > 0 && <ListSearch label="Search by name or email" value={list.query} onChange={list.setQuery} testId="users-search" />}
      {loading && !users.length ? (
        <div aria-busy="true" data-testid="users-loading"><SkeletonTable rows={5} columns={5} /></div>
      ) : loadFailed && !users.length ? null : (
        <Card>
          <div className="overflow-x-auto">
            {users.length > 0 && list.matching.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-[var(--color-fg-quaternary)]" data-testid="users-no-match">{t('queue.noMatch')}</p>
            ) : users.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-[var(--color-fg-quaternary)]">
                No portal users yet. Create one above.
              </p>
            ) : (
              <Table aria-label="Portal Users">
                <THead>
                  <Tr>
                    <Th>User</Th>
                    <Th>Type</Th>
                    <Th>Status</Th>
                    <Th>Permissions</Th>
                    <Th>Created</Th>
                    <Th className="w-20"></Th>
                  </Tr>
                </THead>
                <TBody>
                  {list.shown.map(u => (
                    <Tr key={u.id}>
                      <Td>
                        <div className="font-medium text-[var(--color-fg-primary)] text-sm">
                          {u.displayName || u.email}
                        </div>
                        {u.displayName && (
                          <div className="text-xs text-[var(--color-fg-quaternary)]">{u.email}</div>
                        )}
                      </Td>
                      <Td>
                        <Badge tone={u.portalUser ? 'brand' : 'default'}>
                          {u.portalUser ? 'Portal staff' : 'Super admin'}
                        </Badge>
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone={u.accountStatus === 'active' ? 'success' : 'danger'}>
                            {u.accountStatus}
                          </Badge>
                          {u.passwordChangeRequired && (
                            <Badge tone="warning">{t('users.mustChangePassword')}</Badge>
                          )}
                        </div>
                      </Td>
                      <Td>
                        {!u.portalUser ? (
                          <span className="text-xs text-[var(--color-fg-quaternary)] italic">All access</span>
                        ) : u.aclPermissions.length === 0 ? (
                          <span className="text-xs text-[var(--color-warning-700)]">No permissions</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {u.aclPermissions.map(p => (
                              <span
                                key={p}
                                className="rounded-full bg-[var(--color-brand-50)] border border-[var(--color-brand-200)] px-2 py-0.5 text-xs font-medium text-[var(--color-brand-700)] capitalize"
                              >
                                {p}
                              </span>
                            ))}
                          </div>
                        )}
                      </Td>
                      <Td className="text-xs tabular-nums !text-[var(--color-fg-quaternary)]">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                      </Td>
                      <Td>
                        {u.isEnvAdmin ? (
                          <span
                            title="Managed via FITFLEX_ADMIN_EMAILS environment variable"
                            className="inline-flex items-center gap-1 text-xs text-[var(--color-fg-quaternary)]"
                          >
                            <Lock className="h-3.5 w-3.5" /> env-protected
                          </span>
                        ) : (u.portalUser || isSuperAdmin) ? (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEdit(u)}
                              title="Edit permissions"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            {isSuperAdmin && u.portalUser && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleteTarget(u)}
                                title="Delete user"
                              >
                                <Trash2 className="h-3.5 w-3.5 text-[var(--color-error-600)]" />
                              </Button>
                            )}
                          </div>
                        ) : null}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </div>
        </Card>
      )}
      <Pager from={list.from} to={list.to} total={list.matching.length} page={list.page} pages={list.pages} onPage={list.setPage} testId="users-pager" />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        tone="danger"
        busy={deleting}
        title="Delete portal user"
        description={`Remove ${deleteTarget?.displayName || deleteTarget?.email} from the portal? Their Firebase account will also be deleted. This cannot be undone.`}
        confirmLabel="Delete user"
        cancelLabel="Cancel"
      />
    </div>
  );
}
