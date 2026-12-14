import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Battle, STATE_VERSION, canonicalJson, hashState, runBattle, simulate } from '../src/index.js';
import type { BattleEvent, BattleRequest, BattleState, Rules } from '../src/index.js';
import { makeDesign, makeRequest, makeRules } from './builders.js';
import type { ShipSpec } from './builders.js';
import { BATTLES, fixture } from './fixtures.js';

const rules = makeRules();

const KINDS: Record<string, ShipSpec['parts']> = {
  gun: { fore: { components: ['1', '2', '3', '4', '5'], weapons: ['6', '1'] }, aft: { components: ['4', '5'], weapons: ['2'] } },
  missile: { fore: { components: ['1', '2', '3', '65', '65'], weapons: ['4'] } },
  ams: { fore: { components: ['1', '2', '3'], weapons: ['8', '1'] } },
  carrier: { fore: { components: ['1', '2', '3'], weapons: ['5'] } },
  bare: { fore: { components: ['1', '2', '3'] } },
};
const kindNames = Object.keys(KINDS);
const DRONE = { ...makeDesign({ fore: { components: ['1', '2', '3'], weapons: ['1'] } }, '1'), id: 'd', name: 'Drone' };

/** A small random battle: 2 to 6 ships of 3 empires, some armed with missiles, anti-missile guns, drones or marines. */
function randomRequest(plan: { kind: number; empire: number; x: number; y: number; facing: number; exp: number }[], seed: number, maxTicks: number): BattleRequest {
  const specs: ShipSpec[] = plan.map((p, i) => ({
    id: String(i + 1), empire: String(p.empire + 1), parts: p.kind === kindNames.length ? { fore: { components: ['1', '2', '3', '7', '7'] } } : KINDS[kindNames[p.kind]!]!,
    hullId: p.kind === kindNames.length ? '2' : '1', x: p.x, y: p.y, facing: p.facing, experience: p.exp,
  }));
  const request = makeRequest(specs, { seed, maxTicks, drones: { d: DRONE } });
  for (const empire of Object.values(request.battle.empires)) {
    for (const design of Object.values(empire.shipDesigns)) {
      for (const q of Object.values(design.quads)) for (const w of q!.weapons) if (w.type === '5') w.droneDesignId = 'd';
    }
  }
  return request;
}

const planArb = fc.array(
  fc.record({
    kind: fc.integer({ min: 0, max: kindNames.length }), empire: fc.integer({ min: 0, max: 2 }),
    x: fc.integer({ min: -60, max: 60 }), y: fc.integer({ min: -60, max: 60 }), facing: fc.integer({ min: 0, max: 359 }),
    exp: fc.constantFrom(0, 150, 600, 1500),
  }),
  { minLength: 2, maxLength: 6 },
);

function simulateAll(request: BattleRequest) {
  const battle = new Battle(request, rules);
  battle.recordEvents();
  const events: BattleEvent[][] = [];
  const hashes: string[] = [];
  while (battle.step()) {
    events.push(battle.takeEvents());
    hashes.push(battle.hash());
  }
  return { battle, events, hashes, result: battle.result() };
}

describe('hash', () => {
  it('does not depend on the order of keys', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 }));
    expect(hashState({ b: 1, a: 2 })).toBe(hashState({ a: 2, b: 1 }));
  });
  it('is 32 hex digits and changes with any change', () => {
    expect(hashState({ a: 1 })).toMatch(/^[0-9a-f]{32}$/);
    expect(hashState({ a: 1 })).not.toBe(hashState({ a: 1.0000000000000002 }));
  });
  it('refuses a state with a number that is not finite', () => {
    expect(() => hashState({ a: NaN })).toThrow(RangeError);
    expect(() => hashState({ a: [Infinity] })).toThrow(RangeError);
  });
  it('the result carries the hash of the final state', () => {
    const { battle, result } = simulateAll(randomRequest([
      { kind: 0, empire: 0, x: -20, y: 0, facing: 90, exp: 0 }, { kind: 4, empire: 1, x: 20, y: 0, facing: 270, exp: 0 },
    ], 1, 3000));
    expect(result.finalHash).toBe(battle.hash());
    expect(result.finalHash).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('saving and restoring a battle', () => {
  const request = randomRequest([
    { kind: 0, empire: 0, x: -25, y: 0, facing: 90, exp: 0 }, { kind: 1, empire: 0, x: -25, y: 20, facing: 90, exp: 0 },
    { kind: 2, empire: 1, x: 25, y: 0, facing: 270, exp: 150 }, { kind: 3, empire: 1, x: 25, y: 20, facing: 270, exp: 0 },
    { kind: 5, empire: 0, x: -30, y: -20, facing: 90, exp: 0 },
  ], 7, 6000);

  it('the saved state is plain JSON: it survives a round trip unchanged', () => {
    const battle = new Battle(request, rules);
    for (let i = 0; i < 700; i++) battle.step();
    const state = battle.saveState();
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    expect(state.missiles.length + state.ships.length).toBeGreaterThan(0);
  });
  it('a restored battle continues exactly like the original, tick by tick (state hash, events and result)', () => {
    const first = new Battle(request, rules);
    for (let i = 0; i < 150; i++) first.step();
    const saved = first.saveState();
    first.recordEvents();
    const second = new Battle(request, rules, JSON.parse(JSON.stringify(saved)) as BattleState);
    second.recordEvents();
    let ticks = 0;
    while (true) {
      const a = first.step();
      const b = second.step();
      expect(b).toBe(a);
      if (!a) break;
      ticks++;
      expect(second.hash()).toBe(first.hash());
      expect(second.takeEvents()).toEqual(first.takeEvents());
    }
    expect(ticks).toBeGreaterThan(50);
    expect(second.result()).toEqual(first.result());
  });
  it('refuses a state saved with another state version', () => {
    const battle = new Battle(request, rules);
    const state = battle.saveState();
    expect(state.version).toBe(STATE_VERSION);
    expect(() => new Battle(request, rules, { ...state, version: STATE_VERSION + 1 })).toThrow(/version/);
  });
  it('saving does not change the battle', () => {
    const a = simulate(request, rules);
    const battle = new Battle(request, rules);
    while (battle.step()) { battle.saveState(); battle.hash(); }
    expect(battle.result()).toEqual(a);
  });
  it('works on the real fixture battles from the Python server', () => {
    const real = fixture<Rules>('rules.json');
    for (const name of BATTLES) {
      const req = fixture<BattleRequest>(`${name}.request.json`);
      const first = new Battle(req, real);
      for (let i = 0; i < 300; i++) first.step();
      const second = new Battle(req, real, first.saveState());
      while (true) {
        const a = first.step();
        expect(second.step()).toBe(a);
        if (!a) break;
      }
      expect(second.hash()).toBe(first.hash());
      expect(second.result()).toEqual(first.result());
    }
  });
});

describe('recording', () => {
  const request = randomRequest([
    { kind: 0, empire: 0, x: -25, y: 0, facing: 90, exp: 0 }, { kind: 1, empire: 1, x: 25, y: 0, facing: 270, exp: 0 },
  ], 11, 4000);
  request.options = { maxTicks: 4000, keyframeInterval: 200, hashInterval: 100, record: true };

  it('writes keyframes, hashes and events as asked', () => {
    const keyframes: number[] = [];
    const hashes: [number, string][] = [];
    let events = 0;
    const result = simulate(request, rules, {
      keyframe: (t) => keyframes.push(t), hash: (t, h) => hashes.push([t, h]), events: (_t, e) => { events += e.length; },
    });
    expect(keyframes[0]).toBe(0);
    expect(keyframes.slice(0, -1).every((t, i) => t === i * 200)).toBe(true);
    expect(keyframes[keyframes.length - 1]).toBe(result.ticks);
    expect(hashes[0]![0]).toBe(0);
    expect(hashes[hashes.length - 1]).toEqual([result.ticks, result.finalHash]);
    expect(events).toBeGreaterThan(0);
  });
  it('records nothing unless the request asks for it', () => {
    const quiet = { ...request, options: { ...request.options, record: false } };
    let calls = 0;
    simulate(quiet, rules, { keyframe: () => calls++, hash: () => calls++, events: () => calls++ });
    expect(calls).toBe(0);
  });
  it('rewinding: from any keyframe the battle replays to the same hashes', () => {
    const keyframes = new Map<number, BattleState>();
    const hashes = new Map<number, string>();
    simulate(request, rules, { keyframe: (t, s) => keyframes.set(t, s), hash: (t, h) => hashes.set(t, h) });
    const ticks = [...keyframes.keys()].sort((a, b) => a - b);
    const at = ticks[Math.floor(ticks.length / 2)]!;
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(ticks[ticks.length - 1]!);
    const replay = new Battle(request, rules, keyframes.get(at)!);
    expect(replay.hash()).toBe(hashes.get(at));
    while (replay.step()) {
      const t = replay.state.tick;
      const want = hashes.get(t);
      if (want !== undefined && !replay.state.endRequested) expect(replay.hash(), `tick ${t}`).toBe(want);
    }
    // the last hash is taken after the battle was marked as ended
    expect(replay.hash()).toBe(hashes.get(replay.state.tick));
  });
  it('events say what happened: shots, launches, hits and destruction', () => {
    const seen = new Set<string>();
    simulate(request, rules, { events: (_t, list) => list.forEach((e) => seen.add(e.k)) });
    expect(seen.has('hit')).toBe(true);
    expect(seen.has('destroyed')).toBe(true);
    expect([...seen].some((k) => k === 'shot' || k === 'launch')).toBe(true);
  });
});

describe('properties of any battle', () => {
  /** Problems found in one tick's state (an empty list is good). Plain checks, because `expect` is too slow to run for every value of every tick. */
  function problems(s: BattleState, before: { ships: number; experience: number; dead: Set<number> }): string[] {
    const found: string[] = [];
    const need = (ok: boolean, what: string) => { if (!ok) found.push(`tick ${s.tick}: ${what}`); };
    need(s.ships.length >= before.ships, 'ships disappeared');
    s.ships.forEach((ship, i) => {
      if (before.dead.has(i)) need(!ship.alive, `ship ${i} came back to life`);
      if (!ship.alive) before.dead.add(i);
      for (const [name, v] of Object.entries({ x: ship.x, y: ship.y, facing: ship.facing, speed: ship.currentAccel, isp: ship.currentISP, battery: ship.battery })) {
        need(Number.isFinite(v), `ship ${i} ${name} is ${v}`);
      }
      need(ship.facing >= 0 && ship.facing <= 360, `ship ${i} facing ${ship.facing}`); // a tiny negative turn gives exactly 360, as in Python
      need(ship.currentISP > 0, `ship ${i} structure ${ship.currentISP}`);
      need(ship.battery >= 0, `ship ${i} battery ${ship.battery}`);
      for (const w of ship.weapons) {
        need(w.power >= 0 && w.power <= w.maxPower + 1e-9, `ship ${i} weapon ${w.key} power ${w.power}`);
        need(w.lock >= 0, `ship ${i} weapon ${w.key} lock ${w.lock}`);
      }
      for (const [name, q] of Object.entries(ship.quads)) {
        need(q.currentSP >= 0 && q.currentAP >= 0, `ship ${i} ${name} defences`);
        for (const c of q.components) need(c.hp > 0, `ship ${i} ${name} component ${c.id} hp ${c.hp}`);
      }
    });
    for (const m of s.missiles) need([m.x, m.y, m.facing, m.hp].every(Number.isFinite), `missile ${m.id} not finite`);
    const total = s.captains.reduce((a, c) => a + c.experience, 0);
    need(total >= before.experience, 'experience went down');
    before.ships = s.ships.length;
    before.experience = total;
    return found;
  }

  it('numbers stay finite and in range, the dead stay dead, and the same request always gives the same result', { timeout: 120000 }, () => {
    fc.assert(
      fc.property(planArb, fc.integer({ min: 0, max: 0xffffffff }), (plan, seed) => {
        const request = randomRequest(plan, seed, 1500);
        const battle = new Battle(request, rules);
        const before = { ships: battle.state.ships.length, experience: 0, dead: new Set<number>() };
        const found: string[] = [];
        while (battle.step()) {
          expect(battle.state.tick).toBeLessThanOrEqual(1500);
          found.push(...problems(battle.state, before));
        }
        expect(found.slice(0, 5)).toEqual([]);
        const result = battle.result();
        expect(result).toEqual(simulate(request, rules));
        expect(Object.values(result.ships).every((x) => x.currentISP > 0)).toBe(true);
      }),
      { numRuns: 30 },
    );
  });

  it('restoring from any tick gives the same end', () => {
    fc.assert(
      fc.property(planArb, fc.integer({ min: 0, max: 0xffffffff }), fc.integer({ min: 1, max: 800 }), (plan, seed, at) => {
        const request = randomRequest(plan, seed, 1200);
        const a = new Battle(request, rules);
        for (let i = 0; i < at; i++) a.step();
        const b = new Battle(request, rules, a.saveState());
        while (a.step()) b.step();
        b.step();
        expect(b.hash()).toBe(a.hash());
        expect(b.result()).toEqual(a.result());
      }),
      { numRuns: 25 },
    );
  });
});
