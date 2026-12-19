import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Layers3, Navigation2 } from 'lucide-react';
import type { GalaxyMap } from '@/api/client';
import { TradeArrow, TRADE_COLORS } from '@/features/planets/TradeArrow';
import { tradeResources } from './MapTrafficAnimation';
import type { MapMovement } from './GalaxyMapContent';
import { formatResource } from './formatResource';

type MapPoint = { id: string; map: readonly [number, number] };
type Bounds = { x: number; y: number; width: number; height: number };
type Marker = { key: string; from: string; to: string; label: string; details: string; colors: string[]; selected: boolean; route?: GalaxyMap['trade_routes'][number]; movement?: MapMovement };
type Cluster = { id: string; x: number; y: number; connection: string; items: Marker[] };
export type HoverTraffic = { from: string; to: string; color: string };

/** Groups nearby orders into a local, accessible stack without moving them far from their routes. */
export function MapTrafficMarkers({ galaxy, points, selectedRouteId, selectedMovement, choosing, onRoute, onMovement, onHoverOrders }: {
  galaxy: GalaxyMap; points: MapPoint[]; selectedRouteId: string | null; selectedMovement: MapMovement | null;
  choosing: boolean; onRoute: (id: string) => void; onMovement?: (movement: MapMovement) => void; onHoverOrders: (orders: HoverTraffic[]) => void;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ width: number; height: number; planets: Bounds[] }>({ width: 0, height: 0, planets: [] });
  const [open, setOpen] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [placement, setPlacement] = useState<{ id: string; above: boolean; maxHeight: number; maxWidth: number; shift: number } | null>(null);
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const nodes = [...(layer.parentElement?.querySelectorAll<HTMLElement>('.planet-map-node') ?? [])];
    const observer = new ResizeObserver(() => {
      const rect = layer.getBoundingClientRect(), width = layer.offsetWidth, height = layer.offsetHeight;
      if (!rect.width || !rect.height || !width || !height) return;
      const scaleX = width / rect.width, scaleY = height / rect.height;
      const planets = nodes.map((node) => {
        const box = node.getBoundingClientRect();
        const symbols = node.dataset.systemId ? layer.parentElement?.querySelector<HTMLElement>(`.planet-map-symbols[data-system-id="${CSS.escape(node.dataset.systemId)}"]`)?.getBoundingClientRect() : undefined;
        const left = symbols ? Math.min(box.left, symbols.left) : box.left, right = symbols ? Math.max(box.right, symbols.right) : box.right;
        const top = symbols ? Math.min(box.top, symbols.top) : box.top, bottom = symbols ? Math.max(box.bottom, symbols.bottom) : box.bottom;
        return { x: ((left + right) / 2 - rect.left) * scaleX, y: ((top + bottom) / 2 - rect.top) * scaleY,
          width: (right - left) * scaleX + 8, height: (bottom - top) * scaleY + 8 };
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
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!open || !layer) return;
    const stack = layer.querySelector<HTMLElement>(`[data-traffic-stack-id="${CSS.escape(open)}"]`);
    const list = stack?.querySelector<HTMLElement>('.map-traffic-stack-list');
    const trigger = stack?.querySelector<HTMLElement>('.map-traffic-stack-trigger');
    const viewport = layer.closest<HTMLElement>('.planet-map-viewport');
    if (!list || !trigger || !viewport) return;
    const mapBox = viewport.getBoundingClientRect(), triggerBox = trigger.getBoundingClientRect(), listBox = list.getBoundingClientRect();
    const layerBox = layer.getBoundingClientRect();
    const scaleX = layer.offsetWidth / layerBox.width, scaleY = layer.offsetHeight / layerBox.height;
    const below = mapBox.bottom - triggerBox.bottom - 5, aboveSpace = triggerBox.top - mapBox.top - 5;
    const above = aboveSpace > below;
    const maxWidth = Math.max(32, Math.min(288, (mapBox.width - 10) * scaleX));
    const listWidth = Math.min(listBox.width, maxWidth / scaleX);
    const naturalLeft = (triggerBox.left + triggerBox.right - listWidth) / 2;
    const shift = (Math.max(0, mapBox.left + 5 - naturalLeft) - Math.max(0, naturalLeft + listWidth - mapBox.right + 5)) * scaleX;
    setPlacement({ id: open, above, maxHeight: Math.max(32, Math.min(224, (above ? aboveSpace : below) * scaleY)), maxWidth, shift });
  }, [open, layout]);
  useEffect(() => {
    if (!open) return;
    function close(event: PointerEvent) {
      if (!(event.target instanceof Element) || !event.target.closest(`[data-traffic-stack-id="${CSS.escape(open!)}"]`)) { setPinned(null); setOpen(null); }
    }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') { setPinned(null); setOpen(null); } }
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', escape); };
  }, [open]);
  useEffect(() => { if (choosing) { setOpen(null); setPinned(null); onHoverOrders([]); } }, [choosing]);

  const names = new Map(galaxy.systems.map((system) => [system.id, system.name]));
  const name = (id: string) => names.get(id) ?? id;
  const markers: Marker[] = [
    ...galaxy.trade_routes.map((route): Marker => {
      const resources = tradeResources(route, galaxy);
      const details = route.kind === 'GEN' ? 'All production' : resources.map((resource) => `${formatResource(route[resource])} ${{ alloy: 'Alloy', energy_crystals: 'Energy Crystals', intelligent_arrays: 'Intelligent Arrays' }[resource]}`).join(', ');
      return { key: `trade:${route.id}`, from: route.from_system, to: route.to_system, route,
        label: `Trade route from ${name(route.from_system)} to ${name(route.to_system)}`,
        details: `${details || 'No current resources'} · ${route.one_time ? 'One time' : 'Every turn'}`,
        colors: resources.map((resource) => TRADE_COLORS[resource]), selected: selectedRouteId === route.id };
    }),
    ...(galaxy.unit_movements ?? []).map((movement): Marker => ({ key: `movement:${movement.from_system}:${movement.to_system}:${movement.kind}`,
      from: movement.from_system, to: movement.to_system, movement,
      label: `${movement.count} ${movement.kind === 'ship' ? 'ships' : 'regiments'} ordered from ${name(movement.from_system)} to ${name(movement.to_system)}`,
      details: `${name(movement.from_system)} → ${name(movement.to_system)}`,
      colors: [movement.kind === 'ship' ? '#85e2bb' : '#d4a7ff'],
      selected: selectedMovement?.from_system === movement.from_system && selectedMovement.to_system === movement.to_system && selectedMovement.kind === movement.kind })),
  ].sort((a, b) => a.key.localeCompare(b.key));
  const clusters: Cluster[] = [];
  const overlap = (x: number, y: number, box: Bounds) => Math.abs(x - box.x) < (42 + box.width) / 2 && Math.abs(y - box.y) < (42 + box.height) / 2;
  for (const marker of markers) {
    const from = points.find((point) => point.id === marker.from), to = points.find((point) => point.id === marker.to);
    if (!from || !to || !layout.width || !layout.height) continue;
    const pair = [marker.from, marker.to].sort(), connection = JSON.stringify(pair);
    const start = marker.from === pair[0] ? from : to, end = marker.from === pair[0] ? to : from;
    const dx = (end.map[0] - start.map[0]) * layout.width / 100, dy = (end.map[1] - start.map[1]) * layout.height / 100;
    const length = Math.hypot(dx, dy) || 1;
    let x = 0, y = 0, found = false;
    for (const offset of [0, 24, -24, 48, -48, 72, -72]) {
      for (const t of [.5, .4, .6, .3, .7, .2, .8]) {
        x = start.map[0] * layout.width / 100 + dx * t - dy / length * offset;
        y = start.map[1] * layout.height / 100 + dy * t + dx / length * offset;
        if (!layout.planets.some((planet) => overlap(x, y, planet))) { found = true; break; }
      }
      if (found) break;
    }
    const nearby = clusters.find((cluster) => cluster.connection === connection || (Math.abs(cluster.x - x) < 52 && Math.abs(cluster.y - y) < 52));
    if (nearby) nearby.items.push(marker);
    else clusters.push({ id: marker.key, x, y, connection, items: [marker] });
  }
  function activate(marker: Marker) {
    setOpen(null); setPinned(null); onHoverOrders([]);
    if (marker.route) onRoute(marker.route.id);
    else if (marker.movement) onMovement?.(marker.movement);
  }
  function highlight(items: Marker[]) {
    onHoverOrders(items.map((item) => ({ from: item.from, to: item.to, color: item.colors.length === 1 ? item.colors[0]! : '#f3d77c' })));
  }
  function icon(marker: Marker) {
    const from = points.find((point) => point.id === marker.from)!, to = points.find((point) => point.id === marker.to)!;
    const dx = to.map[0] - from.map[0], dy = to.map[1] - from.map[1];
    return marker.route ? <TradeArrow resources={tradeResources(marker.route, galaxy)} angle={`rotate(atan2(${dy}cqh, ${dx}cqw))`} />
      : <><Navigation2 size={14} aria-hidden="true" style={{ transform: `rotate(calc(atan2(${dy}cqh, ${dx}cqw) + 90deg))` }} /><span>{marker.movement?.count}</span></>;
  }
  return <div ref={layerRef} className="planet-map-trade-layer planet-map-movement-layer">
    {clusters.map((cluster) => {
      const pos = { left: `${cluster.x}px`, top: `${cluster.y}px` };
      if (cluster.items.length === 1) {
        const item = cluster.items[0]!;
        const props = { key: item.key, className: item.route ? 'planet-map-route' : 'planet-map-movement', style: pos, 'aria-label': item.label, title: item.route ? item.details : item.label,
          onPointerEnter: (event: React.PointerEvent) => { if (event.pointerType === 'mouse' && !choosing) highlight([item]); },
          onPointerLeave: (event: React.PointerEvent) => { if (event.pointerType === 'mouse') onHoverOrders([]); },
          onFocus: () => { if (!choosing) highlight([item]); }, onBlur: () => onHoverOrders([]) };
        if (item.movement && !onMovement) return <span {...props} role="img">{icon(item)}</span>;
        return <button {...props} type="button" disabled={choosing} aria-pressed={item.selected} aria-description={item.route ? item.details : undefined} data-one-time={item.route?.one_time || undefined} onClick={() => activate(item)}>{icon(item)}</button>;
      }
      const expanded = open === cluster.id;
      const selected = cluster.items.some((item) => item.selected);
      const hasTrade = cluster.items.some((item) => item.route);
      const hasMovement = cluster.items.some((item) => item.movement);
      const stackLabel = `${cluster.items.length} ${hasTrade && hasMovement ? 'trade and movement orders' : hasTrade ? 'trade routes' : 'movement orders'}`;
      return <div key={cluster.id} className="map-traffic-stack" data-traffic-stack-id={cluster.id} data-expanded={expanded || undefined} style={pos}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse' && !choosing) { setOpen(cluster.id); highlight(cluster.items); } }}
        onPointerLeave={(event) => { if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) { onHoverOrders([]); if (pinned !== cluster.id) setOpen(null); } }}
        onFocus={(event) => { if (!choosing) { setOpen(cluster.id); if (event.target === event.currentTarget.querySelector('.map-traffic-stack-trigger')) highlight(cluster.items); } }}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { onHoverOrders([]); if (pinned !== cluster.id) setOpen(null); } }}>
        <button type="button" className="map-traffic-stack-trigger" disabled={choosing} aria-label={stackLabel} aria-expanded={expanded} data-selected={selected || undefined}
          onClick={() => { if (pinned === cluster.id) { setPinned(null); setOpen(null); } else { setPinned(cluster.id); setOpen(cluster.id); } }}>
          <Layers3 size={15} aria-hidden="true" /><strong>{cluster.items.length}</strong><span className="map-traffic-stack-colors" aria-hidden="true">{[...new Set(cluster.items.flatMap((item) => item.colors))].map((color) => <i key={color} style={{ background: color }} />)}</span>
        </button>
        {expanded && <div className="map-traffic-stack-list" role="group" aria-label="Orders in stack" style={placement?.id === cluster.id ? { top: placement.above ? 'auto' : '100%', bottom: placement.above ? '100%' : 'auto', maxHeight: `${placement.maxHeight}px`, minWidth: `${Math.min(224, placement.maxWidth)}px`, maxWidth: `${placement.maxWidth}px`, left: `calc(50% + ${placement.shift}px)` } : undefined} onPointerDown={(event) => event.stopPropagation()} onPointerMove={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()}>{cluster.items.map((item) => <button key={item.key} type="button" aria-label={item.label} aria-description={item.route ? item.details : undefined} aria-pressed={item.selected} data-one-time={item.route?.one_time || undefined} disabled={!!item.movement && !onMovement} onPointerEnter={(event) => { if (event.pointerType === 'mouse') highlight([item]); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') highlight(cluster.items); }} onFocus={() => highlight([item])} onClick={() => activate(item)}>
          <span className={item.route ? 'map-traffic-stack-route-icon' : 'map-traffic-stack-movement-icon'}>{icon(item)}</span><span><strong>{item.movement ? `${item.movement.count} ${item.movement.kind === 'ship' ? 'ships' : 'regiments'}` : `${name(item.from)} → ${name(item.to)}`}</strong><small>{item.details}</small></span>
        </button>)}</div>}
      </div>;
    })}
  </div>;
}
