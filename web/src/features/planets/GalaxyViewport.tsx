import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { CONNECTIONS, PLANETS } from './demoData';

type MapPoint = { id: string; map: readonly [number, number] };
const demoPoints: MapPoint[] = PLANETS.map((planet) => ({ id: planet.id, map: planet.map }));
const demoConnections: [number, number][] = CONNECTIONS.map(([from, to]) => [from, to]);

export function MapConnections({ points = demoPoints, connections = demoConnections }: { points?: MapPoint[]; connections?: [number, number][] } = {}) {
  return <svg className="planet-map-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {connections.map(([from, to]) => {
      const [x, y] = points[from]!.map;
      const [endX, endY] = points[to]!.map;
      return <line key={`${from}-${to}`} x1={x} y1={y} x2={endX} y2={endY} vectorEffect="non-scaling-stroke" />;
    })}
  </svg>;
}

interface Drag {
  pointer: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

interface TouchPoint { x: number; y: number }
interface Pinch {
  distance: number;
  zoom: number;
  worldX: number;
  worldY: number;
}

export function GalaxyViewport({ center, children, points = demoPoints, connections = demoConnections, widthPercent = 160, heightPercent = 150, compact = false, onViewChange }: { center: readonly [number, number]; children: ReactNode; points?: MapPoint[]; connections?: [number, number][]; widthPercent?: number; heightPercent?: number; compact?: boolean; onViewChange?: (center: readonly [number, number]) => void }) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [zoom, setZoom] = useState(1);
  const zoomValue = useRef(1);
  const zoomCenter = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const touches = useRef(new Map<number, TouchPoint>());
  const touchStart = useRef<TouchPoint | null>(null);
  const pinch = useRef<Pinch | null>(null);
  const suppressClick = useRef(false);
  const [windowRect, setWindowRect] = useState({ left: 0, top: 0, width: 100, height: 100 });

  function syncWindow() {
    const view = viewport.current;
    if (!view) return;
    setWindowRect({
      left: 100 * view.scrollLeft / view.scrollWidth,
      top: 100 * view.scrollTop / view.scrollHeight,
      width: 100 * view.clientWidth / view.scrollWidth,
      height: 100 * view.clientHeight / view.scrollHeight,
    });
    onViewChange?.([(view.scrollLeft + view.clientWidth / 2) / view.scrollWidth * 100, (view.scrollTop + view.clientHeight / 2) / view.scrollHeight * 100]);
  }

  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view) return;
    view.scrollTo(view.scrollWidth * center[0] / 100 - view.clientWidth / 2,
      view.scrollHeight * center[1] / 100 - view.clientHeight / 2);
    syncWindow();
    const observer = new ResizeObserver(syncWindow);
    observer.observe(view);
    return () => observer.disconnect();
  }, [center[0], center[1]]);

  useLayoutEffect(() => {
    const view = viewport.current;
    const target = zoomCenter.current;
    if (view && target) {
      view.scrollTo(target.x * view.scrollWidth - target.offsetX, target.y * view.scrollHeight - target.offsetY);
      zoomCenter.current = null;
      syncWindow();
    }
  }, [zoom]);

  useEffect(() => {
    const view = viewport.current;
    if (!compact || !view) return;
    function zoomWithWheel(event: WheelEvent) {
      if (event.target instanceof Element && event.target.closest('.map-traffic-stack-list')) return;
      event.preventDefault();
      const element = view!;
      const next = Math.min(2.5, Math.max(0.5, zoomValue.current * Math.exp(-event.deltaY * 0.002)));
      if (Math.abs(next - zoomValue.current) < 0.001) return;
      const bounds = element.getBoundingClientRect();
      const offsetX = event.clientX - bounds.left, offsetY = event.clientY - bounds.top;
      zoomCenter.current = { x: (element.scrollLeft + offsetX) / element.scrollWidth, y: (element.scrollTop + offsetY) / element.scrollHeight, offsetX, offsetY };
      zoomValue.current = next;
      setZoom(next);
    }
    view.addEventListener('wheel', zoomWithWheel, { passive: false });
    return () => view.removeEventListener('wheel', zoomWithWheel);
  }, [compact]);

  function changeZoom(next: number) {
    const view = viewport.current;
    const clamped = Math.min(2.5, Math.max(0.5, Math.round(next * 10) / 10));
    if (!view || clamped === zoomValue.current) return;
    zoomCenter.current = {
      x: (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth,
      y: (view.scrollTop + view.clientHeight / 2) / view.scrollHeight,
      offsetX: view.clientWidth / 2, offsetY: view.clientHeight / 2,
    };
    zoomValue.current = clamped;
    setZoom(clamped);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch') {
      const view = event.currentTarget;
      if (touches.current.size === 0) { suppressClick.current = false; touchStart.current = { x: event.clientX, y: event.clientY }; }
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.current.size === 1) drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()];
        const bounds = view.getBoundingClientRect();
        const midpoint = { x: (a!.x + b!.x) / 2 - bounds.left, y: (a!.y + b!.y) / 2 - bounds.top };
        pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, zoom: zoomValue.current,
          worldX: (view.scrollLeft + midpoint.x) / view.scrollWidth, worldY: (view.scrollTop + midpoint.y) / view.scrollHeight };
        suppressClick.current = true;
        drag.current = null;
      }
      return;
    }
    if (event.pointerType === 'mouse') suppressClick.current = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    const view = event.currentTarget;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
    view.setPointerCapture(event.pointerId);
    view.focus({ preventScroll: true });
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch') {
      if (!touches.current.has(event.pointerId)) return;
      const view = event.currentTarget;
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const start = touchStart.current;
      if (start && Math.hypot(start.x - event.clientX, start.y - event.clientY) > 6) suppressClick.current = true;
      if (pinch.current && touches.current.size >= 2) {
        const [a, b] = [...touches.current.values()];
        const bounds = view.getBoundingClientRect();
        const next = Math.min(2.5, Math.max(0.5, pinch.current.zoom * Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.current.distance));
        const offsetX = (a!.x + b!.x) / 2 - bounds.left;
        const offsetY = (a!.y + b!.y) / 2 - bounds.top;
        const target = { x: pinch.current.worldX, y: pinch.current.worldY, offsetX, offsetY };
        if (Math.abs(next - zoomValue.current) > 0.001) {
          zoomCenter.current = target;
          zoomValue.current = next;
          setZoom(next);
        } else {
          view.scrollTo(target.x * view.scrollWidth - offsetX, target.y * view.scrollHeight - offsetY);
        }
      } else if (drag.current?.pointer === event.pointerId && suppressClick.current) {
        view.scrollTo(drag.current.left + drag.current.x - event.clientX, drag.current.top + drag.current.y - event.clientY);
      }
      return;
    }
    const start = drag.current;
    if (start?.pointer !== event.pointerId) return;
    event.currentTarget.scrollTo(start.left + start.x - event.clientX, start.top + start.y - event.clientY);
  }

  function stopDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch') {
      touches.current.delete(event.pointerId);
      pinch.current = null;
      const remaining = [...touches.current.entries()][0];
      if (remaining) {
        const [pointer, point] = remaining;
        drag.current = { pointer, x: point.x, y: point.y, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop };
        touchStart.current = point;
      } else { drag.current = null; touchStart.current = null; }
      return;
    }
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }

  function moveFromMinimap(event: PointerEvent<HTMLButtonElement>) {
    const view = viewport.current;
    if (!view) return;
    const target = event.currentTarget;
    const bounds = target.getBoundingClientRect();
    const x = (event.clientX - bounds.left - target.clientLeft) / target.clientWidth;
    const y = (event.clientY - bounds.top - target.clientTop) / target.clientHeight;
    view.scrollTo(view.scrollWidth * x - view.clientWidth / 2, view.scrollHeight * y - view.clientHeight / 2);
  }

  function panWithKeys(event: KeyboardEvent<HTMLButtonElement>) {
    const offsets: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const offset = offsets[event.key];
    const view = viewport.current;
    if (!offset || !view) return;
    event.preventDefault();
    view.scrollBy(offset[0] * view.clientWidth / 4, offset[1] * view.clientHeight / 4);
  }

  return (
    <>
      <div ref={viewport} role="region" aria-label={compact ? 'Pannable compact galaxy map' : 'Pannable galaxy map'} aria-description={compact ? 'Drag to pan. Pinch, use the mouse wheel, or press plus and minus to zoom.' : undefined} tabIndex={0}
        className="planet-map-viewport" onScroll={syncWindow}
        onPointerDown={startDrag} onPointerMove={pan} onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}
        onKeyDown={(event) => { if (compact && event.target === event.currentTarget && (event.key === '+' || event.key === '=' || event.key === '-')) { event.preventDefault(); changeZoom(zoomValue.current + (event.key === '-' ? -0.2 : 0.2)); } }}
        onClickCapture={(event) => { if (suppressClick.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; } }}>
        <div className="planet-map-world-size" style={{ width: `${widthPercent * zoom}%`, height: `${heightPercent * zoom}%` }}>
          <div className="planet-map-world-space" style={{ width: `${100 / zoom}%`, height: `${100 / zoom}%`, transform: `scale(${zoom})` }}>{children}</div>
        </div>
      </div>
      {!compact && <div className="planet-map-zoom" role="group" aria-label="Galaxy zoom">
        <Button type="button" variant="secondary" size="sm" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => changeZoom(zoom - 0.2)}>−</Button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <Button type="button" variant="secondary" size="sm" aria-label="Zoom in" disabled={zoom >= 2.5} onClick={() => changeZoom(zoom + 0.2)}>+</Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => changeZoom(1)}>Reset</Button>
      </div>}
      {!compact && <button type="button" className="planet-minimap" aria-label="Galaxy minimap"
        aria-description="Click or drag to move the map. Use arrow keys to pan."
        onKeyDown={panWithKeys}
        onClick={(event) => {
          if (event.detail !== 0) return;
          const view = viewport.current;
          view?.scrollTo((view.scrollWidth - view.clientWidth) / 2, (view.scrollHeight - view.clientHeight) / 2);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          moveFromMinimap(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) moveFromMinimap(event);
        }}>
        <span className="planet-minimap-contents" aria-hidden="true">
          <MapConnections points={points} connections={connections} />
          {points.map((planet) =>
            <span key={planet.id} className="planet-minimap-node" style={{ left: `${planet.map[0]}%`, top: `${planet.map[1]}%` }} />)}
          <span data-testid="galaxy-view-window" className="planet-minimap-window" style={{
            left: `${windowRect.left}%`, top: `${windowRect.top}%`,
            width: `${windowRect.width}%`, height: `${windowRect.height}%`,
          }} />
        </span>
      </button>}
    </>
  );
}
