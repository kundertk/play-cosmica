import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DesignCheck, DesignIn } from '@/api/client';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { resimulate } from '@/engine-worker/resimulate';
import { useAsync } from '@/lib/useAsync';
import { loadHullOutlines } from '@/viewer/assets';
import { loadDemoIndex, loadRules } from '@/viewer/loader';
import { BattleSource } from '@/viewer/source';
import { BattleScreen } from '@/features/battles/BattlePage';
import { STOCK_SHIPS } from '@/features/battles/randomBattle';
import type { LoadedBattle } from '@/features/battles/useBattle';
import { lookup } from './catalog';
import { HullPreview } from './HullPreview';
import { generateDesign, mutateDesign, trialRequest } from './designLab';
import type { LabRole, LabSettings, LabWeapon, MountStrategy } from './designLab';

type Stats = NonNullable<DesignCheck['stats']>;
type Trial = { opponent: string; seed: number; outcome: string; fleetSummary: string; recording: Awaited<ReturnType<typeof resimulate>['done']>['recording'] };
type Candidate = { spec: DesignIn; stats: Stats; trials: Trial[] };
const MAX_CANDIDATES = 32;
const OPPONENTS = 2;
const MOUNT_STRATEGIES: MountStrategy[] = ['forward', 'broadside', 'rear'];
const STOCK_BENCHMARKS = STOCK_SHIPS.filter((ship) => ship.role === 'warship' && Object.values(ship.quads).every((quad) => quad.weapons.every((weapon) => !('drone' in weapon) || !weapon.drone)));
function trialPoints(candidate: Candidate) {
  return candidate.trials.length ? candidate.trials.reduce((sum, trial) => sum + (trial.outcome === 'Win' ? 1 : trial.outcome === 'Draw' ? 0.5 : 0), 0) / candidate.trials.length : -1;
}

export function DesignLabPage() {
  const [age, setAge] = useState('1');
  const [role, setRole] = useState<LabRole>('combat');
  const [weapon, setWeapon] = useState<LabWeapon>('impact');
  const [seed, setSeed] = useState('42');
  const [repeats, setRepeats] = useState(2);
  const [candidateLimit, setCandidateLimit] = useState(4);
  const [stockBenchmark, setStockBenchmark] = useState('');
  const [hullId, setHullId] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState(0);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [battle, setBattle] = useState<LoadedBattle | null>(null);
  const active = useRef<{ cancelled: boolean; cancel?: () => void } | null>(null);
  const data = useAsync(async () => {
    const [catalog, index, outlines] = await Promise.all([api.designLabCatalog(), loadDemoIndex(), loadHullOutlines()]);
    if (!index[0]?.rulesVersion) throw new Error('Demo battle rules are unavailable.');
    return { catalog: lookup(catalog), rules: await loadRules(index[0].rulesVersion), outlines };
  });
  useEffect(() => () => { if (active.current) { active.current.cancelled = true; active.current.cancel?.(); } }, []);
  function stop() {
    if (active.current) { active.current.cancelled = true; active.current.cancel?.(); active.current = null; }
    setProgress('Run stopped. Completed results are retained.');
  }
  async function run() {
    if (!data.data || active.current) return;
    const job: { cancelled: boolean; cancel?: () => void } = { cancelled: false };
    active.current = job;
    setCandidates([]); setSelected(0); setError(''); setProgress('Generating designs…');
    const { catalog, rules } = data.data;
    const settings: LabSettings = { age: Number(age), role, weapon, seed: Number(seed), hullId: hullId || undefined };
    try {
      const evaluated: Candidate[] = [];
      const seen = new Set<string>();
      async function validDesign(offset: number): Promise<{ spec: DesignIn; stats: Stats }> {
        let lastError = 'No valid design was generated.';
        for (let attempt = 0; attempt < 40; attempt++) {
          if (job.cancelled) throw new Error('Run stopped.');
          try {
            const best = [...evaluated].sort((a, b) => trialPoints(b) - trialPoints(a))[0];
            const strategy = MOUNT_STRATEGIES[evaluated.length % 4] ?? 'forward';
            const spec = best && evaluated.length % 4 === 3 && attempt < 20
              ? mutateDesign(catalog, settings, best.spec, offset + attempt * 31)
              : generateDesign(catalog, settings, offset + attempt * 31, strategy);
            const signature = JSON.stringify([spec.hull, spec.quads]);
            if (seen.has(signature)) continue;
            const result = await api.designLabCheck(spec);
            if (result.ok && result.stats && !result.warnings.some((warning) => warning.includes('ammunition'))) {
              seen.add(signature);
              return { spec, stats: result.stats };
            }
            lastError = result.errors.join(' · ') || result.warnings.join(' · ') || lastError;
          } catch (problem) { lastError = problem instanceof Error ? problem.message : String(problem); }
        }
        throw new Error(lastError);
      }
      const opponents = [];
      for (let index = 0; index < OPPONENTS; index++) {
        const opponentSettings = { ...settings, hullId: undefined, weapon: index === 0 ? settings.weapon : settings.weapon === 'impact' ? 'energy' as const : 'impact' as const, seed: (settings.seed + 12345 + index) >>> 0 };
        let opponent: { spec: DesignIn; stats: Stats } | undefined;
        for (let attempt = 0; attempt < 40 && !opponent; attempt++) {
          if (job.cancelled) return;
          try {
            const spec = generateDesign(catalog, opponentSettings, attempt * 23, MOUNT_STRATEGIES[index]!);
            const check = await api.designLabCheck(spec);
            if (check.ok && check.stats && !check.warnings.some((warning) => warning.includes('ammunition'))) opponent = { spec, stats: check.stats };
          } catch { /* Try the next generated layout. */ }
        }
        if (!opponent) throw new Error(`Could not generate a valid ${opponentSettings.weapon} opponent at this technology age.`);
        opponents.push(opponent);
      }
      if (stockBenchmark) {
        const stock = STOCK_BENCHMARKS.find((ship) => ship.id === stockBenchmark);
        if (!stock) throw new Error('The selected stock benchmark is unavailable.');
        const spec: DesignIn = { kind: 'ship', name: stock.name, hull: stock.hull, quads: stock.quads };
        const check = await api.designLabCheck(spec);
        if (!check.ok || !check.stats) throw new Error(`Stock benchmark is invalid: ${check.errors.join(' · ')}`);
        opponents.push({ spec, stats: check.stats });
      }
      for (let index = 0; index < candidateLimit; index++) {
        if (job.cancelled) return;
        const candidate = await validDesign(index * 401);
        const entry: Candidate = { ...candidate, trials: [] };
        setCandidates((current) => [...current, entry]);
        for (let opponentIndex = 0; opponentIndex < opponents.length; opponentIndex++) {
          for (let repeat = 0; repeat < repeats; repeat++) {
            if (job.cancelled) return;
            const trialSeed = (settings.seed + opponentIndex * 1009 + repeat) >>> 0;
            setProgress(`Testing design ${index + 1} of ${candidateLimit} · opponent ${opponentIndex + 1} · trial ${repeat + 1}`);
            const opponent = opponents[opponentIndex]!;
            const resources = ['cr', 'al', 'ec', 'ia'] as const;
            const budget = resources.map((resource) => Math.max(candidate.stats.cost[resource] ?? 0, opponent.stats.cost[resource] ?? 0) * 3);
            const fleetSize = (stats: Stats) => Math.min(6, ...resources.map((resource, i) => (stats.cost[resource] ?? 0) > 0 ? Math.floor(budget[i]! / stats.cost[resource]!) : 6));
            const counts = [fleetSize(candidate.stats), fleetSize(opponent.stats)] as const;
            const request = trialRequest(candidate.spec, opponent.spec, rules, trialSeed, repeat === 1, counts);
            const simulation = resimulate(request, rules, () => {});
            job.cancel = simulation.cancel;
            const { result, recording } = await simulation.done;
            if (job.cancelled) return;
            const surviving = (empire: string) => Object.values(request.battle.ships).filter((ship) => result.ships[ship.id]?.alive && (result.ships[ship.id]?.takenOverBy || ship.empireId) === empire).length;
            const ours = surviving('1'), theirs = surviving('2');
            const outcome = ours > 0 && theirs === 0 ? 'Win' : ours === 0 && theirs > 0 ? 'Loss' : 'Draw';
            const leftover = (stats: Stats, count: number) => resources.map((resource, i) => `${budget[i]! - (stats.cost[resource] ?? 0) * count} ${resource.toUpperCase()}`).join(', ');
            const fleetSummary = `${counts[0]} vs ${counts[1]} ships · survivors ${ours} vs ${theirs} · unspent ours ${leftover(candidate.stats, counts[0])}; opponent ${leftover(opponent.stats, counts[1])}`;
            const trial = { opponent: `${opponentIndex >= OPPONENTS ? 'Stock: ' : 'Generated: '}${opponent.spec.name} · ${opponent.stats.battle_value} BV`, seed: trialSeed, outcome, fleetSummary, recording };
            entry.trials = [...entry.trials, trial];
            setCandidates((current) => current.map((item, position) => position === index ? { ...entry } : item));
          }
        }
        evaluated.push(entry);
      }
      if (!job.cancelled) setProgress('Run complete.');
    } catch (problem) {
      if (!job.cancelled) { setError(problem instanceof Error ? problem.message : String(problem)); setProgress(''); }
    } finally {
      if (active.current === job) active.current = null;
    }
  }
  if (battle) return <BattleScreen battle={battle} onBack={() => setBattle(null)} />;
  const chosen = candidates[selected];
  const selectedHull = chosen && data.data?.catalog.hull('ship', chosen.spec.hull);
  const baseline = candidates[0];
  const differences = chosen && baseline && selected > 0 ? (() => {
    const changes: string[] = [];
    if (chosen.spec.hull !== baseline.spec.hull) changes.push('Hull changed');
    for (const side of ['fore', 'aft', 'port', 'star']) {
      const before = baseline.spec.quads?.[side];
      const after = chosen.spec.quads?.[side];
      if (JSON.stringify(before) !== JSON.stringify(after)) changes.push(`${side} loadout changed`);
    }
    return changes;
  })() : [];
  const score = trialPoints;
  const costCategories = chosen && data.data ? (() => {
    const keys = ['cr', 'al', 'ec', 'ia'] as const;
    const hull = keys.map((key) => Number(selectedHull?.cost?.[key] ?? 0));
    const components = [0, 0, 0, 0], weapons = [0, 0, 0, 0];
    for (const quad of Object.values(chosen.spec.quads ?? {})) {
      for (const id of quad.components ?? []) keys.forEach((key, i) => { components[i] = components[i]! + Number(data.data!.catalog.component(id)?.cost?.[key] ?? 0); });
      for (const item of quad.weapons ?? []) keys.forEach((key, i) => { weapons[i] = weapons[i]! + Number(data.data!.catalog.weapon(item.type)?.cost?.[key] ?? 0); });
    }
    return { hull, components, weapons };
  })() : null;
  const ranked = candidates.map((candidate, index) => ({ candidate, index })).sort((a, b) => score(b.candidate) - score(a.candidate) || a.candidate.stats.battle_value - b.candidate.stats.battle_value);
  return <div className="space-y-4">
    <h1 className="text-xl font-semibold">Ship Design Lab</h1>
    <p className="text-sm text-muted-foreground">Generate original designs and test them against generated opponents. This run evaluates up to {candidateLimit} designs in {(OPPONENTS + Number(Boolean(stockBenchmark))) * repeats} trials each, for a maximum of {candidateLimit * (OPPONENTS + Number(Boolean(stockBenchmark))) * repeats} battles.</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Technology age" htmlFor="lab-age"><NativeSelect id="lab-age" value={age} onChange={(event) => { setAge(event.target.value); setHullId(''); }} disabled={!!active.current}>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>Age {value}</option>)}</NativeSelect></Field>
      <Field label="Ship role" htmlFor="lab-role"><NativeSelect id="lab-role" value={role} onChange={(event) => setRole(event.target.value as LabRole)} disabled={!!active.current}><option value="combat">Combat</option><option value="scout">Scout</option></NativeSelect></Field>
      <Field label="Weapon preference" htmlFor="lab-weapon"><NativeSelect id="lab-weapon" value={weapon} onChange={(event) => setWeapon(event.target.value as LabWeapon)} disabled={!!active.current}><option value="impact">Impact</option><option value="energy">Energy</option></NativeSelect></Field>
      <Field label="Seed" htmlFor="lab-seed"><Input id="lab-seed" type="number" min={0} max={4294967295} step={1} value={seed} onChange={(event) => setSeed(event.target.value)} disabled={!!active.current} /></Field>
    </div>
    <Field label="Candidate hull" htmlFor="lab-hull" hint="Choose a researched warship or weapons platform, or let the lab choose."><NativeSelect id="lab-hull" value={hullId} disabled={!!active.current || !data.data} onChange={(event) => setHullId(event.target.value)}><option value="">Automatic</option>{(data.data?.catalog.catalog.ship_hulls ?? []).filter((hull) => Number(hull.tech_age ?? 99) <= Number(age) && ['warship', 'platform'].includes(String(hull.function))).map((hull) => <option key={String(hull.id)} value={String(hull.id)}>{String(hull.name)} · {String(hull.function)}</option>)}</NativeSelect></Field>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Design iterations" htmlFor="lab-candidates"><NativeSelect id="lab-candidates" value={candidateLimit} disabled={!!active.current} onChange={(event) => setCandidateLimit(Math.min(MAX_CANDIDATES, Number(event.target.value)))}>{[4, 8, 16, 32].map((count) => <option key={count} value={count}>{count} designs</option>)}</NativeSelect></Field>
      <Field label="Trials per opponent" htmlFor="lab-repeats"><NativeSelect id="lab-repeats" value={repeats} disabled={!!active.current} onChange={(event) => setRepeats(Number(event.target.value))}><option value={1}>1 trial</option><option value={2}>2 trials</option></NativeSelect></Field>
    </div>
    <Field label="Stock benchmark" htmlFor="lab-stock" hint="Optional additional opponent. Stock designs can use technology beyond the selected age."><NativeSelect id="lab-stock" value={stockBenchmark} disabled={!!active.current} onChange={(event) => setStockBenchmark(event.target.value)}><option value="">None</option>{STOCK_BENCHMARKS.map((ship) => <option key={ship.id} value={ship.id}>{ship.name} · {ship.id.replace('stock:', '')}</option>)}</NativeSelect></Field>
    <div className="flex gap-2"><Button onClick={() => void run()} disabled={!data.data || !!active.current || seed === '' || !Number.isInteger(Number(seed)) || Number(seed) < 0 || Number(seed) > 4294967295}>Start design run</Button>{active.current && <Button variant="outline" onClick={stop}>Stop</Button>}</div>
    {progress && <p role="status">{progress}</p>}{(error || data.error) && <p role="alert">{error || data.error}</p>}
    {candidates.length > 0 && <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <section aria-label="Candidate designs" className="space-y-2"><h2 className="font-semibold">Candidates</h2><p className="text-sm text-muted-foreground">Ranked by trial points in fleets built from the same resource budget. Draws count as half a point.</p>{ranked.map(({ candidate, index }, rank) => <button key={index} className="block w-full rounded border p-3 text-left" aria-pressed={selected === index} onClick={() => setSelected(index)}><strong>{rank + 1}. {candidate.spec.name}</strong><span className="block text-sm">Weapons: {Object.entries(candidate.spec.quads ?? {}).filter(([, quad]) => (quad.weapons?.length ?? 0) > 0).map(([side, quad]) => `${side} ${quad.weapons!.length}`).join(' · ')}</span><span className="block text-sm">{candidate.trials.filter((trial) => trial.outcome === 'Win').length} wins / {candidate.trials.length} trials · {candidate.stats.battle_value} BV</span>{candidate.trials.length >= 4 && candidate.trials.every((trial) => trial.outcome === 'Win') && <span className="block text-amber-400">Possible outlier · review these matchups</span>}</button>)}</section>
      {chosen && <section className="space-y-3" aria-label="Design details"><h2 className="font-semibold">{chosen.spec.name} · {selectedHull?.name}</h2>{selectedHull && <HullPreview hull={String(selectedHull.abr)} name={chosen.spec.name} />}
        {baseline && selected > 0 && <p className="text-sm">Compared with {baseline.spec.name}: {differences.join(', ') || 'same loadout'} · {(chosen.stats.battle_value - baseline.stats.battle_value).toFixed(1)} BV · {(score(chosen) - score(baseline)).toFixed(2)} trial points per battle.</p>}
        <p>Battle value {chosen.stats.battle_value} · {chosen.stats.cost.cr} credits · {chosen.stats.cost.al} alloy · {chosen.stats.cost.ec} crystals · {chosen.stats.cost.ia} arrays</p>
        {data.data?.catalog.catalog.battle_value_weights && <p className="text-sm">Battle value contributions: {(['cr', 'al', 'ec', 'ia'] as const).map((resource) => `${resource.toUpperCase()} ${(((chosen.stats.cost[resource] ?? 0) * (data.data!.catalog.catalog.battle_value_weights?.[resource] ?? 0)) / 1000).toFixed(2)}`).join(' · ')}. Total is rounded to one decimal.</p>}
        {costCategories && <table className="w-full text-sm text-left"><caption className="text-left font-semibold">Build cost breakdown</caption><thead><tr><th>Part</th><th>Credits</th><th>Alloy</th><th>Crystals</th><th>Arrays</th></tr></thead><tbody>{([['Hull', costCategories.hull], ['Components', costCategories.components], ['Weapons', costCategories.weapons]] as const).map(([label, values]) => <tr key={label}><th>{label}</th>{values.map((value, index) => <td key={index}>{value}</td>)}</tr>)}</tbody></table>}
        <p className="text-sm text-muted-foreground">Each fleet receives the same resource budget and is capped at six ships. Unspent resources and survivors are shown for every trial.</p>
        {Object.entries(chosen.spec.quads ?? {}).map(([side, quad]) => <p key={side} className="text-sm"><strong>{side}</strong> · {chosen.stats.quads[side]?.slots ?? 0}/{String(selectedHull?.slots ?? 0)} slots · {(quad.components ?? []).map((id) => data.data!.catalog.component(id)?.name ?? id).join(', ') || 'No components'}{(quad.weapons ?? []).map((item) => ` · ${data.data!.catalog.weapon(item.type)?.name ?? item.type}`).join('')}</p>)}
        <h3 className="font-semibold">Trial results</h3>{chosen.trials.map((trial, index) => <div key={index} className="flex flex-wrap items-center gap-2 text-sm"><span>{trial.outcome} against {trial.opponent} · seed {trial.seed} · {trial.fleetSummary}</span><Button size="sm" variant="outline" onClick={() => setBattle({ title: `${chosen.spec.name} trial`, back: { to: '/mockups/design-lab', label: 'Back to lab' }, rules: data.data!.rules, outlines: data.data!.outlines, source: new BattleSource(trial.recording) })}>Watch replay</Button></div>)}
        <Link className="underline text-sm" to="/game-demo/designs/new/ship?lab=1" onClick={() => sessionStorage.setItem('cosmica-design-lab-draft', JSON.stringify(chosen.spec))}>Open as editor draft</Link>
      </section>}
    </div>}
  </div>;
}
