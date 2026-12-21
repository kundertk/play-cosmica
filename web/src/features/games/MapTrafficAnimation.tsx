import { useEffect, useRef, useState } from 'react';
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
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 100, height: 100 });
  useEffect(() => {
    const element = layer.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width && entry.contentRect.height) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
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
  function curvedRoute(ids: string[]) {
    const stops = ids.map((id) => points.find((point) => point.id === id));
    if (stops.some((point) => !point)) return undefined;
    return stops.slice(1).reduce((d, point, index) => {
      const [px1, py1] = stops[index]!.map, [px2, py2] = point!.map;
      const x1 = px1 * size.width / 100, y1 = py1 * size.height / 100;
      const x2 = px2 * size.width / 100, y2 = py2 * size.height / 100;
      // Each curve ends at the next planet, so the moving marker visits every stop.
      return `${d} Q ${(x1 + x2) / 2 - (y2 - y1) * .14} ${(y1 + y2) / 2 + (x2 - x1) * .14} ${x2} ${y2}`;
    }, `M ${stops[0]!.map[0] * size.width / 100} ${stops[0]!.map[1] * size.height / 100}`);
  }
  return <div ref={layer} className="planet-map-traffic-animation" aria-hidden="true">
    {galaxy.trade_routes.flatMap((route) => {
      const ids = route.multi_hop && (route.path?.length ?? 0) > 1 ? route.path! : [route.from_system, route.to_system];
      const curve = route.multi_hop && ids.length > 2 ? curvedRoute(ids) : undefined;
      if (curve) {
        const selected = route.id === selectedRouteId;
        const resources = tradeResources(route, galaxy);
        const color = resources.length === 1 ? TRADE_COLORS[resources[0]!] : '#f3d77c';
        return [<svg key={route.id} className="map-traffic-multihop" viewBox={`0 0 ${size.width} ${size.height}`} data-multihop-route={route.id} data-path={ids.join(',')} data-selected={selected || undefined}>
          <path d={curve} className="map-traffic-multihop-arc" data-selected={selected || undefined} style={selected ? { stroke: color } : undefined} vectorEffect="non-scaling-stroke" />
          {tradeResources(route, galaxy).map((resource, index) => <circle key={resource} r={selected ? '4.4' : '3.2'} fill={TRADE_COLORS[resource]} data-traffic-resource={resource}>
            <animateMotion path={curve} dur={selected ? '8s' : '20s'} begin={`${-index * 2}s`} repeatCount="indefinite" />
          </circle>)}
        </svg>];
      }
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
