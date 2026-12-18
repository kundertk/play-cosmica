import { Navigation2, Rocket, Search, Users } from 'lucide-react';
import type { GalaxyMap } from '@/api/client';
import { MapConnections } from '@/features/planets/GalaxyViewport';
import { TradeArrow } from '@/features/planets/TradeArrow';
import type { TradeResource } from '@/features/planets/TradeArrow';

export type MapMovement = GalaxyMap['unit_movements'][number];

type MapPoint = { id: string; map: readonly [number, number] };

/** Shared map layers for the full galaxy and the compact planet workspace map. */
export function GalaxyMapContent({ galaxy, points, connections, selectedId, onSelect, onRoute, onMovement, onViewPlanet, onOpenPlanet, compact = false, choosingTrade = false, choosingMovement = false }: {
  galaxy: GalaxyMap; points: MapPoint[]; connections: [number, number][]; selectedId?: string | null;
  onSelect: (id: string) => void; onRoute: (id: string) => void; onMovement?: (movement: MapMovement) => void; onViewPlanet?: () => void; onOpenPlanet?: (id: string) => void; compact?: boolean; choosingTrade?: boolean; choosingMovement?: boolean;
}) {
  return <>
    <div className="planet-map-grid" /><MapConnections points={points} connections={connections} />
    <div className="planet-map-trade-layer planet-map-movement-layer">{(galaxy.unit_movements ?? []).map((movement) => {
      const from = points.find((point) => point.id === movement.from_system), to = points.find((point) => point.id === movement.to_system);
      if (!from || !to) return null;
      const dx = to.map[0] - from.map[0], dy = to.map[1] - from.map[1];
      const fromName = galaxy.systems.find((system) => system.id === movement.from_system)?.name ?? movement.from_system;
      const toName = galaxy.systems.find((system) => system.id === movement.to_system)?.name ?? movement.to_system;
      const factor = movement.kind === 'ship' ? 0.52 : 0.63;
      const label = `${movement.count} ${movement.kind === 'ship' ? 'ships' : 'regiments'} ordered from ${fromName} to ${toName}`;
      const contents = <><Navigation2 size={14} aria-hidden="true" style={{ transform: `rotate(calc(atan2(${dy}cqh, ${dx}cqw) + 90deg))` }} /><span>{movement.count}</span></>;
      const style = { left: `${from.map[0] + dx * factor}%`, top: `${from.map[1] + dy * factor}%` };
      return onMovement ? <button type="button" key={`${movement.from_system}-${movement.to_system}-${movement.kind}`} className="planet-map-movement" aria-label={label} title={label} style={style} onClick={() => onMovement(movement)}>{contents}</button>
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
      return <button type="button" key={route.id} className="planet-map-route" data-one-time={route.one_time} aria-label={`Trade route from ${source?.name} to ${galaxy.systems.find((system) => system.id === route.to_system)?.name}`} aria-description={`${details || 'No current resources'} · ${route.one_time ? 'One time' : 'Every turn'}`} title={`${details || 'No current resources'} · ${route.one_time ? 'One time' : 'Every turn'}`} onClick={() => onRoute(route.id)} style={{ left: `${from.map[0] + dx * 0.4}%`, top: `${from.map[1] + dy * 0.4}%` }}><TradeArrow resources={resources} angle={`rotate(atan2(${dy}cqh, ${dx}cqw))`} /></button>;
    })}</div>
    {galaxy.systems.map((system, index) => <button key={system.id} type="button" className="planet-map-node" aria-pressed={!compact && selectedId === system.id ? true : undefined}
      aria-label={compact ? (selectedId === system.id ? `${system.name}, current planet` : choosingTrade ? `Select ${system.name} as trade destination` : choosingMovement ? `Select ${system.name} as unit destination` : `Warp to ${system.name}`) : undefined} aria-current={compact && selectedId === system.id ? 'location' : undefined} aria-disabled={compact && selectedId === system.id ? true : undefined}
      onClick={() => { if (!compact || selectedId !== system.id) onSelect(system.id); }} onDoubleClick={onOpenPlanet ? () => onOpenPlanet(system.id) : undefined} style={{ left: `${points[index]!.map[0]}%`, top: `${points[index]!.map[1]}%` }}>
      <span className="planet-map-world"><span className="planet-map-globe" style={{ backgroundColor: system.owner_id === galaxy.empire_id ? '#52745b' : '#697f9c', color: '#b4cbeb' }} />{((system.stationary_ships ?? 0) > 0 || (system.stationary_regiments ?? 0) > 0) && <span className="planet-map-forces">{(system.stationary_ships ?? 0) > 0 && <span aria-label={`${system.stationary_ships} ships stationed`}><Rocket size={13} aria-hidden="true" />{system.stationary_ships}</span>}{(system.stationary_regiments ?? 0) > 0 && <span aria-label={`${system.stationary_regiments} regiments stationed`}><Users size={13} aria-hidden="true" />{system.stationary_regiments}</span>}</span>}</span>
      <strong>{system.name}</strong><small>{system.cities} cities · {system.owner_id === galaxy.empire_id ? 'Your empire' : `Empire ${system.owner_id}`}</small>
      {(system.enemy_ships?.length ?? 0) > 0 && <span className="text-red-400" aria-label={`${system.enemy_ships!.reduce((total, ship) => total + ship.count, 0)} enemy ships in orbit`}>⚠ {system.enemy_ships!.reduce((total, ship) => total + ship.count, 0)} enemy ships</span>}
      {system.resources && <span className="planet-map-resources"><span>AL {system.resources.alloy} <em>+{system.production?.alloy ?? 0}</em></span><span>EC {system.resources.energy_crystals} <em>+{system.production?.energy_crystals ?? 0}</em></span><span>IA {system.resources.intelligent_arrays} <em>+{system.production?.intelligent_arrays ?? 0}</em></span></span>}
    </button>)}
    {selectedId && onViewPlanet && (() => {
      const point = points.find((item) => item.id === selectedId);
      const system = galaxy.systems.find((item) => item.id === selectedId);
      return point && <button type="button" className="planet-map-view-button" aria-label="View planet" title={`View ${system?.name ?? 'planet'}`} style={{ left: `${point.map[0]}%`, top: `${point.map[1]}%` }} onClick={onViewPlanet}><Search aria-hidden="true" size={18} /></button>;
    })()}
  </>;
}
