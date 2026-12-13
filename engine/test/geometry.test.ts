import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { angleOffset, doWeCollide, findOffset, hitPosition, mod360, relativeAngle, targetInRangeArc, targetRange, targetRotate, xyFromAngle } from '../src/geometry.js';

type Case<I extends unknown[], O> = { in: I; out: O };
const vectors = JSON.parse(readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), 'vectors', 'geometry.json'), 'utf8')) as {
  relativeAngle: Case<[number, number, number, number], number>[];
  relativeAngleAxes: Case<[number, number, number, number], number>[];
  angleOffset: Case<[number, number], number>[];
  targetRotate: Case<[number, number, number, number, number], number>[];
  targetRange: Case<[number, number, number, number], number>[];
  inRangeArc: Case<[number, number, number, number, number, number, number], number>[];
  hitPosition: Case<[number, number, number, number, number], string>[];
  xyFromAngle: Case<[number, number, number, number], [number, number]>[];
  findOffset: Case<[number, number, number, number], [number, number]>[];
  collide: Case<[number, number, number, number, number, number], number>[];
};

const TOLERANCE = 1e-9;

describe('geometry equals the Python helpers on random inputs (test/vectors/geometry.json)', () => {
  it('relativeAngle', () => {
    for (const c of vectors.relativeAngle) expect(Math.abs(relativeAngle(...c.in) - c.out), JSON.stringify(c.in)).toBeLessThan(TOLERANCE);
  });
  it('relativeAngle on the axes and diagonals', () => {
    for (const c of vectors.relativeAngleAxes) expect(relativeAngle(...c.in), JSON.stringify(c.in)).toBeCloseTo(c.out, 9);
  });
  it('angleOffset', () => {
    for (const c of vectors.angleOffset) expect(Math.abs(angleOffset(...c.in) - c.out), JSON.stringify(c.in)).toBeLessThan(TOLERANCE);
  });
  it('targetRotate (exactly)', () => {
    for (const c of vectors.targetRotate) expect(targetRotate(...c.in), JSON.stringify(c.in)).toBe(c.out);
  });
  it('targetRange', () => {
    for (const c of vectors.targetRange) expect(Math.abs(targetRange(...c.in) - c.out)).toBeLessThan(TOLERANCE);
  });
  it('targetInRangeArc: the same cases are in range and in arc, and the distances agree', () => {
    for (const c of vectors.inRangeArc) {
      const got = targetInRangeArc(...c.in);
      expect(got !== 0, JSON.stringify(c.in)).toBe(c.out !== 0);
      expect(Math.abs(got - c.out)).toBeLessThan(TOLERANCE);
    }
    expect(vectors.inRangeArc.some((c) => c.out !== 0) && vectors.inRangeArc.some((c) => c.out === 0)).toBe(true);
  });
  it('hitPosition (exactly)', () => {
    for (const c of vectors.hitPosition) expect(hitPosition(...c.in), JSON.stringify(c.in)).toBe(c.out);
    expect(new Set(vectors.hitPosition.map((c) => c.out)).size).toBe(4);
  });
  it('xyFromAngle', () => {
    for (const c of vectors.xyFromAngle) {
      const got = xyFromAngle(...c.in);
      expect(Math.abs(got[0] - c.out[0])).toBeLessThan(TOLERANCE);
      expect(Math.abs(got[1] - c.out[1])).toBeLessThan(TOLERANCE);
    }
  });
  it('findOffset', () => {
    for (const c of vectors.findOffset) {
      const got = findOffset(...c.in);
      expect(Math.abs(got[0] - c.out[0])).toBeLessThan(TOLERANCE);
      expect(Math.abs(got[1] - c.out[1])).toBeLessThan(TOLERANCE);
    }
  });
  it('doWeCollide (exactly)', () => {
    for (const c of vectors.collide) expect(doWeCollide(...c.in) ? 1 : 0, JSON.stringify(c.in)).toBe(c.out);
    expect(vectors.collide.some((c) => c.out === 1) && vectors.collide.some((c) => c.out === 0)).toBe(true);
  });
});

describe('geometry rules', () => {
  it('mod360 wraps into [0, 360)', () => {
    expect(mod360(370)).toBe(10);
    expect(mod360(-10)).toBe(350);
    expect(mod360(720)).toBe(0);
    expect(mod360(0)).toBe(0);
  });
  it('compass bearings: 0 is up, 90 right, 180 down, 270 left', () => {
    expect(relativeAngle(0, 0, 0, 5)).toBe(0);
    expect(relativeAngle(0, 0, 5, 0)).toBe(90);
    expect(relativeAngle(0, 0, 0, -5)).toBe(180);
    expect(relativeAngle(0, 0, -5, 0)).toBe(270);
    expect(relativeAngle(0, 0, 5, 5)).toBeCloseTo(45, 12);
    expect(relativeAngle(2, 2, 2, 2)).toBe(0);
  });
  it('angleOffset takes the short way round', () => {
    expect(angleOffset(10, 350)).toBe(20);
    expect(angleOffset(350, 10)).toBe(20);
    expect(angleOffset(90, 270)).toBe(180);
    expect(angleOffset(0, 0)).toBe(0);
  });
  it('targetRotate turns toward the target by the short way', () => {
    expect(targetRotate(0, 0, 0, 10, 0)).toBe(0); // dead ahead
    expect(targetRotate(0, 0, 10, 0, 0)).toBe(1); // target to the right
    expect(targetRotate(0, 0, -10, 0, 0)).toBe(-1); // target to the left
    expect(targetRotate(0, 0, 0, -10, 0)).toBe(1); // dead behind: turns right
    expect(targetRotate(0, 0, 10, 0, 350)).toBe(1); // facing 350, target at 90
    expect(targetRotate(0, 0, 10, 0, 100)).toBe(-1);
  });
  it('a target in range and arc gives its distance, anything else 0', () => {
    expect(targetInRangeArc(0, 0, 0, 0, 10, 20, 90)).toBe(10);
    expect(targetInRangeArc(0, 0, 0, 0, 30, 20, 90)).toBe(0); // too far
    expect(targetInRangeArc(90, 0, 0, 0, 10, 20, 90)).toBe(0); // outside the arc
    expect(targetInRangeArc(46, 0, 0, 10, 0, 20, 90)).toBe(10); // 44 off, arc half is 45
    expect(targetInRangeArc(44, 0, 0, 10, 0, 20, 90)).toBe(0); // 46 off
    expect(targetInRangeArc(0, 5, 5, 5, 5, 20, 360)).toBe(0); // same place: 0, as in Python
  });
  it('hitPosition names the side of the target that is hit', () => {
    expect(hitPosition(0, 10, 0, 0, 0)).toBe('fore');
    expect(hitPosition(10, 0, 0, 0, 0)).toBe('star');
    expect(hitPosition(0, -10, 0, 0, 0)).toBe('aft');
    expect(hitPosition(-10, 0, 0, 0, 0)).toBe('port');
    expect(hitPosition(0, 10, 0, 0, 90)).toBe('port'); // target turned right: the shooter is now on its left
    expect(hitPosition(0, 10, 0, 0, 180)).toBe('aft');
  });
  it('hitPosition at the exact edges: fore up to and including 45, star 45 to 135 (135 included), aft 135 to 225 (both excluded), port 225 to 315 (both included)', () => {
    // the shooter is straight ahead of the target (bearing 0); the target's heading decides the angle
    const at = (heading: number) => hitPosition(0, 10, 0, 0, heading);
    expect(at(315)).toBe('fore'); // angle 45
    expect(at(314)).toBe('star'); // angle 46
    expect(at(225)).toBe('star'); // angle 135
    expect(at(224)).toBe('aft'); // angle 136
    expect(at(136)).toBe('aft'); // angle 224
    expect(at(135)).toBe('port'); // angle 225
    expect(at(45)).toBe('port'); // angle 315
    expect(at(44)).toBe('fore'); // angle 316
  });
  it('findOffset and xyFromAngle are exact on the axes', () => {
    expect(findOffset(0, 0, 0, 10)).toEqual([0, 10]);
    expect(findOffset(0, 0, 90, 10)).toEqual([10, 0]);
    expect(xyFromAngle(0, 0, 10, 0)).toEqual([10, 0]);
    expect(xyFromAngle(0, 0, 10, 90)).toEqual([0, 10]);
  });
  it('doWeCollide counts touching boxes and compares x and y separately', () => {
    expect(doWeCollide(0, 0, 1, 2, 2, 1)).toBe(true);
    expect(doWeCollide(0, 0, 1, 3, 0, 1)).toBe(false);
    expect(doWeCollide(0, 0, 1, 2.01, 0, 1)).toBe(false);
    expect(doWeCollide(0, 0, 1, 1.9, 1.9, 1)).toBe(true); // diagonal corner: a box test, not a circle
  });
});
