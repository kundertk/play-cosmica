export { simulate, PROTOCOL } from './engine.js';
export { checkReferences } from './check.js';
export { EngineError } from './errors.js';
export type { EngineErrorCode } from './errors.js';
export { validateRequest, validateResult, validateRules, validateResponse } from './validate.js';
export type { BattleRequest, BattleResult, EngineResponse, Rules, Design, Ship, Captain, Empire } from './generated/types.js';
export { QUADRANTS, deriveShipStats, rankFor, accelerationFor, rotationRateFor, round2, NO_WEAPON_RANGE } from './derive.js';
export type { DeriveInput, ShipStats, QuadStats, WeaponStats, Quadrant } from './derive.js';
export * as math from './math/index.js';
