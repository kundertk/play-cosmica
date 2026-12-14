// Fights a battle in the browser, off the main thread, and sends back its recording.
// In:  { request, rules }   Out: { kind: 'progress', tick } ... then { kind: 'done', recording, result, ms } or { kind: 'error', message }
import { Battle, RecordingWriter, checkReferences, runBattle } from '@cosmica/engine';
import type { BattleRequest, Rules } from '@cosmica/engine';

export interface SimulateRequest {
  request: BattleRequest;
  rules: Rules;
}

self.onmessage = (event: MessageEvent<SimulateRequest>) => {
  try {
    const { request, rules } = event.data;
    const problems = checkReferences(request, rules);
    if (problems.length > 0) throw new Error(problems.slice(0, 3).join('; '));
    const started = performance.now();
    const battle = new Battle(request, rules);
    const writer = new RecordingWriter();
    runBattle(battle, { ...request.options, record: true }, {
      start: (b) => writer.start(b),
      tick: (b) => {
        writer.tick(b);
        if (b.state.tick % 500 === 0) self.postMessage({ kind: 'progress', tick: b.state.tick });
      },
      end: (b) => writer.end(b),
      events: (t, e) => writer.events(t, e),
    });
    self.postMessage({ kind: 'done', recording: writer.recording, result: battle.result(), ms: performance.now() - started });
  } catch (e) {
    self.postMessage({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
