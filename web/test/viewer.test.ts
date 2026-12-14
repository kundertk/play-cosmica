import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Recording } from '@cosmica/engine';
import { compareRecordings } from '../src/viewer/compare';
import { Playback } from '../src/viewer/playback';
import { BattleSource, lerpAngle } from '../src/viewer/source';
import { spriteIndex } from '../src/viewer/palette';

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
