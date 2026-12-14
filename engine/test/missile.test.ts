import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { damageMissile, launchMissile, missileImpact, stepMissile } from '../src/missile.js';
import type { MissileLaunch } from '../src/missile.js';

// Reference flights from the Python Missile class: scripts/make_missile_vectors.py.
const vectors = JSON.parse(readFileSync(new URL('./vectors/missile.json', import.meta.url), 'utf8'));

const angleGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('flights equal the Python Missile', () => {
  it('position, heading and when it burns out, tick by tick', { timeout: 60000 }, () => {
    let tracked = 0;
    for (const c of vectors.cases) {
      const i = c.in;
      const speed = c.out.speed;
      const m = launchMissile({
        id: 1, shooter: 0, shooterMask: 1, target: 1, x: i.x, y: i.y, targetX: i.target.x, targetY: i.target.y, damage: 10, damageType: 'energy',
        speed, trackingSeconds: i.tracking, hp: i.hp,
      });
      expect(m.expireGoal, JSON.stringify(i)).toBe(c.out.expireGoal);
      const target = { alive: true, x: i.target.x, y: i.target.y };
      for (let t = 0; t < i.ticks; t++) {
        if (i.targetDiesAt === t) target.alive = false;
        target.x += i.velocity[0];
        target.y += i.velocity[1];
        if (!m.alive) break;
        stepMissile(m, vectors.interval, target);
        const want = c.out.track[t];
        const msg = `tick ${t} ${JSON.stringify(i)}`;
        expect(m.alive, msg).toBe(want[3]);
        if (!want[3]) break;   // Python moves once more as it burns out; TypeScript does not
        expect(Math.abs(m.x - want[0]), msg).toBeLessThan(1e-6);
        expect(Math.abs(m.y - want[1]), msg).toBeLessThan(1e-6);
        expect(angleGap(m.facing, want[2]), msg).toBeLessThan(1e-6);
      }
      if (i.tracking > 0) tracked++;
    }
    expect(tracked).toBeGreaterThan(40);
  });
});

const launch = (over: Partial<MissileLaunch> = {}): MissileLaunch => ({
  id: 1, shooter: 0, shooterMask: 1, target: 1, x: 0, y: 0, targetX: 0, targetY: 10, damage: 10, damageType: 'impact', speed: 5, trackingSeconds: 0, hp: 3, ...over,
});
const alive = { alive: true, x: 0, y: 10 };

describe('a missile', () => {
  it('starts pointing at the target', () => {
    expect(launchMissile(launch({ targetX: 10, targetY: 0 })).facing).toBe(90);
  });
  it('flies straight at its speed when it does not track', () => {
    const m = launchMissile(launch({ targetX: 10, targetY: 10 }));
    stepMissile(m, 0.02, { alive: true, x: -100, y: 0 });
    expect(m.x).toBeCloseTo(Math.SQRT1_2 * 0.02 * 5, 9);
    expect(m.facing).toBeCloseTo(45, 9);
  });
  it('burns out after 400 ticks without tracking, and after 250 per tracking second with it', () => {
    const plain = launchMissile(launch());
    let ticks = 0;
    while (plain.alive) { stepMissile(plain, 0.02, alive); ticks++; }
    expect(ticks).toBe(401);
    const tracked = launchMissile(launch({ trackingSeconds: 2 }));
    expect(tracked.expireGoal).toBe(500);
  });
  it('steers toward its target while it tracks, and stops steering when the target dies or tracking time is over', () => {
    const m = launchMissile(launch({ trackingSeconds: 1 }));
    stepMissile(m, 0.02, { alive: true, x: 10, y: 0 });
    expect(m.dRotation).toBe(1);
    expect(m.facing).toBeCloseTo(4.8, 9);       // 240 degrees per second
    expect(m.y).toBeCloseTo(0.1, 9);            // but the first step still goes along the old heading
    expect(m.x).toBe(0);
    stepMissile(m, 0.02, { alive: true, x: 10, y: 0 });
    expect(m.facing).toBeCloseTo(9.6, 9);
    stepMissile(m, 0.02, { alive: false, x: 10, y: 0 });
    expect(m.dRotation).toBe(0);
    const late = launchMissile(launch({ trackingSeconds: 0.02 }));
    stepMissile(late, 0.02, { alive: true, x: 10, y: 0 });
    stepMissile(late, 0.02, { alive: true, x: 10, y: 0 });
    expect(late.dRotation).toBe(0);
  });
  it('is destroyed when the damage reaches its hit points', () => {
    const m = launchMissile(launch({ hp: 10 }));
    damageMissile(m, 9);
    expect(m.alive).toBe(true);
    expect(m.hp).toBe(1);
    damageMissile(m, 1);
    expect(m.alive).toBe(false);
  });
  it('hits a ship on the side facing it and a drone at triple damage on its only quadrant', () => {
    const m = { x: 0, y: 10, damage: 10 };
    expect(missileImpact(m, { x: 0, y: 0, facing: 0, isDrone: false }, 3)).toEqual({ damage: 10, position: 'fore' });
    expect(missileImpact(m, { x: 0, y: 0, facing: 180, isDrone: false }, 3)).toEqual({ damage: 10, position: 'aft' });
    expect(missileImpact(m, { x: 0, y: 0, facing: 90, isDrone: true }, 3)).toEqual({ damage: 30, position: 'fore' });
  });
});
