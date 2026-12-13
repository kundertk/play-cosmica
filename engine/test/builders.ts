// Small hand-built rules and designs, so a test can state exactly what it is about.
import type { Design, Rules } from '../src/index.js';

const component = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `component ${id}`, abr: `C${id}`, maxAmmo: 0, explosive: 0, assault: 0, engine: 0, rotate: 0, power: 0, battery: 0,
  repair: 0, target: 0, radar: 0, genSP: 0, maxSP: 0, typeAP: '' as const, maxAP: 0, maxHP: 100, mass: 1000, jamming: 0, ...over,
});

const weapon = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `weapon ${id}`, abr: `W${id}`, range: 40, arc: 90, damage: 10, speed: 0, tracking: 0, maxLock: 4, ammo: 0, maxPower: 10,
  ammoHP: 0, maxCompHP: 100, numComps: 2, AMS: 0, missile: '', direct: 'laser', ...over,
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
      rankMods: {
        Rookie: { targetLock: 0 }, Cadet: { targetLock: 5 }, Ensign: { targetLock: 10 }, Lieutenant: { targetLock: 15 },
        Captain: { targetLock: 20 }, Commander: { targetLock: 25 }, Admiral: { targetLock: 30 }, Legendary: { targetLock: 40 },
      },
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
