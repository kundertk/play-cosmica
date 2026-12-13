import { describe, expect, it } from 'vitest';
import { EngineError, checkReferences, simulate, validateResult } from '../src/index.js';
import type { BattleRequest, Rules } from '../src/index.js';
import { BATTLES, fixture } from './fixtures.js';

const rules = () => fixture<Rules>('rules.json');
const request = (name: string) => fixture<BattleRequest>(`${name}.request.json`);

describe('references in the Python fixtures all resolve', () => {
  it.each(BATTLES)('%s', (name) => {
    expect(checkReferences(request(name), rules())).toEqual([]);
  });
});

describe('checkReferences finds broken ids', () => {
  it('an unknown captain', () => {
    const r = request('even-2v2');
    const ship = Object.values(r.battle.ships)[0]!;
    ship.captainId = '9999';
    expect(checkReferences(r, rules())).toContain(`ship ${ship.id}: unknown captain 9999`);
  });
  it('an unknown target', () => {
    const r = request('even-2v2');
    const ship = Object.values(r.battle.ships)[0]!;
    ship.targets = ['9999'];
    expect(checkReferences(r, rules()).join()).toContain('unknown target 9999');
  });
  it('an unknown component type', () => {
    const r = request('even-2v2');
    const design = Object.values(r.battle.empires['1']!.shipDesigns)[0]!;
    design.quads.fore!.components[0]!.type = 'nope';
    expect(checkReferences(r, rules()).join()).toContain('unknown component nope');
  });
  it('an unknown hull', () => {
    const r = request('even-2v2');
    Object.values(r.battle.empires['1']!.shipDesigns)[0]!.hullId = '999';
    expect(checkReferences(r, rules()).join()).toContain('unknown hull 999');
  });
  it('a missing component that is not in the design', () => {
    const r = request('even-2v2');
    const ship = Object.values(r.battle.ships)[0]!;
    ship.missingComponents = { fore: ['9999'] };
    expect(checkReferences(r, rules()).join()).toContain('missing component 9999 is not in the design');
  });
});

describe('simulate (skeleton)', () => {
  it.each(BATTLES)('returns a schema-valid result for %s', (name) => {
    const result = simulate(request(name), rules());
    expect(validateResult(result)).toMatchObject({ ok: true });
  });
  it.each(BATTLES)('reports every ship and captain of %s', (name) => {
    const r = request(name);
    const result = simulate(r, rules());
    expect(Object.keys(result.ships).sort()).toEqual(Object.keys(r.battle.ships).sort());
    expect(Object.keys(result.captains).sort()).toEqual(Object.keys(r.battle.captains).sort());
    expect(result.battleId).toBe(r.battle.id);
  });
  it('refuses a request for other rules', () => {
    const r = request('even-2v2');
    r.rulesVersion = 'other';
    expect(() => simulate(r, rules())).toThrowError(expect.objectContaining({ code: 'unknownRules' }) as unknown as Error);
  });
  it('refuses an unsupported protocol', () => {
    const r = { ...request('even-2v2'), protocol: 2 } as unknown as BattleRequest;
    expect(() => simulate(r, rules())).toThrow(EngineError);
  });
  it('refuses a request with broken references', () => {
    const r = request('even-2v2');
    Object.values(r.battle.ships)[0]!.captainId = '9999';
    expect(() => simulate(r, rules())).toThrowError(expect.objectContaining({ code: 'badRequest' }) as unknown as Error);
  });
});
