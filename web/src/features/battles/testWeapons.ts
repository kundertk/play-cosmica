import { QUADRANTS } from '@cosmica/engine';
import type { Design, Rules } from '@cosmica/engine';

type Weapon = Rules['weapons'][string];
type Quad = Design['quads'][string];
const FACING = { fore: 0, aft: 180, port: 270, star: 90 };

export const WEAPON_FAMILIES = [
  { label: 'Energy guns', matches: (weapon: Weapon) => weapon.direct === 'energy' },
  { label: 'Impact guns', matches: (weapon: Weapon) => weapon.direct === 'impact' },
  { label: 'Torpedoes', matches: (weapon: Weapon) => weapon.missile === 'energy' },
  { label: 'Missiles', matches: (weapon: Weapon) => weapon.missile === 'impact' },
  { label: 'Drone launchers', matches: (weapon: Weapon) => weapon.abr.endsWith('L') },
];

function makeSpace(quad: Quad, slots: number, capacity: number, rules: Rules): boolean {
  const needed = Math.max(0, quad.components.length + slots - capacity);
  const armor = quad.components.filter((part) => rules.components[part.type]!.maxAP > 0);
  if (needed > armor.length) return false;
  if (needed > 0) {
    const removed = new Set(armor.slice(-needed));
    quad.components = quad.components.filter((part) => !removed.has(part));
  }
  return true;
}

/** Prepare a single offensive test weapon with matching ammunition or a stock drone. */
export function fitTestWeapon(design: Design, weapon: Weapon, rules: Rules): Design | null {
  const hull = rules.shipHulls[design.hullId]!;
  const hardPoints = rules.constants.hardPoints[hull.abr]!;
  const capacity = hull.componentNum;
  const quads: Design['quads'] = {};
  for (const side of QUADRANTS) {
    quads[side] = {
      components: (design.quads[side]?.components ?? []).filter((part) =>
        part.weaponId === undefined && rules.components[part.type]!.maxAmmo === 0),
      weapons: [],
    };
  }
  const mount = QUADRANTS.find((side) => hardPoints[`${side}-1`] && makeSpace(quads[side]!, weapon.numComps, capacity, rules));
  if (!mount) return null;

  const components = quads[mount]!.components;
  for (let slot = 0; slot < weapon.numComps; slot++) {
    components.push({ id: '', type: rules.constants.weaponComponent, weaponId: '1' });
  }
  const needsAmmo = weapon.ammo > 0 || weapon.missile !== '';
  if (needsAmmo) {
    const ammo = Object.values(rules.components).find((part) => part.abr === `${weapon.abr}A`);
    const bay = QUADRANTS.find((side) => quads[side]!.components.length < capacity)
      ?? QUADRANTS.find((side) => makeSpace(quads[side]!, 1, capacity, rules));
    if (!ammo || !bay) return null;
    quads[bay]!.components.push({ id: '', type: ammo.id });
  }
  const launcher = weapon.abr.endsWith('L');
  const pairedDrone = launcher ? { droneDesignId: `stock:${weapon.abr.slice(0, -1)}D` } : {};
  quads[mount]!.weapons.push({ id: '1', type: weapon.id, facing: FACING[mount], ...pairedDrone });

  for (const side of QUADRANTS) {
    quads[side]!.components = quads[side]!.components.map((part, index) => ({ ...part, id: String(index + 1) }));
  }
  return { ...design, name: `${design.name} · ${weapon.name}`, quads };
}
