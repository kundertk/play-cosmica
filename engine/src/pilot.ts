import { angleOffset, mod360, relativeAngle, targetRotate } from './geometry.js';
import { ACCEL_STEP } from './movement.js';
import type { RangePilot } from './generated/types.js';
import { ESCAPE_STRUCTURE } from './targeting.js';
import type { RotateInput } from './targeting.js';
import { Rng } from './math/index.js';

/** Individual tendencies sampled once at battle setup and kept with the ship. */
export interface PilotTraits {
  response: number;
  delay: number;
  speed: number;
  range: number;
  retreat: number;
}

export function pilotTraits(seed: number, shipIndex: number, variation: number): PilotTraits {
  // A separate stream keeps fleet and combat dice independent of the pilot rolls.
  const rng = new Rng((seed ^ Math.imul(shipIndex + 1, 0x9e3779b1)) >>> 0);
  const signed = () => rng.float() * 2 - 1;
  return {
    response: 1 + signed() * 0.4 * variation,
    delay: rng.float() * 0.5 * variation,
    speed: 1 - rng.float() * 0.18 * variation,
    range: 1 - rng.float() * 0.16 * variation,
    retreat: ESCAPE_STRUCTURE + signed() * 0.1 * variation,
  };
}

interface PilotInput {
  ship: { x: number; y: number; facing: number; accel: number; currentAccel: number; rotation: number; radius: number };
  target: { x: number; y: number; radius: number };
  weapon: { facing: number; range: number };
  distance: number;
  interval: number;
  evading: boolean;
  rangeScale?: number;
}

export function pilotCommand(pilot: RangePilot, input: PilotInput): { turn: 1 | -1 | 0; speed: number } {
  const { ship, target, weapon, distance, interval, evading } = input;
  const bearing = relativeAngle(ship.x, ship.y, target.x, target.y);
  const firingHeading = mod360(bearing - weapon.facing);
  const range = weapon.range * (input.rangeScale ?? 1);
  const lower = range * pilot.rangeLow;
  const upper = range * pilot.rangeHigh;
  const midpoint = (lower + upper) / 2;
  const maneuvering = pilot.profile === 'maneuvering-fire';

  let heading = firingHeading;
  let speed = maneuvering ? ship.accel * 0.65 : 0;
  if (evading) {
    const aft = angleOffset(weapon.facing, 180) <= 60;
    heading = aft ? firingHeading : mod360(bearing + (angleOffset(ship.facing, bearing + 105) <= angleOffset(ship.facing, bearing - 105) ? 105 : -105));
    speed = ship.accel;
  } else if (distance > upper) {
    heading = bearing;
    const stopDistance = ship.currentAccel * ship.currentAccel * interval / (2 * ACCEL_STEP);
    const turnTime = ship.rotation > 0 ? angleOffset(ship.facing, firingHeading) / ship.rotation : 0;
    const remaining = distance - midpoint;
    if (maneuvering || remaining > stopDistance + ship.currentAccel * turnTime) {
      speed = ship.accel;
    } else {
      speed = Math.min(ship.accel, Math.sqrt(2 * ACCEL_STEP * Math.max(0, remaining - ship.currentAccel * turnTime) / interval));
    }
  } else if (distance < lower || distance < ship.radius + target.radius) {
    heading = mod360(bearing + 180);
    speed = Math.min(ship.accel, Math.sqrt(2 * ACCEL_STEP * Math.max(0, midpoint - distance) / interval));
  }

  const offset = angleOffset(ship.facing, heading);
  if (!evading && offset > 35) speed = 0;
  const turn = offset <= ship.rotation * interval / 2
    ? 0
    : targetRotate(ship.x, ship.y, target.x, target.y, mod360(ship.facing + bearing - heading));
  return { turn, speed };
}

/** Keep Classic steering and apply the configured speed only to deliberate turns. */
export function classicTurnSpeed(input: RotateInput, speed: number, turn: number, fraction: number): number {
  if (turn === 0) return speed;
  if (!input.outsideBorder && input.target === null) return speed * fraction;
  const target = input.outsideBorder ? { x: 0, y: 0 } : input.target!;
  const bearing = relativeAngle(input.x, input.y, target.x, target.y);
  const aim = !input.outsideBorder && input.mode === 'engage' ? input.weaponFacing ?? input.facing : input.facing;
  const error = angleOffset(aim, bearing);
  const turnAngle = !input.outsideBorder && input.mode === 'escape' ? 180 - error : error;
  // Classic can alternate left and right within one turn step. Small aim corrections keep normal speed.
  return turnAngle > 8 ? speed * fraction : speed;
}
