import { rankFor } from '@cosmica/engine';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { resimulate } from '@/engine-worker/resimulate';
import { loadHullOutlines } from '@/viewer/assets';
import { loadDemoIndex, loadRules } from '@/viewer/loader';
import { useAsync } from '@/lib/useAsync';
import { BattleSource } from '@/viewer/source';
import { BattleScreen } from './BattlePage';
import { MAX_PLAYERS, MAX_SEED, MAX_SIMULATOR_SHIPS, battleDesign, maxShipsPerPlayer, randomBattle, SIMULATOR_TICKS, STOCK_SHIPS } from './randomBattle';
import { DEFAULT_PILOT, PILOT_LABELS, PilotSettings, toPilot } from './PilotSettings';
import type { PilotSetup } from './PilotSettings';
import type { TestMount } from './randomBattle';
import { fitTestWeapon, WEAPON_FAMILIES } from './testWeapons';
import type { LoadedBattle } from './useBattle';

const SHIP_GROUPS = [
  { role: 'warship', label: 'Warships' },
  { role: 'carrier', label: 'Carriers' },
  { role: 'assault', label: 'Assault ships' },
  { role: 'platform', label: 'Weapons platforms' },
];

export function SimulatorPage() {
  const [players, setPlayers] = useState('2');
  const [ships, setShips] = useState('4');
  const [seed, setSeed] = useState('');
  const [variation, setVariation] = useState(40);
  const [commands, setCommands] = useState(false);
  const [commandRadius, setCommandRadius] = useState('24');
  const [pilotSettings, setPilotSettings] = useState(() => Array<PilotSetup>(MAX_PLAYERS).fill(DEFAULT_PILOT));
  const [stockDesignId, setStockDesignId] = useState('');
  const [weaponId, setWeaponId] = useState('');
  const [mount, setMount] = useState<TestMount | ''>('');
  const [fitRadar, setFitRadar] = useState(false);
  const [identicalFleets, setIdenticalFleets] = useState(false);
  const [swapStartingSides, setSwapStartingSides] = useState(false);
  const [tick, setTick] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [battle, setBattle] = useState<LoadedBattle | null>(null);
  const playerCount = Number(players);
  const shipLimit = maxShipsPerPlayer(Math.min(MAX_PLAYERS, Math.max(2, playerCount)));
  const activeJob = useRef<{ cancel?: () => void } | null>(null);

  const rulesLoad = useAsync(async () => {
    const version = (await loadDemoIndex())[0]?.rulesVersion;
    if (!version) throw new Error('The demo rules are unavailable.');
    return loadRules(version);
  });
  const rules = rulesLoad.data;
  const availableWeapons = useMemo(() => {
    if (!rules) return [];
    const stockCandidates = STOCK_SHIPS.filter((spec) => !stockDesignId || spec.id === stockDesignId);
    const designs = stockCandidates.map((spec) => battleDesign(spec, rules));
    return Object.values(rules.weapons).filter((weapon) => !weapon.AMS).map((weapon) => ({
      weapon, fits: designs.some((design) => fitTestWeapon(design, weapon, rules) !== null),
    }));
  }, [rules, stockDesignId]);
  const weaponFits = !weaponId || availableWeapons.some((entry) => entry.weapon.id === weaponId && entry.fits);

  useEffect(() => () => {
    activeJob.current?.cancel?.();
    activeJob.current = null;
  }, []);

  function cancel() {
    activeJob.current?.cancel?.();
    activeJob.current = null;
    setTick(null);
  }

  async function run(event: FormEvent) {
    event.preventDefault();
    if (activeJob.current || !rules || !weaponFits) return;
    const job: { cancel?: () => void } = {};
    activeJob.current = job;
    setError('');
    setTick(0);
    try {
      const pilots = pilotSettings.slice(0, playerCount).map((setup, i) => toPilot(setup, i + 1));
      const chosenSeed = seed === '' ? crypto.getRandomValues(new Uint32Array(1))[0]! : Number(seed);
      const outlines = await loadHullOutlines();
      if (activeJob.current !== job) return;
      const request = randomBattle(rules, playerCount, Number(ships), chosenSeed, {
        pilots, opportunisticTargeting: pilotSettings.slice(0, playerCount).map((setup) => setup.opportunisticTargeting), pilotVariation: variation / 100, identicalFleets, swapStartingSides, stockDesignId: stockDesignId || undefined,
        testMount: mount || undefined, fitRadar, weaponId: weaponId || undefined,
        commandRadius: commands ? Number(commandRadius) : undefined,
      });
      const simulation = resimulate(request, rules, (position) => {
        if (activeJob.current === job) setTick(position);
      });
      job.cancel = simulation.cancel;
      const { recording } = await simulation.done;
      if (activeJob.current !== job) return;
      setBattle({
        pilotVariation: variation,
        commandRadius: commands ? Number(commandRadius) : undefined,
        startingRanks: commands ? Object.fromEntries(Object.values(request.battle.ships).map((ship) => [
          ship.id, rankFor(request.battle.captains[ship.captainId]!.experience, rules).rank,
        ])) : undefined,
        title: `Simulated battle · ${players} players · seed ${chosenSeed}`,
        pilotSummary: pilotSettings.slice(0, playerCount).map((setup, i) => {
          const pilot = pilots[i];
          const empire = request.battle.empires[String(i + 1)]!;
          const settings = { player: empire.name, color: empire.color1, profile: PILOT_LABELS[setup.profile], opportunisticTargeting: setup.opportunisticTargeting };
          const targeting = setup.opportunisticTargeting ? 'Prefer targets in firing arc' : '';
          if (!pilot) return { ...settings, detail: targeting };
          if (pilot.profile === 'classic-turn-brake') return { ...settings, detail: [`${setup.turnSpeed}% speed during turns`, targeting].filter(Boolean).join(' · ') };
          const radar = pilot.radarWarning && pilot.evasion !== 'off' ? ' · Radar warning' : '';
          return { ...settings, detail: [`${setup.rangeLow}–${setup.rangeHigh}% range · Evasion ${pilot.evasion.replaceAll('-', ' ')}${radar}`, targeting].filter(Boolean).join(' · ') };
        }),
        back: { to: '/simulator', label: '← Setup' },
        rules, outlines, source: new BattleSource(recording),
      });
    } catch (problem) {
      if (activeJob.current === job) setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      if (activeJob.current === job) {
        activeJob.current = null;
        setTick(null);
      }
    }
  }

  if (battle) return <BattleScreen battle={battle} onBack={() => setBattle(null)} />;

  return (
    <>
      <h1 className="text-xl font-semibold">Battle simulator</h1>
      <p className="text-sm text-muted-foreground">
        Run a free-for-all with random fleets or a stock hull of your choice.
      </p>
      <Card>
        <CardContent>
          <form onSubmit={run} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Players" htmlFor="sim-players">
                <Input id="sim-players" type="number" min={2} max={MAX_PLAYERS} step={1} required value={players}
                  disabled={tick !== null} onChange={(event) => setPlayers(event.target.value)} />
              </Field>
              <Field label="Random ships per player" htmlFor="sim-ships" hint={`Up to ${shipLimit} per player at this player count.`}>
                <Input id="sim-ships" type="number" min={1} max={shipLimit} step={1} required value={ships}
                  disabled={tick !== null} onChange={(event) => setShips(event.target.value)} />
              </Field>
            </div>
            <Field label="Seed" htmlFor="sim-seed" hint="Optional. Set a seed to run the same battle again.">
              <Input id="sim-seed" type="number" min={0} max={MAX_SEED} step={1} value={seed} placeholder="Random"
                disabled={tick !== null} onChange={(event) => setSeed(event.target.value)} />
            </Field>
            <p className="text-sm text-muted-foreground">{playerCount * Number(ships)} ships total · {MAX_SIMULATOR_SHIPS} maximum</p>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Field label="Ship loadout" htmlFor="sim-stock">
                <NativeSelect id="sim-stock" value={stockDesignId} disabled={tick !== null} onChange={(event) => setStockDesignId(event.target.value)}>
                  <option value="">Random stock ships</option>
                  {SHIP_GROUPS.map(({ role, label }) => (
                    <optgroup key={role} label={label}>
                      {STOCK_SHIPS.filter((design) => design.role === role).map((design) =>
                        <option key={design.id} value={design.id}>{design.name} ({design.id.slice('stock:'.length)})</option>)}
                    </optgroup>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Gun facing" htmlFor="sim-mount" hint={weaponId
                ? 'Set the firing direction of the test weapon.'
                : 'Re-aims offensive guns. Launchers and anti-missile weapons keep their stock facing.'}>
                <NativeSelect id="sim-mount" value={mount} disabled={tick !== null} onChange={(event) => setMount(event.target.value as TestMount | '')}>
                  <option value="">Stock facing</option>
                  <option value="fore">Forward</option>
                  <option value="star">Starboard broadside</option>
                  <option value="aft">Aft</option>
                </NativeSelect>
              </Field>
            </div>
            <Field label="Weapon type" htmlFor="sim-weapon" hint="A test weapon replaces stock weapons. It comes with ammunition or its matching drone, and uses free slots or armor slots.">
              <NativeSelect id="sim-weapon" value={weaponId} disabled={tick !== null || !rules}
                onChange={(event) => setWeaponId(event.target.value)}>
                <option value="">Stock weapons</option>
                {WEAPON_FAMILIES.map(({ label, matches }) => (
                  <optgroup key={label} label={label}>
                    {availableWeapons.filter(({ weapon }) => matches(weapon)).map(({ weapon, fits }) => (
                      <option key={weapon.id} value={weapon.id} disabled={!fits}>
                        {weapon.name} · range {weapon.range}{fits ? '' : ' · doesn’t fit'}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
            </Field>
            {!weaponFits && <p role="alert" className="text-sm text-red-400">Choose a weapon that fits the selected hull.</p>}
            <fieldset disabled={tick !== null} className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <legend className="mb-1 font-medium">Comparison</legend>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(stockDesignId) || identicalFleets} disabled={Boolean(stockDesignId)} onChange={(event) => setIdenticalFleets(event.target.checked)} />
                Identical fleets
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={swapStartingSides} onChange={(event) => setSwapStartingSides(event.target.checked)} />
                Swap starting sides
              </label>
              <label className="flex items-center gap-2" title="Installs a scanner in a free slot or replaces one armor component.">
                <input type="checkbox" checked={fitRadar} onChange={(event) => setFitRadar(event.target.checked)} />
                Fit radar scanners
              </label>
            </fieldset>
            <section aria-label="Pilot settings" className="space-y-2">
              <h2 className="font-medium">Pilot settings</h2>
              <Field label="Pilot variation" htmlFor="sim-variation"
                hint="Varies each ship’s reaction time, pace, engagement range, and retreat threshold. Set to 0% for uniform pilots.">
                <div className="flex items-center gap-3">
                  <input id="sim-variation" className="w-full accent-primary" type="range" min={0} max={100} step={5}
                    value={variation} aria-valuetext={`${variation}%`} disabled={tick !== null}
                    onChange={(event) => setVariation(Number(event.target.value))} />
                  <output htmlFor="sim-variation" className="min-w-9 text-right text-sm tabular-nums">{variation}%</output>
                </div>
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={commands} disabled={tick !== null} onChange={(event) => setCommands(event.target.checked)} />
                Rank-based command network
              </label>
              {commands && (
                <Field label="Command radius" htmlFor="sim-command-radius"
                  hint="In battle units. Each leader can direct up to three lower-ranked ships. Fleets start with an Admiral, then Commanders and Lieutenants.">
                  <Input id="sim-command-radius" type="number" min={1} max={100} step={1} required value={commandRadius}
                    disabled={tick !== null} onChange={(event) => setCommandRadius(event.target.value)} />
                </Field>
              )}
              <div className="grid items-start gap-3 sm:grid-cols-2">
                {pilotSettings.slice(0, Math.min(MAX_PLAYERS, Math.max(2, playerCount))).map((setup, index) =>
                  <PilotSettings key={index} player={index + 1} setup={setup} disabled={tick !== null}
                    onChange={(next) => setPilotSettings((current) => current.map((prior, i) => i === index ? next : prior))} />)}
              </div>
            </section>
            {rulesLoad.error && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-sm text-red-400">{rulesLoad.error}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void rulesLoad.reload()}>Retry loading weapons</Button>
              </div>
            )}
            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            {tick !== null && (
              <div className="space-y-2">
                <p role="status" className="text-sm text-muted-foreground">{tick === 0 ? 'Preparing battle…' : `Simulated ${Math.floor(tick / 50)} seconds`}</p>
                <progress className="block w-full" aria-label="Battle simulation progress" max={SIMULATOR_TICKS} value={tick} />
              </div>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={tick !== null || !rules || !weaponFits}>Run simulation</Button>
              {tick !== null && <Button type="button" variant="outline" onClick={cancel}>Cancel</Button>}
            </div>
          </form>
        </CardContent>
      </Card>
    </>
  );
}
