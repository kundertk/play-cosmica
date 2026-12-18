import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Navigation2, Rocket, Search, Users } from 'lucide-react';
import type { GalaxyMap } from '@/api/client';
import { MapConnections } from '@/features/planets/GalaxyViewport';
import { TradeArrow, TRADE_COLORS } from '@/features/planets/TradeArrow';
import { MapTrafficAnimation, tradeResources } from './MapTrafficAnimation';
import type { TradeResource } from '@/features/planets/TradeArrow';

export type MapMovement = GalaxyMap['unit_movements'][number];

type MapPoint = { id: string; map: readonly [number, number] };

/** Shared map layers for the full galaxy and the compact planet workspace map. */
export function GalaxyMapContent({ galaxy, points, connections, selectedId, onSelect, onRoute, onMovement, onInspectForces, onViewPlanet, onOpenPlanet, compact = false, choosingTrade = false, choosingMovement = false, selectionSourceId = null, selectedRouteId = null, selectedMovement = null, selectedForce = null }: {
  galaxy: GalaxyMap; points: MapPoint[]; connections: [number, number][]; selectedId?: string | null;
  onSelect: (id: string) => void; onRoute: (id: string) => void; onMovement?: (movement: MapMovement) => void; onInspectForces?: (systemId: string, kind: 'ship' | 'regiment') => void; onViewPlanet?: () => void; onOpenPlanet?: (id: string) => void; compact?: boolean; choosingTrade?: boolean; choosingMovement?: boolean; selectionSourceId?: string | null; selectedRouteId?: string | null; selectedMovement?: MapMovement | null; selectedForce?: { systemId: string; kind: 'ship' | 'regiment' } | null;
}) {
  const selectedRoute = galaxy.trade_routes.find((route) => route.id === selectedRouteId);
  const selectedOrder = selectedMovement ?? selectedRoute;
  const orderKind = selectedMovement ? 'movement' : 'trade route';
  const layerRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ width: number; height: number; planets: { x: number; y: number; width: number; height: number }[] }>({ width: 0, height: 0, planets: [] });
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const nodes = [...(layer.parentElement?.querySelectorAll<HTMLElement>('.planet-map-node') ?? [])];
    const observer = new ResizeObserver(() => {
      const rect = layer.getBoundingClientRect();
      const width = layer.offsetWidth, height = layer.offsetHeight;
      if (!rect.width || !rect.height || !width || !height) return;
      const scaleX = width / rect.width, scaleY = height / rect.height;
      const planets = nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { x: (box.left + box.width / 2 - rect.left) * scaleX, y: (box.top + box.height / 2 - rect.top) * scaleY,
          width: box.width * scaleX + 8, height: box.height * scaleY + 8 };
      });
      setLayout((previous) => {
        const next = { width, height, planets };
        return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
      });
    });
    observer.observe(layer);
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [galaxy.systems]);

  // Arrange every traffic marker together: links may cross even when they do
  // not share a system. Keep each marker close to its own link where possible.
  const movementKey = (movement: MapMovement) => `movement:${movement.from_system}:${movement.to_system}:${movement.kind}`;
  const traffic = [
    ...galaxy.trade_routes.map((route) => ({ key: `trade:${route.id}`, from: route.from_system, to: route.to_system, width: 36, height: 36 })),
    ...(galaxy.unit_movements ?? []).map((movement) => ({ key: movementKey(movement), from: movement.from_system, to: movement.to_system, width: 64, height: 34 })),
  ].sort((a, b) => a.key.localeCompare(b.key));
  const occupied = [...layout.planets];
  const positions = new Map<string, { left: string; top: string; transform: string }>();
  for (const marker of traffic) {
    const from = points.find((point) => point.id === marker.from);
    const to = points.find((point) => point.id === marker.to);
    if (!from || !to) continue;
    const direction = marker.from < marker.to ? 1 : -1;
    const dx = (to.map[0] - from.map[0]) * direction;
    const dy = (to.map[1] - from.map[1]) * direction;
    const pixelDx = dx * layout.width, pixelDy = dy * layout.height;
    const length = Math.hypot(pixelDx, pixelDy) || 1;
    const centerX = (from.map[0] + to.map[0]) * layout.width / 200;
    const centerY = (from.map[1] + to.map[1]) * layout.height / 200;
    let offset = 0;
    for (let attempt = 0; attempt < 40; attempt++) {
      offset = attempt === 0 ? 0 : Math.ceil(attempt / 2) * 48 * (attempt % 2 ? 1 : -1);
      const x = centerX - pixelDy / length * offset;
      const y = centerY + pixelDx / length * offset;
      if (!occupied.some((other) => Math.abs(x - other.x) < (marker.width + other.width) / 2 && Math.abs(y - other.y) < (marker.height + other.height) / 2)) {
        occupied.push({ x, y, width: marker.width, height: marker.height });
        break;
      }
    }
    const angle = `atan2(${dy}cqh, ${dx}cqw)`;
    positions.set(marker.key, { left: `${(from.map[0] + to.map[0]) / 2}%`, top: `${(from.map[1] + to.map[1]) / 2}%`,
      transform: `translate(-50%, -50%) rotate(${angle}) translateY(${offset}px) rotate(calc(-1 * ${angle}))` });
  }
  return <>
    <div className="planet-map-grid" /><MapConnections points={points} connections={connections} />
    <MapTrafficAnimation galaxy={galaxy} points={points} selectedRouteId={selectedRouteId} selectedMovement={selectedMovement} />
    {selectedOrder && (() => {
      const from = points.find((point) => point.id === selectedOrder.from_system);
      const to = points.find((point) => point.id === selectedOrder.to_system);
      return from && to && <svg className="planet-map-links planet-map-selected-link" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-testid="selected-order-link"><line x1={from.map[0]} y1={from.map[1]} x2={to.map[0]} y2={to.map[1]} vectorEffect="non-scaling-stroke" style={{ stroke: selectedMovement ? (selectedMovement.kind === 'ship' ? '#85e2bb' : '#d4a7ff') : selectedRoute && tradeResources(selectedRoute, galaxy).length === 1 ? TRADE_COLORS[tradeResources(selectedRoute, galaxy)[0]!] : '#f3d77c' }} /></svg>;
    })()}
    <div ref={layerRef} className="planet-map-trade-layer planet-map-movement-layer">{(galaxy.unit_movements ?? []).map((movement) => {
      const from = points.find((point) => point.id === movement.from_system), to = points.find((point) => point.id === movement.to_system);
      if (!from || !to) return null;
      const dx = to.map[0] - from.map[0], dy = to.map[1] - from.map[1];
      const fromName = galaxy.systems.find((system) => system.id === movement.from_system)?.name ?? movement.from_system;
      const toName = galaxy.systems.find((system) => system.id === movement.to_system)?.name ?? movement.to_system;
      const label = `${movement.count} ${movement.kind === 'ship' ? 'ships' : 'regiments'} ordered from ${fromName} to ${toName}`;
      const contents = <><Navigation2 size={14} aria-hidden="true" style={{ transform: `rotate(calc(atan2(${dy}cqh, ${dx}cqw) + 90deg))` }} /><span>{movement.count}</span></>;
      const style = positions.get(movementKey(movement));
      return onMovement ? <button type="button" key={`${movement.from_system}-${movement.to_system}-${movement.kind}`} className="planet-map-movement" disabled={choosingTrade || choosingMovement} aria-pressed={selectedMovement?.from_system === movement.from_system && selectedMovement?.to_system === movement.to_system && selectedMovement?.kind === movement.kind} aria-label={label} title={label} style={style} onClick={() => onMovement(movement)}>{contents}</button>
        : <span key={`${movement.from_system}-${movement.to_system}-${movement.kind}`} className="planet-map-movement" role="img" aria-label={label} style={style}>{contents}</span>;
    })}</div>
    <div className="planet-map-trade-layer">{galaxy.trade_routes.map((route) => {
      const from = points.find((point) => point.id === route.from_system), to = points.find((point) => point.id === route.to_system);
      if (!from || !to) return null;
      const dx = to.map[0] - from.map[0], dy = to.map[1] - from.map[1];
      const source = galaxy.systems.find((system) => system.id === route.from_system);
      const cargo = route.kind === 'GEN' ? source?.production : route;
      const resources = (['alloy', 'energy_crystals', 'intelligent_arrays'] as TradeResource[]).filter((resource) => (cargo?.[resource] ?? 0) > 0);
      const details = route.kind === 'GEN' ? 'All production' : resources.map((resource) => `${route[resource]} ${{ alloy: 'Alloy', energy_crystals: 'Energy Crystals', intelligent_arrays: 'Intelligent Arrays' }[resource]}`).join(', ');
      return <button type="button" key={route.id} className="planet-map-route" disabled={choosingTrade || choosingMovement} aria-pressed={selectedRouteId === route.id} data-one-time={route.one_time} aria-label={`Trade route from ${source?.name} to ${galaxy.systems.find((system) => system.id === route.to_system)?.name}`} aria-description={`${details || 'No current resources'} · ${route.one_time ? 'One time' : 'Every turn'}`} title={`${details || 'No current resources'} · ${route.one_time ? 'One time' : 'Every turn'}`} onClick={() => onRoute(route.id)} style={positions.get(`trade:${route.id}`)}><TradeArrow resources={resources} angle={`rotate(atan2(${dy}cqh, ${dx}cqw))`} /></button>;
    })}</div>
    {galaxy.systems.map((system, index) => <Fragment key={system.id}><button type="button" className="planet-map-node" data-order-endpoint={selectedOrder?.from_system === system.id ? 'source' : selectedOrder?.to_system === system.id ? 'destination' : undefined} aria-description={selectedOrder?.from_system === system.id ? `Source of selected ${orderKind}` : selectedOrder?.to_system === system.id ? `Destination of selected ${orderKind}` : undefined} data-selection-source={selectionSourceId === system.id || undefined} aria-pressed={!compact && !selectedForce && !selectedMovement && selectedId === system.id ? true : undefined}
      aria-label={choosingTrade && selectionSourceId !== system.id ? `Select ${system.name} as trade destination` : choosingMovement && selectionSourceId !== system.id ? `Select ${system.name} as unit destination` : compact ? (selectedId === system.id ? `${system.name}, current planet` : `Warp to ${system.name}`) : undefined} aria-current={compact && selectedId === system.id ? 'location' : undefined} aria-disabled={(choosingTrade || choosingMovement ? selectionSourceId === system.id : compact && selectedId === system.id) ? true : undefined}
      onClick={() => { if (choosingTrade || choosingMovement ? selectionSourceId !== system.id : !compact || selectedId !== system.id) onSelect(system.id); }} onDoubleClick={onOpenPlanet ? () => onOpenPlanet(system.id) : undefined} style={{ left: `${points[index]!.map[0]}%`, top: `${points[index]!.map[1]}%` }}>
      <span className="planet-map-world">{selectedOrder?.from_system === system.id ? <span className="planet-map-endpoint-label" aria-hidden="true">From</span> : selectedOrder?.to_system === system.id ? <span className="planet-map-endpoint-label" aria-hidden="true">To</span> : null}<span className="planet-map-globe" style={{ backgroundColor: system.owner_id === galaxy.empire_id ? '#52745b' : '#697f9c', color: '#b4cbeb' }} />{!onInspectForces && ((system.stationary_ships ?? 0) > 0 || (system.stationary_regiments ?? 0) > 0) && <span className="planet-map-forces">{(system.stationary_ships ?? 0) > 0 && <span aria-label={`${system.stationary_ships} ships stationed`}><Rocket size={13} aria-hidden="true" />{system.stationary_ships}</span>}{(system.stationary_regiments ?? 0) > 0 && <span aria-label={`${system.stationary_regiments} regiments stationed`}><Users size={13} aria-hidden="true" />{system.stationary_regiments}</span>}</span>}</span>
      <strong>{system.name}</strong><small>{system.cities} cities · {system.owner_id === galaxy.empire_id ? 'Your empire' : `Empire ${system.owner_id}`}</small>
      {(system.enemy_ships?.length ?? 0) > 0 && <span className="text-red-400" aria-label={`${system.enemy_ships!.reduce((total, ship) => total + ship.count, 0)} enemy ships in orbit`}>⚠ {system.enemy_ships!.reduce((total, ship) => total + ship.count, 0)} enemy ships</span>}
      {system.resources && <span className="planet-map-resources"><span>AL {system.resources.alloy} <em>+{system.production?.alloy ?? 0}</em></span><span>EC {system.resources.energy_crystals} <em>+{system.production?.energy_crystals ?? 0}</em></span><span>IA {system.resources.intelligent_arrays} <em>+{system.production?.intelligent_arrays ?? 0}</em></span></span>}
    </button>{onInspectForces && ((system.stationary_ships ?? 0) > 0 || (system.stationary_regiments ?? 0) > 0) && <div className="planet-map-forces-actions" style={{ left: `calc(${points[index]!.map[0]}% + 1.3rem)`, top: `${points[index]!.map[1]}%` }}>
      {(system.stationary_ships ?? 0) > 0 && <button type="button" disabled={choosingTrade || choosingMovement} aria-label={`Inspect ships at ${system.name}`} aria-pressed={selectedForce?.systemId === system.id && selectedForce.kind === 'ship'} onClick={() => onInspectForces(system.id, 'ship')}><span aria-label={`${system.stationary_ships} ships stationed`}><Rocket size={13} aria-hidden="true" />{system.stationary_ships}</span></button>}
      {(system.stationary_regiments ?? 0) > 0 && <button type="button" disabled={choosingTrade || choosingMovement} aria-label={`Inspect regiments at ${system.name}`} aria-pressed={selectedForce?.systemId === system.id && selectedForce.kind === 'regiment'} onClick={() => onInspectForces(system.id, 'regiment')}><span aria-label={`${system.stationary_regiments} regiments stationed`}><Users size={13} aria-hidden="true" />{system.stationary_regiments}</span></button>}
    </div>}</Fragment>)}
    {selectedId && onViewPlanet && (() => {
      const point = points.find((item) => item.id === selectedId);
      const system = galaxy.systems.find((item) => item.id === selectedId);
      return point && <button type="button" className="planet-map-view-button" aria-label="View planet" title={`View ${system?.name ?? 'planet'}`} style={{ left: `${point.map[0]}%`, top: `${point.map[1]}%` }} onClick={onViewPlanet}><Search aria-hidden="true" size={18} /></button>;
    })()}
  </>;
}
