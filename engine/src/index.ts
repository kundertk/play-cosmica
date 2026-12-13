export { simulate, PROTOCOL } from './engine.js';
export { checkReferences } from './check.js';
export { EngineError } from './errors.js';
export type { EngineErrorCode } from './errors.js';
export { validateRequest, validateResult, validateRules, validateResponse } from './validate.js';
export type { BattleRequest, BattleResult, EngineResponse, Rules } from './generated/types.js';
export * as math from './math/index.js';
