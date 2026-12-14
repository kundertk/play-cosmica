import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  Battle, FACING_SCALE, POSITION_SCALE, RecordingReader, RecordingWriter, STATUS_EVERY, STATUS_FIELDS, runBattle, simulate, validateRecording,
} from '../src/index.js';
import type { BattleEvent, BattleRequest, Rules } from '../src/index.js';
import { makeDesign, makeRequest, makeRules } from './builders.js';
import type { ShipSpec } from './builders.js';
import { BATTLES, fixture } from './fixtures.js';

const rules = makeRules();
const GUN = { fore: { components: ['1', '2', '3', '4', '5'], weapons: ['6', '1'] }, aft: { components: ['4', '5'], weapons: ['2'] } };
const MISSILE = { fore: { components: ['1', '2', '3', '4', '5', '65', '65', '65'], weapons: ['4'] }, aft: { components: ['4', '5', '4', '5'] }, port: { components: ['4', '5'] }, star: { components: ['4', '5'] } };
const AMS = { fore: { components: ['1', '2', '3'], weapons: ['8', '1'] } };
const CARRIER = { fore: { components: ['1', '2', '3'], weapons: ['5'] } };
const MARINES = { fore: { components: ['1', '2', '3', '7', '7', '7'] } };
const DRONE = { ...makeDesign({ fore: { components: ['1', '2', '3'], weapons: ['1'] }, }, '1'), id: 'd', name: 'Drone' };

/** Guns, missiles, drones and boarding in one battle, so the recording has every kind of thing in it. */
function busyBattle(seed = 4): BattleRequest {
  const specs: ShipSpec[] = [
    { id: '1', empire: '1', parts: MISSILE, x: -40, y: 0, facing: 90 },
    { id: '2', empire: '1', parts: MISSILE, x: -40, y: 15, facing: 90 },
    { id: '3', empire: '1', parts: CARRIER, x: -40, y: -15, facing: 90 },
    { id: '4', empire: '2', parts: AMS, x: 40, y: 0, facing: 270 },
    { id: '5', empire: '2', parts: GUN, x: 40, y: 15, facing: 270 },
    { id: '6', empire: '1', parts: MARINES, hullId: '2', x: -45, y: 30, facing: 90 },
  ];
  const request = makeRequest(specs, { seed, maxTicks: 6000, drones: { d: DRONE } });
  for (const design of Object.values(request.battle.empires['1']!.shipDesigns)) {
    for (const q of Object.values(design.quads)) for (const w of q!.weapons) if (w.type === '5') w.droneDesignId = 'd';
  }
  request.options = { maxTicks: 6000, keyframeInterval: 0, hashInterval: 0, record: true };
  return request;
}

function record(request: BattleRequest, r: Rules = rules) {
  const writer = new RecordingWriter();
  const result = simulate(request, r, writer);
  return { recording: writer.recording, result, writer };
}

describe('writing a recording', () => {
  const { recording, result } = record(busyBattle());

  it('is valid against the schema and says what it is', () => {
    expect(validateRecording(recording)).toMatchObject({ ok: true });
    expect(recording).toMatchObject({ format: 'cosmica-recording', version: 1, engineVersion: result.engineVersion, battleId: 'T', ticks: result.ticks });
    expect(recording.rulesVersion).toBe('test');
    expect(recording.statusFields).toEqual([...STATUS_FIELDS]);
  });
  it('lists the ships, with launched drones added to the end', () => {
    expect(recording.ships.slice(0, 6).map((s) => s.id)).toEqual(['1', '2', '3', '4', '5', '6']);
    const drones = recording.ships.filter((s) => s.drone);
    expect(drones.length).toBeGreaterThan(0);
    expect(drones[0]).toMatchObject({ carrier: 2, empire: 0, hull: 'DRN', size: 'tiny' });
    expect(drones[0]!.track.start).toBeGreaterThan(0);
    expect(recording.ships[5]).toMatchObject({ assault: true, hull: 'ASH', size: 'tiny', empire: 0 });
    expect(recording.ships[0]!.weapons).toEqual(['fore-1']);
    expect(recording.ships[4]!.weapons).toEqual(['fore-1', 'fore-2', 'aft-1']);
  });
  it('has a position for every tick of each ship, from its start until it was destroyed or the battle ended', () => {
    for (const s of recording.ships) {
      expect(s.track.x).toHaveLength(s.track.end - s.track.start + 1);
      expect(s.track.y).toHaveLength(s.track.x.length);
      expect(s.track.f).toHaveLength(s.track.x.length);
    }
    expect(recording.ships[0]!.track.start).toBe(0);
  });
  it('records the missiles, the events and status samples every STATUS_EVERY ticks and at the end', () => {
    expect(recording.missiles.length).toBeGreaterThan(0);
    expect(recording.events.length).toBeGreaterThan(10);
    const kinds = new Set(recording.events.map((e) => e.k));
    for (const k of ['shot', 'launch', 'hit', 'destroyed', 'target', 'drone']) expect(kinds.has(k), k).toBe(true);
    const times = recording.status.map((s) => s.t);
    expect(times[0]).toBe(0);
    expect(times[times.length - 1]).toBe(recording.ticks);
    expect(times.slice(0, -2).every((t, i) => t === i * STATUS_EVERY)).toBe(true);
    // each sample has a row for every ship that exists at that tick (drones appear when launched)
    for (const s of recording.status) expect(s.rows).toHaveLength(recording.ships.filter((x) => x.track.start <= s.t).length);
  });
  it('gives the same recording every time', () => {
    expect(JSON.stringify(record(busyBattle()).recording)).toBe(JSON.stringify(recording));
  });
  it('is not available before the battle has ended', () => {
    expect(() => new RecordingWriter().recording).toThrow();
  });
});

describe('reading a recording matches the battle, tick by tick', () => {
  const request = busyBattle();
  const { recording } = record(request);
  const reader = new RecordingReader(recording);
  const positionTolerance = 0.5 / POSITION_SCALE + 1e-9;
  const facingTolerance = 0.5 / FACING_SCALE + 1e-9;
  const angleGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

  it('positions, headings, missiles and who exists, within the stored precision', () => {
    const battle = new Battle(request, rules);
    let compared = 0;
    let missilesSeen = 0;
    const check = () => {
      const t = battle.state.tick;
      battle.state.ships.forEach((ship, i) => {
        const pose = reader.shipAt(i, t);
        if (pose === null) throw new Error(`ship ${i} missing at tick ${t}`);
        expect(pose.present, `ship ${i} tick ${t}`).toBe(ship.alive || pose.present);
        if (pose.present) {
          expect(Math.abs(pose.x - ship.x), `x ${i}@${t}`).toBeLessThanOrEqual(positionTolerance);
          expect(Math.abs(pose.y - ship.y), `y ${i}@${t}`).toBeLessThanOrEqual(positionTolerance);
          expect(angleGap(pose.facing, ship.facing), `f ${i}@${t}`).toBeLessThanOrEqual(facingTolerance);
          compared++;
        }
      });
      const want = battle.state.missiles.map((m) => m.id).sort((a, b) => a - b);
      expect(reader.missilesAt(t).map((m) => m.id).sort((a, b) => a - b), `missiles @${t}`).toEqual(want);
      for (const m of battle.state.missiles) {
        const pose = reader.missilesAt(t).find((p) => p.id === m.id)!;
        expect(Math.abs(pose.x - m.x)).toBeLessThanOrEqual(positionTolerance);
        expect(Math.abs(pose.y - m.y)).toBeLessThanOrEqual(positionTolerance);
        missilesSeen++;
      }
    };
    check();
    while (battle.step()) check();
    expect(compared).toBeGreaterThan(1000);
    expect(missilesSeen).toBeGreaterThan(20);
  });
  it('a destroyed ship stays where it was last seen, marked as no longer present', () => {
    const dead = recording.events.find((e) => e.k === 'destroyed' && recording.ships[e['ship'] as number]!.drone === false)!;
    const index = dead['ship'] as number;
    const at = reader.shipAt(index, dead.t)!;
    expect(at.present).toBe(true);                       // the tick it was destroyed in is its last
    const later = reader.shipAt(index, Math.min(dead.t + 50, recording.ticks))!;
    expect(later.present).toBe(dead.t + 50 > recording.ticks ? true : false);
    expect(later.x).toBe(at.x);
  });
  it('a drone does not exist before it launched', () => {
    const drone = recording.ships.findIndex((s) => s.drone);
    expect(reader.shipAt(drone, recording.ships[drone]!.track.start - 1)).toBeNull();
    expect(reader.shipAt(drone, recording.ships[drone]!.track.start)).not.toBeNull();
  });
  it('status rows match the battle at the sample ticks', () => {
    const battle = new Battle(request, rules);
    let checked = 0;
    const distinct = new Set<string>();
    while (battle.step()) {
      const t = battle.state.tick;
      if (t % STATUS_EVERY !== 0) continue;
      const sample = reader.statusAt(t)!;
      expect(sample.t).toBe(t);
      battle.state.ships.forEach((ship, i) => {
        const row = sample.rows[i]!;
        expect(reader.column(row, 'isp')).toBeCloseTo(ship.currentISP, 2);
        expect(reader.column(row, 'alive')).toBe(ship.alive ? 1 : 0);
        expect(reader.column(row, 'sp.fore')).toBeCloseTo(ship.quads.fore.currentSP, 2);
        expect(reader.column(row, 'strength')).toBeCloseTo(battle.shipStrength(ship), 2);
        expect(reader.column(row, 'target')).toBe(ship.currentTarget ?? -1);
        ship.weapons.forEach((w, k) => {
          expect(reader.weaponColumn(row, k, 'ammo')).toBe(battle.weaponAmmo(ship, w));
          expect(reader.weaponColumn(row, k, 'power')).toBeCloseTo(w.maxPower > 0 ? w.power / w.maxPower : 0, 2);
          expect(reader.weaponColumn(row, k, 'lock')).toBeCloseTo(w.maxLock > 0 ? Math.min(1, w.lock / w.maxLock) : 0, 2);
          if (k > 0) distinct.add(`${i}-${k}-${reader.weaponColumn(row, k, 'lock')}-${reader.weaponColumn(row, k - 1, 'lock')}`);
        });
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(50);
    expect(distinct.size).toBeGreaterThan(5);    // weapons of one ship really have different values, so a wrong column would show
    expect(reader.statusAt(0)!.t).toBe(0);
    expect(reader.statusAt(STATUS_EVERY + 3)!.t).toBe(STATUS_EVERY);
  });
  it('events come back by tick, in order, and all of them', () => {
    const live = new Battle(request, rules);
    live.recordEvents();
    const all: { t: number; e: BattleEvent }[] = [];
    while (live.step()) for (const e of live.takeEvents()) all.push({ t: live.state.tick, e });
    expect(recording.events).toHaveLength(all.length);
    let seen = 0;
    for (let t = 0; t <= recording.ticks; t++) seen += reader.eventsAt(t).length;
    expect(seen).toBe(all.length);
    const some = all.find((x) => x.e.k === 'shot')!;
    expect(reader.eventsAt(some.t).some((e) => e.k === 'shot')).toBe(true);
  });
  it('refuses a recording with another layout version', () => {
    expect(() => new RecordingReader({ ...recording, version: 99 })).toThrow(/version/);
  });
  it('survives being written as text and read back', () => {
    const again = new RecordingReader(JSON.parse(JSON.stringify(recording)));
    expect(again.shipAt(0, 100)).toEqual(reader.shipAt(0, 100));
  });
});

describe('size', () => {
  it('a recording is small: well under what the old snapshot was, and a fraction of that when compressed', () => {
    const rows: string[] = [];
    const real = fixture<Rules>('rules.json');
    for (const name of BATTLES) {
      const req = fixture<BattleRequest>(`${name}.request.json`);
      req.options = { ...req.options, record: true };
      const { recording } = record(req, real);
      const text = JSON.stringify(recording);
      const gz = gzipSync(text).length;
      rows.push(`${name}: ${recording.ticks} ticks, ${recording.ships.length} ships, ${Math.round(text.length / 1024)} KB as text, ${Math.round(gz / 1024)} KB gzipped`);
      expect(gz).toBeLessThan(150 * 1024);
    }
    const { recording } = record(busyBattle());
    const gz = gzipSync(JSON.stringify(recording)).length;
    rows.push(`busy: ${recording.ticks} ticks, ${recording.ships.length} ships, ${Math.round(gz / 1024)} KB gzipped`);
    console.log(rows.join('\n'));
    expect(gz).toBeLessThan(150 * 1024);
  });
});

describe('with runBattle', () => {
  it('the recorder hooks run in order: start, each tick, end', () => {
    const calls: string[] = [];
    const battle = new Battle(busyBattle(), rules);
    runBattle(battle, { maxTicks: 6000, keyframeInterval: 0, hashInterval: 0, record: true }, {
      start: () => calls.push('start'), tick: () => { if (calls[calls.length - 1] !== 'tick') calls.push('tick'); }, end: () => calls.push('end'),
    });
    expect(calls).toEqual(['start', 'tick', 'end']);
  });
});
