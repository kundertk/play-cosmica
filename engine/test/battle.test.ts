import { describe, expect, it } from 'vitest';
import { Battle, simulate, validateResult } from '../src/index.js';
import type { BattleResult } from '../src/index.js';
import { makeDesign, makeRequest, makeRules } from './builders.js';
import type { ShipSpec } from './builders.js';

const rules = makeRules();
const GUNSHIP = { fore: { components: ['1', '2', '3'], weapons: ['6'] } };
const TARGET_DRONE = { fore: { components: ['1', '2', '3'] } };

function run(specs: ShipSpec[], options: Parameters<typeof makeRequest>[1] = {}): BattleResult {
  return simulate(makeRequest(specs, options), rules);
}

describe('a battle is deterministic', () => {
  const specs: ShipSpec[] = [
    { id: '1', empire: '1', parts: GUNSHIP, x: -20, facing: 90 },
    { id: '2', empire: '2', parts: GUNSHIP, x: 20, facing: 270 },
  ];
  it('the same request gives the same result', () => {
    expect(run(specs, { seed: 5 })).toEqual(run(specs, { seed: 5 }));
  });
  it('the result is valid against the schema', () => {
    expect(validateResult(run(specs))).toMatchObject({ ok: true });
  });
});

describe('a duel', () => {
  it('a gunship destroys an unarmed ship and is not hurt by it', () => {
    const r = run([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30, facing: 270 },
    ]);
    expect(r.ships['2']).toMatchObject({ alive: false });
    expect(r.ships['1']).toMatchObject({ alive: true, currentISP: 20000, takenOverBy: '' });
    expect(r.ships['1']!.missingComponents).toBeUndefined();
    expect(r.endedBy).toBe('allEmpiresDone');
    expect(r.log.join('\n')).toContain('SHIP:D2-2 DESTROYED');
  });
  it('captains earn experience from damage that gets through (a 25th of it), on both sides', () => {
    const r = run([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30, facing: 270 },
    ]);
    expect(r.captains['1']!.experience).toBeGreaterThan(0);
    expect(r.captains['2']!.experience).toBeCloseTo(r.captains['1']!.experience, 9);
  });
  it('ships out of each other\'s sight keep their distance: no one to fight ends it at once', () => {
    const r = run([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30, targets: [] },
      { id: '2', empire: '2', parts: GUNSHIP, x: 30, targets: [] },
    ]);
    expect(r.ticks).toBeLessThan(5);
    expect(r.ships['1']).toMatchObject({ alive: true });
  });
});

describe('limits', () => {
  it('stops at the tick limit', () => {
    const r = run([
      { id: '1', empire: '1', parts: TARGET_DRONE, x: -30 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30 },
    ], { maxTicks: 50 });
    expect(r.ticks).toBe(50);
    expect(r.endedBy).toBe('maxTicks');
  });
  it('a battle with no ships stops after 10 ticks', () => {
    const r = simulate(makeRequest([]), rules);
    expect(r.ticks).toBe(10);
  });
});

describe('weapons that are not direct fire', () => {
  it('a missile weapon launches missiles that fly at the target', () => {
    const request = makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3', '65'], weapons: ['4'] } }, x: -30, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30, facing: 270 },
    ]);
    const battle = new Battle(request, rules);
    let launched = false;
    for (let i = 0; i < 1500 && battle.step(); i++) {
      if (battle.state.missiles.length > 0) {
        launched = true;
        expect(battle.state.missiles[0]).toMatchObject({ shooter: 0, target: 1, alive: true });
        break;
      }
    }
    expect(launched).toBe(true);
  });
  it('a missile that hits does its damage to the target', () => {
    const r = run([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3', '65', '65', '65'], weapons: ['4'] } }, x: -30, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30, facing: 270 },
    ], { maxTicks: 4000 });
    // the missiles hit the target's bare hull (it has no armor or parts on that side), so its structure takes the damage
    expect(r.ships['2']!.currentISP).toBeLessThan(20000);
  });
});

describe('anti-missile weapons', () => {
  const shooter = { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3', '66', '66', '66'], weapons: ['7'] } }, x: -30, facing: 90 };
  /** The lowest hit points any missile has had in flight (a missile starts with 100). */
  function lowestMissileHp(defender: ShipSpec): number {
    const battle = new Battle(makeRequest([shooter, defender], { seed: 3 }), rules);
    let lowest = 100;
    for (let i = 0; i < 1500 && battle.step(); i++) for (const m of battle.state.missiles) lowest = Math.min(lowest, m.hp);
    return lowest;
  }
  it('shoot at missiles that come near the ship', () => {
    expect(lowestMissileHp({ id: '2', empire: '2', parts: { fore: { components: ['1', '2', '3'], weapons: ['8'] } }, x: 30, facing: 270 })).toBeLessThan(100);
  });
  it('a ship without them does not', () => {
    expect(lowestMissileHp({ id: '2', empire: '2', parts: TARGET_DRONE, x: 30, facing: 270 })).toBe(100);
  });
});

describe('boarding', () => {
  const marines = { fore: { components: ['1', '2', '3', '7', '7', '7', '7'] } };
  it('an assault ship takes over an unarmed ship', () => {
    const r = run([
      { id: '1', empire: '1', parts: marines, hullId: '2', x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ]);
    expect(r.ships['2']).toMatchObject({ alive: true, takenOverBy: '1' });
    expect(r.ships['1']).toMatchObject({ alive: true, takenOverBy: '' });
    expect(r.log.join('\n')).toContain('TAKEN OVER by empire 1');
  });
});

describe('drones', () => {
  it('a drone launcher launches a drone once, and drones are not in the result', () => {
    const drone = makeDesign({ fore: { components: ['1', '2', '3'], weapons: ['1'] } }, '1');
    const request = makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'], weapons: ['5'] } }, x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ], { drones: { d: { ...drone, id: 'd', name: 'Drone' } } });
    request.battle.empires['1']!.shipDesigns['1']!.quads.fore!.weapons[0]!.droneDesignId = 'd';
    const battle = new Battle(request, rules);
    for (let i = 0; i < 600 && battle.step(); i++) { /* run */ }
    const drones = battle.state.ships.filter((s) => s.isDrone);
    expect(drones).toHaveLength(1);
    expect(drones[0]).toMatchObject({ carrier: 0, empire: 0, captain: 0 });
    expect(battle.state.ships[1]!.targets).toContain(2);
    expect(Object.keys(battle.result().ships).sort()).toEqual(['1', '2']);
  });
});
