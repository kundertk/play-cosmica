import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, simulate } from '../src/index.js';
import type { BattleRequest, Rules } from '../src/index.js';
import { BATTLES, fixture } from './fixtures.js';
import { makeRequest, makeRules } from './builders.js';
import type { ShipSpec } from './builders.js';

// Guard for ENGINE_VERSION: stored battles and recordings say which engine made them, so any change that makes the same request
// give a different battle must come with a new number. This test fights some sample battles and compares their final state hashes
// with the stored ones. When it fails because you changed a rule on purpose: raise ENGINE_VERSION in src/version.ts, then run
//   scripts/node run env UPDATE_GOLDEN=1 npx vitest run --root engine test/engine-version.test.ts
// (the update refuses to change the hashes while the version is still the old one).

const file = join(fileURLToPath(new URL('.', import.meta.url)), 'vectors', 'engine-results.json');

const SHIP = { fore: { components: ['1', '2', '3', '4', '5', '6'], weapons: ['6', '1'] }, aft: { components: ['4', '5'], weapons: ['2'] } };
const MISSILES = { fore: { components: ['1', '2', '3', '65', '65', '65', '65'], weapons: ['4'] } };

function fleet(seed: number): BattleRequest {
  const specs: ShipSpec[] = [];
  for (let i = 0; i < 6; i++) {
    specs.push({ id: String(i * 2 + 1), empire: '1', parts: i % 3 === 0 ? MISSILES : SHIP, x: -60 - i * 3, y: i * 10 - 25, facing: 90 });
    specs.push({ id: String(i * 2 + 2), empire: '2', parts: i % 3 === 1 ? MISSILES : SHIP, x: 60 + i * 3, y: i * 10 - 25, facing: 270 });
  }
  return makeRequest(specs, { seed, maxTicks: 8000 });
}

function results(): Record<string, { ticks: number; finalHash: string }> {
  const out: Record<string, { ticks: number; finalHash: string }> = {};
  for (const name of BATTLES) {
    const r = simulate(fixture<BattleRequest>(`${name}.request.json`), fixture<Rules>('rules.json'));
    out[name] = { ticks: r.ticks, finalHash: r.finalHash };
  }
  for (const seed of [1, 2, 3]) {
    const r = simulate(fleet(seed), makeRules());
    out[`fleet-${seed}`] = { ticks: r.ticks, finalHash: r.finalHash };
  }
  return out;
}

describe('engine version', () => {
  it('sample battles still end the same, or ENGINE_VERSION was raised', () => {
    const now = results();
    if (process.env['UPDATE_GOLDEN']) {
      if (existsSync(file)) {
        const old = JSON.parse(readFileSync(file, 'utf8')) as { engineVersion: number; results: unknown };
        if (old.engineVersion === ENGINE_VERSION && JSON.stringify(old.results) !== JSON.stringify(now)) {
          throw new Error('the sample battles changed but ENGINE_VERSION did not: raise it in src/version.ts first');
        }
      }
      writeFileSync(file, JSON.stringify({ engineVersion: ENGINE_VERSION, results: now }, null, 1) + '\n');
      return;
    }
    const golden = JSON.parse(readFileSync(file, 'utf8')) as { engineVersion: number; results: unknown };
    expect(golden.engineVersion, 'ENGINE_VERSION was raised: regenerate engine-results.json (see the top of this file)').toBe(ENGINE_VERSION);
    expect(now, 'the same requests give different battles: raise ENGINE_VERSION and regenerate engine-results.json').toEqual(golden.results);
  });
});
