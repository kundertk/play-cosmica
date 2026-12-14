// Development only: the stored recording of a battle next to a fresh re-simulation of its request by the engine in the browser,
// on one clock. When the engine has not changed they are the same, tick for tick; change the seed to watch them drift apart.
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Pause, Play } from 'lucide-react';
import type { BattleRequest } from '@cosmica/engine';
import { ENGINE_VERSION } from '@cosmica/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { resimulate } from '@/engine-worker/resimulate';
import { BattleView } from '@/viewer/BattleView';
import { DEFAULT_SHINE } from '@/viewer/shipVisual';
import { compareRecordings } from '@/viewer/compare';
import type { Comparison } from '@/viewer/compare';
import { loadDemoIndex, loadJson } from '@/viewer/loader';
import { Playback, SPEEDS } from '@/viewer/playback';
import { introTicks } from '@/viewer/intro';
import type { BattleScene, SceneOptions } from '@/viewer/scene';
import { BattleSource } from '@/viewer/source';
import { useBattle } from './useBattle';
import type { LoadedBattle } from './useBattle';
import { usePlayback } from './usePlayback';

type Live = { status: 'running'; tick: number } | { status: 'error'; message: string } | { status: 'done'; battle: LoadedBattle; ms: number; comparison: Comparison };

const OPTIONS: SceneOptions = { names: false, targetLines: false, smoke: true, depth: true, lights: true, glow: false, shine: DEFAULT_SHINE, shields: true, numbers: false };

export function ComparePage() {
  const { id } = useParams();
  const [search, setSearch] = useSearchParams();
  const seedText = search.get('seed');
  const stored = useBattle(id);
  const [live, setLive] = useState<Live>({ status: 'running', tick: 0 });

  useEffect(() => {
    if (stored.status !== 'ready') return undefined;
    const battle = stored.battle;
    let cancel = (): void => undefined;
    let stop = false;
    setLive({ status: 'running', tick: 0 });
    (async () => {
      const demo = (await loadDemoIndex()).find((d) => d.id === id)!;
      const request = await loadJson<BattleRequest>(`demos/${demo.request}`);
      if (seedText !== null) request.battle.seed = Number(seedText) >>> 0;
      const job = resimulate(request, battle.rules, (tick) => !stop && setLive({ status: 'running', tick }));
      cancel = job.cancel;
      const out = await job.done;
      if (stop) return;
      const comparison = compareRecordings(battle.source.recording, out.recording);
      setLive({ status: 'done', ms: out.ms, comparison, battle: { ...battle, source: new BattleSource(out.recording) } });
    })().catch((e: unknown) => !stop && setLive({ status: 'error', message: e instanceof Error ? e.message : String(e) }));
    return () => {
      stop = true;
      cancel();
    };
  }, [stored, id, seedText]);

  if (stored.status === 'loading') return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (stored.status === 'error') return <p className="p-6 text-sm text-red-400">{stored.message}</p>;
  return <Compare stored={stored.battle} live={live} seed={seedText} onSeed={(s) => setSearch(s === null ? {} : { seed: s })} />;
}

function Compare({ stored, live, seed, onSeed }: { stored: LoadedBattle; live: Live; seed: string | null; onSeed: (s: string | null) => void }) {
  const ticks = live.status === 'done' ? Math.max(stored.source.ticks, live.battle.source.ticks) : stored.source.ticks;
  // the same warp-in intro as the battle page, before tick 0 (only for show: the comparison is about ticks 0 on)
  const playback = useMemo(() => new Playback(ticks, stored.source.ticksPerSecond, -introTicks(stored.source.ticksPerSecond)), [ticks, stored]);
  const view = usePlayback(playback);
  const [selected, setSelected] = useState<number | null>(null);
  const [seedInput, setSeedInput] = useState(seed ?? String(stored.source.recording.seed));
  const differs = live.status === 'done' ? live.comparison.firstDifference : null;
  // one camera for both views: moving either one moves the other
  const [left, setLeft] = useState<BattleScene | null>(null);
  const [right, setRight] = useState<BattleScene | null>(null);
  useEffect(() => (left !== null && right !== null ? left.linkCamera(right) : undefined), [left, right]);
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __cosmica?: unknown }).__cosmica = { playback, live, left, right };
  }, [playback, live, left, right]);

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">← Battles</Link>
        <h1 className="text-sm font-medium">{stored.demo.title}: recording against re-simulation</h1>
        <span className="text-xs text-muted-foreground">engine {ENGINE_VERSION} here, recording made by engine {stored.source.recording.engineVersion}</span>
        <span className="flex-1" />
        {live.status === 'running' && <Badge variant="secondary">simulating… tick {live.tick}</Badge>}
        {live.status === 'error' && <Badge variant="destructive">{live.message}</Badge>}
        {live.status === 'done' && (differs === null
          ? <Badge className="bg-green-700 text-white" data-testid="sync">in sync, all {live.comparison.ticks[0]} ticks ({Math.round(live.ms)} ms)</Badge>
          : <Badge variant="destructive" data-testid="sync">differ from tick {differs}: {live.comparison.detail}</Badge>)}
        {differs !== null && <Button size="sm" variant="outline" onClick={() => playback.seek(differs)}>Go there</Button>}
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSeed(seedInput === String(stored.source.recording.seed) ? null : seedInput); }}>
          <label className="text-xs text-muted-foreground" htmlFor="seed">seed</label>
          <input id="seed" className="w-28 rounded border border-border bg-transparent px-1 text-xs" value={seedInput} onChange={(e) => setSeedInput(e.target.value)} />
          <Button size="sm" variant="secondary" type="submit">Run</Button>
        </form>
      </header>
      <div className="grid min-h-0 flex-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1">
        <section className="relative min-h-0 border-border md:border-r">
          <span className="absolute left-2 top-2 z-10 rounded bg-black/60 px-2 py-0.5 text-xs">recording</span>
          <BattleView className="h-full" battle={stored} playback={playback} selected={selected} onSelect={setSelected} cameraMode="free" options={OPTIONS} onScene={setLeft} />
        </section>
        <section className="relative min-h-0 border-t border-border md:border-t-0">
          <span className="absolute left-2 top-2 z-10 rounded bg-black/60 px-2 py-0.5 text-xs">re-simulated in this browser{seed !== null ? ` with seed ${seed}` : ''}</span>
          {live.status === 'done'
            ? <BattleView className="h-full" battle={live.battle} playback={playback} selected={selected} onSelect={setSelected} cameraMode="free" options={OPTIONS} onScene={setRight} />
            : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{live.status === 'running' ? `Simulating, tick ${live.tick}…` : live.message}</div>}
        </section>
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-2">
        <Button size="icon" variant="secondary" onClick={() => playback.toggle()} aria-label={view.playing ? 'Pause' : 'Play'}>{view.playing ? <Pause /> : <Play />}</Button>
        <Slider className="min-w-40 flex-1" min={playback.firstTick} max={ticks} step={1} value={[Math.round(view.tick)]} onValueChange={(v) => playback.seek(Array.isArray(v) ? (v[0] ?? 0) : v)} aria-label="Position" />
        <span className="text-xs tabular-nums text-muted-foreground">{view.tick < 0 ? `T-${(Math.ceil((-view.tick / stored.source.ticksPerSecond) * 10) / 10).toFixed(1)}` : `tick ${Math.round(view.tick)}`} / {ticks}</span>
        <ToggleGroup value={[String(view.speed)]} onValueChange={(v) => v[0] !== undefined && playback.setSpeed(Number(v[0]))} aria-label="Speed">
          {SPEEDS.map((s) => <ToggleGroupItem key={s} value={String(s)}>{s}×</ToggleGroupItem>)}
        </ToggleGroup>
      </footer>
    </div>
  );
}
