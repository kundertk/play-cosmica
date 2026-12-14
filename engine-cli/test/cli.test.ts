import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
// the bundle is what gets deployed: one self-contained file, no node_modules needed
const cli = join(root, 'engine-cli', 'dist', 'cli.bundle.mjs');
const fixtures = join(root, 'schema', 'fixtures');

function run(input: string, args: string[]) {
  const done = spawnSync('node', [cli, ...args], { input, encoding: 'utf8' });
  return { status: done.status, stdout: done.stdout, stderr: done.stderr, json: done.stdout ? JSON.parse(done.stdout) : undefined };
}
const readText = (p: string) => readFileSync(p, 'utf8');
const request = (name: string) => JSON.parse(readText(join(fixtures, `${name}.request.json`)));

const rulesFile = join(fixtures, 'rules.json');

describe('cosmica-engine command', () => {
  it('answers a valid request with a result', () => {
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-file', rulesFile]);
    expect(out.status).toBe(0);
    expect(out.json.ok).toBe(true);
    expect(out.json.result.battleId).toBe(request('even-2v2').battle.id);
    expect(out.json.stats.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('finds the rules by version in --rules-dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    const version = JSON.parse(readText(rulesFile)).version;
    copyFileSync(rulesFile, join(dir, `${version}.json`));
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-dir', dir]);
    expect(out.json.ok).toBe(true);
  });

  it('writes a recording when the request asks for it and a file is named', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    const file = join(dir, 'battle.jsonl');
    const req = request('even-2v2');
    req.options = { maxTicks: 40000, keyframeInterval: 500, hashInterval: 100, record: true };
    const out = run(JSON.stringify(req), ['--rules-file', rulesFile, '--record-file', file]);
    expect(out.json.ok).toBe(true);
    const lines = readText(file).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ kind: 'header', battleId: req.battle.id, rulesVersion: req.rulesVersion });
    const last = lines[lines.length - 1];
    expect(last).toMatchObject({ kind: 'end', ticks: out.json.result.ticks, finalHash: out.json.result.finalHash });
    const kinds = new Set(lines.map((l) => l.kind));
    expect([...kinds].sort()).toEqual(['end', 'events', 'hash', 'header', 'keyframe']);
    const keyframes = lines.filter((l) => l.kind === 'keyframe');
    expect(keyframes[0].tick).toBe(0);
    expect(keyframes[keyframes.length - 1].tick).toBe(out.json.result.ticks);
    expect(keyframes[0].state.ships.length).toBe(Object.keys(req.battle.ships).length);
  });

  it('writes a recording for playback (gzipped JSON) when asked, and reports where', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    const file = join(dir, 'battle.json.gz');
    const req = request('even-2v2');
    req.options = { maxTicks: 40000, keyframeInterval: 0, hashInterval: 0, record: true };
    const out = run(JSON.stringify(req), ['--rules-file', rulesFile, '--recording-file', file]);
    expect(out.json.ok).toBe(true);
    expect(out.json.stats.recordingPath).toBe(file);
    const recording = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
    expect(recording).toMatchObject({ format: 'cosmica-recording', version: 1, battleId: req.battle.id, ticks: out.json.result.ticks });
    expect(recording.engineVersion).toBe(out.json.result.engineVersion);
    expect(recording.ships).toHaveLength(Object.keys(req.battle.ships).length);
    expect(recording.events.length).toBeGreaterThan(0);
  });

  it('can write the recording and the debugging file together', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    const req = request('even-2v2');
    req.options = { maxTicks: 40000, keyframeInterval: 1000, hashInterval: 500, record: true };
    const out = run(JSON.stringify(req), ['--rules-file', rulesFile, '--recording-file', join(dir, 'a.gz'), '--record-file', join(dir, 'b.jsonl')]);
    expect(out.json.ok).toBe(true);
    expect(gunzipSync(readFileSync(join(dir, 'a.gz'))).length).toBeGreaterThan(1000);
    expect(readText(join(dir, 'b.jsonl')).split('\n')[0]).toContain('"kind":"header"');
  });

  it('writes no recording file unless the request asks for it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    const file = join(dir, 'battle.json.gz');
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-file', rulesFile, '--recording-file', file]);
    expect(out.json.ok).toBe(true);
    expect(out.json.stats.recordingPath).toBeUndefined();
    expect(() => readText(file)).toThrow();
  });

  it('writes no recording unless the request asks for it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    const file = join(dir, 'battle.jsonl');
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-file', rulesFile, '--record-file', file]);
    expect(out.json.ok).toBe(true);
    expect(() => readText(file)).toThrow();
  });

  it('reports unknownRules when the version has no file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-dir', dir]);
    expect(out.status).toBe(0);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'unknownRules' } });
  });

  it('reports unknownRules when the rules file is for another version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    const other = JSON.parse(readText(rulesFile));
    other.version = 'someotherversion';
    writeFileSync(join(dir, 'rules.json'), JSON.stringify(other));
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-file', join(dir, 'rules.json')]);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'unknownRules' } });
  });

  it('reports badRequest for text that is not JSON', () => {
    const out = run('this is not json', ['--rules-file', rulesFile]);
    expect(out.status).toBe(0);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'badRequest' } });
  });

  it('reports badRequest for a request that breaks the schema', () => {
    const bad = request('even-2v2');
    delete bad.battle;
    const out = run(JSON.stringify(bad), ['--rules-file', rulesFile]);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'badRequest' } });
  });

  it('reports badRequest for ids that point nowhere', () => {
    const bad = request('even-2v2');
    Object.values<{ captainId: string }>(bad.battle.ships)[0]!.captainId = '9999';
    const out = run(JSON.stringify(bad), ['--rules-file', rulesFile]);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'badRequest' } });
    expect(out.json.error.message).toContain('unknown captain 9999');
  });

  it('reports unsupportedProtocol', () => {
    const bad = request('even-2v2');
    bad.protocol = 2;
    const out = run(JSON.stringify(bad), ['--rules-file', rulesFile]);
    expect(out.json).toMatchObject({ ok: false, error: { code: 'unsupportedProtocol' } });
  });

  it('exits with status 2 and a usage line when no rules are given', () => {
    const out = run(JSON.stringify(request('even-2v2')), []);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('usage');
  });

  it('writes exactly one line of JSON', () => {
    const out = run(JSON.stringify(request('lopsided-with-transports')), ['--rules-file', rulesFile]);
    expect(out.stdout.trim().split('\n')).toHaveLength(1);
  });
});

describe('the bundle', () => {
  it('starts and answers in under a second', () => {
    const started = Date.now();
    const out = run(JSON.stringify(request('even-2v2')), ['--rules-file', rulesFile]);
    expect(out.json.ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
