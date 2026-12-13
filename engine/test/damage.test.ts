import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { absorb, damageComponents, experienceFor, takeQuadHit } from '../src/damage.js';
import type { Defences, HitComponent } from '../src/damage.js';
import { amsShot, directShot, quadrantHit, spendShot } from '../src/fire.js';
import type { WeaponState } from '../src/weapons.js';

// Reference results from the Python code: scripts/make_damage_vectors.py.
const vectors = JSON.parse(readFileSync(new URL('./vectors/damage.json', import.meta.url), 'utf8'));
const MODS = vectors.armorModifiers;
const close = (a: number, b: number, what: string) => expect(Math.abs(a - b), what).toBeLessThan(1e-9);

const defences = (over: Partial<Defences> = {}): Defences => ({ currentSP: 0, currentAP: 0, typeAP: '', ...over });
const comps = (...hp: number[]): HitComponent[] => hp.map((h, i) => ({ id: String(i + 1), hp: h, maxHp: 100 }));
const scripted = (rolls: number[]) => {
  let i = 0;
  return { d100: () => rolls[i++]!, used: () => i };
};

describe('against the Python results', () => {
  it('hits on a quadrant (3,000 cases: shields, armor, components, structure)', () => {
    for (const v of vectors.hits) {
      const d = defences({ currentSP: v.in.sp, currentAP: v.in.ap, typeAP: v.in.typeAP });
      const c = comps(...(v.in.components as number[]));
      const r = takeQuadHit(d, c, v.in.isp, v.in.amount, v.in.type, MODS);
      const msg = JSON.stringify(v);
      close(d.currentSP, v.out.sp, msg);
      close(d.currentAP, v.out.ap, msg);
      expect(c.map((x) => x.id), msg).toEqual(v.out.components.map((x: [string, number]) => x[0]));
      c.forEach((x, i) => close(x.hp, v.out.components[i][1], msg));
      expect(r.removed, msg).toEqual(v.out.removed);
      expect(r.destroyed, msg).toBe(v.out.destroyed);
      if (!r.destroyed) close(v.in.isp - r.structureDamage, v.out.isp, msg);
      close(r.throughDefences, v.out.experience, msg);
    }
  });
  it('direct and anti-missile shots, with the same rolls', () => {
    const seen = new Set<string>();
    for (const v of vectors.shots) {
      const dice = scripted(v.in.rolls);
      const msg = JSON.stringify(v);
      let result: string;
      if (v.in.ams) result = amsShot(dice, v.in.toHit) ? 'hit' : 'miss';
      else result = directShot(dice, v.in.toHit, v.in.droneDodge, v.in.targetIsDrone, v.in.shooterIsDrone);
      expect(result, msg).toBe(v.out.result);
      expect(dice.used(), msg).toBe(v.out.rolls);
      if (result === 'hit' && !v.in.ams) {
        expect(quadrantHit(v.in.shooter, v.in.target), msg).toBe(v.out.hit[2]);
      }
      seen.add(result);
    }
    expect([...seen].sort()).toEqual(['dodged', 'hit', 'miss']);
  });
  it('what firing uses up', () => {
    const w = { ammoLoaded: true, power: 10, lock: 2 } as WeaponState;
    spendShot(w);
    expect(w).toMatchObject({ ammoLoaded: false, power: 0, lock: 0 });
  });
});

describe('shields and armor', () => {
  it('shields take an energy hit 1 for 1, and the rest goes on', () => {
    const d = defences({ currentSP: 20 });
    expect(absorb(d, 50, 'energy', MODS)).toBe(30);
    expect(d.currentSP).toBe(0);
    const e = defences({ currentSP: 20 });
    expect(absorb(e, 5, 'energy', MODS)).toBe(0);
    expect(e.currentSP).toBe(15);
  });
  it('armor of the matching kind lasts longer: energy armor takes half an energy hit per point', () => {
    const d = defences({ currentAP: 10, typeAP: 'energy' });
    expect(absorb(d, 10, 'energy', { ...MODS, reflectiveArmorModifier: 0.5 })).toBe(0);
    expect(d.currentAP).toBe(5);
    const e = defences({ currentAP: 10, typeAP: 'energy' });
    expect(absorb(e, 30, 'energy', { ...MODS, reflectiveArmorModifier: 0.5 })).toBe(10);
    expect(e.currentAP).toBe(0);
  });
  it('armor of the other kind takes a hit 1 for 1', () => {
    const d = defences({ currentAP: 10, typeAP: 'impact' });
    expect(absorb(d, 15, 'energy', MODS)).toBe(5);
    expect(d.currentAP).toBe(0);
  });
  it('an impact hit that shields can absorb costs them half, and the other half goes on to the armor', () => {
    const d = defences({ currentSP: 100, currentAP: 30, typeAP: '' });
    expect(absorb(d, 40, 'impact', MODS)).toBe(0);
    expect(d.currentSP).toBe(80);
    expect(d.currentAP).toBe(10);
  });
  it('an impact hit bigger than the shields uses them up and goes on at full size', () => {
    const d = defences({ currentSP: 10 });
    expect(absorb(d, 40, 'impact', MODS)).toBe(30);
    expect(d.currentSP).toBe(0);
  });
});

describe('components and structure', () => {
  it('a hit smaller than the first part hurts it and stops', () => {
    const c = comps(50, 50);
    const removed: string[] = [];
    expect(damageComponents(c, 20, removed)).toBe(0);
    expect(c.map((x) => x.hp)).toEqual([30, 50]);
    expect(removed).toEqual([]);
  });
  it('a bigger hit destroys parts in id order, then hurts the next', () => {
    const c = comps(10, 10, 50);
    const removed: string[] = [];
    expect(damageComponents(c, 25, removed)).toBe(0);
    expect(removed).toEqual(['1', '2']);
    expect(c).toEqual([{ id: '3', hp: 45, maxHp: 100 }]);
  });
  it('a part with exactly the damage left is destroyed, with nothing left over', () => {
    const c = comps(10);
    const removed: string[] = [];
    expect(damageComponents(c, 10, removed)).toBe(0);
    expect(removed).toEqual(['1']);
  });
  it('what is left after the last part goes to the structure', () => {
    const r = takeQuadHit(defences(), comps(10), 100, 40, 'energy', MODS);
    expect(r).toMatchObject({ removed: ['1'], componentsHit: true, structureDamage: 30, destroyed: false });
  });
  it('a quadrant with no parts left sends the damage straight to the structure, without recalculating parts', () => {
    const r = takeQuadHit(defences(), [], 100, 40, 'energy', MODS);
    expect(r).toMatchObject({ componentsHit: false, structureDamage: 40, destroyed: false });
  });
  it('a hit equal to the remaining structure destroys the ship', () => {
    expect(takeQuadHit(defences(), [], 40, 40, 'energy', MODS)).toMatchObject({ destroyed: true });
    expect(takeQuadHit(defences(), [], 40, 39, 'energy', MODS)).toMatchObject({ destroyed: false, structureDamage: 39 });
  });
  it('a hit the defences stop touches nothing else', () => {
    const c = comps(10);
    const r = takeQuadHit(defences({ currentSP: 50 }), c, 100, 20, 'energy', MODS);
    expect(r).toMatchObject({ throughDefences: 0, componentsHit: false, structureDamage: 0, destroyed: false });
    expect(c[0]!.hp).toBe(10);
  });
  it('experience is a 25th of the damage that got through', () => {
    expect(experienceFor(50)).toBe(2);
    expect(experienceFor(0)).toBe(0);
  });
});

describe('shots', () => {
  it('a roll at the hit chance hits, one above misses (one roll used)', () => {
    const hit = scripted([60]);
    expect(directShot(hit, 60, 30, false, false)).toBe('hit');
    expect(hit.used()).toBe(1);
    const miss = scripted([61]);
    expect(directShot(miss, 60, 30, false, false)).toBe('miss');
    expect(miss.used()).toBe(1);
  });
  it('a drone target gets a second roll after a hit: at the dodge value it escapes', () => {
    const dodge = scripted([10, 30]);
    expect(directShot(dodge, 60, 30, true, false)).toBe('dodged');
    expect(dodge.used()).toBe(2);
    expect(directShot(scripted([10, 31]), 60, 30, true, false)).toBe('hit');
  });
  it('drones shooting drones, and shots that miss, make no dodge roll', () => {
    const d = scripted([10]);
    expect(directShot(d, 60, 30, true, true)).toBe('hit');
    expect(d.used()).toBe(1);
    const m = scripted([99]);
    expect(directShot(m, 60, 30, true, false)).toBe('miss');
    expect(m.used()).toBe(1);
  });
  it('an anti-missile shot is one roll', () => {
    const d = scripted([60]);
    expect(amsShot(d, 60)).toBe(true);
    expect(amsShot(scripted([61]), 60)).toBe(false);
  });
});
