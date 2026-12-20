import type { DesignOut, GalaxyDesigner, Production } from '@/api/client';

type RegimentDetails = Production['regiments'][number] & { power?: number | null; bonuses?: Record<string, number> | null; cost?: Record<string, number> | null };

export function ProductionDetails({ operation, choice, designer, library, regiments }: {
  operation: string;
  choice: string;
  designer: GalaxyDesigner | null;
  library: DesignOut[];
  regiments: RegimentDetails[];
}) {
  if (operation === 'Add Regiment') {
    const unit = regiments.find((item) => item.id === choice);
    if (!unit) return null;
    return <section aria-label="Selected regiment details" className="space-y-1 rounded border border-border p-3 text-sm">
      <h3 className="font-semibold">{unit.name}</h3>
      <p>{unit.power != null && `Power rating ${unit.power} · `}Starting strength 100% · Military capacity 100</p>
      {unit.bonuses && <p>Bonuses vs {Object.entries(unit.bonuses).map(([type, bonus]) => `${type} ${bonus}%`).join(' · ')}</p>}
      {unit.cost && <p>Cost each: {Object.entries(unit.cost).map(([key, value]) => `${key.toUpperCase()} ${value.toLocaleString()}`).join(' · ')}</p>}
      <p>Completes when this round resolves. Regiments use automatically generated transports in space battles, up to 10 per transport.</p>
    </section>;
  }
  if (operation !== 'Add Ship' || !designer) return null;
  const fromLibrary = choice.startsWith('library:');
  const design = fromLibrary ? library.find((item) => item.id === choice.slice('library:'.length)) : designer.designs.find((item) => item.id === `ship:${choice}`);
  const stats = design?.stats;
  if (!design || !stats) return null;
  const names = new Map(designer.catalog.weapons.map((weapon) => [String(weapon.id), String(weapon.name)]));
  const weapons = new Map<string, number>();
  for (const quad of Object.values(design.quads)) for (const weapon of quad.weapons ?? []) {
    const name = names.get(weapon.type) ?? `Weapon ${weapon.type}`;
    weapons.set(name, (weapons.get(name) ?? 0) + 1);
  }
  const hull = designer.catalog.ship_hulls.find((item) => item.id === design.hull);
  const capacity = typeof hull?.slots === 'number' ? hull.slots * 8 : null;
  const carriedDrones = Object.values(design.quads).some((quad) => quad.weapons?.some((weapon) => weapon.drone));
  return <section aria-label="Selected ship details" className="space-y-1 rounded border border-border p-3 text-sm">
    <h3 className="font-semibold">{design.name} · {design.hull_name}</h3>
    <p>Mass {stats.mass.toLocaleString()} · Speed {stats.accel.toLocaleString()} · Turning {stats.rotation.toLocaleString()}{capacity !== null && ` · Shipyard capacity ${capacity}`}</p>
    <p>Weapons: {weapons.size ? [...weapons].map(([name, count]) => `${count} × ${name}`).join(', ') : 'None'}</p>
    <p>Shields {stats.shield.toLocaleString()} · Armor {stats.armor.toLocaleString()} · Hull {stats.max_hp.toLocaleString()} · Battle Value {stats.battle_value}</p>
    {stats.marines > 0 && <p>Boarding strength {stats.marines}</p>}
    <p>Cost each{fromLibrary && carriedDrones ? ' (excludes carried drones; use Preview cost for total)' : ''}: {Object.entries(stats.cost).map(([key, value]) => `${key.toUpperCase()} ${value.toLocaleString()}`).join(' · ')}</p>
    <p>Completes when this round resolves. Regiments use separate automatic transports.</p>
  </section>;
}
