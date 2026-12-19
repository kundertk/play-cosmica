// Version numbers that stored data depends on.

/**
 * Changes whenever the same request would give a different battle: any change to a rule, a constant the engine
 * reads, the order things happen in, or the random numbers. Stored with every result and recording, so a replay knows
 * which engine fought it. Raise it by 1 in the same commit as the change. test/engine-version.test.ts fails when the
 * outcome of the sample battles changes without a new number.
 * History: 2 drones move at the rules' fixed drone speed and turn rate. 3 adds optional firing-arc targeting.
 */
export const ENGINE_VERSION = 3;

/** Layout of the saved battle state (`BattleState`). Raise it when a field is added, removed or changes meaning. */
export const STATE_VERSION = 1;

/** Layout of a recording (see recording.ts). */
export const RECORDING_VERSION = 1;
