// Small hand-built rules and designs, so a test can state exactly what it is about.
import type { BattleRequest, Design, Rules } from '../src/index.js';

const component = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `component ${id}`, abr: `C${id}`, maxAmmo: 0, explosive: 0, assault: 0, engine: 0, rotate: 0, power: 0, battery: 0,
  repair: 0, target: 0, radar: 0, genSP: 0, maxSP: 0, typeAP: '' as const, maxAP: 0, maxHP: 100, mass: 1000, jamming: 0, ...over,
});

const weapon = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `weapon ${id}`, abr: `W${id}`, range: 40, arc: 90, damage: 10, speed: 0, tracking: 0, maxLock: 4, ammo: 0, maxPower: 10,
  ammoHP: 0, maxCompHP: 100, numComps: 2, AMS: 0, missile: '', direct: 'energy', ...over,
});

/** Component ids: 1 engine, 2 rotation thruster, 3 power plant, 4 shield, 5 reflective armor, 6 targeting computer,
 *  7 assault marines, 8 radar, 9 battery, 64 the generic weapon component. Weapons: 1 long range gun, 2 short range gun, 3 anti-missile. */
export function makeRules(): Rules {
  const hardPoints = Object.fromEntries(['fore', 'aft', 'port', 'star'].flatMap((q) => [1, 2, 3].map((i) => [`${q}-${i}`, [90, 10 + i]] as const)));
  return {
    protocol: 1,
    version: 'test',
    constants: {
      intervalValue: 0.02, reflectiveArmorModifier: 0.5, impactArmorModifier: 0.5, maxAccel: 5, maxRotation: 60,
      shipRank0: 'Rookie', shipRank1: 'Cadet', shipRank2: 'Ensign', shipRank3: 'Lieutenant', shipRank4: 'Captain',
      shipRank5: 'Commander', shipRank6: 'Admiral', shipRank7: 'Legendary',
      rankMods: Object.fromEntries(
        [['Rookie', 0], ['Cadet', 5], ['Ensign', 10], ['Lieutenant', 15], ['Captain', 20], ['Commander', 25], ['Admiral', 30], ['Legendary', 40]]
          .map(([name, lock], i) => [name, { targetLock: lock, retarget: 10, toHit: 50 + i * 5, kWtoSPfactor: 0.3 + i * 0.1, missileSpeed: 1, droneDodge: 20 + i * 5 }]),
      ),
      targetPreference: {}, missileHitDroneMultiplier: 3, droneAccel: 5, droneRotation: 60, alternateTargetRadius: 4, battleWorldWidth: 200, battleWorldHeight: 200,
      diplomacy: {}, weaponComponent: '64',
      hardPoints: { TST: hardPoints, ASH: hardPoints },
      droneHardPoints: { 'fore-1': [0, 0], 'fore-2': [90, 5], 'fore-3': [180, 5], 'fore-4': [270, 5] },
    },
    components: {
      '1': component('1', { engine: 100, mass: 2000 }),
      '2': component('2', { rotate: 50, mass: 1000 }),
      '3': component('3', { power: 500, battery: 200, mass: 3000 }),
      '4': component('4', { maxSP: 300, genSP: 3, mass: 500 }),
      '5': component('5', { typeAP: 'energy', maxAP: 400, mass: 800 }),
      '6': component('6', { target: 50, mass: 100 }),
      '7': component('7', { assault: 40, mass: 100 }),
      '8': component('8', { radar: 2, jamming: 1, repair: 5, mass: 100 }),
      '9': component('9', { battery: 1000, mass: 100 }),
      '64': component('64', { mass: 100 }),
      '65': component('65', { maxAmmo: 5, mass: 100, abr: 'W4A' }),
      '66': component('66', { maxAmmo: 5, mass: 100, abr: 'W7A' }),
    },
    shipHulls: {
      '1': { id: '1', name: 'Test hull', abr: 'TST', function: 'warship', size: 'small', componentNum: 12, maxISP: 20000, mass: 10000 },
      '2': { id: '2', name: 'Assault hull', abr: 'ASH', function: 'assault', size: 'tiny', componentNum: 12, maxISP: 10000, mass: 5000 },
      '3': { id: '3', name: 'Big hull', abr: 'TST', function: 'warship', size: 'large', componentNum: 12, maxISP: 20000, mass: 50000 },
    },
    droneHulls: { '1': { id: '1', name: 'Drone hull', abr: 'DRN', function: 'drone', size: 'tiny', componentNum: 4, maxISP: 100, mass: 100 } },
    weapons: {
      '1': weapon('1', { range: 48 }),
      '2': weapon('2', { range: 24, maxLock: 2 }),
      '3': weapon('3', { range: 10, AMS: 1, maxLock: 1 }),
      '4': weapon('4', { range: 40, damage: 20, direct: '', missile: 'energy', speed: 8, tracking: 2, ammo: 1, ammoHP: 5, maxLock: 1 }),
      '7': weapon('7', { range: 40, damage: 20, direct: '', missile: 'energy', speed: 8, tracking: 2, ammo: 1, ammoHP: 100, maxLock: 1 }),
      '8': weapon('8', { range: 12, AMS: 1, maxLock: 0.1, arc: 360 }),
      '6': weapon('6', { range: 48, arc: 360, damage: 1500, maxLock: 0.2 }),
      '5': weapon('5', { range: 30, direct: '', missile: '', abr: 'W5L', maxPower: 5, maxLock: 0 }),
    },
  } as unknown as Rules;
}

export type Parts = Partial<Record<'fore' | 'aft' | 'port' | 'star', { components?: string[]; weapons?: string[] }>>;

/** A design built from lists of component ids and weapon ids per quadrant. A weapon adds two weapon components. */
export function makeDesign(parts: Parts, hullId = '1'): Design {
  const quads: Design['quads'] = {};
  for (const [position, spec] of Object.entries(parts)) {
    const components: { id: string; type: string; weaponId?: string }[] = (spec.components ?? []).map((type, i) => ({ id: String(i + 1), type }));
    const weapons: { id: string; type: string; facing: number }[] = [];
    (spec.weapons ?? []).forEach((type, i) => {
      const id = String(i + 1);
      weapons.push({ id, type, facing: 0 });
      components.push({ id: `w${id}a`, type: '64', weaponId: id }, { id: `w${id}b`, type: '64', weaponId: id });
    });
    quads[position as 'fore'] = { components, weapons };
  }
  return { id: '1', name: 'Test design', hullId, quads };
}


export interface ShipSpec {
  id: string;
  /** '1' or '2' (or any other empire id). */
  empire: string;
  parts: Parts;
  x?: number;
  y?: number;
  facing?: number;
  /** Ids of the ships it may attack. Default: every ship of another empire. */
  targets?: string[];
  experience?: number;
  hullId?: string;
  isTransport?: boolean;
  currentISP?: number;
  missingComponents?: Record<string, string[]>;
}

/** A battle request for the test rules: one captain per ship, one design per ship. */
export function makeRequest(specs: ShipSpec[], options: { seed?: number; maxTicks?: number; drones?: Record<string, Design> } = {}): BattleRequest {
  const empires: BattleRequest['battle']['empires'] = {};
  const ships: BattleRequest['battle']['ships'] = {};
  const captains: BattleRequest['battle']['captains'] = {};
  for (const spec of specs) {
    empires[spec.empire] ??= { id: spec.empire, name: `Empire ${spec.empire}`, color1: 'red', color2: 'blue', shipDesigns: {}, droneDesigns: options.drones ?? {} };
    const design = { ...makeDesign(spec.parts, spec.hullId ?? '1'), id: spec.id, name: `D${spec.id}` };
    empires[spec.empire]!.shipDesigns[spec.id] = design;
    captains[spec.id] = { id: spec.id, name: `Captain ${spec.id}`, empireId: spec.empire, experience: spec.experience ?? 0 };
    ships[spec.id] = {
      id: spec.id, name: `S${spec.id}`, designId: spec.id, captainId: spec.id, empireId: spec.empire, fromSystem: '1', isTransport: spec.isTransport ?? false,
      currentISP: spec.currentISP ?? (spec.hullId === '2' ? 10000 : 20000), x: spec.x ?? 0, y: spec.y ?? 0, facing: spec.facing ?? 0,
      targets: spec.targets ?? specs.filter((o) => o.empire !== spec.empire).map((o) => o.id),
      ...(spec.missingComponents !== undefined ? { missingComponents: spec.missingComponents } : {}),
    };
  }
  return {
    protocol: 1, rulesVersion: 'test', options: { maxTicks: options.maxTicks ?? 5000, keyframeInterval: 0, hashInterval: 0, record: false },
    battle: { id: 'T', round: 1, systemId: '1', systemName: 'Test', seed: options.seed ?? 1, empires, ships, captains },
  };
}
