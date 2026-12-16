export { simulate, runBattle, PROTOCOL } from './engine.js';
export type { Recorder } from './engine.js';
export { hashState, canonicalJson } from './hash.js';
export type { BattleEvent } from './events.js';
export { checkReferences } from './check.js';
export { EngineError } from './errors.js';
export type { EngineErrorCode } from './errors.js';
export { validateRequest, validateResult, validateRules, validateResponse, validateRecording } from './validate.js';
export type { BattleRequest, BattleResult, EngineResponse, Recording, Rules, Design, Ship, Captain, Empire, Pilot, RangePilot } from './generated/types.js';
export { QUADRANTS, deriveShipStats, rankFor, accelerationFor, rotationRateFor, round2, NO_WEAPON_RANGE } from './derive.js';
export type { DeriveInput, ShipStats, QuadStats, WeaponStats, Quadrant } from './derive.js';
export * as math from './math/index.js';
export * as geometry from './geometry.js';
export { stepMotion, isOutsideBorder, ACCEL_STEP, BORDER_DRAG } from './movement.js';
export type { Motion } from './movement.js';
export { SpatialGrid } from './grid.js';
export { findContacts, findContactsAllPairs, collideMask } from './collide.js';
export type { ContactShip, ContactHandlers } from './collide.js';
export {
  newRetargetCounter, retargetDue, nearestTarget, assaultTarget, chooseMode, rotationDirection, mayAssault, addAlternateTarget, ESCAPE_STRUCTURE,
} from './targeting.js';
export type { Mode, RetargetCounter, TargetCandidate, ModeInput, RotateInput } from './targeting.js';
export { availablePower, regenShields, powerWeapons, chargeBattery, lockStep } from './power.js';
export type { PowerWeapon, ShieldQuad } from './power.js';
export { weaponPosition, inRangeArc, acquireShipTarget, acquireMissileTarget, loadAmmo, preFireCheck } from './weapons.js';
export type { WeaponState, WeaponShip, TargetView, Lookup, AmmoPool } from './weapons.js';
export { absorb, damageComponents, takeQuadHit, experienceFor } from './damage.js';
export type { DamageType, Defences, HitComponent, HitOutcome, ArmorModifiers } from './damage.js';
export { directShot, amsShot, quadrantHit, spendShot } from './fire.js';
export type { Dice, ShotResult } from './fire.js';
export { Battle, compareIds } from './battle.js';
export { launchMissile, stepMissile, damageMissile, missileImpact, MISSILE_RADIUS } from './missile.js';
export type { MissileState, MissileLaunch } from './missile.js';
export type { BattleState, ShipRt, WeaponRt, QuadRt, ComponentRt, CaptainRt } from './state.js';
export { ENGINE_VERSION, STATE_VERSION, RECORDING_VERSION } from './version.js';
export {
  RecordingWriter, RecordingReader, POSITION_SCALE, FACING_SCALE, STATUS_EVERY, STATUS_FIELDS, WEAPON_COLUMNS, MODES,
} from './recording.js';
export type { Pose, ShipPose, MissilePose, RecordedEvent } from './recording.js';
