import { describe, expect, it } from 'vitest';
import { ACCEL_STEP, BORDER_DRAG, isOutsideBorder, stepMotion } from '../src/movement.js';
import type { Motion } from '../src/movement.js';

const W = 200;
const H = 200;
const DT = 0.02;
const ship = (over: Partial<Motion> = {}): Motion => ({ x: 0, y: 0, facing: 0, accel: 2, rotation: 60, currentAccel: 2, dRotation: 0, ...over });
const run = (m: Motion, ticks: number) => { for (let i = 0; i < ticks; i++) stepMotion(m, DT, W, H); };

describe('speed', () => {
  it('rises 0.01 per tick toward the target speed', () => {
    const m = ship({ currentAccel: 0, accel: 1 });
    stepMotion(m, DT, W, H);
    expect(m.currentAccel).toBeCloseTo(ACCEL_STEP, 12);
    run(m, 49);
    expect(m.currentAccel).toBeCloseTo(0.5, 9);
  });
  it('reaches the target speed exactly and stays there', () => {
    const m = ship({ currentAccel: 0, accel: 2.86 });
    run(m, 400);
    expect(m.currentAccel).toBe(2.86);
  });
  it('falls 0.01 per tick when the target is lower (engines knocked out)', () => {
    const m = ship({ currentAccel: 2, accel: 0 });
    run(m, 10);
    expect(m.currentAccel).toBeCloseTo(1.9, 9);
    run(m, 300);
    expect(m.currentAccel).toBe(0);
  });
  it('does not overshoot when the gap is smaller than a step', () => {
    const m = ship({ currentAccel: 1.995, accel: 2 });
    stepMotion(m, DT, W, H);
    expect(m.currentAccel).toBe(2);
  });
});

describe('position', () => {
  it('moves along the heading: 0 is +y, 90 is +x, 180 is -y, 270 is -x', () => {
    for (const [facing, dx, dy] of [[0, 0, 1], [90, 1, 0], [180, 0, -1], [270, -1, 0]] as const) {
      const m = ship({ facing, accel: 5, currentAccel: 5 });
      stepMotion(m, 1, W, H);
      expect([m.x, m.y]).toEqual([dx * 5, dy * 5]);
    }
  });
  it('travels speed x time', () => {
    const m = ship({ accel: 2, currentAccel: 2 });
    run(m, 500);                                   // 10 seconds at 2 per second
    expect(m.y).toBeCloseTo(20, 9);
    expect(m.x).toBe(0);
  });
  it('uses the heading from before this tick\'s turn', () => {
    const m = ship({ facing: 0, dRotation: 1, rotation: 90, accel: 5, currentAccel: 5 });
    stepMotion(m, 1, W, H);                        // turns 90 degrees, but moves along the old heading (up)
    expect(m.facing).toBe(90);
    expect([m.x, m.y]).toEqual([0, 5]);
    stepMotion(m, 1, W, H);                        // now along the new heading
    expect(m.x).toBeCloseTo(5, 12);
  });
});

describe('turning', () => {
  it('turns at the turn rate, right for 1 and left for -1', () => {
    const right = ship({ dRotation: 1, rotation: 30 });
    run(right, 50);                                // 1 second
    expect(right.facing).toBeCloseTo(30, 9);
    const left = ship({ dRotation: -1, rotation: 30 });
    run(left, 50);
    expect(left.facing).toBeCloseTo(330, 9);       // wrapped into 0..360
  });
  it('does not turn when it should go straight', () => {
    const m = ship({ dRotation: 0 });
    run(m, 100);
    expect(m.facing).toBe(0);
  });
  it('keeps the heading within 0..360 however long it turns', () => {
    const m = ship({ dRotation: 1, rotation: 60 });
    run(m, 5000);
    expect(m.facing).toBeGreaterThanOrEqual(0);
    expect(m.facing).toBeLessThan(360);
  });
});

describe('the edge of the battle area', () => {
  it('is a box from -200 to +200 in x and y', () => {
    expect(isOutsideBorder(200, 200, W, H)).toBe(false);
    expect(isOutsideBorder(-200, -200, W, H)).toBe(false);
    expect(isOutsideBorder(200.01, 0, W, H)).toBe(true);
    expect(isOutsideBorder(0, -200.01, W, H)).toBe(true);
  });
  it('a ship outside slows down by a percent a tick', () => {
    const m = ship({ x: 250, accel: 2, currentAccel: 2 });
    stepMotion(m, DT, W, H);
    expect(m.currentAccel).toBeCloseTo(2 / BORDER_DRAG, 12);
  });
  it('a ship outside that cannot turn stops at once', () => {
    const m = ship({ x: 250, rotation: 0 });
    stepMotion(m, DT, W, H);
    expect(m.currentAccel).toBe(0);
    expect(m.x).toBe(250);
  });
  it('a ship inside is not slowed', () => {
    const m = ship({ x: 199 });
    stepMotion(m, DT, W, H);
    expect(m.currentAccel).toBe(2);
  });
});

describe('determinism', () => {
  it('the same start gives bit-identical positions', () => {
    const a = ship({ dRotation: 1, rotation: 37.5, currentAccel: 0, accel: 2.33 });
    const b = ship({ dRotation: 1, rotation: 37.5, currentAccel: 0, accel: 2.33 });
    run(a, 3000);
    run(b, 3000);
    expect(Object.is(a.x, b.x) && Object.is(a.y, b.y) && Object.is(a.facing, b.facing)).toBe(true);
  });
});
