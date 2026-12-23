'use client';
// Usage tab (account owner): allowances, packs, the authorised extra budget, rates and disputes, from the existing usage
// routes. Operational usage is never shown as chargeable; essential and security messages are never usage.
import { Alert, Badge, Card, CardContent, Table, TBody, Td, Th, THead, Tr } from '@/components/shared';
import { centreApi } from './types';
import { Load, SectionTitle, Small, day, named, tzs, usePcc } from './common';

export function UsageTab() {
  const { token, tp, has, locale } = usePcc();
  return (
    <div className="space-y-4" data-testid="pcc-usage">
      <Alert tone="info">{tp('pcc.use.essential')}</Alert>
      <Load load={() => centreApi.usage(token!)} deps={[token]} testId="pcc-usage-summary">
        {(u) => (
          <>
            <Card>
              <CardContent className="pt-5">
                <SectionTitle>{tp('pcc.use.title')}</SectionTitle>
                {u.meters.length === 0 ? <Small>{tp('pcc.use.none')}</Small> : (
                  <Table aria-label={tp('pcc.use.title')}>
                    <THead><Tr><Th>{tp('pcc.use.meter')}</Th><Th>{tp('pcc.use.included')}</Th><Th>{tp('pcc.use.used')}</Th><Th>{tp('pcc.use.left')}</Th><Th>{tp('pcc.bill.status')}</Th></Tr></THead>
                    <TBody>
                      {u.meters.map(m => {
                        const total = m.allowances.reduce((s, a) => s + (a.total ?? 0), 0);
                        const used = m.allowances.reduce((s, a) => s + (a.used ?? 0), 0);
                        const left = m.allowances.reduce((s, a) => s + (a.remaining != null && a.remaining >= 0 ? a.remaining : 0), 0);
                        return (
                          <Tr key={m.meter.id} data-testid={`pcc-meter-${m.meter.key}`}>
                            <Td>{named(m.meter, locale)}<br /><Small>{m.billable ? tp('pcc.use.billable') : tp('pcc.use.operational')}</Small></Td>
                            <Td>{m.unlimited ? (m.unlimitedBecause === 'operational_default_plan' ? tp('pcc.use.unlimitedFree') : tp('pcc.use.unlimited')) : total}</Td>
                            <Td>{used}</Td>
                            <Td>{m.unlimited ? '—' : left}</Td>
                            <Td>
                              {m.packs.length > 0 && <p>{tp('pcc.use.packs')}: {m.packs.map(p => tp('pcc.use.packLeft', { left: p.remaining })).join(', ')}</p>}
                              {m.overage && <p>{tp('pcc.use.budget')}: {tp('pcc.use.budgetLeft', { left: tzs(m.overage.remainingTzs, locale), cap: tzs(m.overage.capTzs, locale) })}</p>}
                              {m.billable && m.rate && <p>{tp('pcc.use.rate', { price: tzs(m.rate.unitPriceTzs, locale) })}</p>}
                            </Td>
                          </Tr>
                        );
                      })}
                    </TBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            {u.packs.length > 0 && (
              <Card><CardContent className="pt-5">
                <SectionTitle>{tp('pcc.use.packs')}</SectionTitle>
                <ul className="space-y-1 text-sm">{u.packs.map(p => <li key={p.id}>{tp('pcc.use.packLeft', { left: p.remainingQty })} · {tp('pcc.use.expires', { date: day(p.expiresAt, locale) })}</li>)}</ul>
              </CardContent></Card>
            )}
            {u.periods.length > 0 && (
              <Card><CardContent className="pt-5">
                <SectionTitle>{tp('pcc.use.periods')}</SectionTitle>
                <ul className="space-y-1 text-sm">{u.periods.map(p => <li key={p.id}>{p.month} · <Badge tone={p.status === 'open' ? 'info' : 'gray'}>{has(`pcc.use.period.${p.status}`) ? tp(`pcc.use.period.${p.status}`) : p.status}</Badge></li>)}</ul>
              </CardContent></Card>
            )}
            {u.disputes.length > 0 && (
              <Card><CardContent className="pt-5">
                <SectionTitle>{tp('pcc.use.disputes')}</SectionTitle>
                <ul className="space-y-1 text-sm">{u.disputes.map(d => <li key={d.id}>{d.reason} · {has(`pcc.use.dispute.${d.status}`) ? tp(`pcc.use.dispute.${d.status}`) : d.status}</li>)}</ul>
              </CardContent></Card>
            )}
            {u.alerts.length > 0 && (
              <Card><CardContent className="pt-5">
                <SectionTitle>{tp('pcc.use.alerts')}</SectionTitle>
                <ul className="space-y-1 text-sm">{u.alerts.map((a, i) => <li key={i}>{tp(`pcc.notice.${a.kind}`)} · {day(a.at, locale)}</li>)}</ul>
              </CardContent></Card>
            )}
          </>
        )}
      </Load>
    </div>
  );
}
