// Angles and distances for the battle area. A port of the helpers in anw/func/funcs.py.
//
// Angles are in DEGREES and work like a compass: 0 is up the screen (+y), 90 is right (+x), 180 is
// down and 270 is left. Positions are (x, y) with y growing upward.
import { atan2, cosDeg, sinDeg, toDegrees } from './math/index.js';

/** x modulo 360, in [0, 360) (like Python's %, so a tiny negative number gives 360). */
export function mod360(x: number): number {
  return x - 360 * Math.floor(x / 360);
}

/** The compass bearing from point 1 to point 2, 0..360. Two equal points give 0. */
export function relativeAngle(x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let angle: number;
  if (dx === 0) {
    angle = dy >= 0 ? 0 : 180;
  } else if (dy === 0) {
    angle = dx > 0 ? 90 : 270;
  } else {
    const a = toDegrees(atan2(Math.abs(dy), Math.abs(dx)));
    if (dx >= 0 && dy >= 0) angle = 90 - a;
    else if (dx >= 0 && dy < 0) angle = 90 + a;
    else if (dx < 0 && dy < 0) angle = 270 - a;
    else angle = 270 + a;
  }
  return mod360(angle);
}

/** The size of the smaller turn between two headings, 0..180. */
export function angleOffset(angle1: number, angle2: number): number {
  const a1 = mod360(angle1);
  const a2 = mod360(angle2);
  if (a1 + (360 - a2) < 180) return mod360(a1 - a2);
  if (a2 + (360 - a1) < 180) return mod360(a2 - a1);
  return Math.abs(a2 - a1);
}

export function targetRange(xMe: number, yMe: number, xTar: number, yTar: number): number {
  const dx = xMe - xTar;
  const dy = yMe - yTar;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Which way to turn to face a target: 1 = turn right (clockwise), -1 = turn left, 0 = already facing it. */
export function targetRotate(xMe: number, yMe: number, xTar: number, yTar: number, facing: number): 1 | 0 | -1 {
  const target = mod360(relativeAngle(xMe, yMe, xTar, yTar) - facing);
  if (target === 0 || target === 360) return 0;
  return target > 180 ? -1 : 1;
}

/**
 * The distance to the target when it is within range and inside the weapon's arc (centered on
 * `facing`, `arc` degrees wide); otherwise 0. As in the Python version, a target at exactly the same
 * place also gives 0, which callers treat as "not in range".
 */
export function targetInRangeArc(facing: number, x1: number, y1: number, x2: number, y2: number, weaponRange: number, arc: number): number {
  const range = targetRange(x1, y1, x2, y2);
  if (range > weaponRange) return 0;
  const offset = angleOffset(facing, relativeAngle(x1, y1, x2, y2));
  return offset <= arc / 2 ? range : 0;
}

export type HitPosition = 'fore' | 'aft' | 'port' | 'star';

/** Which quadrant of the target (at x2, y2, heading `rotation`) a shot from (x1, y1) strikes. */
export function hitPosition(x1: number, y1: number, x2: number, y2: number, rotation: number): HitPosition {
  const angle = mod360(relativeAngle(x2, y2, x1, y1) - rotation);
  if (angle > 45 && angle <= 135) return 'star';
  if (angle > 135 && angle < 225) return 'aft';
  if (angle >= 225 && angle <= 315) return 'port';
  return 'fore';
}

/** A point `distance` away from (x, y) along a standard math angle (0 = +x axis, counter-clockwise). */
export function xyFromAngle(x: number, y: number, distance: number, angle: number): [number, number] {
  return [x + cosDeg(angle) * distance, y + sinDeg(angle) * distance];
}

/** A point `distance` away from (x, y) along a compass heading. */
export function findOffset(x: number, y: number, direction: number, distance: number): [number, number] {
  return [x + sinDeg(direction) * distance, y + cosDeg(direction) * distance];
}

/** True when two squares overlap (touching counts): the centers' x and y are both within the summed radii. */
export function doWeCollide(xMe: number, yMe: number, radiusMe: number, xTar: number, yTar: number, radiusTar: number): boolean {
  const dist = radiusMe + radiusTar;
  return Math.abs(xMe - xTar) <= dist && Math.abs(yMe - yTar) <= dist;
}
