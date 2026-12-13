import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Rng, atan2, cos, cosDeg, sin, sinDeg, toDegrees, toRadians, PI, HALF_PI } from '../src/math/index.js';

const vectorsDir = join(fileURLToPath(new URL('.', import.meta.url)), 'vectors');

/** The 64 bits of a double as 16 hex characters, to compare results bit for bit. */
function bits(x: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
}

/** Distance in units in the last place between two finite doubles. */
function ulps(a: number, b: number): number {
  if (a === b) return 0;
  const order = (x: number) => {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, x);
    const raw = view.getBigInt64(0);
    return raw < 0n ? -(raw & 0x7fffffffffffffffn) : raw; // make the integer order follow the float order
  };
  const d = order(a) - order(b);
  return Number(d < 0n ? -d : d);
}

// ------------------------------------------------------------------ random numbers

describe('Rng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = new Rng(12345);
    const b = new Rng(12345);
    for (let i = 0; i < 100; i++) expect(a.d100()).toBe(b.d100());
  });

  it('gives different sequences for different seeds', () => {
    const a = Array.from({ length: 20 }, ((r) => () => r.d100())(new Rng(1)));
    const b = Array.from({ length: 20 }, ((r) => () => r.d100())(new Rng(2)));
    expect(a).not.toEqual(b);
  });

  it('works with the smallest and largest seed', () => {
    expect(new Rng(0).d100()).toBeGreaterThanOrEqual(1);
    expect(new Rng(4294967295).d100()).toBeLessThanOrEqual(100);
  });

  it.each([-1, 4294967296, 1.5, NaN])('refuses the seed %s', (seed) => {
    expect(() => new Rng(seed)).toThrow(RangeError);
  });

  it('can save its state and carry on from it, also through JSON', () => {
    const rng = new Rng(99);
    for (let i = 0; i < 50; i++) rng.d100();
    const saved = JSON.parse(JSON.stringify(rng.getState())) as number[];
    const expected = Array.from({ length: 30 }, () => rng.d100());
    const restored = Rng.fromState(saved);
    expect(Array.from({ length: 30 }, () => restored.d100())).toEqual(expected);
  });

  it('keeps an independent state per generator', () => {
    const a = new Rng(5);
    const b = new Rng(5);
    a.d100();
    a.d100();
    expect(b.d100()).toBe(new Rng(5).d100());
  });

  it('refuses a damaged state', () => {
    expect(() => Rng.fromState([1, 2, 3])).toThrow(RangeError);
    expect(() => Rng.fromState([1, 2, 3, 1.5])).toThrow(RangeError);
  });

  it('rolls 1 to 100 inclusive, evenly', () => {
    const rng = new Rng(2024);
    const counts = new Array<number>(101).fill(0);
    const rolls = 200000;
    for (let i = 0; i < rolls; i++) counts[rng.d100()]!++;
    expect(counts[0]).toBe(0);
    for (let face = 1; face <= 100; face++) {
      expect(counts[face]!).toBeGreaterThan(rolls / 100 * 0.9);
      expect(counts[face]!).toBeLessThan(rolls / 100 * 1.1);
    }
  });

  it('int() includes both ends and handles a single value', () => {
    const rng = new Rng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(rng.int(-2, 2));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
    expect(rng.int(9, 9)).toBe(9);
  });

  it('int() refuses a bad range', () => {
    expect(() => new Rng(1).int(5, 4)).toThrow(RangeError);
    expect(() => new Rng(1).int(0.5, 3)).toThrow(RangeError);
  });

  it('float() is in [0, 1)', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 10000; i++) {
      const x = rng.float();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

// ------------------------------------------------------------------ trigonometry

describe('trigonometry', () => {
  // inputs come from our own generator, so the test is the same every run
  const rng = new Rng(777);
  const angles = [...Array.from({ length: 2000 }, () => (rng.float() - 0.5) * 2000), ...Array.from({ length: 200 }, () => (rng.float() - 0.5) * 8)];

  it('sin and cos agree with Math.sin and Math.cos to within 2 ulps', () => {
    let worst = 0;
    for (const x of angles) {
      // near a zero crossing the result is tiny, and only the absolute error is meaningful
      if (Math.abs(Math.sin(x)) > 1e-3) worst = Math.max(worst, ulps(sin(x), Math.sin(x)));
      if (Math.abs(Math.cos(x)) > 1e-3) worst = Math.max(worst, ulps(cos(x), Math.cos(x)));
      expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-15);
      expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-15);
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it('atan2 agrees with Math.atan2 to within 2 ulps in every quadrant', () => {
    let worst = 0;
    for (let i = 0; i < 3000; i++) {
      const y = (rng.float() - 0.5) * 200;
      const x = (rng.float() - 0.5) * 200;
      worst = Math.max(worst, ulps(atan2(y, x), Math.atan2(y, x)));
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it('sinDeg and cosDeg agree with the radian versions', () => {
    for (let deg = -720; deg <= 720; deg += 7.5) {
      expect(Math.abs(sinDeg(deg) - Math.sin(deg * (Math.PI / 180)))).toBeLessThan(1e-14);
      expect(Math.abs(cosDeg(deg) - Math.cos(deg * (Math.PI / 180)))).toBeLessThan(1e-14);
    }
  });

  it('is exact at multiples of 90 degrees, and never returns -0', () => {
    const expected: Record<number, [number, number]> = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0], 360: [0, 1], [-90]: [-1, 0], [-180]: [0, -1], 450: [1, 0] };
    for (const [deg, [s, c]] of Object.entries(expected)) {
      expect(Object.is(sinDeg(Number(deg)), s)).toBe(true);
      expect(Object.is(cosDeg(Number(deg)), c)).toBe(true);
    }
  });

  it('sin(-x) = -sin(x) and cos(-x) = cos(x) exactly', () => {
    for (const x of angles.slice(0, 200)) {
      expect(sin(-x)).toBe(-sin(x) + 0);
      expect(cos(-x)).toBe(cos(x));
    }
  });

  it('sin squared plus cos squared is 1', () => {
    for (const deg of [1, 17, 45, 89, 123.456, 300]) {
      expect(sinDeg(deg) ** 2 + cosDeg(deg) ** 2).toBeCloseTo(1, 14);
    }
  });

  it('atan2 gives the compass directions exactly where it can', () => {
    expect(atan2(0, 0)).toBe(0);
    expect(atan2(1, 0)).toBe(HALF_PI);
    expect(atan2(-1, 0)).toBe(-HALF_PI);
    expect(atan2(0, 1)).toBe(0);
    expect(atan2(0, -1)).toBe(PI);
    expect(Object.is(atan2(-0, 1), 0)).toBe(true);
  });

  it('refuses NaN and infinity instead of passing them on', () => {
    expect(() => sin(NaN)).toThrow(RangeError);
    expect(() => cos(Infinity)).toThrow(RangeError);
    expect(() => sinDeg(NaN)).toThrow(RangeError);
    expect(() => sinDeg(1e12)).toThrow(RangeError);
    expect(() => atan2(NaN, 1)).toThrow(RangeError);
  });

  it('converts between degrees and radians', () => {
    expect(toRadians(180)).toBe(PI);
    expect(toDegrees(PI)).toBe(180);
    expect(toDegrees(toRadians(37.5))).toBeCloseTo(37.5, 12);
  });
});

// ------------------------------------------------------------------ recorded results

/**
 * Results recorded once (in test/vectors/golden.json) and compared bit for bit. If a library
 * upgrade, another Node version or a browser changes a single bit, this fails. That is the point:
 * a stored battle must replay identically. Regenerate on purpose with `UPDATE_GOLDEN=1 npm test`.
 */
describe('recorded results (the same on every engine and version)', () => {
  function compute() {
    const dice = new Rng(2024);
    const floats = new Rng(31337);
    const angleSource = new Rng(55);
    const angles = Array.from({ length: 200 }, () => (angleSource.float() - 0.5) * 2000);
    const points = Array.from({ length: 200 }, () => [(angleSource.float() - 0.5) * 100, (angleSource.float() - 0.5) * 100] as const);
    const afterState = new Rng(1);
    for (let i = 0; i < 1000; i++) afterState.d100();
    return {
      d100: Array.from({ length: 50 }, () => dice.d100()),
      float: Array.from({ length: 10 }, () => bits(floats.float())),
      intWide: Array.from({ length: 10 }, () => new Rng(9).int(-1000000, 3000000000)),
      stateAfterSeed1: [...new Rng(1).getState()],
      stateAfter1000Rolls: [...afterState.getState()],
      sin: angles.map((x) => bits(sin(x))),
      cos: angles.map((x) => bits(cos(x))),
      sinDeg: angles.map((x) => bits(sinDeg(x))),
      cosDeg: angles.map((x) => bits(cosDeg(x))),
      atan2: points.map(([x, y]) => bits(atan2(y, x))),
    };
  }

  const file = join(vectorsDir, 'golden.json');

  it('match the recording', () => {
    const now = compute();
    if (process.env['UPDATE_GOLDEN']) {
      writeFileSync(file, JSON.stringify(now, null, 1) + '\n');
      return;
    }
    expect(now).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  });
});

// ------------------------------------------------------------------ the rule itself

describe('the engine source follows the determinism rules', () => {
  it('does not call math functions or sources of randomness whose results differ between engines', () => {
    const srcDir = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== 'generated') walk(path);
        } else if (name.endsWith('.ts')) files.push(path);
      }
    };
    walk(srcDir);
    expect(files.length).toBeGreaterThan(5);
    const forbidden = /Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log2|log10|log1p|pow|cbrt|hypot|random)\b|\*\*|Date\.now|new Date|performance\.now/;
    const offenders = files.filter((f) => forbidden.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
    expect(offenders).toEqual([]);
  });
});
