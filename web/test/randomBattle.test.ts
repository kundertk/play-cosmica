import { Battle, checkReferences, validateRequest, validateRules } from '@cosmica/engine';
import { expect, it } from 'vitest';
import rulesData from '../../schema/fixtures/rules.json';
import { MAX_PLAYERS, MAX_SIMULATOR_SHIPS, maxShipsPerPlayer, randomBattle } from '../src/features/battles/randomBattle';

it('allies target only ships on opposing teams', () => {
  const parsed = validateRules(rulesData);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const rules = parsed.value;
  const request = randomBattle(rules, 4, 2, 42, { teams: [1, 2, 1, 2] });
  const ships = Object.values(request.battle.ships);
  for (const ship of ships) {
    const allies = new Set([1, 3].includes(Number(ship.empireId)) ? ['1', '3'] : ['2', '4']);
    expect(ship.targets).toHaveLength(4);
    expect(ship.targets.every((id) => !allies.has(request.battle.ships[id]!.empireId))).toBe(true);
  }
  expect(() => randomBattle(rules, 2, 1, 42, { teams: [1, 1] })).toThrow(/opposing teams/);
});

it('generates repeatable, correctly sized opposing fleets from a seed', () => {
  const parsed = validateRules(rulesData);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const rules = parsed.value;
  const limit = maxShipsPerPlayer(MAX_PLAYERS);
  const request = randomBattle(rules, MAX_PLAYERS, limit, 107);
  expect(randomBattle(rules, MAX_PLAYERS, limit, 107)).toEqual(request);
  expect(randomBattle(rules, MAX_PLAYERS, limit, 108).battle.empires).not.toEqual(request.battle.empires);
  expect(validateRequest(request).ok).toBe(true);
  expect(checkReferences(request, rules)).toEqual([]);
  const ships = Object.values(request.battle.ships);
  expect(ships).toHaveLength(MAX_SIMULATOR_SHIPS);
  expect(Object.keys(randomBattle(rules, 2, 64, 107).battle.ships)).toHaveLength(MAX_SIMULATOR_SHIPS);
  expect(() => randomBattle(rules, 2, 65, 107)).toThrow(RangeError);
  for (const empire of Object.values(request.battle.empires)) {
    const fleet = ships.filter((ship) => ship.empireId === empire.id);
    const enemies = ships.filter((ship) => ship.empireId !== empire.id).map((ship) => ship.id);
    expect(fleet).toHaveLength(limit);
    for (const ship of fleet) expect(ship.targets).toEqual(enemies);
  }
});

it('runs a repeatable aft-gun comparison with radar and swapped starting sides', () => {
  const parsed = validateRules(rulesData);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const rules = parsed.value;
  const options = { stockDesignId: 'stock:SCT', testMount: 'aft', fitRadar: true, identicalFleets: true } as const;
  const baseline = randomBattle(rules, 2, 1, 42, options);
  const tuned = randomBattle(rules, 2, 1, 42, {
    ...options, pilots: [{ profile: 'hold-range', rangeLow: .75, rangeHigh: .85, evasion: 'threatened', radarWarning: true }], opportunisticTargeting: [true, false],
  });
  expect(validateRequest(tuned).ok).toBe(true);
  expect(checkReferences(tuned, rules)).toEqual([]);
  const first = tuned.battle.empires['1']!;
  expect(first.opportunisticTargeting).toBe(true);
  expect(tuned.battle.empires['2']!.opportunisticTargeting).toBeUndefined();
  expect(first.shipDesigns['stock:SCT']?.quads.fore?.weapons[0]?.facing).toBe(180);
  expect(first.shipDesigns).toEqual(tuned.battle.empires['2']!.shipDesigns);
  const swapped = randomBattle(rules, 2, 1, 42, { ...options, swapStartingSides: true });
  expect(swapped.battle.ships['1']?.x).toEqual(baseline.battle.ships['2']?.x);
  const classic = new Battle(baseline, rules);
  const experimental = new Battle(tuned, rules);
  expect(experimental.state.ships[0]!.pilotRadar).toBeGreaterThan(0);
  for (let tick = 0; tick < 2500; tick++) {
    classic.step();
    experimental.step();
  }
  const saved = experimental.saveState();
  expect(experimental.state.ships[0]?.x).not.toEqual(classic.state.ships[0]?.x);
  const restored = new Battle(tuned, rules, saved);
  for (let tick = 0; tick < 40; tick++) {
    experimental.step();
    restored.step();
  }
  expect(restored.hash()).toBe(experimental.hash());
});

it('fits test guns, torpedoes, missiles and launchers with the supplies they need', () => {
  const parsed = validateRules(rulesData);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const rules = parsed.value;
  for (const weaponId of ['9', '30', '13', '34', '43']) {
    const request = randomBattle(rules, 2, 1, 42, { stockDesignId: 'stock:DST', testMount: 'aft', weaponId });
    expect(checkReferences(request, rules)).toEqual([]);
    const battle = new Battle(request, rules);
    const [weapon] = battle.state.ships[0]!.weapons;
    expect(weapon).toMatchObject({ type: weaponId, facing: 180, operational: true });
    const data = rules.weapons[weaponId]!;
    if (data.ammo || data.missile) expect(weapon?.ammoLoaded).toBe(true);
    if (weaponId === '43') expect(weapon?.droneDesignId).toBe('stock:LND');
  }
  expect(() => randomBattle(rules, 2, 1, 42, { stockDesignId: 'stock:SCT', weaponId: '42' })).toThrow(/do not fit/);
  const random = randomBattle(rules, 2, 12, 42, { weaponId: '42' });
  expect(checkReferences(random, rules)).toEqual([]);
  expect(Object.values(random.battle.empires).flatMap((empire) => Object.keys(empire.shipDesigns))).not.toContain('stock:SCT');
});

it('applies separate weapon and facing overrides to identical hulls', () => {
  const parsed = validateRules(rulesData);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const request = randomBattle(parsed.value, 2, 2, 42, {
    stockDesignId: 'stock:DST', identicalFleets: true,
    playerLoadouts: [{ weaponId: '34', testMount: 'aft' }, { weaponId: '9', testMount: 'fore' }],
  });
  expect(checkReferences(request, parsed.value)).toEqual([]);
  const battle = new Battle(request, parsed.value);
  expect(battle.state.ships[0]!.weapons[0]).toMatchObject({ type: '34', facing: 180 });
  expect(battle.state.ships[2]!.weapons[0]).toMatchObject({ type: '9', facing: 0 });
});

it('gives identical ships reproducible individual pilot traits without consuming combat dice', () => {
  const parsed = validateRules(rulesData);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const rules = parsed.value;
  const stockDesignId = 'stock:DST';
  const classic = new Battle(randomBattle(rules, 2, 4, 42, { stockDesignId }), rules);
  const variedRequest = randomBattle(rules, 2, 4, 42, { stockDesignId, pilotVariation: 0.4 });
  expect(validateRequest(variedRequest).ok).toBe(true);
  const varied = new Battle(variedRequest, rules);
  const repeat = new Battle(variedRequest, rules);

  expect(classic.state.ships[0]?.pilotTraits).toBeUndefined();
  expect(varied.state.rng).toEqual(classic.state.rng);
  const [first, second] = varied.state.ships;
  expect(first?.designId).toBe(second?.designId);
  expect(first?.pilotTraits).toBeDefined();
  expect(first?.pilotTraits).not.toEqual(second?.pilotTraits);

  for (let i = 0; i < 300; i++) {
    varied.step();
    repeat.step();
  }
  expect(repeat.hash()).toBe(varied.hash());
  const restored = new Battle(variedRequest, rules, varied.saveState());
  varied.step();
  restored.step();
  expect(restored.hash()).toBe(varied.hash());
});
