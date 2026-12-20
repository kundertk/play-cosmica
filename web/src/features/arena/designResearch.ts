import type { DesignOut, GalaxyDesigner } from '@/api/client';

/** Check every part and carried drone against the empire's visible technology. */
export function designResearched(design: DesignOut, catalog: GalaxyDesigner['catalog'], library: DesignOut[], seen = new Set<string>()): boolean {
  if (seen.has(design.id)) return false;
  const found = (items: Record<string, unknown>[], ref: string) => items.some((item) => item.id === ref && item.researched === true);
  if (!found(design.kind === 'ship' ? catalog.ship_hulls : catalog.drone_hulls, design.hull)) return false;
  const next = new Set(seen).add(design.id);
  return Object.values(design.quads).every((quad) => (quad.components ?? []).every((id) => found(catalog.components, id)) &&
    (quad.weapons ?? []).every((weapon) => found(catalog.weapons, weapon.type) && (!weapon.drone || library.some((drone) => drone.id === weapon.drone && designResearched(drone, catalog, library, next)))));
}
