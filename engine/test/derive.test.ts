import { describe, expect, it } from 'vitest';
import { QUADRANTS, accelerationFor, deriveShipStats, rankFor, rotationRateFor, round2 } from '../src/derive.js';
import type { DeriveInput } from '../src/derive.js';
import type { BattleRequest, Rules } from '../src/index.js';
import { makeDesign, makeRules } from './builders.js';
import type { Parts } from './builders.js';
import { BATTLES, fixture } from './fixtures.js';

// ----------------------------------------------------------------------------- against the Python version

interface Oracle {
  rank: string; rankID: number; mass: number; thrust: number; rotation: number; accel: number; maxBattery: number; currentPower: number;
  radar: number; jamming: number; repair: number; maxAssault: number; assaultStrength: number; strength: number; isAssault: number;
  radius: number; externalRadius: number; range: number; activeWeapons: string[]; amsWeapons: string[];
  quads: Record<string, Record<string, number | string>>;
  weapons: Record<string, { operational: number; currentHP: number; maxHP: number; maxLock: number; direction: number; distance: number; range: number; ams: number }>;
}

describe.each(BATTLES)('derived stats equal the Python version for %s', (name) => {
  const request = fixture<BattleRequest>(`${name}.request.json`);
  const rules = fixture<Rules>('rules.json');
  const oracle = fixture<Record<string, Oracle>>(`${name}.initial-stats.json`);

  function derive(shipId: string) {
    const ship = request.battle.ships[shipId]!;
    const design = request.battle.empires[ship.empireId]!.shipDesigns[ship.designId]!;
    return deriveShipStats({ ship, design, rules, experience: request.battle.captains[ship.captainId]!.experience });
  }

  it('covers every ship', () => {
    expect(Object.keys(oracle).sort()).toEqual(Object.keys(request.battle.ships).sort());
  });

  it.each(Object.keys(oracle))('ship %s: totals', (shipId) => {
    const want = oracle[shipId]!;
    const got = derive(shipId);
    expect(got.rank).toBe(want.rank);
    expect(got.rankId).toBe(want.rankID);
    expect(got.mass).toBeCloseTo(want.mass, 6);
    expect(got.thrust).toBeCloseTo(want.thrust, 6);
    expect(got.maxBattery).toBeCloseTo(want.maxBattery, 6);
    expect(got.power).toBeCloseTo(want.currentPower, 6);
    expect(got.radar).toBe(want.radar);
    expect(got.jamming).toBe(want.jamming);
    expect(got.repair).toBe(want.repair);
    expect(got.maxAssault).toBe(want.maxAssault);
    expect(got.assaultStrength).toBeCloseTo(want.assaultStrength, 6);
    expect(got.strength).toBeCloseTo(want.strength, 6);
    expect(got.isAssault).toBe(want.isAssault === 1);
    expect(got.radius).toBe(want.radius);
    expect(got.externalRadius).toBe(want.externalRadius);
    expect(got.range).toBe(want.range);
    // acceleration and turn rate are rounded to 2 places; Python rounded half to even, we round half up
    expect(Math.abs(got.accel - want.accel)).toBeLessThanOrEqual(0.0100001);
    expect(Math.abs(got.rotation - want.rotation)).toBeLessThanOrEqual(0.0100001);
  });

  it.each(Object.keys(oracle))('ship %s: quadrants', (shipId) => {
    const got = derive(shipId);
    for (const position of QUADRANTS) {
      const want = oracle[shipId]!.quads[position];
      if (want === undefined) continue;
      const q = got.quads[position];
      for (const field of ['maxSP', 'genSP', 'maxAP', 'target', 'maxPower', 'maxBattery', 'thrust', 'rotation', 'radar', 'jamming', 'repair', 'maxAssault', 'mass'] as const) {
        expect(q[field], `${position}.${field}`).toBeCloseTo(want[field] as number, 6);
      }
      expect(q.typeAP).toBe(want['typeAP']);
      expect(q.components).toBe(want['components']);
    }
  });

  it.each(Object.keys(oracle))('ship %s: weapons', (shipId) => {
    const want = oracle[shipId]!;
    const got = derive(shipId);
    expect(got.weapons.map((w) => w.key).sort()).toEqual(Object.keys(want.weapons).sort());
    for (const w of got.weapons) {
      const o = want.weapons[w.key]!;
      expect(w.operational, w.key).toBe(o.operational === 1);
      expect(w.currentHP, w.key).toBe(o.currentHP);
      expect(w.maxHP, w.key).toBe(o.maxHP);
      expect(w.range, w.key).toBe(o.range);
      expect(w.ams, w.key).toBe(o.ams === 1);
      expect(w.direction, w.key).toBe(o.direction);
      expect(w.distance, w.key).toBeCloseTo(o.distance, 9);
      if (w.operational) expect(w.maxLock, w.key).toBeCloseTo(o.maxLock, 9);
    }
  });

  it.each(Object.keys(oracle))('ship %s: weapon lists (same weapons, longest range first)', (shipId) => {
    const want = oracle[shipId]!;
    const got = derive(shipId);
    expect([...got.activeWeapons].sort()).toEqual([...want.activeWeapons].sort());
    expect([...got.amsWeapons].sort()).toEqual([...want.amsWeapons].sort());
    const ranges = got.activeWeapons.map((key) => got.weapons.find((w) => w.key === key)!.range);
    expect(ranges).toEqual([...ranges].sort((a, b) => b - a));
  });
});

// ----------------------------------------------------------------------------- the rules, one at a time

const rules: Rules = makeRules();
const FULL = { currentISP: 20000, isTransport: false } as const;

function derive(parts: Parts, over: { ship?: Partial<DeriveInput['ship']>; experience?: number; drone?: boolean } = {}, hullId = '1') {
  const { ship, ...rest } = over;
  return deriveShipStats({ ship: { ...FULL, ...ship }, design: makeDesign(parts, hullId), rules, experience: 0, ...rest });
}

describe('totals are sums over the components', () => {
  const parts: Parts = { fore: { components: ['1', '2'] }, aft: { components: ['3', '4'] }, port: { components: ['8', '9'] }, star: { components: ['5', '6'] } };

  it('adds mass of the hull and every component', () => {
    expect(derive(parts).mass).toBe(10000 + 2000 + 1000 + 3000 + 500 + 100 + 100 + 800 + 100);
  });
  it('adds power, battery, thrust, radar, jamming and repair', () => {
    const s = derive(parts);
    expect(s.power).toBe(500);
    expect(s.maxBattery).toBe(200 + 1000);
    expect(s.thrust).toBe(100);
    expect([s.radar, s.jamming, s.repair]).toEqual([2, 1, 5]);
  });
  it('keeps shields, armor and targeting per quadrant', () => {
    const s = derive(parts);
    expect(s.quads.aft.maxSP).toBe(300);
    expect(s.quads.aft.genSP).toBe(3);
    expect(s.quads.star.maxAP).toBe(400);
    expect(s.quads.star.typeAP).toBe('energy');
    expect(s.quads.star.target).toBe(50);
    expect(s.quads.fore.maxSP).toBe(0);
  });
});

describe('a damaged hull scales back power, thrust and turning', () => {
  const parts: Parts = { fore: { components: ['1', '2', '3'] } };
  it('half the structure points give half the power and thrust', () => {
    const whole = derive(parts, {}, '3');          // the heavy hull, so acceleration is below the cap
    const half = derive(parts, { ship: { currentISP: 10000 } }, '3');
    expect(half.power).toBe(whole.power / 2);
    expect(half.thrust).toBe(whole.thrust / 2);
    expect(half.accel).toBeCloseTo(whole.accel / 2, 1);
  });
  it('does not change mass, battery or shields', () => {
    const s = derive({ fore: { components: ['3', '4'] } }, { ship: { currentISP: 5000 } });
    expect(s.mass).toBe(derive({ fore: { components: ['3', '4'] } }).mass);
    expect(s.maxBattery).toBe(200);
  });
  it('strength is the share of structure and components left', () => {
    expect(derive(parts).strength).toBe(100);
    expect(derive(parts, { ship: { currentISP: 10000 } }).strength).toBe(50);
    expect(derive(parts, { ship: { missingComponents: { fore: ['1'] } } }).strength).toBeCloseTo((2 / 3) * 100, 9);
  });
});

describe('components lost in earlier battles', () => {
  it('no longer count', () => {
    const parts: Parts = { fore: { components: ['1', '1', '1', '3'] } };
    const lost = derive(parts, { ship: { missingComponents: { fore: ['1', '2'] } } });
    expect(lost.thrust).toBe(100);
    expect(lost.quads.fore.components).toBe(2);
    expect(lost.mass).toBe(10000 + 2000 + 3000);
  });
  it('switch off a weapon that lost one of its components', () => {
    const parts: Parts = { fore: { components: ['1'], weapons: ['1', '2'] } };
    const s = derive(parts, { ship: { missingComponents: { fore: ['w1a'] } } });
    expect(s.weapons.find((w) => w.key === 'fore-1')).toMatchObject({ operational: false, currentHP: 100, maxHP: 200, maxLock: 0 });
    expect(s.weapons.find((w) => w.key === 'fore-2')).toMatchObject({ operational: true, currentHP: 200 });
    expect(s.activeWeapons).toEqual(['fore-2']);
  });
});

describe('components hurt in this battle', () => {
  // The Python quadrant adds a component's mass and counts it, but only a component at full hit points does anything.
  it('keep their mass and count, but add no thrust', () => {
    const parts: Parts = { fore: { components: ['1', '1', '1', '3'] } };
    const hurt = derive(parts, { ship: { damagedComponents: { fore: ['1', '2'] } } });
    expect(hurt.thrust).toBe(100);
    expect(hurt.quads.fore.components).toBe(4);
    expect(hurt.mass).toBe(10000 + 3 * 2000 + 3000);
    expect(hurt.strength).toBe(100);
  });
  it('switch off a weapon that has a hurt component', () => {
    const parts: Parts = { fore: { components: ['1'], weapons: ['1', '2'] } };
    const s = derive(parts, { ship: { damagedComponents: { fore: ['w1a'] } } });
    expect(s.weapons.find((w) => w.key === 'fore-1')).toMatchObject({ operational: false, maxLock: 0 });
    expect(s.weapons.find((w) => w.key === 'fore-2')).toMatchObject({ operational: true });
    expect(s.activeWeapons).toEqual(['fore-2']);
  });
});

describe('drones', () => {
  // DroneDesign.getAccel and getRotation return globals.droneAccel and droneRotation whatever the drone carries.
  it('move at the fixed drone speed and turn rate from the rules, not from thrust and mass', () => {
    const r = makeRules();
    const design = makeDesign({ fore: { components: ['3'], weapons: ['1'] } }, '1');
    const s = deriveShipStats({ ship: { currentISP: 100, isTransport: false }, design, rules: r, experience: 0, drone: true });
    expect(s.thrust).toBe(0);
    expect(s.accel).toBe(r.constants.droneAccel);
    expect(s.rotation).toBe(r.constants.droneRotation);
  });
  it('real drone designs from the fixtures get the real constants', () => {
    const real = fixture<Rules>('rules.json');
    const request = fixture<BattleRequest>('even-2v2.request.json');
    const drones = Object.values(request.battle.empires).flatMap((e) => Object.values(e.droneDesigns));
    expect(drones.length).toBeGreaterThan(0);
    for (const design of drones) {
      const s = deriveShipStats({ ship: { currentISP: 100, isTransport: false }, design, rules: real, experience: 0, drone: true });
      expect(s.accel, design.name).toBe(5);
      expect(s.rotation, design.name).toBe(60);
    }
  });
});

describe('acceleration and turn rate', () => {
  it('acceleration is thrust over mass times 1000, capped at the maximum and rounded to 2 places', () => {
    expect(accelerationFor(0.0101, 3, rules)).toBe(3.37);
    expect(accelerationFor(1000, 1, rules)).toBe(5);
    expect(accelerationFor(1, 1000, rules)).toBe(1);
  });
  it('turn rate is rotation over mass times 32000, capped and rounded', () => {
    expect(rotationRateFor(1, 3000, rules)).toBe(10.67);
    expect(rotationRateFor(1000, 1, rules)).toBe(60);
  });
  it('rounds half up to 2 places', () => {
    expect(round2(1.005 + 0.0000001)).toBe(1.01);
    expect(round2(2.5)).toBe(2.5);
    expect(round2(0.1234)).toBe(0.12);
  });
  it('ship values use the ship totals', () => {
    const s = derive({ fore: { components: ['1', '2'] } }, {}, '3');
    expect(s.accel).toBe(round2((100 * 1000) / s.mass));
    expect(s.rotation).toBe(round2((50 * 32000) / s.mass));
  });
});

describe('weapons', () => {
  it('lock time shrinks with targeting computers and the captain, by at most 70 percent', () => {
    const one: Parts = { fore: { components: ['6'], weapons: ['1'] } };           // weapon maxLock 4, computer -50 %
    expect(derive(one).weapons[0]!.maxLock).toBeCloseTo(2, 12);
    expect(derive(one, { experience: 500 }).weapons[0]!.maxLock).toBeCloseTo(4 * 0.4, 12); // Ensign: another -10 ... see below
  });
  it('is capped at 70 percent however good the equipment and captain', () => {
    const many: Parts = { fore: { components: ['6', '6', '6'], weapons: ['1'] } };
    expect(derive(many, { experience: 10000 }).weapons[0]!.maxLock).toBeCloseTo(4 * 0.3, 12);
  });
  it('lists direct weapons longest range first, anti-missile weapons apart', () => {
    const s = derive({ fore: { weapons: ['2', '3', '1'] } });
    expect(s.activeWeapons).toEqual(['fore-3', 'fore-1']);   // ids: 1 -> type 2 (24), 2 -> type 3 (AMS), 3 -> type 1 (48)
    expect(s.amsWeapons).toEqual(['fore-2']);
  });
  it('keeps the fixed order for equal ranges: quadrants fore, aft, port, star then weapon id', () => {
    const s = derive({ star: { weapons: ['1'] }, port: { weapons: ['1'] }, aft: { weapons: ['1', '1'] }, fore: { weapons: ['1'] } });
    expect(s.activeWeapons).toEqual(['fore-1', 'aft-1', 'aft-2', 'port-1', 'star-1']);
  });
  it('the ship range is the longest direct weapon, or 99999 with none', () => {
    expect(derive({ fore: { weapons: ['2', '1'] } }).range).toBe(48);
    expect(derive({ fore: { components: ['1'] } }).range).toBe(99999);
    expect(derive({ fore: { weapons: ['3'] } }).range).toBe(99999);   // anti-missile weapons do not count
  });
  it('external radius is the anti-missile range, otherwise the hull radius', () => {
    expect(derive({ fore: { weapons: ['3'] } }).externalRadius).toBe(10);
    expect(derive({ fore: { weapons: ['3'] }, aft: { weapons: ['1'] } }).externalRadius).toBe(10);
    expect(derive({ fore: { weapons: ['1'] } }).externalRadius).toBe(0.5);
  });
  it('places a weapon by the hull hard point', () => {
    const w = derive({ port: { weapons: ['1', '2'] } }).weapons;
    expect(w.map((x) => [x.key, x.direction, x.distance])).toEqual([['port-1', 90, 0.11], ['port-2', 90, 0.12]]);
  });
  it('fails clearly for a weapon with no hard point', () => {
    expect(() => derive({ fore: { weapons: ['1', '1', '1', '1'] } })).toThrow(/hard point fore-4/);
  });
});

describe('hull size, assault ships, drones', () => {
  it('radius follows the hull size', () => {
    expect(derive({ fore: { components: ['1'] } }, {}, '1').radius).toBe(0.5);
    expect(derive({ fore: { components: ['1'] } }, {}, '2').radius).toBe(0.35);
    expect(derive({ fore: { components: ['1'] } }, {}, '3').radius).toBe(1);
  });
  it('an assault ship is one whose hull abbreviation contains AS and that is not a transport', () => {
    expect(derive({ fore: { components: ['7'] } }, {}, '2').isAssault).toBe(true);
    expect(derive({ fore: { components: ['7'] } }, { ship: { isTransport: true } }, '2').isAssault).toBe(false);
    expect(derive({ fore: { components: ['7'] } }, {}, '1').isAssault).toBe(false);
  });
  it('assault strength: marines alone for an assault ship, marines plus crew for any other ship', () => {
    const marines: Parts = { fore: { components: ['7', '7'] } };         // 80 assault points
    expect(derive(marines, { ship: { currentISP: 10000 } }, '2').assaultStrength).toBe(80);
    expect(derive(marines, {}, '1').assaultStrength).toBe(80 + 10000 / 100);          // crew = hull mass / 100
    expect(derive(marines, { ship: { currentISP: 10000 } }, '1').assaultStrength).toBe(Math.trunc(80 * 0.5) + (10000 / 100) * 0.5);
  });
  it('assault points count per component: an armor component next to a marine component does not hide it', () => {
    expect(derive({ fore: { components: ['5', '7'] } }).maxAssault).toBe(40);
  });
  it('a drone uses the drone hull, the fixed drone hard points and no captain bonus', () => {
    const s = derive({ fore: { components: ['1'], weapons: ['1', '2'] } }, { drone: true, experience: 100000 });
    expect(s.weapons.map((w) => [w.key, w.direction, w.distance])).toEqual([['fore-1', 0, 0], ['fore-2', 90, 0.05]]);
    expect(s.weapons[0]!.maxLock).toBe(4);   // no rank bonus
    expect(s.radius).toBe(0.35);
  });
});

describe('captain ranks', () => {
  it.each([[0, 'Rookie'], [99, 'Rookie'], [100, 'Cadet'], [499, 'Cadet'], [500, 'Ensign'], [999, 'Ensign'], [1000, 'Lieutenant'],
    [2000, 'Captain'], [4000, 'Commander'], [9999, 'Commander'], [10000, 'Admiral'], [1e6, 'Admiral']])('%s experience is %s', (experience, rank) => {
    expect(rankFor(experience, rules).rank).toBe(rank);
  });
});
