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
  /** Damage reached a ship: `amount` was fired at the quadrant, `through` got past its shields and armor. */
  | { k: 'hit'; ship: number; quad: Quadrant; amount: number; through: number; lost: string[] }
  | { k: 'missileEnd'; missile: number; why: 'hit' | 'burnout' | 'shot'; ship?: number }
  | { k: 'destroyed'; ship: number }
  | { k: 'board'; assault: number; ship: number }
  | { k: 'boardEnd'; assault: number; ship: number; winner: number }
  | { k: 'takeover'; ship: number; by: number };
