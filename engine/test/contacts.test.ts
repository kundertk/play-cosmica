import { describe, expect, it } from 'vitest';
import { collideMask, findContacts, findContactsAllPairs } from '../src/collide.js';
import type { ContactHandlers, ContactShip } from '../src/collide.js';
import { SpatialGrid } from '../src/grid.js';
import { Rng } from '../src/math/index.js';

const ALT = 4;

function ship(over: Partial<ContactShip>): ContactShip {
  return { alive: true, x: 0, y: 0, radius: 0.5, collideMask: 0b01, isAssault: false, underAssault: false, ...over };
}

function record(): ContactHandlers & { calls: string[] } {
  const calls: string[] = [];
  return { calls, retarget: (a, b) => calls.push(`r${a}-${b}`), touch: (a, b) => calls.push(`t${a}-${b}`) };
}

function contacts(ships: ContactShip[], useGrid: boolean): string[] {
  const h = record();
  if (useGrid) findContacts(ships, new SpatialGrid(8), ALT, Math.max(...ships.map((s) => s.radius)), h);
  else findContactsAllPairs(ships, ALT, h);
  return h.calls;
}

describe('SpatialGrid', () => {
  it('finds points within a box, in ascending index order', () => {
    const grid = new SpatialGrid(10);
    grid.rebuild([0, 5, -3, 40, 6], [0, 5, 2, 40, -6]);
    expect(grid.query(0, 0, 6)).toEqual([0, 1, 2, 4]);
    expect(grid.query(0, 0, 5.99)).toEqual([0, 1, 2]);
    expect(grid.query(40, 40, 1)).toEqual([3]);
    expect(grid.query(100, 100, 5)).toEqual([]);
  });
  it('counts a point exactly on the edge of the box', () => {
    const grid = new SpatialGrid(10);
    grid.rebuild([10], [0]);
    expect(grid.query(0, 0, 10)).toEqual([0]);
  });
  it('works with negative and far away positions', () => {
    const grid = new SpatialGrid(7);
    grid.rebuild([-1000, -0.5, 0.5, 5000], [-1000, -0.5, 0.5, -5000]);
    expect(grid.query(0, 0, 1)).toEqual([1, 2]);
    expect(grid.query(-1000, -1000, 1)).toEqual([0]);
    expect(grid.query(5000, -5000, 1)).toEqual([3]);
  });
  it('leaves out objects it is told to', () => {
    const grid = new SpatialGrid(10);
    grid.rebuild([0, 1, 2], [0, 1, 2], (i) => i !== 1);
    expect(grid.query(0, 0, 5)).toEqual([0, 2]);
  });
  it('refuses a cell size that is not positive', () => {
    expect(() => new SpatialGrid(0)).toThrow(RangeError);
  });
});

describe('collideMask', () => {
  it('has a bit for every empire that has a ship this ship is not set to attack, its own included', () => {
    // ships 0,1: empire 1; 2: empire 2; 3: empire 0 (neutral). Ship 0 attacks ship 2 only.
    const empires = [1, 1, 2, 0];
    expect(collideMask(new Set([2]), empires)).toBe((1 << 1) | (1 << 0));
    expect(collideMask(new Set([0, 1, 3]), empires)).toBe(1 << 2);
    expect(collideMask(new Set(), empires)).toBe((1 << 0) | (1 << 1) | (1 << 2));
  });
});

describe('contacts between ships', () => {
  const enemy = (x: number, y: number, over: Partial<ContactShip> = {}) => ship({ x, y, collideMask: 0b10, ...over });

  it('an enemy within 4 + its radius is noticed', () => {
    const ships = [ship({}), enemy(4.5, 0)];
    expect(contacts(ships, true)).toEqual(['r0-1', 'r1-0']);
  });
  it('an enemy farther away is not', () => {
    expect(contacts([ship({}), enemy(4.6, 0)], true)).toEqual([]);
  });
  it('friends are never noticed', () => {
    expect(contacts([ship({}), ship({ x: 1 })], true)).toEqual([]);
  });
  it('a dead enemy is not noticed and a dead ship notices nothing', () => {
    expect(contacts([ship({}), enemy(1, 0, { alive: false })], true)).toEqual([]);
    expect(contacts([ship({ alive: false }), enemy(1, 0)], true)).toEqual([]);
  });
  it('hulls touching with an assault ship involved start boarding', () => {
    const calls = contacts([ship({ isAssault: true }), enemy(0.9, 0)], true);
    expect(calls).toEqual(['r0-1', 't0-1', 'r1-0', 't1-0']);
  });
  it('without an assault ship, touching hulls only count as noticing', () => {
    expect(contacts([ship({}), enemy(0.9, 0)], true)).toEqual(['r0-1', 'r1-0']);
  });
  it('hulls not touching do not start boarding', () => {
    expect(contacts([ship({ isAssault: true }), enemy(3, 0)], true)).toEqual(['r0-1', 'r1-0']);
  });
  it('a ship already being boarded does not start another boarding', () => {
    expect(contacts([ship({ isAssault: true, underAssault: true }), enemy(0.9, 0)], true)).toEqual(['r0-1', 'r1-0']);
  });
  it('a boarding that starts early in the pass stops later pairs from starting one', () => {
    const ships = [ship({ isAssault: true }), enemy(0.9, 0), enemy(0.9, 0.2)];
    const calls: string[] = [];
    const handlers: ContactHandlers = {
      retarget: (a, b) => calls.push(`r${a}-${b}`),
      touch: (a, b) => { calls.push(`t${a}-${b}`); ships[a]!.underAssault = true; ships[b]!.underAssault = true; },
    };
    findContacts(ships, new SpatialGrid(8), ALT, 0.5, handlers);
    expect(calls.filter((c) => c.startsWith('t'))).toEqual(['t0-1']);
  });
});

describe('the grid gives exactly the contacts of the all-pairs loop', () => {
  function scene(seed: number, count: number, spread: number): ContactShip[] {
    const rng = new Rng(seed);
    return Array.from({ length: count }, () => {
      const empire = rng.int(0, 3);
      return ship({
        x: (rng.float() - 0.5) * spread, y: (rng.float() - 0.5) * spread, radius: [0.35, 0.5, 1][rng.int(0, 2)]!,
        collideMask: 1 << empire, alive: rng.int(1, 10) > 1, isAssault: rng.int(1, 5) === 1,
      });
    });
  }

  it.each([[1, 40, 60], [2, 100, 120], [3, 100, 30], [4, 250, 400], [5, 12, 5]])('seed %i: %i ships over %i units', (seed, count, spread) => {
    const ships = scene(seed, count, spread);
    const maxRadius = Math.max(...ships.map((s) => s.radius));
    const viaGrid: string[] = [];
    const viaLoop: string[] = [];
    const handlersFor = (into: string[], list: ContactShip[]): ContactHandlers => ({
      retarget: (a, b) => into.push(`r${a}-${b}`),
      touch: (a, b) => { into.push(`t${a}-${b}`); list[a]!.underAssault = true; list[b]!.underAssault = true; },
    });
    const copy = ships.map((s) => ({ ...s }));
    findContacts(ships, new SpatialGrid(8), ALT, maxRadius, handlersFor(viaGrid, ships));
    findContactsAllPairs(copy, ALT, handlersFor(viaLoop, copy));
    expect(viaGrid).toEqual(viaLoop);
    expect(viaLoop.length).toBeGreaterThan(0);
  });

  it('is much faster than the loop for a big battle', () => {
    const ships = scene(9, 400, 800);
    const maxRadius = 1;
    const grid = new SpatialGrid(8);
    const noop: ContactHandlers = { retarget: () => undefined, touch: () => undefined };
    const time = (fn: () => void) => { const t = performance.now(); for (let i = 0; i < 20; i++) fn(); return performance.now() - t; };
    const gridMs = time(() => findContacts(ships, grid, ALT, maxRadius, noop));
    const loopMs = time(() => findContactsAllPairs(ships, ALT, noop));
    expect(gridMs).toBeLessThan(loopMs);
  });
});
