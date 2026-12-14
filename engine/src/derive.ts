// Derived statistics of a ship at the start of a battle: everything the engine works out from a
// design, the components a ship still has, its internal structure and its captain, using the rules
// tables. A port of Quad.setMyStatus, Weapon.setMyStatus and Ship.setMyStatus from the Python
// version, checked against the values that version derived (schema/fixtures/*.initial-stats.json).
//
// Deliberate differences from the Python version, all in places where it depended on dictionary
// order or on Python's rounding:
//   * quadrants and weapons are always processed in a fixed order (fore, aft, port, star; weapon ids
//     in numeric order), so ties between weapons of equal range are broken the same way every time;
//   * a ship with several anti-missile weapons gets the LONGEST of their ranges as its external
//     radius (Python used whichever came last);
//   * accel and rotation are rounded to 2 places with Math.round (half up); Python rounded half to even.
import type { Design, Rules, Ship } from './generated/types.js';

export const QUADRANTS = ['fore', 'aft', 'port', 'star'] as const;
export type Quadrant = (typeof QUADRANTS)[number];

/** What is reported for a ship that has no weapon to shoot with. */
export const NO_WEAPON_RANGE = 99999;

const HULL_RADIUS = { tiny: 0.35, small: 0.5, large: 1.0 } as const;
/** Captain experience needed for ranks 1 to 6 (rank 0 is below the first number). */
const RANK_THRESHOLDS = [100, 500, 1000, 2000, 4000, 10000] as const;
/** A weapon's lock time can be cut by at most this many percent (targeting computers + captain). */
const MAX_LOCK_REDUCTION = 70;
const PERSON_STRENGTH_DIVISOR = 100;

export interface QuadStats {
  position: Quadrant;
  components: number;
  maxSP: number;
  genSP: number;
  maxAP: number;
  typeAP: '' | 'energy' | 'impact';
  target: number;
  maxPower: number;
  maxBattery: number;
  thrust: number;
  rotation: number;
  radar: number;
  jamming: number;
  repair: number;
  maxAssault: number;
  mass: number;
}

export interface WeaponStats {
  /** "<quadrant>-<weapon id>" */
  key: string;
  quad: Quadrant;
  id: string;
  type: string;
  /** Facing relative to the ship, degrees. */
  facing: number;
  droneDesignId: string;
  operational: boolean;
  currentHP: number;
  maxHP: number;
  /** Seconds needed to lock on a target (0 when the weapon is not operational). */
  maxLock: number;
  /** Where the weapon sits on the hull: direction in degrees and distance in ship units. */
  direction: number;
  distance: number;
  range: number;
  ams: boolean;
}

export interface ShipStats {
  rank: string;
  rankId: number;
  mass: number;
  thrust: number;
  /** Turn rate, limited and rounded. */
  rotation: number;
  /** Acceleration, limited and rounded. */
  accel: number;
  maxBattery: number;
  power: number;
  radar: number;
  jamming: number;
  repair: number;
  maxAssault: number;
  assaultStrength: number;
  /** Percent of the design that is intact, 0..100. */
  strength: number;
  isAssault: boolean;
  radius: number;
  externalRadius: number;
  range: number;
  quads: Record<Quadrant, QuadStats>;
  weapons: WeaponStats[];
  /** Keys of the operational direct weapons, longest range first. */
  activeWeapons: string[];
  /** Keys of the operational anti-missile weapons. */
  amsWeapons: string[];
}

export interface DeriveInput {
  ship: Pick<Ship, 'currentISP' | 'isTransport'> & {
    missingComponents?: Ship['missingComponents'];
    /** Component ids per quadrant that are on the ship but hurt (below full hit points) during a battle. They add mass and
     *  count as components, but do nothing, and a weapon that has one is out of action. */
    damagedComponents?: Partial<Record<Quadrant, readonly string[]>>;
  };
  design: Design;
  rules: Rules;
  /** The captain's experience points. */
  experience: number;
  /** Drone hulls and hard points are used for drones, which also have no captain bonuses. */
  drone?: boolean;
}

const isQuadrant = (name: string): name is Quadrant => (QUADRANTS as readonly string[]).includes(name);

/** Round to 2 decimal places (half up). */
export function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** The captain's rank name for an amount of experience. */
export function rankFor(experience: number, rules: Rules): { rank: string; rankId: number } {
  let rankId = 0;
  while (rankId < RANK_THRESHOLDS.length && experience >= RANK_THRESHOLDS[rankId]!) rankId++;
  const c = rules.constants;
  const names = [c.shipRank0, c.shipRank1, c.shipRank2, c.shipRank3, c.shipRank4, c.shipRank5, c.shipRank6];
  return { rank: names[rankId]!, rankId };
}

/** Acceleration for a thrust and a mass (thrust in meganewtons): capped, then rounded. */
export function accelerationFor(thrust: number, mass: number, rules: Rules): number {
  return round2(Math.min((thrust * 1000) / mass, rules.constants.maxAccel));
}

/** Turn rate for a rotation thrust and a mass: capped, then rounded. */
export function rotationRateFor(rotation: number, mass: number, rules: Rules): number {
  return round2(Math.min((rotation * 32000) / mass, rules.constants.maxRotation));
}

const byNumericId = (a: string, b: string): number => Number(a) - Number(b);

export function deriveShipStats(input: DeriveInput): ShipStats {
  const { ship, design, rules, experience, drone = false } = input;
  const hull = (drone ? rules.droneHulls : rules.shipHulls)[design.hullId];
  if (hull === undefined) throw new RangeError(`unknown hull ${design.hullId}`);
  const hardPoints = drone ? rules.constants.droneHardPoints : rules.constants.hardPoints[hull.abr];
  if (hardPoints === undefined) throw new RangeError(`no hard points for hull ${hull.abr}`);
  const { rank, rankId } = rankFor(experience, rules);
  const rankMods = drone ? undefined : rules.constants.rankMods[rank];

  const quads = {} as Record<Quadrant, QuadStats>;
  const weapons: WeaponStats[] = [];
  let designComponents = 0;
  let shipComponents = 0;

  for (const position of QUADRANTS) {
    const designQuad = design.quads[position];
    const lost = new Set(ship.missingComponents?.[position] ?? []);
    const hurt = new Set(ship.damagedComponents?.[position] ?? []);
    const q: QuadStats = {
      position, components: 0, maxSP: 0, genSP: 0, maxAP: 0, typeAP: '', target: 0, maxPower: 0, maxBattery: 0,
      thrust: 0, rotation: 0, radar: 0, jamming: 0, repair: 0, maxAssault: 0, mass: 0,
    };
    quads[position] = q;
    if (designQuad === undefined) continue;
    designComponents += designQuad.components.length;

    const presentByWeapon = new Map<string, number>();
    for (const component of designQuad.components) {
      if (lost.has(component.id)) continue;
      const data = rules.components[component.type];
      if (data === undefined) throw new RangeError(`unknown component ${component.type}`);
      q.components++;
      if (hurt.has(component.id)) {
        q.mass += data.mass;
        continue;
      }
      // a component not listed as hurt is at full hit points, so it counts
      if (data.typeAP !== '') q.typeAP = data.typeAP;
      else if (data.assault > 0) q.maxAssault += data.assault;
      q.maxAP += data.maxAP;
      q.maxSP += data.maxSP;
      q.genSP += data.genSP;
      q.maxPower += data.power;
      q.maxBattery += data.battery;
      q.thrust += data.engine;
      q.rotation += data.rotate;
      q.radar += data.radar;
      q.jamming += data.jamming;
      q.repair += data.repair;
      q.target += data.target;
      q.mass += data.mass;
      if (component.weaponId !== undefined) presentByWeapon.set(component.weaponId, (presentByWeapon.get(component.weaponId) ?? 0) + 1);
    }
    shipComponents += q.components;

    const mod = Math.min(q.target + (rankMods?.['targetLock'] ?? 0), MAX_LOCK_REDUCTION);
    for (const weapon of [...designQuad.weapons].sort((a, b) => byNumericId(a.id, b.id))) {
      const data = rules.weapons[weapon.type];
      if (data === undefined) throw new RangeError(`unknown weapon ${weapon.type}`);
      const maxHP = data.maxCompHP * data.numComps;
      const currentHP = (presentByWeapon.get(weapon.id) ?? 0) * data.maxCompHP;
      const operational = currentHP === maxHP;
      const key = `${position}-${weapon.id}`;
      const point = hardPoints[key];
      const [direction, distance] = point ?? [];
      if (direction === undefined || distance === undefined) throw new RangeError(`hull ${hull.abr} has no hard point ${key}`);
      weapons.push({
        key, quad: position, id: weapon.id, type: weapon.type, facing: weapon.facing, droneDesignId: weapon.droneDesignId ?? '',
        operational, currentHP, maxHP,
        maxLock: operational ? (data.maxLock * (100 - mod)) / 100 : 0,
        direction, distance: distance / 100, range: data.range, ams: data.AMS === 1,
      });
    }
  }

  // ship totals
  const ispRatio = ship.currentISP / hull.maxISP;
  let mass = hull.mass;
  let maxBattery = 0;
  let power = 0;
  let thrust = 0;
  let rotation = 0;
  let radar = 0;
  let jamming = 0;
  let repair = 0;
  let maxAssault = 0;
  for (const position of QUADRANTS) {
    const q = quads[position];
    mass += q.mass;
    maxBattery += q.maxBattery;
    power += q.maxPower;
    thrust += q.thrust;
    rotation += q.rotation;
    radar += q.radar;
    jamming += q.jamming;
    repair += q.repair;
    maxAssault += q.maxAssault;
  }
  // a damaged hull scales back power, thrust and turning
  power *= ispRatio;
  thrust *= ispRatio;
  rotation *= ispRatio;

  const isAssault = hull.abr.includes('AS') && !ship.isTransport;
  const personStrength = hull.mass / PERSON_STRENGTH_DIVISOR;
  const wholeAssault = Math.trunc(maxAssault * ispRatio);
  const assaultStrength = isAssault ? wholeAssault : wholeAssault + personStrength * ispRatio;

  // weapons: direct weapons longest range first (a stable sort keeps the fixed order for equal ranges)
  const operational = weapons.filter((w) => w.operational);
  const direct = operational.filter((w) => !w.ams).sort((a, b) => b.range - a.range);
  const ams = operational.filter((w) => w.ams);
  const radius = HULL_RADIUS[hull.size];
  const externalRadius = ams.length > 0 ? Math.max(...ams.map((w) => w.range)) : radius;

  return {
    rank, rankId, mass, thrust,
    // a drone's speed and turn rate are fixed by the rules, whatever it carries (DroneDesign.getAccel and getRotation)
    rotation: drone ? rules.constants.droneRotation : rotationRateFor(rotation, mass, rules),
    accel: drone ? rules.constants.droneAccel : accelerationFor(thrust, mass, rules),
    maxBattery, power, radar, jamming, repair, maxAssault, assaultStrength,
    strength: ((ispRatio * shipComponents) / designComponents) * 100,
    isAssault, radius, externalRadius,
    range: direct.length > 0 ? direct[0]!.range : NO_WEAPON_RANGE,
    quads, weapons,
    activeWeapons: direct.map((w) => w.key),
    amsWeapons: ams.map((w) => w.key),
  };
}

export { isQuadrant };
