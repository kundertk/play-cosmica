import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addAlternateTarget, assaultTarget, chooseMode, mayAssault, nearestTarget, newRetargetCounter, retargetDue, rotationDirection,
} from '../src/targeting.js';
import type { ModeInput, RotateInput, TargetCandidate } from '../src/targeting.js';

// Reference results from the Python code: scripts/make_targeting_vectors.py.
const vectors = JSON.parse(readFileSync(new URL('./vectors/targeting.json', import.meta.url), 'utf8'));

const cand = (over: Partial<TargetCandidate> = {}): TargetCandidate => ({
  alive: true, x: 0, y: 0, hullAbr: 'FRG', isAssault: false, isTransport: false, underAssault: false, isDrone: false, ...over,
});

describe('against the Python results', () => {
  it('nearest target (with hull preferences)', () => {
    for (const v of vectors.nearest) expect(nearestTarget(v.in.x, v.in.y, v.in.hullAbr, v.in.candidates, vectors.preference), JSON.stringify(v)).toBe(v.out);
    expect(vectors.nearest.length).toBeGreaterThan(500);
  });
  it('assault target', () => {
    for (const v of vectors.assault) expect(assaultTarget(v.in.x, v.in.y, v.in.candidates), JSON.stringify(v)).toBe(v.out);
  });
  it('mode', () => {
    for (const v of vectors.modes) expect(chooseMode(v.in as ModeInput), JSON.stringify(v)).toBe(v.out);
  });
  it('turn direction', () => {
    for (const v of vectors.rotate) expect(rotationDirection(v.in as RotateInput), JSON.stringify(v)).toBe(v.out);
  });
  it('when a ship looks for a target', () => {
    for (const v of vectors.retarget) {
      const c = newRetargetCounter(v.goal);
      expect(Array.from({ length: 60 }, () => retargetDue(c)), `goal ${v.goal}`).toEqual(v.fired);
    }
  });
  it('when boarding may start (all 32 combinations)', () => {
    for (const v of vectors.mayAssault) {
      const i = v.in;
      const enemy = { index: 7, isAssault: i.enemyIsAssault, underAssault: i.enemyUnderAssault };
      expect(mayAssault({ isAssault: i.isAssault, underAssault: i.underAssault, target: i.targetsEnemy ? 7 : null }, enemy), JSON.stringify(v)).toBe(v.out);
    }
    expect(vectors.mayAssault).toHaveLength(32);
  });
});

describe('retarget timing', () => {
  it('searches on the first tick, then every goal+1 ticks', () => {
    const c = newRetargetCounter(2);
    expect(Array.from({ length: 7 }, () => retargetDue(c))).toEqual([true, false, false, true, false, false, true]);
  });
  it('a goal of 0 searches every tick', () => {
    const c = newRetargetCounter(0);
    expect([retargetDue(c), retargetDue(c), retargetDue(c)]).toEqual([true, true, true]);
  });
});

describe('nearest target', () => {
  const none = {};
  it('picks the closest living ship', () => {
    const list = [cand({ x: 10 }), cand({ x: 3, y: 4 }), cand({ x: 1, alive: false })];
    expect(nearestTarget(0, 0, 'FRG', list, none)).toBe(1);
  });
  it('breaks a tie by list order', () => {
    expect(nearestTarget(0, 0, 'FRG', [cand({ x: 5 }), cand({ x: -5 })], none)).toBe(0);
  });
  it('returns -1 when no target lives', () => {
    expect(nearestTarget(0, 0, 'FRG', [cand({ alive: false })], none)).toBe(-1);
    expect(nearestTarget(0, 0, 'FRG', [], none)).toBe(-1);
  });
  it('prefers a farther ship of a preferred hull over a nearer one of another hull', () => {
    const list = [cand({ x: 2, hullAbr: 'LAS' }), cand({ x: 30, hullAbr: 'ECA' })];
    expect(nearestTarget(0, 0, 'INT', list, { INT: ['ECA'] })).toBe(1);
  });
  it('falls back to any ship when no preferred hull is alive', () => {
    const list = [cand({ x: 2, hullAbr: 'LAS' }), cand({ x: 30, hullAbr: 'ECA', alive: false })];
    expect(nearestTarget(0, 0, 'INT', list, { INT: ['ECA'] })).toBe(0);
  });
});

describe('assault target', () => {
  it('skips ships being boarded, transports, assault ships and drones', () => {
    const list = [cand({ x: 1, underAssault: true }), cand({ x: 2, isTransport: true }), cand({ x: 3, isAssault: true }), cand({ x: 4, isDrone: true }), cand({ x: 9 })];
    expect(assaultTarget(0, 0, list)).toBe(4);
  });
  it('returns -1 when nothing can be boarded', () => {
    expect(assaultTarget(0, 0, [cand({ isDrone: true })])).toBe(-1);
  });
});

describe('mode', () => {
  const base: ModeInput = { hasTarget: true, finishedAssault: false, isAssault: false, canEscape: true, activeWeapons: 2, currentISP: 100, maxISP: 100, targetRange: 30, range: 20 };
  it('closes in when out of range and engages when in range (the limit counts as in range)', () => {
    expect(chooseMode(base)).toBe('close');
    expect(chooseMode({ ...base, targetRange: 20 })).toBe('engage');
    expect(chooseMode({ ...base, targetRange: 5 })).toBe('engage');
  });
  it('escapes without weapons, or under 70% structure (70% itself is fine)', () => {
    expect(chooseMode({ ...base, activeWeapons: 0 })).toBe('escape');
    expect(chooseMode({ ...base, currentISP: 69 })).toBe('escape');
    expect(chooseMode({ ...base, currentISP: 70, targetRange: 5 })).toBe('engage');
  });
  it('drones never escape', () => {
    expect(chooseMode({ ...base, canEscape: false, activeWeapons: 0, currentISP: 1 })).toBe('close');
  });
  it('assault ships go in to board, even without weapons or when damaged', () => {
    expect(chooseMode({ ...base, isAssault: true, activeWeapons: 0, currentISP: 10 })).toBe('assault');
  });
  it('escapes with no target, and after boarding is finished (the Python code kept the old mode)', () => {
    expect(chooseMode({ ...base, hasTarget: false })).toBe('escape');
    expect(chooseMode({ ...base, isAssault: true, finishedAssault: true })).toBe('escape');
  });
});

describe('turn direction', () => {
  // Target straight north of the ship. Facing 90 (east) means the target is to the left.
  const base: RotateInput = { x: 0, y: 0, facing: 90, outsideBorder: false, mode: 'close', target: { x: 0, y: 10 }, weaponFacing: null };
  it('close and assault turn toward the target, escape turns away', () => {
    expect(rotationDirection(base)).toBe(-1);
    expect(rotationDirection({ ...base, mode: 'assault' })).toBe(-1);
    expect(rotationDirection({ ...base, mode: 'escape' })).toBe(1);
  });
  it('does not turn when already facing the target (also when escaping)', () => {
    expect(rotationDirection({ ...base, facing: 0 })).toBe(0);
    expect(rotationDirection({ ...base, facing: 0, mode: 'escape' })).toBe(0);
  });
  it('engage turns the leading weapon toward the target', () => {
    expect(rotationDirection({ ...base, mode: 'engage', facing: 0, weaponFacing: 90 })).toBe(-1);
    expect(rotationDirection({ ...base, mode: 'engage', facing: 90, weaponFacing: 0 })).toBe(0);
    expect(rotationDirection({ ...base, mode: 'engage', weaponFacing: null })).toBe(0);
  });
  it('turns toward the center outside the battle area, whatever the mode', () => {
    expect(rotationDirection({ ...base, x: 300, y: 0, facing: 0, outsideBorder: true, mode: 'escape' })).toBe(-1);
  });
  it('keeps turning right with no target', () => {
    expect(rotationDirection({ ...base, target: null })).toBe(1);
  });
});

describe('alternate targets', () => {
  it('lists each ship once, in first-seen order', () => {
    const list: number[] = [];
    for (const i of [3, 1, 3, 2, 1]) addAlternateTarget(list, i);
    expect(list).toEqual([3, 1, 2]);
  });
});
