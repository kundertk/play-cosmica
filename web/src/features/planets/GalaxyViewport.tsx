import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { CONNECTIONS, PLANETS } from './demoData';

export function MapConnections() {
  return CONNECTIONS.map(([from, to]) => {
    const [x, y] = PLANETS[from]!.map;
    const [endX, endY] = PLANETS[to]!.map;
    return <span key={from} className="planet-map-link" style={{
      left: `${Math.min(x, endX)}%`, top: `${Math.min(y, endY)}%`,
      width: `${Math.abs(endX - x)}%`, height: `${Math.abs(endY - y)}%`,
      transform: endY < y ? 'scaleY(-1)' : undefined,
    }} />;
  });
}

interface Drag {
  pointer: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

export function GalaxyViewport({ center, children }: { center: readonly [number, number]; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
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
  }, [center]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    const view = event.currentTarget;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
    view.setPointerCapture(event.pointerId);
    view.focus({ preventScroll: true });
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start?.pointer !== event.pointerId) return;
    event.currentTarget.scrollTo(start.left + start.x - event.clientX, start.top + start.y - event.clientY);
  }

  function stopDrag(event: PointerEvent<HTMLDivElement>) {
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
      <div ref={viewport} role="region" aria-label="Pannable galaxy map" tabIndex={0}
        className="planet-map-viewport" onScroll={syncWindow}
        onPointerDown={startDrag} onPointerMove={pan} onLostPointerCapture={stopDrag}>
        <div className="planet-map-world-space">{children}</div>
      </div>
      <button type="button" className="planet-minimap" aria-label="Galaxy minimap"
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
          <MapConnections />
          {PLANETS.map((planet) =>
            <span key={planet.id} className="planet-minimap-node" style={{ left: `${planet.map[0]}%`, top: `${planet.map[1]}%` }} />)}
          <span data-testid="galaxy-view-window" className="planet-minimap-window" style={{
            left: `${windowRect.left}%`, top: `${windowRect.top}%`,
            width: `${windowRect.width}%`, height: `${windowRect.height}%`,
          }} />
        </span>
      </button>
    </>
  );
}
