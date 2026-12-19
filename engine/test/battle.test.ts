import { describe, expect, it } from 'vitest';
import { Battle, ENGINE_VERSION, simulate, validateResult } from '../src/index.js';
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
  it('the result is valid against the schema and names the engine version', () => {
    const r = run(specs);
    expect(validateResult(r)).toMatchObject({ ok: true });
    expect(r.engineVersion).toBe(ENGINE_VERSION);
  });
});

describe('opportunistic targeting', () => {
  const mounts = [
    { facing: 0, aligned: [0, 25], behind: [0, -10] },
    { facing: 90, aligned: [25, 0], behind: [-10, 0] },
    { facing: 180, aligned: [0, -25], behind: [0, 10] },
    { facing: 270, aligned: [-25, 0], behind: [10, 0] },
  ] as const;
  function setup(mount: typeof mounts[number], enabled: boolean, alignedScale = 1) {
    const request = makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'], weapons: ['1'] } }, facing: 0 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: mount.behind[0], y: mount.behind[1] },
      { id: '3', empire: '2', parts: TARGET_DRONE, x: mount.aligned[0] * alignedScale, y: mount.aligned[1] * alignedScale },
    ]);
    request.battle.empires['1']!.opportunisticTargeting = enabled;
    request.battle.empires['1']!.shipDesigns['1']!.quads['fore']!.weapons[0]!.facing = mount.facing;
    return new Battle(request, makeRules());
  }
  it.each(mounts)('chooses an in-arc target for a $facing° weapon', (mount) => {
    const battle = setup(mount, true);
    battle.step();
    expect(battle.state.ships[0]!.currentTarget).toBe(2);
  });
  it('keeps classic nearest-target behavior when the option is off', () => {
    const battle = setup(mounts[0]!, false);
    battle.step();
    expect(battle.state.ships[0]!.currentTarget).toBe(1);
  });
  it('avoids turning back toward the passed target when a forward shot is available', () => {
    const baseline = setup(mounts[0]!, false);
    const opportunistic = setup(mounts[0]!, true);
    baseline.step();
    opportunistic.step();
    expect(Math.abs(opportunistic.state.ships[0]!.dRotation)).toBeLessThan(Math.abs(baseline.state.ships[0]!.dRotation));
  });
  it('falls back to the normal target when the aligned ship is out of range', () => {
    const battle = setup(mounts[0]!, true, 3);
    battle.step();
    expect(battle.state.ships[0]!.currentTarget).toBe(1);
  });
  it('does not favor a target for a disabled weapon', () => {
    const battle = setup(mounts[0]!, true);
    battle.state.ships[0]!.weapons[0]!.operational = false;
    battle.step();
    expect(battle.state.ships[0]!.currentTarget).toBe(1);
  });
  it('keeps an existing shootable target to avoid unnecessary switching', () => {
    const battle = setup(mounts[0]!, true);
    battle.state.ships[0]!.currentTarget = 2;
    battle.state.ships[1]!.y = 10;
    battle.step();
    expect(battle.state.ships[0]!.currentTarget).toBe(2);
  });
  it('continues deterministically when saved and restored', () => {
    const battle = setup(mounts[1]!, true);
    for (let i = 0; i < 30; i++) battle.step();
    const restored = new Battle(battle.request, battle.rules, battle.saveState());
    for (let i = 0; i < 100; i++) { battle.step(); restored.step(); }
    expect(restored.hash()).toBe(battle.hash());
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
  it('a launched drone flies toward its target', () => {
    const drone = makeDesign({ fore: { components: ['3'], weapons: ['1'] } }, '1');
    const request = makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'], weapons: ['5'] } }, x: -40, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 40, facing: 270 },
    ], { drones: { d: { ...drone, id: 'd', name: 'Drone' } } });
    request.battle.empires['1']!.shipDesigns['1']!.quads.fore!.weapons[0]!.droneDesignId = 'd';
    const battle = new Battle(request, rules);
    while (battle.state.ships.length < 3 && battle.step()) { /* until launched */ }
    const d = battle.state.ships[2]!;
    const start = { x: d.x, y: d.y };
    expect(d.accel).toBe(rules.constants.droneAccel);
    for (let i = 0; i < 200 && battle.step(); i++) { /* fly */ }
    expect(Math.hypot(d.x - start.x, d.y - start.y)).toBeGreaterThan(3);
    expect(d.x).toBeGreaterThan(start.x);              // toward the enemy on the right
  });
});

// Rules inside the loop. These look at the state of a battle tick by tick, or call one step of the rules directly.
type Internals = { takeHit(i: number, amount: number, type: 'energy' | 'impact', position: 'fore' | 'aft' | 'port' | 'star', enemy: number): void };
const inside = (b: Battle) => b as unknown as Internals;
const ALL_QUADS = {
  fore: { components: ['1', '2', '3'] }, aft: { components: ['1', '2', '3'] }, port: { components: ['1', '2', '3'] }, star: { components: ['1', '2', '3'] },
};

describe('boarding in detail', () => {
  const marines = { fore: { components: ['1', '2', '3', '7', '7', '7', '7'] } };
  it('rounds of boarding happen every 11th tick and no other', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: marines, hullId: '2', x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ]), rules);
    const changes: number[] = [];
    let last = [0, 0];
    let began = -1;
    while (battle.step()) {
      const [a, b] = [battle.state.ships[0]!, battle.state.ships[1]!];
      if (a.underAssault && began < 0) { began = battle.state.tick; last = [a.currentAssault, b.currentAssault]; continue; }
      if (a.underAssault && (a.currentAssault !== last[0] || b.currentAssault !== last[1])) {
        changes.push(battle.state.tick);
        last = [a.currentAssault, b.currentAssault];
      }
    }
    expect(began).toBeGreaterThan(0);
    expect(changes.length).toBeGreaterThan(2);
    expect(changes.every((t) => t % 11 === 0)).toBe(true);
  });
  it('an assault ship with no marines loses, and the defender takes it', () => {
    const r = run([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'] } }, hullId: '2', x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ]);
    expect(r.ships['1']).toMatchObject({ takenOverBy: '2' });
    expect(r.ships['2']).toMatchObject({ takenOverBy: '' });
  });
  it('a captured ship is friendly to its new side', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: marines, hullId: '2', x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ]), rules);
    while (battle.step()) { /* run */ }
    const [winner, captured] = [battle.state.ships[0]!, battle.state.ships[1]!];
    expect(captured.takenOverBy).toBe(0);
    expect(captured.empire).toBe(winner.empire);
    expect(captured.collideMask).toBe(winner.collideMask);
    expect(captured.targets).not.toContain(0);
  });
});

describe('hits in the loop', () => {
  it('a hit that destroys parts changes what the ship can do (power drops with the power plants)', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30, facing: 90 },
      { id: '2', empire: '2', parts: ALL_QUADS, x: 30, facing: 270 },
    ]), rules);
    battle.recordEvents();
    const before = battle.state.ships[1]!.power;
    expect(before).toBe(2000);
    let lost = false;
    while (!lost && battle.step()) lost = battle.takeEvents().some((e) => e.k === 'hit' && e.ship === 1 && e.lost.length > 0);
    expect(lost).toBe(true);
    expect(battle.state.ships[1]!.power).toBeLessThan(before);
  });
  it('destroying parts without touching the structure still changes what the ship can do', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30 },
      { id: '2', empire: '2', parts: ALL_QUADS, x: 30 },
    ]), rules);
    const ship = battle.state.ships[1]!;
    expect(ship.power).toBe(2000);
    inside(battle).takeHit(1, 300, 'energy', 'fore', 0);      // exactly the three parts of the fore quadrant
    expect(ship.quads.fore.components).toEqual([]);
    expect(ship.currentISP).toBe(20000);
    expect(ship.power).toBe(1500);
  });
  it('a drone is hit on its only quadrant whatever side the shot comes from, and gives no experience', () => {
    const drone = { ...makeDesign({ fore: { components: ['1', '2', '3'] } }, '1'), id: 'd', name: 'Drone' };
    const request = makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'], weapons: ['5'] } }, x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ], { drones: { d: drone } });
    request.battle.empires['1']!.shipDesigns['1']!.quads.fore!.weapons[0]!.droneDesignId = 'd';
    const battle = new Battle(request, rules);
    while (battle.state.ships.length < 3 && battle.step()) { /* until the drone is launched */ }
    const d = battle.state.ships[2]!;
    expect(d.isDrone).toBe(true);
    const parts = d.quads.fore.components.length;
    const exp = battle.state.captains.map((c) => c.experience);
    inside(battle).takeHit(2, 150, 'energy', 'aft', 1);
    expect(d.quads.fore.components.length).toBeLessThan(parts);
    expect(battle.state.captains.map((c) => c.experience)).toEqual(exp);
  });
  it('damage that gets through gives both captains a 25th of it', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30 },
    ]), rules);
    inside(battle).takeHit(1, 100, 'energy', 'fore', 0);
    expect(battle.state.captains.map((c) => c.experience)).toEqual([4, 4]);
  });
  it('a ship destroyed takes its drones with it', () => {
    const drone = { ...makeDesign({ fore: { components: ['1', '2', '3'] } }, '1'), id: 'd', name: 'Drone' };
    const request = makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'], weapons: ['5'] } }, x: -20, facing: 90, currentISP: 100 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ], { drones: { d: drone } });
    request.battle.empires['1']!.shipDesigns['1']!.quads.fore!.weapons[0]!.droneDesignId = 'd';
    const battle = new Battle(request, rules);
    while (battle.state.ships.length < 3 && battle.step()) { /* until the drone is launched */ }
    expect(battle.state.ships[2]!.alive).toBe(true);
    inside(battle).takeHit(0, 500000, 'energy', 'fore', 1);
    expect(battle.state.ships[0]!.alive).toBe(false);
    expect(battle.state.ships[2]!.alive).toBe(false);
  });
});

describe('a ship each tick', () => {
  it('works out its weapons longest range first', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'], weapons: ['2', '1'] } } },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 90 },
    ]), rules);
    const ship = battle.state.ships[0]!;
    expect(ship.active.map((k) => ship.weapons[k]!.range)).toEqual([48, 24]);
  });
  it('keeps the leftover energy in its battery, up to the battery size', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3'] } }, x: -90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 90 },
    ]), rules);
    const ship = battle.state.ships[0]!;
    expect(ship.maxBattery).toBe(200);
    ship.battery = 0;
    battle.step();
    expect(ship.battery).toBeCloseTo(10, 9);      // 500 kW for one tick of 0.02 s
    for (let i = 0; i < 100; i++) battle.step();
    expect(ship.battery).toBe(200);
  });
  it('recharges shields from spare energy', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['3', '4'] } }, x: -90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 90 },
    ]), rules);
    const quad = battle.state.ships[0]!.quads.fore;
    expect(quad.maxSP).toBe(300);
    quad.currentSP = 0;
    battle.step();
    expect(quad.currentSP).toBeGreaterThan(0);
    expect(quad.currentSP).toBeLessThanOrEqual(300);
  });
  it('forgets which ships came near at the end of its tick', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: GUNSHIP, x: 0 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 2 },
    ]), rules);
    battle.step();
    expect(battle.state.ships[0]!.alternateTargets).toEqual([]);
  });
});

describe('the end of a battle', () => {
  it('does not end because one empire has nothing to fight, while others still fight', () => {
    const r = run([
      { id: '1', empire: '1', parts: GUNSHIP, x: -90, targets: [] },
      { id: '2', empire: '2', parts: GUNSHIP, x: -20, facing: 90, targets: ['3'] },
      { id: '3', empire: '3', parts: TARGET_DRONE, x: 20, facing: 270, targets: [] },
    ]);
    expect(r.ticks).toBeGreaterThan(50);
    expect(r.ships['3']).toMatchObject({ alive: false });
  });
});

describe('events for the viewer', () => {
  it('a hit says what it met first: shields, then armor, then the bare hull', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30 },
      { id: '2', empire: '2', parts: { fore: { components: ['1', '2', '3', '4', '5'] } }, x: 30 },
    ]), rules);
    battle.recordEvents();
    const ship = battle.state.ships[1]!;
    expect(ship.quads.fore.currentSP).toBe(300);
    inside(battle).takeHit(1, 10, 'energy', 'fore', 0);
    ship.quads.fore.currentSP = 0;
    inside(battle).takeHit(1, 10, 'energy', 'fore', 0);
    ship.quads.fore.currentAP = 0;
    inside(battle).takeHit(1, 10, 'energy', 'fore', 0);
    const layers = battle.takeEvents().filter((e) => e.k === 'hit').map((e) => (e as { layer: string }).layer);
    expect(layers).toEqual(['shield', 'armor', 'hull']);
  });
  it('boarding reports the starting marines and every round, ending with who won', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: { fore: { components: ['1', '2', '3', '7', '7', '7', '7'] } }, hullId: '2', x: -20, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 20, facing: 270 },
    ]), rules);
    battle.recordEvents();
    const events: ReturnType<Battle['takeEvents']> = [];
    while (battle.step()) events.push(...battle.takeEvents());
    const start = events.find((e) => e.k === 'board') as { assaultMarines: number; defenderMarines: number };
    expect(start.assaultMarines).toBeGreaterThan(0);
    expect(start.defenderMarines).toBeGreaterThan(0);
    const rounds = events.filter((e) => e.k === 'boardRound') as { assaultMarines: number; defenderMarines: number }[];
    expect(rounds.length).toBeGreaterThan(2);
    let [a, d] = [start.assaultMarines, start.defenderMarines];
    for (const r of rounds) {
      // exactly one side loses exactly one marine each round
      expect((a - r.assaultMarines) + (d - r.defenderMarines)).toBe(1);
      [a, d] = [r.assaultMarines, r.defenderMarines];
    }
    expect(events.filter((e) => e.k === 'boardEnd')).toHaveLength(1);
  });
  it('ships report their first target and mode on the first tick, and again only when one changes', () => {
    const battle = new Battle(makeRequest([
      { id: '1', empire: '1', parts: GUNSHIP, x: -30, facing: 90 },
      { id: '2', empire: '2', parts: TARGET_DRONE, x: 30, facing: 270 },
    ]), rules);
    battle.recordEvents();
    battle.step();
    const first = battle.takeEvents().filter((e) => e.k === 'target');
    expect(first.length).toBeGreaterThan(0);
    expect(first.find((e) => e.k === 'target' && e.ship === 0)).toMatchObject({ target: 1 });
    battle.step();
    expect(battle.takeEvents().filter((e) => e.k === 'target')).toEqual([]);
  });
});

it('relays a senior captain’s target to at most three nearby subordinates', () => {
  const specs: ShipSpec[] = [
    ...[0, 3, 5, 7, 9].map((x, index) => ({
      id: String(index + 1), empire: '1', parts: GUNSHIP, x, experience: index === 0 ? 10000 : 1000,
    })),
    { id: '6', empire: '2', parts: GUNSHIP, x: 16 },
    { id: '7', empire: '2', parts: GUNSHIP, x: 30 },
  ];
  const request = makeRequest(specs);
  request.battle.empires['1']!.commandRadius = 24;
  const battle = new Battle(request, rules);
  const leader = battle.state.ships[0]!;
  leader.currentTarget = 6;
  leader.retarget.count = 0;
  battle.step();

  expect(battle.state.ships.slice(1, 5).map((ship) => ship.currentTarget)).toEqual([6, 6, 6, 5]);
  const restored = new Battle(request, rules, battle.saveState());
  battle.step();
  restored.step();
  expect(restored.hash()).toBe(battle.hash());
});
