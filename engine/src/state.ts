// The state of a battle in progress. Everything here is plain data (numbers, strings, booleans,
// arrays, objects) so a battle can be saved, hashed, compared and restored. Nothing here holds a
// function, a class instance or a reference to another object: ships refer to each other by their
// index in `BattleState.ships`, which never changes (ships and drones are only ever added).
import type { RngState } from './math/index.js';
import type { Defences, HitComponent } from './damage.js';
import type { MissileState } from './missile.js';
import type { Mode, RetargetCounter } from './targeting.js';
import type { PilotTraits } from './pilot.js';
import type { WeaponState } from './weapons.js';
import type { Quadrant } from './derive.js';

/** A part on the ship. */
export interface ComponentRt extends HitComponent {
  /** Id in the rules file's components. */
  type: string;
  /** The weapon this part belongs to, or null. */
  weaponId: string | null;
  /** Rounds of ammunition in store (ammunition parts only). */
  amount: number;
}

export interface QuadRt extends Defences {
  maxSP: number;
  genSP: number;
  maxAP: number;
  /** The parts still on the ship, lowest id first. */
  components: ComponentRt[];
}

export interface WeaponRt extends WeaponState {
  /** "<quadrant>-<weapon id>" */
  key: string;
  quad: Quadrant;
  id: string;
  /** Id in the rules file's weapons. */
  type: string;
  /** Drone id in the empire's drone designs, or '' for other weapons. */
  droneDesignId: string;
  /** A drone launcher that has launched its drone. It never works again. */
  launched: boolean;
}

export interface ShipRt {
  /** Id in the request, or a new id for a drone. */
  key: string;
  name: string;
  designId: string;
  /** Index of the empire whose design list has `designId` (the first owner; it does not change with a takeover). */
  designEmpire: number;
  hullAbr: string;
  /** Index into the battle's empires (sorted by id). Changes when the ship is taken over. */
  empire: number;
  /** Index into `BattleState.captains`. A drone shares its carrier's captain. */
  captain: number;
  isDrone: boolean;
  /** Index of the carrier ship (drones only). */
  carrier: number | null;
  isTransport: boolean;
  isAssault: boolean;
  alive: boolean;
  /** System the ship came from. */
  fromSystem: string;

  x: number;
  y: number;
  facing: number;
  /** The speed it has now. */
  currentAccel: number;
  /** The speed it is aiming for. */
  accel: number;
  /** Turn rate, degrees per second. */
  rotation: number;
  dRotation: number;
  mode: Mode;
  radius: number;
  externalRadius: number;
  /** Preferred fighting distance. */
  range: number;
  /** Which empires this ship is friendly with, as a bit mask (see collideMask). */
  collideMask: number;

  currentISP: number;
  maxISP: number;
  /** Power made per second, and battery size and charge. */
  power: number;
  maxBattery: number;
  battery: number;
  allPowered: boolean;
  assaultStrength: number;

  quads: Record<Quadrant, QuadRt>;
  weapons: WeaponRt[];
  /** Indexes into `weapons`: working direct weapons, longest range first; working anti-missile weapons. */
  active: number[];
  ams: number[];
  /** Weapons ready to fire this tick. */
  ready: number[];

  /** Ships this ship may attack. A drone uses its carrier's list unless `targetsOwner` is null. */
  targets: number[];
  targetsOwner: number | null;
  alternateTargets: number[];
  /** Ids of missiles that came near this ship this tick. */
  amsTargets: number[];
  /** Ships that stopped targeting this ship while it was being boarded. */
  shipsTargetingMe: number[];
  drones: number[];
  currentTarget: number | null;
  retarget: RetargetCounter;

  /** Seeded tendencies of this ship’s pilot when variation is enabled. */
  pilotTraits?: PilotTraits;
  /** Working radar when the battle uses radar warning. */
  pilotRadar?: number;
  /** Most recent direct attack against this ship when an experimental evasion pilot is enabled. */
  lastShotAt?: number;
  underAssault: boolean;
  currentAssault: number;
  finishedAssault: boolean;
  /** Index of the empire that took the ship by boarding, or null. */
  takenOverBy: number | null;
}

export interface CaptainRt {
  key: string;
  experience: number;
  rank: string;
}

export interface BattleState {
  /** STATE_VERSION when the state was made. */
  version: number;
  tick: number;
  /** Set when something decided the battle is over; the tick then finishes and no more are run. */
  endRequested: boolean;
  ended: boolean;
  endedBy: 'allEmpiresDone' | 'maxTicks';
  /** Which empires have said they are done (nothing left to shoot at). */
  empiresDone: boolean[];
  assaultTick: number;
  nextMissileId: number;
  ships: ShipRt[];
  missiles: MissileState[];
  captains: CaptainRt[];
  rng: RngState;
  log: string[];
}
