// Runs the engine on a battle request in a Web Worker.
import type { BattleRequest, BattleResult, Recording, Rules } from '@cosmica/engine';

export interface Resimulated {
  recording: Recording;
  result: BattleResult;
  ms: number;
}

export function resimulate(request: BattleRequest, rules: Rules, onProgress: (tick: number) => void): { done: Promise<Resimulated>; cancel: () => void } {
  const worker = new Worker(new URL('./simulate.worker.ts', import.meta.url), { type: 'module' });
  const done = new Promise<Resimulated>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as { kind: string; tick?: number; message?: string } & Resimulated;
      if (data.kind === 'progress') onProgress(data.tick ?? 0);
      else if (data.kind === 'done') {
        resolve({ recording: data.recording, result: data.result, ms: data.ms });
        worker.terminate();
      } else {
        reject(new Error(data.message ?? 'the engine failed'));
        worker.terminate();
      }
    };
    worker.onerror = (e) => {
      reject(new Error(e.message));
      worker.terminate();
    };
  });
  worker.postMessage({ request, rules });
  return { done, cancel: () => worker.terminate() };
}
