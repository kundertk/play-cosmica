// What the viewer reads: a recording, by tick, with positions smoothed between ticks.
import { RecordingReader } from '@cosmica/engine';
import type { MissilePose, Recording, RecordedEvent, ShipPose } from '@cosmica/engine';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Ticks on each side averaged for the drawn heading (8 ticks is 0.16 s). */
export const SMOOTH_WINDOW = 8;

/** Interpolate a compass angle the short way round. */
export function lerpAngle(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

export interface Boarding {
  assault: number;
  ship: number;
  start: number;
  end: number;
  /** Marines at the start, then after each round. */
  marines: { t: number; assault: number; defender: number }[];
}

export const QUADS = ['fore', 'aft', 'port', 'star'] as const;
export type Quad = (typeof QUADS)[number];

/** A shield quadrant that ran out: the tick of the last hit it took before hits started to reach armor or hull there. */
export interface ShieldCollapse {
  ship: number;
  quad: Quad;
  t: number;
}

/** A hit that got past the shields: it marks the hull. */
export interface HullHit {
  t: number;
  quad: Quad;
  /** The damage that reached the hull: all of it past the shields, armor soak counted half. */
  amount: number;
  /** 'hull' when some of it got past the armor into the components and structure. */
  layer: 'armor' | 'hull';
  /** Order among the ship's hull hits (to place it a little differently from the others). */
  n: number;
}

/**
 * Components knocked out by a hit leave a hole in the hull: one crater in the middle of the hit's scorch mark for the
 * ordinary parts, and one at its hard point for each weapon.
 */
export interface ComponentLoss {
  t: number;
  quad: Quad;
  /** The slots of the components lost (one for a weapon). */
  slots: string[];
  /** The weapon's key (`quad-slot`) when this is a weapon's hole. */
  weapon: string | null;
  /** The hit that did it. */
  hit: HullHit;
}

export interface HullDamage {
  /** How worn each side is, 0 to 1 (fore, aft, port, star). */
  wear: [number, number, number, number];
  /** The newest marks, oldest first. */
  marks: { hit: HullHit; hot: number }[];
  /** The holes so far (the first MAX_HOLES), each with the ticks since it was made. */
  holes: { loss: ComponentLoss; age: number }[];
}

/** Ticks a fresh scorch mark glows. */
export const MARK_GLOW = 60;
export const MAX_MARKS = 12;
export const MAX_HOLES = 24;

export class BattleSource {
  readonly reader: RecordingReader;
  /** For each ship, the ticks at which it changed sides and to which empire (index), after its first empire. */
  private readonly owners: [number, number][][];
  readonly boardings: Boarding[] = [];
  readonly collapses: ShieldCollapse[] = [];
  private readonly hullHits: HullHit[][];
  /** For each ship, the ticks at which it chose a target, and which (null for none). */
  private readonly targets: [number, number | null][][];
  private readonly losses: ComponentLoss[][];
  private readonly maxIsp: number[];

  constructor(readonly recording: Recording) {
    this.reader = new RecordingReader(recording);
    this.owners = recording.ships.map(() => []);
    const destroyed = new Map<number, number>();
    for (const e of recording.events) {
      if (e.k === 'takeover') this.owners[e['ship'] as number]!.push([e.t, e['by'] as number]);
      if (e.k === 'destroyed') destroyed.set(e['ship'] as number, e.t);
      const open = (): Boarding | undefined => this.boardings.find((b) => b.assault === e['assault'] && b.ship === e['ship'] && b.end < 0);
      if (e.k === 'board') {
        this.boardings.push({
          assault: e['assault'] as number, ship: e['ship'] as number, start: e.t, end: -1,
          marines: [{ t: e.t, assault: e['assaultMarines'] as number, defender: e['defenderMarines'] as number }],
        });
      } else if (e.k === 'boardRound') {
        open()?.marines.push({ t: e.t, assault: e['assaultMarines'] as number, defender: e['defenderMarines'] as number });
      } else if (e.k === 'boardEnd') {
        const b = open();
        if (b !== undefined) b.end = e.t;
      }
    }
    // hits that got past the shields, per ship, in order
    this.targets = recording.ships.map(() => []);
    for (const e of recording.events) if (e.k === 'target') this.targets[e['ship'] as number]!.push([e.t, e['target'] as number | null]);
    // (`layer` is the first defence a hit met; `through` is what got past shields and armor into the ship)
    this.hullHits = recording.ships.map(() => []);
    this.losses = recording.ships.map(() => []);
    for (const e of recording.events) {
      if (e.k !== 'hit') continue;
      const ship = e['ship'] as number;
      const quad = e['quad'] as Quad;
      const through = e['through'] as number;
      const layer = e['layer'] as 'shield' | 'armor' | 'hull';
      if (layer === 'shield' && through <= 0) continue;
      const amount = layer === 'shield' ? through : through + ((e['amount'] as number) - through) * 0.5;
      const list = this.hullHits[ship]!;
      const hit: HullHit = { t: e.t, quad, amount, layer: through > 0 ? 'hull' : 'armor', n: list.length };
      list.push(hit);
      const weapons = recording.ships[ship]!.weapons;
      const parts: string[] = [];
      for (const slot of (e['lost'] as string[] | undefined) ?? []) {
        const key = `${quad}-${slot}`;
        if (weapons.includes(key)) this.losses[ship]!.push({ t: e.t, quad, slots: [slot], weapon: key, hit });
        else parts.push(slot);
      }
      if (parts.length > 0) this.losses[ship]!.push({ t: e.t, quad, slots: parts, weapon: null, hit });
    }
    const first = recording.status[0];
    this.maxIsp = recording.ships.map((_, i) => {
      const row = first?.rows[i];
      return row === undefined || row === null ? 1000 : Math.max(1, this.reader.column(row, 'maxIsp'));
    });
    // shield collapses: a hit on a quadrant's shield followed by hits on that quadrant that got through to armor or hull
    const lastShieldHit = new Map<string, number>();
    for (const e of recording.events) {
      if (e.k !== 'hit') continue;
      const key = `${e['ship'] as number}-${e['quad'] as string}`;
      if (e['layer'] === 'shield') lastShieldHit.set(key, e.t);
      else if (lastShieldHit.has(key)) {
        this.collapses.push({ ship: e['ship'] as number, quad: e['quad'] as Quad, t: lastShieldHit.get(key)! });
        lastShieldHit.delete(key);
      }
    }
    // a boarding that never reported its end stops when either ship was destroyed, or with the battle
    for (const b of this.boardings) {
      if (b.end < 0) b.end = Math.min(destroyed.get(b.assault) ?? this.ticks, destroyed.get(b.ship) ?? this.ticks);
    }
  }

  /** The ship `ship` is aiming at at `tick` (its latest choice), or null. */
  targetOf(ship: number, tick: number): number | null {
    const list = this.targets[ship] ?? [];
    let found: number | null = null;
    for (const [t, target] of list) {
      if (t > tick) break;
      found = target;
    }
    return found;
  }

  /**
   * The damage a ship's hull shows at `tick`: how worn each side is (from the damage that got past the shields on that side,
   * against the ship's structure) and its newest scorch marks, each glowing for a while after the hit.
   */
  hullDamage(ship: number, tick: number): HullDamage {
    const hits = this.hullHits[ship] ?? [];
    const totals = [0, 0, 0, 0];
    let last = -1;
    for (let i = 0; i < hits.length && hits[i]!.t <= tick; i++) {
      const h = hits[i]!;
      totals[QUADS.indexOf(h.quad)]! += h.amount;
      last = i;
    }
    const scale = (this.maxIsp[ship] ?? 1000) * 0.2;
    const wear = totals.map((d) => 1 - Math.exp(-d / scale)) as [number, number, number, number];
    const marks = hits.slice(Math.max(0, last + 1 - MAX_MARKS), last + 1).map((hit) => ({ hit, hot: Math.max(0, 1 - (tick - hit.t) / MARK_GLOW) }));
    const holes: HullDamage['holes'] = [];
    for (const loss of this.losses[ship] ?? []) {
      if (loss.t > tick || holes.length >= MAX_HOLES) break;
      holes.push({ loss, age: tick - loss.t });
    }
    return { wear, marks, holes };
  }

  /**
   * How full each shield quadrant is at `tick` (0 to 1, fore, aft, port, star), between the status samples on either side, or
   * null when the ship has no shields at all.
   */
  shieldStrength(ship: number, tick: number): [number, number, number, number] | null {
    const r = this.reader;
    const a = r.statusAt(Math.floor(tick));
    const rowA = a?.rows[ship];
    if (a === undefined || rowA === undefined || rowA === null) return null;
    const b = r.statusAt(a.t + this.recording.statusEvery);
    const rowB = b !== undefined && b.t > a.t ? b.rows[ship] : undefined;
    const k = rowB === undefined || rowB === null || b === undefined ? 0 : Math.max(0, Math.min(1, (tick - a.t) / (b.t - a.t)));
    let any = false;
    const out = QUADS.map((q) => {
      const max = r.column(rowA, `maxSp.${q}`);
      if (max <= 0) return 0;
      any = true;
      const now = r.column(rowA, `sp.${q}`);
      const next = rowB === undefined || rowB === null ? now : r.column(rowB, `sp.${q}`);
      return Math.max(0, Math.min(1, (now + (next - now) * k) / max));
    }) as [number, number, number, number];
    return any ? out : null;
  }

  /** Boardings under way at `tick`, with the marines each side has then. */
  activeBoardings(tick: number): { assault: number; ship: number; assaultMarines: number; defenderMarines: number }[] {
    const out = [];
    for (const b of this.boardings) {
      if (tick < b.start || tick >= b.end) continue;
      let m = b.marines[0]!;
      for (const row of b.marines) if (row.t <= tick) m = row;
      out.push({ assault: b.assault, ship: b.ship, assaultMarines: m.assault, defenderMarines: m.defender });
    }
    return out;
  }

  get ticks(): number {
    return this.recording.ticks;
  }

  get ticksPerSecond(): number {
    return 1 / this.recording.tickSeconds;
  }

  /** The empire (index) a ship fights for at `tick`. */
  empireOf(ship: number, tick: number): number {
    let empire = this.recording.ships[ship]!.empire;
    for (const [t, by] of this.owners[ship]!) if (t <= tick) empire = by;
    return empire;
  }

  /** The pose of a ship at a tick that may have a fraction. Null before the ship exists. */
  shipPose(ship: number, tick: number): ShipPose | null {
    const a = Math.floor(tick);
    const pa = this.reader.shipAt(ship, a);
    if (pa === null || !pa.present) return pa;
    const f = tick - a;
    if (f === 0 || a >= this.ticks) return pa;
    const pb = this.reader.shipAt(ship, a + 1);
    if (pb === null || !pb.present) return pa;
    return { x: lerp(pa.x, pb.x, f), y: lerp(pa.y, pb.y, f), facing: lerpAngle(pa.facing, pb.facing, f), present: true };
  }

  /**
   * The heading to draw: the average heading over the ticks around `tick` (weighted, nearest counts most). Ships aim in steps of
   * a degree or so and overshoot back and forth from tick to tick, which looks like shaking; this keeps the turn and drops the
   * back and forth. For show only: positions are not changed.
   */
  smoothFacing(ship: number, tick: number, window = SMOOTH_WINDOW): number | null {
    const centre = this.shipPose(ship, tick);
    if (centre === null || !centre.present) return centre?.facing ?? null;
    const base = Math.floor(tick);
    const track = this.recording.ships[ship]!.track;
    let sx = 0;
    let sy = 0;
    for (let k = -window; k <= window + 1; k++) {
      const t = Math.max(track.start, Math.min(track.end, base + k));
      const p = this.reader.shipAt(ship, t);
      if (p === null) continue;
      const w = Math.max(0, window + 1 - Math.abs(base + k - tick));
      const a = (p.facing * Math.PI) / 180;
      sx += Math.sin(a) * w;
      sy += Math.cos(a) * w;
    }
    return sx === 0 && sy === 0 ? centre.facing : ((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360;
  }

  missiles(tick: number): MissilePose[] {
    const a = Math.floor(tick);
    const list = this.reader.missilesAt(a);
    const f = tick - a;
    if (f === 0 || a >= this.ticks) return list;
    const next = new Map(this.reader.missilesAt(a + 1).map((m) => [m.id, m]));
    return list.map((m) => {
      const n = next.get(m.id);
      return n === undefined ? m : { id: m.id, x: lerp(m.x, n.x, f), y: lerp(m.y, n.y, f), facing: lerpAngle(m.facing, n.facing, f) };
    });
  }

  /** Events in the ticks after `from` up to and including `to`, in order. */
  events(from: number, to: number): RecordedEvent[] {
    const out: RecordedEvent[] = [];
    for (let t = Math.max(0, from + 1); t <= to; t++) out.push(...this.reader.eventsAt(t));
    return out;
  }
}
