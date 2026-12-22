import { Fragment, useId, useState } from 'react';
import type { CSSProperties } from 'react';
import { Rocket, Search, Users } from 'lucide-react';
import type { GalaxyMap, UnitMovementDestination } from '@/api/client';
import { MapConnections } from '@/features/planets/GalaxyViewport';
import { TRADE_COLORS } from '@/features/planets/TradeArrow';
import { MapTrafficAnimation, tradeResources } from './MapTrafficAnimation';
import { MapTrafficMarkers } from './MapTrafficMarkers';
import { PlanetIndustrySymbols } from './PlanetIndustrySymbols';
import type { HoverTraffic } from './MapTrafficMarkers';

export type MapMovement = GalaxyMap['unit_movements'][number];

type MapPoint = { id: string; map: readonly [number, number] };

// The original map used 0.5 + 0.5 × cities / 40. Cap the display scale
// above 80 cities so unusually large systems remain usable on the web map.
function planetScale(cities: number) { return .5 + Math.min(80, Math.max(0, cities)) / 80; }

/** Shared map layers for the full galaxy and the compact planet workspace map. */
export function GalaxyMapContent({ galaxy, points, connections, selectedId, onSelect, onRoute, onMovement, onInspectForces, onInspectIndustry, onViewPlanet, onOpenPlanet, attention = {}, compact = false, tradeDestinationReason, choosingTrade = false, choosingMovement = false, movementDestinations = null, selectionSourceId = null, selectedRouteId = null, selectedMovement = null, selectedForce = null }: {
  galaxy: GalaxyMap; points: MapPoint[]; connections: [number, number][]; selectedId?: string | null; attention?: Record<string, { kind: 'idle' | 'threat'; message: string }>;
  tradeDestinationReason?: (system: GalaxyMap['systems'][number]) => string | null; onSelect: (id: string) => void; onRoute: (id: string) => void; onMovement?: (movement: MapMovement) => void; onInspectForces?: (systemId: string, kind: 'ship' | 'regiment') => void; onInspectIndustry?: (systemId: string, industryId: string) => void; onViewPlanet?: () => void; onOpenPlanet?: (id: string) => void; compact?: boolean; choosingTrade?: boolean; choosingMovement?: boolean; movementDestinations?: UnitMovementDestination[] | null; selectionSourceId?: string | null; selectedRouteId?: string | null; selectedMovement?: MapMovement | null; selectedForce?: { systemId: string; kind: 'ship' | 'regiment' } | null;
}) {
  const tooltipPrefix = useId();
  const [hoveredOrders, setHoveredOrders] = useState<HoverTraffic[]>([]);
  const selectedRoute = galaxy.trade_routes.find((route) => route.id === selectedRouteId);
  const selectedOrder = selectedMovement ?? selectedRoute;
  const orderKind = selectedMovement ? 'movement' : 'trade route';
  const destinationById = new Map(movementDestinations?.map((destination) => [destination.id, destination] as const));
  const hoveredConnections = new Map<string, HoverTraffic>();
  for (const order of hoveredOrders) {
    const key = JSON.stringify([order.from, order.to].sort());
    const prior = hoveredConnections.get(key);
    hoveredConnections.set(key, prior && prior.color !== order.color ? { ...prior, color: '#f3d77c' } : order);
  }
  return <>
    <div className="planet-map-grid" /><MapConnections points={points} connections={connections} />
    <MapTrafficAnimation galaxy={galaxy} points={points} selectedRouteId={selectedRouteId} selectedMovement={selectedMovement} />
    {hoveredConnections.size > 0 && <svg className="planet-map-links planet-map-hovered-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{[...hoveredConnections].map(([key, order]) => {
      const from = points.find((point) => point.id === order.from), to = points.find((point) => point.id === order.to);
      return from && to && <line key={key} data-testid="hovered-order-link" data-from={order.from} data-to={order.to} x1={from.map[0]} y1={from.map[1]} x2={to.map[0]} y2={to.map[1]} vectorEffect="non-scaling-stroke" style={{ stroke: order.color }} />;
    })}</svg>}
    {selectedOrder && !(selectedRoute?.multi_hop && !selectedMovement && (selectedRoute.path?.length ?? 0) > 2 && selectedRoute.path!.every((id) => points.some((point) => point.id === id))) && (() => {
      const ids = !selectedMovement && selectedRoute?.multi_hop && (selectedRoute.path?.length ?? 0) > 1 ? selectedRoute.path! : [selectedOrder.from_system, selectedOrder.to_system];
      const color = selectedMovement ? (selectedMovement.kind === 'ship' ? '#85e2bb' : '#d4a7ff') : selectedRoute && tradeResources(selectedRoute, galaxy).length === 1 ? TRADE_COLORS[tradeResources(selectedRoute, galaxy)[0]!] : '#f3d77c';
      return <svg className="planet-map-links planet-map-selected-link" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-testid="selected-order-link">{ids.slice(1).map((id, index) => { const from = points.find((point) => point.id === ids[index]), to = points.find((point) => point.id === id); return from && to && <line key={`${ids[index]}-${id}`} x1={from.map[0]} y1={from.map[1]} x2={to.map[0]} y2={to.map[1]} vectorEffect="non-scaling-stroke" style={{ stroke: color }} />; })}</svg>;
    })()}
    <MapTrafficMarkers galaxy={galaxy} points={points} selectedRouteId={selectedRouteId} selectedMovement={selectedMovement} choosing={choosingTrade || choosingMovement} onRoute={onRoute} onMovement={onMovement} onHoverOrders={setHoveredOrders} />
    {galaxy.systems.map((system, index) => <Fragment key={system.id}><button type="button" className="planet-map-node" data-attention={attention[system.id]?.kind} data-system-id={system.id} data-movement-status={choosingMovement ? destinationById.get(system.id)?.status : undefined} title={choosingTrade ? tradeDestinationReason?.(system) ?? undefined : choosingMovement ? destinationById.get(system.id)?.reason ?? (destinationById.get(system.id)?.status === 'valid' ? 'Reachable with the selected units' : undefined) : attention[system.id]?.message} aria-describedby={!compact && system.resources ? `${tooltipPrefix}-${index}` : undefined} data-order-endpoint={selectedOrder?.from_system === system.id ? 'source' : selectedOrder?.to_system === system.id ? 'destination' : undefined} aria-description={choosingMovement ? destinationById.get(system.id)?.reason ?? undefined : selectedOrder?.from_system === system.id ? `Source of selected ${orderKind}` : selectedOrder?.to_system === system.id ? `Destination of selected ${orderKind}` : attention[system.id]?.message} data-selection-source={selectionSourceId === system.id || undefined} aria-pressed={!compact && !selectedForce && !selectedMovement && selectedId === system.id ? true : undefined}
      aria-label={choosingTrade && selectionSourceId !== system.id ? `Select ${system.name} as trade destination` : choosingMovement && selectionSourceId !== system.id ? `Select ${system.name} as unit destination` : compact ? (selectedId === system.id ? `${system.name}, current planet` : `Warp to ${system.name}`) : undefined} aria-current={compact && selectedId === system.id ? 'location' : undefined} aria-disabled={((choosingTrade || choosingMovement ? selectionSourceId === system.id : compact && selectedId === system.id) || (choosingMovement && (!destinationById.has(system.id) || destinationById.get(system.id)?.status === 'invalid')) || (choosingTrade && !!tradeDestinationReason?.(system))) ? true : undefined}
      onClick={() => { if ((choosingTrade || choosingMovement ? selectionSourceId !== system.id : !compact || selectedId !== system.id) && !(choosingMovement && (!destinationById.has(system.id) || destinationById.get(system.id)?.status === 'invalid')) && !(choosingTrade && tradeDestinationReason?.(system))) onSelect(system.id); }} onDoubleClick={onOpenPlanet ? () => onOpenPlanet(system.id) : undefined} style={{ left: `${points[index]!.map[0]}%`, top: `${points[index]!.map[1]}%`, '--planet-scale': planetScale(system.cities) } as CSSProperties}>
      <span className="planet-map-world">{selectedOrder?.from_system === system.id ? <span className="planet-map-endpoint-label" aria-hidden="true">From</span> : selectedOrder?.to_system === system.id ? <span className="planet-map-endpoint-label" aria-hidden="true">To</span> : null}<span className="planet-map-globe" style={{ backgroundColor: system.owner_id === galaxy.empire_id ? '#52745b' : '#697f9c', color: '#b4cbeb' }} />{!onInspectForces && ((system.stationary_ships ?? 0) > 0 || (system.stationary_regiments ?? 0) > 0) && <span className="planet-map-forces">{(system.stationary_ships ?? 0) > 0 && <span aria-label={`${system.stationary_ships} ships stationed`}><Rocket size={13} aria-hidden="true" />{system.stationary_ships}</span>}{(system.stationary_regiments ?? 0) > 0 && <span aria-label={`${system.stationary_regiments} regiments stationed`}><Users size={13} aria-hidden="true" />{system.stationary_regiments}</span>}</span>}</span>
      <strong>{system.name}</strong><small>{system.cities} {system.cities === 1 ? 'city' : 'cities'} · {system.owner_id === galaxy.empire_id ? 'Your empire' : system.owner_id === '0' ? 'Neutral' : system.owner_id ? `Empire ${system.owner_id}` : 'Unowned'}</small>
      {(system.enemy_ships?.length ?? 0) > 0 && <span className="text-red-400" aria-label={`${system.enemy_ships!.reduce((total, ship) => total + ship.count, 0)} enemy ships in orbit`}>⚠ {system.enemy_ships!.reduce((total, ship) => total + ship.count, 0)} enemy ships</span>}
      {!compact && system.resources && <span className="planet-map-resources" role="tooltip" id={`${tooltipPrefix}-${index}`}><strong>Resources{system.production ? ' · Production per turn' : ''}</strong>{([['Alloy', 'alloy'], ['Energy Crystals', 'energy_crystals'], ['Intelligent Arrays', 'intelligent_arrays']] as const).map(([label, key]) => <span key={key}><span>{label}</span><span>{system.resources![key].toLocaleString()}{system.production && <em> +{system.production[key].toLocaleString()}</em>}</span></span>)}</span>}
    </button><PlanetIndustrySymbols system={system} options={galaxy.industry_options} editable={system.owner_id === galaxy.empire_id} choosing={choosingTrade || choosingMovement} onSelect={onInspectIndustry} position={{ left: `${points[index]!.map[0]}%`, top: `${points[index]!.map[1]}%`, '--planet-diameter': `calc(${compact ? '1rem' : 'clamp(1.8rem, 4vw, 2.5rem)'} * ${planetScale(system.cities)})`, '--symbol-gap': selectedOrder && (selectedOrder.from_system === system.id || selectedOrder.to_system === system.id) ? '1rem' : '.3rem' } as CSSProperties} />{onInspectForces && ((system.stationary_ships ?? 0) > 0 || (system.stationary_regiments ?? 0) > 0) && <div className="planet-map-forces-actions" style={{ left: `calc(${points[index]!.map[0]}% + ${compact ? '1rem' : 'clamp(1.8rem, 4vw, 2.5rem)'} * ${planetScale(system.cities)} / 2 + .15rem)`, top: `${points[index]!.map[1]}%` }}>
      {(system.stationary_ships ?? 0) > 0 && <button type="button" disabled={choosingTrade || choosingMovement} aria-label={`Inspect ships at ${system.name}`} aria-pressed={selectedForce?.systemId === system.id && selectedForce.kind === 'ship'} onClick={() => onInspectForces(system.id, 'ship')}><span aria-label={`${system.stationary_ships} ships stationed`}><Rocket size={13} aria-hidden="true" />{system.stationary_ships}</span></button>}
      {(system.stationary_regiments ?? 0) > 0 && <button type="button" disabled={choosingTrade || choosingMovement} aria-label={`Inspect regiments at ${system.name}`} aria-pressed={selectedForce?.systemId === system.id && selectedForce.kind === 'regiment'} onClick={() => onInspectForces(system.id, 'regiment')}><span aria-label={`${system.stationary_regiments} regiments stationed`}><Users size={13} aria-hidden="true" />{system.stationary_regiments}</span></button>}
    </div>}</Fragment>)}
    {selectedId && onViewPlanet && (() => {
      const point = points.find((item) => item.id === selectedId);
      const system = galaxy.systems.find((item) => item.id === selectedId);
      return point && <button type="button" className="planet-map-view-button" aria-label="View planet" title={`View ${system?.name ?? 'planet'}`} style={{ left: `${point.map[0]}%`, top: `${point.map[1]}%`, '--planet-scale': planetScale(system?.cities ?? 0) } as CSSProperties} onClick={onViewPlanet}><Search aria-hidden="true" size={18} /></button>;
    })()}
  </>;
}
