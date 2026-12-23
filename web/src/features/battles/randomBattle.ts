import { math, PROTOCOL } from '@cosmica/engine';
import type { BattleRequest, Design, Pilot, Rules } from '@cosmica/engine';
import stock from '../../../../Data/arena_designs.json';
import { fitTestWeapon } from './testWeapons';

export const MAX_PLAYERS = 8;
export const MAX_SIMULATOR_SHIPS = 128;
export const SIMULATOR_TICKS = 15_000;
export const MAX_SEED = 0xffff_ffff;
export const STOCK_SHIPS = stock.designs.filter((design) => design.kind === 'ship');
const COLORS = ['yellow', 'brown', 'green', 'blue', 'pink', 'red', 'cyan', 'orange'];

export function battleDesign(spec: typeof stock.designs[number], rules: Rules): Design {
  const quads: Design['quads'] = {};
  for (const [side, quad] of Object.entries(spec.quads)) {
    if (quad.components.length === 0 && quad.weapons.length === 0) continue;
    const components: Design['quads'][string]['components'] = quad.components.map((type, index) => ({ id: String(index + 1), type }));
    const weapons = quad.weapons.map((weapon, index) => {
      const id = String(index + 1);
      const slots = rules.weapons[weapon.type]?.numComps;
      if (slots === undefined) throw new Error(`Unknown stock weapon ${weapon.type}`);
      for (let slot = 0; slot < slots; slot++) {
        components.push({ id: String(components.length + 1), type: rules.constants.weaponComponent, weaponId: id });
      }
      return {
        id, type: weapon.type, facing: weapon.facing,
        ...('drone' in weapon && weapon.drone ? { droneDesignId: weapon.drone } : {}),
      };
    });
    quads[side] = { components, weapons };
  }
  return { id: spec.id, name: spec.name, hullId: spec.hull, quads };
}

const TEST_MOUNTS = { fore: 0, star: 90, aft: 180, port: 270 } as const;
export type TestMount = keyof typeof TEST_MOUNTS;

function testDesign(design: Design, mount: TestMount, rules: Rules, testWeapon: boolean): Design {
  const quads = Object.fromEntries(Object.entries(design.quads).map(([side, quad]) => [
    side,
    { ...quad, weapons: quad.weapons.map((weapon) => rules.weapons[weapon.type]!.AMS || (weapon.droneDesignId && !testWeapon)
      ? weapon
      : { ...weapon, facing: TEST_MOUNTS[mount] }) },
  ]));
  return { ...design, quads };
}

function fitRadar(design: Design, rules: Rules): Design {
  const scanner = Object.values(rules.components).reduce((best, part) => part.radar > best.radar ? part : best);
  if (scanner.radar === 0) return design;
  const quads = Object.entries(design.quads);
  const capacity = rules.shipHulls[design.hullId]!.componentNum;
  const free = quads.find(([, quad]) => quad.components.length < capacity);
  const site = free ?? quads.find(([, quad]) => quad.components.some((part) => rules.components[part.type]!.maxAP > 0));
  if (!site) return design;
  const [side, quad] = site;
  const components = [...quad.components];
  if (free) {
    components.push({ id: String(components.length + 1), type: scanner.id });
  } else {
    const index = components.findIndex((part) => rules.components[part.type]!.maxAP > 0);
    components[index] = { id: components[index]!.id, type: scanner.id };
  }
  return { ...design, quads: { ...design.quads, [side]: { ...quad, components } } };
}

export function maxShipsPerPlayer(players: number) {
  return Math.floor(MAX_SIMULATOR_SHIPS / players);
}

interface SimulationOptions {
  teams?: readonly number[];
  pilots?: readonly (Pilot | undefined)[];
  opportunisticTargeting?: readonly boolean[];
  pilotVariation?: number;
  commandRadius?: number;
  identicalFleets?: boolean;
  swapStartingSides?: boolean;
  stockDesignId?: string;
  testMount?: TestMount;
  fitRadar?: boolean;
  weaponId?: string;
  playerLoadouts?: readonly { weaponId?: string; testMount?: TestMount }[];
}

export function randomBattle(rules: Rules, players: number, shipsPerPlayer: number, seed: number, options: SimulationOptions = {}): BattleRequest {
  if (!Number.isInteger(players) || players < 2 || players > MAX_PLAYERS) throw new RangeError('Choose 2 to 8 players.');
  const teams = Array.from({ length: players }, (_, index) => options.teams?.[index] ?? index + 1);
  if (teams.some((team) => !Number.isInteger(team) || team < 1 || team > MAX_PLAYERS)) throw new RangeError('Choose a valid team for each player.');
  if (new Set(teams).size < 2) throw new RangeError('Choose at least two opposing teams.');
  const limit = maxShipsPerPlayer(players);
  if (!Number.isInteger(shipsPerPlayer) || shipsPerPlayer < 1 || shipsPerPlayer > limit) {
    throw new RangeError(`Choose 1 to ${limit} ships per player for ${players} players.`);
  }

  const rng = new math.Rng(seed);
  const specs = options.stockDesignId ? STOCK_SHIPS.filter((design) => design.id === options.stockDesignId) : STOCK_SHIPS;
  if (specs.length === 0) throw new RangeError('Unknown stock ship selection.');
  const playerDesigns = Array.from({ length: players }, (_, player) => {
    const loadout = options.playerLoadouts?.[player] ?? options;
    const weapon = loadout.weaponId ? rules.weapons[loadout.weaponId] : undefined;
    if (loadout.weaponId && (!weapon || weapon.AMS)) throw new RangeError(`Player ${player + 1}: choose a valid offensive weapon.`);
    const designs = specs.flatMap((spec) => {
      const stockDesign = battleDesign(spec, rules);
      const fitted = weapon ? fitTestWeapon(stockDesign, weapon, rules) : stockDesign;
      if (!fitted) return [];
      const design = loadout.testMount ? testDesign(fitted, loadout.testMount, rules, Boolean(weapon)) : fitted;
      return [options.fitRadar ? fitRadar(design, rules) : design];
    });
    if (designs.length === 0) throw new RangeError(`Player ${player + 1}: that weapon and its ammunition do not fit the selected hull.`);
    return designs;
  });
  const droneDesigns = Object.fromEntries(stock.designs.filter((design) => design.kind === 'drone').map((spec) => [spec.id, battleDesign(spec, rules)]));
  const { battleWorldWidth, battleWorldHeight } = rules.constants;
  const radius = Math.min(battleWorldWidth, battleWorldHeight) * (0.18 + 0.018 * players);
  const offset = rng.int(0, 359);
  const columns = Math.ceil(Math.sqrt(shipsPerPlayer));
  const rows = Math.ceil(shipsPerPlayer / columns);
  const battle: BattleRequest['battle'] = {
    id: `sim-${seed}`, round: 1, seed, systemId: '1', systemName: 'Simulator', systemOwner: '0', empires: {}, ships: {}, captains: {},
  };

  const commonDesigns = playerDesigns[0]!.filter((design) => playerDesigns.every((fleet) => fleet.some((candidate) => candidate.id === design.id)));
  if (options.identicalFleets && commonDesigns.length === 0) throw new RangeError('No hull fits every player’s weapon; choose different weapons or turn off identical fleets.');
  const sharedFleet = options.identicalFleets
    ? Array.from({ length: shipsPerPlayer }, () => commonDesigns[rng.int(0, commonDesigns.length - 1)]!.id)
    : null;
  for (let player = 0; player < players; player++) {
    const empireId = String(player + 1);
    const start = options.swapStartingSides ? players - 1 - player : player;
    const angle = offset + start * 360 / players;
    const sin = math.sinDeg(angle);
    const cos = math.cosDeg(angle);
    const empire = {
      id: empireId, name: `Player ${empireId}`, color1: COLORS[player]!, color2: 'black',
      pilot: options.pilots?.[player],
      shipDesigns: {} as Record<string, Design>, droneDesigns,
    };
    const { pilot, ...classic } = empire;
    battle.empires[empireId] = {
      ...(pilot ? empire : classic),
      ...(options.opportunisticTargeting?.[player] ? { opportunisticTargeting: true } : {}),
      ...(options.pilotVariation ? { pilotVariation: options.pilotVariation } : {}),
      ...(options.commandRadius ? { commandRadius: options.commandRadius } : {}),
    };

    for (let slot = 0; slot < shipsPerPlayer; slot++) {
      const id = String(player * shipsPerPlayer + slot + 1);
      const shipDesigns = playerDesigns[player]!;
      const design = sharedFleet ? shipDesigns.find((candidate) => candidate.id === sharedFleet[slot])! : shipDesigns[rng.int(0, shipDesigns.length - 1)]!;
      empire.shipDesigns[design.id] = design;
      const across = (slot % columns - (columns - 1) / 2) * 4;
      const outward = (Math.floor(slot / columns) - (rows - 1) / 2) * 4;
      battle.ships[id] = {
        id, name: `${design.name} ${slot + 1}`, empireId, designId: design.id, captainId: id,
        fromSystem: '1', isTransport: false, currentISP: rules.shipHulls[design.hullId]!.maxISP,
        x: sin * (radius + outward) + cos * across,
        y: cos * (radius + outward) - sin * across,
        facing: (angle + 180) % 360,
        targets: [],
      };
      // Command scenarios need a rank hierarchy even when every ship has the same design.
      const experience = options.commandRadius && slot === 0 ? 10000
        : options.commandRadius && (slot - 1) % 4 === 0 ? 4000 : 1000;
      battle.captains[id] = { id, empireId, name: `Captain ${id}`, experience };
    }
  }
  const ships = Object.values(battle.ships);
  for (const ship of ships) ship.targets = ships.filter((other) => teams[Number(other.empireId) - 1] !== teams[Number(ship.empireId) - 1]).map((other) => other.id);

  return {
    protocol: PROTOCOL, rulesVersion: rules.version,
    options: { maxTicks: SIMULATOR_TICKS, keyframeInterval: 0, hashInterval: 0, record: true },
    battle,
  };
}
