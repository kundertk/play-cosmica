import { useEffect, useState } from 'react';
import type { Rules } from '@cosmica/engine';
import { loadHullOutlines } from '@/viewer/assets';
import type { HullOutlines } from '@/viewer/assets';
import { api } from '@/api/client';
import { loadDemoIndex, loadJson, loadRecording, loadRules, loadServerRules } from '@/viewer/loader';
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
    team?: number;
    profile: string;
    detail?: string;
    opportunisticTargeting?: boolean;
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

export function useGalaxyBattle(gameId: string | undefined, battleId: string | undefined, demo: boolean, observerEmpire?: string): BattleState {
  const [state, setState] = useState<BattleState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      if (!battleId || (!demo && !gameId)) throw new Error('No battle selected.');
      const base = observerEmpire ? `/admin/games/${encodeURIComponent(gameId!)}/observer/empires/${encodeURIComponent(observerEmpire)}` : demo ? '/demo' : `/games/${encodeURIComponent(gameId!)}`;
      const info = await api.galaxyBattle(base, battleId);
      const prefix = `api/v1${base}/battles/${encodeURIComponent(battleId)}`;
      const [recording, rules, outlines] = await Promise.all([loadRecording(`${prefix}/recording`), loadJson<Rules>(`${prefix}/rules`), loadHullOutlines()]);
      if (!cancelled) setState({ status: 'ready', battle: { title: `${info.system_name} · Round ${info.round}`, back: { to: observerEmpire ? `/admin/games/${encodeURIComponent(gameId!)}/observe?empire=${encodeURIComponent(observerEmpire)}&section=reports` : demo ? '/game-demo/reports' : `/games/${gameId}/reports`, label: '← Reports' }, source: new BattleSource(recording), rules, outlines } });
    })().catch((error: unknown) => { if (!cancelled) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }); });
    return () => { cancelled = true; };
  }, [gameId, battleId, demo, observerEmpire]);
  return state;
}
