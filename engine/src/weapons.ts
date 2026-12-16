// Whether a weapon can fire this tick, and at what. Ports of Weapon.preFireCheck, aquireShipTarget,
// aquireMissileTarget, targetInRangeArc, getMyXY and loadAmmo. Firing itself comes later.
import { findOffset, mod360, targetInRangeArc } from './geometry.js';

/** Weapon state the checks read and change. Targets are ids that `Lookup` turns into something to look at. */
export interface WeaponState {
  operational: boolean;
  ams: boolean;
  /** The weapon needs a round of ammunition for each shot. */
  needsAmmo: boolean;
  /** A round is in the chamber. */
  ammoLoaded: boolean;
  /** Rounds left in the ship's stores (not counting the one in the chamber). */
  availAmmo: number;
  power: number;
  maxPower: number;
  lock: number;
  maxLock: number;
  /** The weapon's own target, or null. */
  target: number | null;
  /** Direction of the mount from the ship's center, degrees relative to the ship's facing. */
  direction: number;
  /** Distance of the mount from the ship's center. */
  distance: number;
  /** Direction the weapon points, degrees relative to the ship's facing. */
  facing: number;
  range: number;
  arc: number;
}

/** What a weapon needs to know about its ship. */
export interface WeaponShip {
  x: number;
  y: number;
  facing: number;
  /** The ship's chosen target, or null. */
  target: number | null;
  /** Ships that came near this tick (see findContacts), in first-seen order. */
  alternateTargets: readonly number[];
}

/** What a weapon needs to know about something it may shoot at (a ship, drone or missile). */
export interface TargetView {
  alive: boolean;
  x: number;
  y: number;
  isAssault: boolean;
  underAssault: boolean;
}

export type Lookup = (id: number) => TargetView;

/** One store of ammunition for a weapon type, on the ship (the component's current amount). */
export interface AmmoPool {
  amount: number;
}

/** Where the weapon is: the mount's offset from the ship's center, turned with the ship. */
export function weaponPosition(ship: Pick<WeaponShip, 'x' | 'y' | 'facing'>, w: Pick<WeaponState, 'direction' | 'distance'>): [number, number] {
  return findOffset(ship.x, ship.y, mod360(ship.facing + w.direction), w.distance);
}

/** Distance to the target if it is within the weapon's range and arc, else 0. */
export function inRangeArc(ship: Pick<WeaponShip, 'x' | 'y' | 'facing'>, w: WeaponState, t: TargetView): number {
  if (!t.alive) return 0;
  // too far away to matter (the weapon is at most `distance` from the ship's center): skip the trigonometry
  const reach = w.range + w.distance;
  if (Math.abs(t.x - ship.x) > reach || Math.abs(t.y - ship.y) > reach) return 0;
  const [x, y] = weaponPosition(ship, w);
  return targetInRangeArc(mod360(ship.facing + w.facing), x, y, t.x, t.y, w.range, w.arc);
}

/** A ship being boarded is not shot at (but the boarding ship still is). */
function beingBoarded(t: TargetView): boolean {
  return t.underAssault && !t.isAssault;
}

/**
 * Pick the weapon's target among the ships that came near: the ship's own target if it is in range
 * and arc, else the nearest one that is. If none is, the weapon takes the ship's target (even if out of range) unless
 * that is being boarded, in which case the weapon keeps what it had.
 */
export function acquireShipTarget(ship: WeaponShip, w: WeaponState, look: Lookup): void {
  let best: number | null = null;
  let bestRange = 99999;
  for (const id of ship.alternateTargets) {
    const t = look(id);
    if (!t.alive || beingBoarded(t)) continue;
    const range = inRangeArc(ship, w, t);
    if (range !== 0 && range <= w.range && id === ship.target) {
      w.target = id;
      return;
    }
    if (range !== 0 && range < bestRange && range <= w.range) {
      best = id;
      bestRange = range;
    }
  }
  if (best !== null) w.target = best;
  else if (ship.target === null || !beingBoarded(look(ship.target))) w.target = ship.target;
}

/** An anti-missile weapon picks the nearest missile in range and arc among those that came near. */
export function acquireMissileTarget(ship: WeaponShip, w: WeaponState, amsTargets: readonly number[], look: Lookup): void {
  let best: number | null = null;
  let bestRange = 99999;
  for (const id of amsTargets) {
    const t = look(id);
    if (!t.alive) continue;
    const range = inRangeArc(ship, w, t);
    if (range !== 0 && range < bestRange) {
      best = id;
      bestRange = range;
    }
  }
  if (best !== null) w.target = best;
}

/**
 * Put a round in the chamber from the first store that has one. Counts what is left in all stores.
 * A weapon that has nothing in the chamber and nothing in the stores stops working.
 * Returns whether a round is in the chamber.
 */
export function loadAmmo(w: WeaponState, pools: readonly AmmoPool[]): boolean {
  if (w.ammoLoaded) return true;
  w.availAmmo = 0;
  for (const pool of pools) {
    if (pool.amount <= 0) continue;
    w.availAmmo += pool.amount;
    if (!w.ammoLoaded) {
      pool.amount -= 1;
      w.ammoLoaded = true;
      w.availAmmo -= 1;
    }
  }
  if (w.availAmmo === 0 && !w.ammoLoaded) w.operational = false;
  return w.ammoLoaded;
}

/**
 * Can the weapon fire now? It must be working, fully charged, loaded (loading it if it needs ammo),
 * have a target in range and arc, and have finished locking on. May change the weapon's target and ammo.
 * The weapon looks for a new target when it has none, its target died, its target is not the ship's
 * (anti-missile weapons excepted) or the ship has ships nearby (`alternateTargets`).
 */
export function preFireCheck(
  ship: WeaponShip, w: WeaponState, amsTargets: readonly number[], pools: readonly AmmoPool[] | (() => readonly AmmoPool[]), look: Lookup,
): boolean {
  if (!w.operational) return false;
  if (w.power < w.maxPower) return false;
  if (w.needsAmmo && !w.ammoLoaded && !loadAmmo(w, typeof pools === 'function' ? pools() : pools)) return false;
  if (w.target === null || !look(w.target).alive || (w.target !== ship.target && !w.ams) || ship.alternateTargets.length > 0) {
    if (w.ams) acquireMissileTarget(ship, w, amsTargets, look);
    else acquireShipTarget(ship, w, look);
  }
  if (w.target === null) return false;
  if (inRangeArc(ship, w, look(w.target)) === 0) return false;
  return w.lock >= w.maxLock;
}
