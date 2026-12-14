// Height, roll and pitch for the ships. The battle is flat (2D); this is only how it is drawn.
//
// Everything here is worked out from the tick shown, never from earlier frames, so a paused, scrubbed or re-played battle
// looks the same every time:
// - Ships that come close to each other ease apart in height: the bigger one goes down, the smaller one up (equal sizes:
//   the ship with the lower index goes down). The push grows smoothly as they close in, so there are no jumps.
// - Ships roll into their turns (from their turn rate, averaged over a few ticks) and pitch a little when they speed up or slow down.
// - A missile flies at a height between its shooter's and its target's, by how far along it is.
import type { BattleSource } from './source';
import { HULL_RADIUS, VISUAL_SCALE } from './shipVisual';

/** How far apart (in drawn ship sizes) ships start to make room for each other. */
const REACH = 1.15;
/** How high two touching ships end up apart, in drawn ship sizes (shared between them). */
const LIFT = 0.55;
/** The most a ship rises or sinks, in drawn ship sizes. */
const MAX_HEIGHT = 1.2;
/** Ticks on each side used to measure the turn rate and the speed change. */
const WINDOW = 12;
const MAX_ROLL = (35 * Math.PI) / 180;
const MAX_PITCH = (8 * Math.PI) / 180;
/** Roll per degree per tick of turning. */
const ROLL_PER_TURN = 0.55;
/** Ticks a destroyed ship keeps pushing its neighbors away, fading out, so they do not snap back to level. */
const FADE = 50;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const turnBetween = (a: number, b: number): number => ((b - a + 540) % 360) - 180;

export interface ShipAttitude {
  /** Height above the battle plane, world units. */
  height: number;
  /** Roll in radians (positive: right wing down, into a right turn). */
  roll: number;
  /** Pitch in radians (positive: nose up). */
  pitch: number;
}

const LEVEL: ShipAttitude = { height: 0, roll: 0, pitch: 0 };

export class ShipMotion {
  enabled = true;
  private cacheTick = Number.NaN;
  private cache: ShipAttitude[] = [];
  private readonly spans: number[];
  private readonly missiles: Map<number, { shooter: number; target: number }>;

  constructor(private readonly source: BattleSource) {
    this.spans = source.recording.ships.map((s) => HULL_RADIUS[s.size] * 2 * VISUAL_SCALE);
    this.missiles = new Map(source.recording.missiles.map((m) => [m.id, { shooter: m.shooter, target: m.target }]));
  }

  span(ship: number): number {
    return this.spans[ship] ?? 4;
  }

  /** The attitude of every ship at `tick` (computed once per tick shown). */
  private all(tick: number): ShipAttitude[] {
    if (tick === this.cacheTick) return this.cache;
    const n = this.source.recording.ships.length;
    const poses = Array.from({ length: n }, (_, i) => this.source.shipPose(i, tick));
    // how much each ship pushes: 1 while it exists, fading out after it was destroyed
    const weight = poses.map((p, i) => {
      if (p === null) return 0;
      if (p.present) return 1;
      const since = tick - this.source.recording.ships[i]!.track.end;
      return since < FADE ? 1 - smoothstep(0, FADE, since) : 0;
    });
    const heights = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = poses[i];
      if (a === null || a === undefined || weight[i] === 0) continue;
      for (let j = i + 1; j < n; j++) {
        const b = poses[j];
        if (b === null || b === undefined || weight[j] === 0) continue;
        const reach = ((this.spans[i]! + this.spans[j]!) / 2) * REACH;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= reach) continue;
        const push = smoothstep(reach, reach * 0.35, d) * LIFT * (this.spans[i]! + this.spans[j]!) * 0.5 * weight[i]! * weight[j]!;
        // the bigger ship gives way downward; it moves less, in proportion to its size
        const iDown = this.spans[i]! > this.spans[j]! || (this.spans[i] === this.spans[j]);
        const share = this.spans[j]! / (this.spans[i]! + this.spans[j]!);
        heights[i] = heights[i]! + (iDown ? -1 : 1) * push * share;
        heights[j] = heights[j]! + (iDown ? 1 : -1) * push * (1 - share);
      }
    }
    this.cache = poses.map((p, i) => {
      if (p === null || !p.present) return LEVEL;
      const limit = this.spans[i]! * MAX_HEIGHT;
      return { height: Math.max(-limit, Math.min(limit, heights[i]!)), ...this.turning(i, tick) };
    });
    this.cacheTick = tick;
    return this.cache;
  }

  private turning(ship: number, tick: number): { roll: number; pitch: number } {
    const from = Math.max(0, tick - WINDOW);
    const to = Math.min(this.source.ticks, tick + WINDOW);
    const before = this.source.shipPose(ship, from);
    const now = this.source.shipPose(ship, tick);
    const after = this.source.shipPose(ship, to);
    if (before === null || now === null || after === null || !before.present || !after.present) return { roll: 0, pitch: 0 };
    // the turn rate from the smoothed heading, so the tick by tick back and forth of aiming does not rock the ship
    const fBefore = this.source.smoothFacing(ship, from);
    const fAfter = this.source.smoothFacing(ship, to);
    const degreesPerTick = fBefore === null || fAfter === null ? 0 : turnBetween(fBefore, fAfter) / Math.max(1, to - from);
    const roll = Math.max(-MAX_ROLL, Math.min(MAX_ROLL, degreesPerTick * ROLL_PER_TURN));
    const speedBefore = Math.hypot(now.x - before.x, now.y - before.y) / Math.max(1, tick - from);
    const speedAfter = Math.hypot(after.x - now.x, after.y - now.y) / Math.max(1, to - tick);
    const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, (speedAfter - speedBefore) * 40));
    return { roll, pitch };
  }

  attitude(ship: number, tick: number): ShipAttitude {
    if (!this.enabled) return LEVEL;
    return this.all(tick)[ship] ?? LEVEL;
  }

  height(ship: number, tick: number): number {
    return this.attitude(ship, tick).height;
  }

  /** A missile's height: from its shooter's to its target's, by how far along the way it is. */
  missileHeight(missileId: number, x: number, y: number, tick: number): number {
    if (!this.enabled) return 0;
    const info = this.missiles.get(missileId);
    if (info === undefined) return 0;
    const from = this.source.shipPose(info.shooter, tick);
    const to = this.source.shipPose(info.target, tick);
    if (from === null || to === null) return 0;
    const a = Math.hypot(x - from.x, y - from.y);
    const b = Math.hypot(x - to.x, y - to.y);
    const k = a + b > 0 ? a / (a + b) : 0;
    return this.height(info.shooter, tick) * (1 - k) + this.height(info.target, tick) * k;
  }
}
