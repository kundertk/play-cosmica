import { useState } from 'react';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { GalaxyMapView } from '@/features/games/GalaxyPage';

const families = [[1, 'Alloy Factory'], [4, 'Crystal Mine'], [7, 'Synthetic System'], [16, 'Radar Station'], [31, 'Shipyard'], [37, 'Warp Gate']] as const;
const options: GalaxyMap['industry_options'] = families.flatMap(([id, name]) => ['Basic', 'Advanced', 'Intelligent'].map((tier, index) => ({
  id: String(id + index), name: `${tier} ${name}`, researched: true, cities: 1,
  cost_credits: 1000 * (index + 1), cost_alloy: 100 * (index + 1), cost_energy_crystals: 0, cost_intelligent_arrays: 0,
})));

function usedCities(system: GalaxyMap['systems'][number]) {
  const cities = (id: string) => options.find((option) => option.id === id)?.cities ?? 0;
  const total = (items: Record<string, number> | null) => Object.entries(items ?? {}).reduce((sum, [id, amount]) => sum + cities(id) * amount, 0);
  return total(system.industry) + total(system.pending_industry) + (system.pending_industry_changes ?? []).reduce((sum, change) => sum + Math.max(0, (change.target_id ? cities(change.target_id) : 0) - cities(change.source_id)) * change.amount, 0);
}

function initialGalaxy(): GalaxyMap {
  const system = (id: string, name: string, x: number, y: number, industry: Record<string, number>, ships = 0): GalaxyMap['systems'][number] => ({
    id, name, x, y, owner_id: '1', cities: 10, connections: [], industry, pending_industry: {}, pending_industry_changes: [],
    city_allocation: [5, 3, 2], industry_cities_used: 0, shipyard_capacity: null, resources: { alloy: 1000, energy_crystals: 500, intelligent_arrays: 250 },
    production: { alloy: 50, energy_crystals: 30, intelligent_arrays: 20 }, stationary_ships: ships, stationary_regiments: 0, enemy_ships: [],
    orbit_ships: Array.from({ length: ships }, () => ({ hull: 'SCT', size: 'small' as const })),
  });
  const systems = [system('1', 'Halcyon', 1, 1, { '1': 2, '4': 1, '16': 1, '31': 1, '37': 1 }, 3), system('2', 'Vesper', 2, 1, { '1': 2, '4': 1, '7': 1, '16': 1, '31': 1 }), system('3', 'Nereid', 2, 2, { '7': 3, '37': 1 })];
  systems.forEach((item) => { item.industry_cities_used = usedCities(item); });
  systems[1]!.enemy_ships = [
    { empire_id: '2', hull: 'SCT', size: 'small', count: 2 },
    { empire_id: '2', hull: 'COR', size: 'small', count: 2 },
    { empire_id: '2', hull: 'FRG', size: 'large', count: 2 },
    { empire_id: '2', hull: 'CRU', size: 'large', count: 1 },
  ];
  systems[2]!.owner_id = '2';
  systems[2]!.industry_cities_used = null;
  systems[0]!.connections = ['2']; systems[1]!.connections = ['1', '3']; systems[2]!.connections = ['2'];
  return { empire_id: '1', research_points_available: 0, round: 1, systems, industry_options: options, trade_routes: [], unit_movements: [] };
}

export function PlanetMockup() {
  const [galaxy, setGalaxy] = useState(initialGalaxy);
  function updateSystem(id: string, change: (system: GalaxyMap['systems'][number]) => GalaxyMap['systems'][number]) {
    setGalaxy((current) => ({ ...current, systems: current.systems.map((system) => {
      if (system.id !== id) return system;
      const updated = change(system);
      return { ...updated, industry_cities_used: updated.owner_id === current.empire_id ? usedCities(updated) : null };
    }) }));
  }
  function advance() {
    setGalaxy((current) => ({ ...current, round: current.round + 1, systems: current.systems.map((system) => {
      const industry = { ...system.industry };
      for (const [id, amount] of Object.entries(system.pending_industry ?? {})) industry[id] = (industry[id] ?? 0) + amount;
      for (const change of system.pending_industry_changes ?? []) {
        industry[change.source_id] = Math.max(0, (industry[change.source_id] ?? 0) - change.amount);
        if (change.target_id) industry[change.target_id] = (industry[change.target_id] ?? 0) + change.amount;
      }
      const updated = { ...system, industry, pending_industry: {}, pending_industry_changes: [] };
      return { ...updated, industry_cities_used: updated.owner_id === current.empire_id ? usedCities(updated) : null };
    }) }));
  }
  return <div className="planet-mockup flex min-h-0 flex-col gap-2">
    <div className="flex flex-wrap items-center gap-2"><strong>Fictional planet sandbox</strong><Button size="sm" onClick={advance}>Advance mockup turn</Button><Button size="sm" variant="outline" onClick={() => setGalaxy(initialGalaxy())}>Reset mockup</Button></div>
    <p className="text-sm text-muted-foreground">Local sample data · Resets when you leave this view. Industry, city allocation and trade are illustrative and do not apply game rules.</p>
    <GalaxyMapView galaxy={galaxy} mockup
      onCityAllocation={async (id, allocation) => { updateSystem(id, (system) => ({ ...system, city_allocation: [allocation.alloy, allocation.energy_crystals, allocation.intelligent_arrays] })); }}
      onIndustry={async (id, industryId, amount) => { updateSystem(id, (system) => ({ ...system, pending_industry: { ...system.pending_industry, [industryId]: amount } })); }}
      onIndustryChange={async (id, sourceId, amount, targetId) => { updateSystem(id, (system) => ({ ...system, pending_industry_changes: [...(system.pending_industry_changes ?? []).filter((change) => change.source_id !== sourceId), ...(amount ? [{ source_id: sourceId, amount, target_id: targetId }] : [])] })); }}
      onTrade={async (route) => { const { replace_id, request_id, ...values } = route; setGalaxy((current) => {
        const original = current.trade_routes.find((item) => item.id === replace_id);
        const originalBase = original && `${original.from_system}-${original.to_system}-${original.kind}`;
        const base = `${route.from_system}-${route.to_system}-${route.kind}`;
        const id = original && original.id !== originalBase && route.kind === 'REG' ? original.id : request_id ? `${base}-o${request_id}` : base;
        return { ...current, trade_routes: [...current.trade_routes.filter((item) => item.id !== replace_id && item.id !== id), { ...values, id, can_cancel: true, multi_hop: false, path: [], shipments: [] }] };
      }); }}
      onCancelTrade={async (id) => { setGalaxy((current) => ({ ...current, trade_routes: current.trade_routes.filter((route) => route.id !== id) })); }} />
  </div>;
}
