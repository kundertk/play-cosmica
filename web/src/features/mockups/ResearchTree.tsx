import { useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import techData from '../../../../Data/tech.csv?raw';
import './research-tree.css';

type Technology = { id: string; name: string; x: number; y: number; prerequisites: string[]; requiredPrerequisites: number; cost: number; description: string };

const technologies: Technology[] = techData.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map((line) => {
  const [id, name, x, y, , prerequisites, requiredPrerequisites, cost, , , description] = line.split('|');
  return { id: id!, name: name!, x: Number(x), y: Number(y), prerequisites: prerequisites!.match(/\d+/g) ?? [], requiredPrerequisites: Number(requiredPrerequisites), cost: Number(cost), description: description! };
});
const byId = new Map(technologies.map((tech) => [tech.id, tech]));
const completed = new Set(['0']);
const demoProgress: Record<string, number> = { '0': 100, '2': 20 };
const NODE_WIDTH = 150;
const NODE_HEIGHT = 50;
const COLUMN = 185;
const ROW = 70;
const PADDING = 35;
const width = (Math.max(...technologies.map((tech) => tech.x)) + 1) * COLUMN;
const height = (Math.max(...technologies.map((tech) => tech.y)) + 1) * ROW;
const xPosition = (tech: Technology) => PADDING + (tech.x - 1) * COLUMN;
const yPosition = (tech: Technology) => PADDING + (tech.y - 1) * ROW;

export function ResearchTree({ addOrder, orders }: {
  addOrder: (description: string, research: { technologyId: string; points: number }) => void;
  orders: { research?: { technologyId: string; points: number } }[];
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; left: number; top: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState('2');
  const [amount, setAmount] = useState(() => String(orders.find((order) => order.research?.technologyId === '2')?.research?.points ?? 0));
  const [notice, setNotice] = useState('');
  const selected = byId.get(selectedId)!;
  const allocated = (id: string) => orders.reduce((sum, order) => sum + (order.research?.technologyId === id ? order.research.points : 0), 0);
  const maximum = Math.max(0, selected.cost - (demoProgress[selected.id] ?? 0));
  const available = (tech: Technology) => tech.prerequisites.filter((id) => completed.has(id)).length >= tech.requiredPrerequisites;
  const links = useMemo(() => technologies.flatMap((tech) => tech.prerequisites.flatMap((id) => {
    const prerequisite = byId.get(id);
    return prerequisite && prerequisite.id !== tech.id ? [{ from: prerequisite, to: tech }] : [];
  })), []);

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    const view = event.currentTarget;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
    view.setPointerCapture(event.pointerId);
    view.focus({ preventScroll: true });
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start?.pointer === event.pointerId) event.currentTarget.scrollTo(start.left + start.x - event.clientX, start.top + start.y - event.clientY);
  }

  function changeZoom(next: number) {
    const view = viewport.current;
    const adjusted = Math.min(1.5, Math.max(0.5, next));
    if (view) {
      const centerX = (view.scrollLeft + view.clientWidth / 2) / zoom;
      const centerY = (view.scrollTop + view.clientHeight / 2) / zoom;
      requestAnimationFrame(() => view.scrollTo(centerX * adjusted - view.clientWidth / 2, centerY * adjusted - view.clientHeight / 2));
    }
    setZoom(adjusted);
  }

  return <div className="space-y-4">
    <div><h1 className="text-xl font-semibold">Research</h1><p className="text-sm text-muted-foreground">Select a technology to inspect its prerequisites and allocate research. Scroll to explore the tree.</p></div>
    <div className="flex flex-wrap gap-3 text-xs" aria-label="Research status legend"><span className="research-legend-complete">Completed</span><span className="research-legend-available">Available</span><span className="research-legend-progress">In progress</span><span className="research-legend-locked">Locked</span></div>
    <div className="flex items-center gap-2" aria-label="Tree zoom"><Button size="sm" variant="outline" onClick={() => changeZoom(zoom - 0.1)} disabled={zoom <= 0.5} aria-label="Zoom out">−</Button><span className="text-sm tabular-nums">{Math.round(zoom * 100)}%</span><Button size="sm" variant="outline" onClick={() => changeZoom(zoom + 0.1)} disabled={zoom >= 1.5} aria-label="Zoom in">+</Button><Button size="sm" variant="ghost" onClick={() => changeZoom(1)}>Reset zoom</Button></div>
    <div className="research-layout">
      <div ref={viewport} className="research-viewport" role="region" aria-label="Technology tree" aria-description="Drag to pan. Use the zoom controls to change scale." tabIndex={0} onPointerDown={startPan} onPointerMove={pan} onLostPointerCapture={() => { drag.current = null; }}>
        <div style={{ width: width * zoom, height: height * zoom }}>
        <div className="research-canvas" style={{ width, height, transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
          <svg className="research-links" width={width} height={height} aria-hidden="true">
            {links.map(({ from, to }) => <line key={`${from.id}-${to.id}`} x1={xPosition(from) + NODE_WIDTH} y1={yPosition(from) + NODE_HEIGHT / 2} x2={xPosition(to)} y2={yPosition(to) + NODE_HEIGHT / 2} />)}
          </svg>
          {technologies.map((tech) => {
            const progress = demoProgress[tech.id] ?? 0;
            const currentOrder = allocated(tech.id);
            const chance = Math.floor((progress + currentOrder) / tech.cost * 100);
            const status = completed.has(tech.id) ? 'complete' : progress > 0 ? 'progress' : available(tech) ? 'available' : 'locked';
            return <button key={tech.id} type="button" className={`research-node research-node-${status}`} style={{ left: xPosition(tech), top: yPosition(tech), width: NODE_WIDTH, height: NODE_HEIGHT }} aria-label={`${tech.name} ${status === 'complete' ? 'Completed' : status === 'progress' ? 'In progress' : status === 'available' ? 'Available' : 'Locked'}`} aria-description={`${progress} of ${tech.cost} points${currentOrder > 0 ? `, ${currentOrder} ordered, ${chance}% success` : ''}`} aria-pressed={selectedId === tech.id} onClick={() => { setSelectedId(tech.id); setAmount(String(allocated(tech.id))); setNotice(''); }}><span>{tech.name}</span><small>{progress} / {tech.cost} points</small>{currentOrder > 0 && <small className="research-allocation">+{currentOrder} ordered · {chance}% success</small>}</button>;
          })}
        </div>
        </div>
      </div>
      <aside className="research-details" aria-label="Technology details">
        <h2>{selected.name}</h2><p>{selected.description}</p><p>{completed.has(selected.id) ? 'Completed' : available(selected) ? 'Available for research' : 'Locked'}</p><p>Accumulated: {demoProgress[selected.id] ?? 0} / {selected.cost} points</p><p>Current order: {allocated(selected.id)} points</p>{allocated(selected.id) > 0 && <p>Success chance: {Math.floor(((demoProgress[selected.id] ?? 0) + allocated(selected.id)) / selected.cost * 100)}%</p>}
        {selected.id !== '0' && <div><h3>Prerequisites</h3><p>{selected.requiredPrerequisites} required</p><ul>{selected.prerequisites.map((id) => <li key={id}>{byId.get(id)?.name ?? id}{completed.has(id) ? ' · completed' : ''}</li>)}</ul></div>}
        {!completed.has(selected.id) && available(selected) && <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); addOrder(`Research: ${selected.name} · ${amount} points`, { technologyId: selected.id, points: Number(amount) }); setNotice(Number(amount) === 0 ? 'Research allocation removed.' : 'Research allocation updated.'); }}><Field label="Research points" htmlFor="research-points"><Input id="research-points" type="number" min="0" max={maximum} step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field><div className="research-increments" role="group" aria-label="Add research points">{[10, 30, 50].map((step) => <Button key={step} type="button" variant="outline" size="lg" onClick={() => setAmount(String(Math.min(maximum, (Number(amount) || 0) + step)))}>+{step}</Button>)}</div><Button type="button" variant="ghost" onClick={() => setAmount('0')}>Clear</Button><Button type="submit" size="lg">Set allocation</Button></form>}
        <p role="status">{notice}</p>
      </aside>
    </div>
  </div>;
}
