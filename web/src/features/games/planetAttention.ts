import type { GalaxyMap } from '@/api/client';

/** Derive current, visible problems only; historical events need server-side read state. */
export function planetAttention(system: GalaxyMap['systems'][number], empireId: string) {
  if (system.owner_id !== empireId) return null;
  const enemies = (system.enemy_ships ?? []).reduce((sum, ship) => sum + ship.count, 0);
  if (enemies) return { kind: 'threat' as const, message: `${enemies} enemy ${enemies === 1 ? 'ship' : 'ships'} in orbit` };
  const idle = system.industry_cities_used == null ? 0 : Math.max(0, system.cities - system.industry_cities_used);
  if (idle) return { kind: 'idle' as const, message: `${idle} ${idle === 1 ? 'city has' : 'cities have'} no facility` };
  return null;
}
