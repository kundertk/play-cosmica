import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import techData from '../../../../Data/tech.csv?raw';
import { TurnControls } from './TurnControls';
import { productionLabel, productionOrderDetails } from './productionLabel';
import { formatResource } from './formatResource';
import { TradeCancelButton } from './TradeCancelButton';

const technologyNames = new Map(techData.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map((line) => {
  const [id, name] = line.split('|');
  return [id!, name!] as const;
}));

export function OrdersPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const { data, error, reload } = useAsync(async () => {
    const [galaxy, research, production, units, market, diplomacy] = await Promise.all(demo
      ? [api.demoMap(), api.demoResearch(), api.demoProduction(), api.demoUnits(), api.demoMarket(), api.demoDiplomacy()] as const
      : [api.galaxyMap(id), api.research(id), api.production(id), api.galaxyUnits(id), api.market(id), api.diplomacy(id)] as const);
    return { galaxy, research, production, units, market, diplomacy };
  }, [demo, id]);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  async function cancel(action: () => Promise<unknown>) {
    setBusy(true); setProblem(''); setNotice('');
    try { await action(); await reload(); setNotice('Order cancelled.'); }
    catch (err) { setProblem(errorText(err)); } finally { setBusy(false); }
  }
  const systemName = (systemId: string) => data?.galaxy.systems.find((system) => system.id === systemId)?.name ?? systemId;
  const research = data?.research.technologies.filter((technology) => technology.ordered_points > 0) ?? [];
  const industry = data?.galaxy.systems.flatMap((system) => Object.entries(system.pending_industry ?? {}).map(([industryId, amount]) => ({ system, industryId, amount }))) ?? [];
  const industryChanges = data?.galaxy.systems.flatMap((system) => (system.pending_industry_changes ?? []).map((change) => ({ system, change }))) ?? [];
  const moving = data?.units.filter((unit) => unit.from_system !== unit.to_system) ?? [];
  const transfers = data?.diplomacy.empires.filter((empire) => empire.credits_pending > 0) ?? [];
  const routes = data?.galaxy.trade_routes ?? [];
  const count = research.length + industry.length + industryChanges.length + moving.length + transfers.length + routes.length + (data?.production.orders.length ?? 0) + (data?.market.orders.length ?? 0);
  return <div className="space-y-4"><h1 className="text-xl font-semibold">Orders</h1>
    {!demo && <TurnControls gameId={id} />}
    {demo && <p className="text-sm text-muted-foreground">Shared demo orders · changes apply to everyone.</p>}
    {(problem || error) && <p role="alert">{problem || error}</p>}{notice && <p role="status">{notice}</p>}
    {!data && !error && <p>Loading orders…</p>}
    {data && <><p className="text-sm text-muted-foreground">Round {data.galaxy.round}</p>{count === 0 && <p>No pending orders.</p>}
      {research.map((technology) => <OrderRow key={`research-${technology.id}`} label={`Research · ${technologyNames.get(technology.id) ?? technology.id} · ${technology.ordered_points} points`} busy={busy} cancel={() => void cancel(() => demo ? api.demoSetResearch(technology.id, 0) : api.setResearch(id, technology.id, 0))} />)}
      {industry.map(({ system, industryId, amount }) => <OrderRow key={`industry-${system.id}-${industryId}`} label={`${system.name} · ${data.galaxy.industry_options.find((item) => item.id === industryId)?.name ?? industryId} · ${amount} queued`} busy={busy} cancel={() => void cancel(() => demo ? api.demoIndustry(system.id, industryId, 0) : api.setIndustry(id, system.id, industryId, 0))} />)}
      {industryChanges.map(({ system, change }) => <OrderRow key={`change-${system.id}-${change.source_id}`} label={`${system.name} · ${change.amount} ${data.galaxy.industry_options.find((item) => item.id === change.source_id)?.name ?? change.source_id} → ${change.target_id ? data.galaxy.industry_options.find((item) => item.id === change.target_id)?.name ?? change.target_id : 'removed'}`} busy={busy} cancel={() => void cancel(() => demo ? api.demoIndustryChange(system.id, change.source_id, 0, null) : api.industryChange(id, system.id, change.source_id, 0, null))} />)}
      <section className="space-y-2" aria-label="Production orders"><h2 className="font-semibold">Production</h2>{data.production.orders.length === 0 && <p className="text-sm text-muted-foreground">No production orders.</p>}{data.production.orders.map((order) => <OrderRow key={`production-${order.id}`} label={`${systemName(order.system_id)} · ${productionLabel(order, data.production)}`} details={productionOrderDetails(order, data.galaxy.round)} busy={busy} cancel={() => void cancel(() => demo ? api.demoCancelProduction(order.id) : api.cancelProduction(id, order.id))} />)}</section>
      <section className="space-y-2" aria-label="Movement orders"><h2 className="font-semibold">Movement</h2>{moving.length === 0 && <p className="text-sm text-muted-foreground">No movement orders.</p>}{moving.map((unit) => <OrderRow key={`${unit.kind}-${unit.id}`} label={`${unit.name} · ${systemName(unit.from_system)} → ${systemName(unit.to_system)}`} busy={busy} cancel={() => void cancel(() => demo ? api.demoMoveUnits({ kind: unit.kind, unit_ids: [unit.id], destination: null }) : api.moveUnits(id, { kind: unit.kind, unit_ids: [unit.id], destination: null }))} />)}</section>
      <section className="space-y-2" aria-label="Trade routes"><h2 className="font-semibold">Trade routes</h2>{routes.length === 0 && <p className="text-sm text-muted-foreground">No visible trade routes.</p>}{routes.map((route) => {
        const label = `${systemName(route.from_system)} → ${systemName(route.to_system)} · ${route.kind === 'GEN' ? 'All production' : `${formatResource(route.alloy)} Alloy · ${formatResource(route.energy_crystals)} Crystals · ${formatResource(route.intelligent_arrays)} Arrays`} · ${route.one_time ? 'One time' : 'Every turn'}`;
        return <div key={`trade-${route.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span>{label}</span>{route.can_cancel && <TradeCancelButton route={route} disabled={busy} ariaLabel={`Cancel ${label}`} onCancel={async (routeId) => { if (demo) await api.demoCancelTrade(routeId); else await api.cancelTrade(id, routeId); await reload(); }} onBusyChange={setBusy} onSuccess={() => { setProblem(''); setNotice('Order cancelled.'); }} onError={setProblem} />}</div>;
      })}</section>
      {data.market.orders.map((order) => <OrderRow key={`market-${order.id}`} label={`${systemName(order.system_id)} · ${order.action} ${order.amount} ${order.resource} @ ${order.price}`} busy={busy} cancel={() => void cancel(() => demo ? api.demoCancelMarket(order.id) : api.cancelMarket(id, order.id))} />)}
      {transfers.map((empire) => <OrderRow key={`credits-${empire.id}`} label={`Transfer ${empire.credits_pending} credits to ${empire.name}`} busy={busy} cancel={() => void cancel(() => demo ? api.demoCredits(empire.id, 0) : api.diplomacyCredits(id, empire.id, 0))} />)}
    </>}
  </div>;
}

function OrderRow({ label, details, busy, cancel }: { label: string; details?: string; busy: boolean; cancel?: () => void }) {
  return <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span>{label}{details && <small className="block text-muted-foreground">{details}</small>}</span>{cancel && <Button size="sm" variant="outline" disabled={busy} onClick={cancel} aria-label={`Cancel ${label}`}>Cancel</Button>}</div>;
}
