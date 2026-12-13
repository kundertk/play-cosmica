// A ship's energy each tick: shields, weapons, batteries, and the weapon target lock timer.
// Ports of Ship.regenShields, Ship.powerWeapons, the battery step in Ship.update and Weapon.lockTarget.

/** The power state of one weapon. */
export interface PowerWeapon {
  operational: boolean;
  /** Anti-missile weapons are charged first. */
  ams: boolean;
  power: number;
  maxPower: number;
}

/** The shield of one quadrant. */
export interface ShieldQuad {
  maxSP: number;
  currentSP: number;
}

/** Energy available at the start of a tick: what the batteries hold plus what the generators make in one tick. */
export function availablePower(battery: number, power: number, interval: number): number {
  return battery + power * interval;
}

/**
 * Spread `avail` over the quadrants that have shields, an equal share each. A quadrant turns each kW
 * into `kWtoSPfactor` shield points (up to its maximum) and hands back what it did not need.
 * Returns the energy left over. (`kWtoSPfactor` comes from the captain's rank.)
 */
export function regenShields(quads: readonly ShieldQuad[], avail: number, kWtoSPfactor: number): number {
  if (avail === 0) return avail;
  const charged = quads.filter((q) => q.maxSP > 0);
  if (charged.length === 0) return avail;
  const share = avail / charged.length;
  if (share === 0) return avail;
  let remainder = 0;
  for (const q of charged) remainder += regenQuad(q, share, kWtoSPfactor);
  return remainder;
}

function regenQuad(q: ShieldQuad, kW: number, factor: number): number {
  if (q.currentSP >= q.maxSP) return kW;
  const needed = (q.maxSP - q.currentSP) / factor;
  q.currentSP = Math.min(q.currentSP + kW * factor, q.maxSP);
  return kW > needed ? kW - needed : 0;
}

/**
 * Charge the weapons from `avail` and return what is left. `weapons` is in firing order (quadrants
 * fore, aft, port, star; weapon id order inside). Operational weapons that are not full:
 *   anti-missile weapons first, one after the other, each filled as far as the energy goes;
 *   then all the other weapons together, each getting an equal share, and a weapon that needs less
 *   than its share takes only what it needs. The unused part is shared out again in the next round.
 * `state.allPowered` is set once every operational weapon is full, and then nothing is done until a
 * weapon fires (the caller clears the flag).
 * Difference from Python: when a weapon needed less than its share, Python took the unused part off
 * the available energy instead of the part the weapon used, so energy that should have gone to the
 * batteries was lost.
 */
export function powerWeapons(weapons: readonly PowerWeapon[], avail: number, state: { allPowered: boolean }): number {
  if (state.allPowered) return avail;
  while (avail > 0 && !state.allPowered) {
    const ams: PowerWeapon[] = [];
    const others: PowerWeapon[] = [];
    for (const w of weapons) {
      if (w.operational && w.power < w.maxPower) (w.ams ? ams : others).push(w);
    }
    if (ams.length === 0 && others.length === 0) {
      state.allPowered = true;
      return avail;
    }
    for (const w of ams) {
      const deficit = w.maxPower - w.power;
      if (deficit >= avail) {
        w.power += avail;
        avail = 0;
        break;
      }
      w.power = w.maxPower;
      avail -= deficit;
    }
    if (others.length > 0) {
      const share = avail / others.length;
      if (share === 0) {
        avail = 0;
      } else {
        for (const w of others) {
          const deficit = w.maxPower - w.power;
          if (deficit >= share) {
            w.power += share;
            avail -= share;
          } else {
            w.power = w.maxPower;
            avail -= deficit;
          }
        }
      }
    }
  }
  return avail;
}

/** What the battery holds after the tick: the leftover energy, up to its capacity (0 when the ship has no battery). */
export function chargeBattery(leftover: number, maxBattery: number): number {
  return maxBattery > 0 && leftover > 0 ? Math.min(leftover, maxBattery) : 0;
}

/**
 * One tick of target lock. The lock timer resets to 0 when the weapon is broken or has no living
 * target, and otherwise grows by one tick up to `maxLock`.
 */
export function lockStep(currentLock: number, maxLock: number, interval: number, operational: boolean, targetAlive: boolean): number {
  if (!operational || !targetAlive) return 0;
  return currentLock < maxLock ? Math.min(currentLock + interval, maxLock) : currentLock;
}
