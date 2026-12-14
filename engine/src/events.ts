// What happened in a tick, in a form a viewer can draw. Plain data, small, and not needed to run the
// battle: they come out of the engine only when a recording is asked for.
import type { Quadrant } from './derive.js';

export type BattleEvent =
  /** A direct weapon fired. `result` says whether it hit, missed, or (at a drone) was dodged. */
  | { k: 'shot'; ship: number; weapon: string; target: number; result: 'hit' | 'miss' | 'dodged' }
  /** An anti-missile weapon fired at a missile. */
  | { k: 'ams'; ship: number; weapon: string; missile: number; hit: boolean }
  | { k: 'launch'; ship: number; weapon: string; missile: number; target: number }
  | { k: 'drone'; ship: number; drone: number }
  /**
   * Damage reached a ship: `amount` was fired at the quadrant, `through` got past its shields and armor.
   * `layer` is what the hit met first: its shields (still up), else its armor, else the bare hull.
   */
  | { k: 'hit'; ship: number; quad: Quadrant; amount: number; through: number; lost: string[]; layer: 'shield' | 'armor' | 'hull' }
  | { k: 'missileEnd'; missile: number; why: 'hit' | 'burnout' | 'shot'; ship?: number }
  | { k: 'destroyed'; ship: number }
  /** Boarding starts. Marines are the strengths of the two sides. */
  | { k: 'board'; assault: number; ship: number; assaultMarines: number; defenderMarines: number }
  /** A round of boarding was decided; the marines left on each side. */
  | { k: 'boardRound'; assault: number; ship: number; assaultMarines: number; defenderMarines: number }
  | { k: 'boardEnd'; assault: number; ship: number; winner: number }
  /** A ship chose a new target or changed its mode (`target` is null for none). */
  | { k: 'target'; ship: number; target: number | null; mode: 'close' | 'escape' | 'engage' | 'assault' }
  | { k: 'takeover'; ship: number; by: number };
