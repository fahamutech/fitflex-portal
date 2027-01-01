'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { QrCode } from 'lucide-react';
import { useApp } from '../providers';
import { LoadError, Loading, MemberFrame, PageTitle, card, ghostBtn, linkCls, muted, primaryBtn } from '@/components/member/member-frame';
import { fmt, isActive, nameOf, passOf, passVisits, tierLabel } from '@/components/member/member-shared';
import { leftText, passVisitsFrom } from '@/lib/pass-visits';
import { eatToday, formatDate, formatSlot, formatTzs, MEMBER_ROUTES, memberApi, type Checkin, type MeResponse, type Pass, type ShopOrder, type TrainerBooking } from '@/lib/member-api';

export default function MemberTodayPage() {
  return <MemberFrame testId="member-today-page">{() => <Today />}</MemberFrame>;
}

function Today() {
  const { t, locale } = useApp();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [passes, setPasses] = useState<Pass[]>([]);
  const [visits, setVisits] = useState<Checkin[]>([]);
  const [sessions, setSessions] = useState<TrainerBooking[]>([]);
  const [pickups, setPickups] = useState<ShopOrder[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const [m, p, c, b, o] = await Promise.all([memberApi.me(), memberApi.passes().catch(() => []), memberApi.checkins().catch(() => []),
        memberApi.myBookings().catch(() => []), memberApi.shopOrders().catch(() => [])]);
      const today = eatToday();
      setMe(m); setPasses(p); setVisits(c.slice(0, 5));
      setSessions(b.filter(x => x.status === 'confirmed' && x.date >= today).sort((x, y) => `${x.date}${x.slot}`.localeCompare(`${y.date}${y.slot}`)).slice(0, 3));
      setPickups(o.filter(x => x.status === 'ready_for_pickup'));
      setState('ready');
    } catch { setState('error'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (state === 'loading') return <Loading />;
  if (state === 'error' || !me) return <LoadError onRetry={load} />;

  const sub = passOf(me);
  const active = isActive(me);
  const v = passVisits(me);
  const cap = v?.cap ?? null;
  const levels = active ? passVisitsFrom(me.passVisits) : null;
  const pending = me.pendingPayment;
  const name = nameOf(me);

  return (
    <>
      <PageTitle eyebrow={formatDate(new Date().toISOString(), locale)} title={name ? fmt(t('member.today.greeting'), { name }) : t('member.today.greetingNoName')} />
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))]">
        <section aria-labelledby="today-pass" className={`${card} flex flex-col gap-3`} data-testid="member-today-pass">
          <h2 id="today-pass" className="text-sm font-semibold uppercase tracking-wider text-[#94a3b8]">{t('member.today.passTitle')}</h2>
          {sub && active ? (
            <>
              <p className="text-3xl font-black">{tierLabel(sub.tier, passes)}</p>
              {levels ? <p className="text-lg font-semibold" data-testid="member-today-levels">{leftText(levels, t)}</p> : v && cap != null ? (
                <>
                  <p className="text-lg font-semibold tabular-nums">{fmt(t('member.today.visitsLeft'), { left: Math.max(0, cap - v.used), cap })}</p>
                  <div className="h-2 rounded-full bg-[#1e293b]" aria-hidden="true">
                    <div className="h-2 rounded-full bg-[#c8f04a]" style={{ width: `${Math.min(100, (v.used / Math.max(1, cap)) * 100)}%` }} />
                  </div>
                </>
              ) : v ? <p className="tabular-nums">{fmt(t('member.today.visitsUnlimited'), { used: v.used })}</p> : null}
              {sub.expiresAt && <p className={muted}>{fmt(t('member.today.until'), { date: formatDate(sub.expiresAt, locale) })}</p>}
              <Link href={MEMBER_ROUTES.pass} className={`${linkCls} mt-1 self-start`}>{t('member.today.managePass')}</Link>
            </>
          ) : (
            <>
              <p>{t('member.today.noPass')}</p>
              <Link href={MEMBER_ROUTES.pass} className={`${primaryBtn} self-start`}>{t('member.today.choosePass')}</Link>
            </>
          )}
        </section>

        <section aria-labelledby="today-qr" className={`${card} flex flex-col gap-3`}>
          <h2 id="today-qr" className="text-sm font-semibold uppercase tracking-wider text-[#94a3b8]">{t('member.today.qrTitle')}</h2>
          <p>{t('member.today.qrBody')}</p>
          <Link href={MEMBER_ROUTES.checkIn} className={`${primaryBtn} self-start`}><QrCode aria-hidden="true" className="h-5 w-5" />{t('member.today.showQr')}</Link>
        </section>

        {pending && (
          <section aria-labelledby="today-pending" className="flex flex-col gap-3 rounded-3xl border-2 border-[#ff8a6b] bg-[#0f172a] p-6" data-testid="member-today-pending">
            <h2 id="today-pending" className="text-lg font-extrabold">{t('member.today.pendingTitle')}</h2>
            <p>{fmt(t('member.today.pendingBody'), { amount: formatTzs(pending.amountTzs, locale), tier: tierLabel(pending.tier, passes) })}</p>
            <Link href={MEMBER_ROUTES.pass} className={`${ghostBtn} self-start`}>{t('member.today.pendingOpen')}</Link>
          </section>
        )}

        {(sessions.length > 0 || pickups.length > 0) && (
          <section aria-labelledby="today-next" className={`${card} flex flex-col gap-1`} data-testid="member-today-next">
            <h2 id="today-next" className="mb-2 text-sm font-semibold uppercase tracking-wider text-[#94a3b8]">{t('member.today.nextTitle')}</h2>
            <ul className="divide-y divide-[#1e293b]">
              {pickups.map(o => (
                <li key={o.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                  <span className="font-semibold">{t('member.orders.status.ready_for_pickup')}: {o.items.map(i => i.name).filter(Boolean).join(', ')}</span>
                  <Link href={MEMBER_ROUTES.orders} className={linkCls}>{t('member.today.pendingOpen')}</Link>
                </li>
              ))}
              {sessions.map(b => (
                <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                  <span className="font-semibold">{b.trainer?.displayName ?? t('member.unknown')}{b.gym?.name ? ` · ${b.gym.name}` : ''}</span>
                  <span className={`${muted} tabular-nums`}>{formatDate(`${b.date}T12:00:00+03:00`, locale)} · {formatSlot(b.slot, locale)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="today-visits" className={`${card} flex flex-col gap-1`}>
          <h2 id="today-visits" className="mb-2 text-sm font-semibold uppercase tracking-wider text-[#94a3b8]">{t('member.today.recentTitle')}</h2>
          {visits.length === 0 ? <p className={muted}>{t('member.today.noVisits')}</p> : (
            <ul className="divide-y divide-[#1e293b]">
              {visits.map(v => (
                <li key={v.id} className="flex justify-between gap-3 py-2.5">
                  <span className="font-semibold">{v.gym?.name ?? t('member.unknown')}</span>
                  <span className={`${muted} tabular-nums`}>{formatDate(v.timestamp, locale, true)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className={`mt-8 text-sm ${muted}`}>{t('member.getApp')}</p>
    </>
  );
}
