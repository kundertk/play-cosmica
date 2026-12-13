// Ship against ship contacts in one tick. A port of the ship-with-ship part of KWorld.checkCollide
// (ships against missiles come with the missiles).
import { doWeCollide } from './geometry.js';
import { SpatialGrid } from './grid.js';

/** What the contact pass needs to know about a ship. The pass may change `underAssault` through its callbacks. */
export interface ContactShip {
  alive: boolean;
  x: number;
  y: number;
  /** Hull radius. */
  radius: number;
  /** Bit mask of the empires this ship does not fight (see collideMask). */
  collideMask: number;
  isAssault: boolean;
  underAssault: boolean;
}

export interface ContactHandlers {
  /** Called for each living ship just before its neighbors are looked at (ships against missiles are handled here). */
  before?(ship: number): void;
  /** `other` is an enemy close enough that `ship` may want to switch to it. */
  retarget(ship: number, other: number): void;
  /** `ship` and `other` touch and at least one is an assault ship: boarding may start. */
  touch(ship: number, other: number): void;
}

/**
 * The empires a ship is friendly with, as a bit mask (bit n = empire n): every empire that has a ship
 * this ship is NOT set to attack, its own empire included. Two ships may fight each other when
 * `a.mask & ~b.mask` is not 0.
 */
export function collideMask(targets: ReadonlySet<number>, empireOfShip: readonly number[]): number {
  let mask = 0;
  for (let i = 0; i < empireOfShip.length; i++) {
    if (!targets.has(i)) mask |= 1 << empireOfShip[i]!;
  }
  return mask;
}

/**
 * Every pair (ship, other) in this order: ships in index order, and for each ship its neighbors in
 * index order. For each living ship, and each living other ship that it may fight and that is within
 * `alternateTargetRadius` (boxes, hull radius of the other included), `retarget` is called; if
 * moreover one of the two is an assault ship, neither is being boarded yet and the hulls touch,
 * `touch` is called. A handler may set `underAssault`, which later pairs in the same pass see.
 * Dead ships do not look for targets (the Python version did, to no effect).
 */
export function findContacts(ships: readonly ContactShip[], grid: SpatialGrid, alternateTargetRadius: number, maxRadius: number, handlers: ContactHandlers): void {
  grid.rebuild(ships.map((s) => s.x), ships.map((s) => s.y), (i) => ships[i]!.alive);
  for (let i = 0; i < ships.length; i++) {
    const ship = ships[i]!;
    if (!ship.alive) continue;
    handlers.before?.(i);
    for (const j of grid.query(ship.x, ship.y, alternateTargetRadius + maxRadius)) {
      const other = ships[j]!;
      if ((ship.collideMask & ~other.collideMask) === 0 || !other.alive) continue;
      if (!doWeCollide(ship.x, ship.y, alternateTargetRadius, other.x, other.y, other.radius)) continue;
      handlers.retarget(i, j);
      if ((ship.isAssault || other.isAssault) && !ship.underAssault && !other.underAssault &&
          doWeCollide(ship.x, ship.y, ship.radius, other.x, other.y, other.radius)) {
        handlers.touch(i, j);
      }
    }
  }
}

/** The same pass written as the all-pairs loop the Python version used. Only for tests. */
export function findContactsAllPairs(ships: readonly ContactShip[], alternateTargetRadius: number, handlers: ContactHandlers): void {
  for (let i = 0; i < ships.length; i++) {
    const ship = ships[i]!;
    if (!ship.alive) continue;
    handlers.before?.(i);
    for (let j = 0; j < ships.length; j++) {
      const other = ships[j]!;
      if ((ship.collideMask & ~other.collideMask) === 0 || !other.alive) continue;
      if (!doWeCollide(ship.x, ship.y, alternateTargetRadius, other.x, other.y, other.radius)) continue;
      handlers.retarget(i, j);
      if ((ship.isAssault || other.isAssault) && !ship.underAssault && !other.underAssault &&
          doWeCollide(ship.x, ship.y, ship.radius, other.x, other.y, other.radius)) {
        handlers.touch(i, j);
      }
    }
  }
}
