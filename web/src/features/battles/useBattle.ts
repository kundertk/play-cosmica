import { useEffect, useState } from 'react';
import type { Rules } from '@cosmica/engine';
import { loadHullOutlines } from '@/viewer/assets';
import type { HullOutlines } from '@/viewer/assets';
import { loadDemoIndex, loadRecording, loadRules } from '@/viewer/loader';
import type { DemoEntry } from '@/viewer/loader';
import { BattleSource } from '@/viewer/source';

export interface LoadedBattle {
  demo: DemoEntry;
  source: BattleSource;
  rules: Rules;
  outlines: HullOutlines;
}

export type BattleState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; battle: LoadedBattle };

/** Loads a demo battle: its recording, the rules it was fought under and the ship outlines. */
export function useBattle(id: string | undefined): BattleState {
  const [state, setState] = useState<BattleState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      const demo = (await loadDemoIndex()).find((d) => d.id === id);
      if (demo === undefined) throw new Error(`no demo battle called "${id}"`);
      const [recording, rules, outlines] = await Promise.all([loadRecording(`demos/${demo.recording}`), loadRules(demo.rulesVersion), loadHullOutlines()]);
      if (!cancelled) setState({ status: 'ready', battle: { demo, source: new BattleSource(recording), rules, outlines } });
    })().catch((e: unknown) => {
      if (!cancelled) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      cancelled = true;
    };
  }, [id]);
  return state;
}
