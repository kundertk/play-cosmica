import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap, GalaxyUnit, CityAllocation, TradeRoute, TradePath, UnitMovementDestination } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { RecentBattles } from './RecentBattles';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';
import { Maximize2, Minimize2 } from 'lucide-react';
import { PlanetScene } from '@/features/planets/PlanetScene';
import { IndustryPanel } from './IndustryPanel';
import { ResearchAttentionLink } from './ResearchAttentionLink';
import { ProductionAttentionLink } from './ProductionAttentionLink';
import { planetAttention } from './planetAttention';
import { PlanetOverview } from './PlanetOverview';
import { MovementPanel } from './MovementPanel';
import { MapSelectionPrompt } from './MapSelectionPrompt';
import { TradeRouteEditor } from './TradeRouteEditor';
import { TradePathPreview } from './TradePathPreview';
import { TradeShipmentProgress } from './TradeShipmentProgress';
import { TradeCancelButton } from './TradeCancelButton';
import { formatResource } from './formatResource';
import { CityProduction } from './CityProduction';
import { TradeResourceFields } from './TradeResourceFields';
import { tradeResources } from './tradeResources';
import { ProductionPage } from './ProductionPage';
import { MarketPage } from './MarketPage';
import { GalaxyMapContent } from './GalaxyMapContent';
import type { MapMovement } from './GalaxyMapContent';
import { PLANETS, industryIds } from '@/features/planets/demoData';
import type { Counts, Industry } from '@/features/planets/demoData';
import { GalaxyViewport } from '@/features/planets/GalaxyViewport';
import { TradeLegend } from '@/features/planets/TradeArrow';
import '@/features/planets/planet.css';

const CENTER = [50, 50] as const;

export function GalaxyMapView({ galaxy, onCityAllocation, onIndustry, onIndustryChange, onTrade, onCancelTrade, onUnitsChanged, gameId, demo = false, mockup = false, readOnly = false, observedUnits = [], initialSystemId, initialRequestKey }: { galaxy: GalaxyMap; onCityAllocation?: (systemId: string, allocation: CityAllocation) => Promise<void>; onIndustry?: (systemId: string, industryId: string, amount: number) => Promise<void>; onIndustryChange?: (systemId: string, industryId: string, amount: number, targetId: string | null) => Promise<void>; onTrade?: (route: TradeRoute) => Promise<void>; onCancelTrade?: (id: string) => Promise<void>; onUnitsChanged?: () => Promise<void>; gameId?: string; demo?: boolean; mockup?: boolean; readOnly?: boolean; observedUnits?: GalaxyUnit[]; initialSystemId?: string | null; initialRequestKey?: string }) {
  const { onEvent } = useAuth();
  const tradeDiplomacy = useAsync(() => onTrade && !readOnly && !mockup && (demo || gameId) ? (demo ? api.demoDiplomacy() : api.diplomacy(gameId!)) : Promise.resolve(null), [gameId, demo, mockup, readOnly, !!onTrade]);
  useEffect(() => onEvent((event) => { if (!demo && event.game_id === gameId) void tradeDiplomacy.reload(); }), [demo, gameId, onEvent, tradeDiplomacy.reload]);
  const tradeDestinationReason = (system: GalaxyMap['systems'][number]): string | null => {
    if (system.owner_id === galaxy.empire_id) return null;
    if (!system.owner_id || system.owner_id === '0') return 'Neutral or unowned planets cannot receive trade.';
    const relation = tradeDiplomacy.data?.empires.find((empire) => empire.id === system.owner_id);
    if (!relation) return 'Trade agreement status is unavailable.';
    return ['Trade Agreement', 'Mutual Trading Partnership', 'Alliance'].includes(relation.relation) ? null : 'A trade agreement is required.';
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [planetOpen, setPlanetOpen] = useState(false);
  const [facility, setFacility] = useState<Industry | null>(null);
  const [industrySelection, setIndustrySelection] = useState<string | null>(null);
  const [horizonExpanded, setHorizonExpanded] = useState(false);
  const [planetSection, setPlanetSection] = useState<'overview' | 'city' | 'industry' | 'trade' | 'market' | 'shipyard' | 'military' | 'units'>('overview');
  const openedSystem = useRef<string | null>(null);
  useEffect(() => {
    const key = `${initialRequestKey ?? ''}:${initialSystemId ?? ''}`;
    if (!initialSystemId || openedSystem.current === key) return;
    const system = galaxy.systems.find((item) => item.id === initialSystemId && item.owner_id === galaxy.empire_id);
    if (system) { openedSystem.current = key; setSelectedId(system.id); setPlanetSection(initialRequestKey?.includes('section=industry') ? 'industry' : initialRequestKey?.includes('section=shipyard') ? 'shipyard' : 'overview'); setPlanetOpen(true); }
  }, [initialSystemId, initialRequestKey, galaxy.systems, galaxy.empire_id]);
  const [attentionOpen, setAttentionOpen] = useState(false);
  const [dismissedAttention, setDismissedAttention] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`cosmica-planet-attention-v2-${gameId ?? 'demo'}-${galaxy.empire_id}`) ?? '[]'); } catch { return []; }
  });
  const attentionEntries = galaxy.systems.flatMap((system) => {
    const alert = !readOnly && !mockup && planetAttention(system, galaxy.empire_id);
    const key = alert ? `${system.id}:${alert.kind}:${alert.message}` : '';
    return alert && !dismissedAttention.includes(key) ? [{ system, alert, key }] : [];
  });
  const attention = Object.fromEntries(attentionEntries.map(({ system, alert }) => [system.id, alert]));
  function dismissPlanetAttention(key: string) {
    const next = [...dismissedAttention, key]; setDismissedAttention(next);
    try { localStorage.setItem(`cosmica-planet-attention-v2-${gameId ?? 'demo'}-${galaxy.empire_id}`, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  }
  const [tradeSource, setTradeSource] = useState<string | null>(null);
  const [tradePicking, setTradePicking] = useState(false);
  const [tradeResource, setTradeResource] = useState<'alloy' | 'energy_crystals' | 'intelligent_arrays'>('alloy');
  const [tradeAmount, setTradeAmount] = useState('100');
  const [tradeSchedule, setTradeSchedule] = useState<'recurring' | 'one-time' | 'production'>('recurring');
  const [tradeProblem, setTradeProblem] = useState('');
  const [tradeNotice, setTradeNotice] = useState('');
  const [planetTradePicking, setPlanetTradePicking] = useState(false);
  const [unitMapPicking, setUnitMapPicking] = useState(false);
  const [movementDestinations, setMovementDestinations] = useState<UnitMovementDestination[] | null>(null);
  const [mapUnitsOpen, setMapUnitsOpen] = useState(false);
  const [selectedMovement, setSelectedMovement] = useState<MapMovement | null>(null);
  const [inspectedKind, setInspectedKind] = useState<'ship' | 'regiment' | null>(null);
  const [unitMapDestination, setUnitMapDestination] = useState<string | null>(null);
  const [planetTradeDestination, setPlanetTradeDestination] = useState('');
  const [tradePath, setTradePath] = useState<TradePath | null>(null);
  const [tradeBusy, setTradeBusy] = useState(false);
  const tradeRequest = useRef<{ fingerprint: string; id: string } | null>(null);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [editingRoute, setEditingRoute] = useState(false);
  const [editPicking, setEditPicking] = useState(false);
  const [editDestination, setEditDestination] = useState<string | null>(null);
  useEffect(() => {
    setTradeSchedule('recurring'); setTradeResource('alloy'); setTradeAmount('100');
    setPlanetTradeDestination(''); setTradePath(null); setTradeProblem(''); setTradeNotice('');
  }, [selectedId]);
  const selected = galaxy.systems.find((system) => system.id === selectedId);
  const tradeOrigin = planetOpen ? selected : galaxy.systems.find((system) => system.id === tradeSource);
  const tradeStock = tradeOrigin?.resources?.[tradeResource];
  const tradeAmountValid = tradeSchedule === 'production' || (Number.isFinite(Number(tradeAmount)) && Number(tradeAmount) > 0 && (tradeSchedule !== 'one-time' || (tradeStock != null && tradeStock > 0 && Number(tradeAmount) <= tradeStock)));
  useEffect(() => {
    if (tradeSchedule !== 'one-time' || !tradeOrigin?.resources) return;
    const stock = tradeOrigin.resources[tradeResource];
    if (stock <= 0) {
      const available = tradeResources.find(({ key }) => tradeOrigin.resources![key] > 0);
      if (available) setTradeResource(available.key);
      return;
    }
    if (!Number.isFinite(Number(tradeAmount)) || Number(tradeAmount) <= 0 || Number(tradeAmount) > stock) setTradeAmount(String(Math.min(100, stock)));
  }, [tradeSchedule, tradeOrigin?.id, tradeOrigin?.resources?.alloy, tradeOrigin?.resources?.energy_crystals, tradeOrigin?.resources?.intelligent_arrays, tradeResource, tradeAmount]);
  const selectedRoute = galaxy.trade_routes.find((route) => route.id === routeId);
  const nameOf = (id: string) => galaxy.systems.find((system) => system.id === id)?.name ?? id;
  const cancelMapSelection = () => { setTradePicking(false); setPlanetTradePicking(false); setUnitMapPicking(false); setEditPicking(false); };
  useEffect(() => {
    if (!tradePicking && !planetTradePicking && !unitMapPicking && !editPicking) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelMapSelection(); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [tradePicking, planetTradePicking, unitMapPicking, editPicking]);
  useEffect(() => {
    if (planetOpen || (!tradeSource && !routeId && !mapUnitsOpen)) return;
    function dismissOutside(event: MouseEvent) {
      if (tradePicking || unitMapPicking || editPicking || tradeBusy) return;
      const target = event.target;
      if (!(target instanceof Element) || target.closest('.planet-map-actions, .planet-map-route-detail')) return;
      setTradeSource(null); setRouteId(null); setEditingRoute(false);
      setMapUnitsOpen(false); setSelectedMovement(null); setTradeProblem('');
    }
    document.addEventListener('click', dismissOutside, true);
    return () => document.removeEventListener('click', dismissOutside, true);
  }, [planetOpen, tradeSource, routeId, mapUnitsOpen, tradePicking, unitMapPicking, editPicking, tradeBusy]);
  const initialCenter = useRef<readonly [number, number] | null>(null);
  const compactMapRef = useRef<HTMLElement>(null);
  const managementRef = useRef<HTMLElement>(null);
  const horizonRef = useRef<HTMLElement>(null);
  function showOnPhone(target: HTMLElement | null) {
    if (window.matchMedia('(max-width: 800px)').matches) target?.scrollIntoView({ block: 'start' });
  }
  useEffect(() => {
    if (planetOpen && (planetTradePicking || unitMapPicking || editPicking)) showOnPhone(compactMapRef.current);
  }, [planetOpen, planetTradePicking, unitMapPicking, editPicking]);
  const [returnCenter, setReturnCenter] = useState<readonly [number, number] | null>(null);
  const compactCenter = useRef<readonly [number, number] | null>(null);
  useEffect(() => {
    if (!horizonExpanded) return;
    function close(event: KeyboardEvent) { if (event.key === 'Escape') setHorizonExpanded(false); }
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [horizonExpanded]);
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

  async function submitTrade(source: string, id: string) {
    if (!onTrade || tradeBusy) return;
    if (id === source) { setTradeProblem('Choose a different destination.'); return; }
    const destination = galaxy.systems.find((system) => system.id === id);
    const unavailable = destination && tradeDestinationReason(destination);
    if (unavailable) { setTradeProblem(unavailable); return; }
    if (!tradeAmountValid) { setTradeProblem('Choose a positive amount available at the source planet.'); return; }
    const kind = tradeSchedule === 'production' ? 'GEN' : 'REG';
    const updating = kind === 'GEN' && galaxy.trade_routes.some((route) => route.id === `${source}-${id}-${kind}`);
    setTradeBusy(true); setTradeProblem(''); setTradeNotice('');
    try {
      const order: TradeRoute = { from_system: source, to_system: id, kind, one_time: tradeSchedule === 'one-time',
        alloy: tradeResource === 'alloy' && tradeSchedule !== 'production' ? Number(tradeAmount) : 0,
        energy_crystals: tradeResource === 'energy_crystals' && tradeSchedule !== 'production' ? Number(tradeAmount) : 0,
        intelligent_arrays: tradeResource === 'intelligent_arrays' && tradeSchedule !== 'production' ? Number(tradeAmount) : 0 };
      if (order.kind === 'REG') {
        const fingerprint = JSON.stringify(order);
        if (tradeRequest.current?.fingerprint !== fingerprint) {
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          tradeRequest.current = { fingerprint, id: Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('') };
        }
        order.request_id = tradeRequest.current.id;
      }
      await onTrade(order);
      tradeRequest.current = null;
      setTradePicking(false); setTradeSource(null);
      setPlanetTradePicking(false); setPlanetTradeDestination(''); setTradeNotice(`${updating ? 'Updated' : 'Queued'}: trade from ${nameOf(source)} to ${nameOf(id)}.`);
      if (planetOpen) showOnPhone(managementRef.current);
    } catch (error) { setTradeProblem(errorText(error)); } finally { setTradeBusy(false); }
  }

  async function updateRoute(route: TradeRoute) {
    if (!onTrade) return;
    await onTrade(route);
    const originalBase = selectedRoute && `${selectedRoute.from_system}-${selectedRoute.to_system}-${selectedRoute.kind}`;
    setRouteId(route.replace_id && selectedRoute && selectedRoute.id !== originalBase && route.kind === 'REG' ? route.replace_id : `${route.from_system}-${route.to_system}-${route.kind}`);
    setEditingRoute(false); setEditPicking(false); setEditDestination(null);
    setTradeNotice(`Updated: trade from ${nameOf(route.from_system)} to ${nameOf(route.to_system)}.`);
    if (planetOpen) showOnPhone(managementRef.current);
  }
  function editRoute() { setEditingRoute(true); setEditPicking(false); setEditDestination(null); setTradeProblem(''); setTradeNotice(''); }
  function chooseEditDestination(choosing: boolean) {
    if (choosing) { setEditDestination(null); setTradePicking(false); setPlanetTradePicking(false); setUnitMapPicking(false); }
    setEditPicking(choosing);
  }

  function inspectForces(systemId: string, kind: 'ship' | 'regiment') {
    if (unitMapPicking || planetTradePicking || tradePicking || editPicking || tradeBusy) return;
    setSelectedId(systemId); setInspectedKind(kind); setSelectedMovement(null);
    setFacility(null); setRouteId(null); setEditingRoute(false); setTradeSource(null);
    setPlanetSection('units'); if (!planetOpen) setMapUnitsOpen(true);
    else showOnPhone(managementRef.current);
  }

  function inspectIndustry(systemId: string, industryId: string) {
    if (unitMapPicking || planetTradePicking || tradePicking || editPicking || tradeBusy) return;
    setSelectedId(systemId); setIndustrySelection(industryId); setFacility(null);
    setRouteId(null); setEditingRoute(false); setTradeSource(null); setMapUnitsOpen(false);
    setSelectedMovement(null); setInspectedKind(null); setPlanetSection('industry');
    if (planetOpen) showOnPhone(managementRef.current);
    else setPlanetOpen(true);
  }

  function selectMovement(movement: MapMovement) {
    if (unitMapPicking || planetTradePicking || tradePicking || editPicking || tradeBusy) return;
    setInspectedKind(null); setSelectedMovement({ ...movement });
    setSelectedId(movement.from_system);
    setRouteId(null); setEditingRoute(false); setTradeSource(null); setFacility(null);
    setUnitMapDestination(null); setPlanetSection('units'); if (!planetOpen) setMapUnitsOpen(true);
    else showOnPhone(managementRef.current);
  }

  async function selectSystem(id: string) {
    if (tradeBusy) return;
    if (editPicking) { setEditDestination(id); setEditPicking(false); return; }
    if (unitMapPicking) { setUnitMapDestination(id); setUnitMapPicking(false); return; }
    if (!tradePicking || !tradeSource || !onTrade) { setSelectedId(id); setIndustrySelection(null); setRouteId(null); setEditingRoute(false); setTradeNotice(''); return; }
    await submitTrade(tradeSource, id);
  }

  function openSelectedPlanet() {
    if (!selected || tradePicking || planetTradePicking || unitMapPicking || editPicking || tradeBusy) return;
    setTradeSource(null); setRouteId(null); setEditingRoute(false); setMapUnitsOpen(false);
    setSelectedMovement(null); setInspectedKind(null); compactCenter.current = null;
    setPlanetOpen(true);
  }

  const attentionPanel = attentionEntries.length > 0 && <details open={attentionOpen} className="rounded border border-border p-2 text-sm"><summary className="cursor-pointer" onClick={(event) => { event.preventDefault(); setAttentionOpen((open) => !open); }}>Planet attention · {attentionEntries.length} {attentionEntries.length === 1 ? 'planet' : 'planets'} <span className="text-muted-foreground">· Red: enemy fleet · Amber: idle cities</span></summary><ul>{attentionEntries.map(({ system, alert, key }) => <li key={key} className="flex flex-wrap items-center gap-2"><button type="button" className="underline" onClick={() => { setSelectedId(system.id); setPlanetSection(alert.kind === 'idle' ? 'industry' : 'overview'); setPlanetOpen(true); }}>{system.name}: {alert.message}</button><button type="button" className="underline" aria-label={`Dismiss ${system.name} attention`} onClick={() => dismissPlanetAttention(key)}>Dismiss</button></li>)}</ul></details>;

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
      queued[industry] += (selected.pending_industry_changes ?? []).filter((change) => change.target_id && groups[industry].includes(change.target_id)).reduce((sum, change) => sum + change.amount, 0);
    }
    const selectedCenter = points.find((point) => point.id === selected.id)?.map ?? initialCenter.current;
    function expandMap() {
      setReturnCenter(compactCenter.current ?? selectedCenter);
      setPlanetOpen(false); setFacility(null); setPlanetTradePicking(false); setUnitMapPicking(false); setUnitMapDestination(null); setSelectedMovement(null); setEditingRoute(false); setEditPicking(false); setEditDestination(null); setHorizonExpanded(false);
    }
    const owned = selected.owner_id === galaxy.empire_id;
    const showingBombardment = (selected.enemy_ships ?? []).some((ship) => ship.empire_id !== selected.owner_id)
      || (selected.owner_id === '0' && (selected.orbit_ships?.length ?? 0) > 0);
    const planetRoute = selectedRoute;
    const activeSection = owned || (readOnly && selected.industry !== null && planetSection === 'industry') || planetSection === 'overview' || planetSection === 'units' || (planetSection === 'trade' && planetRoute)
      ? planetSection : 'overview';
    const sections = readOnly ? ['overview', 'industry', 'trade', 'units'] as const : ['overview', 'city', 'industry', 'trade', 'market', 'shipyard', 'military', 'units'] as const;
    return <div className="planet-demo game-planet"><div className="planet-toolbar"><Button variant="outline" size="sm" onClick={expandMap}>Galaxy map</Button><div className="planet-toolbar-shortcuts"><Button type="button" variant="outline" size="sm" onClick={() => showOnPhone(compactMapRef.current)}>Nearby map</Button><Button type="button" variant="outline" size="sm" onClick={() => showOnPhone(horizonRef.current)}>Planet view</Button></div><span>Round {galaxy.round}</span></div>{attentionPanel}
      <div className="planet-workspace planet-management-workspace"><div className="planet-visual-column"><section ref={horizonRef} className={`planet-viewport ${horizonExpanded ? 'planet-viewport-expanded' : ''}`} aria-label={`${selected.name} horizon`}>
        <PlanetScene planet={planet} built={built} queued={queued} selected={facility} orbitShips={[...(selected.enemy_ships ?? []).flatMap((ship) => Array.from({ length: Math.min(ship.count, 8) }, () => ship)), ...(selected.orbit_ships ?? [])].slice(0, 8)} empireId={galaxy.empire_id} targetEmpireId={selected.owner_id} bombardment={showingBombardment} onSelect={(value) => { setIndustrySelection(null); setFacility(value); if (value && owned) { setPlanetSection('industry'); setHorizonExpanded(false); } }} />
        <div className="planet-caption"><h1>{selected.name}</h1></div>
        {(selected.stationary_ships ?? 0) > 0 && <div className="planet-orbit-caption">{selected.stationary_ships} {selected.stationary_ships === 1 ? 'ship' : 'ships'} in orbit{selected.stationary_ships > (selected.orbit_ships?.length ?? 0) && ` · showing ${selected.orbit_ships?.length ?? 0}`}</div>}
        <Button type="button" size="sm" variant="outline" className="planet-viewport-expand" onClick={() => setHorizonExpanded((value) => !value)} aria-label={horizonExpanded ? 'Shrink planet view' : 'Expand planet view'}>{horizonExpanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}{horizonExpanded ? 'Close' : 'Expand'}</Button>
      </section><section ref={compactMapRef} className="compact-galaxy-panel" aria-label="Galaxy map in planet view"><div className="compact-galaxy-heading"><h3>Galaxy map</h3><Button type="button" size="sm" variant="ghost" className="planet-mobile-management" onClick={() => showOnPhone(managementRef.current)}>Management</Button><Button size="sm" variant="outline" onClick={expandMap} aria-label="Expand galaxy map"><Maximize2 size={15} aria-hidden="true" /> Expand</Button></div>{(planetTradePicking || unitMapPicking || editPicking) && <MapSelectionPrompt source={nameOf(editPicking && planetRoute ? planetRoute.from_system : selected.id)} action={unitMapPicking ? 'movement' : 'trade'} onCancel={cancelMapSelection} />}<div className="planet-map compact-galaxy"><GalaxyViewport compact center={selectedCenter} points={points} connections={connections} widthPercent={widthPercent} heightPercent={heightPercent} onViewChange={(center) => { compactCenter.current = center; }}><GalaxyMapContent galaxy={galaxy} points={points} connections={connections} selectedId={selected.id} compact tradeDestinationReason={tradeDestinationReason} choosingTrade={planetTradePicking || editPicking} choosingMovement={unitMapPicking} movementDestinations={movementDestinations} selectionSourceId={editPicking && planetRoute ? planetRoute.from_system : (planetTradePicking || unitMapPicking) ? selected.id : null} selectedRouteId={routeId} selectedMovement={selectedMovement} selectedForce={activeSection === 'units' && inspectedKind && !selectedMovement ? { systemId: selected.id, kind: inspectedKind } : null} onInspectForces={!mockup && (demo || gameId) ? inspectForces : undefined} onInspectIndustry={onIndustry ? inspectIndustry : undefined} onMovement={!mockup && (demo || gameId) ? selectMovement : undefined} onSelect={(id) => { if (editPicking) { setEditDestination(id); setEditPicking(false); showOnPhone(managementRef.current); return; } if (unitMapPicking) { setUnitMapDestination(id); setUnitMapPicking(false); showOnPhone(managementRef.current); return; } if (planetTradePicking) { void submitTrade(selected.id, id); return; } setSelectedId(id); setIndustrySelection(null); setFacility(null); setInspectedKind(null); setSelectedMovement(null); setEditingRoute(false); setUnitMapPicking(false); setUnitMapDestination(null); setPlanetTradeDestination(''); setTradeProblem(''); setTradeNotice(''); setRouteId(null); }} onRoute={(id) => { if (unitMapPicking || planetTradePicking || editPicking) return; setSelectedMovement(null); setInspectedKind(null); setEditingRoute(false); setRouteId(id); setPlanetTradePicking(false); setTradeProblem(''); setTradeNotice(''); setPlanetSection('trade'); showOnPhone(managementRef.current); }} /></GalaxyViewport></div></section></div><aside ref={managementRef} className="planet-panel planet-management-main" aria-label="Planet management">
        <div className="planet-panel-heading"><p className="planet-kicker">System management · Round {galaxy.round}</p><h2>{selected.name} <span className="planet-owner">· {owned ? 'Your empire' : `Empire ${selected.owner_id}`} · {selected.cities} {selected.cities === 1 ? 'city' : 'cities'}</span></h2></div>
        {(selected.enemy_ships?.length ?? 0) > 0 && <section className="planet-panel-section" aria-label="Enemy fleet in orbit"><h3>Enemy fleet in orbit</h3><p>Bombardment shown for illustration.</p><ul>{selected.enemy_ships!.map((ship) => <li key={`${ship.empire_id}-${ship.hull}`}>Empire {ship.empire_id} · {ship.count} × {ship.hull} hull</li>)}</ul></section>}
        {showingBombardment && !(selected.enemy_ships?.length) && <p className="text-sm text-muted-foreground">Bombardment shown for illustration.</p>}
        <PlanetOverview system={selected} options={galaxy.industry_options} />
        <nav className="planet-section-nav" aria-label="Planet management sections">{sections.filter((item) => owned || (readOnly && item === 'industry' && selected.industry !== null) || item === 'overview' || item === 'units' || (item === 'trade' && planetRoute)).map((item) => <button key={item} type="button" aria-pressed={activeSection === item} onClick={() => { setPlanetSection(item); if (item !== 'trade') { setPlanetTradePicking(false); setEditingRoute(false); setEditPicking(false); } if (item !== 'units') { setUnitMapPicking(false); setUnitMapDestination(null); } }}>{item[0]!.toUpperCase() + item.slice(1)}</button>)}</nav>
        {activeSection === 'overview' && <section className="planet-panel-section" aria-label="Planet facilities"><h3>Development</h3>{selected.industry ? <ul className="planet-facilities">{Object.entries(selected.industry).filter(([, count]) => count > 0).map(([id, count]) => <li key={id}><button type="button" disabled={!owned} onClick={() => { setIndustrySelection(id); setFacility(null); setPlanetSection('industry'); }}><span>{galaxy.industry_options.find((option) => option.id === id)?.name ?? `Facility ${id}`}</span><strong>{count}</strong></button></li>)}</ul> : <p>Detailed industry is unavailable.</p>}{selected.industry && !Object.values(selected.industry).some((count) => count > 0) && <p>No facilities.</p>}{owned && <p>Select a facility or choose a management section above to develop this planet.</p>}</section>}
        {activeSection === 'city' && owned && selected.city_allocation && onCityAllocation && <CityProduction key={`city-${selected.id}`} system={selected} onSave={(allocation) => onCityAllocation(selected.id, allocation)} />}
        {activeSection === 'industry' && readOnly && <section className="planet-panel-section" aria-label="Observed industry"><h3>Industry</h3>{selected.industry && Object.entries(selected.industry).some(([, count]) => count > 0) ? <ul>{Object.entries(selected.industry).filter(([, count]) => count > 0).map(([id, count]) => <li key={id}>{count} × {galaxy.industry_options.find((option) => option.id === id)?.name ?? id}</li>)}</ul> : <p>No visible industry.</p>}</section>}
        {activeSection === 'industry' && owned && onIndustry && onIndustryChange && <IndustryPanel key={`industry-${selected.id}`} system={selected} options={galaxy.industry_options} family={industrySelection ?? (facility ? groups[facility][0] : null)} onSave={(industryId, amount) => onIndustry(selected.id, industryId, amount)} onChange={(industryId, amount, targetId) => onIndustryChange(selected.id, industryId, amount, targetId)} />}
        {activeSection === 'trade' && <section className="planet-panel-section" aria-label="Planet trade routes"><h3>Trade routes</h3><TradeLegend />
          {planetRoute && <div className="planet-route-inspection" role="region" aria-label="Selected trade route"><strong>{galaxy.systems.find((system) => system.id === planetRoute.from_system)?.name ?? planetRoute.from_system} → {galaxy.systems.find((system) => system.id === planetRoute.to_system)?.name ?? planetRoute.to_system}</strong><p>{planetRoute.kind === 'GEN' ? 'All production' : `${formatResource(planetRoute.alloy)} Alloy · ${formatResource(planetRoute.energy_crystals)} Crystals · ${formatResource(planetRoute.intelligent_arrays)} Arrays`} · {planetRoute.one_time ? 'One time' : 'Every turn'}</p><TradeShipmentProgress route={planetRoute} systems={galaxy.systems} />{planetRoute.multi_hop && <p>To change this route, cancel it and create a new one.</p>}<div className="planet-panel-actions">{planetRoute.can_cancel && onTrade && !planetRoute.multi_hop && <Button type="button" size="sm" variant="outline" onClick={editRoute}>Edit route</Button>}{planetRoute.can_cancel && onCancelTrade && <TradeCancelButton route={planetRoute} disabled={tradeBusy} label="Cancel selected route" onCancel={onCancelTrade} onBusyChange={setTradeBusy} onSuccess={() => { setRouteId(null); setEditingRoute(false); setTradeProblem(''); setTradeNotice('Cancelled: trade route.'); }} onError={setTradeProblem} />}<Button type="button" variant="outline" size="sm" onClick={() => { setRouteId(null); setEditingRoute(false); setEditPicking(false); setEditDestination(null); }}>Close details</Button></div>{editingRoute && onTrade && <TradeRouteEditor key={planetRoute.id} route={planetRoute} systems={galaxy.systems} mapDestination={editDestination} choosing={editPicking} onChoose={chooseEditDestination} onSave={updateRoute} onClose={() => { setEditingRoute(false); setEditPicking(false); }} />}</div>}
          {readOnly && galaxy.trade_routes.filter((route) => route.from_system === selected.id || route.to_system === selected.id).map((route) => <p key={route.id}>{nameOf(route.from_system)} → {nameOf(route.to_system)} · {route.kind === 'GEN' ? 'All production' : `${formatResource(route.alloy)} Alloy · ${formatResource(route.energy_crystals)} Crystals · ${formatResource(route.intelligent_arrays)} Arrays`} · {route.one_time ? 'One time' : 'Every turn'}</p>)}
          {owned && onTrade && !editingRoute && <>
          {galaxy.trade_routes.filter((route) => route.to_system === selected.id).length === 0 && <p>No incoming routes.</p>}
          {galaxy.trade_routes.filter((route) => route.to_system === selected.id).map((route) => <div key={route.id}><p>From {nameOf(route.from_system)} · {route.kind === 'GEN' ? 'All production' : `${formatResource(route.alloy)} Alloy · ${formatResource(route.energy_crystals)} Crystals · ${formatResource(route.intelligent_arrays)} Arrays`} · {route.one_time ? 'One time' : 'Every turn'}</p><Button type="button" size="sm" variant="outline" aria-label={`Details for route from ${nameOf(route.from_system)} to ${selected.name}`} onClick={() => { setRouteId(route.id); setTradeProblem(''); setTradeNotice(''); }}>Details</Button>{route.can_cancel && onCancelTrade && <TradeCancelButton route={route} disabled={tradeBusy} ariaLabel={`Cancel route from ${nameOf(route.from_system)} to ${selected.name}`} onCancel={onCancelTrade} onBusyChange={setTradeBusy} onSuccess={() => { setTradeProblem(''); setTradeNotice('Cancelled: trade route.'); }} onError={setTradeProblem} />}</div>)}
          {galaxy.trade_routes.filter((route) => route.from_system === selected.id).length === 0 && <p>No outgoing routes.</p>}
          {galaxy.trade_routes.filter((route) => route.from_system === selected.id).map((route) => <div key={route.id}><p>To {nameOf(route.to_system)} · {route.kind === 'GEN' ? 'All production' : `${formatResource(route.alloy)} Alloy · ${formatResource(route.energy_crystals)} Crystals · ${formatResource(route.intelligent_arrays)} Arrays`} · {route.one_time ? 'One time' : 'Every turn'}</p><Button type="button" size="sm" variant="outline" aria-label={`Details for route from ${selected.name} to ${nameOf(route.to_system)}`} onClick={() => { setRouteId(route.id); setTradeProblem(''); setTradeNotice(''); }}>Details</Button>{route.can_cancel && onCancelTrade && <TradeCancelButton route={route} disabled={tradeBusy} onCancel={onCancelTrade} onBusyChange={setTradeBusy} onSuccess={() => { setTradeProblem(''); setTradeNotice('Cancelled: trade route.'); }} onError={setTradeProblem} />}</div>)}
          <form className="planet-trade-form" onSubmit={(event) => { event.preventDefault(); if (planetTradeDestination) void submitTrade(selected.id, planetTradeDestination); }}>
            <h3>Create trade route</h3><label>Schedule<NativeSelect value={tradeSchedule} onChange={(event) => setTradeSchedule(event.target.value as typeof tradeSchedule)}><option value="recurring">Every turn</option><option value="one-time">One time</option><option value="production">All production</option></NativeSelect></label>
            {tradeSchedule !== 'production' && <TradeResourceFields source={tradeOrigin} oneTime={tradeSchedule === 'one-time'} resource={tradeResource} amount={tradeAmount} onResource={setTradeResource} onAmount={setTradeAmount} />}
            <label>Destination<NativeSelect value={planetTradeDestination} onChange={(event) => { setTradePath(null); setPlanetTradeDestination(event.target.value); setPlanetTradePicking(false); }}><option value="">Choose a destination</option>{galaxy.systems.filter((system) => system.id !== selected.id).map((system) => { const reason = tradeDestinationReason(system); const owner = system.owner_id === galaxy.empire_id ? 'Your empire' : !system.owner_id ? 'Unowned' : system.owner_id === '0' ? 'Neutral' : `Empire ${system.owner_id}`; return <option key={system.id} value={system.id} disabled={!!reason}>{system.name} · {owner}{reason ? ` · ${reason}` : ''}</option>; })}</NativeSelect></label>
            {!mockup && (demo || gameId) && <TradePathPreview gameId={gameId} demo={demo} source={selected.id} destination={planetTradeDestination} systems={galaxy.systems} onChange={setTradePath} />}
            <div className="planet-panel-actions"><Button type="submit" size="sm" disabled={tradeBusy || !tradeAmountValid || !planetTradeDestination || (!mockup && (demo || !!gameId) && !tradePath) || tradePath?.status === 'unreachable'}>Create trade route</Button><Button type="button" size="sm" variant="outline" disabled={tradeBusy || (!planetTradePicking && !tradeAmountValid)} onClick={() => { setPlanetTradePicking((value) => !value); setUnitMapPicking(false); setEditPicking(false); setTradeProblem(''); }}>{planetTradePicking ? 'Cancel map selection' : 'Choose destination on map'}</Button></div>
          </form></>}
          {tradeProblem && <p role="alert">{tradeProblem}</p>}{tradeNotice && <p role="status">{tradeNotice}</p>}
        </section>}
        {activeSection === 'market' && owned && !mockup && <div className="planet-panel-section"><MarketPage key={`market-${selected.id}`} demo={demo} initialSystem={selected.id} embedded onChanged={onUnitsChanged} /></div>}
        {(activeSection === 'shipyard' || activeSection === 'military') && owned && !mockup && <div className="planet-panel-section"><ProductionPage key={`${activeSection}-${selected.id}`} demo={demo} initialSystem={selected.id} mode={activeSection} embedded onChanged={onUnitsChanged} /></div>}
        {mockup && ['market', 'shipyard', 'military', 'units'].includes(activeSection) && <p className="planet-panel-section">This section is not simulated in the mockup yet. Use the shared game demo to try it.</p>}
        {activeSection === 'units' && readOnly && <section className="planet-panel-section" aria-label="Observed units"><h3>Ships and regiments</h3>{observedUnits.filter((unit) => unit.from_system === selected.id).length ? <ul>{observedUnits.filter((unit) => unit.from_system === selected.id).map((unit) => <li key={`${unit.kind}-${unit.id}`}>{unit.name} · {unit.unit_type} {unit.to_system !== unit.from_system && `→ ${nameOf(unit.to_system)}`}</li>)}</ul> : <p>No units at this system.</p>}</section>}
        {activeSection === 'units' && !mockup && (demo || gameId) && <MovementPanel key={`movement-${selected.id}`} system={selected} galaxy={galaxy} demo={demo} gameId={gameId} onChanged={onUnitsChanged} initialKind={inspectedKind} initialMovement={selectedMovement} onMovementHandled={() => setSelectedMovement(null)} mapDestination={unitMapDestination} onMapDestinationHandled={() => setUnitMapDestination(null)} choosingDestination={unitMapPicking} onDestinationsChange={setMovementDestinations} onChooseDestination={(choosing) => { if (choosing) { setUnitMapDestination(null); setPlanetTradePicking(false); setEditPicking(false); } setUnitMapPicking(choosing); }} />}
      </aside></div></div>;
  }

  return <div className="game-galaxy">
    <div><h1 className="text-xl font-semibold">Galaxy map</h1><p className="text-sm text-muted-foreground">Round {galaxy.round} · Empire {galaxy.empire_id}</p></div>
    {attentionPanel}
    <div className="planet-map game-galaxy-map" aria-label="Galaxy map">
      {(tradePicking || editPicking || unitMapPicking) && <MapSelectionPrompt source={nameOf(unitMapPicking ? selectedId ?? '' : editPicking && selectedRoute ? selectedRoute.from_system : tradeSource ?? '')} action={unitMapPicking ? 'movement' : 'trade'} onCancel={cancelMapSelection} />}
      <GalaxyViewport center={returnCenter ?? initialCenter.current} points={points} connections={connections} widthPercent={widthPercent} heightPercent={heightPercent}>
        <GalaxyMapContent galaxy={galaxy} points={points} connections={connections} selectedId={selected?.id} attention={attention} tradeDestinationReason={tradeDestinationReason} choosingTrade={tradePicking || editPicking} choosingMovement={unitMapPicking} movementDestinations={movementDestinations} selectionSourceId={unitMapPicking ? selectedId : editPicking ? selectedRoute?.from_system : tradePicking ? tradeSource : null} selectedRouteId={routeId} selectedMovement={selectedMovement} selectedForce={mapUnitsOpen && inspectedKind && selectedId ? { systemId: selectedId, kind: inspectedKind } : null} onInspectForces={!mockup && (demo || gameId) ? inspectForces : undefined} onInspectIndustry={onIndustry ? inspectIndustry : undefined} onMovement={!mockup && (demo || gameId) ? selectMovement : undefined} onSelect={(id) => void selectSystem(id)} onRoute={(id) => { if (tradePicking || editPicking || unitMapPicking) return; setSelectedMovement(null); setInspectedKind(null); setMapUnitsOpen(false); setEditingRoute(false); setTradeNotice(''); setRouteId(id); setTradeSource(null); setTradePicking(false); }} onViewPlanet={selected && !tradeSource && !editPicking && !tradePicking && !unitMapPicking ? () => { compactCenter.current = null; setPlanetOpen(true); } : undefined} onOpenPlanet={!tradeSource && !tradeBusy && !editPicking && !tradePicking && !unitMapPicking ? (id) => { setSelectedId(id); setIndustrySelection(null); setRouteId(null); compactCenter.current = null; setPlanetOpen(true); } : undefined} />
      </GalaxyViewport>
      {mapUnitsOpen && selected && !mockup && (demo || gameId) && <aside className="planet-map-actions planet-map-unit-detail" aria-label="Map unit orders"><div className="planet-panel-actions"><strong>Units at {selected.name}</strong><Button type="button" size="sm" variant="ghost" onClick={() => { setMapUnitsOpen(false); setUnitMapPicking(false); setSelectedMovement(null); }}>Close</Button></div><MovementPanel key={`map-movement-${selected.id}`} system={selected} galaxy={galaxy} demo={demo} gameId={gameId} onChanged={onUnitsChanged} initialKind={inspectedKind} initialMovement={selectedMovement} onMovementHandled={() => setSelectedMovement(null)} mapDestination={unitMapDestination} onMapDestinationHandled={() => setUnitMapDestination(null)} choosingDestination={unitMapPicking} onDestinationsChange={setMovementDestinations} onChooseDestination={(choosing) => { if (choosing) { setUnitMapDestination(null); setTradePicking(false); setEditPicking(false); } setUnitMapPicking(choosing); }} /></aside>}
      {tradeNotice && <div className="map-order-feedback" role="status">{tradeNotice}</div>}
      {galaxy.trade_routes.length > 0 && <div className="planet-map-trade-legend"><TradeLegend /></div>}
      {tradeSource && <aside className="planet-map-actions" aria-label="Create trade route"><strong>Trade from {galaxy.systems.find((system) => system.id === tradeSource)?.name}</strong>
        {tradePicking ? <p>Select a destination on the map.</p> : <form onSubmit={(event) => { event.preventDefault(); setTradePicking(true); setTradeProblem(''); }}>
          <label>Schedule<NativeSelect value={tradeSchedule} onChange={(event) => setTradeSchedule(event.target.value as typeof tradeSchedule)}><option value="recurring">Every turn</option><option value="one-time">One time</option><option value="production">All production</option></NativeSelect></label>
          {tradeSchedule !== 'production' && <TradeResourceFields source={tradeOrigin} oneTime={tradeSchedule === 'one-time'} resource={tradeResource} amount={tradeAmount} onResource={setTradeResource} onAmount={setTradeAmount} />}
          <Button type="submit" size="sm" disabled={!tradeAmountValid || tradeBusy}>Select destination</Button>
        </form>}
        <Button size="sm" variant="ghost" disabled={tradeBusy} onClick={() => { setTradeSource(null); setTradePicking(false); setTradeProblem(''); }}>Cancel</Button>{tradeProblem && <p role="alert">{tradeProblem}</p>}
      </aside>}
      {routeId && (() => { const route = galaxy.trade_routes.find((item) => item.id === routeId); return route && <aside className="planet-map-route-detail" aria-label="Trade route details"><strong>{galaxy.systems.find((system) => system.id === route.from_system)?.name} → {galaxy.systems.find((system) => system.id === route.to_system)?.name}</strong><span>{route.kind === 'GEN' ? 'All production' : `${formatResource(route.alloy)} Alloy · ${formatResource(route.energy_crystals)} Crystals · ${formatResource(route.intelligent_arrays)} Arrays`} · {route.one_time ? 'One time' : 'Every turn'}</span><TradeShipmentProgress route={route} systems={galaxy.systems} />{route.multi_hop && <p>To change this route, cancel it and create a new one.</p>}{route.can_cancel && onTrade && !route.multi_hop && <Button size="sm" variant="outline" onClick={editRoute}>Edit route</Button>}{route.can_cancel && onCancelTrade && <TradeCancelButton route={route} disabled={tradeBusy} onCancel={onCancelTrade} onBusyChange={setTradeBusy} onSuccess={() => { setRouteId(null); setEditingRoute(false); setTradeProblem(''); setTradeNotice('Cancelled: trade route.'); }} onError={setTradeProblem} />}{editingRoute && onTrade && <TradeRouteEditor key={route.id} route={route} systems={galaxy.systems} mapDestination={editDestination} choosing={editPicking} onChoose={chooseEditDestination} onSave={updateRoute} onClose={() => { setEditingRoute(false); setEditPicking(false); }} />}{tradeProblem && <p role="alert">{tradeProblem}</p>}</aside>; })()}
    </div>
    {selected && <section className="rounded-lg border border-border p-3" aria-label="Selected system">
      <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{selected.name}</h2><span className="text-sm text-muted-foreground">{selected.cities} {selected.cities === 1 ? 'city' : 'cities'} · {selected.owner_id === galaxy.empire_id ? 'Your empire' : `Empire ${selected.owner_id}`}</span>
        <Button size="sm" disabled={tradePicking || unitMapPicking || editPicking || tradeBusy} onClick={openSelectedPlanet}>{selected.owner_id === galaxy.empire_id ? 'Manage planet' : 'Inspect planet'}</Button>
        {selected.owner_id === galaxy.empire_id && onTrade && <Button size="sm" variant="outline" onClick={() => { setMapUnitsOpen(false); setTradeSource(selected.id); setTradePicking(false); setTradeProblem(''); setRouteId(null); }}>Trade</Button>}
        {!mockup && (demo || gameId) && <Button size="sm" variant="outline" onClick={() => { setSelectedMovement(null); setInspectedKind(null); setMapUnitsOpen(true); }}>Units</Button>}
      </div>
      {selected.resources ? <div className="selected-map-resources">{([['Alloy', 'alloy'], ['Energy Crystals', 'energy_crystals'], ['Intelligent Arrays', 'intelligent_arrays']] as const).map(([label, key]) => <span key={key}>{label} {selected.resources![key].toLocaleString()}{selected.production && <em> +{selected.production[key].toLocaleString()} per turn</em>}</span>)}</div> : <p className="text-sm text-muted-foreground">Detailed resources are unavailable.</p>}
      <p className="text-sm text-muted-foreground">{selected.industry && `${Object.values(selected.industry).reduce((sum, count) => sum + count, 0)} facilities · `}{selected.stationary_ships ?? 0} of your ships · {selected.stationary_regiments ?? 0} of your regiments · {galaxy.trade_routes.filter((route) => route.to_system === selected.id).length} incoming / {galaxy.trade_routes.filter((route) => route.from_system === selected.id).length} outgoing trade routes</p>
      {selected.owner_id !== galaxy.empire_id && !(selected.enemy_ships?.length) && <p className="text-sm text-muted-foreground">Defender details are unavailable here. Send a scout or check battle reports.</p>}
    </section>}
  </div>;
}

export function GalaxyPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const initialSystemId = new URLSearchParams(location.search).get('system');
  const { onEvent } = useAuth();
  const { data, error, reload, setData } = useAsync(() => api.galaxyMap(id), [id]);
  useEffect(() => onEvent((event) => { if (event.game_id === id) void reload(); }), [onEvent, id, reload]);
  return <div className="flex min-h-0 flex-1 flex-col gap-2"><div className="flex flex-wrap gap-4"><Link className="text-sm underline" to={`/games/${id}`}>Back to game</Link><Link className="text-sm underline" to={`/games/${id}/empire`}>Empire</Link><ResearchAttentionLink to={`/games/${id}/research`} points={data?.research_points_available} /><Link className="text-sm underline" to={`/games/${id}/orders`}>Orders</Link><Link className="text-sm underline" to={`/games/${id}/designs`}>Designs</Link><ProductionAttentionLink gameId={id} /><Link className="text-sm underline" to={`/games/${id}/command`}>Ships and captains</Link><Link className="text-sm underline" to={`/games/${id}/diplomacy`}>Diplomacy</Link><Link className="text-sm underline" to={`/games/${id}/market`}>Market</Link><Link className="text-sm underline" to={`/games/${id}/reports`}>Round reports</Link></div><RecentBattles gameId={id} round={data?.round} />{error && <p role="alert">{error}</p>}{data ? <GalaxyMapView galaxy={data} gameId={id} initialSystemId={initialSystemId} initialRequestKey={`${location.key}:${location.search}`} onUnitsChanged={reload} onTrade={async (route) => { await api.setTrade(id, route); await reload(); }} onCancelTrade={async (routeId) => { await api.cancelTrade(id, routeId); await reload(); }} onIndustry={async (systemId, industryId, amount) => { setData(await api.setIndustry(id, systemId, industryId, amount)); }} onIndustryChange={async (systemId, industryId, amount, targetId) => { setData(await api.industryChange(id, systemId, industryId, amount, targetId)); }} onCityAllocation={async (systemId, allocation) => { await api.cityAllocation(id, systemId, allocation); await reload(); }} /> : !error && <p>Loading galaxy…</p>}</div>;
}
