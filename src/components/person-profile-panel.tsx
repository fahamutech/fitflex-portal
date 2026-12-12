'use client';
/*
 * Admin people profile (docs/design/admin-people-profile-scope.md in the parent repo).
 *
 * A read-only side panel for a member, trainer, gym owner or seller, and the "Joined" date used by the
 * four admin lists. The panel holds no action: Edit, Suspend, Approve and the rest stay on the page.
 *
 * Owner decisions 2026-12-08:
 *  - D1: a member's personal details (date of birth, gender, height, weight) appear only after
 *    "Show personal details", which reads GET /admin/members/:id/personal-details; the server logs each read.
 *  - D2: age is always shown; the full date of birth only after "Show".
 */
import { ReactNode, useEffect, useState } from 'react';
import { useApp } from '../../app/providers';
import { api, ApiError, MemberSummary } from '@/lib/api';
import { SidePanel } from './dialog';
import { Alert, Button, KeyValueList } from './shared';

/** East Africa Time calendar day, "YYYY-MM-DD". */
function eatToday(): string {
  return new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** "14 Nov 2026" in East Africa Time; null for a missing or unreadable date. */
export function joinedDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });
}

/** Whole years from a "YYYY-MM-DD" date of birth to today (East Africa day); null when not a real past date. */
export function ageFrom(dob: string | null | undefined): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  const [ty, tm, td] = eatToday().split('-').map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/** "build_muscle" → "Build muscle". Stored codes come from the app; shown as words, never translated codes. */
export function humanise(code: string): string {
  const s = code.replace(/[_-]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** Fitness goals from either the app's list (fitnessGoals) or the comma text the admin form saves (fitnessGoal). */
export function memberGoals(profile: MemberSummary['memberProfile']): string[] {
  const p = (profile || {}) as { fitnessGoal?: string | null; fitnessGoals?: unknown };
  const list = Array.isArray(p.fitnessGoals) ? p.fitnessGoals.filter((g): g is string => typeof g === 'string') : [];
  const text = typeof p.fitnessGoal === 'string' ? p.fitnessGoal.split(',') : [];
  return Array.from(new Set([...list, ...text].map(g => g.trim()).filter(Boolean)));
}

export type ProfileSection = { title: ReactNode; items: { label: ReactNode; value: ReactNode }[]; testId?: string };

/** "Not given" in the muted tone, for any empty field. */
export function NotGiven() {
  const { t } = useApp();
  return <span className="font-normal text-[var(--color-fg-quaternary)]">{t('people.notGiven')}</span>;
}

/** A value, or "Not given" when it is empty. */
export function orNotGiven(value: ReactNode): ReactNode {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? <NotGiven /> : value;
}

/**
 * A list's name cell: the name as before (clicking it, or anywhere on the row, still does what the row did:
 * open Edit, or payments on Members), and a separate "Profile" button that opens the read-only panel.
 */
export function ProfileNameButton({ name, onOpen, testId }: { name: ReactNode; onOpen: () => void; testId?: string }) {
  const { t } = useApp();
  const label = typeof name === 'string' || typeof name === 'number' ? t('people.profile.openFor').replace('{name}', String(name)) : t('people.profile.open');
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-medium text-[var(--color-fg-primary)] [overflow-wrap:anywhere]">{name}</span>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); onOpen(); }}
        onKeyDown={e => e.stopPropagation()}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        data-testid={testId}
        className="hit-target text-xs font-semibold text-[var(--color-fg-secondary)] underline underline-offset-2 hover:text-[var(--color-fg-primary)]"
      >
        {t('people.profile.short')}
      </button>
    </div>
  );
}

export function PersonProfilePanel({
  open, onClose, title, description, sections, children, testId,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  sections: ProfileSection[];
  /** Extra sections after the plain ones, such as personal details behind "Show". */
  children?: ReactNode;
  testId: string;
}) {
  const { t } = useApp();
  return (
    <SidePanel open={open} onClose={onClose} title={title} description={description} testId={testId}>
      {sections.map((s, i) => (
        <section key={i} aria-label={typeof s.title === 'string' ? s.title : undefined} data-testid={s.testId}>
          <h3 className="mb-3 text-base font-semibold text-[var(--color-fg-primary)]">{s.title}</h3>
          <KeyValueList items={s.items.map(item => ({ label: item.label, value: orNotGiven(item.value) }))} />
        </section>
      ))}
      {children}
      <p className="text-sm text-[var(--color-fg-tertiary)]">{t('people.actionsNote')}</p>
    </SidePanel>
  );
}

type MemberDetails = { dateOfBirth: string | null; age: number | null; gender: string | null; heightCm: number | null; weightKg: number | null };
type MemberState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'loaded'; d: MemberDetails } | { kind: 'error' } | { kind: 'hidden' };

/**
 * A member's personal details: age straight away (from the list's date of birth), the rest only after
 * "Show personal details", which asks the server; the server writes the read to the audit log.
 */
export function MemberPersonalSection({ member }: { member: MemberSummary }) {
  const { t, token } = useApp();
  const [state, setState] = useState<MemberState>({ kind: 'idle' });
  useEffect(() => { setState({ kind: 'idle' }); }, [member.id]);

  async function show() {
    if (!token) return;
    setState({ kind: 'loading' });
    try {
      const res = await api.adminMemberPersonalDetails(token, member.id);
      setState({ kind: 'loaded', d: res.personalDetails });
    } catch (e) {
      const code = e instanceof ApiError ? (e.body as { error?: string } | null)?.error : undefined;
      setState(e instanceof ApiError && e.status === 403 && code === 'acl_forbidden' ? { kind: 'hidden' } : { kind: 'error' });
    }
  }
  if (state.kind === 'hidden') return null;

  const age = state.kind === 'loaded' ? state.d.age : ageFrom(member.memberProfile?.dateOfBirth);
  const items: { label: ReactNode; value: ReactNode }[] = [{ label: t('people.field.age'), value: age }];
  if (state.kind === 'loaded') {
    const d = state.d;
    items.push(
      { label: t('people.field.dob'), value: d.dateOfBirth },
      { label: t('people.field.gender'), value: d.gender ? humanise(d.gender) : null },
      { label: t('people.field.height'), value: d.heightCm ? `${d.heightCm} cm` : null },
      { label: t('people.field.weight'), value: d.weightKg ? `${d.weightKg} kg` : null },
    );
  }
  return (
    <section aria-label={t('people.section.personal')} data-testid="member-personal-section">
      <h3 className="mb-3 text-base font-semibold text-[var(--color-fg-primary)]">{t('people.section.personal')}</h3>
      <KeyValueList items={items.map(i => ({ label: i.label, value: orNotGiven(i.value) }))} />
      {state.kind !== 'loaded' && (
        <div className="mt-3 space-y-2">
          <Button variant="secondary" size="sm" loading={state.kind === 'loading'} onClick={() => void show()} data-testid="member-personal-show">
            {t('people.personal.show')}
          </Button>
          <p className="text-xs text-[var(--color-fg-tertiary)]">{t('people.personal.hint')}</p>
        </div>
      )}
      {state.kind === 'error' && <div className="mt-3"><Alert tone="error">{t('people.personal.error')}</Alert></div>}
    </section>
  );
}
