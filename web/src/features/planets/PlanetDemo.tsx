import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Globe2, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CONNECTIONS, FLEET, INDUSTRIES, PLANETS, TRADE_ROUTES, industryIds } from './demoData';
import type { Counts, Industry } from './demoData';
import { PlanetScene } from './PlanetScene';
import { ConnectedSystems } from './ConnectedSystems';
import { GalaxyViewport, MapConnections } from './GalaxyViewport';
import { TradeArrow } from './TradeArrow';

import alloySymbol from '../../../../Packages/anw/gui/media/af.png';
import mineSymbol from '../../../../Packages/anw/gui/media/cm.png';
import syntheticSymbol from '../../../../Packages/anw/gui/media/ss.png';
import radarSymbol from '../../../../Packages/anw/gui/media/rs.png';
import yardSymbol from '../../../../Packages/anw/gui/media/sy.png';
import gateSymbol from '../../../../Packages/anw/gui/media/wg.png';

import fleetSymbol from '../../../../Packages/anw/gui/media/armada_1.png';

const MAP_SYMBOLS = [
  { position: 'upper', icons: { radar: radarSymbol, yard: yardSymbol, gate: gateSymbol } },
  { position: 'lower', icons: { alloy: alloySymbol, mine: mineSymbol, synthetic: syntheticSymbol } },
] as const;

function IndustrySymbols({ built, queued }: { built: Counts; queued: Counts }) {
  return MAP_SYMBOLS.map(({ position, icons }) => (
    <span key={position} className={`planet-map-symbols planet-map-symbols-${position}`}>
      {Object.entries(icons).map(([key, url]) => {
        const id = key as Industry;
        const count = built[id] ?? 0;
        const pending = queued[id] ?? 0;
        if (!count && !pending) return null;
        const label = `${INDUSTRIES[id].name}, ${count} operational${pending ? `, ${pending} queued` : ''}`;
        return (
          <span key={id} title={label} aria-hidden="true" data-testid={`planet-map-symbol-${id}`}
            data-pending={pending > 0}
            className="planet-map-symbol" style={{ maskImage: `url("${url}")` }} />
        );
      })}
    </span>
  ));
}

function total(counts: Counts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

const CENTER_OF_GALAXY = [50, 50] as const;

type TradeRoute = { id: string; from: number; to: number; cargo: string; amount: number; schedule: string };


function GalaxyMap({ onSelect, turn, returning, center, built, queues, stockpiles, routes, addRoute, cancelRoute, showRoutes, onToggleRoutes }: {
  onSelect: (index: number) => void;
  turn: number;
  returning: boolean;
  center: readonly [number, number];
  built: Counts[];
  queues: Counts[];
  stockpiles: number[][];
  routes: TradeRoute[];
  addRoute: (route: Omit<TradeRoute, 'id'>) => void;
  cancelRoute: (id: string) => void;
  showRoutes: boolean;
  onToggleRoutes: () => void;
}) {
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const [source, setSource] = useState<number | null>(null);
  const [tradeStep, setTradeStep] = useState<'details' | 'destination' | null>(null);
  const [cargo, setCargo] = useState('Alloy');
  const [amount, setAmount] = useState('100');
  const [schedule, setSchedule] = useState('Every turn');
  const [notice, setNotice] = useState('');
  const routeDetail = showRoutes ? routes.find((route) => route.id === selectedRoute) : undefined;

  function selectPlanet(index: number) {
    if (tradeStep === 'destination' && source !== null) {
      if (index === source) {
        setNotice('Choose a different destination.');
        return;
      }
      addRoute({ from: source, to: index, cargo, amount: Number(amount), schedule });
      setNotice(`Route created from ${PLANETS[source]!.name} to ${PLANETS[index]!.name}.`);
      setTradeStep(null);
      return;
    }
    setSource(index);
    setSelectedRoute(null);
    setNotice('');
  }

  return (
    <section aria-label="Galaxy map" className={`planet-map ${returning ? 'planet-zoom-out' : 'planet-arrive'}`}>
      <div className="planet-map-title">
        <p className="planet-kicker">Cosmica · turn {turn}</p>
        <h1>Galaxy map</h1>
      </div>
      <Button type="button" variant="outline" size="sm" className="planet-map-route-toggle" aria-pressed={showRoutes}
        onClick={onToggleRoutes}>Trade routes</Button>
      <GalaxyViewport center={center}>
        <div className="planet-map-grid" />
        <MapConnections />
        {showRoutes && (
          <div className="planet-map-trade-layer">
            {routes.map((route) => {
              const from = PLANETS[route.from]!;
              const to = PLANETS[route.to]!;
              const dx = to.map[0] - from.map[0];
              const dy = to.map[1] - from.map[1];
              return (
                <button type="button" key={route.id} className="planet-map-route" data-one-time={route.schedule === 'One time'}
                  style={{ left: `${from.map[0] + dx * 0.4}%`, top: `${from.map[1] + dy * 0.4}%` }}
                  title={`${route.amount} ${route.cargo} · ${route.schedule}`}
                  aria-label={`Trade route from ${from.name} to ${to.name}: ${route.cargo}`}
                  aria-pressed={selectedRoute === route.id}
                  onClick={() => { setSelectedRoute((current) => current === route.id ? null : route.id); setSource(null); setNotice(''); setTradeStep(null); }}>
                  <TradeArrow resources={[route.cargo.startsWith('Alloy') ? 'alloy' : route.cargo === 'Energy Crystals' ? 'energy_crystals' : 'intelligent_arrays']} angle={`rotate(atan2(${dy}cqh, ${dx}cqw))`} />
                </button>
              );
            })}
          </div>
        )}
        {PLANETS.map((planet, index) => {
          const completed = built[index]!;
          const queued = queues[index]!;
          const description = industryIds.filter((id) => completed[id] || queued[id]).map((id) =>
            `${INDUSTRIES[id].name}: ${completed[id] ?? 0} operational, ${queued[id] ?? 0} queued`).join('. ');
          return (
            <button type="button" key={planet.id} onClick={() => selectPlanet(index)} className="planet-map-node" aria-pressed={source === index}
              aria-description={[description, index === FLEET.planet ? `${FLEET.ships} ships in orbit` : ''].filter(Boolean).join('. ') || undefined}
              style={{ left: `${planet.map[0]}%`, top: `${planet.map[1]}%` }}>
              <span className="planet-map-world">
                <span className="planet-map-globe" style={{ backgroundColor: planet.ground, color: planet.haze }} />
                <IndustrySymbols built={completed} queued={queued} />
                {index === FLEET.planet && <img className="planet-map-fleet" src={fleetSymbol} alt="" title={`${FLEET.ships} ships in orbit`} />}
              </span>
              <strong>{planet.name}</strong>
              <small>{planet.biome}</small>
              <span className="planet-map-resources" aria-label="Stored resources and production per turn">
                {DEMO_RESOURCES.map((resource, resourceIndex) => {
                  const production = (completed[resource.industry] ?? 0) * resource.perFacility;
                  return <span key={resource.industry} title={`${resource.label}: ${stockpiles[index]![resourceIndex]} stored, ${production} per turn`}>
                    <b>{resource.short}</b> {stockpiles[index]![resourceIndex]} <em>+{production}</em>
                  </span>;
                })}
              </span>
            </button>
          );
        })}
        {source !== null && tradeStep === null && <button type="button" className="planet-map-view-button" aria-label="View planet" title={`View ${PLANETS[source]!.name}`} style={{ left: `${PLANETS[source]!.map[0]}%`, top: `${PLANETS[source]!.map[1]}%` }} onClick={() => onSelect(source)}><Search aria-hidden="true" size={18} /></button>}
      </GalaxyViewport>
      {(source !== null || notice) && (
        <aside className="planet-map-actions" aria-label="Map actions">
          {source !== null && tradeStep === null && <>
            <strong>{PLANETS[source]!.name}</strong>
            <div className="planet-map-actions-buttons">
              <Button size="sm" variant="outline" onClick={() => { setTradeStep('details'); setNotice(''); }}>Trade</Button>
              <Button size="sm" variant="ghost" onClick={() => { setSource(null); setNotice(''); }}>Close</Button>
            </div>
          </>}
          {source !== null && tradeStep === 'details' && <form onSubmit={(event) => { event.preventDefault(); setTradeStep('destination'); setNotice('Select a destination on the map.'); }}>
            <strong>Trade from {PLANETS[source]!.name}</strong>
            <label>Resource<select value={cargo} onChange={(event) => setCargo(event.target.value)}>{DEMO_RESOURCES.map((resource) => <option key={resource.short}>{resource.label}</option>)}</select></label>
            <label>Amount<input type="number" min="1" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
            <label>Schedule<select value={schedule} onChange={(event) => setSchedule(event.target.value)}><option>Every turn</option><option>One time</option></select></label>
            <div className="planet-map-actions-buttons"><Button type="submit" size="sm">Select destination</Button><Button type="button" size="sm" variant="ghost" onClick={() => setTradeStep(null)}>Cancel</Button></div>
          </form>}
          {tradeStep === 'destination' && <><strong>Choose destination</strong><p>{amount} {cargo} · {schedule} from {PLANETS[source!]!.name}</p><Button size="sm" variant="ghost" onClick={() => { setTradeStep('details'); setNotice(''); }}>Back</Button></>}
          <p role="status">{notice}</p>
        </aside>
      )}
      {routeDetail && (
        <div className="planet-map-route-detail" aria-live="polite">
          <strong>{PLANETS[routeDetail.from]!.name} → {PLANETS[routeDetail.to]!.name}</strong>
          <span>{routeDetail.amount} {routeDetail.cargo} · {routeDetail.schedule}</span>
          <Button size="sm" variant="outline" onClick={() => { cancelRoute(routeDetail.id); setSelectedRoute(null); setNotice('Trade route cancelled.'); }}>Cancel route</Button>
        </div>
      )}
    </section>
  );
}

const DEMO_RESOURCES = [
  { label: 'Alloy', short: 'AL', industry: 'alloy', perFacility: 20 },
  { label: 'Energy Crystals', short: 'EC', industry: 'mine', perFacility: 15 },
  { label: 'Intelligent Arrays', short: 'IA', industry: 'synthetic', perFacility: 10 },
] as const;

export function PlanetDemo() {
  const [turn, setTurn] = useState(1);
  const [showRoutes, setShowRoutes] = useState(true);
  const [transition, setTransition] = useState<'zoom-in' | 'warp' | 'zoom-out'>('zoom-in');
  const [mapCenter, setMapCenter] = useState<readonly [number, number]>(CENTER_OF_GALAXY);
  const [active, setActive] = useState<number | null>(null);
  const [selection, setSelection] = useState<Industry | null>(null);
  const [choice, setChoice] = useState<Industry>('alloy');
  const [built, setBuilt] = useState(() => PLANETS.map((planet) => planet.built));
  const [queues, setQueues] = useState(() => PLANETS.map((planet) => planet.queued));
  const [routes, setRoutes] = useState<TradeRoute[]>(() => TRADE_ROUTES.map((route) => ({ ...route })));
  const [stockpiles, setStockpiles] = useState<number[][]>([[0, 0, 0], [240, 95, 20], [110, 60, 180]]);
  const [completed, setCompleted] = useState(0);
  const panel = useRef<HTMLElement>(null);
  const planet = active === null ? null : PLANETS[active]!;
  const count = active === null ? {} : built[active]!;
  const localQueue = active === null ? {} : queues[active]!;
  const neighbors = active === null ? [] : CONNECTIONS.flatMap(([from, to]) => from === active ? [to] : to === active ? [from] : []);

  function visit(index: number | null) {
    setTransition(index === null ? 'zoom-out' : active === null ? 'zoom-in' : 'warp');
    if (index === null && active !== null) setMapCenter(PLANETS[active]!.map);
    setActive(index);
    setSelection(null);
    setCompleted(0);
  }

  function inspect(industry: Industry) {
    setSelection(industry);
    if (matchMedia('(max-width: 800px)').matches) {
      panel.current?.scrollIntoView({ block: 'start' });
    }
  }

  function queueIndustry() {
    setQueues((previous) => previous.map((queue, index) =>
      index === active ? { ...queue, [choice]: (queue[choice] ?? 0) + 1 } : queue));
  }

  function advanceTurn() {
    setStockpiles((previous) => previous.map((stock, index) => stock.map((amount, resourceIndex) => {
      const resource = DEMO_RESOURCES[resourceIndex]!;
      return amount + (built[index]?.[resource.industry] ?? 0) * resource.perFacility;
    })));
    setBuilt((previous) => previous.map((industry, index) => {
      const next = { ...industry };
      for (const id of industryIds) {
        const amount = queues[index]?.[id] ?? 0;
        if (amount) next[id] = (next[id] ?? 0) + amount;
      }
      return next;
    }));
    setCompleted(total(localQueue));
    setQueues(PLANETS.map(() => ({})));
    setTurn((current) => current + 1);
  }

  if (active === null || planet === null) return (
    <GalaxyMap onSelect={visit} turn={turn} returning={transition === 'zoom-out'} center={mapCenter} built={built} queues={queues} stockpiles={stockpiles} routes={routes}
      addRoute={(route) => { setRoutes((current) => [...current, { ...route, id: `demo-${current.length}` }]); setShowRoutes(true); }}
      cancelRoute={(id) => setRoutes((current) => current.filter((route) => route.id !== id))}
      showRoutes={showRoutes} onToggleRoutes={() => setShowRoutes((current) => !current)} />
  );

  return (
    <div className="planet-demo">
      <div className="planet-toolbar">
        <Button variant="outline" size="sm" onClick={() => visit(null)}><Globe2 aria-hidden="true" /> Galaxy map</Button>
        <span>Turn {turn}</span>
        <Button size="sm" onClick={advanceTurn}>Advance demo turn <ArrowRight aria-hidden="true" /></Button>
      </div>
      <div className="planet-workspace">
        <section key={planet.id} className={`planet-viewport ${transition === 'warp' ? 'planet-warp' : 'planet-arrive'}`} aria-label={`${planet.name} horizon`}>
          <PlanetScene planet={planet} built={count} queued={localQueue} selected={selection} onSelect={inspect} />
          <div className="planet-caption">
            <p className="planet-kicker">{planet.biome}</p>
            <h1>{planet.name}</h1>
          </div>
        </section>
        <aside ref={panel} className="planet-panel" aria-label="Planet management">
          <div className="planet-panel-heading">
            <p className="planet-kicker">{planet.name}</p>
            <h2>{selection ? INDUSTRIES[selection].name : 'Planet management'}</h2>
          </div>
          {selection ? (
            <section className="planet-panel-section" aria-label="Facility details">
              <p>{INDUSTRIES[selection].job}</p>
              <p>{count[selection] ?? 0} operational · {localQueue[selection] ?? 0} queued</p>
              <div className="planet-panel-actions">
                <Button size="sm" onClick={() => {
                  setChoice(selection);
                  document.getElementById('planet-demo-build')?.focus();
                }}>Expand</Button>
                <Button size="sm" variant="ghost" onClick={() => setSelection(null)}><ArrowLeft aria-hidden="true" /> Overview</Button>
              </div>
            </section>
          ) : (
            <>
            <section className="planet-panel-section" aria-label="Resources">
              <h3>Resources</h3>
              <table className="planet-resources">
                <thead><tr><th>Resource</th><th>Stored</th><th>Per turn</th></tr></thead>
                <tbody>{DEMO_RESOURCES.map((resource, index) => (
                  <tr key={resource.industry}>
                    <th scope="row">{resource.label}</th>
                    <td>{stockpiles[active]![index]}</td>
                    <td>+{(count[resource.industry] ?? 0) * resource.perFacility}</td>
                  </tr>
                ))}</tbody>
              </table>
              <p>Sample production values</p>
            </section>
            <section className="planet-panel-section" aria-label="Development">
              <h3>Development</h3>
              {total(count) === 0 ? <p>Pristine surface</p> : (
                <ul className="planet-facilities">
                  {industryIds.filter((id) => count[id]).map((id) => (
                    <li key={id}><button type="button" onClick={() => setSelection(id)}>
                      <span>{INDUSTRIES[id].name}</span><strong>{count[id]}</strong>
                    </button></li>
                  ))}
                </ul>
              )}
            </section>
            </>
          )}
          <ConnectedSystems current={{ id: planet.id, name: planet.name, x: planet.map[0], y: planet.map[1] }}
            neighbors={neighbors.map((index) => ({ id: PLANETS[index]!.id, name: PLANETS[index]!.name, x: PLANETS[index]!.map[0], y: PLANETS[index]!.map[1] }))}
            onSelect={(id) => visit(PLANETS.findIndex((candidate) => candidate.id === id))} />
          <section className="planet-panel-section" aria-label="Build industry">
            <label htmlFor="planet-demo-build">Build industry</label>
            <select id="planet-demo-build" value={choice} onChange={(event) => setChoice(event.target.value as Industry)}>
              {industryIds.map((id) => <option key={id} value={id}>{INDUSTRIES[id].name}</option>)}
            </select>
            <Button type="button" variant="outline" size="sm" onClick={queueIndustry}><Plus aria-hidden="true" /> Add to queue</Button>
          </section>
          <section className="planet-panel-section" aria-label="Construction queue">
            <h3>Construction queue</h3>
            {total(localQueue) === 0 && <p>Queue empty</p>}
            <ul>
              {industryIds.filter((id) => localQueue[id]).map((id) =>
                <li key={id}>+{localQueue[id]} {INDUSTRIES[id].name}{localQueue[id] === 1 ? '' : 's'} <small>· Turn {turn + 1}</small></li>)}
            </ul>
            <p role="status">{completed > 0 ? `${completed} ${completed === 1 ? 'facility' : 'facilities'} completed this turn` : ''}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
