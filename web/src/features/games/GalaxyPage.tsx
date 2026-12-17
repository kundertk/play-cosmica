import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap, CityAllocation, TradeRoute } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';
import { Search, Ship, Users, Navigation2 } from 'lucide-react';
import { PlanetScene } from '@/features/planets/PlanetScene';
import { IndustryPanel } from './IndustryPanel';
import { MovementPanel } from './MovementPanel';
import { CityProduction } from './CityProduction';
import { ProductionPage } from './ProductionPage';
import { MarketPage } from './MarketPage';
import { ConnectedSystems } from '@/features/planets/ConnectedSystems';
import { INDUSTRIES, PLANETS, industryIds } from '@/features/planets/demoData';
import type { Counts, Industry } from '@/features/planets/demoData';
import { GalaxyViewport, MapConnections } from '@/features/planets/GalaxyViewport';
import '@/features/planets/planet.css';

const CENTER = [50, 50] as const;

export function GalaxyMapView({ galaxy, onCityAllocation, onIndustry, onIndustryChange, onTrade, onCancelTrade, onUnitsChanged, gameId, demo = false }: { galaxy: GalaxyMap; onCityAllocation?: (systemId: string, allocation: CityAllocation) => Promise<void>; onIndustry?: (systemId: string, industryId: string, amount: number) => Promise<void>; onIndustryChange?: (systemId: string, industryId: string, amount: number, targetId: string | null) => Promise<void>; onTrade?: (route: TradeRoute) => Promise<void>; onCancelTrade?: (id: string) => Promise<void>; onUnitsChanged?: () => Promise<void>; gameId?: string; demo?: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [planetOpen, setPlanetOpen] = useState(false);
  const [facility, setFacility] = useState<Industry | null>(null);
  const [planetSection, setPlanetSection] = useState<'overview' | 'city' | 'industry' | 'trade' | 'market' | 'shipyard' | 'military' | 'units'>('overview');
  const [tradeSource, setTradeSource] = useState<string | null>(null);
  const [tradePicking, setTradePicking] = useState(false);
  const [tradeResource, setTradeResource] = useState<'alloy' | 'energy_crystals' | 'intelligent_arrays'>('alloy');
  const [tradeAmount, setTradeAmount] = useState('100');
  const [tradeSchedule, setTradeSchedule] = useState<'recurring' | 'one-time' | 'production'>('recurring');
  const [tradeProblem, setTradeProblem] = useState('');
  const [tradeBusy, setTradeBusy] = useState(false);
  const [routeId, setRouteId] = useState<string | null>(null);
  const selected = galaxy.systems.find((system) => system.id === selectedId);
  const initialCenter = useRef<readonly [number, number] | null>(null);
  const [returnCenter, setReturnCenter] = useState<readonly [number, number] | null>(null);
  const { points, connections, widthPercent, heightPercent } = useMemo(() => {
    const xs = galaxy.systems.map((system) => system.x);
    const ys = galaxy.systems.map((system) => system.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const points = galaxy.systems.map((system) => ({ id: system.id, map: [
      30 + 40 * (system.x - minX) / (maxX - minX || 1),
      30 + 40 * (system.y - minY) / (maxY - minY || 1),
    ] as const }));
    const indexes = new Map(points.map((point, index) => [point.id, index]));
    const connections: [number, number][] = [];
    galaxy.systems.forEach((system, index) => system.connections.forEach((id) => {
      const other = indexes.get(id);
      if (other !== undefined && index < other) connections.push([index, other]);
    }));
    const widthPercent = Math.max(190, 190 + (new Set(xs).size - 2) * 45);
    const heightPercent = Math.max(180, 180 + (new Set(ys).size - 2) * 45);
    return { points, connections, widthPercent, heightPercent };
  }, [galaxy]);

  if (initialCenter.current === null) {
    const home = galaxy.systems.filter((system) => system.owner_id === galaxy.empire_id)
      .reduce<GalaxyMap['systems'][number] | null>((largest, system) => !largest || system.cities > largest.cities ? system : largest, null);
    initialCenter.current = points.find((point) => point.id === home?.id)?.map ?? CENTER;
  }

  async function selectSystem(id: string) {
    if (tradeBusy) return;
    if (!tradePicking || !tradeSource || !onTrade) { setSelectedId(id); setRouteId(null); return; }
    if (id === tradeSource) { setTradeProblem('Choose a different destination.'); return; }
    setTradeBusy(true); setTradeProblem('');
    try {
      await onTrade({ from_system: tradeSource, to_system: id, kind: tradeSchedule === 'production' ? 'GEN' : 'REG', one_time: tradeSchedule === 'one-time',
        alloy: tradeResource === 'alloy' && tradeSchedule !== 'production' ? Number(tradeAmount) : 0,
        energy_crystals: tradeResource === 'energy_crystals' && tradeSchedule !== 'production' ? Number(tradeAmount) : 0,
        intelligent_arrays: tradeResource === 'intelligent_arrays' && tradeSchedule !== 'production' ? Number(tradeAmount) : 0 });
      setTradePicking(false); setTradeSource(null);
    } catch (error) { setTradeProblem(errorText(error)); } finally { setTradeBusy(false); }
  }

  if (planetOpen && selected) {
    const seed = [...selected.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
    const template = PLANETS[seed % PLANETS.length]!;
    const planet = { ...template, id: selected.id, name: selected.name, seed };
    const groups: Record<Industry, string[]> = {
      alloy: ['1', '2', '3'], mine: ['4', '5', '6'], synthetic: ['7', '8', '9'],
      radar: ['16', '17', '18'], yard: ['31', '32', '33'], gate: ['37', '38', '39'],
    };
    const built: Counts = {};
    const queued: Counts = {};
    for (const industry of industryIds) {
      built[industry] = groups[industry].reduce((sum, id) => sum + (selected.industry?.[id] ?? 0), 0);
      queued[industry] = groups[industry].reduce((sum, id) => sum + (selected.pending_industry?.[id] ?? 0), 0);
      queued[industry] += (selected.pending_industry_changes ?? []).filter((change) => change.target_id && groups[industry].includes(change.target_id)).reduce((sum, change) => sum + change.amount, 0);
    }
    const neighbors = selected.connections.flatMap((id) => {
      const system = galaxy.systems.find((candidate) => candidate.id === id);
      return system ? [system] : [];
    });
    const owned = selected.owner_id === galaxy.empire_id;
    const sections = ['overview', 'city', 'industry', 'trade', 'market', 'shipyard', 'military', 'units'] as const;
    return <div className="planet-demo game-planet"><div className="planet-toolbar"><Button variant="outline" size="sm" onClick={() => { setReturnCenter(points.find((point) => point.id === selected.id)?.map ?? initialCenter.current); setPlanetOpen(false); setFacility(null); setPlanetSection('overview'); }}>Galaxy map</Button><span>Round {galaxy.round}</span></div>
      <div className="planet-workspace planet-management-workspace"><div className="planet-visual-column"><section className="planet-viewport" aria-label={`${selected.name} horizon`}>
        <PlanetScene planet={planet} built={built} queued={queued} selected={facility} onSelect={(value) => { setFacility(value); if (value && owned) setPlanetSection('industry'); }} />
        <div className="planet-caption"><h1>{selected.name}</h1></div>
      </section><ConnectedSystems current={selected} neighbors={neighbors} onSelect={(id) => { setSelectedId(id); setFacility(null); setPlanetSection('overview'); }} /></div><aside className="planet-panel planet-management-main" aria-label="Planet management">
        <div className="planet-panel-heading"><p className="planet-kicker">System management · Round {galaxy.round}</p><h2>{selected.name} <span className="planet-owner">· {owned ? 'Your empire' : `Empire ${selected.owner_id}`} · {selected.cities} cities</span></h2></div>
        <section className="planet-panel-section planet-dashboard" aria-label="Planet production overview"><h3>Planet resources and production</h3>{selected.resources && selected.production ? <div className="planet-resource-grid">
          {([['Alloy', 'alloy'], ['Energy Crystals', 'energy_crystals'], ['Intelligent Arrays', 'intelligent_arrays']] as const).map(([label, key], index) => <div key={key}><span>{label}</span><strong>{selected.resources![key].toLocaleString()} stored</strong><span>+{selected.production![key].toLocaleString()} per turn</span>{selected.city_allocation && <span>{selected.city_allocation[index]} cities assigned</span>}</div>)}
        </div> : <p>Detailed resources are unavailable.</p>}</section>
        <nav className="planet-section-nav" aria-label="Planet management sections">{sections.filter((item) => owned || item === 'overview' || item === 'units').map((item) => <button key={item} type="button" aria-pressed={planetSection === item} onClick={() => setPlanetSection(item)}>{item[0]!.toUpperCase() + item.slice(1)}</button>)}</nav>
        {planetSection === 'overview' && <section className="planet-panel-section"><h3>Development</h3>{selected.industry ? <ul className="planet-facilities">{industryIds.filter((id) => built[id]).map((id) => <li key={id}><button type="button" onClick={() => { setFacility(id); if (owned) setPlanetSection('industry'); }}><span>{INDUSTRIES[id].name}</span><strong>{built[id]}</strong></button></li>)}</ul> : <p>Detailed industry is unavailable.</p>}{selected.industry && !industryIds.some((id) => built[id]) && <p>No modeled facilities.</p>}{owned && <p>Choose a management section above to develop this planet.</p>}</section>}
        {planetSection === 'city' && owned && selected.city_allocation && onCityAllocation && <CityProduction key={`city-${selected.id}`} system={selected} onSave={(allocation) => onCityAllocation(selected.id, allocation)} />}
        {planetSection === 'industry' && owned && onIndustry && onIndustryChange && <IndustryPanel key={`industry-${selected.id}`} system={selected} options={galaxy.industry_options} family={facility ? groups[facility][0] : null} onSave={(industryId, amount) => onIndustry(selected.id, industryId, amount)} onChange={(industryId, amount, targetId) => onIndustryChange(selected.id, industryId, amount, targetId)} />}
        {planetSection === 'trade' && owned && onTrade && <section className="planet-panel-section" aria-label="Planet trade routes"><h3>Trade routes</h3>
          {galaxy.trade_routes.filter((route) => route.from_system === selected.id).length === 0 && <p>No outgoing routes.</p>}
          {galaxy.trade_routes.filter((route) => route.from_system === selected.id).map((route) => <div key={route.id}><p>To {galaxy.systems.find((system) => system.id === route.to_system)?.name ?? route.to_system} · {route.kind === 'GEN' ? 'All production' : `${route.alloy} Alloy · ${route.energy_crystals} Crystals · ${route.intelligent_arrays} Arrays`} · {route.one_time ? 'One time' : 'Every turn'}</p>{route.can_cancel && onCancelTrade && <Button size="sm" variant="outline" disabled={tradeBusy} onClick={() => { setTradeBusy(true); setTradeProblem(''); void onCancelTrade(route.id).catch((error) => setTradeProblem(errorText(error))).finally(() => setTradeBusy(false)); }}>Cancel route</Button>}</div>)}
          <Button size="sm" variant="outline" onClick={() => { setReturnCenter(points.find((point) => point.id === selected.id)?.map ?? initialCenter.current); setTradeSource(selected.id); setTradePicking(false); setTradeProblem(''); setRouteId(null); setPlanetOpen(false); setFacility(null); }}>Create trade route</Button>
          {tradeProblem && <p role="alert">{tradeProblem}</p>}
        </section>}
        {planetSection === 'market' && owned && <div className="planet-panel-section"><MarketPage key={`market-${selected.id}`} demo={demo} initialSystem={selected.id} embedded onChanged={onUnitsChanged} /></div>}
        {(planetSection === 'shipyard' || planetSection === 'military') && owned && <div className="planet-panel-section"><ProductionPage key={`${planetSection}-${selected.id}`} demo={demo} initialSystem={selected.id} mode={planetSection} embedded onChanged={onUnitsChanged} /></div>}
        {planetSection === 'units' && (demo || gameId) && <MovementPanel key={`movement-${selected.id}`} system={selected} galaxy={galaxy} demo={demo} gameId={gameId} onChanged={onUnitsChanged} />}
      </aside></div></div>;
  }

  return <div className="game-galaxy">
    <div><h1 className="text-xl font-semibold">Galaxy map</h1><p className="text-sm text-muted-foreground">Round {galaxy.round} · Empire {galaxy.empire_id}</p></div>
    <div className="planet-map game-galaxy-map" aria-label="Galaxy map">
      <GalaxyViewport center={returnCenter ?? initialCenter.current} points={points} connections={connections} widthPercent={widthPercent} heightPercent={heightPercent}>
        <div className="planet-map-grid" /><MapConnections points={points} connections={connections} />
        <div className="planet-map-trade-layer">{(galaxy.unit_movements ?? []).map((movement) => {
          const from = points.find((point) => point.id === movement.from_system), to = points.find((point) => point.id === movement.to_system);
          if (!from || !to) return null;
          const dx = to.map[0] - from.map[0], dy = to.map[1] - from.map[1];
          const fromName = galaxy.systems.find((system) => system.id === movement.from_system)?.name ?? movement.from_system;
          const toName = galaxy.systems.find((system) => system.id === movement.to_system)?.name ?? movement.to_system;
          return <span key={`${movement.from_system}-${movement.to_system}-${movement.kind}`} className="planet-map-movement" role="img" aria-label={`${movement.count} ${movement.kind === 'ship' ? 'ships' : 'regiments'} ordered from ${fromName} to ${toName}`} style={{ left: `${from.map[0] + dx * (movement.kind === 'ship' ? 0.52 : 0.63)}%`, top: `${from.map[1] + dy * (movement.kind === 'ship' ? 0.52 : 0.63)}%` }}><Navigation2 size={14} aria-hidden="true" style={{ transform: `rotate(calc(atan2(${dy}cqh, ${dx}cqw) + 90deg))` }} /><span>{movement.count}</span></span>;
        })}</div>
        <div className="planet-map-trade-layer">{galaxy.trade_routes.map((route) => {
          const from = points.find((point) => point.id === route.from_system);
          const to = points.find((point) => point.id === route.to_system);
          if (!from || !to) return null;
          const dx = to.map[0] - from.map[0], dy = to.map[1] - from.map[1];
          return <button type="button" key={route.id} className="planet-map-route" aria-label={`Trade route from ${galaxy.systems.find((system) => system.id === route.from_system)?.name} to ${galaxy.systems.find((system) => system.id === route.to_system)?.name}`} onClick={() => { setRouteId(route.id); setTradeSource(null); setTradePicking(false); }} style={{ left: `${from.map[0] + dx * 0.4}%`, top: `${from.map[1] + dy * 0.4}%` }}><span aria-hidden="true" className={`planet-map-route-arrow planet-map-route-arrow-${route.one_time ? 'arrays' : 'alloys'}`} style={{ transform: `rotate(atan2(${dy}cqh, ${dx}cqw))` }} /></button>;
        })}</div>
        {galaxy.systems.map((system, index) => <button key={system.id} type="button" className="planet-map-node" aria-pressed={selected?.id === system.id} onClick={() => void selectSystem(system.id)} style={{ left: `${points[index]!.map[0]}%`, top: `${points[index]!.map[1]}%` }}>
          <span className="planet-map-world"><span className="planet-map-globe" style={{ backgroundColor: system.owner_id === galaxy.empire_id ? '#52745b' : '#697f9c', color: '#b4cbeb' }} />{((system.stationary_ships ?? 0) > 0 || (system.stationary_regiments ?? 0) > 0) && <span className="planet-map-forces">{(system.stationary_ships ?? 0) > 0 && <span aria-label={`${system.stationary_ships} ships stationed`}><Ship size={13} aria-hidden="true" />{system.stationary_ships}</span>}{(system.stationary_regiments ?? 0) > 0 && <span aria-label={`${system.stationary_regiments} regiments stationed`}><Users size={13} aria-hidden="true" />{system.stationary_regiments}</span>}</span>}</span>
          <strong>{system.name}</strong><small>{system.cities} cities · {system.owner_id === galaxy.empire_id ? 'Your empire' : `Empire ${system.owner_id}`}</small>
          {system.resources && <span className="planet-map-resources"><span>AL {system.resources.alloy} <em>+{system.production?.alloy ?? 0}</em></span><span>EC {system.resources.energy_crystals} <em>+{system.production?.energy_crystals ?? 0}</em></span><span>IA {system.resources.intelligent_arrays} <em>+{system.production?.intelligent_arrays ?? 0}</em></span></span>}
        </button>)}
        {selected && !tradeSource && (() => {
          const point = points.find((item) => item.id === selected.id);
          return point && <button type="button" className="planet-map-view-button" aria-label="View planet" title={`View ${selected.name}`} style={{ left: `${point.map[0]}%`, top: `${point.map[1]}%` }} onClick={() => setPlanetOpen(true)}><Search aria-hidden="true" size={18} /></button>;
        })()}
      </GalaxyViewport>
      {tradeSource && <aside className="planet-map-actions" aria-label="Create trade route"><strong>Trade from {galaxy.systems.find((system) => system.id === tradeSource)?.name}</strong>
        {tradePicking ? <p>Choose a destination on the map.</p> : <form onSubmit={(event) => { event.preventDefault(); setTradePicking(true); setTradeProblem(''); }}>
          <label>Schedule<NativeSelect value={tradeSchedule} onChange={(event) => setTradeSchedule(event.target.value as typeof tradeSchedule)}><option value="recurring">Every turn</option><option value="one-time">One time</option><option value="production">All production</option></NativeSelect></label>
          {tradeSchedule !== 'production' && <><label>Resource<NativeSelect value={tradeResource} onChange={(event) => setTradeResource(event.target.value as typeof tradeResource)}><option value="alloy">Alloy</option><option value="energy_crystals">Energy Crystals</option><option value="intelligent_arrays">Intelligent Arrays</option></NativeSelect></label><label>Amount<Input type="number" min="1" step="1" required value={tradeAmount} onChange={(event) => setTradeAmount(event.target.value)} /></label></>}
          <Button type="submit" size="sm">Select destination</Button>
        </form>}
        <Button size="sm" variant="ghost" disabled={tradeBusy} onClick={() => { setTradeSource(null); setTradePicking(false); setTradeProblem(''); }}>Cancel</Button>{tradeProblem && <p role="alert">{tradeProblem}</p>}
      </aside>}
      {routeId && (() => { const route = galaxy.trade_routes.find((item) => item.id === routeId); return route && <aside className="planet-map-route-detail" aria-label="Trade route details"><strong>{galaxy.systems.find((system) => system.id === route.from_system)?.name} → {galaxy.systems.find((system) => system.id === route.to_system)?.name}</strong><span>{route.kind === 'GEN' ? 'All production' : `${route.alloy} Alloy · ${route.energy_crystals} Crystals · ${route.intelligent_arrays} Arrays`} · {route.one_time ? 'One time' : 'Every turn'}</span>{route.can_cancel && onCancelTrade && <Button size="sm" disabled={tradeBusy} onClick={() => { setTradeBusy(true); setTradeProblem(''); void onCancelTrade(route.id).then(() => setRouteId(null), (error) => setTradeProblem(errorText(error))).finally(() => setTradeBusy(false)); }}>Cancel route</Button>}{tradeProblem && <p role="alert">{tradeProblem}</p>}</aside>; })()}
    </div>
    {selected && <section className="rounded-lg border border-border p-4" aria-label="Selected system">{selected.owner_id === galaxy.empire_id && onTrade && <Button size="sm" onClick={() => { setTradeSource(selected.id); setTradePicking(false); setTradeProblem(''); setRouteId(null); }}>Trade</Button>}<h2 className="font-semibold">{selected.name}</h2><p className="text-sm text-muted-foreground">{selected.cities} cities · Empire {selected.owner_id}</p>{selected.resources ? <p className="text-sm">Alloy {selected.resources.alloy} · Energy Crystals {selected.resources.energy_crystals} · Intelligent Arrays {selected.resources.intelligent_arrays}</p> : <p className="text-sm text-muted-foreground">Detailed resources are unavailable.</p>}</section>}
  </div>;
}

export function GalaxyPage() {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => api.galaxyMap(id), [id]);
  useEffect(() => onEvent((event) => { if (event.game_id === id) void reload(); }), [onEvent, id, reload]);
  return <div className="flex min-h-0 flex-1 flex-col gap-2"><div className="flex flex-wrap gap-4"><Link className="text-sm underline" to={`/games/${id}`}>Back to game</Link><Link className="text-sm underline" to={`/games/${id}/empire`}>Empire</Link><Link className="text-sm underline" to={`/games/${id}/research`}>Research</Link><Link className="text-sm underline" to={`/games/${id}/orders`}>Orders</Link><Link className="text-sm underline" to={`/games/${id}/designs`}>Designs</Link><Link className="text-sm underline" to={`/games/${id}/production`}>Shipyard and military</Link><Link className="text-sm underline" to={`/games/${id}/command`}>Ships and captains</Link><Link className="text-sm underline" to={`/games/${id}/diplomacy`}>Diplomacy</Link><Link className="text-sm underline" to={`/games/${id}/market`}>Market</Link><Link className="text-sm underline" to={`/games/${id}/reports`}>Round reports</Link></div>{error && <p role="alert">{error}</p>}{data ? <GalaxyMapView galaxy={data} gameId={id} onUnitsChanged={reload} onTrade={async (route) => { await api.setTrade(id, route); await reload(); }} onCancelTrade={async (routeId) => { await api.cancelTrade(id, routeId); await reload(); }} onIndustry={async (systemId, industryId, amount) => { await api.setIndustry(id, systemId, industryId, amount); await reload(); }} onIndustryChange={async (systemId, industryId, amount, targetId) => { await api.industryChange(id, systemId, industryId, amount, targetId); await reload(); }} onCityAllocation={async (systemId, allocation) => { await api.cityAllocation(id, systemId, allocation); await reload(); }} /> : !error && <p>Loading galaxy…</p>}</div>;
}
