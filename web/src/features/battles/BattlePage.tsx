import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Toggle } from '@/components/ui/toggle';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { empireColor } from '@/viewer/palette';
import { Playback, SPEEDS } from '@/viewer/playback';
import { hasWarpOut, introTicks, outroTicks } from '@/viewer/intro';
import { BattleView } from '@/viewer/BattleView';
import { IS_HANDHELD } from '@/viewer/scene';
import { DEFAULT_SHINE } from '@/viewer/shipVisual';
import type { BattleScene, CameraMode, SceneOptions } from '@/viewer/scene';
import { EventLog } from './EventLog';
import { ShipDetails, ShipList } from './ShipPanel';
import { useArenaBattle, useBattle, useGalaxyBattle } from './useBattle';
import type { LoadedBattle } from './useBattle';
import { usePlayback } from './usePlayback';

export function BattlePage() {
  const { id } = useParams();
  const state = useBattle(id);
  if (state.status === 'loading') return <Centered>Loading battle…</Centered>;
  if (state.status === 'error') return <Centered>Could not load the battle: {state.message}</Centered>;
  return <BattleScreen battle={state.battle} />;
}

/** The battle of a fought Arena round (/games/:id/rounds/:round/battle). */
export function ArenaBattlePage() {
  const { id, round } = useParams();
  const state = useArenaBattle(id, Number(round));
  if (state.status === 'loading') return <Centered to={`/games/${id}`}>Loading battle…</Centered>;
  if (state.status === 'error') return <Centered to={`/games/${id}`}>Could not load the battle: {state.message}</Centered>;
  return <BattleScreen battle={state.battle} />;
}

export function GalaxyBattlePage({ demo = false }: { demo?: boolean }) {
  const { id, battleId } = useParams();
  const back = demo ? '/game-demo/reports' : `/games/${id}/reports`;
  const state = useGalaxyBattle(id, battleId, demo);
  if (state.status === 'loading') return <Centered to={back}>Loading battle…</Centered>;
  if (state.status === 'error') return <Centered to={back}>Could not load the battle: {state.message}</Centered>;
  return <BattleScreen battle={state.battle} />;
}

export function ObserverBattlePage() {
  const { id, empireId, battleId } = useParams();
  const back = `/admin/games/${encodeURIComponent(id ?? '')}/observe?empire=${encodeURIComponent(empireId ?? '')}&section=reports`;
  const state = useGalaxyBattle(id, battleId, false, empireId);
  if (state.status === 'loading') return <Centered to={back}>Loading battle…</Centered>;
  if (state.status === 'error') return <Centered to={back}>Could not load the battle: {state.message}</Centered>;
  return <BattleScreen battle={state.battle} />;
}

function Centered({ children, to = '/' }: { children: React.ReactNode; to?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
      {children}
      <Link to={to} className="underline">
        Back
      </Link>
    </div>
  );
}

const SHOW = ['names', 'targetLines', 'numbers', 'smoke', 'depth', 'lights', 'glow', 'shields'] as const;

const formatTime = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** Before the battle (the warp-in) the clock counts down: T-2.5 … T-0.1. */
const formatClock = (seconds: number): string => (seconds < 0 ? `T-${(Math.ceil(-seconds * 10) / 10).toFixed(1)}` : formatTime(seconds));

export function BattleScreen({ battle, onBack }: { battle: LoadedBattle; onBack?: () => void }) {
  const { source } = battle;
  // a battle cut off by its time limit ends with the survivors warping away (a few seconds after its last tick)
  const lastTick = source.ticks + (hasWarpOut(source) ? outroTicks(source.ticksPerSecond) : 0);
  const playback = useMemo(() => new Playback(lastTick, source.ticksPerSecond, -introTicks(source.ticksPerSecond)), [source, lastTick]);
  const view = usePlayback(playback);
  // for the browser tests and screenshots (development builds only)
  const [scene, setScene] = useState<BattleScene | null>(null);
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __cosmica?: unknown }).__cosmica = { playback, scene };
  }, [playback, scene]);
  const [selected, setSelected] = useState<number | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('free');
  // the cockpit and follow views need a ship
  useEffect(() => {
    if (selected === null && (cameraMode === 'cockpit' || cameraMode === 'follow')) setCameraMode('free');
  }, [selected, cameraMode]);
  const [options, setOptions] = useState<SceneOptions>({ names: false, targetLines: battle.commandRadius !== undefined, smoke: true, depth: true, lights: true, glow: !IS_HANDHELD, shine: DEFAULT_SHINE, shields: true, numbers: false });
  const seconds = Math.min(view.tick, source.ticks) * source.recording.tickSeconds;
  const total = source.ticks * source.recording.tickSeconds;

  const panel = (
    <Tabs defaultValue="ships" className="flex h-full min-h-0 flex-col">
      <TabsList className="mx-2 mt-2 shrink-0">
        <TabsTrigger value="ships">Ships</TabsTrigger>
        <TabsTrigger value="log">Log</TabsTrigger>
      </TabsList>
      <TabsContent value="ships" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2">
        {selected !== null && <ShipDetails source={source} tick={view.tick} ship={selected} startingRank={battle.startingRanks?.[source.recording.ships[selected]?.id ?? '']} />}
        {battle.pilotSummary && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Pilot settings</summary>
            {battle.pilotVariation !== undefined && <p className="mt-1">Pilot variation · {battle.pilotVariation}%</p>}
            <ul className="mt-1 space-y-1">
              {battle.pilotSummary.map(({ player, profile, detail }) => (
                <li key={player}>{player} · {profile}{detail && ` · ${detail}`}</li>
              ))}
            </ul>
          </details>
        )}
        <ShipList source={source} tick={view.tick} selected={selected} onSelect={setSelected} startingRanks={battle.startingRanks} />
        {battle.fleetDesignsTo && <Link to={battle.fleetDesignsTo} className="text-sm underline">Fleet designs</Link>}
      </TabsContent>
      <TabsContent value="log" className="min-h-0 flex-1 overflow-y-auto p-2">
        <EventLog source={source} tick={view.tick} />
      </TabsContent>
    </Tabs>
  );

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        {onBack ? (
          <button type="button" onClick={onBack} className="text-sm text-muted-foreground hover:text-foreground">{battle.back.label}</button>
        ) : (
          <Link to={battle.back.to} className="text-sm text-muted-foreground hover:text-foreground">{battle.back.label}</Link>
        )}
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{battle.title}</h1>
        <span className="hidden text-xs text-muted-foreground sm:inline">{source.recording.ships.length} ships</span>
        <div className="order-last flex basis-full flex-wrap items-center gap-2 sm:order-none sm:basis-auto">
          <ToggleGroup
            value={[cameraMode]}
            onValueChange={(v) => v[0] !== undefined && setCameraMode(v[0] as CameraMode)}
            aria-label="Camera"
          >
            <ToggleGroupItem value="free">Free</ToggleGroupItem>
            <ToggleGroupItem value="top">Top</ToggleGroupItem>
            <ToggleGroupItem value="follow" disabled={selected === null}>
              Follow
            </ToggleGroupItem>
            <ToggleGroupItem value="cockpit" disabled={selected === null} title="From inside the selected ship, looking at its target">
              Cockpit
            </ToggleGroupItem>
          </ToggleGroup>
          {cameraMode === 'cockpit' && (
            <Toggle pressed={options.cockpitLock ?? true} onPressedChange={(on) => setOptions({ ...options, cockpitLock: on })}
              title="Keep looking at the target (drag to look around, it springs back); off: look where you drag">
              Lock
            </Toggle>
          )}
        </div>
        <Sheet>
          <SheetTrigger render={<Button variant="outline" size="sm" className="md:hidden" />}>Ships</SheetTrigger>
          <SheetContent side="bottom" className="h-[65dvh]">
            {panel}
          </SheetContent>
        </Sheet>
      </header>
      {battle.pilotSummary && (
        <ul aria-label="Pilots by player" tabIndex={0}
          className="flex shrink-0 gap-2 overflow-x-auto border-b border-border px-3 py-1.5 text-xs">
          {battle.pilotVariation !== undefined && (
            <li className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-muted px-2 py-1">
              Pilot variation · {battle.pilotVariation}%
            </li>
          )}
          {battle.commandRadius !== undefined && (
            <li className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-muted px-2 py-1">
              Command network · {battle.commandRadius} range
            </li>
          )}
          {battle.pilotSummary.map(({ player, color, profile, detail, opportunisticTargeting, team }) => (
            <li key={player} title={`${color} fleet${detail ? ` · ${detail}` : ''}`}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-muted px-2 py-1">
              <span aria-hidden="true" className="size-2.5 rounded-full border border-foreground/25" style={{ backgroundColor: empireColor(color) }} />
              <span>{player} · {profile}</span>
              {team !== undefined && <span>· Team {team}</span>}
              {opportunisticTargeting && <span>· Prefer targets in firing arc</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="flex min-h-0 flex-1">
        <BattleView
          className="min-w-0 flex-1"
          battle={battle}
          playback={playback}
          selected={selected}
          onSelect={setSelected}
          cameraMode={cameraMode}
          options={options}
          onScene={setScene}
        />
        <aside className="hidden w-80 shrink-0 border-l border-border md:block">{panel}</aside>
      </div>

      <footer className="shrink-0 space-y-2 border-t border-border px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3">
          <Button size="icon" variant="secondary" onClick={() => playback.toggle()} aria-label={view.playing ? 'Pause' : 'Play'}>
            {view.playing ? <Pause /> : <Play />}
          </Button>
          <Slider
            className="flex-1"
            min={playback.firstTick}
            max={lastTick}
            step={1}
            value={[Math.round(view.tick)]}
            onValueChange={(v) => playback.seek(Array.isArray(v) ? (v[0] ?? 0) : v)}
            aria-label="Position in the battle"
          />
          <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {formatClock(seconds)} / {formatTime(total)}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup value={[String(view.speed)]} onValueChange={(v) => v[0] !== undefined && playback.setSpeed(Number(v[0]))} aria-label="Speed">
            {SPEEDS.map((s) => (
              <ToggleGroupItem key={s} value={String(s)}>
                {s}×
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            className="flex-wrap"
            multiple
            value={SHOW.filter((k) => options[k])}
            onValueChange={(v) => setOptions({ ...options, ...Object.fromEntries(SHOW.map((k) => [k, v.includes(k)])) })}
            aria-label="Show"
          >
            <ToggleGroupItem value="names">Names</ToggleGroupItem>
            <ToggleGroupItem value="targetLines">Targets</ToggleGroupItem>
            <ToggleGroupItem value="numbers">Numbers</ToggleGroupItem>
            <ToggleGroupItem value="smoke">Smoke</ToggleGroupItem>
            <ToggleGroupItem value="depth">Depth</ToggleGroupItem>
            <ToggleGroupItem value="lights">Lights</ToggleGroupItem>
            <ToggleGroupItem value="glow">Glow</ToggleGroupItem>
            <ToggleGroupItem value="shields">Shields</ToggleGroupItem>
          </ToggleGroup>
          <label className="flex w-44 items-center gap-2 text-xs text-muted-foreground">
            Shine
            <Slider min={0} max={100} step={1} value={[Math.round(options.shine * 100)]} aria-label="Shine"
              onValueChange={(v) => setOptions({ ...options, shine: (Array.isArray(v) ? (v[0] ?? 0) : v) / 100 })} />
          </label>
        </div>
      </footer>
    </div>
  );
}
