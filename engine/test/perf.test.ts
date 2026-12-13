import { describe, expect, it } from 'vitest';
import { Battle } from '../src/index.js';
import { makeRequest, makeRules } from './builders.js';
import type { ShipSpec } from './builders.js';

// Speed check. The target is 20,000 ticks per second with 100 ships; the floor asserted here is far below that, so a slow
// machine does not fail the test, but a change that makes the engine ten times slower does. The real numbers are printed.
const SHIP = { fore: { components: ['1', '2', '3', '4', '5', '6'], weapons: ['6', '1'] }, aft: { components: ['4', '5'], weapons: ['2'] } };
const MISSILES = { fore: { components: ['1', '2', '3', '65', '65', '65', '65'], weapons: ['4'] } };

function fleet(perSide: number): ShipSpec[] {
  const specs: ShipSpec[] = [];
  for (let i = 0; i < perSide; i++) {
    const row = (i % 10) * 12 - 54;
    const col = Math.floor(i / 10) * 8;
    specs.push({ id: String(i * 2 + 1), empire: '1', parts: i % 4 === 0 ? MISSILES : SHIP, x: -80 - col, y: row, facing: 90 });
    specs.push({ id: String(i * 2 + 2), empire: '2', parts: i % 4 === 1 ? MISSILES : SHIP, x: 80 + col, y: row, facing: 270 });
  }
  return specs;
}

function ticksPerSecond(ships: number, ticks: number): { rate: number; ran: number } {
  const battle = new Battle(makeRequest(fleet(ships / 2), { seed: 9, maxTicks: 40000 }), makeRules());
  const started = performance.now();
  let ran = 0;
  while (ran < ticks && battle.step()) ran++;
  return { rate: ran / ((performance.now() - started) / 1000), ran };
}

describe('speed', () => {
  it.each([6, 24, 100])('%i ships', { timeout: 120000 }, (ships) => {
    const { rate, ran } = ticksPerSecond(ships, 3000);
    console.log(`${ships} ships: ${Math.round(rate)} ticks/s over ${ran} ticks`);
    expect(ran).toBeGreaterThan(100);
    expect(rate).toBeGreaterThan(ships === 100 ? 300 : 1000);
  });
});
