import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap, CityAllocation } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/button';
import { Search } from 'lucide-react';
import { PlanetScene } from '@/features/planets/PlanetScene';
import { IndustryPanel } from './IndustryPanel';
import { MovementPanel } from './MovementPanel';
import { CityProduction } from './CityProduction';
import { ConnectedSystems } from '@/features/planets/ConnectedSystems';
import { INDUSTRIES, PLANETS, industryIds } from '@/features/planets/demoData';
import type { Counts, Industry } from '@/features/planets/demoData';
import { GalaxyViewport, MapConnections } from '@/features/planets/GalaxyViewport';
import '@/features/planets/planet.css';

const CENTER = [50, 50] as const;

export function GalaxyMapView({ galaxy, onCityAllocation, onIndustry, gameId, demo = false }: { galaxy: GalaxyMap; onCityAllocation?: (systemId: string, allocation: CityAllocation) => Promise<void>; onIndustry?: (systemId: string, industryId: string, amount: number) => Promise<void>; gameId?: string; demo?: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [planetOpen, setPlanetOpen] = useState(false);
  const [facility, setFacility] = useState<Industry | null>(null);
  const selected = galaxy.systems.find((system) => system.id === selectedId);
  const initialCenter = useRef<readonly [number, number] | null>(null);
  const [returnCenter, setReturnCenter] = useState<readonly [number, number] | null>(null);
  const { points, connections, widthPercent, heightPercent } = useMemo(() => {
    const xs = galaxy.systems.map((system) => system.x);
    const ys = galaxy.systems.map((system) => system.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const points = galaxy.systems.map((system) => ({ id: system.id, map: [
      30 + 40 * (system.x - minX) / (maxX - minX || 1),
      30 + 40 * (system.y - minY) / (maxY - minY || 1),
    ] as const }));
    const indexes = new Map(points.map((point, index) => [point.id, index]));
    const connections: [number, number][] = [];
    galaxy.systems.forEach((system, index) => system.connections.forEach((id) => {
      const other = indexes.get(id);
      if (other !== undefined && index < other) connections.push([index, other]);
    }));
    const widthPercent = Math.max(190, 190 + (new Set(xs).size - 2) * 45);
    const heightPercent = Math.max(180, 180 + (new Set(ys).size - 2) * 45);
    return { points, connections, widthPercent, heightPercent };
  }, [galaxy]);

  if (initialCenter.current === null) {
    const home = galaxy.systems.filter((system) => system.owner_id === galaxy.empire_id)
      .reduce<GalaxyMap['systems'][number] | null>((largest, system) => !largest || system.cities > largest.cities ? system : largest, null);
    initialCenter.current = points.find((point) => point.id === home?.id)?.map ?? CENTER;
  }

  if (planetOpen && selected) {
    const seed = [...selected.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
    const template = PLANETS[seed % PLANETS.length]!;
    const planet = { ...template, id: selected.id, name: selected.name, seed };
    const groups: Record<Industry, string[]> = {
      alloy: ['1', '2', '3'], mine: ['4', '5', '6'], synthetic: ['7', '8', '9'],
      radar: ['16', '17', '18'], yard: ['31', '32', '33'], gate: ['37', '38', '39'],
    };
    const built: Counts = {};
    const queued: Counts = {};
    for (const industry of industryIds) {
      built[industry] = groups[industry].reduce((sum, id) => sum + (selected.industry?.[id] ?? 0), 0);
      queued[industry] = groups[industry].reduce((sum, id) => sum + (selected.pending_industry?.[id] ?? 0), 0);
    }
    const neighbors = selected.connections.flatMap((id) => {
      const system = galaxy.systems.find((candidate) => candidate.id === id);
      return system ? [system] : [];
    });
    return <div className="planet-demo space-y-3"><div className="planet-toolbar"><Button variant="outline" size="sm" onClick={() => { setReturnCenter(points.find((point) => point.id === selected.id)?.map ?? initialCenter.current); setPlanetOpen(false); setFacility(null); }}>Galaxy map</Button><span>Round {galaxy.round}</span></div>
      <div className="planet-workspace"><section className="planet-viewport" aria-label={`${selected.name} horizon`}>
        <PlanetScene planet={planet} built={built} queued={queued} selected={facility} onSelect={setFacility} />
        <div className="planet-caption"><h1>{selected.name}</h1></div>
      </section><aside className="planet-panel" aria-label="Planet management">
        <div className="planet-panel-heading"><p className="planet-kicker">{selected.name}</p><h2>{facility ? INDUSTRIES[facility].name : 'Planet overview'}</h2></div>
        {facility && <section className="planet-panel-section"><p>{INDUSTRIES[facility].job}</p><p>{built[facility] ?? 0} operational</p><Button size="sm" variant="ghost" onClick={() => setFacility(null)}>Overview</Button></section>}
        <section className="planet-panel-section"><h3>Resources</h3>{selected.resources && selected.production ? <table className="planet-resources"><thead><tr><th>Resource</th><th>Stored</th><th>Per turn</th></tr></thead><tbody>
          {([['Alloy', 'alloy'], ['Energy Crystals', 'energy_crystals'], ['Intelligent Arrays', 'intelligent_arrays']] as const).map(([label, key]) => <tr key={key}><th scope="row">{label}</th><td>{selected.resources![key]}</td><td>+{selected.production![key]}</td></tr>)}
        </tbody></table> : <p>Detailed resources are unavailable.</p>}</section>
        {selected.owner_id === galaxy.empire_id && selected.city_allocation && onCityAllocation && <CityProduction key={selected.id} system={selected} onSave={(allocation) => onCityAllocation(selected.id, allocation)} />}
        <section className="planet-panel-section"><h3>Development</h3>{selected.industry ? <ul className="planet-facilities">{industryIds.filter((id) => built[id]).map((id) => <li key={id}><button type="button" onClick={() => setFacility(id)}><span>{INDUSTRIES[id].name}</span><strong>{built[id]}</strong></button></li>)}</ul> : <p>Detailed industry is unavailable.</p>}{selected.industry && !industryIds.some((id) => built[id]) && <p>No modeled facilities.</p>}</section>
        {selected.owner_id === galaxy.empire_id && onIndustry && <IndustryPanel key={`industry-${selected.id}`} system={selected} options={galaxy.industry_options} onSave={(industryId, amount) => onIndustry(selected.id, industryId, amount)} />}
        {(demo || gameId) && <MovementPanel key={selected.id} system={selected} galaxy={galaxy} demo={demo} gameId={gameId} />}
        <ConnectedSystems current={selected} neighbors={neighbors} onSelect={(id) => { setSelectedId(id); setFacility(null); }} />
      </aside></div></div>;
  }

  return <div className="space-y-4">
    <div><h1 className="text-xl font-semibold">Galaxy map</h1><p className="text-sm text-muted-foreground">Round {galaxy.round} · Empire {galaxy.empire_id}</p></div>
    <div className="planet-map" aria-label="Galaxy map">
      <GalaxyViewport center={returnCenter ?? initialCenter.current} points={points} connections={connections} widthPercent={widthPercent} heightPercent={heightPercent}>
        <div className="planet-map-grid" /><MapConnections points={points} connections={connections} />
        {galaxy.systems.map((system, index) => <button key={system.id} type="button" className="planet-map-node" aria-pressed={selected?.id === system.id} onClick={() => setSelectedId(system.id)} style={{ left: `${points[index]!.map[0]}%`, top: `${points[index]!.map[1]}%` }}>
          <span className="planet-map-world"><span className="planet-map-globe" style={{ backgroundColor: system.owner_id === galaxy.empire_id ? '#52745b' : '#697f9c', color: '#b4cbeb' }} /></span>
          <strong>{system.name}</strong><small>{system.cities} cities · {system.owner_id === galaxy.empire_id ? 'Your empire' : `Empire ${system.owner_id}`}</small>
          {system.resources && <span className="planet-map-resources"><span>AL {system.resources.alloy} <em>+{system.production?.alloy ?? 0}</em></span><span>EC {system.resources.energy_crystals} <em>+{system.production?.energy_crystals ?? 0}</em></span><span>IA {system.resources.intelligent_arrays} <em>+{system.production?.intelligent_arrays ?? 0}</em></span></span>}
        </button>)}
        {selected && (() => {
          const point = points.find((item) => item.id === selected.id);
          return point && <button type="button" className="planet-map-view-button" aria-label="View planet" title={`View ${selected.name}`} style={{ left: `${point.map[0]}%`, top: `${point.map[1]}%` }} onClick={() => setPlanetOpen(true)}><Search aria-hidden="true" size={18} /></button>;
        })()}
      </GalaxyViewport>
    </div>
    {selected && <section className="rounded-lg border border-border p-4" aria-label="Selected system"><h2 className="font-semibold">{selected.name}</h2><p className="text-sm text-muted-foreground">{selected.cities} cities · Empire {selected.owner_id}</p>{selected.resources ? <p className="text-sm">Alloy {selected.resources.alloy} · Energy Crystals {selected.resources.energy_crystals} · Intelligent Arrays {selected.resources.intelligent_arrays}</p> : <p className="text-sm text-muted-foreground">Detailed resources are unavailable.</p>}</section>}
  </div>;
}

export function GalaxyPage() {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => api.galaxyMap(id), [id]);
  useEffect(() => onEvent((event) => { if (event.game_id === id) void reload(); }), [onEvent, id, reload]);
  return <div className="space-y-4"><div className="flex gap-4"><Link className="text-sm underline" to={`/games/${id}`}>Back to game</Link><Link className="text-sm underline" to={`/games/${id}/research`}>Research</Link><Link className="text-sm underline" to={`/games/${id}/reports`}>Round reports</Link></div>{error && <p role="alert">{error}</p>}{data ? <GalaxyMapView galaxy={data} gameId={id} onIndustry={async (systemId, industryId, amount) => { await api.setIndustry(id, systemId, industryId, amount); await reload(); }} onCityAllocation={async (systemId, allocation) => { await api.cityAllocation(id, systemId, allocation); await reload(); }} /> : !error && <p>Loading galaxy…</p>}</div>;
}
