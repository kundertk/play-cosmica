// A battle written down for playback (the file format is in schema/recording.schema.json).
//
// Unlike the keyframes the engine can also write, a recording does not depend on the engine version: it says where
// everything was and what happened, so an old battle plays back the same whatever the rules have become. The writer
// is a `Recorder` (see engine.ts); the reader turns the file back into positions, status rows and events by tick.
import type { Battle } from './battle.js';
import { QUADRANTS } from './derive.js';
import type { Recorder } from './engine.js';
import type { BattleEvent } from './events.js';
import type { Recording } from './generated/types.js';
import type { MissileState } from './missile.js';
import type { ShipRt } from './state.js';
import { ENGINE_VERSION, RECORDING_VERSION } from './version.js';

/** Stored positions are world units times this (1/64 of a unit; ship radii are 0.35 to 1). */
export const POSITION_SCALE = 64;
/** Stored headings are degrees times this (0.1 degree). */
export const FACING_SCALE = 10;
/** Ticks between status samples (0.5 s). */
export const STATUS_EVERY = 25;

export const MODES = ['close', 'escape', 'engage', 'assault'] as const;

/** The fixed columns of a status row. The four quadrant columns of a group are in the order fore, aft, port, star. */
export const STATUS_FIELDS = [
  'isp', 'maxIsp', 'strength', 'mode', 'target', 'empire', 'alive', 'battery', 'maxBattery', 'marines', 'boarding',
  'sp.fore', 'sp.aft', 'sp.port', 'sp.star', 'maxSp.fore', 'maxSp.aft', 'maxSp.port', 'maxSp.star',
  'ap.fore', 'ap.aft', 'ap.port', 'ap.star', 'maxAp.fore', 'maxAp.aft', 'maxAp.port', 'maxAp.star',
] as const;

/** Columns repeated for each weapon: charge 0..1, target lock 0..1, rounds of ammunition (chambered and stored). */
export const WEAPON_COLUMNS = ['power', 'lock', 'ammo'] as const;

type RecShip = Recording['ships'][number];
type RecMissile = Recording['missiles'][number];
type RecTrack = RecShip['track'];
type ShipInfo = Omit<RecShip, 'track'>;
type MissileInfo = Omit<RecMissile, 'track'>;

class TrackBuilder {
  end: number;
  closed = false;
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly f: number[] = [];
  constructor(readonly start: number) {
    this.end = start - 1;
  }
  push(tick: number, x: number, y: number, facing: number): void {
    this.x.push(Math.round(x * POSITION_SCALE));
    this.y.push(Math.round(y * POSITION_SCALE));
    this.f.push(Math.round(facing * FACING_SCALE));
    this.end = tick;
  }
  /** The stored form: first value absolute, then differences. */
  encode(): RecTrack {
    return { start: this.start, end: this.end, x: deltas(this.x), y: deltas(this.y), f: deltas(this.f) };
  }
}

function deltas(values: number[]): number[] {
  return values.map((v, i) => (i === 0 ? v : v - values[i - 1]!));
}

const round3 = (x: number): number => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : 0);

/**
 * Collects a recording while a battle runs. Pass it to `runBattle` or `simulate` as the recorder, then read `recording`.
 * It needs events, so `runBattle` switches them on when the recorder has an `events` method.
 */
export class RecordingWriter implements Recorder {
  private ships: { builder: TrackBuilder; info: ShipInfo }[] = [];
  private missiles = new Map<number, { builder: TrackBuilder; info: MissileInfo }>();
  private eventList: Recording['events'] = [];
  private statusList: Recording['status'] = [];
  private result: Recording | null = null;

  /** The finished recording. Available after the battle has ended. */
  get recording(): Recording {
    if (this.result === null) throw new Error('the battle has not ended yet');
    return this.result;
  }

  start(battle: Battle): void {
    this.record(battle);
  }

  tick(battle: Battle): void {
    this.record(battle);
  }

  events(tick: number, events: BattleEvent[]): void {
    for (const e of events) this.eventList.push({ ...e, t: tick } as Recording['events'][number]);
  }

  end(battle: Battle): void {
    const state = battle.state;
    if (state.tick % STATUS_EVERY !== 0) this.sample(battle);
    const { request, rules } = battle;
    const empires = Object.keys(request.battle.empires).sort(compareIds).map((id) => {
      const e = request.battle.empires[id]!;
      return { id: e.id, name: e.name, color1: e.color1, color2: e.color2 };
    });
    this.result = {
      format: 'cosmica-recording', version: RECORDING_VERSION, engineVersion: ENGINE_VERSION, protocol: request.protocol,
      rulesVersion: request.rulesVersion, battleId: request.battle.id,
      ...(request.battle.systemOwner !== undefined ? { systemOwner: request.battle.systemOwner } : {}), seed: request.battle.seed, tickSeconds: rules.constants.intervalValue,
      positionScale: POSITION_SCALE, facingScale: FACING_SCALE, statusEvery: STATUS_EVERY, statusFields: [...STATUS_FIELDS],
      weaponColumns: [...WEAPON_COLUMNS], ticks: state.tick, endedBy: state.endedBy, empires,
      ships: this.ships.map(({ builder, info }) => ({ ...info, track: builder.encode() })),
      missiles: [...this.missiles.values()].map(({ builder, info }) => ({ ...info, track: builder.encode() })).sort((a, b) => a.id - b.id),
      events: this.eventList, status: this.statusList,
    };
  }

  // ------------------------------------------------------------------------------------------------ one tick

  private record(battle: Battle): void {
    const state = battle.state;
    const tick = state.tick;
    // Ships (and drones, which appear as they launch). A destroyed ship is recorded in the tick it was destroyed in, then closed.
    state.ships.forEach((ship, i) => {
      let entry = this.ships[i];
      if (entry === undefined) {
        entry = { builder: new TrackBuilder(tick), info: this.describe(battle, ship) };
        this.ships[i] = entry;
      }
      if (entry.builder.closed) return;
      entry.builder.push(tick, ship.x, ship.y, ship.facing);
      if (!ship.alive) entry.builder.closed = true;
    });
    // Missiles alive at the end of this tick.
    const seen = new Set<number>();
    for (const m of state.missiles) {
      seen.add(m.id);
      let entry = this.missiles.get(m.id);
      if (entry === undefined) {
        entry = { builder: new TrackBuilder(tick), info: describeMissile(m) };
        this.missiles.set(m.id, entry);
      }
      entry.builder.push(tick, m.x, m.y, m.facing);
    }
    for (const [id, entry] of this.missiles) if (!seen.has(id)) entry.builder.closed = true;
    if (tick % STATUS_EVERY === 0) this.sample(battle);
  }

  private describe(battle: Battle, ship: ShipRt): ShipInfo {
    const hull = (ship.isDrone ? battle.rules.droneHulls : battle.rules.shipHulls)[battle.designOf(ship).hullId]!;
    return {
      id: ship.key, name: ship.name, designId: ship.designId, hull: hull.abr, size: hull.size, empire: ship.empire, drone: ship.isDrone,
      carrier: ship.carrier, transport: ship.isTransport, assault: ship.isAssault, weapons: ship.weapons.map((w) => w.key),
    };
  }

  private sample(battle: Battle): void {
    const state = battle.state;
    const rows = state.ships.map((ship) => {
      const row: number[] = [
        ship.currentISP, ship.maxISP, battle.shipStrength(ship), MODES.indexOf(ship.mode), ship.currentTarget ?? -1, ship.empire,
        ship.alive ? 1 : 0, ship.battery, ship.maxBattery, ship.currentAssault, ship.underAssault ? 1 : 0,
      ];
      for (const q of QUADRANTS) row.push(ship.quads[q].currentSP);
      for (const q of QUADRANTS) row.push(ship.quads[q].maxSP);
      for (const q of QUADRANTS) row.push(ship.quads[q].currentAP);
      for (const q of QUADRANTS) row.push(ship.quads[q].maxAP);
      for (const w of ship.weapons) {
        row.push(w.maxPower > 0 ? w.power / w.maxPower : 0, w.maxLock > 0 ? Math.min(1, w.lock / w.maxLock) : 0, battle.weaponAmmo(ship, w));
      }
      return row.map(round3);
    });
    this.statusList.push({ t: state.tick, rows });
  }
}

function describeMissile(m: MissileState): MissileInfo {
  return { id: m.id, shooter: m.shooter, target: m.target, damageType: m.damageType };
}

function compareIds(a: string, b: string): number {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
}

// ------------------------------------------------------------------------------------------------------- reading

export interface Pose {
  x: number;
  y: number;
  /** Compass degrees, 0 up the screen, clockwise; 0 to 360. */
  facing: number;
}

export interface ShipPose extends Pose {
  /** False after the ship was destroyed: the pose is where it was last seen. */
  present: boolean;
}

export interface MissilePose extends Pose {
  id: number;
}

export type RecordedEvent = Recording['events'][number];

interface DecodedTrack {
  start: number;
  end: number;
  x: Int32Array;
  y: Int32Array;
  f: Int32Array;
}

function decode(track: RecTrack): DecodedTrack {
  const sum = (d: number[]): Int32Array => {
    const out = new Int32Array(d.length);
    let acc = 0;
    for (let i = 0; i < d.length; i++) {
      acc += d[i]!;
      out[i] = acc;
    }
    return out;
  };
  return { start: track.start, end: track.end, x: sum(track.x), y: sum(track.y), f: sum(track.f) };
}

/** Reads a recording by tick. Decoding happens once, in the constructor. */
export class RecordingReader {
  private readonly shipTracks: DecodedTrack[];
  private readonly missileTracks: DecodedTrack[];
  private readonly eventsByTick = new Map<number, RecordedEvent[]>();

  constructor(readonly recording: Recording) {
    if (recording.version !== RECORDING_VERSION) throw new RangeError(`recording has version ${recording.version}, this reader reads version ${RECORDING_VERSION}`);
    this.shipTracks = recording.ships.map((s) => decode(s.track));
    this.missileTracks = recording.missiles.map((m) => decode(m.track));
    for (const e of recording.events) {
      const list = this.eventsByTick.get(e.t);
      if (list === undefined) this.eventsByTick.set(e.t, [e]);
      else list.push(e);
    }
  }

  get ticks(): number {
    return this.recording.ticks;
  }

  private pose(track: DecodedTrack, tick: number): Pose {
    const i = Math.min(tick, track.end) - track.start;
    const p = this.recording.positionScale;
    return { x: track.x[i]! / p, y: track.y[i]! / p, facing: ((track.f[i]! / this.recording.facingScale) % 360 + 360) % 360 };
  }

  /** Where a ship was at `tick`, or null before it existed (a drone not yet launched). After its end the last pose is returned with `present: false`. */
  shipAt(index: number, tick: number): ShipPose | null {
    const track = this.shipTracks[index];
    if (track === undefined || track.end < track.start || tick < track.start) return null;
    return { ...this.pose(track, tick), present: tick <= track.end };
  }

  /** The missiles in flight at the end of `tick`. */
  missilesAt(tick: number): MissilePose[] {
    const out: MissilePose[] = [];
    this.missileTracks.forEach((track, k) => {
      if (tick >= track.start && tick <= track.end) out.push({ id: this.recording.missiles[k]!.id, ...this.pose(track, tick) });
    });
    return out;
  }

  /** The newest status sample at or before `tick`, or undefined before the first. */
  statusAt(tick: number): Recording['status'][number] | undefined {
    const list = this.recording.status;
    let lo = 0;
    let hi = list.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.t <= tick) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found === -1 ? undefined : list[found];
  }

  /** The value of a named column in a status row (a fixed column, for example `strength`). */
  column(row: number[], name: (typeof STATUS_FIELDS)[number]): number {
    return row[STATUS_FIELDS.indexOf(name)]!;
  }

  /** What a weapon of a ship shows in a status row (power, lock, ammo; its position in the ship's `weapons`). */
  weaponColumn(row: number[], weapon: number, name: (typeof WEAPON_COLUMNS)[number]): number {
    return row[STATUS_FIELDS.length + weapon * WEAPON_COLUMNS.length + WEAPON_COLUMNS.indexOf(name)]!;
  }

  /** The events of one tick, in the order they happened. */
  eventsAt(tick: number): readonly RecordedEvent[] {
    return this.eventsByTick.get(tick) ?? [];
  }
}
