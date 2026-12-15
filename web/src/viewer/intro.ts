// The warp-in before a battle: from T-2.5 s the ships that start the battle drop out of hyperspace, each at its own moment, a
// long bright streak that rushes in from far behind along its heading and snaps into the ship at its starting place. The
// system's owner is at home: its ships are already there. Only for
// show: the battle itself starts at tick 0 and nothing in the recording changes.
import type { BattleSource } from './source';
import { visualRandom } from './particles';

/** Seconds of intro before tick 0. */
export const INTRO_SECONDS = 2.5;
/** Seconds a ship takes from the edge of sight to its place. */
const FLIGHT = 0.45;
/** How far behind its place a ship comes into sight, in world units. */
const FAR = 160;
/** Seconds the arrival glow takes to fade. */
const AFTERGLOW = 0.35;

export function introTicks(ticksPerSecond: number): number {
  return Math.round(INTRO_SECONDS * ticksPerSecond);
}

export interface Arrival {
  ship: number;
  /** Tick (negative) at which the ship is in place. */
  t: number;
  x: number;
  y: number;
  facing: number;
}

export interface WarpPose {
  x: number;
  y: number;
  facing: number;
  /** How many times longer than the ship it is drawn (1 when in place). */
  stretch: number;
  /** Glow, 0 to about 1.5. */
  glow: number;
}

export class WarpIntro {
  readonly arrivals = new Map<number, Arrival>();
  private readonly tps: number;

  /** Ships of the system's owner: they are at home, already in place when the intro starts. */
  readonly home = new Set<number>();
  private readonly places = new Map<number, { x: number; y: number; facing: number }>();

  constructor(source: BattleSource) {
    this.tps = 1 / source.recording.tickSeconds;
    const first = -introTicks(this.tps);
    const owner = source.recording.systemOwner;
    const random = visualRandom(source.recording.seed ^ 0x5eed);
    // every visitor drops in at its own moment, all sides mixed, spread over the whole intro (the first just after it starts,
    // so its streak is seen coming in; the last a moment before the battle)
    const earliest = first + (FLIGHT + 0.1) * this.tps;
    const latest = -0.2 * this.tps;
    source.recording.ships.forEach((_, ship) => {
      const p = source.reader.shipAt(ship, 0);
      if (p === null || !p.present) return;
      const place = { x: p.x, y: p.y, facing: p.facing };
      this.places.set(ship, place);
      const empire = source.recording.empires[source.empireOf(ship, 0)]?.id;
      if (owner !== undefined && owner !== '0' && empire === owner) {
        this.home.add(ship);
        return;
      }
      this.arrivals.set(ship, { ship, t: Math.round(earliest + random() * (latest - earliest)), ...place });
    });
  }

  /** Where a starting ship is drawn at a (negative) tick, or null while it is still in hyperspace (home ships are in place). */
  pose(ship: number, tick: number): WarpPose | null {
    if (this.home.has(ship)) {
      const p = this.places.get(ship)!;
      return { ...p, stretch: 1, glow: 0 };
    }
    const a = this.arrivals.get(ship);
    if (a === undefined) return null;
    const left = (a.t - tick) / (FLIGHT * this.tps); // 1 at the edge of sight, 0 in place
    if (left > 1) return null;
    if (left <= 0) {
      const after = (tick - a.t) / (AFTERGLOW * this.tps);
      return { x: a.x, y: a.y, facing: a.facing, stretch: 1, glow: Math.max(0, 1 - after) * 0.8 };
    }
    // fast at first, braking hard at the end
    const back = FAR * left ** 3;
    const f = (a.facing * Math.PI) / 180;
    return {
      x: a.x - Math.sin(f) * back, y: a.y - Math.cos(f) * back, facing: a.facing,
      stretch: 1 + 30 * left ** 1.5, glow: 0.8 + 0.7 * left,
    };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The warp-out after a battle that ran into its time limit (the Arena): the ships that are still alive jump away, the reverse
// of the warp-in. Only for show, like the intro: the battle itself ends at its last tick.

/** Seconds of outro after the last tick. */
export const OUTRO_SECONDS = 2.5;
/** The last moment at which a ship may start its jump, in seconds after the end of the battle. */
const LAST_JUMP = 1.9;
/** Seconds a ship takes from its place to out of sight. */
const JUMP = 0.45;

export function outroTicks(ticksPerSecond: number): number {
  return Math.round(OUTRO_SECONDS * ticksPerSecond);
}

/** Does a battle end with a warp-out? Only the ones cut off by the time limit: otherwise one side is gone. */
export function hasWarpOut(source: BattleSource): boolean {
  return source.recording.endedBy === 'maxTicks';
}

export interface Departure {
  ship: number;
  /** Tick (after the end of the battle) at which the ship starts its jump. */
  t: number;
  x: number;
  y: number;
  facing: number;
}

export class WarpOut {
  readonly departures = new Map<number, Departure>();
  private readonly tps: number;

  constructor(source: BattleSource) {
    this.tps = 1 / source.recording.tickSeconds;
    const end = source.ticks;
    const random = visualRandom(source.recording.seed ^ 0x07);
    const earliest = end + 0.15 * this.tps;
    const latest = end + LAST_JUMP * this.tps;
    source.recording.ships.forEach((_, ship) => {
      const p = source.reader.shipAt(ship, end);
      if (p === null || !p.present) return;
      this.departures.set(ship, { ship, t: Math.round(earliest + random() * (latest - earliest)), x: p.x, y: p.y, facing: p.facing });
    });
  }

  /** The ship's pose at a tick after the end of the battle: undefined while it has not started to jump (draw it as it ended),
   * null once it is gone. */
  pose(ship: number, tick: number): WarpPose | null | undefined {
    const d = this.departures.get(ship);
    if (d === undefined) return undefined;
    const k = (tick - d.t) / (JUMP * this.tps); // 0 at the start of the jump, 1 out of sight
    if (k < 0) return undefined;
    if (k >= 1) return null;
    // slow at first, then away along its heading
    const ahead = 160 * k ** 3;
    const f = (d.facing * Math.PI) / 180;
    return { x: d.x + Math.sin(f) * ahead, y: d.y + Math.cos(f) * ahead, facing: d.facing, stretch: 1 + 30 * k ** 1.5, glow: 0.8 + 0.7 * k };
  }
}
