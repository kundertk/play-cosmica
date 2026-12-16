import { useEffect, useState } from 'react';
import type { Rules } from '@cosmica/engine';
import { loadHullOutlines } from '@/viewer/assets';
import type { HullOutlines } from '@/viewer/assets';
import { api } from '@/api/client';
import { loadDemoIndex, loadRecording, loadRules, loadServerRules } from '@/viewer/loader';
import type { DemoEntry } from '@/viewer/loader';
import { BattleSource } from '@/viewer/source';

export interface LoadedBattle {
  /** What the header shows. */
  title: string;
  /** The link back out of the viewer. */
  back: { to: string; label: string };
  demo?: DemoEntry;
  fleetDesignsTo?: string;
  pilotVariation?: number;
  commandRadius?: number;
  startingRanks?: Readonly<Record<string, string>>;
  pilotSummary?: readonly {
    player: string;
    color: string;
    profile: string;
    detail?: string;
  }[];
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
      if (!cancelled) setState({ status: 'ready', battle: { title: demo.title, back: { to: '/', label: '← Battles' }, demo, source: new BattleSource(recording), rules, outlines } });
    })().catch((e: unknown) => {
      if (!cancelled) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      cancelled = true;
    };
  }, [id]);
  return state;
}

/** Loads the battle of a fought Arena round from the server. */
export function useArenaBattle(gameId: string | undefined, round: number): BattleState {
  const [state, setState] = useState<BattleState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      if (gameId === undefined) throw new Error('no game');
      const [game, info] = await Promise.all([api.game(gameId), api.arenaRound(gameId, round)]);
      if (!info.battle) throw new Error('That round had no battle: nobody fought.');
      const [recording, rules, outlines] = await Promise.all([
        loadRecording(`api/v1/games/${gameId}/arena/rounds/${round}/recording`), loadServerRules(info.rules_version), loadHullOutlines(),
      ]);
      if (!cancelled) {
        setState({ status: 'ready', battle: { title: `${game.name}, round ${round}`, back: { to: `/games/${gameId}/rounds/${round}`, label: '← Results' }, fleetDesignsTo: `/games/${gameId}/rounds/${round}#fleets`, source: new BattleSource(recording), rules, outlines } });
      }
    })().catch((e: unknown) => {
      if (!cancelled) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      cancelled = true;
    };
  }, [gameId, round]);
  return state;
}
