// How a ship picks its target, its mode and its turn direction. Ports of Ship.retarget, getNearestTarget,
// getNearestPreference, setAssaultTarget, setMode, rotateToTarget and shallIAssault.
// These are pure functions on plain data. The tick loop (later) owns the ship state and calls them.
import { targetRange, targetRotate } from './geometry.js';

export type Mode = 'close' | 'escape' | 'engage' | 'assault';

/** Counts ticks between target searches. A captain's rank sets `goal` (higher rank: fewer ticks). */
export interface RetargetCounter {
  count: number;
  goal: number;
}

/** What a ship needs to know about another ship to consider it as a target. */
export interface TargetCandidate {
  alive: boolean;
  x: number;
  y: number;
  /** Hull abbreviation, for target preferences. */
  hullAbr: string;
  isAssault: boolean;
  isTransport: boolean;
  underAssault: boolean;
  /** A drone (it cannot be boarded). */
  isDrone: boolean;
}

/** A new counter. It starts at the goal, so a ship looks for a target on its first tick. */
export function newRetargetCounter(goal: number): RetargetCounter {
  return { count: goal, goal };
}

/**
 * Advance the counter by one tick. Returns true when the ship must look for a target now (and
 * resets the counter). A goal of `g` gives one search every `g + 1` ticks.
 */
export function retargetDue(c: RetargetCounter): boolean {
  if (c.count < c.goal) {
    c.count += 1;
    return false;
  }
  c.count = 0;
  return true;
}

/**
 * The nearest living candidate: first among the hulls this hull prefers to fight (when it has a
 * preference and one of them is alive), otherwise among all. `candidates` is in the order of the
 * ship's target list. On equal distance the earlier one wins. Returns its index, or -1 when none lives.
 */
export function nearestTarget(
  x: number, y: number, myHullAbr: string, candidates: readonly TargetCandidate[], preference: Readonly<Record<string, readonly string[]>>,
): number {
  const preferred = preference[myHullAbr];
  if (preferred !== undefined) {
    const i = nearestWhere(x, y, candidates, (c) => preferred.includes(c.hullAbr));
    if (i !== -1) return i;
  }
  return nearestWhere(x, y, candidates, () => true);
}

/**
 * The nearest candidate an assault ship can board: alive, not already being boarded, and not a
 * transport, assault ship or drone. Returns its index, or -1 (the ship then keeps its old target).
 */
export function assaultTarget(x: number, y: number, candidates: readonly TargetCandidate[]): number {
  return nearestWhere(x, y, candidates, (c) => !c.underAssault && !c.isTransport && !c.isAssault && !c.isDrone);
}

function nearestWhere(x: number, y: number, candidates: readonly TargetCandidate[], accept: (c: TargetCandidate) => boolean): number {
  let best = -1;
  let bestRange = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    if (!c.alive || !accept(c)) continue;
    const range = targetRange(x, y, c.x, c.y);
    if (range < bestRange) {
      bestRange = range;
      best = i;
    }
  }
  return best;
}

export interface ModeInput {
  hasTarget: boolean;
  /** An assault ship that has done its boarding for this battle. */
  finishedAssault: boolean;
  isAssault: boolean;
  /** Ships (not drones) run away when they are crippled. */
  canEscape: boolean;
  retreatStructure?: number;
  activeWeapons: number;
  currentISP: number;
  maxISP: number;
  /** Distance to the target (ignored without a target). */
  targetRange: number;
  /** The ship's preferred fighting distance (see ShipStats.range). */
  range: number;
}

/** Below this share of its internal structure a ship runs away. */
export const ESCAPE_STRUCTURE = 0.7;

/**
 * The ship's mode:
 *   no target, or boarding finished -> escape;
 *   assault ship -> assault;
 *   no weapons, or structure under 70% (ships only) -> escape;
 *   otherwise engage when within its range, else close.
 * Difference from Python: with no target (or after boarding) the Python code meant to set escape but
 * compared instead of assigning (`self.mode == 'escape'`), so the mode stayed what it was.
 */
export function chooseMode(i: ModeInput): Mode {
  if (!i.hasTarget || i.finishedAssault) return 'escape';
  if (i.isAssault) return 'assault';
  if (i.canEscape && (i.activeWeapons === 0 || i.currentISP / i.maxISP < (i.retreatStructure ?? ESCAPE_STRUCTURE))) return 'escape';
  return i.targetRange <= i.range ? 'engage' : 'close';
}

export interface RotateInput {
  x: number;
  y: number;
  facing: number;
  outsideBorder: boolean;
  mode: Mode;
  /** Where the target is, or null for no target. */
  target: { x: number; y: number } | null;
  /** Compass facing of the weapon that leads in 'engage' mode (the first ready weapon, else the first active one), or null. */
  weaponFacing: number | null;
}

/**
 * Which way to turn (1 right, -1 left, 0 straight on):
 *   outside the battle area -> toward the center;
 *   no target -> keep turning right;
 *   close, assault -> toward the target; escape -> away from it;
 *   engage -> bring the leading weapon to bear (no weapon: no turn).
 */
export function rotationDirection(i: RotateInput): 1 | 0 | -1 {
  if (i.outsideBorder) return targetRotate(i.x, i.y, 0, 0, i.facing);
  if (i.target === null) return 1;
  switch (i.mode) {
    case 'close':
    case 'assault':
      return targetRotate(i.x, i.y, i.target.x, i.target.y, i.facing);
    case 'escape': {
      const toward = targetRotate(i.x, i.y, i.target.x, i.target.y, i.facing);
      return toward === 0 ? 0 : (-toward as 1 | -1);
    }
    case 'engage':
      return i.weaponFacing === null ? 0 : targetRotate(i.x, i.y, i.target.x, i.target.y, i.weaponFacing);
  }
}

/** Boarding starts only when an assault ship touches the enemy it is targeting, and neither is in a boarding already. */
export function mayAssault(me: { isAssault: boolean; underAssault: boolean; target: number | null }, enemy: { index: number; isAssault: boolean; underAssault: boolean }): boolean {
  return me.isAssault && !enemy.isAssault && !me.underAssault && !enemy.underAssault && me.target === enemy.index;
}

/** Add a ship to a list of alternate targets unless it is there already (keeps first-seen order). */
export function addAlternateTarget(list: number[], other: number): void {
  if (!list.includes(other)) list.push(other);
}
