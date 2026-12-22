import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { QuickAdjust } from '@/components/game/QuickAdjust';
import { Field, Input } from '@/components/ui/input';
import { ApiError } from '@/api/client';
import type { Research } from '@/api/client';
import { errorText } from '@/lib/useAsync';
import techData from '../../../../Data/tech.csv?raw';
import { unlocksForTechnology } from '@/features/reference/gameReference';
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
// The engine rolls 1–100 and succeeds when the roll is >= 100 - the
// accumulated percentage. That inclusive comparison adds one percentage point.
const successChance = (points: number, cost: number) => Math.min(100, Math.floor(points / cost * 100) + 1);

export function ResearchTree({ addOrder, orders = [], research, income, onAllocate, onSetTarget, pendingKey, readOnly = false }: {
  addOrder?: (description: string, research: { technologyId: string; points: number }) => void;
  orders?: { research?: { technologyId: string; points: number } }[];
  research?: Research;
  income?: { centers: number; points: number };
  onAllocate?: (technologyId: string, points: number, signal?: AbortSignal) => Promise<Research>;
  pendingKey?: string;
  onSetTarget?: (technologyIds: string[]) => Promise<Research>;
  readOnly?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const researchInput = useRef<HTMLInputElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; left: number; top: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState('2');
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [amount, setAmount] = useState(() => String(research?.technologies.find((tech) => tech.id === '2')?.ordered_points ?? orders.find((order) => order.research?.technologyId === '2')?.research?.points ?? 0));
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const committed = useRef(research);
  const pending = useRef(new Map<string, number>());
  const saving = useRef(false);
  const activeRequest = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, render] = useState(0);
  const centered = useRef(false);
  const [saveStatus, setSaveStatus] = useState('');
  const [targetBusy, setTargetBusy] = useState(false);
  const [needsRetry, setNeedsRetry] = useState(false);
  function storePending() {
    if (!pendingKey) return;
    try {
      if (pending.current.size) sessionStorage.setItem(pendingKey, JSON.stringify([...pending.current]));
      else sessionStorage.removeItem(pendingKey);
    } catch { /* Browser storage may be unavailable. */ }
  }
  useEffect(() => {
    if (!pendingKey) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(pendingKey) ?? '[]');
      if (Array.isArray(saved)) for (const row of saved) {
        if (Array.isArray(row) && typeof row[0] === 'string' && byId.has(row[0]) && Number.isInteger(row[1]) && row[1] >= 0) pending.current.set(row[0], row[1]);
      }
      if (pending.current.size) {
        setNeedsRetry(true);
        setError('Unsaved research changes were recovered in this browser. Check the current round and retry or discard them; a previous request may have reached the server.');
        render((n) => n + 1);
      }
    } catch { /* Ignore invalid saved data. */ }
    return () => { activeRequest.current?.abort(); if (timer.current) clearTimeout(timer.current); };
  }, [pendingKey]);
  useEffect(() => {
    if (!saving.current && pending.current.size === 0) { committed.current = research; render((n) => n + 1); }
  }, [research]);
  useEffect(() => {
    if (!onAllocate) return;
    const warnUnload = (event: BeforeUnloadEvent) => {
      if (saving.current || pending.current.size) { event.preventDefault(); event.returnValue = ''; }
    };
    const warnNavigation = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest('a[href]');
      if (link && (saving.current || pending.current.size) && !window.confirm('Research changes have not been confirmed. Leave and keep them in this browser for review?')) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', warnUnload);
    document.addEventListener('click', warnNavigation, true);
    return () => { window.removeEventListener('beforeunload', warnUnload); document.removeEventListener('click', warnNavigation, true); };
  }, [onAllocate]);
  const base = committed.current;
  const targets = base?.target_ids ?? (base?.target_id ? [base.target_id] : []);
  const state = new Map(base?.technologies.map((tech) => [tech.id, tech]));
  const remainingPoints = base ? Math.max(0, base.available_points - [...pending.current].reduce((sum, [id, points]) => sum + points - (state.get(id)?.ordered_points ?? 0), 0)) : 0;
  const completedIds = base ? new Set(base.technologies.filter((tech) => tech.completed).map((tech) => tech.id)) : completed;
  const progressFor = (id: string) => base ? state.get(id)?.current_points ?? 0 : demoProgress[id] ?? 0;
  const selected = byId.get(selectedId)!;
  const allocated = (id: string) => base ? pending.current.get(id) ?? state.get(id)?.ordered_points ?? 0 : orders.reduce((sum, order) => sum + (order.research?.technologyId === id ? order.research.points : 0), 0);
  const currentPoints = onAllocate ? allocated(selected.id) : Number(amount) || 0;
  const selectedChance = currentPoints > 0 ? successChance(progressFor(selected.id) + currentPoints, selected.cost) : 0;
  const researchStep = Math.max(1, Math.ceil(selected.cost * 0.1));
  const remaining = Math.max(0, selected.cost - progressFor(selected.id));
  const maximum = base ? Math.min(remaining, Math.max(0, remainingPoints + allocated(selected.id))) : remaining;
  useEffect(() => {
    setAmount((current) => current === '' ? current : String(Math.min(maximum, Math.max(0, Number(current) || 0))));
  }, [maximum]);
  const available = (tech: Technology) => tech.prerequisites.filter((id) => completedIds.has(id)).length >= tech.requiredPrerequisites;
  useEffect(() => {
    if (!research || centered.current) return;
    const active = research.technologies.filter((tech) => !tech.completed && tech.ordered_points > 0 && byId.has(tech.id));
    const inProgress = research.technologies.filter((tech) => !tech.completed && tech.current_points > 0 && byId.has(tech.id));
    const targets = active.length ? active : inProgress;
    if (!targets.length) { centered.current = true; return; }
    centered.current = true;
    const first = byId.get(targets[0]!.id)!;
    setSelectedId(first.id);
    setAmount(String(targets[0]!.ordered_points));
    requestAnimationFrame(() => {
      const view = viewport.current;
      if (!view) return;
      const nodes = targets.map((tech) => byId.get(tech.id)!);
      const minX = Math.min(...nodes.map(xPosition)), maxX = Math.max(...nodes.map(xPosition)) + NODE_WIDTH;
      const minY = Math.min(...nodes.map(yPosition)), maxY = Math.max(...nodes.map(yPosition)) + NODE_HEIGHT;
      const centerX = maxX - minX <= view.clientWidth ? (minX + maxX) / 2 : xPosition(first) + NODE_WIDTH / 2;
      const centerY = maxY - minY <= view.clientHeight ? (minY + maxY) / 2 : yPosition(first) + NODE_HEIGHT / 2;
      view.scrollTo(centerX - view.clientWidth / 2, centerY - view.clientHeight / 2);
    });
  }, [research]);
  async function flush() {
    if (saving.current || !onAllocate) return;
    saving.current = true;
    setNeedsRetry(false);
    setError('');
    while (pending.current.size) {
      const [id, points] = pending.current.entries().next().value!;
      const controller = new AbortController();
      activeRequest.current = controller;
      const deadline = window.setTimeout(() => controller.abort(), 15000);
      try {
        const result = await onAllocate(id, points, controller.signal);
        committed.current = result;
        if (pending.current.get(id) === points) pending.current.delete(id);
        storePending();
        setSaveStatus(pending.current.size ? `Saving ${pending.current.size} ${pending.current.size === 1 ? 'change' : 'changes'}…` : 'Saved');
        if (!pending.current.size) setNotice('');
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          if (pending.current.get(id) === points) pending.current.delete(id);
          storePending();
          setError(`Could not save ${byId.get(id)?.name ?? 'research'}: ${errorText(err)}. The allocation was restored.`);
        } else {
          setNeedsRetry(true);
          setError(`Could not confirm ${byId.get(id)?.name ?? 'research'} was saved. The change is kept in this browser; the server may already have received it. Retry or discard it after checking the current round.`);
          setSaveStatus('Not confirmed');
          break;
        }
        setNotice('');
        setSaveStatus('');
      } finally {
        window.clearTimeout(deadline);
        if (activeRequest.current === controller) activeRequest.current = null;
        render((n) => n + 1);
      }
    }
    saving.current = false;
  }
  function allocate(id: string, points: number, debounce = false) {
    if (!onAllocate) return;
    pending.current.set(id, points);
    storePending();
    setError(''); setSaveStatus(`Saving ${pending.current.size} ${pending.current.size === 1 ? 'change' : 'changes'}…`); render((n) => n + 1);
    if (timer.current) clearTimeout(timer.current);
    if (debounce) timer.current = setTimeout(() => { timer.current = null; void flush(); }, 350);
    else void flush();
  }
  function spreadAvailable() {
    if (!base || !onAllocate) return;
    let points = remainingPoints;
    const targets = technologies.filter((tech) => state.has(tech.id) && !completedIds.has(tech.id) && available(tech))
      .map((tech) => ({ id: tech.id, value: allocated(tech.id), limit: Math.max(0, tech.cost - progressFor(tech.id)) }))
      .filter((target) => target.value < target.limit);
    while (points > 0 && targets.some((target) => target.value < target.limit)) {
      const active = targets.filter((target) => target.value < target.limit);
      const share = Math.max(1, Math.floor(points / active.length));
      for (const target of active) {
        const add = Math.min(share, target.limit - target.value, points);
        target.value += add;
        points -= add;
      }
    }
    for (const target of targets) if (target.value !== allocated(target.id)) allocate(target.id, target.value);
  }
  const repeatable = Object.entries(base?.previous_allocations ?? {}).flatMap(([id, previous]) => {
    const tech = byId.get(id);
    if (!tech || !state.has(id) || completedIds.has(id) || !available(tech)) return [];
    const current = allocated(id);
    const add = Math.max(0, Math.min(previous - current, tech.cost - progressFor(id) - current));
    return add ? [{ id, current, add }] : [];
  });
  function repeatPrevious() {
    let availablePoints = remainingPoints;
    for (const item of repeatable) {
      const add = Math.min(item.add, availablePoints);
      if (add > 0) allocate(item.id, item.current + add);
      availablePoints -= add;
      if (availablePoints <= 0) break;
    }
  }
  async function changeTarget(target: string[]) {
    if (!onSetTarget) return;
    setTargetBusy(true); setError('');
    try { const result = await onSetTarget(target); committed.current = result; render((n) => n + 1); return result; }
    catch (err) { setError(`Could not change research target: ${errorText(err)}`); }
    finally { setTargetBusy(false); }
  }
  async function allocatePrerequisites() {
    if (!onAllocate || !base) return;
    const result = targets.includes(selected.id) ? base : await changeTarget([...targets, selected.id]);
    if (!result) return;
    const steps = (result.target_steps?.[selected.id] ?? []).map((id) => byId.get(id)).filter((tech): tech is Technology => !!tech && tech.id !== selected.id);
    let points = remainingPoints;
    const candidates = steps.map((tech) => ({ tech, value: allocated(tech.id), limit: Math.max(0, tech.cost - progressFor(tech.id)) }));
    while (points > 0 && candidates.some((item) => item.value < item.limit)) {
      const active = candidates.filter((item) => item.value < item.limit);
      const share = Math.max(1, Math.floor(points / active.length));
      for (const item of active) {
        const add = Math.min(share, item.limit - item.value, points);
        item.value += add; points -= add;
      }
    }
    for (const item of candidates) if (item.value !== allocated(item.tech.id)) allocate(item.tech.id, item.value);
    setNotice(candidates.length ? 'Available points allocated to the next prerequisite steps.' : 'No prerequisite steps are currently available.');
  }
  function adjustSelected(delta: number) {
    if (readOnly || completedIds.has(selected.id) || !available(selected)) return;
    const current = onAllocate ? allocated(selected.id) : Number(amount) || 0;
    const next = Math.min(maximum, Math.max(0, current + delta));
    if (onAllocate) allocate(selected.id, next, true); else { setAmount(String(next)); addOrder?.(`Research: ${selected.name} · ${next} points`, { technologyId: selected.id, points: next }); }
  }
  useEffect(() => {
    const input = researchInput.current;
    if (!input) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault(); event.stopPropagation();
      adjustSelected(event.deltaY < 0 ? researchStep : -researchStep);
    };
    input.addEventListener('wheel', wheel, { passive: false });
    return () => input.removeEventListener('wheel', wheel);
  });
  function treeKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('input, textarea, select')) return;
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault(); adjustSelected(event.key === '-' ? -researchStep : researchStep); return;
    }
    const direction = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key];
    if (!direction) return;
    const candidates = technologies.filter((tech) => (!research || state.has(tech.id)) && ((tech.x - selected.x) * direction[0]! + (tech.y - selected.y) * direction[1]!) > 0);
    candidates.sort((a, b) => {
      const score = (tech: Technology) => {
        const dx = tech.x - selected.x, dy = tech.y - selected.y;
        return Math.abs(dx * direction[0]! + dy * direction[1]!) + 2 * Math.abs(dx * direction[1]! - dy * direction[0]!);
      };
      return score(a) - score(b) || a.id.localeCompare(b.id);
    });
    if (!candidates.length) return;
    event.preventDefault();
    const next = candidates[0]!;
    setSelectedId(next.id); setAmount(String(allocated(next.id))); setPopoverOpen(true);
    requestAnimationFrame(() => viewport.current?.querySelector<HTMLButtonElement>(`[data-tech-id="${next.id}"]`)?.focus());
  }
  async function submitAllocation(event: React.FormEvent) {
    event.preventDefault();
    if (onAllocate) { if (timer.current) clearTimeout(timer.current); void flush(); return; }
    const points = Math.min(maximum, Math.max(0, Math.floor(Number(amount) || 0)));
    setAmount(String(points));
    setError('');
    try {
      addOrder?.(`Research: ${selected.name} · ${points} points`, { technologyId: selected.id, points });
      setNotice(points === 0 ? 'Research allocation removed.' : 'Research allocation updated.');
    } catch (err) { setError(errorText(err)); }
  }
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
    <div><h1 className="text-xl font-semibold">Research</h1>{base && <><p className="text-sm">{remainingPoints} research points available · {base.available_points + base.used_points} points in this round's research pool</p>{income && <p className="text-sm">{income.points} points per round from {income.centers} research {income.centers === 1 ? 'center' : 'centers'} currently built</p>}<p className="text-sm text-muted-foreground">Each ordered technology gets a completion roll based on its accumulated and allocated points. Unsuccessful research keeps its progress.</p></>}<p className="text-sm text-muted-foreground">Select a technology to inspect its prerequisites and allocate research. Scroll to explore the tree.</p></div>
    <div className="flex flex-wrap gap-3 text-xs" aria-label="Research status legend"><span className="research-legend-complete">Completed</span><span className="research-legend-available">Available</span><span className="research-legend-progress">In progress</span><span className="research-legend-locked">Locked</span></div>
    <div className="flex items-center gap-2" aria-label="Tree zoom"><Button size="sm" variant="outline" onClick={() => changeZoom(zoom - 0.1)} disabled={zoom <= 0.5} aria-label="Zoom out">−</Button><span className="text-sm tabular-nums">{Math.round(zoom * 100)}%</span><Button size="sm" variant="outline" onClick={() => changeZoom(zoom + 0.1)} disabled={zoom >= 1.5} aria-label="Zoom in">+</Button><Button size="sm" variant="ghost" onClick={() => changeZoom(1)}>Reset zoom</Button></div>
    <div className="research-layout">
      <div ref={viewport} className="research-viewport" role="region" aria-label="Technology tree" aria-description="Drag to pan. Use the zoom controls to change scale." tabIndex={0} onKeyDown={treeKeys} onPointerDown={startPan} onPointerMove={pan} onLostPointerCapture={() => { drag.current = null; }}>
        <div style={{ width: width * zoom, height: height * zoom }}>
        <div className="research-canvas" style={{ width, height, transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
          <svg className="research-links" width={width} height={height} aria-hidden="true">
            {links.filter(({ from, to }) => !research || (state.has(from.id) && state.has(to.id))).map(({ from, to }) => <line key={`${from.id}-${to.id}`} x1={xPosition(from) + NODE_WIDTH} y1={yPosition(from) + NODE_HEIGHT / 2} x2={xPosition(to)} y2={yPosition(to) + NODE_HEIGHT / 2} />)}
          </svg>
          {technologies.filter((tech) => !research || state.has(tech.id)).map((tech) => {
            const progress = progressFor(tech.id);
            const currentOrder = allocated(tech.id);
            const chance = successChance(progress + currentOrder, tech.cost);
            const status = completedIds.has(tech.id) ? 'complete' : !available(tech) ? 'locked' : progress > 0 ? 'progress' : 'available';
            return <button key={tech.id} data-tech-id={tech.id} type="button" className={`research-node research-node-${status}`} data-targeted={targets.includes(tech.id) || undefined} style={{ left: xPosition(tech), top: yPosition(tech), width: NODE_WIDTH, height: NODE_HEIGHT }} aria-label={`${tech.name} ${status === 'complete' ? 'Completed' : status === 'progress' ? 'In progress' : status === 'available' ? 'Available' : 'Locked'}`} aria-description={`${progress} of ${tech.cost} points${currentOrder > 0 ? `, ${currentOrder} ordered, ${chance}% success` : ''}${targets.includes(tech.id) ? ', research target' : ''}`} aria-pressed={selectedId === tech.id} onClick={() => { setSelectedId(tech.id); setAmount(String(allocated(tech.id))); setPopoverOpen(true); setNotice(''); }}><span>{tech.name}{targets.includes(tech.id) && <strong className="research-target-marker"> · Target</strong>}</span><small>{progress} / {tech.cost} points</small>{currentOrder > 0 && <small className="research-allocation">+{currentOrder} ordered · {chance}% success</small>}</button>;
          })}
          {popoverOpen && <div className="research-popover" role="group" aria-label={`${selected.name} quick allocation`} style={{ left: xPosition(selected), top: yPosition(selected) + NODE_HEIGHT + 7 }} onPointerDown={(event) => event.stopPropagation()}>
            <div className="research-popover-heading"><strong>{selected.name}</strong><button type="button" aria-label="Close technology controls" onClick={() => setPopoverOpen(false)}>×</button></div>
            <p>{completedIds.has(selected.id) ? 'Completed' : available(selected) ? 'Available' : `Locked · ${selected.prerequisites.filter((id) => completedIds.has(id)).length}/${selected.requiredPrerequisites} prerequisites completed`}</p>
            {!completedIds.has(selected.id) && !available(selected) && <p>Complete the prerequisites before allocating points.</p>}
            {completedIds.has(selected.id) && <p>This technology is complete; no more points can be allocated.</p>}
            {selected.prerequisites.length > 0 && <p className="research-popover-prereqs">{selected.prerequisites.map((id) => `${byId.get(id)?.name ?? id}${completedIds.has(id) ? ' ✓' : ' (missing)'}`).join(' · ')}</p>}
            {!completedIds.has(selected.id) && available(selected) && <><p>Success: {selectedChance}%</p>{!readOnly && <><span>Research points · ±{researchStep} per step (10% of cost, rounded up)</span><QuickAdjust label="research points" value={currentPoints} step={researchStep} max={maximum} onChange={(value) => adjustSelected(value - currentPoints)} /><p>+{Math.min(researchStep, Math.max(0, maximum - currentPoints))} points: {selectedChance}% → {Math.min(maximum, currentPoints + researchStep) > 0 ? successChance(progressFor(selected.id) + Math.min(maximum, currentPoints + researchStep), selected.cost) : 0}%</p></>}</>}
            {!readOnly && !completedIds.has(selected.id) && !available(selected) && onSetTarget && <div className="research-popover-actions">{onAllocate && <button type="button" className="research-prerequisite-action" disabled={targetBusy || remainingPoints === 0} onClick={() => void allocatePrerequisites()}>Allocate to prerequisites</button>}<button type="button" className="research-prerequisite-action" disabled={targetBusy} onClick={() => void changeTarget(targets.includes(selected.id) ? targets.filter((id) => id !== selected.id) : [...targets, selected.id])}>{targets.includes(selected.id) ? 'Remove target' : 'Add as research target'}</button></div>}
          </div>}
        </div>
        </div>
      </div>
      <aside className="research-details" aria-label="Technology details">
        {onAllocate && base && <p role="status">{saveStatus}</p>}
        {base && <div aria-label="Allocation summary"><h3>Allocations · {base.available_points + base.used_points - remainingPoints}/{base.available_points + base.used_points} points</h3>{technologies.filter((tech) => allocated(tech.id) > 0).length ? <ul>{technologies.filter((tech) => allocated(tech.id) > 0).map((tech) => <li key={tech.id}>{tech.name}: {allocated(tech.id)}</li>)}</ul> : <p>No points allocated.</p>}</div>}
        <h2>{selected.name}</h2>{selected.description !== selected.name && <p>{selected.description}</p>}{unlocksForTechnology(selected.id).length === 0 && <p>{technologies.some((tech) => tech.id !== selected.id && tech.prerequisites.includes(selected.id)) ? 'A prerequisite for other technologies; completing it opens paths further along the tree.' : 'This technology has no directly listed equipment or industry unlocks.'}</p>}{unlocksForTechnology(selected.id).length > 0 && <div><h3>Unlocks</h3><ul>{unlocksForTechnology(selected.id).map((item) => <li key={`${item.kind}-${item.id}`}><strong>{item.name}</strong> · {item.kind}<p>{item.description}</p>{item.stats && <p>{item.stats}</p>}</li>)}</ul></div>}<p>{completedIds.has(selected.id) ? 'Completed' : available(selected) ? 'Available for research' : 'Locked'}</p><p>Accumulated: {progressFor(selected.id)} / {selected.cost} points</p><p>Current order: {allocated(selected.id)} points</p>{allocated(selected.id) > 0 && <p>Success chance: {successChance(progressFor(selected.id) + allocated(selected.id), selected.cost)}%</p>}
        {selected.id !== '0' && <div><h3>Prerequisites</h3><p>{selected.requiredPrerequisites} required</p><ul>{selected.prerequisites.map((id) => <li key={id}>{byId.get(id)?.name ?? id}{completedIds.has(id) ? ' · completed' : ''}</li>)}</ul></div>}
        {onSetTarget && base && <div className="space-y-2"><p>Research targets: {targets.length ? targets.map((id) => byId.get(id)?.name ?? id).join(', ') : 'None'}</p><p className="text-sm text-muted-foreground">With no manual allocations, unused points go to the targets’ available steps; shared prerequisites are counted once. If you allocate points manually, those orders are kept and any remaining points spread across all eligible technologies for this round.</p>{targets.length > 0 && <ul aria-label="Research target progress" className="space-y-2">{targets.map((id) => { const tech = byId.get(id); const steps = base.target_steps?.[id]; const done = completedIds.has(id); return <li key={id} className="rounded border border-border p-2 text-sm"><strong>{tech?.name ?? id}</strong>{tech && <span> · {progressFor(id)} / {tech.cost} points</span>}<span className="block text-muted-foreground">{done ? 'Completed' : steps === undefined ? 'Next steps unavailable' : steps.length ? `Next: ${steps.map((step) => byId.get(step)?.name ?? step).join(', ')}` : 'No eligible step currently available'}</span></li>; })}</ul>}{targets.includes(selected.id) ? <Button type="button" variant="outline" disabled={targetBusy} onClick={() => void changeTarget(targets.filter((id) => id !== selected.id))}>Remove {selected.name} target</Button> : !completedIds.has(selected.id) && <Button type="button" variant="outline" disabled={targetBusy} onClick={() => void changeTarget([...targets, selected.id])}>Add {selected.name} target</Button>}{targets.length > 0 && <Button type="button" variant="ghost" disabled={targetBusy} onClick={() => void changeTarget([])}>Clear all targets</Button>}</div>}
        {!readOnly && !completedIds.has(selected.id) && available(selected) && <form className="space-y-3" onSubmit={(event) => void submitAllocation(event)}><div className="research-step-input"><Button type="button" variant="outline" aria-label={`Remove ${researchStep} research points`} disabled={currentPoints <= 0} onClick={() => adjustSelected(-researchStep)}>−</Button><Field label="Research points" htmlFor="research-points"><Input ref={researchInput} id="research-points" type="number" min="0" max={maximum} step="1" required value={onAllocate ? allocated(selected.id) : amount} onChange={(event) => { const value = event.target.value; const next = Math.min(maximum, Math.max(0, Math.floor(Number(value) || 0))); if (onAllocate) allocate(selected.id, next, true); else setAmount(value === '' ? '' : String(next)); }} /></Field><Button type="button" variant="outline" aria-label={`Add ${researchStep} research points`} disabled={currentPoints >= maximum} onClick={() => adjustSelected(researchStep)}>+</Button></div><p>±{researchStep} points per step (10% of cost, rounded up).</p><p>Maximum allocation: {maximum} points{base ? ` (${remainingPoints} available, ${allocated(selected.id)} already allocated)` : ''}.</p><div className="research-increments" role="group" aria-label="Add research points">{[10, 30, 50].map((step) => <Button key={step} type="button" variant="outline" size="lg" disabled={(onAllocate ? allocated(selected.id) : Number(amount)) >= maximum} onClick={() => { const next = Math.min(maximum, (onAllocate ? allocated(selected.id) : Number(amount) || 0) + step); if (onAllocate) allocate(selected.id, next); else setAmount(String(next)); }}>+{step}</Button>)}</div><Button type="button" variant="ghost" onClick={() => onAllocate ? allocate(selected.id, 0) : setAmount('0')}>Clear</Button>{!onAllocate && <Button type="submit" size="lg">Set allocation</Button>}</form>}
        {!readOnly && !completedIds.has(selected.id) && available(selected) && <div className="research-increments" role="group" aria-label="Remove research points">{[10, 30, 50].map((step) => <Button key={step} type="button" variant="outline" size="lg" disabled={(onAllocate ? allocated(selected.id) : Number(amount) || 0) <= 0} onClick={() => { const next = Math.max(0, (onAllocate ? allocated(selected.id) : Number(amount) || 0) - step); if (onAllocate) allocate(selected.id, next); else setAmount(String(next)); }}>−{step}</Button>)}</div>}
        {onAllocate && base && <><Button type="button" variant="outline" disabled={remainingPoints === 0 || !technologies.some((tech) => state.has(tech.id) && !completedIds.has(tech.id) && available(tech) && allocated(tech.id) < tech.cost - progressFor(tech.id))} onClick={spreadAvailable}>Spread available points</Button><Button type="button" variant="outline" disabled={remainingPoints === 0 || repeatable.length === 0} onClick={repeatPrevious}>Repeat last round</Button><p className="text-xs text-muted-foreground">Repeat uses available points to restore last round's eligible allocations without reducing current orders.</p><Button type="button" variant="outline" disabled={!base.technologies.some((tech) => allocated(tech.id) > 0)} onClick={() => { for (const tech of base.technologies) if (allocated(tech.id) > 0) allocate(tech.id, 0); }}>Clear all allocations</Button></>}
        <p role="status">{notice}</p>{error && <p role="alert">{error}</p>}{needsRetry && <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => void flush()}>Retry unsaved changes</Button><Button type="button" variant="outline" onClick={() => { pending.current.clear(); storePending(); setNeedsRetry(false); setError(''); setSaveStatus('Discarded local changes; reload to check the server.'); render((n) => n + 1); }}>Discard local changes</Button></div>}
      </aside>
    </div>
  </div>;
}
