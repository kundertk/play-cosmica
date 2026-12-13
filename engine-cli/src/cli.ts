#!/usr/bin/env node
// Runs one battle. Request JSON on stdin, response JSON on stdout (see docs/battle-interface.md).
//
//   cosmica-engine --rules-dir <dir>      rules file is <dir>/<rulesVersion>.json
//   cosmica-engine --rules-file <file>    use this rules file whatever its name
//
// Exit status 0 whenever a response was written (including {"ok": false, ...}); 2 for bad usage;
// 1 for a crash.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EngineError, PROTOCOL, simulate, validateRequest, validateResult, validateRules } from '@cosmica/engine';
import type { EngineResponse } from '@cosmica/engine';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readStdin(): string {
  return readFileSync(0, 'utf8');
}

function fail(code: 'badRequest' | 'unsupportedProtocol' | 'unknownRules' | 'engineError', message: string): EngineResponse {
  return { ok: false, error: { code, message } };
}

function run(): EngineResponse {
  const started = performance.now();
  let raw: unknown;
  try {
    raw = JSON.parse(readStdin());
  } catch (e) {
    return fail('badRequest', `request is not valid JSON: ${(e as Error).message}`);
  }
  if (typeof raw === 'object' && raw !== null && (raw as { protocol?: unknown }).protocol !== PROTOCOL) {
    return fail('unsupportedProtocol', `protocol ${String((raw as { protocol?: unknown }).protocol)} is not supported (this engine speaks ${PROTOCOL})`);
  }
  const checked = validateRequest(raw);
  if (!checked.ok) return fail('badRequest', checked.errors.slice(0, 10).join('; '));
  const request = checked.value;

  const rulesFile = arg('--rules-file') ?? (arg('--rules-dir') !== undefined ? join(arg('--rules-dir')!, `${request.rulesVersion}.json`) : undefined);
  if (rulesFile === undefined) {
    process.stderr.write('usage: cosmica-engine (--rules-dir <dir> | --rules-file <file>) < request.json\n');
    process.exit(2);
  }
  let rulesRaw: unknown;
  try {
    rulesRaw = JSON.parse(readFileSync(rulesFile, 'utf8'));
  } catch (e) {
    return fail('unknownRules', `cannot read rules ${request.rulesVersion} from ${rulesFile}: ${(e as Error).message}`);
  }
  const rules = validateRules(rulesRaw);
  if (!rules.ok) return fail('unknownRules', `rules file ${rulesFile} is not valid: ${rules.errors.slice(0, 5).join('; ')}`);

  try {
    const result = simulate(request, rules.value);
    const own = validateResult(result);
    if (!own.ok) return fail('engineError', `engine produced an invalid result: ${own.errors.slice(0, 5).join('; ')}`);
    return { ok: true, result, stats: { elapsedMs: Math.round((performance.now() - started) * 100) / 100, ticks: result.ticks } };
  } catch (e) {
    if (e instanceof EngineError) return fail(e.code, e.message);
    return fail('engineError', (e as Error).message);
  }
}

process.stdout.write(JSON.stringify(run()) + '\n');
