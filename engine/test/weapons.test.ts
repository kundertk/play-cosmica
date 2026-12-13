import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { availablePower, chargeBattery, lockStep, powerWeapons, regenShields } from '../src/power.js';
import type { PowerWeapon } from '../src/power.js';
import { acquireMissileTarget, acquireShipTarget, inRangeArc, loadAmmo, preFireCheck, weaponPosition } from '../src/weapons.js';
import type { TargetView, WeaponShip, WeaponState } from '../src/weapons.js';

// Reference results from the Python code: scripts/make_weapon_vectors.py.
const vectors = JSON.parse(readFileSync(new URL('./vectors/weapons.json', import.meta.url), 'utf8'));
const close = (a: number, b: number, what: string) => expect(Math.abs(a - b), what).toBeLessThan(1e-9);

describe('against the Python results', () => {
  it('weapon charging (where Python\'s own energy accounting is consistent)', () => {
    let compared = 0;
    for (const v of vectors.power) {
      if (!v.consistent) continue;
      compared++;
      const ws: PowerWeapon[] = v.in.weapons.map((w: PowerWeapon) => ({ ...w }));
      const state = { allPowered: v.in.allPowered };
      const left = powerWeapons(ws, v.in.avail, state);
      const msg = JSON.stringify(v);
      close(left, v.out.left, msg);
      ws.forEach((w, i) => close(w.power, v.out.power[i], msg));
      expect(state.allPowered, msg).toBe(v.out.allPowered);
    }
    expect(compared).toBeGreaterThan(500);
  });
  it('shield regeneration', () => {
    for (const v of vectors.shields) {
      const quads = v.in.quads.map((q: { maxSP: number; currentSP: number }) => ({ ...q }));
      const left = regenShields(quads, v.in.avail, v.in.factor);
      const msg = JSON.stringify(v);
      close(left, v.out.left, msg);
      quads.forEach((q: { currentSP: number }, i: number) => close(q.currentSP, v.out.currentSP[i], msg));
    }
  });
  it('target lock timer', () => {
    for (const v of vectors.lock) close(lockStep(v.in.lock, v.in.maxLock, 0.02, v.in.operational, v.in.targetAlive), v.out, JSON.stringify(v));
  });
  it('whether a weapon is ready to fire, its new target and its ammunition', () => {
    let ready = 0;
    for (const v of vectors.ready) {
      const ship: WeaponShip = v.in.ship;
      const w: WeaponState = { ...v.in.weapon };
      const pools = v.in.pools.map((amount: number) => ({ amount }));
      const look = (id: number): TargetView => v.in.targets[id];
      const got = preFireCheck(ship, w, v.in.amsTargets, pools, look);
      const msg = JSON.stringify(v);
      expect(got, msg).toBe(v.out.ready);
      expect(w.target, msg).toBe(v.out.target);
      expect(w.ammoLoaded, msg).toBe(v.out.ammoLoaded);
      expect(w.availAmmo, msg).toBe(v.out.availAmmo);
      expect(w.operational, msg).toBe(v.out.operational);
      expect(pools.map((p: { amount: number }) => p.amount), msg).toEqual(v.out.pools);
      if (got) ready++;
    }
    expect(ready).toBeGreaterThan(50);
  });
});

const pw = (over: Partial<PowerWeapon> = {}): PowerWeapon => ({ operational: true, ams: false, power: 0, maxPower: 10, ...over });

describe('weapon charging', () => {
  it('gives each weapon an equal share', () => {
    const ws = [pw(), pw({ maxPower: 100 })];
    const left = powerWeapons(ws, 8, { allPowered: false });
    expect(ws.map((w) => w.power)).toEqual([4, 4]);
    expect(left).toBe(0);
  });
  it('a weapon that needs less than its share takes only what it needs; the rest is shared out again', () => {
    const ws = [pw({ power: 9 }), pw({ maxPower: 100 })];
    const left = powerWeapons(ws, 10, { allPowered: false });
    expect(ws.map((w) => w.power)).toEqual([10, 9]); // the first needs 1, the second gets the 9 that is left
    expect(left).toBe(0);
  });
  it('returns energy nobody needs, and marks all weapons powered', () => {
    const ws = [pw({ power: 9 })];
    const state = { allPowered: false };
    expect(powerWeapons(ws, 10, state)).toBe(9);
    expect(ws[0]!.power).toBe(10);
    expect(state.allPowered).toBe(true);
  });
  it('conserves energy: what the weapons gained plus what is left is what went in', () => {
    const ws = [pw({ power: 2 }), pw({ power: 9.5 }), pw({ maxPower: 3 }), pw({ ams: true, maxPower: 4 })];
    const before = ws.reduce((s, w) => s + w.power, 0);
    const left = powerWeapons(ws, 12, { allPowered: false });
    const after = ws.reduce((s, w) => s + w.power, 0);
    close(after - before + left, 12, 'energy');
  });
  it('charges anti-missile weapons first and one after the other', () => {
    const ws = [pw(), pw({ ams: true, maxPower: 6 }), pw({ ams: true, maxPower: 6 })];
    powerWeapons(ws, 8, { allPowered: false });
    expect(ws.map((w) => w.power)).toEqual([0, 6, 2]);
  });
  it('skips broken weapons and does nothing once everything is powered', () => {
    const ws = [pw({ operational: false })];
    expect(powerWeapons(ws, 5, { allPowered: false })).toBe(5);
    expect(ws[0]!.power).toBe(0);
    const full = [pw()];
    expect(powerWeapons(full, 5, { allPowered: true })).toBe(5);
    expect(full[0]!.power).toBe(0);
  });
  it('does nothing without energy', () => {
    const ws = [pw()];
    expect(powerWeapons(ws, 0, { allPowered: false })).toBe(0);
    expect(ws[0]!.power).toBe(0);
  });
});

describe('shields and batteries', () => {
  it('regenerates by kW times the rank factor, and hands back the unneeded energy', () => {
    const q = [{ maxSP: 100, currentSP: 90 }];
    expect(regenShields(q, 10, 2)).toBe(5); // 10 SP missing, 5 kW needed
    expect(q[0]!.currentSP).toBe(100);
  });
  it('shares energy equally between quadrants with shields, and ignores quadrants without', () => {
    const q = [{ maxSP: 100, currentSP: 0 }, { maxSP: 0, currentSP: 0 }, { maxSP: 100, currentSP: 0 }];
    expect(regenShields(q, 10, 2)).toBe(0);
    expect(q.map((x) => x.currentSP)).toEqual([10, 0, 10]);
  });
  it('a full shield gives its whole share back', () => {
    expect(regenShields([{ maxSP: 100, currentSP: 100 }, { maxSP: 100, currentSP: 0 }], 10, 1)).toBe(5);
  });
  it('available power is the battery plus one tick of generation', () => {
    expect(availablePower(3, 100, 0.02)).toBe(5);
  });
  it('the battery keeps the leftover up to its size; no battery loses it', () => {
    expect(chargeBattery(5, 10)).toBe(5);
    expect(chargeBattery(50, 10)).toBe(10);
    expect(chargeBattery(5, 0)).toBe(0);
    expect(chargeBattery(0, 10)).toBe(0);
  });
});

describe('target lock', () => {
  it('grows one tick at a time up to the maximum', () => {
    expect(lockStep(0, 1, 0.25, true, true)).toBe(0.25);
    expect(lockStep(0.9, 1, 0.25, true, true)).toBe(1);
    expect(lockStep(1, 1, 0.25, true, true)).toBe(1);
  });
  it('is lost when the weapon is broken or its target is gone', () => {
    expect(lockStep(0.5, 1, 0.25, false, true)).toBe(0);
    expect(lockStep(0.5, 1, 0.25, true, false)).toBe(0);
  });
});

const weapon = (over: Partial<WeaponState> = {}): WeaponState => ({
  operational: true, ams: false, needsAmmo: false, ammoLoaded: false, availAmmo: 0, power: 10, maxPower: 10, lock: 1, maxLock: 1, target: null,
  direction: 0, distance: 0, facing: 0, range: 30, arc: 90, ...over,
});
const shipAt = (over: Partial<WeaponShip> = {}): WeaponShip => ({ x: 0, y: 0, facing: 0, target: null, alternateTargets: [], ...over });
const tv = (over: Partial<TargetView> = {}): TargetView => ({ alive: true, x: 0, y: 10, isAssault: false, underAssault: false, ...over });

describe('weapon position and arc', () => {
  it('a mount is placed relative to the ship and turns with it', () => {
    const [x, y] = weaponPosition({ x: 0, y: 0, facing: 90 }, { direction: 90, distance: 2 });
    close(x, 0, 'x');
    close(y, -2, 'y');
  });
  it('sees a target in range and arc, and not one behind or too far', () => {
    expect(inRangeArc(shipAt(), weapon(), tv())).toBe(10);
    expect(inRangeArc(shipAt(), weapon(), tv({ y: -10 }))).toBe(0);
    expect(inRangeArc(shipAt(), weapon(), tv({ y: 31 }))).toBe(0);
    expect(inRangeArc(shipAt(), weapon(), tv({ alive: false }))).toBe(0);
  });
  it('follows the ship turning', () => {
    expect(inRangeArc(shipAt({ facing: 180 }), weapon(), tv())).toBe(0);
    expect(inRangeArc(shipAt({ facing: 180 }), weapon({ facing: 180 }), tv())).toBe(10);
  });
});

describe('weapon targets', () => {
  const world = (list: TargetView[]) => (id: number) => list[id]!;
  it('prefers the ship\'s own target when it is in range, otherwise the nearest in range', () => {
    const list = [tv({ y: 5 }), tv({ y: 20 })];
    const w = weapon();
    acquireShipTarget(shipAt({ target: 1, alternateTargets: [0, 1] }), w, world(list));
    expect(w.target).toBe(1);
    acquireShipTarget(shipAt({ target: null, alternateTargets: [1, 0] }), w, world(list));
    expect(w.target).toBe(0);
  });
  it('does not shoot a ship that is being boarded, but does shoot the boarding ship', () => {
    const w = weapon();
    acquireShipTarget(shipAt({ alternateTargets: [0] }), w, world([tv({ underAssault: true })]));
    expect(w.target).toBeNull();
    acquireShipTarget(shipAt({ alternateTargets: [0] }), w, world([tv({ underAssault: true, isAssault: true })]));
    expect(w.target).toBe(0);
  });
  it('falls back to the ship\'s target even when out of range, but keeps its old one if that is being boarded', () => {
    const w = weapon({ target: 0 });
    acquireShipTarget(shipAt({ target: 1 }), w, world([tv(), tv({ y: 500 })]));
    expect(w.target).toBe(1);
    const w2 = weapon({ target: 0 });
    acquireShipTarget(shipAt({ target: 1 }), w2, world([tv(), tv({ underAssault: true })]));
    expect(w2.target).toBe(0);
  });
  it('an anti-missile weapon takes the nearest missile in range', () => {
    const w = weapon({ ams: true });
    acquireMissileTarget(shipAt(), w, [0, 1, 2], world([tv({ y: 20 }), tv({ y: 8 }), tv({ y: 3, alive: false })]));
    expect(w.target).toBe(1);
  });
});

describe('ammunition', () => {
  it('loads one round from the first store that has one and counts the rest', () => {
    const w = weapon({ needsAmmo: true });
    const pools = [{ amount: 0 }, { amount: 2 }, { amount: 3 }];
    expect(loadAmmo(w, pools)).toBe(true);
    expect(pools.map((p) => p.amount)).toEqual([0, 1, 3]);
    expect(w.availAmmo).toBe(4);
  });
  it('a weapon with nothing to load stops working', () => {
    const w = weapon({ needsAmmo: true });
    expect(loadAmmo(w, [{ amount: 0 }])).toBe(false);
    expect(w.operational).toBe(false);
  });
  it('a loaded weapon takes nothing more', () => {
    const w = weapon({ needsAmmo: true, ammoLoaded: true });
    const pools = [{ amount: 2 }];
    expect(loadAmmo(w, pools)).toBe(true);
    expect(pools[0]!.amount).toBe(2);
  });
});

describe('ready to fire', () => {
  const look = (list: TargetView[]) => (id: number) => list[id]!;
  const ready = (w: WeaponState, ship = shipAt({ target: 0 })) => preFireCheck(ship, w, [], [], look([tv()]));
  it('is ready when charged, locked and the ship\'s target is in range and arc', () => {
    expect(ready(weapon())).toBe(true);
  });
  it('is not ready when broken, not fully charged, not locked, or the target is out of arc', () => {
    expect(ready(weapon({ operational: false }))).toBe(false);
    expect(ready(weapon({ power: 9.99 }))).toBe(false);
    expect(ready(weapon({ lock: 0.99 }))).toBe(false);
    expect(ready(weapon({ facing: 180 }))).toBe(false);
  });
  it('is not ready without a target', () => {
    expect(ready(weapon(), shipAt())).toBe(false);
  });
  it('needs a round of ammunition', () => {
    const ship = shipAt({ target: 0 });
    const w = weapon({ needsAmmo: true });
    expect(preFireCheck(ship, w, [], [{ amount: 0 }], look([tv()]))).toBe(false);
    const w2 = weapon({ needsAmmo: true });
    expect(preFireCheck(ship, w2, [], [{ amount: 1 }], look([tv()]))).toBe(true);
    expect(w2.ammoLoaded).toBe(true);
  });
  it('switches to the ship\'s new target', () => {
    const w = weapon({ target: 1 });
    expect(preFireCheck(shipAt({ target: 0 }), w, [], [], look([tv(), tv({ y: 5 })]))).toBe(true);
    expect(w.target).toBe(0);
  });
});
