// Shared reference built from the same rules data used by the game server.
import weaponsCsv from '../../../../Data/weapondata.csv?raw';
import componentsCsv from '../../../../Data/componentdata.csv?raw';
import industriesCsv from '../../../../Data/industrydata.csv?raw';
import shipsCsv from '../../../../Data/shiphulldata.csv?raw';
import dronesCsv from '../../../../Data/dronehulldata.csv?raw';
import regimentsCsv from '../../../../Data/regimentdata.csv?raw';

type Row = Record<string, string>;
export type ReferenceItem = { id: string; name: string; tech: string; kind: string; description: string; stats?: string };
function rows(csv: string): Row[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const keys = header!.replace(/^\uFEFF/, '').split(',');
  return lines.map((line) => Object.fromEntries(line.split(',').map((value, index) => [keys[index]!, value])));
}
function cost(row: Row): string {
  const parts = ([['costCR', 'credits'], ['costAL', 'alloy'], ['costEC', 'crystals'], ['costIA', 'arrays']] as const)
    .filter(([key]) => Number(row[key]) > 0).map(([key, label]) => `${row[key]} ${label}`);
  return `Cost: ${parts.length ? parts.join(', ') : 'none'}.`;
}
function weaponDescription(row: Row): string {
  const damage = row.missile || row.direct;
  const damageNote = damage === 'energy'
    ? 'Reflective armor reduces energy damage by half; impact armor has no special resistance to it.'
    : damage === 'impact' ? 'Shields absorb impact damage less efficiently; impact armor reduces it by half.' : '';
  let behavior: string;
  if (row.AMS === '1') behavior = `Anti-missile weapon: targets incoming projectiles, dealing ${row.damage} damage on a hit.`;
  else if (row.missile) behavior = `Launches a tracking ${row.name!.toLowerCase().includes('torpedo') ? 'torpedo' : 'missile'} that deals ${row.damage} ${damage} damage on impact. It travels to its target and can be intercepted by anti-missile weapons.`;
  else if (row.direct) behavior = `Fires directly at an enemy ship for ${row.damage} ${damage} damage on a hit.`;
  else behavior = 'Launches a compatible drone design into battle; select the drone design in the weapon mount.';
  const ammo = row.ammo === '1' ? ' Requires matching ammunition components to keep firing.' : '';
  return `${behavior}${ammo} ${damageNote} ${cost(row)}`.replace(/\s+/g, ' ').trim();
}
function componentDescription(row: Row): string {
  const effects: [string, (value: string) => string][] = [
    ['engine', (n) => `Adds ${n} engine thrust; thrust and ship mass determine acceleration.`],
    ['rotate', (n) => `Adds ${n} turning thrust, helping the ship change heading.`],
    ['power', (n) => `Adds ${n} power generation for shields, weapons and batteries.`],
    ['battery', (n) => `Stores up to ${n} power for later use.`],
    ['target', (n) => `Adds ${n} targeting, reducing weapon lock time.`],
    ['radar', (n) => `Adds ${n} radar to the ship's sensors.`],
    ['jamming', (n) => `Adds ${n} jamming to the ship.`],
    ['genSP', (n) => `Adds ${n} shield regeneration.`],
    ['maxSP', (n) => `Adds ${n} shield points to this quadrant.`],
    ['maxAP', (n) => `Adds ${n} armor points to this quadrant. ${row.typeAP === 'energy' ? 'Reflective armor takes half damage from energy weapons; impact damage is not reduced.' : row.typeAP === 'impact' ? 'Impact armor takes half damage from impact weapons; energy damage is not reduced.' : ''}`],
    ['maxAmmo', (n) => `Stores ${n} rounds for the matching weapon type.`],
    ['assault', (n) => `Adds ${n} marine assault strength for boarding.`],
    ['repair', (n) => `Adds ${n} to the ship's repair rating.`],
  ];
  const descriptions = effects.filter(([key]) => Number(row[key]) > 0).map(([key, describe]) => describe(row[key]!));
  return `${descriptions.length ? descriptions.join(' ') : 'A ship component used by the design system.'} Component durability: ${row.maxHP}; mass: ${row.mass}. ${cost(row)}`;
}
const reference: ReferenceItem[] = [
  ...rows(weaponsCsv).map((row) => ({ id: row.id!, name: row.name!, tech: row.techReq!, kind: 'Weapon', description: weaponDescription(row), stats: `Range ${row.range} · damage ${row.damage} · arc ${row.arc}° · slots ${row.numComps}` })),
  ...rows(componentsCsv).map((row) => ({ id: row.id!, name: row.name!, tech: row.techReq!, kind: 'Component', description: componentDescription(row) })),
  ...rows(industriesCsv).map((row) => ({ id: row.id!, name: row.name!, tech: row.techReq!, kind: 'Industry', description: `${row.description && row.description !== 'test' ? row.description + '.' : 'Planetary industry.'} Uses ${row.cities} ${row.cities === '1' ? 'city' : 'cities'}. ${cost(row)}` })),
  ...rows(shipsCsv).map((row) => ({ id: row.id!, name: row.name!, tech: row.techReq!, kind: 'Ship hull', description: `${row.size} ${row.function} hull with ${row.componentNum} component slots per quadrant, ${row.maxISP} structure and ${row.mass} hull mass. ${cost(row)}` })),
  ...rows(dronesCsv).map((row) => ({ id: row.id!, name: row.name!, tech: row.techReq!, kind: 'Drone hull', description: `Drone hull with ${row.componentNum} component slots per quadrant, ${row.maxISP} structure and ${row.mass} hull mass. ${cost(row)}` })),
  ...rows(regimentsCsv).map((row) => ({ id: row.id!, name: row.name!, tech: row.techReq!, kind: 'Regiment', description: `Ground unit with ${row.power} power. ${cost(row)}` })),
];
export const unlocksForTechnology = (id: string) => reference.filter((item) => item.tech === id);
export const referenceForItem = (kind: string, id: string) => reference.find((item) => item.kind === kind && item.id === id);
