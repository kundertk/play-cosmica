#!/usr/bin/env node
// Runs one battle. Request JSON on stdin, response JSON on stdout (see docs/battle-interface.md).
//
//   cosmica-engine --rules-dir <dir>      rules file is <dir>/<rulesVersion>.json
//   cosmica-engine --rules-file <file>    use this rules file whatever its name
//   cosmica-engine ... --recording-file <f>  when the request asks to record, write the recording for playback here
//                                         (gzipped JSON, see schema/recording.schema.json)
//   cosmica-engine ... --record-file <f>  when the request asks to record, write the engine's own keyframes, hashes and
//                                         events here (JSON lines; for debugging, depends on the engine version)
//
// Exit status 0 whenever a response was written (including {"ok": false, ...}); 2 for bad usage;
// 1 for a crash.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { EngineError, PROTOCOL, RecordingWriter, simulate, validateRequest, validateResult, validateRules } from '@cosmica/engine';
import type { EngineResponse, Recorder } from '@cosmica/engine';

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

  const recordFile = arg('--record-file');
  const recordingFile = arg('--recording-file');
  const lines: string[] = [];
  const writer = recordingFile !== undefined && request.options.record ? new RecordingWriter() : undefined;
  const debugRecorder: Recorder | undefined = recordFile !== undefined && request.options.record ? {
    keyframe: (tick, state) => lines.push(JSON.stringify({ kind: 'keyframe', tick, state })),
    hash: (tick, hash) => lines.push(JSON.stringify({ kind: 'hash', tick, hash })),
    events: (tick, events) => lines.push(JSON.stringify({ kind: 'events', tick, events })),
  } : undefined;
  // both outputs can be asked for at once
  const recorder: Recorder | undefined = writer === undefined && debugRecorder === undefined ? undefined : {
    start: (b) => writer?.start(b),
    tick: (b) => writer?.tick(b),
    end: (b) => writer?.end(b),
    events: (tick, events) => { writer?.events(tick, events); debugRecorder?.events?.(tick, events); },
    ...(debugRecorder?.keyframe !== undefined ? { keyframe: debugRecorder.keyframe } : {}),
    ...(debugRecorder?.hash !== undefined ? { hash: debugRecorder.hash } : {}),
  };
  try {
    const result = simulate(request, rules.value, recorder);
    if (writer !== undefined && recordingFile !== undefined) writeFileSync(recordingFile, gzipSync(JSON.stringify(writer.recording)));
    if (debugRecorder !== undefined && recordFile !== undefined) {
      const header = { kind: 'header', protocol: PROTOCOL, battleId: request.battle.id, rulesVersion: request.rulesVersion, options: request.options };
      lines.unshift(JSON.stringify(header));
      lines.push(JSON.stringify({ kind: 'end', ticks: result.ticks, endedBy: result.endedBy, finalHash: result.finalHash }));
      writeFileSync(recordFile, lines.join('\n') + '\n');
    }
    const own = validateResult(result);
    if (!own.ok) return fail('engineError', `engine produced an invalid result: ${own.errors.slice(0, 5).join('; ')}`);
    return {
      ok: true, result,
      stats: { elapsedMs: Math.round((performance.now() - started) * 100) / 100, ticks: result.ticks, ...(writer !== undefined && recordingFile !== undefined ? { recordingPath: recordingFile } : {}) },
    };
  } catch (e) {
    if (e instanceof EngineError) return fail(e.code, e.message);
    return fail('engineError', (e as Error).message);
  }
}

process.stdout.write(JSON.stringify(run()) + '\n');
