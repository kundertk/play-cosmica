// Missiles in flight. A port of missile.py.
import { hitPosition, relativeAngle, mod360, targetRotate } from './geometry.js';
import type { HitPosition } from './geometry.js';
import { cosDeg, sinDeg } from './math/index.js';

/** Size of a missile for hit tests. */
export const MISSILE_RADIUS = 0.1;
/** Missile turn rate in degrees per second. */
export const MISSILE_TURN_RATE = 240;
/** A missile without tracking flies this many ticks before it burns out. */
export const UNTRACKED_LIFETIME = 400;
/** A tracking missile flies this many ticks per second of tracking time. */
export const TICKS_PER_TRACKING_SECOND = 250;

/** Plain data; part of the battle state. */
export interface MissileState {
  id: number;
  alive: boolean;
  /** Index of the ship that fired it. */
  shooter: number;
  /** The shooter's friendly-empires mask when it fired (see collideMask): the missile hits ships that have a friend the shooter lacks. */
  shooterMask: number;
  /** Index of the ship (or drone) it flies at. */
  target: number;
  x: number;
  y: number;
  facing: number;
  speed: number;
  damage: number;
  damageType: 'energy' | 'impact';
  /** The missile steers toward its target. */
  tracking: boolean;
  /** Seconds the missile may steer (0 for untracked). */
  trackingSeconds: number;
  trackedSeconds: number;
  /** Which way it turns now: 1, 0 or -1. */
  dRotation: number;
  expireCount: number;
  expireGoal: number;
  hp: number;
}

export interface MissileLaunch {
  id: number;
  shooter: number;
  shooterMask: number;
  target: number;
  /** Where the weapon is. */
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  damage: number;
  damageType: 'energy' | 'impact';
  /** Weapon's base speed, times the captain rank's missile speed factor. */
  speed: number;
  trackingSeconds: number;
  hp: number;
}

export function launchMissile(l: MissileLaunch): MissileState {
  const tracking = l.trackingSeconds > 0;
  return {
    id: l.id, alive: true, shooter: l.shooter, shooterMask: l.shooterMask, target: l.target, x: l.x, y: l.y,
    facing: relativeAngle(l.x, l.y, l.targetX, l.targetY), speed: l.speed, damage: l.damage, damageType: l.damageType,
    tracking, trackingSeconds: l.trackingSeconds, trackedSeconds: 0, dRotation: 0, expireCount: 0,
    expireGoal: tracking ? l.trackingSeconds * TICKS_PER_TRACKING_SECOND : UNTRACKED_LIFETIME, hp: l.hp,
  };
}

/** The part of its target a missile needs to steer. */
export interface MissileTarget {
  alive: boolean;
  x: number;
  y: number;
}

/**
 * One tick for a missile: first it may burn out (and then does nothing more), then it steers (if it
 * tracks, the target lives and its tracking time is not used up), then it moves one step along the
 * heading it had before turning. Differences from Python: the heading is kept in 0..360, and a
 * missile that burns out does not move one last time.
 */
export function stepMissile(m: MissileState, interval: number, target: MissileTarget): void {
  if (m.expireCount < m.expireGoal) m.expireCount += 1;
  else {
    m.alive = false;
    return;
  }
  if (m.tracking) {
    m.trackedSeconds += interval;
    m.dRotation = target.alive && m.trackedSeconds <= m.trackingSeconds ? targetRotate(m.x, m.y, target.x, target.y, m.facing) : 0;
  }
  const dx = sinDeg(m.facing);
  const dy = cosDeg(m.facing);
  if (m.dRotation !== 0) m.facing = mod360(m.facing + m.dRotation * MISSILE_TURN_RATE * interval);
  m.x += dx * interval * m.speed;
  m.y += dy * interval * m.speed;
}

/** Damage to a missile (from anti-missile fire). It is destroyed when the damage reaches its hit points. */
export function damageMissile(m: MissileState, amount: number): void {
  if (amount >= m.hp) m.alive = false;
  else m.hp -= amount;
}

export interface MissileImpact {
  damage: number;
  position: HitPosition;
}

/**
 * What a missile does to a living ship or drone it touches (the missile is then used up).
 * A ship is hit on the quadrant facing the missile; a drone has one quadrant and takes
 * `droneMultiplier` times the damage.
 */
export function missileImpact(m: Pick<MissileState, 'x' | 'y' | 'damage'>, target: { x: number; y: number; facing: number; isDrone: boolean }, droneMultiplier: number): MissileImpact {
  if (target.isDrone) return { damage: m.damage * droneMultiplier, position: 'fore' };
  return { damage: m.damage, position: hitPosition(m.x, m.y, target.x, target.y, target.facing) };
}
