import { checkReferences } from './check.js';
import { EngineError } from './errors.js';
import { Battle } from './battle.js';
import type { BattleEvent } from './events.js';
import type { BattleState } from './state.js';
import type { BattleRequest, BattleResult, Rules } from './generated/types.js';

export const PROTOCOL = 1;

/**
 * Runs one battle to the end and returns the effects for the galaxy.
 */
export function simulate(request: BattleRequest, rules: Rules, recorder?: Recorder): BattleResult {
  if (request.protocol !== PROTOCOL) throw new EngineError('unsupportedProtocol', `protocol ${request.protocol} is not supported`);
  if (request.rulesVersion !== rules.version) {
    throw new EngineError('unknownRules', `request needs rules ${request.rulesVersion}, got ${rules.version}`);
  }
  const problems = checkReferences(request, rules);
  if (problems.length > 0) throw new EngineError('badRequest', problems.slice(0, 10).join('; '));

  const battle = new Battle(request, rules);
  runBattle(battle, request.options, request.options.record ? recorder : undefined);
  return battle.result();
}

/** Where a recording goes. All three are optional. The state passed to `keyframe` is a copy the receiver may keep. */
export interface Recorder {
  /** Before the first tick (tick 0). */
  start?(battle: Battle): void;
  /** After each tick; read the battle's state, do not change it. */
  tick?(battle: Battle): void;
  /** After the last tick. */
  end?(battle: Battle): void;
  keyframe?(tick: number, state: BattleState): void;
  hash?(tick: number, hash: string): void;
  events?(tick: number, events: BattleEvent[]): void;
}

/**
 * Run a battle to its end. With a recorder: a keyframe at the start, every `keyframeInterval` ticks
 * and at the end (none if the interval is 0); a hash every `hashInterval` ticks and at the end
 * (none if 0); and each tick's events when there were any.
 * To show or rewind a battle later: load the nearest keyframe before the tick (`new Battle(request, rules, state)`)
 * and step forward; the hashes show whether the copy is still the same battle.
 */
export function runBattle(battle: Battle, options: BattleRequest['options'], recorder?: Recorder): void {
  const { keyframeInterval: kf, hashInterval: hf } = options;
  if (recorder?.events) battle.recordEvents();
  recorder?.start?.(battle);
  if (recorder?.keyframe && kf > 0) recorder.keyframe(0, battle.saveState());
  if (recorder?.hash && hf > 0) recorder.hash(0, battle.hash());
  let tick = 0;
  while (battle.step()) {
    tick = battle.state.tick;
    recorder?.tick?.(battle);
    if (recorder?.events) {
      const events = battle.takeEvents();
      if (events.length > 0) recorder.events(tick, events);
    }
    if (recorder?.keyframe && kf > 0 && tick % kf === 0) recorder.keyframe(tick, battle.saveState());
    if (recorder?.hash && hf > 0 && tick % hf === 0) recorder.hash(tick, battle.hash());
  }
  if (recorder?.keyframe && kf > 0 && tick % kf !== 0) recorder.keyframe(tick, battle.saveState());
  recorder?.end?.(battle);
  if (recorder?.hash && hf > 0 && tick % hf !== 0) recorder.hash(tick, battle.hash());
}
