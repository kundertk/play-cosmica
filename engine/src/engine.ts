import { checkReferences } from './check.js';
import { EngineError } from './errors.js';
import type { BattleRequest, BattleResult, Rules } from './generated/types.js';

export const PROTOCOL = 1;

/**
 * Runs one battle to the end and returns the effects for the galaxy.
 *
 * SKELETON: no fighting is simulated yet. It checks the request and returns a result in which every
 * ship survives unchanged after 0 ticks. The rules of battle (movement, targeting, weapons, damage,
 * boarding) are still to be written, with tests, from the Python version in Packages/anw/war.
 */
export function simulate(request: BattleRequest, rules: Rules): BattleResult {
  if (request.protocol !== PROTOCOL) throw new EngineError('unsupportedProtocol', `protocol ${request.protocol} is not supported`);
  if (request.rulesVersion !== rules.version) {
    throw new EngineError('unknownRules', `request needs rules ${request.rulesVersion}, got ${rules.version}`);
  }
  const problems = checkReferences(request, rules);
  if (problems.length > 0) throw new EngineError('badRequest', problems.slice(0, 10).join('; '));

  const { battle } = request;
  const ships: BattleResult['ships'] = {};
  for (const [shipId, ship] of Object.entries(battle.ships)) {
    ships[shipId] = {
      alive: true,
      takenOverBy: '',
      currentISP: ship.currentISP,
      ...(ship.missingComponents !== undefined ? { missingComponents: ship.missingComponents } : {}),
    };
  }
  const captains: BattleResult['captains'] = {};
  for (const [captainId, captain] of Object.entries(battle.captains)) captains[captainId] = { experience: captain.experience };

  return {
    protocol: PROTOCOL,
    battleId: battle.id,
    ticks: 0,
    endedBy: 'allEmpiresDone',
    log: [`SHIP BATTLE ${battle.id} SUMMARY: Round:${battle.round}, On: ${battle.systemName} (engine skeleton: nothing simulated)`],
    ships,
    captains,
    finalHash: '',
  };
}
