// How a ship moves in one tick. A port of Ship.move, setCurrentAccel and decelOutsideBorder.
import { mod360 } from './geometry.js';
import { cosDeg, sinDeg } from './math/index.js';

/** How much the ship's speed changes each tick while it speeds up or slows down. */
export const ACCEL_STEP = 0.01;
/** Outside the battle area a ship's speed is divided by this every tick. */
export const BORDER_DRAG = 1.01;

/** The part of a ship's state that movement uses and changes. */
export interface Motion {
  x: number;
  y: number;
  /** Compass heading in degrees. */
  facing: number;
  /** The speed the ship is aiming for (from its engines and mass). */
  accel: number;
  /** Turn rate in degrees per second (0 = engines for turning knocked out). */
  rotation: number;
  /** The speed it has now. */
  currentAccel: number;
  /** Which way it is turning: 1 right, -1 left, 0 straight on. */
  dRotation: number;
}

export function isOutsideBorder(x: number, y: number, worldWidth: number, worldHeight: number): boolean {
  return x < -worldWidth || x > worldWidth || y < -worldHeight || y > worldHeight;
}

/**
 * One tick of movement, in the same order as the Python version:
 *   1. the speed moves toward the target speed by at most ACCEL_STEP;
 *   2. outside the battle area the ship slows down (stops if it cannot turn);
 *   3. the direction of travel is taken from the heading BEFORE this tick's turn;
 *   4. the ship turns;
 *   5. the ship moves along the direction from step 3.
 * Difference from Python: the speed snaps to the target when it is within one step (Python stepped
 * past it and wobbled by 0.01 around it).
 */
export function stepMotion(m: Motion, interval: number, worldWidth: number, worldHeight: number, desiredSpeed = m.accel): void {
  const gap = desiredSpeed - m.currentAccel;
  if (gap !== 0) m.currentAccel = Math.abs(gap) <= ACCEL_STEP ? desiredSpeed : m.currentAccel + (gap > 0 ? ACCEL_STEP : -ACCEL_STEP);

  if (isOutsideBorder(m.x, m.y, worldWidth, worldHeight)) {
    m.currentAccel = m.rotation === 0 ? 0 : m.currentAccel / BORDER_DRAG;
  }

  const dx = sinDeg(m.facing);
  const dy = cosDeg(m.facing);
  if (m.dRotation !== 0) m.facing = mod360(m.facing + m.dRotation * m.rotation * interval);
  m.x += dx * interval * m.currentAccel;
  m.y += dy * interval * m.currentAccel;
}
