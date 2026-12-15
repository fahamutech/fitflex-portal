'use client';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Wallet } from 'lucide-react';
import { money } from '@/lib/admin-utils';
import Link from 'next/link';
import { PARTNER_VERIFICATION, TRAINER_PORTAL } from '@/lib/flags';
import { MessageKey } from '@/lib/i18n';
import { trainerWork, type TrainerStatement, type TrainerStatementLine } from '@/lib/trainer';
import { dayMonth, eatDay, errorCode, fmt, payLabel, payoutWhyKey } from '@/lib/vendor';
import { Alert, Badge, Button, Card, CardContent, CardHeader, EmptyState, ErrorState, PageHeader, SkeletonTable, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { useApp } from '../../providers';

const TONE: Record<string, 'warning' | 'brand' | 'success' | 'gray'> = { submitted: 'warning', approved: 'brand', payable: 'warning', paid: 'success' };
const statusKey = (status: string) => (['submitted', 'approved', 'payable', 'paid'].includes(status) ? `vendor.payouts.status.${status}` : 'vendor.payouts.status.submitted') as MessageKey;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
type List = { statements: TrainerStatement[]; payoutReady: boolean; payoutBlockedBy: string | null };

/**
 * A trainer's weekly payout statements (the app's My payouts), read-only: no action exists here. FitFlex pays
 * statements by hand. ?id=<statementId> opens one, so it survives a refresh. Flag NEXT_PUBLIC_TRAINER_PORTAL.
 */
export default function TrainerPayoutsPage() {
  const { token, t, locale } = useApp();
  const [list, setList] = useState<List | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => { const id = new URLSearchParams(window.location.search).get('id'); setOpenId(id && ID_RE.test(id) ? id : null); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const open = (id: string | null) => { history.pushState(null, '', id ? `?id=${encodeURIComponent(id)}` : window.location.pathname); setOpenId(id); };

  const load = useCallback(async () => {
    if (!TRAINER_PORTAL || !token) return;
    setFailed(false);
    try { setList(await trainerWork.statements(token)); } catch { setFailed(true); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (!TRAINER_PORTAL) return <EmptyState title={t('tr.off.title')} body={t('tr.off.body')} />;

  const week = (s: TrainerStatement) => `${dayMonth(s.periodStartDate, locale)} – ${dayMonth(s.periodEndDate, locale)}`;
  const status = (s: TrainerStatement) => (
    <>
      <Badge tone={TONE[s.status] ?? 'gray'}>{t(statusKey(s.status))}</Badge>
      {(s.onHold || s.holdReason) && <span className="ml-2"><Badge tone="danger">{t('vendor.payouts.onHold')}</Badge></span>}
    </>
  );
  const blocked = list && list.payoutReady === false ? (
    <Alert tone="warning">
      <span data-testid="tr-payout-blocked">{fmt(t('vendor.payouts.blocked'), { reason: t(payoutWhyKey(list.payoutBlockedBy)) })}</span>
      {list.payoutBlockedBy === 'payout_account_cooling_off'
        // A new or changed payout account waits out its safety period: nothing for the trainer to fix.
        ? <span className="mt-1 block font-normal" data-testid="tr-payout-cooling-off">{t('pv.coolingOffNote')}</span>
        : PARTNER_VERIFICATION
          ? <span className="mt-1 block font-normal">{t('pv.fixHere')} <Link className="underline" href="/trainer/verification/" data-testid="tr-payout-open-verification">{t('pv.open')}</Link></span>
          : <span className="mt-1 block font-normal">{t('tr.pay.fixInApp')}</span>}
    </Alert>
  ) : null;

  if (openId) return <Statement id={openId} onBack={() => open(null)} blocked={blocked} week={week} />;
  const rows = list?.statements ?? [];
  return (
    <div className="space-y-5" data-testid="tr-payouts">
      <PageHeader title={t('vendor.payouts.title')} description={t('tr.pay.description')} />
      {blocked}
      {list == null && !failed ? <div aria-busy="true"><SkeletonTable rows={4} columns={6} /></div>
        : failed ? <div data-testid="tr-failed"><ErrorState title={t('vendor.payouts.failed')} onRetry={load} retryLabel={t('common.tryAgain')} /></div>
        : rows.length === 0 ? <div data-testid="tr-payouts-empty"><EmptyState icon={<Wallet />} title={t('tr.pay.empty')} body={t('tr.pay.emptyHint')} /></div>
        : (
          <>
            <div className="hidden md:block">
              <Table aria-label={t('vendor.payouts.title')} data-testid="tr-payouts-table">
                <THead>
                  <Tr>
                    <Th>{t('vendor.payouts.week')}</Th>
                    <Th className="!text-right">{t('tr.pay.sessions')}</Th>
                    <Th className="!text-right">{t('tr.pay.price')}</Th>
                    <Th className="!text-right">{t('vendor.payouts.commission')}</Th>
                    <Th className="!text-right">{t('vendor.payouts.toPay')}</Th>
                    <Th>{t('vendor.products.colStatus')}</Th>
                  </Tr>
                </THead>
                <TBody>
                  {rows.map(r => (
                    <Tr key={r.id} data-testid={`tr-payout-row-${r.id}`}>
                      <Td><Button variant="link" className="h-auto min-h-11 px-0 font-medium" onClick={() => open(r.id)}>{week(r)}</Button></Td>
                      <Td className="text-right tabular-nums">{r.sessionCount ?? 0}</Td>
                      <Td className="whitespace-nowrap text-right tabular-nums">{money(r.listTzs ?? 0)}</Td>
                      <Td className="whitespace-nowrap text-right tabular-nums">{money(r.commissionTzs)}</Td>
                      <Td className="whitespace-nowrap text-right font-medium tabular-nums">{money(r.finalNetTzs)}</Td>
                      <Td>{status(r)}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
            <ul className="space-y-3 md:hidden" aria-label={t('vendor.payouts.title')}>
              {rows.map(r => (
                <li key={r.id}>
                  <Card className="p-0">
                    <button type="button" onClick={() => open(r.id)} className="block w-full space-y-1 p-4 text-left" data-testid={`tr-payout-card-${r.id}`}>
                      <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{week(r)}</span><span>{status(r)}</span></span>
                      <span className="block text-sm text-[var(--color-fg-tertiary)]">{t('vendor.payouts.toPay')}: <span className="font-semibold tabular-nums text-[var(--color-fg-primary)]">{money(r.finalNetTzs)}</span></span>
                      <span className="block text-xs text-[var(--color-fg-tertiary)]">{t('tr.pay.sessions')} {r.sessionCount ?? 0} · {t('vendor.payouts.commission')} {money(r.commissionTzs)}</span>
                    </button>
                  </Card>
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}

function Statement({ id, onBack, blocked, week }: { id: string; onBack: () => void; blocked: React.ReactNode; week: (s: TrainerStatement) => string }) {
  const { token, t, locale } = useApp();
  const [data, setData] = useState<{ statement: TrainerStatement; lines: TrainerStatementLine[] } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'notFound' | 'failed'>('loading');
  const load = useCallback(async () => {
    if (!token) return;
    setState('loading');
    try { setData(await trainerWork.statement(token, id)); setState('ready'); }
    catch (err) { setState(errorCode(err) === 'statement_not_found' ? 'notFound' : 'failed'); }
  }, [token, id]);
  useEffect(() => { void load(); }, [load]);

  const back = <Button variant="link" className="h-auto min-h-11 px-0 text-sm font-semibold" onClick={onBack} data-testid="tr-payout-back"><ArrowLeft aria-hidden="true" className="h-4 w-4" />{t('vendor.payouts.back')}</Button>;
  if (state === 'loading') return <div className="space-y-4" aria-busy="true">{back}<SkeletonTable rows={3} columns={5} /></div>;
  if (state === 'notFound') return <div className="space-y-4" data-testid="tr-payout-missing">{back}<ErrorState title={t('vendor.payouts.notFound')} /></div>;
  if (state === 'failed' || !data) return <div className="space-y-4">{back}<ErrorState title={t('vendor.payouts.failed')} onRetry={load} retryLabel={t('common.tryAgain')} /></div>;

  const s = data.statement;
  const why = (l: TrainerStatementLine) => t(l.basis === 'no_show' ? 'tr.pay.noShow' : l.basis === 'took_place' ? 'payouts.lines.tookPlace' : 'payouts.lines.completed');
  const figure = (label: string, value: number, testId?: string) => (
    <Card><CardContent><p className="text-xs text-[var(--color-fg-tertiary)]">{label}</p><p className="text-lg font-semibold tabular-nums" data-testid={testId}>{money(value)}</p></CardContent></Card>
  );
  return (
    <div className="space-y-5" data-testid="tr-payout-detail">
      {back}
      <PageHeader title={week(s)} actions={<Badge tone={TONE[s.status] ?? 'gray'}>{t(statusKey(s.status))}</Badge>} />
      {s.status !== 'paid' && blocked}
      {(s.onHold || s.holdReason) && <Alert tone="warning">{t('vendor.payouts.onHoldHint')}</Alert>}
      <div className="grid gap-4 sm:grid-cols-3">
        {figure(t('tr.pay.price'), s.listTzs ?? 0)}
        {figure(t('vendor.payouts.commission'), s.commissionTzs)}
        {figure(t('vendor.payouts.toPay'), s.finalNetTzs, 'tr-payout-net')}
      </div>
      {s.status === 'paid' && (
        <Card>
          <CardContent className="space-y-1 text-sm" data-testid="tr-payout-paid">
            <p>{fmt(t('vendor.payouts.paidOn'), { date: eatDay(s.paidAt, locale) })}</p>
            {s.paymentReference && <p>{t('vendor.payouts.reference')}: <span className="font-mono">{s.paymentReference}</span></p>}
            {s.paidTo && <p>{t('vendor.payouts.paidTo')}: {[payLabel(s.paidTo.provider ?? s.paidTo.method, t), s.paidTo.accountLast4 ? `····${s.paidTo.accountLast4}` : null].filter(Boolean).join(' ')}</p>}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><h2 className="font-semibold">{t('tr.pay.linesTitle')}</h2></CardHeader>
        <CardContent className="p-0">
          <Table aria-label={t('tr.pay.linesTitle')} wrapperClassName="rounded-none border-0" className="min-w-[640px]">
            <THead>
              <Tr>
                <Th>{t('payouts.lines.date')}</Th>
                <Th>{t('payouts.lines.member')}</Th>
                <Th>{t('payouts.lines.why')}</Th>
                <Th className="!text-right">{t('payouts.lines.price')}</Th>
                <Th className="!text-right">{t('vendor.payouts.commission')}</Th>
                <Th className="!text-right">{t('vendor.payouts.youReceive')}</Th>
              </Tr>
            </THead>
            <TBody>
              {data.lines.map(l => (
                <Tr key={l.id} data-testid={`tr-payout-line-${l.id}`}>
                  <Td className="whitespace-nowrap">{eatDay(l.date, locale)}{l.slot ? `, ${l.slot}` : ''}</Td>
                  <Td>{l.memberName || t('tr.pay.noName')}</Td>
                  <Td>{why(l)}</Td>
                  <Td className="whitespace-nowrap text-right tabular-nums">{money(l.listPriceTzs ?? 0)}</Td>
                  <Td className="whitespace-nowrap text-right tabular-nums">{money(l.commissionTzs)}</Td>
                  <Td className="whitespace-nowrap text-right font-medium tabular-nums">{money(l.payoutTzs)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
