import type { BattleRequest, Rules } from './generated/types.js';

/**
 * Checks that every id in the request points at something: captains, designs, hulls, components,
 * weapons, targets. The schema cannot express this. Returns one message per problem.
 */
export function checkReferences(request: BattleRequest, rules: Rules): string[] {
  const problems: string[] = [];
  const { battle } = request;

  for (const [empireId, empire] of Object.entries(battle.empires)) {
    if (empire.pilot && empire.pilot.profile !== 'classic-turn-brake' && empire.pilot.rangeLow > empire.pilot.rangeHigh) {
      problems.push(`empire ${empireId}: lower pilot range exceeds upper pilot range`);
    }
    for (const [kind, hulls, designs] of [
      ['ship', rules.shipHulls, empire.shipDesigns],
      ['drone', rules.droneHulls, empire.droneDesigns],
    ] as const) {
      for (const [designId, design] of Object.entries(designs)) {
        const where = `empire ${empireId} ${kind} design ${designId}`;
        if (!(design.hullId in hulls)) problems.push(`${where}: unknown hull ${design.hullId}`);
        for (const [position, quad] of Object.entries(design.quads)) {
          for (const component of quad.components) {
            if (!(component.type in rules.components)) problems.push(`${where} ${position}: unknown component ${component.type}`);
          }
          const weaponIds = new Set(quad.weapons.map((w) => w.id));
          for (const weapon of quad.weapons) {
            if (!(weapon.type in rules.weapons)) problems.push(`${where} ${position}: unknown weapon ${weapon.type}`);
            if (weapon.droneDesignId !== undefined && !(weapon.droneDesignId in empire.droneDesigns)) {
              problems.push(`${where} ${position}: unknown drone design ${weapon.droneDesignId}`);
            }
          }
          for (const component of quad.components) {
            if (component.weaponId !== undefined && !weaponIds.has(component.weaponId)) {
              problems.push(`${where} ${position}: component ${component.id} belongs to unknown weapon ${component.weaponId}`);
            }
          }
        }
      }
    }
  }

  for (const [shipId, ship] of Object.entries(battle.ships)) {
    const empire = battle.empires[ship.empireId];
    if (empire === undefined) problems.push(`ship ${shipId}: unknown empire ${ship.empireId}`);
    else if (!(ship.designId in empire.shipDesigns)) problems.push(`ship ${shipId}: unknown design ${ship.designId}`);
    if (!(ship.captainId in battle.captains)) problems.push(`ship ${shipId}: unknown captain ${ship.captainId}`);
    for (const target of ship.targets) {
      if (!(target in battle.ships)) problems.push(`ship ${shipId}: unknown target ${target}`);
    }
    const design = empire?.shipDesigns[ship.designId];
    for (const [position, ids] of Object.entries(ship.missingComponents ?? {})) {
      const known = new Set(design?.quads[position as 'fore']?.components.map((c) => c.id));
      for (const id of ids) {
        if (design !== undefined && !known.has(id)) problems.push(`ship ${shipId} ${position}: missing component ${id} is not in the design`);
      }
    }
  }
  return problems;
}
