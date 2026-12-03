'use client';
// Commercial Management Centre → Revenue → Add-ons: the add-on catalogue (versions, what each grants, prices),
// the add-ons partners hold, and orders. EVERYTHING HERE IS TEST DATA. An add-on can only add to what a partner
// is entitled to, on any plan including the free default plan; nothing is restricted and nothing is metered.
// Publishing, pricing, granting and ending an add-on are sent for approval; a different person approves them
// under Financial approvals. Buying one creates an ordinary invoice, paid like any other.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { commercialApi, Cohort, Feature, PartnerRow, Plan } from '@/lib/partner-commercial';
import { addOnApi, AddOn, AddOnInstance, AddOnVersion, Available, Catalogue, Family, Grants } from '@/lib/partner-addons';
import { billingApi } from '@/lib/partner-billing';
import { Alert, Badge, Button, Field, Input, Select, Stat, Tabs, Textarea } from '@/components/shared';
import { Dialog, DialogFooter } from '@/components/dialog';
import { day, Loadable, tzs, Tc } from './common';
import { amountOf, FinanceDialog, muted, partnerCell, PickedPartner, ReasonDialog, State, Table, title, useRev, why } from './sections-revenue';
import { AddOnHistoryView, AddOnReportView, DependencyRow, FamiliesDialog, RuleRow, RulesEditor, SimulatorView } from './sections-addon-tools';

const KINDS = ['boolean_feature', 'additive_capacity', 'max_value', 'fixed_pack', 'time_limited', 'professional_service'] as const;
type Kind = typeof KINDS[number];
const MERGE: Record<Kind, string> = { boolean_feature: 'grant', additive_capacity: 'add', max_value: 'max', fixed_pack: 'add', time_limited: 'grant', professional_service: 'none' };
const ONE_TIME_ONLY: Kind[] = ['fixed_pack', 'time_limited', 'professional_service'];

/** What a version gives, in words: "Plan builder", "+10 Active clients", "up to 40 Active clients". */
function grantsText(g: Grants, merge: string, names: Map<string, string>, tc: Tc) {
  const parts = [
    ...Object.keys(g.features || {}).map(k => names.get(k) ?? k),
    ...Object.entries(g.limits || {}).map(([k, v]) => tc(merge === 'max' ? 'ado.grant.max' : 'ado.grant.add', { amount: v, name: names.get(k) ?? k })),
  ];
  return parts.length ? parts.join(', ') : tc('ado.grant.none');
}
const SECTIONS = ['catalogue', 'held', 'simulator', 'report', 'history'] as const;
type Section = typeof SECTIONS[number];
const familyName = (a: AddOn, families: Family[], tc: Tc) => families.find(f => f.key === a.familyKey)?.name ?? (tc(`ado.family.${a.family}`) === `ado.family.${a.family}` ? a.family : tc(`ado.family.${a.family}`));
const current = (a: AddOn): AddOnVersion | null => a.versions?.find(v => v.inForce) ?? a.versions?.[0] ?? null;

export function AddOnsView() {
  const { token, tc, locale, can } = useRev();
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | null | { kind: 'new' } | { kind: 'draft'; addOn: AddOn } | { kind: 'publish'; version: AddOnVersion; addOn: AddOn } | { kind: 'price'; version: AddOnVersion; addOn: AddOn }
    | { kind: 'retire'; version: AddOnVersion; addOn: AddOn } | { kind: 'order' } | { kind: 'grant' } | { kind: 'cancel'; instance: AddOnInstance } | { kind: 'end'; instance: AddOnInstance }
    | { kind: 'families' } | { kind: 'details'; addOn: AddOn } | { kind: 'quantity'; instance: AddOnInstance } | { kind: 'extend'; instance: AddOnInstance } | { kind: 'deliver'; instance: AddOnInstance }>(null);
  const [section, setSection] = useState<Section>('catalogue');
  const [filter, setFilter] = useState({ partnerType: '', addOnId: '', status: '', source: '' });
  const done = (message: string) => { setDialog(null); setError(null); setNotice(message); setTick(n => n + 1); };
  const act = async (work: () => Promise<unknown>, message: string) => { setError(null); setNotice(null); try { await work(); done(message); } catch (err) { setError(why(tc, err)); } };
  if (!token) return null;
  return (
    <div className="space-y-5">
      <Alert tone="info"><span data-testid="ado-note">{tc('ado.note')}</span></Alert>
      {notice && <Alert tone="success"><span data-testid="ado-notice">{notice}</span></Alert>}
      {error && <Alert tone="error"><span data-testid="ado-error">{error}</span></Alert>}
      <Loadable tc={tc} testId="ado" deps={[token, tick, JSON.stringify(filter)]} load={async () => ({
        overview: await addOnApi.overview(token), catalogue: await addOnApi.catalogue(token), held: await addOnApi.instances(token, { limit: '200', partnerType: filter.partnerType || undefined, addOnId: filter.addOnId || undefined, status: filter.status || undefined, source: filter.source || undefined }),
        orders: await addOnApi.orders(token, { limit: '100' }), features: (await commercialApi.features(token).catch(() => ({ features: [] as Feature[] }))).features,
        plans: (await commercialApi.plans(token).catch(() => ({ plans: [] as Plan[] }))).plans, cohorts: (await commercialApi.cohorts(token).catch(() => ({ cohorts: [] as Cohort[] }))).cohorts,
      })}>
        {({ overview, catalogue, held, orders, features, plans, cohorts }) => {
          const names = new Map(features.map(f => [f.key, f.nameEn]));
          return (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="ado-overview">
                <Stat label={tc('ado.ov.products')} value={<span data-testid="ado-ov-products">{overview.products}</span>} sub={tc('ado.ov.published', { count: overview.publishedVersions })} />
                <Stat label={tc('ado.ov.purchased')} value={<span data-testid="ado-ov-purchased">{overview.held.purchased}</span>} sub={tc('ado.ov.awaiting', { count: overview.held.awaitingPayment })} />
                <Stat label={tc('ado.ov.given')} value={overview.held.complimentary + overview.held.promotional} sub={tc('ado.ov.givenSub', { comp: overview.held.complimentary, promo: overview.held.promotional })} />
                <Stat label={tc('ado.ov.enforcement')} value={tc('rev.off')} sub={tc(overview.selfServiceOrdering ? 'ado.ov.selfServiceOn' : 'ado.ov.enforcementSub')} />
              </div>
              {(overview.servicesToDeliver > 0 || overview.redundantAddOns > 0 || overview.held.scheduled > 0) && (
                <p className={muted} data-testid="ado-ov-attention">{tc('ado.ov.attention', { deliver: overview.servicesToDeliver, redundant: overview.redundantAddOns, scheduled: overview.held.scheduled })}</p>
              )}
              <Tabs idBase="ado" label={tc('ado.sections')} value={section} onChange={v => setSection(v as Section)} items={SECTIONS.map(k => ({ key: k, label: tc(`ado.section.${k}`) }))} />

              {section === 'simulator' && <SimulatorView catalogue={catalogue} features={features} />}
              {section === 'report' && <AddOnReportView catalogue={catalogue} />}
              {section === 'history' && <AddOnHistoryView catalogue={catalogue} />}

              {section === 'catalogue' && <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3"><h3 className={title}>{tc('ado.catalogue')}</h3>
                  <span className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'families' })} data-testid="ado-families">{tc('ado.fam.title')}</Button>
                    {can.configure && <Button size="sm" onClick={() => setDialog({ kind: 'new' })} data-testid="ado-new"><Plus className="h-4 w-4" />{tc('ado.new')}</Button>}
                  </span>
                </div>
                <Table tc={tc} testId="ado-catalogue-table" empty={tc('ado.catalogueEmpty')} rows={catalogue.addOns} columns={[
                  { key: 'addon', cell: a => <><span className="font-medium">{a.name}</span><div className={muted}>{a.key} · {familyName(a, catalogue.families, tc)} · {a.partnerTypes.map(t => tc(`com.pt.${t}`)).join(', ')}</div></> },
                  { key: 'gives', cell: (a) => { const v = current(a); return v ? <>{grantsText(v.grants, v.mergeMethod, names, tc)}<div className={muted}>{tc(`ado.kind.${v.kind}`)} · {tc(`ado.model.${v.billingModel}`)}{v.durationDays ? ` · ${tc('ado.days', { days: v.durationDays })}` : ''}{v.maxQuantity > 1 ? ` · ${tc('ado.upTo', { max: v.maxQuantity })}` : ''}{v.billingAlignment === 'subscription' ? ` · ${tc('ado.aligned')}` : ''}</div>{(v.eligibility?.length || v.dependencies?.length) ? <div className={muted} data-testid={`ado-rules-count-${a.id}`}>{tc('ado.rulesCount', { rules: v.eligibility?.length ?? 0, deps: v.dependencies?.length ?? 0 })}</div> : null}</> : '—'; } },
                  { key: 'price', right: true, cell: (a) => { const p = current(a)?.prices?.filter(x => x.inForce) ?? []; return p.length ? p.map(x => <div key={x.id}>{tzs(x.priceTzs, locale)} <span className={muted}>{tc(`ado.period.${x.billingPeriod}`)}</span></div>) : <span className={muted}>{tc('ado.noPrice')}</span>; } },
                  { key: 'version', cell: (a) => { const v = current(a); return v ? <><State value={v.status} tc={tc} /><div className={muted}>v{v.version}{v.implementationStatus === 'planned' ? ` · ${tc('ado.planned')}` : ''}{a.heldBy ? ` · ${tc('ado.heldBy', { count: a.heldBy })}` : ''}</div>{v.deliverableNow === false && <div data-testid={`ado-undeliverable-${a.id}`}><Badge tone="warning">{tc(`ado.undeliverable.${v.problems?.[0]?.why ?? 'feature_not_built'}`)}</Badge></div>}</> : <span className={muted}>{tc('ado.noVersion')}</span>; } },
                  { key: '_a', right: true, cell: (a) => { const v = current(a); const draft = a.versions?.find(x => x.status === 'draft'); return can.configure && (
                    <span className="flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'details', addOn: a })} data-testid={`ado-details-${a.id}`}>{tc('ado.details')}</Button>
                      {!draft && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'draft', addOn: a })} data-testid={`ado-draft-${a.id}`}>{tc('ado.newVersion')}</Button>}
                      {draft && <Button size="sm" onClick={() => setDialog({ kind: 'publish', version: draft, addOn: a })} data-testid={`ado-publish-${a.id}`}>{tc('ado.publish')}</Button>}
                      {v?.status === 'approved' && ['recurring', 'one_time'].includes(v.billingModel) && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'price', version: v, addOn: a })} data-testid={`ado-price-${a.id}`}>{tc('ado.setPrice')}</Button>}
                      {v?.status === 'approved' && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'retire', version: v, addOn: a })}>{tc('ado.retire')}</Button>}
                    </span>
                  ); } },
                ]} />
              </section>}

              {section === 'held' && <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3"><h3 className={title}>{tc('ado.held')}</h3>
                  <span className="flex flex-wrap gap-2">
                    {can.configure && <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'grant' })} data-testid="ado-grant">{tc('ado.grant')}</Button>}
                    {can.operate && <Button size="sm" onClick={() => setDialog({ kind: 'order' })} data-testid="ado-order"><Plus className="h-4 w-4" />{tc('ado.order')}</Button>}
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="ado-held-filters">
                  <Field label={tc('rev.filter.partnerType')}><Select value={filter.partnerType} onChange={e => setFilter({ ...filter, partnerType: e.target.value })} data-testid="ado-filter-type"><option value="">{tc('rev.all')}</option>{(['gym', 'trainer', 'vendor'] as const).map(t => <option key={t} value={t}>{tc(`com.pt.${t}`)}</option>)}</Select></Field>
                  <Field label={tc('rev.col.addon')}><Select value={filter.addOnId} onChange={e => setFilter({ ...filter, addOnId: e.target.value })} data-testid="ado-filter-addon"><option value="">{tc('rev.all')}</option>{catalogue.addOns.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
                  <Field label={tc('rev.col.status')}><Select value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })} data-testid="ado-filter-status"><option value="">{tc('rev.all')}</option>{['scheduled', 'payment_pending', 'active', 'grace', 'expired', 'cancelled'].map(x => <option key={x} value={x}>{tc(`rev.state.${x}`)}</option>)}</Select></Field>
                  <Field label={tc('ado.f.source')}><Select value={filter.source} onChange={e => setFilter({ ...filter, source: e.target.value })} data-testid="ado-filter-source"><option value="">{tc('rev.all')}</option>{['purchase', 'complimentary', 'promotional'].map(x => <option key={x} value={x}>{tc(`ado.source.${x}`)}</option>)}</Select></Field>
                </div>
                <Table tc={tc} testId="ado-held-table" empty={tc('ado.heldEmpty')} rows={held.rows} columns={[
                  { key: 'partner', cell: r => partnerCell(r.partner, tc) },
                  { key: 'addon', cell: r => <>{r.addOn?.name ?? r.addOnId}{r.quantity > 1 ? ` × ${r.quantity}` : ''}<div className={muted}>{tc(`ado.source.${r.source}`)}{r.aligned ? ` · ${tc('ado.aligned')}` : ''}{r.pendingQuantity ? ` · ${tc('ado.pendingQuantity', { quantity: r.pendingQuantity })}` : ''}</div></> },
                  { key: 'period', cell: r => (r.status === 'scheduled' ? <span data-testid={`ado-starts-${r.id}`}>{tc('ado.startsAt', { date: day(r.startsAt, locale) })}</span> : r.currentPeriodStart ? <>{day(r.currentPeriodStart, locale)} – {r.currentPeriodEnd ? day(r.currentPeriodEnd, locale) : tc('ado.noEnd')}{r.cancelAtPeriodEnd && <div className={muted}>{tc('rev.subs.endsAtPeriodEnd')}</div>}</> : '—') },
                  { key: 'status', cell: r => <><State value={r.status} tc={tc} />{r.endReason && <div className={muted}>{tc(`ado.end.${r.endReason}`) === `ado.end.${r.endReason}` ? r.endReason : tc(`ado.end.${r.endReason}`)}</div>}{r.redundantSince && <div data-testid={`ado-redundant-${r.id}`}><Badge tone="warning">{tc(r.renewalStopped ? 'ado.redundantStopped' : 'ado.redundant')}</Badge></div>}{r.fulfilmentStatus !== 'not_required' && <div className={muted} data-testid={`ado-fulfilment-${r.id}`}>{tc(`ado.fulfilment.${r.fulfilmentStatus}`)}</div>}</> },
                  { key: '_a', right: true, cell: r => (
                    <span className="flex flex-wrap justify-end gap-1">
                      {can.operate && r.status === 'active' && r.source === 'purchase' && r.addOn?.billingModel === 'recurring' && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'quantity', instance: r })} data-testid={`ado-quantity-${r.id}`}>{tc('ado.changeQuantity')}</Button>}
                      {can.operate && r.status === 'active' && r.source === 'purchase' && r.addOn?.billingModel === 'recurring' && !r.aligned && !r.cancelAtPeriodEnd && !r.renewalStopped && <Button size="sm" variant="ghost" onClick={() => void act(() => addOnApi.renew(token, r.id), tc('ado.renewed'))} data-testid={`ado-renew-${r.id}`}>{tc('ado.renewNow')}</Button>}
                      {can.operate && r.fulfilmentStatus !== 'not_required' && r.fulfilmentStatus !== 'delivered' && r.status === 'active' && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'deliver', instance: r })} data-testid={`ado-deliver-${r.id}`}>{tc('ado.markDelivered')}</Button>}
                      {can.configure && (r.status === 'active' || r.status === 'grace') && r.currentPeriodEnd && !(r.source === 'purchase' && r.addOn?.billingModel === 'recurring') && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'extend', instance: r })} data-testid={`ado-extend-${r.id}`}>{tc('ado.extend')}</Button>}
                      {can.operate && (r.status === 'payment_pending' || r.status === 'scheduled' || (r.status === 'active' && r.currentPeriodEnd && !r.cancelAtPeriodEnd && r.source === 'purchase')) && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'cancel', instance: r })} data-testid={`ado-cancel-${r.id}`}>{tc('rev.subs.cancel')}</Button>}
                      {can.operate && r.cancelAtPeriodEnd && r.status === 'active' && <Button size="sm" variant="ghost" onClick={() => void act(() => addOnApi.resume(token, r.id), tc('rev.subs.resumed'))}>{tc('rev.subs.resume')}</Button>}
                      {can.adjust && (r.status === 'active' || r.status === 'grace') && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'end', instance: r })} data-testid={`ado-end-${r.id}`}>{tc('ado.endNow')}</Button>}
                    </span>
                  ) },
                ]} />
              </section>}

              {section === 'held' && <section className="space-y-2"><h3 className={title}>{tc('ado.orders')}</h3>
                <Table tc={tc} testId="ado-orders-table" empty={tc('ado.ordersEmpty')} rows={orders.rows} columns={[
                  { key: 'partner', cell: r => partnerCell(r.partner, tc) }, { key: 'addon', cell: r => <>{r.addOn?.name ?? ''}{r.quantity > 1 ? ` × ${r.quantity}` : ''}</> },
                  { key: 'price', right: true, cell: r => <>{tzs(r.unitPriceTzs * r.quantity, locale)}<div className={muted}>{tc(`ado.period.${r.billingPeriod}`)}</div></> },
                  { key: 'status', cell: r => <><State value={r.status === 'fulfilled' ? 'done' : r.status} tc={tc} /><div className={muted}>{tc(`rev.pay.by.${r.orderedRole}`)}</div></> }, { key: 'date', cell: r => day(r.createdAt, locale) },
                ]} />
              </section>}

              {dialog?.kind === 'families' && <FamiliesDialog families={catalogue.families} onClose={() => setDialog(null)} onChanged={() => setTick(n => n + 1)} />}
              {dialog?.kind === 'details' && <DetailsDialog addOn={dialog.addOn} families={catalogue.families} onClose={() => setDialog(null)} onDone={() => done(tc('ado.detailsSaved'))} />}
              {dialog?.kind === 'quantity' && <QuantityDialog instance={dialog.instance} onClose={() => setDialog(null)} onDone={() => done(tc('ado.quantityBooked'))} />}
              {dialog?.kind === 'extend' && <ExtendDialog instance={dialog.instance} onClose={() => setDialog(null)} onSent={() => done(tc('rev.sent'))} />}
              {dialog?.kind === 'deliver' && <ReasonDialog title={tc('ado.markDelivered')} onClose={() => setDialog(null)} onSubmit={async (note) => { await addOnApi.fulfilment(token, dialog.instance.id, 'delivered', note); done(tc('ado.delivered')); }} />}
              {dialog?.kind === 'new' && <NewAddOnDialog families={catalogue.families} onClose={() => setDialog(null)} onDone={() => done(tc('ado.created'))} />}
              {dialog?.kind === 'draft' && <DraftDialog addOn={dialog.addOn} features={features} catalogue={catalogue} plans={plans} cohorts={cohorts} onClose={() => setDialog(null)} onDone={(planned) => done(tc(planned ? 'ado.draftedPlanned' : 'ado.drafted'))} />}
              {dialog?.kind === 'publish' && <FinanceDialog title={tc('rev.kind.addon_version_publish')} kind="addon_version_publish" note={tc('ado.publishNote', { name: dialog.addOn.name, version: dialog.version.version })} payload={() => ({ versionId: dialog.version.id })} onClose={() => setDialog(null)} onSent={() => done(tc('rev.sent'))} />}
              {dialog?.kind === 'retire' && <FinanceDialog title={tc('rev.kind.addon_version_retire')} kind="addon_version_retire" note={tc('ado.retireNote')} payload={() => ({ versionId: dialog.version.id })} onClose={() => setDialog(null)} onSent={() => done(tc('rev.sent'))} />}
              {dialog?.kind === 'price' && <PriceDialog version={dialog.version} onClose={() => setDialog(null)} onSent={() => done(tc('rev.sent'))} />}
              {dialog?.kind === 'order' && <OrderDialog mode="order" onClose={() => setDialog(null)} onDone={done} />}
              {dialog?.kind === 'grant' && <OrderDialog mode="grant" onClose={() => setDialog(null)} onDone={done} />}
              {dialog?.kind === 'cancel' && <ReasonDialog title={tc('rev.subs.cancel')} onClose={() => setDialog(null)} onSubmit={async (reason) => { await addOnApi.cancel(token, dialog.instance.id, reason); done(tc('ado.cancelled')); }} />}
              {dialog?.kind === 'end' && <FinanceDialog title={tc('rev.kind.addon_end')} kind="addon_end" note={tc('ado.endNote')} payload={() => ({ instanceId: dialog.instance.id })} onClose={() => setDialog(null)} onSent={() => done(tc('rev.sent'))} />}
            </div>
          );
        }}
      </Loadable>
    </div>
  );
}

function NewAddOnDialog({ families, onClose, onDone }: { families: Family[]; onClose: () => void; onDone: () => void }) {
  const { token, tc } = useRev();
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [family, setFamily] = useState('');
  const [type, setType] = useState('trainer');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await addOnApi.create(token!, { key: key.trim(), name: name.trim(), ...(family ? { familyKey: family } : {}), partnerTypes: [type], description: description.trim() || undefined }); onDone(); } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc('ado.new')} size="lg" testId="ado-new-dialog">
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="ado-new-error">{error}</span></Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('ado.newNote')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('ado.f.name')} required><Input value={name} maxLength={120} onChange={e => setName(e.target.value)} data-testid="ado-new-name" /></Field>
          <Field label={tc('ado.f.key')} hint={tc('ado.f.keyHint')} required><Input value={key} maxLength={80} onChange={e => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))} data-testid="ado-new-key" /></Field>
          <Field label={tc('ado.f.family')} hint={families.length ? undefined : tc('ado.fam.empty')}><Select value={family} onChange={e => setFamily(e.target.value)} data-testid="ado-new-family"><option value="">{tc('ado.fam.noFamily')}</option>{families.filter(f => f.status === 'active').map(f => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field>
          <Field label={tc('rev.filter.partnerType')} required><Select value={type} onChange={e => setType(e.target.value)} data-testid="ado-new-type">{(['gym', 'trainer', 'vendor'] as const).map(t => <option key={t} value={t}>{tc(`com.pt.${t}`)}</option>)}</Select></Field>
        </div>
        <Field label={tc('rev.col.description')}><Textarea rows={2} maxLength={500} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={key.trim().length < 2 || !name.trim()} data-testid="ado-new-save">{tc('ado.create')}</Button></DialogFooter>
      </form>
    </Dialog>
  );
}

/** A draft version: what it gives (one or several capabilities), how it is billed, who may hold it. A draft sells nothing. */
function DraftDialog({ addOn, features, catalogue, plans, cohorts, onClose, onDone }: { addOn: AddOn; features: Feature[]; catalogue: Catalogue; plans: Plan[]; cohorts: Cohort[]; onClose: () => void; onDone: (planned: boolean) => void }) {
  const { token, tc } = useRev();
  const [kind, setKind] = useState<Kind>('additive_capacity');
  const [grants, setGrants] = useState<{ feature: string; amount: string }[]>([{ feature: '', amount: '10' }]);
  const [model, setModel] = useState('recurring');
  const [period, setPeriod] = useState('monthly');
  const [alignment, setAlignment] = useState<'independent' | 'subscription'>('independent');
  const [firstPeriod, setFirstPeriod] = useState<'future_activation' | 'initial_price'>('future_activation');
  const [days, setDays] = useState('30');
  const [maxQuantity, setMaxQuantity] = useState('1');
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [dependencies, setDependencies] = useState<DependencyRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const service = kind === 'professional_service';
  const wantsFeature = kind === 'boolean_feature' || kind === 'time_limited';
  const choices = features.filter(f => f.status === 'active' && addOn.partnerTypes.every(t => f.partnerTypes.includes(t)) && f.entitlementType === (wantsFeature ? 'boolean' : 'limit'));
  const models = ONE_TIME_ONLY.includes(kind) ? ['one_time', 'complimentary', 'promotional'] : ['recurring', 'one_time', 'complimentary', 'promotional'];
  const usedModel = models.includes(model) ? model : models[0];
  const needsDays = kind === 'fixed_pack' || kind === 'time_limited';
  const multi = MERGE[kind] === 'add' || service;
  const picked = grants.filter(g => g.feature);
  const rulesOk = rules.every(r => (r.kind === 'min_plan_rank' || r.kind === 'max_plan_rank' ? r.value !== '' : Boolean(r.refId))) && dependencies.every(d => Boolean(d.otherAddOnId));
  const valid = (service || (picked.length > 0 && new Set(picked.map(g => g.feature)).size === picked.length && (wantsFeature || picked.every(g => amountOf(g.amount) >= 1)))) && (!needsDays || amountOf(days) >= 1) && rulesOk;
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    const body = service ? {} : wantsFeature ? { features: Object.fromEntries(picked.map(g => [g.feature, true])) } : { limits: Object.fromEntries(picked.map(g => [g.feature, amountOf(g.amount)])) };
    try {
      const out = await addOnApi.draft(token!, addOn.id, {
        kind, grants: body, mergeMethod: MERGE[kind], billingModel: usedModel,
        ...(usedModel === 'recurring' ? { billingPeriod: period, billingAlignment: alignment, ...(alignment === 'subscription' ? { firstPeriodPolicy: firstPeriod } : {}) } : {}),
        ...(needsDays ? { durationDays: amountOf(days) } : {}), ...(multi ? { maxQuantity: Math.max(1, amountOf(maxQuantity)) } : {}),
        eligibility: rules.map(r => ({ kind: r.kind, effect: r.effect, ...(r.kind === 'min_plan_rank' || r.kind === 'max_plan_rank' ? { value: amountOf(r.value) } : { refId: r.refId }) })),
        dependencies,
      });
      onDone(out.plannedFeatures.length > 0);
    } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  const patch = (i: number, p: Partial<{ feature: string; amount: string }>) => setGrants(grants.map((g, n) => (n === i ? { ...g, ...p } : g)));
  return (
    <Dialog open onClose={onClose} title={tc('ado.newVersionFor', { name: addOn.name })} size="lg" testId="ado-draft-dialog">
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="ado-draft-error">{error}</span></Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('ado.draftNote')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('ado.f.kind')} hint={tc(`ado.kindHint.${kind}`)} required><Select value={kind} onChange={e => { setKind(e.target.value as Kind); setGrants([{ feature: '', amount: '10' }]); }} data-testid="ado-draft-kind">{KINDS.map(k => <option key={k} value={k}>{tc(`ado.kind.${k}`)}</option>)}</Select></Field>
          <Field label={tc('ado.f.model')} required><Select value={usedModel} onChange={e => setModel(e.target.value)} data-testid="ado-draft-model">{models.map(m => <option key={m} value={m}>{tc(`ado.model.${m}`)}</option>)}</Select></Field>
        </div>
        {!service && (
          <div className="space-y-2" data-testid="ado-draft-grants">
            <div className="flex items-center justify-between gap-3"><h4 className="text-sm font-semibold">{tc('ado.f.grants')}</h4><Button type="button" size="sm" variant="ghost" disabled={grants.length >= choices.length} onClick={() => setGrants([...grants, { feature: '', amount: '10' }])} data-testid="ado-draft-grant-add"><Plus className="h-4 w-4" />{tc('ado.f.addGrant')}</Button></div>
            {choices.length === 0 && <p className={muted}>{tc('ado.f.noFeature')}</p>}
            {grants.map((g, i) => {
              const f = features.find(x => x.key === g.feature);
              return (
                <div key={i} className={`grid gap-2 sm:items-end ${wantsFeature ? 'sm:grid-cols-[1fr_auto]' : 'sm:grid-cols-[2fr_1fr_auto]'}`}>
                  <Field label={tc('ado.f.feature')} hint={f && f.availability !== 'implemented' ? tc('ado.f.notBuiltHint') : undefined} required>
                    <Select value={g.feature} onChange={e => patch(i, { feature: e.target.value })} data-testid={i === 0 ? 'ado-draft-feature' : `ado-draft-feature-${i}`}><option value="">{tc('rev.choose')}</option>{choices.filter(c => c.key === g.feature || !grants.some(x => x.feature === c.key)).map(c => <option key={c.key} value={c.key}>{c.nameEn}{c.availability !== 'implemented' ? ` (${tc(c.availability === 'partial' ? 'ado.partial' : 'ado.planned')})` : ''}</option>)}</Select>
                  </Field>
                  {!wantsFeature && <Field label={tc(kind === 'max_value' ? 'ado.f.raiseTo' : 'ado.f.amount')} required><Input inputMode="numeric" value={g.amount} onChange={e => patch(i, { amount: e.target.value.replace(/\D/g, '') })} data-testid={i === 0 ? 'ado-draft-amount' : `ado-draft-amount-${i}`} /></Field>}
                  <Button type="button" size="sm" variant="ghost" disabled={grants.length === 1} onClick={() => setGrants(grants.filter((_, n) => n !== i))}>{tc('ado.rules.remove')}</Button>
                </div>
              );
            })}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {usedModel === 'recurring' && <Field label={tc('rev.subs.period')} required><Select value={period} onChange={e => setPeriod(e.target.value)} data-testid="ado-draft-period">{['monthly', 'quarterly', 'annual'].map(p => <option key={p} value={p}>{tc(`rev.period.${p}`)}</option>)}</Select></Field>}
          {usedModel === 'recurring' && <Field label={tc('ado.f.alignment')} hint={tc(`ado.alignmentHint.${alignment}`)} required><Select value={alignment} onChange={e => setAlignment(e.target.value as 'independent' | 'subscription')} data-testid="ado-draft-alignment"><option value="independent">{tc('ado.alignment.independent')}</option><option value="subscription">{tc('ado.alignment.subscription')}</option></Select></Field>}
          {usedModel === 'recurring' && alignment === 'subscription' && <Field label={tc('ado.f.firstPeriod')} hint={tc(`ado.firstPeriodHint.${firstPeriod}`)} required><Select value={firstPeriod} onChange={e => setFirstPeriod(e.target.value as 'future_activation' | 'initial_price')} data-testid="ado-draft-first-period"><option value="future_activation">{tc('ado.firstPeriod.future_activation')}</option><option value="initial_price">{tc('ado.firstPeriod.initial_price')}</option></Select></Field>}
          {needsDays && <Field label={tc('ado.f.days')} required><Input inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} data-testid="ado-draft-days" /></Field>}
          {multi && <Field label={tc('ado.f.maxQuantity')} hint={tc('ado.f.maxQuantityHint')}><Input inputMode="numeric" value={maxQuantity} onChange={e => setMaxQuantity(e.target.value.replace(/\D/g, ''))} data-testid="ado-draft-max" /></Field>}
        </div>
        <RulesEditor addOn={addOn} catalogue={catalogue} features={features} plans={plans} cohorts={cohorts} rules={rules} setRules={setRules} dependencies={dependencies} setDependencies={setDependencies} />
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={!valid} data-testid="ado-draft-save">{tc('ado.saveDraft')}</Button></DialogFooter>
      </form>
    </Dialog>
  );
}

/** Name, description and family of a product. Its key, partner types and versions do not change here. */
function DetailsDialog({ addOn, families, onClose, onDone }: { addOn: AddOn; families: Family[]; onClose: () => void; onDone: () => void }) {
  const { token, tc, can } = useRev();
  const [name, setName] = useState(addOn.name);
  const [description, setDescription] = useState(addOn.description ?? '');
  const [family, setFamily] = useState(addOn.familyKey ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await addOnApi.update(token!, addOn.id, { name: name.trim(), description: description.trim() || null, familyKey: family || null }); onDone(); } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  const v = current(addOn);
  return (
    <Dialog open onClose={onClose} title={addOn.name} size="lg" testId="ado-details-dialog">
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tc('ado.f.name')} required><Input value={name} maxLength={120} disabled={!can.configure} onChange={e => setName(e.target.value)} data-testid="ado-details-name" /></Field>
          <Field label={tc('ado.f.family')}><Select value={family} disabled={!can.configure} onChange={e => setFamily(e.target.value)} data-testid="ado-details-family"><option value="">{tc('ado.fam.noFamily')}</option>{families.filter(f => f.status === 'active' || f.key === addOn.familyKey).map(f => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field>
        </div>
        <Field label={tc('rev.col.description')}><Textarea rows={2} maxLength={500} value={description} disabled={!can.configure} onChange={e => setDescription(e.target.value)} /></Field>
        {v && (
          <div className="space-y-1 text-sm" data-testid="ado-details-version">
            <p className="font-medium">{tc('ado.detailsVersion', { version: v.version })}</p>
            <p className={muted}>{tc(`ado.alignment.${v.billingAlignment ?? 'independent'}`)}{v.billingAlignment === 'subscription' ? ` · ${tc(`ado.firstPeriod.${v.firstPeriodPolicy ?? 'future_activation'}`)}` : ''}</p>
            {(v.eligibility ?? []).map((r, i) => <p key={`e${i}`} className={muted} data-testid={`ado-details-rule-${i}`}>{tc(`ado.rules.${r.effect}`)}: {tc(`ado.rules.k.${r.kind}`)} {r.value ?? r.refId ?? ''}</p>)}
            {(v.dependencies ?? []).map((d, i) => <p key={`d${i}`} className={muted}>{tc(`ado.rules.${d.kind}`)}: {d.otherAddOnId}</p>)}
            {(v.problems ?? []).map((x, i) => <p key={`p${i}`} className={muted}>{tc(`ado.undeliverable.${x.why}`)}: {x.key}</p>)}
            {(v.caps ?? []).map((c, i) => <p key={`c${i}`} className={muted}>{tc('ado.capOf', { key: c.key, cap: c.cap })}</p>)}
          </div>
        )}
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.close')}</Button>{can.configure && <Button type="submit" loading={busy} disabled={!name.trim()} data-testid="ado-details-save">{tc('com.save')}</Button>}</DialogFooter>
      </form>
    </Dialog>
  );
}

/** A lower quantity from the next renewal. More capacity is a new order. */
function QuantityDialog({ instance, onClose, onDone }: { instance: AddOnInstance; onClose: () => void; onDone: () => void }) {
  const { token, tc } = useRev();
  const [quantity, setQuantity] = useState(String(instance.pendingQuantity ?? Math.max(1, instance.quantity - 1)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (q: number | null) => { setBusy(true); setError(null); try { await addOnApi.quantity(token!, instance.id, q); onDone(); } catch (err) { setError(why(tc, err)); setBusy(false); } };
  return (
    <Dialog open onClose={onClose} title={tc('ado.changeQuantity')} testId="ado-quantity-dialog">
      <form onSubmit={(e) => { e.preventDefault(); void send(amountOf(quantity)); }} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="ado-quantity-error">{error}</span></Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tc('ado.quantityNote', { quantity: instance.quantity })}</p>
        <Field label={tc('ado.f.newQuantity')} required><Input inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value.replace(/\D/g, ''))} data-testid="ado-quantity-value" /></Field>
        <DialogFooter>
          {instance.pendingQuantity !== null && <Button type="button" variant="ghost" disabled={busy} onClick={() => void send(null)}>{tc('ado.quantityClear')}</Button>}
          <Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button>
          <Button type="submit" loading={busy} disabled={amountOf(quantity) < 1} data-testid="ado-quantity-save">{tc('com.save')}</Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/** More days on an add-on that has an end date. A second person approves it. */
function ExtendDialog({ instance, onClose, onSent }: { instance: AddOnInstance; onClose: () => void; onSent: () => void }) {
  const { tc } = useRev();
  const [days, setDays] = useState('7');
  return (
    <FinanceDialog title={tc('rev.kind.addon_extend')} kind="addon_extend" valid={amountOf(days) >= 1 && amountOf(days) <= 366} note={tc('ado.extendNote')} payload={() => ({ instanceId: instance.id, days: amountOf(days) })} onClose={onClose} onSent={onSent}>
      <Field label={tc('ado.f.extendDays')} required><Input inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} data-testid="ado-extend-days" /></Field>
    </FinanceDialog>
  );
}

function PriceDialog({ version, onClose, onSent }: { version: AddOnVersion; onClose: () => void; onSent: () => void }) {
  const { tc } = useRev();
  const recurring = version.billingModel === 'recurring';
  const [period, setPeriod] = useState(recurring ? version.billingPeriod ?? 'monthly' : 'one_time');
  const [price, setPrice] = useState('');
  return (
    <FinanceDialog title={tc('rev.kind.addon_price_set')} kind="addon_price_set" valid={/^\d+$/.test(price)} note={tc('rev.config.note')} payload={() => ({ addOnVersionId: version.id, billingPeriod: period, priceTzs: amountOf(price) })} onClose={onClose} onSent={onSent}>
      <div className="grid gap-4 sm:grid-cols-2">
        {recurring && <Field label={tc('rev.subs.period')} required><Select value={period} onChange={e => setPeriod(e.target.value)} data-testid="ado-price-period">{['monthly', 'quarterly', 'annual'].map(p => <option key={p} value={p}>{tc(`rev.period.${p}`)}</option>)}{version.firstPeriodPolicy === 'initial_price' && <option value="initial_period">{tc('ado.period.initial_period')}</option>}</Select></Field>}
        <Field label={tc('rev.amount')} hint={tc('ado.f.priceHint')} required><Input inputMode="numeric" value={price} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))} data-testid="ado-price-amount" /></Field>
      </div>
    </FinanceDialog>
  );
}

/** Order an add-on for a partner (an invoice follows), or ask for one to be given free of charge (a second person approves). */
function OrderDialog({ mode, onClose, onDone }: { mode: 'order' | 'grant'; onClose: () => void; onDone: (message: string) => void }) {
  const { token, tc, locale } = useRev();
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [available, setAvailable] = useState<Available | null>(null);
  const [versionId, setVersionId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [source, setSource] = useState('complimentary');
  const [ends, setEnds] = useState('');
  const [starts, setStarts] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (p: PartnerRow) => {
    setPartner(p); setVersionId(''); setError(null);
    try { setAvailable(await addOnApi.available(token!, p.subjectType, p.subjectId)); } catch (err) { setError(why(tc, err)); }
  };
  const options = (available?.addOns ?? []).filter(a => (mode === 'order' ? a.forSale : true));
  const chosen = options.find(a => a.version.id === versionId) ?? null;
  const price = chosen?.prices[0] ?? null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partner || !chosen) return;
    setBusy(true); setError(null);
    try {
      const subject = { subjectType: partner.subjectType, subjectId: partner.subjectId };
      if (mode === 'order') {
        const out = await addOnApi.order(token!, { ...subject, addOnVersionId: versionId, quantity: Math.max(1, amountOf(quantity)), ...(starts ? { startsAt: new Date(`${starts}T09:00:00+03:00`).toISOString() } : {}) });
        onDone(out.firstPeriod === 'starts_at_next_renewal' ? tc('ado.orderedScheduled', { date: day(out.startsAt ?? null, locale) }) : out.invoice ? tc(out.joinedExistingDraft ? 'ado.orderedJoined' : 'ado.ordered', { total: tzs(out.invoice.totalTzs, locale) }) : tc(out.held ? 'rev.subs.held' : 'ado.orderedFree'));
      } else {
        await billingApi.createRequest(token!, { kind: 'addon_grant', reason: reason.trim(), payload: { ...subject, addOnVersionId: versionId, source, quantity: Math.max(1, amountOf(quantity)), ...(ends ? { endsAt: new Date(`${ends}T23:59:59+03:00`).toISOString() } : {}) } });
        onDone(tc('rev.sent'));
      }
    } catch (err) { setError(why(tc, err)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tc(mode === 'order' ? 'ado.order' : 'ado.grant')} size="lg" testId={`ado-${mode}-dialog`}>
      <form onSubmit={send} className="space-y-4">
        {error && <Alert tone="error"><span data-testid="ado-order-error">{error}</span></Alert>}
        <p className="text-sm text-[var(--color-fg-tertiary)]">{tc(mode === 'order' ? 'ado.orderNote' : 'ado.grantNote')}</p>
        <PickedPartner partner={partner} onPick={p => void pick(p)} onClear={() => { setPartner(null); setAvailable(null); }} tc={tc} />
        {partner && available && (
          <>
            <p className="text-sm" data-testid="ado-order-plan">{tc(available.onPlan?.isDefault ? 'ado.onFreePlan' : 'ado.onPlan', { plan: available.onPlan?.key ?? '' })}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tc('rev.col.addon')} hint={options.length ? undefined : tc('ado.noneAvailable')} required>
                <Select value={versionId} onChange={e => setVersionId(e.target.value)} data-testid="ado-order-addon"><option value="">{tc('rev.choose')}</option>{options.map(a => <option key={a.version.id} value={a.version.id} disabled={!a.eligible}>{a.addOn.name}{a.eligible ? '' : ` (${tc(`ado.why.${a.reason}`) === `ado.why.${a.reason}` ? a.reason : tc(`ado.why.${a.reason}`)})`}</option>)}</Select>
              </Field>
              <Field label={tc('ado.f.quantity')} hint={chosen ? tc('ado.f.quantityHint', { min: chosen.version.minQuantity, max: chosen.version.maxQuantity }) : undefined} required><Input inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value.replace(/\D/g, ''))} data-testid="ado-order-quantity" /></Field>
              {mode === 'order' && chosen && chosen.version.billingAlignment !== 'subscription' && <Field label={tc('ado.f.starts')} hint={tc('ado.f.startsHint')}><Input type="date" value={starts} onChange={e => setStarts(e.target.value)} data-testid="ado-order-starts" /></Field>}
              {mode === 'grant' && <Field label={tc('ado.f.source')} required><Select value={source} onChange={e => setSource(e.target.value)} data-testid="ado-grant-source"><option value="complimentary">{tc('ado.source.complimentary')}</option><option value="promotional">{tc('ado.source.promotional')}</option></Select></Field>}
              {mode === 'grant' && <Field label={tc('ado.f.ends')} hint={tc('ado.f.endsHint')} required={source === 'promotional'}><Input type="date" value={ends} onChange={e => setEnds(e.target.value)} data-testid="ado-grant-ends" /></Field>}
            </div>
            {mode === 'order' && chosen?.version.billingAlignment === 'subscription' && <p className={muted} data-testid="ado-order-aligned">{tc(`ado.firstPeriodHint.${chosen.version.firstPeriodPolicy ?? 'future_activation'}`)}</p>}
            {mode === 'order' && chosen && price && <p className="text-sm" data-testid="ado-order-price">{tc('ado.orderPrice', { price: tzs(price.priceTzs * Math.max(1, amountOf(quantity)), locale), period: tc(`ado.period.${price.billingPeriod}`) })}</p>}
            {mode === 'grant' && <Field label={tc('com.reason')} hint={tc('rev.reasonHint')} required><Textarea rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} data-testid="ado-grant-reason" /></Field>}
          </>
        )}
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose}>{tc('com.cancel')}</Button><Button type="submit" loading={busy} disabled={!chosen || amountOf(quantity) < 1 || (mode === 'grant' && (reason.trim().length < 5 || (source === 'promotional' && !ends)))} data-testid="ado-order-save">{tc(mode === 'order' ? 'ado.orderSave' : 'com.send')}</Button></DialogFooter>
      </form>
    </Dialog>
  );
}
