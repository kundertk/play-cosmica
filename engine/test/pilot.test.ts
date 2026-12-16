import { expect, it } from 'vitest';
import { classicTurnSpeed, pilotCommand } from '../src/pilot.js';
import type { Pilot } from '../src/generated/types.js';

const hold: Pilot = { profile: 'hold-range', rangeLow: 0.75, rangeHigh: 0.85, evasion: 'off', radarWarning: false };
const ship = { x: 0, y: 0, facing: 0, accel: 3, currentAccel: 0, rotation: 40, radius: 1 };

it('holds position while turning forward, side, and aft mounts toward a target', () => {
  for (const [facing, turn] of [[0, 0], [90, -1], [180, 1]]) {
    expect(pilotCommand(hold, {
      ship, target: { x: 0, y: 16, radius: 1 }, weapon: { facing: facing!, range: 20 },
      distance: 16, interval: 0.02, evading: false,
    })).toEqual({ turn, speed: 0 });
  }
});

it('brakes for the band and keeps moving when evasion is active', () => {
  const approaching = {
    ship: { ...ship, currentAccel: 3 }, target: { x: 0, y: 18, radius: 1 },
    weapon: { facing: 180, range: 20 }, distance: 18, interval: 0.02,
  };
  expect(pilotCommand(hold, { ...approaching, evading: false }).speed).toBeLessThan(ship.accel);
  expect(pilotCommand(hold, { ...approaching, evading: true })).toEqual({ turn: 1, speed: ship.accel });
  expect(pilotCommand({ ...hold, profile: 'maneuvering-fire' }, { ...approaching, evading: false }).speed).toBe(ship.accel);
});

it('slows a Classic turn without penalizing a small aiming correction or straight flight', () => {
  const input = { x: 0, y: 0, facing: 0, mode: 'engage', outsideBorder: false, target: { x: 0, y: 10 }, weaponFacing: 180 } as const;
  expect(classicTurnSpeed(input, 4, 1, 0.45)).toBe(1.8);
  expect(classicTurnSpeed({ ...input, weaponFacing: 359 }, 4, 1, 0.45)).toBe(4);
  expect(classicTurnSpeed(input, 4, 0, 0.45)).toBe(4);
});
