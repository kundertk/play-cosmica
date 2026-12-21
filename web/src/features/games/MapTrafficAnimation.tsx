import type { CSSProperties } from 'react';
import { Navigation2, Users } from 'lucide-react';
import type { GalaxyMap } from '@/api/client';
import { TRADE_COLORS } from '@/features/planets/TradeArrow';
import type { TradeResource } from '@/features/planets/TradeArrow';
import type { MapMovement } from './GalaxyMapContent';

type MapPoint = { id: string; map: readonly [number, number] };
const RESOURCES: TradeResource[] = ['alloy', 'energy_crystals', 'intelligent_arrays'];

export function tradeResources(route: GalaxyMap['trade_routes'][number], galaxy: GalaxyMap): TradeResource[] {
  const cargo = route.kind === 'GEN' ? galaxy.systems.find((system) => system.id === route.from_system)?.production : route;
  return RESOURCES.filter((resource) => (cargo?.[resource] ?? 0) > 0);
}

/** Decorative indications of queued traffic, not a simulation of turn progress. */
export function MapTrafficAnimation({ galaxy, points, selectedRouteId, selectedMovement }: {
  galaxy: GalaxyMap; points: MapPoint[]; selectedRouteId: string | null; selectedMovement: MapMovement | null;
}) {
  function path(fromId: string, toId: string): CSSProperties | undefined {
    const from = points.find((point) => point.id === fromId), to = points.find((point) => point.id === toId);
    if (!from || !to) return undefined;
    return { '--traffic-from-x': `${from.map[0]}%`, '--traffic-from-y': `${from.map[1]}%`,
      '--traffic-to-x': `${to.map[0]}%`, '--traffic-to-y': `${to.map[1]}%`,
      '--traffic-angle': `calc(atan2(${to.map[1] - from.map[1]}cqh, ${to.map[0] - from.map[0]}cqw) + 90deg)` } as CSSProperties;
  }
  // Directly connected systems use ordinary travel. Non-adjacent queued
  // routes use the game's warp-gate connections.
  function usesWarp(fromId: string, toId: string) {
    return !galaxy.systems.find((system) => system.id === fromId)?.connections.includes(toId);
  }
  return <div className="planet-map-traffic-animation" aria-hidden="true">
    {galaxy.trade_routes.flatMap((route) => {
      const ids = route.multi_hop && (route.path?.length ?? 0) > 1 ? route.path! : [route.from_system, route.to_system];
      return ids.slice(1).flatMap((to, leg) => {
        const from = ids[leg]!;
        const coords = path(from, to);
        if (!coords) return [];
        return tradeResources(route, galaxy).map((resource, index) => <span key={`${route.id}-${leg}-${resource}`}
          className="map-traffic-trade" data-traffic-resource={resource} data-from={from} data-to={to}
          data-selected={route.id === selectedRouteId || undefined} data-warp={usesWarp(from, to) || undefined}
          style={{ ...coords, color: TRADE_COLORS[resource], animationDelay: `${-(index + leg) * 5}s` }} />);
      });
    })}
    {(galaxy.unit_movements ?? []).map((movement) => {
      const coords = path(movement.from_system, movement.to_system);
      if (!coords) return null;
      const selected = selectedMovement?.from_system === movement.from_system && selectedMovement.to_system === movement.to_system && selectedMovement.kind === movement.kind;
      return <span key={`${movement.from_system}-${movement.to_system}-${movement.kind}`} className="map-traffic-unit"
        data-traffic-unit={movement.kind} data-from={movement.from_system} data-to={movement.to_system} data-selected={selected || undefined} data-warp={usesWarp(movement.from_system, movement.to_system) || undefined} style={coords}>
        {movement.kind === 'ship' ? <Navigation2 size={14} /> : <Users size={14} />}
      </span>;
    })}
  </div>;
}
