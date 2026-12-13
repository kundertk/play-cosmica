// Seeded random numbers for the battle engine.
//
// This wraps the `pure-rand` library (xoroshiro128+). It is exact integer arithmetic, so every
// JavaScript engine and WebAssembly give the same numbers. The version of `pure-rand` is pinned
// to an exact number in package.json and test/math.test.ts compares real outputs with recorded
// ones: stored battles must replay, so a different stream after an upgrade has to be a conscious
// decision. `Math.random` must never be used in the engine.
import { xoroshiro128plus, xoroshiro128plusFromState } from 'pure-rand/generator/xoroshiro128plus';
import { uniformFloat64 } from 'pure-rand/distribution/uniformFloat64';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import type { JumpableRandomGenerator } from 'pure-rand/types/JumpableRandomGenerator';

/** The whole generator state: four 32 bit integers. Plain data, so it can go into a keyframe. */
export type RngState = readonly number[];

export class Rng {
  private generator: JumpableRandomGenerator;

  /** @param seed an unsigned 32 bit integer (the `seed` of a battle request) */
  constructor(seed: number) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError(`seed must be an unsigned 32 bit integer, got ${seed}`);
    this.generator = xoroshiro128plus(seed | 0);
  }

  static fromState(state: RngState): Rng {
    const rng = new Rng(0);
    rng.setState(state);
    return rng;
  }

  getState(): RngState {
    return this.generator.getState();
  }

  setState(state: RngState): void {
    if (state.length !== 4 || !state.every((word) => Number.isInteger(word) && word >= -0x80000000 && word <= 0xffffffff)) {
      throw new RangeError('random state must be four 32 bit integers');
    }
    this.generator = xoroshiro128plusFromState(state);
  }

  /** A float in [0, 1) with 53 random bits. */
  float(): number {
    return uniformFloat64(this.generator);
  }

  /** A uniform integer from `low` to `high`, both included, without modulo bias. */
  int(low: number, high: number): number {
    if (!Number.isInteger(low) || !Number.isInteger(high) || high < low) throw new RangeError(`bad range ${low}..${high}`);
    return uniformInt(this.generator, low, high);
  }

  /** A roll of a 100 sided die: 1 to 100. */
  d100(): number {
    return uniformInt(this.generator, 1, 100);
  }
}
