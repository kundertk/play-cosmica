import type { DesignOut } from '@/api/client';

/** Match the server's reuse rules, resolving carried drones by their contents. */
export function sameDesign(libraryDesign: DesignOut, empireDesign: DesignOut, library: DesignOut[], empire: DesignOut[], seen = new Set<string>()): boolean {
  if (libraryDesign.kind !== empireDesign.kind || libraryDesign.name !== empireDesign.name || libraryDesign.hull !== empireDesign.hull) return false;
  const pair = `${libraryDesign.id}|${empireDesign.id}`;
  if (seen.has(pair)) return false;
  const next = new Set(seen).add(pair);
  return ['fore', 'aft', 'port', 'star'].every((position) => {
    const left = libraryDesign.quads[position], right = empireDesign.quads[position];
    const a = left?.components ?? [], b = right?.components ?? [];
    if (a.length !== b.length || a.some((id, i) => id !== b[i])) return false;
    const weapons = left?.weapons ?? [], other = right?.weapons ?? [];
    if (weapons.length !== other.length) return false;
    return weapons.every((weapon, i) => {
      const match = other[i]!;
      if (weapon.type !== match.type || (weapon.facing ?? 0) !== (match.facing ?? 0)) return false;
      if (!weapon.drone || !match.drone) return !weapon.drone && !match.drone;
      const drone = library.find((design) => design.id === weapon.drone && design.kind === 'drone');
      const owned = empire.find((design) => design.id === match.drone && design.kind === 'drone');
      return !!drone && !!owned && sameDesign(drone, owned, library, empire, next);
    });
  });
}
