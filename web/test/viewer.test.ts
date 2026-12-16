import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Recording } from '@cosmica/engine';
import { compareRecordings } from '../src/viewer/compare';
import { Playback } from '../src/viewer/playback';
import { BattleSource, lerpAngle } from '../src/viewer/source';
import { spriteIndex } from '../src/viewer/palette';
import { WarpIntro, introTicks } from '../src/viewer/intro';

const demo = (name: string): Recording => JSON.parse(gunzipSync(readFileSync(new URL(`../public/demos/${name}.recording.json.gz`, import.meta.url))).toString('utf8'));

describe('playback clock', () => {
  it('runs at the battle speed times the chosen speed, and stops at the end', () => {
    const p = new Playback(100, 50);
    p.advance(1);
    expect(p.tick).toBe(0);           // not playing yet
    p.play();
    p.advance(0.5);
    expect(p.tick).toBe(25);
    p.setSpeed(2);
    p.advance(0.5);
    expect(p.tick).toBe(75);
    p.advance(10);
    expect(p.tick).toBe(100);
    expect(p.playing).toBe(false);
  });
  it('seeking stays inside the battle, and play at the end starts again', () => {
    const p = new Playback(100, 50);
    p.seek(-5);
    expect(p.tick).toBe(0);
    p.seek(500);
    expect(p.tick).toBe(100);
    p.play();
    expect(p.tick).toBe(0);
  });
  it('tells listeners about changes', () => {
    const p = new Playback(100, 50);
    let calls = 0;
    const stop = p.subscribe(() => calls++);
    p.seek(10);
    p.toggle();
    stop();
    p.seek(20);
    expect(calls).toBe(2);
  });
});

describe('battle source', () => {
  const source = new BattleSource(demo('boarding'));
  it('interpolates between ticks, the short way round for headings', () => {
    const a = source.shipPose(0, 100)!;
    const b = source.shipPose(0, 101)!;
    const half = source.shipPose(0, 100.5)!;
    expect(half.x).toBeCloseTo((a.x + b.x) / 2, 9);
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 9);
    expect(lerpAngle(10, 350, 0.25)).toBeCloseTo(5, 9);
  });
  it('knows the boardings and the marines on each side over time', () => {
    expect(source.boardings.length).toBeGreaterThan(0);
    const b = source.boardings[0]!;
    expect(b.end).toBeGreaterThan(b.start);
    const during = source.activeBoardings(b.start + 1);
    expect(during.some((x) => x.assault === b.assault)).toBe(true);
    expect(source.activeBoardings(b.start - 1).some((x) => x.assault === b.assault)).toBe(false);
  });
  it('a taken over ship fights for its new empire from the tick it was taken', () => {
    const takeover = source.recording.events.find((e) => e.k === 'takeover');
    if (takeover === undefined) return;
    const ship = takeover['ship'] as number;
    expect(source.empireOf(ship, takeover.t)).toBe(takeover['by']);
    expect(source.empireOf(ship, takeover.t - 1)).toBe(source.recording.ships[ship]!.empire);
  });
  it('events come back for a range of ticks', () => {
    const all = source.events(-1, source.ticks);
    expect(all).toHaveLength(source.recording.events.length);
  });
});

describe('comparing recordings', () => {
  it('a recording equals itself', () => {
    const r = demo('duel');
    expect(compareRecordings(r, r).firstDifference).toBeNull();
  });
  it('finds the first tick where a ship is somewhere else', () => {
    const r = demo('duel');
    const changed = structuredClone(r);
    changed.ships[1]!.track.x[300]! += 5;
    const c = compareRecordings(r, changed);
    expect(c.firstDifference).toBe(changed.ships[1]!.track.start + 300);
    expect(c.detail).toContain(r.ships[1]!.name);
  });
});

describe('palette', () => {
  it('sprites exist for empire numbers 0 to 8', () => {
    expect(spriteIndex('3')).toBe(3);
    expect(spriteIndex('12')).toBe(0);
    expect(spriteIndex('x')).toBe(0);
  });
});

describe('height and banking (for show only)', async () => {
  const { ShipMotion } = await import('../src/viewer/motion');
  const recording = demo('line-battle');
  const source = new BattleSource(recording);
  const motion = new ShipMotion(source);

  it('ships far from every other ship stay level at height 0', () => {
    expect(motion.height(0, 0)).toBe(0);
    expect(motion.attitude(0, 0).roll).toBe(0);
  });
  it('the same tick always gives the same height (nothing depends on earlier frames)', () => {
    const at = (t: number) => recording.ships.map((_, i) => motion.height(i, t));
    const a = at(1800);
    at(200);
    at(3000);
    expect(at(1800)).toEqual(a);
  });
  it('close ships are pushed apart, one up and one down, and nobody goes beyond the limit', { timeout: 60_000 }, () => {
    let pushed = 0;
    for (let t = 0; t <= source.ticks; t += 20) {
      const hs = recording.ships.map((_, i) => motion.height(i, t));
      for (const [i, h] of hs.entries()) expect(Math.abs(h)).toBeLessThanOrEqual(motion.span(i) * 1.2 + 1e-9);
      if (hs.some((h) => h > 0.1) && hs.some((h) => h < -0.1)) pushed++;
    }
    expect(pushed).toBeGreaterThan(5);
  });
  it('heights change smoothly from one tick to the next', { timeout: 60_000 }, () => {
    let worst = 0;
    for (let t = 1; t <= source.ticks; t++) {
      for (let i = 0; i < recording.ships.length; i++) {
        // a ship that was just destroyed is no longer drawn, so its own height does not matter
        if (!source.shipPose(i, t)?.present || !source.shipPose(i, t - 1)?.present) continue;
        worst = Math.max(worst, Math.abs(motion.height(i, t) - motion.height(i, t - 1)));
      }
    }
    expect(worst).toBeLessThan(0.25);
  });
  it('a turning ship banks into the turn, within the limit', { timeout: 60_000 }, () => {
    let banked = 0;
    let deepestBank = 0;
    for (let t = 0; t <= source.ticks; t += 10) {
      for (let i = 0; i < recording.ships.length; i++) {
        const r = motion.attitude(i, t).roll;
        deepestBank = Math.max(deepestBank, Math.abs(r));
        expect(Math.abs(r)).toBeLessThanOrEqual(55 * Math.PI / 180);
        if (Math.abs(r) > 0.1) banked++;
      }
    }
    expect(banked).toBeGreaterThan(10);
    expect(deepestBank).toBeCloseTo(55 * Math.PI / 180);
  });
  it('switched off, everything is level', () => {
    const off = new ShipMotion(source);
    off.enabled = false;
    for (let i = 0; i < recording.ships.length; i++) expect(off.attitude(i, 1800)).toEqual({ height: 0, roll: 0, pitch: 0 });
  });
});

describe('the drawn heading does not shake', () => {
  // Ships aim in steps of 1.2 degrees and overshoot back and forth every tick; the viewer draws a smoothed heading.
  const turn = (a: number, b: number) => ((b - a + 540) % 360) - 180;
  function reverses(name: string, drawn: boolean): number {
    const source = new BattleSource(demo(name));
    let flips = 0;
    let ticks = 0;
    for (let i = 0; i < source.recording.ships.length; i++) {
      let previous = 0;
      const end = source.recording.ships[i]!.track.end;
      for (let t = 2; t < end; t++) {
        const a = drawn ? source.smoothFacing(i, t - 1) : source.shipPose(i, t - 1)?.facing;
        const b = drawn ? source.smoothFacing(i, t) : source.shipPose(i, t)?.facing;
        if (a === null || b === null || a === undefined || b === undefined) continue;
        ticks++;
        const d = turn(a, b);
        if (Math.abs(d) <= 0.1) continue;
        if (d * previous < 0) flips++;
        previous = d;
      }
    }
    return flips / ticks;
  }
  it('the battle itself turns back and forth a lot (this is why smoothing is needed)', () => {
    expect(reverses('duel', false)).toBeGreaterThan(0.3);
  });
  it('the drawn heading reverses in under 1% of ticks', { timeout: 60_000 }, () => {
    expect(reverses('duel', true)).toBeLessThan(0.01);
    expect(reverses('boarding', true)).toBeLessThan(0.01);
  });
  it('the drawn heading still follows the turn', () => {
    const source = new BattleSource(demo('duel'));
    for (const t of [100, 700, 1100]) {
      const real = source.shipPose(0, t)!.facing;
      expect(Math.abs(turn(real, source.smoothFacing(0, t)!))).toBeLessThan(6);
    }
  });
});

describe('ships do not rock', async () => {
  const { ShipMotion } = await import('../src/viewer/motion');
  it('no pitch, and roll and height change gradually from tick to tick', { timeout: 60_000 }, () => {
    const source = new BattleSource(demo('duel'));
    const motion = new ShipMotion(source);
    let rollStep = 0;
    let heightStep = 0;
    for (let i = 0; i < source.recording.ships.length; i++) {
      for (let t = 1; t < source.recording.ships[i]!.track.end; t++) {
        const [a, b] = [motion.attitude(i, t - 1), motion.attitude(i, t)];
        expect(b.pitch).toBe(0);
        rollStep = Math.max(rollStep, Math.abs(b.roll - a.roll));
        heightStep = Math.max(heightStep, Math.abs(b.height - a.height));
      }
    }
    expect((rollStep * 180) / Math.PI).toBeLessThan(2);
    expect(heightStep).toBeLessThan(0.25);
  });
});

describe('warp-in intro', () => {
  it('starts the clock before the battle and replays from there', () => {
    const p = new Playback(100, 50, -125);
    expect(p.tick).toBe(-125);
    p.seek(-500);
    expect(p.tick).toBe(-125);
    p.seek(100);
    p.play();
    expect(p.tick).toBe(-125);
  });
  it('brings every starting ship in before tick 0, streaking in and ending in place', () => {
    const source = new BattleSource(demo('line-battle'));
    const intro = new WarpIntro(source);
    const first = -introTicks(source.ticksPerSecond);
    const starters = source.recording.ships.map((_, i) => i).filter((i) => source.reader.shipAt(i, 0)?.present === true);
    expect([...intro.arrivals.keys(), ...intro.home].sort((a, b) => a - b)).toEqual(starters);
    for (const a of intro.arrivals.values()) {
      expect(a.t).toBeGreaterThan(first);
      expect(a.t).toBeLessThan(0);
      expect(intro.pose(a.ship, first)).toBeNull(); // still in hyperspace at the start
      const coming = intro.pose(a.ship, a.t - 10)!;
      expect(coming.stretch).toBeGreaterThan(1);
      const p = source.reader.shipAt(a.ship, 0)!;
      const there = intro.pose(a.ship, a.t)!;
      expect(there.stretch).toBe(1);
      expect([there.x, there.y]).toEqual([p.x, p.y]);
      expect(intro.pose(a.ship, -1)!.x).toBe(p.x);
    }
  });
  it('leaves the ships of the system owner in place: they are at home', () => {
    const recording = demo('line-battle');
    const owner = recording.empires[1]!.id;
    const source = new BattleSource({ ...recording, systemOwner: owner });
    const intro = new WarpIntro(source);
    expect(intro.home.size).toBeGreaterThan(0);
    for (const ship of intro.home) {
      expect(recording.empires[source.empireOf(ship, 0)]!.id).toBe(owner);
      expect(intro.arrivals.has(ship)).toBe(false);
      expect(intro.pose(ship, -introTicks(source.ticksPerSecond))!.stretch).toBe(1);
    }
    expect(intro.arrivals.size).toBeGreaterThan(0);
    expect(new WarpIntro(new BattleSource({ ...recording, systemOwner: '0' })).home.size).toBe(0);
  });
  it('is the same every time for a battle', () => {
    const a = new WarpIntro(new BattleSource(demo('armada')));
    const b = new WarpIntro(new BattleSource(demo('armada')));
    expect([...a.arrivals.values()].map((x) => x.t)).toEqual([...b.arrivals.values()].map((x) => x.t));
  });
});
