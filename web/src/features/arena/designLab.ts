import { math, PROTOCOL, QUADRANTS } from '@cosmica/engine';
import type { BattleRequest, Design, Rules } from '@cosmica/engine';
import type { DesignIn } from '@/api/client';
import { allowedComponent, allowedWeapon, componentGroup } from './catalog';
import type { ComponentInfo, HullInfo, Lookup, WeaponInfo } from './catalog';

export type LabRole = 'scout' | 'combat';
export type LabWeapon = 'impact' | 'energy';
export type MountStrategy = 'forward' | 'broadside' | 'rear';
export interface LabSettings { age: number; role: LabRole; weapon: LabWeapon; seed: number; hullId?: string }
const facing: Record<string, number> = { fore: 0, star: 90, aft: 180, port: 270 };

/** Generate a legal candidate from catalog entries, without using stock layouts. */
export function generateDesign(lookup: Lookup, settings: LabSettings, index: number, strategy: MountStrategy = 'forward'): DesignIn {
  const rng = new math.Rng((settings.seed + index * 7919) >>> 0);
  const permitted = (item: Record<string, any>) => Number(item.tech_age ?? 99) <= settings.age; // eslint-disable-line @typescript-eslint/no-explicit-any
  const hulls = (lookup.catalog.ship_hulls as HullInfo[]).filter((hull) => permitted(hull) && (settings.hullId ? hull.id === settings.hullId : hull.function === 'warship'));
  hulls.sort((a, b) => Number(a.slots) - Number(b.slots));
  const pool = settings.hullId ? hulls : settings.role === 'scout' ? hulls.slice(0, 3) : hulls.slice(0, Math.min(12, hulls.length));
  if (!pool.length) throw new Error('No warship hulls are available at this technology age.');
  const hull = pool[rng.int(0, pool.length - 1)]!;
  const parts = (lookup.catalog.components as ComponentInfo[]).filter((part) => permitted(part) && allowedComponent(lookup, String(hull.function), hull.id, part));
  const choose = (predicate: (part: ComponentInfo) => boolean) => {
    const options = parts.filter(predicate);
    if (!options.length) throw new Error('The selected technology does not include a required ship component.');
    return options[rng.int(0, options.length - 1)]!;
  };
  const engines = choose((part) => ['SSE', 'PSE', 'USE', 'CSE'].includes(part.abr));
  const thrusters = choose((part) => ['SRT', 'PRT', 'URT', 'CRT'].includes(part.abr));
  const power = choose((part) => ['SPP', 'PPP', 'UPP'].includes(part.abr));
  const weapons = (lookup.catalog.weapons as WeaponInfo[]).filter((weapon) => permitted(weapon) && allowedWeapon(lookup, String(hull.function), weapon) && !weapon.ams && !weapon.launcher && weapon.damage_type === settings.weapon && Number(weapon.slots) <= Number(hull.slots));
  if (!weapons.length) throw new Error(`No ${settings.weapon} weapons fit this technology level.`);
  const weapon = weapons[rng.int(0, weapons.length - 1)]!;
  const quads: NonNullable<DesignIn['quads']> = Object.fromEntries(QUADRANTS.map((side) => [side, { components: [], weapons: [] }]));
  const mountOrder = strategy === 'rear' ? ['aft', 'star', 'port', 'fore'] as const
    : strategy === 'broadside' ? ['star', 'port', 'fore', 'aft'] as const
      : ['fore', 'star', 'port', 'aft'] as const;
  const mount = mountOrder.find((side) => (hull.hard_points[side] as unknown[]).length > 0);
  if (!mount) throw new Error('The chosen hull has no weapon hard points.');
  quads[mount]!.weapons!.push({ type: weapon.id, facing: facing[mount]! });
  const remaining = (side: string) => Number(hull.slots) - quads[side]!.components!.length
    - quads[side]!.weapons!.reduce((total, item) => total + Number(lookup.weapon(item.type)?.slots ?? 0), 0);
  for (const part of [engines, thrusters, power]) {
    const side = QUADRANTS.find((item) => remaining(item) > 0);
    if (!side) throw new Error('The chosen hull has insufficient room for essential components.');
    quads[side]!.components!.push(part.id);
  }
  const needsAmmo = Boolean(weapon.ammo || weapon.missile);
  const ammunition = needsAmmo ? parts.find((part) => part.abr === `${weapon.abr}A`) : undefined;
  if (needsAmmo) {
    const side = QUADRANTS.find((item) => remaining(item) > 0);
    if (!ammunition || !side) throw new Error('Ammunition does not fit this design.');
    quads[side]!.components!.push(ammunition.id);
  }
  // Fit additional copies where a hard point and ammunition space are available.
  for (const side of mountOrder) {
    const hardPoints = (hull.hard_points[side] as unknown[]).length;
    while (quads[side]!.weapons!.length < hardPoints && remaining(side) >= Number(weapon.slots) && rng.int(0, 1) === 1) {
      const freeAfterWeapon = QUADRANTS.reduce((total, position) => total + remaining(position), 0) - Number(weapon.slots);
      if (needsAmmo && freeAfterWeapon < 1) break;
      quads[side]!.weapons!.push({ type: weapon.id, facing: facing[side]! });
      if (ammunition) {
        const ammoSide = QUADRANTS.find((position) => remaining(position) > 0)!;
        quads[ammoSide]!.components!.push(ammunition.id);
      }
    }
  }
  const support = parts.filter((part) => Number(part.shield) > 0 || Number(part.armor) > 0
    || Number(part.battery) > 0 || Number(part.power) > 0 || Number(part.engine) > 0
    || Number(part.rotate) > 0 || Number(part.radar) > 0 || Number(part.target) > 0);
  if (!support.length) throw new Error('No compatible components are available to fill the hull.');
  for (const side of QUADRANTS) {
    const armor = support.filter((part) => Number(part.armor) > 0);
    const armorType = armor.length ? armor[rng.int(0, armor.length - 1)]!.armor_type : '';
    const choices = support.filter((part) => !part.armor || part.armor_type === armorType);
    while (remaining(side) > 0) quads[side]!.components!.push(choices[rng.int(0, choices.length - 1)]!.id);
  }
  return { kind: 'ship', name: `${settings.role === 'scout' ? 'Scout' : 'Combat'} ${index + 1} ${strategy}`, hull: hull.id, quads };
}

/** Make a controlled single-component change to an existing candidate. */
export function mutateDesign(lookup: Lookup, settings: LabSettings, original: DesignIn, index: number): DesignIn {
  const rng = new math.Rng((settings.seed + index * 7919) >>> 0);
  const spec = structuredClone(original);
  spec.name = `Variant ${index + 1}`;
  const hull = lookup.hull('ship', spec.hull)!;
  const slots = QUADRANTS.flatMap((side) => (spec.quads?.[side]?.components ?? []).map((id, position) => ({ side, id, position })));
  const alternatives = slots.flatMap((slot) => {
    const current = lookup.component(slot.id);
    if (!current || current.ammo) return [];
    const choices = (lookup.catalog.components as ComponentInfo[]).filter((part) =>
      Number(part.tech_age ?? 99) <= settings.age && part.id !== current.id && componentGroup(part) === componentGroup(current)
      && allowedComponent(lookup, String(hull.function), spec.hull, part));
    return choices.map((part) => ({ ...slot, part }));
  });
  if (!alternatives.length) return generateDesign(lookup, settings, index);
  const change = alternatives[rng.int(0, alternatives.length - 1)]!;
  spec.quads![change.side]!.components![change.position] = change.part.id;
  return spec;
}

export function engineDesign(spec: DesignIn, id: string, rules: Rules): Design {
  const quads: Design['quads'] = {};
  for (const side of QUADRANTS) {
    const quad = spec.quads?.[side];
    const components: Design['quads'][string]['components'] = (quad?.components ?? []).map((type, i) => ({ id: String(i + 1), type }));
    const weapons = (quad?.weapons ?? []).map((weapon, i) => {
      const weaponId = String(i + 1);
      for (let slot = 0; slot < rules.weapons[weapon.type]!.numComps; slot++) components.push({ id: String(components.length + 1), type: rules.constants.weaponComponent, weaponId });
      return { id: weaponId, type: weapon.type, facing: weapon.facing ?? facing[side]! };
    });
    quads[side] = { components, weapons };
  }
  return { id, name: spec.name, hullId: spec.hull, quads };
}

export function trialRequest(candidate: DesignIn, opponent: DesignIn, rules: Rules, seed: number, swap: boolean, counts: readonly [number, number]): BattleRequest {
  const designs = [engineDesign(candidate, 'candidate', rules), engineDesign(opponent, 'opponent', rules)];
  const ships: BattleRequest['battle']['ships'] = {};
  const captains: BattleRequest['battle']['captains'] = {};
  const empires: BattleRequest['battle']['empires'] = {};
  for (let index = 0; index < 2; index++) {
    const empireId = String(index + 1), design = designs[index]!;
    const left = swap ? index === 1 : index === 0;
    empires[empireId] = { id: empireId, name: index ? 'Opponent' : 'Candidate', color1: index ? 'red' : 'blue', color2: 'black', shipDesigns: { [design.id]: design }, droneDesigns: {} };
    for (let slot = 0; slot < counts[index]!; slot++) {
      const id = `${index + 1}${slot + 1}`;
      ships[id] = { id, name: `${design.name} ${slot + 1}`, empireId, designId: design.id, captainId: id, fromSystem: '1', isTransport: false, currentISP: rules.shipHulls[design.hullId]!.maxISP, x: left ? -35 : 35, y: (slot - (counts[index]! - 1) / 2) * 6, facing: left ? 90 : 270, targets: [] };
      captains[id] = { id, empireId, name: `Captain ${id}`, experience: 1000 };
    }
  }
  for (const ship of Object.values(ships)) ship.targets = Object.values(ships).filter((other) => other.empireId !== ship.empireId).map((other) => other.id);
  return { protocol: PROTOCOL, rulesVersion: rules.version, options: { maxTicks: 6000, keyframeInterval: 0, hashInterval: 0, record: true }, battle: { id: `lab-${seed}`, round: 1, seed, systemId: '1', systemName: 'Design Lab', systemOwner: '0', empires, ships, captains } };
}
