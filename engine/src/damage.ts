// What a hit does to a quadrant and the ship. A port of Quad.takeHit and the tail of Ship.takeHit.
//
// Order: shields, then armor, then the quadrant's components (lowest id first), then the ship's
// internal structure points (ISP). A ship is destroyed when a hit uses up its structure.

export type DamageType = 'energy' | 'impact';

/** Shields and armor of one quadrant. */
export interface Defences {
  currentSP: number;
  currentAP: number;
  /** The kind of hit the armor is built for ('' for none). */
  typeAP: '' | DamageType;
}

/** A part still on the ship, with its hit points. `components` lists them in ascending numeric id order. */
export interface HitComponent {
  id: string;
  hp: number;
  maxHp: number;
}

export interface ArmorModifiers {
  /** Armor of the matching kind takes this share of the damage (0.5: it lasts twice as long). */
  reflectiveArmorModifier: number;
  impactArmorModifier: number;
}

export interface HitOutcome {
  /** Damage left after shields and armor. The captains on both sides earn experience from it. */
  throughDefences: number;
  /** Components lost, in the order they went. */
  removed: string[];
  /** The hit reached components, so the quadrant and the ship have to recalculate what still works. */
  componentsHit: boolean;
  /** Damage applied to the ship's structure. */
  structureDamage: number;
  destroyed: boolean;
}

/** Experience each captain earns from damage that got past the defences. */
export function experienceFor(damage: number): number {
  return damage / 25;
}

/**
 * Shields and armor take what they can; the rest is returned and the two values are updated.
 * Energy: shields take it 1 for 1; armor of the energy kind takes `amount * reflectiveArmorModifier`
 * per hit point, other armor 1 for 1.
 * Impact: when the shields can take the whole hit, they lose only half of it and the other half goes on
 * to the armor (so a shield stops an impact hit only partly); when they cannot, they lose everything
 * and the rest goes on at full size. Armor of the impact kind uses `impactArmorModifier`.
 */
export function absorb(d: Defences, amount: number, type: DamageType, mods: ArmorModifiers): number {
  if (type === 'energy') {
    if (d.currentSP > 0) {
      if (d.currentSP >= amount) {
        d.currentSP -= amount;
        amount = 0;
      } else {
        amount -= d.currentSP;
        d.currentSP = 0;
      }
    }
    if (d.currentAP > 0 && amount > 0) amount = soakArmor(d, amount, d.typeAP === 'energy' ? mods.reflectiveArmorModifier : 1);
  } else {
    if (d.currentSP > 0) {
      if (d.currentSP >= amount) {
        d.currentSP -= amount / 2;
        amount = amount / 2;
      } else {
        amount -= d.currentSP;
        d.currentSP = 0;
      }
    }
    if (d.currentAP > 0 && amount > 0) amount = soakArmor(d, amount, d.typeAP === 'impact' ? mods.impactArmorModifier : 1);
  }
  return amount;
}

function soakArmor(d: Defences, amount: number, modifier: number): number {
  const cost = amount * modifier;
  if (d.currentAP >= cost) {
    d.currentAP -= cost;
    return 0;
  }
  const left = amount - d.currentAP / modifier;
  d.currentAP = 0;
  return left;
}

/**
 * Components absorb damage in id order: a part with more hit points than the damage is hurt and
 * stops the damage; any other part is destroyed and takes its hit points off the damage. Returns the
 * damage left over. `removed` collects the destroyed ids.
 */
export function damageComponents(components: HitComponent[], amount: number, removed: string[]): number {
  let i = 0;
  while (i < components.length && amount > 0) {
    const c = components[i]!;
    if (c.hp > amount) {
      c.hp -= amount;
      return 0;
    }
    if (c.hp > 0) {
      amount -= c.hp;
      removed.push(c.id);
      components.splice(i, 1);
    } else {
      i++;
    }
  }
  return amount;
}

/**
 * A hit on one quadrant. Changes the quadrant's defences and components. Returns what happened;
 * the new structure points are `isp - structureDamage` (a ship whose structure is used up is destroyed).
 */
export function takeQuadHit(
  defences: Defences, components: HitComponent[], isp: number, amount: number, type: DamageType, mods: ArmorModifiers,
): HitOutcome {
  const throughDefences = absorb(defences, amount, type, mods);
  const removed: string[] = [];
  let left = throughDefences;
  const componentsHit = left > 0 && components.length > 0;
  if (componentsHit) left = damageComponents(components, left, removed);
  if (left <= 0) return { throughDefences, removed, componentsHit, structureDamage: 0, destroyed: false };
  if (isp > left) return { throughDefences, removed, componentsHit, structureDamage: left, destroyed: false };
  return { throughDefences, removed, componentsHit, structureDamage: isp, destroyed: true };
}
