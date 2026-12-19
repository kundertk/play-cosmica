// A battle in progress: setup from a request, one tick at a time, and the result at the end.
// This ties the rules modules together in the order the Python code runs them (KWorld.update and
// Ship.update). The state is plain data (see state.ts); this class only holds the rules, the random
// generator and a few helper tables built from them.
import { commandLinks } from './command.js';
import type { CommandLink } from './command.js';
import { collideMask, findContacts } from './collide.js';
import { experienceFor, takeQuadHit } from './damage.js';
import type { HitComponent } from './damage.js';
import { QUADRANTS, deriveShipStats, rankFor } from './derive.js';
import type { Quadrant, ShipStats } from './derive.js';
import { amsShot, directShot, quadrantHit, spendShot } from './fire.js';
import type { BattleRequest, BattleResult, Pilot, RangePilot, Rules } from './generated/types.js';
import type { Design } from './index.js';
import type { BattleEvent } from './events.js';
import { hashState } from './hash.js';
import { doWeCollide, targetRange, targetRotate } from './geometry.js';
import { SpatialGrid } from './grid.js';
import { ENGINE_VERSION, STATE_VERSION } from './version.js';
import { EngineError } from './errors.js';
import { Rng } from './math/index.js';
import { MISSILE_RADIUS, damageMissile, launchMissile, missileImpact, stepMissile } from './missile.js';
import type { MissileState } from './missile.js';
import { classicTurnSpeed, pilotCommand, pilotTraits } from './pilot.js';
import { availablePower, chargeBattery, lockStep, powerWeapons, regenShields } from './power.js';
import { isOutsideBorder, stepMotion } from './movement.js';
import type { BattleState, CaptainRt, ComponentRt, QuadRt, ShipRt, WeaponRt } from './state.js';
import {
  addAlternateTarget, assaultTarget, chooseMode, mayAssault, nearestTarget, newRetargetCounter, retargetDue, rotationDirection,
} from './targeting.js';
import type { TargetCandidate } from './targeting.js';
import { inRangeArc, loadAmmo, preFireCheck, weaponPosition } from './weapons.js';
import type { TargetView, WeaponShip } from './weapons.js';

/** Ids are numbers written as text; order them as numbers (and fall back to text order for anything else). */
export function compareIds(a: string, b: string): number {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Ticks between boarding rounds is this plus one. */
const ASSAULT_DELAY = 10;
/** The largest ship hull radius (for the contact search). */
const MAX_HULL_RADIUS = 1;
/** A battle without ships stops after this many ticks. */
const EMPTY_BATTLE_TICKS = 10;
const MAX_EMPIRES = 31;

const DEAD: TargetView = { alive: false, x: 0, y: 0, isAssault: false, underAssault: false };

type WeaponData = Rules['weapons'][string];

export class Battle {
  readonly rules: Rules;
  readonly request: BattleRequest;
  state: BattleState;
  private rng: Rng;
  /** Events of the tick in progress; null when nobody asked for them. */
  private events: BattleEvent[] | null = null;
  private readonly grid: SpatialGrid;
  private readonly empireIds: string[];
  private readonly interval: number;
  private readonly maxTicks: number;
  private readonly pilots: readonly (Pilot | undefined)[];
  private readonly opportunisticTargeting: readonly boolean[];
  private readonly commandRadii: readonly (number | undefined)[];
  private readonly commandEnabled: boolean;
  private commands: (CommandLink | undefined)[] = [];
  private readonly radarEnabled: boolean;

  /** Start a battle from a request, or continue one from a saved state. */
  constructor(request: BattleRequest, rules: Rules, saved?: BattleState) {
    this.request = request;
    this.rules = rules;
    this.interval = rules.constants.intervalValue;
    this.empireIds = Object.keys(request.battle.empires).sort(compareIds);
    this.commandRadii = this.empireIds.map((id) => request.battle.empires[id]!.commandRadius);
    this.commandEnabled = this.commandRadii.some((radius) => radius !== undefined);
    this.pilots = this.empireIds.map((id) => request.battle.empires[id]!.pilot);
    this.opportunisticTargeting = this.empireIds.map((id) => request.battle.empires[id]!.opportunisticTargeting === true);
    this.radarEnabled = this.pilots.some((pilot) => pilot && pilot.profile !== 'classic-turn-brake' && pilot.radarWarning && pilot.evasion !== 'off');
    if (this.empireIds.length > MAX_EMPIRES) throw new RangeError(`at most ${MAX_EMPIRES} empires can fight in one battle`);
    this.grid = new SpatialGrid(rules.constants.alternateTargetRadius + MAX_HULL_RADIUS);
    if (saved !== undefined) {
      if (saved.version !== STATE_VERSION) throw new EngineError('badRequest', `saved state has version ${saved.version}, this engine reads version ${STATE_VERSION}`);
      this.state = saved;
      this.rng = Rng.fromState(saved.rng);
      this.maxTicks = request.options.maxTicks;
    } else {
      this.rng = new Rng(request.battle.seed);
      this.state = this.create();
      this.maxTicks = this.state.ships.length === 0 ? Math.min(request.options.maxTicks, EMPTY_BATTLE_TICKS) : request.options.maxTicks;
    }
  }

  // ----------------------------------------------------------------------------------- state and events

  /** A copy of the whole state, for a keyframe. Restoring it (`new Battle(request, rules, copy)`) continues the same battle. */
  saveState(): BattleState {
    this.state.rng = this.rng.getState();
    return JSON.parse(JSON.stringify(this.state)) as BattleState;
  }

  /** Fingerprint of the state (see hash.ts). Equal fingerprints mean the same battle. */
  hash(): string {
    this.state.rng = this.rng.getState();
    return hashState(this.state);
  }

  /** Start collecting events. */
  recordEvents(): void {
    this.events = [];
  }

  /** The events of the ticks since the last call. */
  takeEvents(): BattleEvent[] {
    const events = this.events ?? [];
    if (this.events !== null) this.events = [];
    return events;
  }

  private emit(event: BattleEvent): void {
    this.events?.push(event);
  }

  // ------------------------------------------------------------------------------------------ setup

  private create(): BattleState {
    const { battle } = this.request;
    const captains: CaptainRt[] = Object.keys(battle.captains).sort(compareIds).map((key) => {
      const experience = battle.captains[key]!.experience;
      return { key, experience, rank: rankFor(experience, this.rules).rank };
    });
    const captainIndex = new Map(captains.map((c, i) => [c.key, i]));
    const shipKeys = Object.keys(battle.ships).sort(compareIds);
    const shipIndex = new Map(shipKeys.map((k, i) => [k, i]));

    // the state exists (without ships) while the ships are built, because their stats depend on their captains
    const state: BattleState = {
      version: STATE_VERSION, tick: 0, endRequested: false, ended: false, endedBy: 'allEmpiresDone', empiresDone: this.empireIds.map(() => false), assaultTick: 0,
      nextMissileId: 1, ships: [], missiles: [], captains, rng: this.rng.getState(),
      log: [
        `SHIP BATTLE ${battle.id} SUMMARY: Round:${battle.round}, On: ${battle.systemName}, Seed:${battle.seed}`,
        '===========================================================',
      ],
    };
    this.state = state;

    for (const key of shipKeys) {
      const s = battle.ships[key]!;
      const empire = this.empireIds.indexOf(s.empireId);
      const design = battle.empires[s.empireId]!.shipDesigns[s.designId]!;
      const missing: Record<string, Set<string>> = {};
      for (const [q, ids] of Object.entries(s.missingComponents ?? {})) missing[q] = new Set(ids);
      const ship = this.buildShip({
        key, name: `${design.name}-${key}`, design, designEmpire: empire, empire, captain: captainIndex.get(s.captainId)!,
        isTransport: s.isTransport, isDrone: false, carrier: null, fromSystem: s.fromSystem, x: s.x, y: s.y, facing: s.facing,
        currentISP: s.currentISP, missing,
      });
      ship.targets = s.targets.map((t) => shipIndex.get(t)!);
      const variation = battle.empires[s.empireId]!.pilotVariation ?? 0;
      if (variation > 0) ship.pilotTraits = pilotTraits(battle.seed, state.ships.length, variation);
      state.ships.push(ship);
    }
    const ships = state.ships;

    // who is friendly with whom: every empire that has a ship this ship is not set to attack
    const empireOfShip = ships.map((s) => s.empire);
    for (const ship of ships) ship.collideMask = collideMask(new Set(ship.targets), empireOfShip);
    for (let i = 0; i < ships.length; i++) this.begin(i);
    return state;
  }

  /** Build a ship (or drone) with full shields and armor and every part of its design that is not in `missing`. */
  private buildShip(a: {
    key: string; name: string; design: Design; designEmpire: number; empire: number; captain: number; isTransport: boolean; isDrone: boolean;
    carrier: number | null; fromSystem: string; x: number; y: number; facing: number; currentISP: number | null; missing: Record<string, Set<string>>;
  }): ShipRt {
    const { rules } = this;
    const hull = (a.isDrone ? rules.droneHulls : rules.shipHulls)[a.design.hullId]!;
    const quads = {} as Record<Quadrant, QuadRt>;
    for (const q of QUADRANTS) {
      const designQuad = a.design.quads[q];
      const comps: ComponentRt[] = (designQuad?.components ?? [])
        .filter((c) => !a.missing[q]?.has(c.id))
        .sort((p, r) => compareIds(p.id, r.id))
        .map((c) => {
          const data = rules.components[c.type]!;
          return { id: c.id, type: c.type, weaponId: c.weaponId ?? null, hp: data.maxHP, maxHp: data.maxHP, amount: data.maxAmmo };
        });
      quads[q] = { currentSP: 0, currentAP: 0, typeAP: '', maxSP: 0, genSP: 0, maxAP: 0, components: comps };
    }
    const ship: ShipRt = {
      key: a.key, name: a.name, designId: a.design.id, designEmpire: a.designEmpire, hullAbr: hull.abr, empire: a.empire, captain: a.captain,
      isDrone: a.isDrone, carrier: a.carrier, isTransport: a.isTransport, isAssault: false, alive: true, fromSystem: a.fromSystem,
      x: a.x, y: a.y, facing: a.facing, currentAccel: 0, accel: 0, rotation: 0, dRotation: 0, mode: 'close', radius: 0, externalRadius: 0, range: 0,
      collideMask: 0, currentISP: a.currentISP ?? hull.maxISP, maxISP: hull.maxISP, power: 0, maxBattery: 0, battery: 0, allPowered: false,
      assaultStrength: 0, quads, weapons: [], active: [], ams: [], ready: [], targets: [], targetsOwner: null, alternateTargets: [], amsTargets: [],
      shipsTargetingMe: [], drones: [], currentTarget: null, retarget: newRetargetCounter(0), underAssault: false, currentAssault: 0,
      finishedAssault: false, takenOverBy: null,
    };
    // the weapons come from the derived stats (their positions and lock times)
    const stats = this.derive(ship);
    ship.weapons = stats.weapons.map((w): WeaponRt => {
      const data = rules.weapons[w.type]!;
      return {
        key: w.key, quad: w.quad, id: w.id, type: w.type, droneDesignId: w.droneDesignId, launched: false,
        operational: w.operational, ams: data.AMS === 1, needsAmmo: data.ammo === 1, ammoLoaded: false, availAmmo: 0,
        power: 0, maxPower: data.maxPower, lock: 0, maxLock: w.maxLock, target: null, direction: w.direction, distance: w.distance,
        facing: w.facing, range: data.range, arc: data.arc,
      };
    });
    this.applyStats(ship, stats);
    for (const q of QUADRANTS) {
      quads[q].currentSP = quads[q].maxSP;
      quads[q].currentAP = quads[q].maxAP;
    }
    return ship;
  }

  /** The ship's design and what it has lost, run through the derived-stats rules. */
  private derive(ship: ShipRt): ShipStats {
    const design = this.designOf(ship);
    const missingComponents: Partial<Record<Quadrant, string[]>> = {};
    const damagedComponents: Partial<Record<Quadrant, string[]>> = {};
    for (const q of QUADRANTS) {
      const present = new Map(ship.quads[q].components.map((c) => [c.id, c]));
      const lost: string[] = [];
      for (const c of design.quads[q]?.components ?? []) if (!present.has(c.id)) lost.push(c.id);
      if (lost.length > 0) missingComponents[q] = lost;
      const hurt = ship.quads[q].components.filter((c) => c.hp < c.maxHp).map((c) => c.id);
      if (hurt.length > 0) damagedComponents[q] = hurt;
    }
    return deriveShipStats({
      ship: { currentISP: ship.currentISP, isTransport: ship.isTransport, missingComponents, damagedComponents },
      design, rules: this.rules, experience: this.captainOf(ship).experience, drone: ship.isDrone,
    });
  }

  /** The design a ship was built from (the first owner's list, whatever empire it fights for now). */
  designOf(ship: ShipRt): Design {
    const empire = this.request.battle.empires[this.empireIds[ship.designEmpire]!]!;
    return (ship.isDrone ? empire.droneDesigns : empire.shipDesigns)[ship.designId]!;
  }

  private captainOf(ship: ShipRt): CaptainRt {
    return this.state.captains[ship.captain]!;
  }

  private rankMods(ship: ShipRt): Record<string, number> {
    return this.rules.constants.rankMods[this.captainOf(ship).rank]!;
  }

  /** Copy derived values onto the ship (everything except what changes during the battle). */
  private applyStats(ship: ShipRt, stats: ShipStats): void {
    ship.accel = stats.accel;
    ship.rotation = stats.rotation;
    if (this.radarEnabled) ship.pilotRadar = stats.radar;
    ship.power = stats.power;
    ship.maxBattery = stats.maxBattery;
    ship.radius = stats.radius;
    ship.isAssault = stats.isAssault;
    ship.assaultStrength = stats.assaultStrength;
    for (const q of QUADRANTS) {
      const s = stats.quads[q];
      const rt = ship.quads[q];
      rt.maxSP = s.maxSP;
      rt.genSP = s.genSP;
      rt.maxAP = s.maxAP;
      rt.typeAP = s.typeAP;
    }
    const byKey = new Map(stats.weapons.map((w) => [w.key, w]));
    for (const w of ship.weapons) {
      const s = byKey.get(w.key)!;
      w.operational = s.operational && !w.launched;
      w.maxLock = s.maxLock;
    }
    this.setWeaponStatus(ship);
    // the preferred fighting distance is that of the longest range working weapon
    if (ship.active.length > 0) ship.range = ship.weapons[ship.active[0]!]!.range;
    else {
      ship.range = stats.range;
      ship.mode = 'escape';
    }
  }

  /** What changes when a ship's parts or structure change: derived values are worked out again. */
  private restat(ship: ShipRt): void {
    this.applyStats(ship, this.derive(ship));
  }

  /**
   * Sort the working weapons: direct weapons by range, longest first (equal ranges keep their order),
   * and anti-missile weapons. A drone ignores anti-missile weapons and does not check that a weapon works.
   */
  private setWeaponStatus(ship: ShipRt): void {
    ship.ready = [];
    ship.active = [];
    ship.ams = [];
    ship.externalRadius = ship.radius;
    ship.weapons.forEach((w, i) => {
      if (ship.isDrone ? w.ams : !w.operational) return;
      if (w.ams) {
        ship.ams.push(i);
        ship.externalRadius = Math.max(ship.externalRadius, w.range);
      } else {
        let at = ship.active.length;
        for (let k = 0; k < ship.active.length; k++) {
          if (ship.weapons[ship.active[k]!]!.range < w.range) {
            at = k;
            break;
          }
        }
        ship.active.splice(at, 0, i);
      }
    });
  }

  private weaponData(w: WeaponRt): WeaponData {
    return this.rules.weapons[w.type]!;
  }

  /** The ammunition stores a weapon draws from: parts on the ship named after the weapon plus "A", fore to star. */
  private ammoPools(ship: ShipRt, w: WeaponRt): ComponentRt[] {
    const abr = `${this.weaponData(w).abr}A`;
    const pools: ComponentRt[] = [];
    for (const q of QUADRANTS) for (const c of ship.quads[q].components) if (this.rules.components[c.type]!.abr === abr) pools.push(c);
    return pools;
  }

  /** The start of the battle for a ship: its search counter, ammunition and batteries. */
  private begin(index: number): void {
    const ship = this.state.ships[index]!;
    const baseGoal = this.rankMods(ship)['retarget']!;
    const traits = ship.pilotTraits;
    const goal = traits ? Math.round(baseGoal * traits.response) : baseGoal;
    ship.retarget = { count: traits ? goal - Math.floor(goal * traits.delay) : goal, goal };
    for (const list of [ship.active, ship.ams]) {
      for (const i of list) {
        const w = ship.weapons[i]!;
        const data = this.weaponData(w);
        if (data.missile !== '' || (data.direct !== '' && data.ammo === 1)) loadAmmo(w, this.ammoPools(ship, w));
      }
    }
    ship.battery = ship.maxBattery;
  }

  // -------------------------------------------------------------------------------------------- tick

  /** Run one tick. Returns false when the battle is over (nothing was simulated then). */
  step(): boolean {
    const s = this.state;
    if (s.ended) return false;
    if (s.endRequested) {
      s.ended = true;
      s.endedBy = 'allEmpiresDone';
      return false;
    }
    if (s.tick >= this.maxTicks) {
      s.ended = true;
      s.endedBy = 'maxTicks';
      return false;
    }
    s.tick += 1;
    this.collide();
    if (this.commandEnabled) {
      this.commands = commandLinks(s.ships, this.commandRadii, (ship) => {
        const { experience } = this.captainOf(ship);
        return { rank: rankFor(experience, this.rules).rankId, experience };
      });
    }
    for (let i = 0; i < s.ships.length; i++) if (s.ships[i]!.alive) this.updateShip(i);
    for (const m of s.missiles) if (m.alive) this.updateMissile(m);
    s.missiles = s.missiles.filter((m) => m.alive);
    if (s.assaultTick === ASSAULT_DELAY) {
      s.assaultTick = 0;
      this.processAssaults();
    } else s.assaultTick += 1;
    s.rng = this.rng.getState();
    return true;
  }

  private log(line: string): void {
    this.state.log.push(line);
  }

  // -------------------------------------------------------------------------------------- collisions

  private collide(): void {
    const s = this.state;
    findContacts(s.ships, this.grid, this.rules.constants.alternateTargetRadius, MAX_HULL_RADIUS, {
      before: (i) => this.missilesAgainstShip(i),
      retarget: (i, j) => addAlternateTarget(s.ships[i]!.alternateTargets, j),
      touch: (i, j) => {
        const ship = s.ships[i]!;
        const other = s.ships[j]!;
        const me = { isAssault: ship.isAssault, underAssault: ship.underAssault, target: ship.currentTarget };
        if (mayAssault(me, { index: j, isAssault: other.isAssault, underAssault: other.underAssault })) this.setupAssaultBattle(i, j);
      },
    });
  }

  private missilesAgainstShip(i: number): void {
    const ship = this.state.ships[i]!;
    for (const m of this.state.missiles) {
      if (!m.alive || (ship.collideMask & ~m.shooterMask) === 0) continue;
      if (!doWeCollide(ship.x, ship.y, ship.externalRadius, m.x, m.y, MISSILE_RADIUS)) continue;
      // inside the range of its anti-missile guns: they get to shoot at it
      if (ship.ams.length === 0) ship.amsTargets = [];
      else if (!ship.amsTargets.includes(m.id)) ship.amsTargets.push(m.id);
      if (doWeCollide(ship.x, ship.y, ship.radius, m.x, m.y, MISSILE_RADIUS)) this.missileHits(m, i);
    }
  }

  private missileHits(m: MissileState, shipIndex: number): void {
    const ship = this.state.ships[shipIndex]!;
    if (!ship.alive) return;
    const impact = missileImpact(m, ship, this.rules.constants.missileHitDroneMultiplier);
    this.takeHit(shipIndex, impact.damage, m.damageType, impact.position, m.shooter);
    m.alive = false;
    this.emit({ k: 'missileEnd', missile: m.id, why: 'hit', ship: shipIndex });
  }

  // ----------------------------------------------------------------------------------------- missiles

  private missileById(id: number): MissileState | undefined {
    return this.state.missiles.find((m) => m.id === id);
  }

  private missileView(id: number): TargetView {
    const m = this.missileById(id);
    return m === undefined || !m.alive ? DEAD : { alive: true, x: m.x, y: m.y, isAssault: false, underAssault: false };
  }

  private updateMissile(m: MissileState): void {
    stepMissile(m, this.interval, this.state.ships[m.target]!);
    if (!m.alive) this.emit({ k: 'missileEnd', missile: m.id, why: 'burnout' });
  }

  // ------------------------------------------------------------------------------------------- ships

  private updateShip(i: number): void {
    const ship = this.state.ships[i]!;
    if (ship.underAssault || !ship.alive) return;
    const retarget = retargetDue(ship.retarget);
    const command = this.commands[i];
    const orderedTarget = command?.target;
    const leader = command && this.state.ships[command.leader]!;
    if (leader && leader.alive && leader.empire === ship.empire && orderedTarget != null
      && this.state.ships[orderedTarget]?.alive && ship.targets.includes(orderedTarget)) {
      if (ship.currentTarget !== orderedTarget || retarget) {
        this.reporting(i, () => { ship.currentTarget = orderedTarget; });
        this.setMode(i);
      }
    } else if (retarget) {
      this.setCurrentTarget(i);
      this.setMode(i);
    }
    this.updateWeapons(i);

    let avail = availablePower(ship.battery, ship.power, this.interval);
    ship.battery = 0;
    avail = regenShields(QUADRANTS.map((q) => ship.quads[q]), avail, this.rankMods(ship)['kWtoSPfactor']!);
    avail = powerWeapons(ship.weapons, avail, ship);
    for (const list of [ship.active, ship.ams]) {
      for (const k of list) {
        const w = ship.weapons[k]!;
        const alive = w.target !== null && this.targetView(w, w.target).alive;
        w.lock = lockStep(w.lock, w.maxLock, this.interval, w.operational, alive);
      }
    }
    ship.battery = chargeBattery(avail, ship.maxBattery);

    if (ship.ready.length > 0) {
      for (const k of ship.ready) this.fire(i, ship.weapons[k]!);
      ship.ready = [];
    }
    const desiredSpeed = this.steer(i, ship);
    stepMotion(ship, this.interval, this.rules.constants.battleWorldWidth, this.rules.constants.battleWorldHeight,
      desiredSpeed * (ship.pilotTraits?.speed ?? 1));
  }

  private targetView(w: WeaponRt, id: number): TargetView {
    return w.ams ? this.missileView(id) : this.state.ships[id]!;
  }

  private updateWeapons(i: number): void {
    const ship = this.state.ships[i]!;
    this.setWeaponStatus(ship);
    const view: WeaponShip = { x: ship.x, y: ship.y, facing: ship.facing, target: ship.currentTarget, alternateTargets: ship.alternateTargets };
    const lookShip = (id: number): TargetView => this.state.ships[id]!;
    for (const k of ship.active) {
      const w = ship.weapons[k]!;
      if (preFireCheck(view, w, ship.amsTargets, () => this.ammoPools(ship, w), lookShip)) ship.ready.push(k);
    }
    ship.alternateTargets = [];
    if (ship.amsTargets.length > 0) {
      const amsView: WeaponShip = { ...view, alternateTargets: [] };
      for (const k of ship.ams) {
        const w = ship.weapons[k]!;
        if (preFireCheck(amsView, w, ship.amsTargets, () => this.ammoPools(ship, w), (id) => this.missileView(id))) ship.ready.push(k);
      }
      ship.amsTargets = [];
    }
  }

  private steer(index: number, ship: ShipRt): number {
    const target = ship.currentTarget === null ? null : this.state.ships[ship.currentTarget]!;
    const lead = ship.active[0];
    const weapon = lead === undefined ? undefined : ship.weapons[lead];
    const outsideBorder = isOutsideBorder(ship.x, ship.y, this.rules.constants.battleWorldWidth, this.rules.constants.battleWorldHeight);
    const pilot = this.pilots[ship.empire];
    const command = this.commands[index];
    const leader = command && this.state.ships[command.leader]!;
    if (leader?.alive && leader.empire === ship.empire && !outsideBorder && ship.mode === 'close'
      && targetRange(ship.x, ship.y, leader.x, leader.y) > this.commandRadii[ship.empire]! * 0.5) {
      ship.dRotation = targetRotate(ship.x, ship.y, leader.x, leader.y, ship.facing);
      return ship.accel;
    }
    if (pilot && pilot.profile !== 'classic-turn-brake' && !ship.isDrone && !ship.isAssault && !outsideBorder && (ship.mode === 'close' || ship.mode === 'engage') && target?.alive && weapon) {
      const command = pilotCommand(pilot, {
        ship, target, weapon, interval: this.interval, distance: targetRange(ship.x, ship.y, target.x, target.y),
        evading: this.shouldEvade(index, ship, pilot), rangeScale: ship.pilotTraits?.range,
      });
      ship.dRotation = command.turn;
      return command.speed;
    }

    const steering = {
      x: ship.x, y: ship.y, facing: ship.facing, outsideBorder, mode: ship.mode, target,
      weaponFacing: weapon === undefined ? null : (ship.facing + weapon.facing) % 360,
    };
    ship.dRotation = rotationDirection(steering);
    if (pilot?.profile === 'classic-turn-brake' && !ship.isDrone && ship.rotation > 0) {
      return classicTurnSpeed(steering, ship.accel, ship.dRotation, pilot.turnSpeed);
    }
    return ship.accel;
  }

  private shouldEvade(index: number, ship: ShipRt, pilot: RangePilot): boolean {
    if (pilot.evasion === 'off') return false;
    if (ship.lastShotAt !== undefined && (this.state.tick - ship.lastShotAt) * this.interval <= 1) return true;

    const warning = pilot.radarWarning ? Math.min(2.5, 0.65 + (ship.pilotRadar ?? 0) * 0.18) : 0.65;
    if (this.state.missiles.some((m) => m.alive && m.target === index && targetRange(ship.x, ship.y, m.x, m.y) <= m.speed * warning)) return true;
    if (pilot.evasion !== 'threatened') return false;
    for (const enemyIndex of ship.targets) {
      const enemy = this.state.ships[enemyIndex]!;
      if (!enemy.alive || enemy.currentTarget !== index || enemy.underAssault) continue;
      for (const weaponIndex of enemy.active) {
        if (inRangeArc(enemy, enemy.weapons[weaponIndex]!, ship) > 0) return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------------------------------- targeting

  /** The list of ships this ship may attack. A drone shares its carrier's list. */
  private targetsOf(ship: ShipRt): number[] {
    return ship.targetsOwner === null ? ship.targets : this.state.ships[ship.targetsOwner]!.targets;
  }

  private candidates(ship: ShipRt): { ids: number[]; views: TargetCandidate[] } {
    const ids = this.targetsOf(ship);
    return {
      ids,
      views: ids.map((id) => {
        const t = this.state.ships[id]!;
        return { alive: t.alive, x: t.x, y: t.y, hullAbr: t.hullAbr, isAssault: t.isAssault, isTransport: t.isTransport, underAssault: t.underAssault, isDrone: t.isDrone };
      }),
    };
  }

  private shipsUnderAssault(): boolean {
    return this.state.ships.some((s) => s.underAssault && s.alive);
  }

  /** Run a change to a ship's target or mode and report it when something changed. */
  private reporting(i: number, change: () => void): void {
    const ship = this.state.ships[i]!;
    const [target, mode] = [ship.currentTarget, ship.mode];
    change();
    if (ship.currentTarget !== target || ship.mode !== mode) this.emit({ k: 'target', ship: i, target: ship.currentTarget, mode: ship.mode });
  }

  private setCurrentTarget(i: number): void {
    this.reporting(i, () => this.chooseTarget(i));
  }

  private chooseTarget(i: number): void {
    const ship = this.state.ships[i]!;
    const { ids, views } = this.candidates(ship);
    if (ship.isAssault) {
      if (ship.underAssault) return;
      const k = assaultTarget(ship.x, ship.y, views);
      if (k !== -1) ship.currentTarget = ids[k]!;
      return;
    }
    // Prefer a target a working gun can already bear on. Keep the current
    // target if it still qualifies to avoid jitter between equally good shots.
    let k = -1;
    if (this.opportunisticTargeting[ship.empire] && !ship.isDrone) {
      const shootable = views.map((view) => view.alive && !(view.underAssault && !view.isAssault) && ship.active.some((index) => {
        const weapon = ship.weapons[index]!;
        return weapon.operational && (!weapon.needsAmmo || weapon.ammoLoaded || weapon.availAmmo > 0)
          && inRangeArc(ship, weapon, view) !== 0;
      }));
      const current = ship.currentTarget === null ? -1 : ids.indexOf(ship.currentTarget);
      if (current !== -1 && shootable[current]) k = current;
      else k = nearestTarget(ship.x, ship.y, ship.hullAbr,
        views.map((view, index) => ({ ...view, alive: view.alive && shootable[index]! })), this.rules.constants.targetPreference);
    }
    // Otherwise keep the existing preferred-hull / nearest-target behavior.
    if (k === -1) k = nearestTarget(ship.x, ship.y, ship.hullAbr, views, this.rules.constants.targetPreference);
    if (k === -1) {
      if (!this.shipsUnderAssault()) this.empireDone(ship.empire);
      // nothing left to shoot at, and it was supposed to have enemies: the battle is over
      if ((ids.length > 0 || ship.takenOverBy !== null) && !this.shipsUnderAssault()) this.state.endRequested = true;
      else if (ids.length === 0 && ship.takenOverBy === null) ship.currentTarget = null;
    } else if (ship.currentTarget !== ids[k]) ship.currentTarget = ids[k]!;
  }

  /** An empire says it has nothing more to shoot at; the battle ends when all of them say so. */
  private empireDone(empire: number): void {
    this.state.empiresDone[empire] = true;
    if (this.state.empiresDone.every(Boolean)) this.state.endRequested = true;
  }

  private setMode(i: number): void {
    this.reporting(i, () => this.chooseMode(i));
  }

  private chooseMode(i: number): void {
    const ship = this.state.ships[i]!;
    const target = ship.currentTarget === null ? null : this.state.ships[ship.currentTarget]!;
    ship.mode = chooseMode({
      hasTarget: target !== null, finishedAssault: ship.finishedAssault, isAssault: ship.isAssault, canEscape: !ship.isDrone,
      activeWeapons: ship.active.length, currentISP: ship.currentISP, maxISP: ship.maxISP,
      retreatStructure: ship.pilotTraits?.retreat,
      targetRange: target === null ? 0 : targetRange(ship.x, ship.y, target.x, target.y),
      range: ship.range * (ship.pilotTraits?.range ?? 1),
    });
  }

  // ----------------------------------------------------------------------------------------- firing

  private fire(i: number, w: WeaponRt): void {
    const ship = this.state.ships[i]!;
    const data = this.weaponData(w);
    spendShot(w);
    ship.allPowered = false;
    if (w.droneDesignId !== '') this.fireDrone(i, w);
    else if (data.direct !== '') {
      if (data.AMS === 1) this.fireAms(i, w, data);
      else this.fireDirect(i, w, data);
    } else if (data.missile !== '') this.fireMissile(i, w, data);
  }

  private fireDirect(i: number, w: WeaponRt, data: WeaponData): void {
    const ship = this.state.ships[i]!;
    const target = this.state.ships[w.target!]!;
    const pilot = this.pilots[target.empire];
    const evasion = pilot && pilot.profile !== 'classic-turn-brake' ? pilot.evasion : undefined;
    if (evasion && evasion !== 'off' && !target.isDrone && !target.isAssault) target.lastShotAt = this.state.tick;
    const mods = this.rankMods(ship);
    const result = directShot(this.rng, mods['toHit']!, mods['droneDodge']!, target.isDrone, ship.isDrone);
    this.emit({ k: 'shot', ship: i, weapon: w.key, target: w.target!, result });
    if (result !== 'hit') return;
    this.takeHit(w.target!, data.damage, data.direct as 'energy' | 'impact', quadrantHit(ship, target), i);
  }

  private fireAms(i: number, w: WeaponRt, data: WeaponData): void {
    const ship = this.state.ships[i]!;
    const missile = this.missileById(w.target!);
    const hit = amsShot(this.rng, this.rankMods(ship)['toHit']!) && missile !== undefined && missile.alive;
    this.emit({ k: 'ams', ship: i, weapon: w.key, missile: w.target!, hit });
    if (hit) {
      damageMissile(missile!, data.damage);
      if (!missile!.alive) this.emit({ k: 'missileEnd', missile: missile!.id, why: 'shot' });
    }
  }

  private fireMissile(i: number, w: WeaponRt, data: WeaponData): void {
    const ship = this.state.ships[i]!;
    const target = this.state.ships[w.target!]!;
    const [x, y] = weaponPosition(ship, w);
    this.emit({ k: 'launch', ship: i, weapon: w.key, missile: this.state.nextMissileId, target: w.target! });
    this.state.missiles.push(launchMissile({
      id: this.state.nextMissileId++, shooter: i, shooterMask: ship.collideMask, target: w.target!, x, y, targetX: target.x, targetY: target.y,
      damage: data.damage, damageType: data.missile as 'energy' | 'impact', speed: data.speed * this.rankMods(ship)['missileSpeed']!,
      trackingSeconds: data.tracking, hp: data.ammoHP,
    }));
  }

  private fireDrone(i: number, w: WeaponRt): void {
    const carrier = this.state.ships[i]!;
    w.operational = false;
    w.launched = true;
    const empire = this.request.battle.empires[this.empireIds[carrier.empire]!]!;
    const design = empire.droneDesigns[w.droneDesignId]!;
    const [x, y] = weaponPosition(carrier, w);
    const index = this.state.ships.length;
    const key = String(this.state.ships.reduce((m, s) => Math.max(m, Number(s.key) || 0), 0) + 1);
    const drone = this.buildShip({
      key, name: `${design.name}-${key}`, design, designEmpire: carrier.empire, empire: carrier.empire, captain: carrier.captain,
      isTransport: false, isDrone: true, carrier: i, fromSystem: carrier.fromSystem, x, y, facing: carrier.facing, currentISP: null, missing: {},
    });
    drone.targetsOwner = i;
    drone.collideMask = carrier.collideMask;
    this.state.ships.push(drone);
    carrier.drones.push(index);
    this.emit({ k: 'drone', ship: i, drone: index });
    // enemies may shoot at it
    for (const t of this.targetsOf(carrier)) this.state.ships[t]!.targets.push(index);
    this.begin(index);
  }

  // ------------------------------------------------------------------------------------------ damage

  private addExperience(captain: number, amount: number): void {
    const c = this.state.captains[captain]!;
    c.experience += amount;
    c.rank = rankFor(c.experience, this.rules).rank;
  }

  private takeHit(index: number, amount: number, type: 'energy' | 'impact', position: Quadrant, enemy: number): void {
    const ship = this.state.ships[index]!;
    const quad = ship.quads[ship.isDrone ? 'fore' : position];
    const layer = quad.currentSP > 0 ? 'shield' : quad.currentAP > 0 ? 'armor' : 'hull';
    const outcome = takeQuadHit(quad, quad.components as HitComponent[], ship.currentISP, amount, type, this.rules.constants);
    // captains on both sides learn from damage that gets through (drones give none)
    const experience = experienceFor(outcome.throughDefences);
    if (!ship.isDrone && experience > 0) {
      this.addExperience(ship.captain, experience);
      this.addExperience(this.state.ships[enemy]!.captain, experience);
    }
    this.emit({ k: 'hit', ship: index, quad: ship.isDrone ? 'fore' : position, amount, through: outcome.throughDefences, lost: outcome.removed, layer });
    if (outcome.componentsHit) this.restat(ship);
    if (outcome.destroyed) {
      this.destroyShip(index);
    } else if (outcome.structureDamage > 0) {
      ship.currentISP -= outcome.structureDamage;
      this.restat(ship);
    }
  }

  private destroyShip(index: number): void {
    const ship = this.state.ships[index]!;
    if (!ship.alive) return;
    ship.alive = false;
    this.emit({ k: 'destroyed', ship: index });
    if (ship.isDrone) {
      const carrier = this.state.ships[ship.carrier!]!;
      carrier.drones = carrier.drones.filter((d) => d !== index);
      this.log(`DRONE:${ship.name} DESTROYED, Count:${this.state.tick}`);
      return;
    }
    for (const d of [...ship.drones]) this.destroyShip(d);
    if (ship.underAssault) this.cancelAssault(index);
    this.log(`SHIP:${ship.name} DESTROYED, Count:${this.state.tick}`);
  }

  // ----------------------------------------------------------------------------------------- boarding

  private setupAssaultBattle(assaultIndex: number, otherIndex: number): void {
    const assault = this.state.ships[assaultIndex]!;
    const other = this.state.ships[otherIndex]!;
    assault.underAssault = true;
    other.underAssault = true;
    assault.currentAssault = assault.assaultStrength;
    other.currentAssault = other.assaultStrength;
    this.emit({ k: 'board', assault: assaultIndex, ship: otherIndex, assaultMarines: assault.currentAssault, defenderMarines: other.currentAssault });
    this.tellNewFriendsToStopTargeting(otherIndex, assault.empire);
  }

  /** Ships of the boarding empire stop shooting at the ship being boarded. */
  private tellNewFriendsToStopTargeting(index: number, empire: number): void {
    const ship = this.state.ships[index]!;
    ship.shipsTargetingMe = [];
    this.state.ships.forEach((s, id) => {
      if (s.empire !== empire) return;
      const list = this.targetsOf(s);
      const at = list.indexOf(index);
      if (at !== -1) {
        list.splice(at, 1);
        ship.shipsTargetingMe.push(id);
      }
      s.alternateTargets = s.alternateTargets.filter((t) => t !== index);
      if (s.currentTarget === index) this.setCurrentTarget(id);
    });
  }

  private tellEnemiesToTargetMeAgain(index: number): void {
    const ship = this.state.ships[index]!;
    for (const id of ship.shipsTargetingMe) {
      const list = this.targetsOf(this.state.ships[id]!);
      if (!list.includes(index)) list.push(index);
    }
    ship.shipsTargetingMe = [];
  }

  private processAssaults(): void {
    const ships = this.state.ships;
    for (let i = 0; i < ships.length; i++) {
      const assault = ships[i]!;
      if (!assault.alive || !assault.isAssault || !assault.underAssault || assault.currentTarget === null) continue;
      const other = ships[assault.currentTarget]!;
      if (other.alive && other.underAssault) this.processAssault(i, assault.currentTarget);
    }
  }

  /**
   * One round of boarding. A side with no marines left loses. Otherwise a 50 % roll decides which
   * side loses one marine. (Python compared the marines left with exactly 0, so a side with a
   * fractional strength could go negative and the boarding never ended.)
   */
  private processAssault(assaultIndex: number, otherIndex: number): void {
    const assault = this.state.ships[assaultIndex]!;
    const other = this.state.ships[otherIndex]!;
    if (assault.currentAssault <= 0) this.endAssault(assaultIndex, otherIndex, otherIndex);
    else if (other.currentAssault <= 0) this.endAssault(assaultIndex, otherIndex, assaultIndex);
    else {
      if (this.rng.d100() <= 50) other.currentAssault -= 1;
      else assault.currentAssault -= 1;
      this.emit({ k: 'boardRound', assault: assaultIndex, ship: otherIndex, assaultMarines: assault.currentAssault, defenderMarines: other.currentAssault });
    }
  }

  private endAssault(assaultIndex: number, otherIndex: number, winner: number): void {
    this.emit({ k: 'boardEnd', assault: assaultIndex, ship: otherIndex, winner });
    this.cancelAssault(assaultIndex);
    this.state.ships[assaultIndex]!.finishedAssault = true;
    if (winner === assaultIndex) this.switchShipOwner(otherIndex, assaultIndex);
    else this.switchShipOwner(assaultIndex, otherIndex);
  }

  private cancelAssault(index: number): void {
    const ships = this.state.ships;
    const me = ships[index]!;
    let assaultIndex: number;
    let otherIndex: number | null;
    if (me.isAssault) {
      assaultIndex = index;
      otherIndex = me.currentTarget;
    } else {
      otherIndex = index;
      assaultIndex = ships.findIndex((s) => s.isAssault && s.currentTarget === index && s.underAssault);
    }
    if (otherIndex === null || assaultIndex === -1) return;
    for (const k of [otherIndex, assaultIndex]) {
      const s = ships[k]!;
      s.underAssault = false;
      this.reporting(k, () => { s.currentTarget = null; });
      if (s.alive) {
        this.restat(s);
        if (retargetDue(s.retarget)) {
          this.setCurrentTarget(k);
          this.setMode(k);
        }
      }
    }
    this.tellEnemiesToTargetMeAgain(otherIndex);
  }

  private switchShipOwner(losingIndex: number, winningIndex: number): void {
    const ships = this.state.ships;
    const losing = ships[losingIndex]!;
    const winning = ships[winningIndex]!;
    losing.takenOverBy = winning.empire;
    this.emit({ k: 'takeover', ship: losingIndex, by: winning.empire });
    this.log(`SHIP:${losing.name} TAKEN OVER by empire ${this.empireIds[winning.empire]}, Count:${this.state.tick}`);

    // the ship's drones keep the list they have; the ship gets a copy of the winner's
    for (const d of losing.drones) {
      const drone = ships[d]!;
      drone.targets = [...losing.targets];
      drone.targetsOwner = null;
    }
    const winnerTargets = this.targetsOf(winning);
    const at = winnerTargets.indexOf(losingIndex);
    if (at !== -1) winnerTargets.splice(at, 1);
    losing.targets = [...this.targetsOf(winning)];
    losing.targetsOwner = null;
    losing.shipsTargetingMe = [];
    this.copyWhoTargetsMe(losingIndex, winningIndex);

    losing.empire = winning.empire;
    losing.alternateTargets = [];
    losing.collideMask = winning.collideMask;
    this.setCurrentTarget(losingIndex);
  }

  /** Everyone who targeted the winner now targets the captured ship, and nobody targets it for its old side. */
  private copyWhoTargetsMe(losingIndex: number, winningIndex: number): void {
    const ships = this.state.ships;
    for (const s of ships) {
      const list = this.targetsOf(s);
      const at = list.indexOf(losingIndex);
      if (at !== -1) list.splice(at, 1);
      s.alternateTargets = s.alternateTargets.filter((t) => t !== losingIndex);
    }
    ships.forEach((s, id) => {
      const list = this.targetsOf(s);
      if (list.includes(winningIndex)) list.push(losingIndex);
      if (s.alternateTargets.includes(winningIndex)) s.alternateTargets.push(losingIndex);
      if (s.currentTarget === losingIndex) this.setCurrentTarget(id);
    });
  }

  // ----------------------------------------------------------------------------------------- results

  /** Component ids per quadrant that are not on the ship (lost before or during the battle). */
  missingComponents(ship: ShipRt): Partial<Record<Quadrant, string[]>> {
    const design = this.designOf(ship);
    const out: Partial<Record<Quadrant, string[]>> = {};
    for (const q of QUADRANTS) {
      const present = new Set(ship.quads[q].components.map((c) => c.id));
      const lost = (design.quads[q]?.components ?? []).filter((c) => !present.has(c.id)).map((c) => c.id);
      if (lost.length > 0) out[q] = lost;
    }
    return out;
  }

  /** The effects of the battle for the game server. Drones are not listed: they exist only inside the battle. */
  result(): BattleResult {
    const { battle } = this.request;
    const state = this.state;
    const ships: BattleResult['ships'] = {};
    for (const ship of state.ships) {
      if (ship.isDrone) continue;
      const missing = this.missingComponents(ship);
      ships[ship.key] = {
        alive: ship.alive,
        takenOverBy: ship.takenOverBy === null ? '' : this.empireIds[ship.takenOverBy]!,
        currentISP: ship.currentISP,
        ...(Object.keys(missing).length > 0 ? { missingComponents: missing as Record<string, string[]> } : {}),
      };
    }
    const captains: BattleResult['captains'] = {};
    for (const c of state.captains) captains[c.key] = { experience: c.experience };
    return {
      protocol: 1, battleId: battle.id, ticks: state.tick, endedBy: state.endedBy, log: state.log, ships, captains, finalHash: this.hash(), engineVersion: ENGINE_VERSION,
    };
  }

  /** How much of the ship is left, 0 to 100: its structure times the share of its parts still on board. */
  shipStrength(ship: ShipRt): number {
    const design = this.designOf(ship);
    let parts = 0;
    let designParts = 0;
    for (const q of QUADRANTS) {
      parts += ship.quads[q].components.length;
      designParts += design.quads[q]?.components.length ?? 0;
    }
    return designParts === 0 ? 0 : (ship.currentISP / ship.maxISP) * (parts / designParts) * 100;
  }

  /** Rounds a weapon has: the one in the chamber plus those in the ship's stores. */
  weaponAmmo(ship: ShipRt, w: WeaponRt): number {
    return (w.ammoLoaded ? 1 : 0) + this.ammoPools(ship, w).reduce((sum, c) => sum + c.amount, 0);
  }

  empireIdOf(index: number): string {
    return this.empireIds[index]!;
  }
}
