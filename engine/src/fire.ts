// Firing a direct weapon or an anti-missile weapon. Ports of Weapon.fireDirect, fireAMS and the
// bookkeeping in Weapon.fire. Missiles and drone launches come later.
import { hitPosition } from './geometry.js';
import type { HitPosition } from './geometry.js';
import type { WeaponState } from './weapons.js';

/** Where random numbers come from: the battle's generator (`Rng` has this method). */
export interface Dice {
  d100(): number;
}

export type ShotResult = 'miss' | 'dodged' | 'hit';

/**
 * A shot from a direct weapon (laser, gun): roll 1..100; at or below the captain's hit chance it hits.
 * A ship shooting at a drone rolls again for the drone's dodge: at or below the captain's drone dodge
 * value the drone gets away. (That second roll happens only after a hit, and not for drones shooting at drones.)
 * Rolls are drawn in this order from `dice`, so the sequence is the same on both sides.
 */
export function directShot(dice: Dice, toHit: number, droneDodge: number, targetIsDrone: boolean, shooterIsDrone: boolean): ShotResult {
  if (dice.d100() > toHit) return 'miss';
  if (targetIsDrone && !shooterIsDrone && dice.d100() <= droneDodge) return 'dodged';
  return 'hit';
}

/** A shot from an anti-missile weapon: one roll, at or below the captain's hit chance it hits the missile. */
export function amsShot(dice: Dice, toHit: number): boolean {
  return dice.d100() <= toHit;
}

/** The quadrant of the target that a shot from the shooter's center hits. */
export function quadrantHit(shooter: { x: number; y: number }, target: { x: number; y: number; facing: number }): HitPosition {
  return hitPosition(shooter.x, shooter.y, target.x, target.y, target.facing);
}

/**
 * What firing uses up: the round in the chamber, all stored power and the target lock.
 * The caller also clears the ship's "all weapons powered" flag, so the weapon is charged again.
 */
export function spendShot(w: WeaponState): void {
  w.ammoLoaded = false;
  w.power = 0;
  w.lock = 0;
}
