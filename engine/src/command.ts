import { targetRange } from './geometry.js';
import type { ShipRt } from './state.js';

export const COMMAND_LIMIT = 3;

export interface CommandLink {
  leader: number;
  target: number | null;
}

/** Build an acyclic network for one tick, preferring the nearest ships in the next available lower rank. */
export function commandLinks(
  ships: readonly ShipRt[], radiusByEmpire: readonly (number | undefined)[], standingOf: (ship: ShipRt) => { rank: number; experience: number },
): (CommandLink | undefined)[] {
  const links: (CommandLink | undefined)[] = [];
  const groups = new Map<number, { index: number; rank: number; experience: number }[]>();
  for (const [index, ship] of ships.entries()) {
    if (!radiusByEmpire[ship.empire] || !ship.alive || ship.isDrone || ship.isAssault || ship.isTransport || ship.underAssault || ship.mode === 'escape') continue;
    const group = groups.get(ship.empire) ?? [];
    group.push({ index, ...standingOf(ship) });
    groups.set(ship.empire, group);
  }
  for (const [empire, group] of groups) {
    const radius = radiusByEmpire[empire]!;
    group.sort((a, b) => b.rank - a.rank || b.experience - a.experience || a.index - b.index);
    for (const leader of group) {
      const ship = ships[leader.index]!;
      const inherited = links[leader.index]?.target;
      const target = inherited ?? ship.currentTarget;
      const nearby = group.flatMap((candidate) => {
        if (candidate.rank >= leader.rank || links[candidate.index]) return [];
        const follower = ships[candidate.index]!;
        const distance = targetRange(ship.x, ship.y, follower.x, follower.y);
        return distance <= radius ? [{ ...candidate, distance }] : [];
      });
      nearby.sort((a, b) => b.rank - a.rank || a.distance - b.distance || a.index - b.index);
      const nextRank = nearby[0]?.rank;
      for (const follower of nearby.slice(0, COMMAND_LIMIT)) {
        if (follower.rank === nextRank) links[follower.index] = { leader: leader.index, target };
      }
    }
  }
  return links;
}
