import { describe, expect, it } from 'vitest';
import { validateRequest, validateResult, validateRules, validateResponse } from '../src/index.js';
import type { BattleRequest } from '../src/index.js';
import { BATTLES, fixture } from './fixtures.js';

describe('schema validation of the Python fixtures', () => {
  it('accepts the rules file', () => {
    expect(validateRules(fixture('rules.json'))).toMatchObject({ ok: true });
  });
  it.each(BATTLES)('accepts the %s request', (name) => {
    expect(validateRequest(fixture(`${name}.request.json`))).toMatchObject({ ok: true });
  });
  it.each(BATTLES)('accepts the %s legacy result', (name) => {
    expect(validateResult(fixture(`${name}.legacy-result.json`))).toMatchObject({ ok: true });
  });
});

describe('schema validation rejects bad data', () => {
  const good = () => fixture<BattleRequest>('even-2v2.request.json');

  it('a missing field', () => {
    const request = good() as unknown as Record<string, unknown>;
    delete request['battle'];
    const outcome = validateRequest(request);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.join()).toContain('battle');
  });
  it('an unknown field (catches drift between the two sides)', () => {
    const request = good();
    (request.battle.ships[Object.keys(request.battle.ships)[0]!] as unknown as Record<string, unknown>)['mass'] = 5;
    expect(validateRequest(request).ok).toBe(false);
  });
  it('a seed outside 32 bits', () => {
    const request = good();
    request.battle.seed = 2 ** 32;
    expect(validateRequest(request).ok).toBe(false);
  });
  it('a wrong protocol number', () => {
    expect(validateRequest({ ...good(), protocol: 2 }).ok).toBe(false);
  });
  it('a bad quadrant name', () => {
    const request = good();
    const design = Object.values(request.battle.empires['1']!.shipDesigns)[0]!;
    (design.quads as Record<string, unknown>)['north'] = { components: [], weapons: [] };
    expect(validateRequest(request).ok).toBe(false);
  });
});

describe('response envelope', () => {
  it('accepts success and error shapes', () => {
    expect(validateResponse({ ok: true, result: {}, stats: { elapsedMs: 1, ticks: 0 } }).ok).toBe(true);
    expect(validateResponse({ ok: false, error: { code: 'badRequest', message: 'x' } }).ok).toBe(true);
  });
  it('rejects an unknown error code', () => {
    expect(validateResponse({ ok: false, error: { code: 'oops', message: 'x' } }).ok).toBe(false);
  });
});
