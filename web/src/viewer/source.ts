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

export class BattleSource {
  readonly reader: RecordingReader;
  /** For each ship, the ticks at which it changed sides and to which empire (index), after its first empire. */
  private readonly owners: [number, number][][];
  readonly boardings: Boarding[] = [];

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
    // a boarding that never reported its end stops when either ship was destroyed, or with the battle
    for (const b of this.boardings) {
      if (b.end < 0) b.end = Math.min(destroyed.get(b.assault) ?? this.ticks, destroyed.get(b.ship) ?? this.ticks);
    }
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
