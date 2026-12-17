// The hulls, components and weapons the designer offers (one request, kept for the session).
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { Catalog, QuadSpec } from '@/api/client';

export const QUADS = ['fore', 'aft', 'port', 'star'] as const;
export type Quad = (typeof QUADS)[number];
export const QUAD_LABEL: Record<Quad, string> = { fore: 'Fore', aft: 'Aft', port: 'Port', star: 'Starboard' };
/** Where a weapon points by default, in each quadrant (degrees from straight ahead, clockwise). */
export const QUAD_FACING: Record<Quad, number> = { fore: 0, aft: 180, port: 270, star: 90 };

export type ComponentInfo = Catalog['components'][number] & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type WeaponInfo = Catalog['weapons'][number] & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type HullInfo = Catalog['ship_hulls'][number] & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Lookup {
  catalog: Catalog;
  component: (id: string) => ComponentInfo | undefined;
  weapon: (id: string) => WeaponInfo | undefined;
  hull: (kind: 'ship' | 'drone', id: string) => HullInfo | undefined;
}

export function lookup(catalog: Catalog): Lookup {
  const components = new Map((catalog.components as ComponentInfo[]).map((c) => [c.id as string, c]));
  const weapons = new Map((catalog.weapons as WeaponInfo[]).map((w) => [w.id as string, w]));
  const ships = new Map((catalog.ship_hulls as HullInfo[]).map((h) => [h.id as string, h]));
  const drones = new Map((catalog.drone_hulls as HullInfo[]).map((h) => [h.id as string, h]));
  return {
    catalog,
    component: (id) => components.get(id),
    weapon: (id) => weapons.get(id),
    hull: (kind, id) => (kind === 'ship' ? ships : drones).get(id),
  };
}

let cached: Promise<Lookup> | null = null;

export function loadCatalog(): Promise<Lookup> {
  cached ??= api.catalog().then(lookup, (e: unknown) => {
    cached = null;
    throw e;
  });
  return cached;
}

export function useCatalog(enabled = true): Lookup | null {
  const [value, setValue] = useState<Lookup | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadCatalog().then((l) => live && setValue(l), () => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);
  return value;
}

/** A short description of what a component does. */
export function componentNote(c: ComponentInfo): string {
  const parts: string[] = [];
  if (c.engine) parts.push(`thrust ${c.engine}`);
  if (c.rotate) parts.push(`turning ${c.rotate}`);
  if (c.power) parts.push(`power ${c.power}`);
  if (c.battery) parts.push(`battery ${c.battery}`);
  if (c.shield) parts.push(`shield ${c.shield}`);
  if (c.armor) parts.push(`${c.armor_type} armor ${c.armor}`);
  if (c.target) parts.push(`targeting ${c.target}`);
  if (c.radar) parts.push(`radar ${c.radar}`);
  if (c.jamming) parts.push(`jamming ${c.jamming}`);
  if (c.repair) parts.push(`repair ${c.repair}`);
  if (c.marines) parts.push(`marines ${c.marines}`);
  if (c.ammo) parts.push(`ammo ${c.ammo}`);
  return parts.join(', ');
}

export function componentGroup(c: ComponentInfo): string {
  if (c.engine) return 'Engines';
  if (c.rotate) return 'Thrusters';
  if (c.power) return 'Power plants';
  if (c.battery) return 'Batteries';
  if (c.shield) return 'Shields';
  if (c.armor) return c.armor_type === 'energy' ? 'Reflective armor (against energy)' : 'Impact armor (against impact)';
  if (c.ammo) return 'Ammunition';
  if (c.marines) return 'Marines';
  if (c.target) return 'Targeting';
  if (c.radar) return 'Radar';
  if (c.jamming) return 'Jamming';
  if (c.repair) return 'Repair';
  return 'Other';
}

export function weaponGroup(w: WeaponInfo): string {
  if (w.launcher) return 'Drone launchers';
  if (w.ams) return 'Anti-missile';
  if (w.missile) return 'Missiles and torpedoes';
  return w.damage_type === 'impact' ? 'Impact guns' : 'Energy guns';
}

/** Component and weapon ids allowed on a hull function (the game's own limits). */
export function allowedComponent(l: Lookup, fn: string, hullId: string, c: ComponentInfo): boolean {
  const banned = l.catalog.component_limits[fn] ?? [];
  if (banned.includes(c.abr as string)) return false;
  if ((c.abr === 'CSE' || c.abr === 'CRT') && !['8', '9', '10', '11', '12'].includes(hullId)) return false;
  return true;
}

export function allowedWeapon(l: Lookup, fn: string, w: WeaponInfo): boolean {
  return !(l.catalog.weapon_limits[fn] ?? []).includes(w.abr as string);
}

export function slotsUsed(l: Lookup, q: QuadSpec): number {
  return (q.components?.length ?? 0) + (q.weapons ?? []).reduce((n, w) => n + (l.weapon(w.type)?.slots ?? 0), 0);
}

/** Counts of each component of a quadrant, for showing a design in a few words ("3 x Ultra Shield Generators"). */
export function componentCounts(l: Lookup, q: QuadSpec): { id: string; name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const id of q.components ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([id, count]) => ({ id, name: (l.component(id)?.name as string | undefined) ?? id, count }));
}
