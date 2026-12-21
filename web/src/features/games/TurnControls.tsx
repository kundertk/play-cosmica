import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';
import { errorText, untilText, useAsync, useNow } from '@/lib/useAsync';
import { planetAttention } from './planetAttention';

type Recommendation = { id: string; name: string; amount: number; cities: number; credits: number; alloy: number; crystals: number; arrays: number };
type IdlePlanet = { id: string; name: string; count: number; recommendation?: Recommendation };

function idlePlanets(map: GalaxyMap): IdlePlanet[] {
  return map.systems.filter((system) => system.owner_id === map.empire_id && system.industry_cities_used != null && system.cities > system.industry_cities_used).map((system) => {
    const count = system.cities - system.industry_cities_used!;
    const resource = system.resources;
    const choices = [['1', 'alloy'], ['4', 'energy_crystals'], ['7', 'intelligent_arrays']] as const;
    const candidates = choices.flatMap(([id, kind]) => {
      const option = map.industry_options.find((item) => item.id === id);
      if (!option?.researched || !resource || option.cities > count || option.cost_alloy > resource.alloy || option.cost_energy_crystals > resource.energy_crystals || option.cost_intelligent_arrays > resource.intelligent_arrays) return [];
      return [{ option, output: system.production?.[kind] ?? 0 }];
    }).sort((a, b) => a.output - b.output);
    const option = candidates[0]?.option;
    return { id: system.id, name: system.name, count, recommendation: option ? { id: option.id, name: option.name, amount: (system.pending_industry?.[option.id] ?? 0) + 1, cities: option.cities, credits: option.cost_credits, alloy: option.cost_alloy, crystals: option.cost_energy_crystals, arrays: option.cost_intelligent_arrays } : undefined };
  });
}

/** The same ready action as the game lobby, available while playing. */
export function TurnControls({ gameId }: { gameId: string }) {
  const { onEvent } = useAuth();
  const { data: game, error, reload } = useAsync(() => api.game(gameId), [gameId]);
  const [busy, setBusy] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [ending, setEnding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checklist, setChecklist] = useState<{ research: number; idle: IdlePlanet[]; threats: { id: string; name: string; message: string }[]; emptyYards: { id: string; name: string }[]; error?: string } | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`cosmica-checklist-${gameId}`) ?? '[]'); } catch { return []; }
  });
  function dismiss(kind: string) {
    const next = [...dismissed, kind]; setDismissed(next);
    try { localStorage.setItem(`cosmica-checklist-${gameId}`, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  }
  const [problem, setProblem] = useState('');
  const now = useNow(1000);
  useEffect(() => onEvent((event) => { if (event.game_id === gameId) void reload(); }), [gameId, onEvent, reload]);
  const me = game?.players.find((player) => player.is_you);
  async function queueFacility(system: IdlePlanet) {
    if (!system.recommendation || !checklist) return;
    setQueueing(true); setProblem('');
    try {
      const map = await api.setIndustry(gameId, system.id, system.recommendation.id, system.recommendation.amount);
      setChecklist({ ...checklist, idle: idlePlanets(map) });
    } catch (err) { setProblem(`Couldn’t queue ${system.recommendation.name}: ${errorText(err)}`); }
    finally { setQueueing(false); }
  }
  async function changeTurn(skipCheck = false) {
    if (!game || !me) return;
    setBusy(true); setEnding(!me.ready); setProblem('');
    try {
      if (!me.ready && !skipCheck) {
        setChecking(true);
        let map: GalaxyMap;
        try { map = await api.galaxyMap(gameId); }
        catch (err) { setChecklist({ research: 0, idle: [], threats: [], emptyYards: [], error: errorText(err) }); return; }
        finally { setChecking(false); }
        const idle = idlePlanets(map);
        const research = map.research_points_available ?? 0;
        const threats = map.systems.flatMap((system) => { const attention = planetAttention(system, map.empire_id); return attention?.kind === 'threat' ? [{ id: system.id, name: system.name, message: attention.message }] : []; });
        let emptyYards: { id: string; name: string }[] = [];
        let productionError: string | undefined;
        try {
          const production = await api.production(gameId);
          emptyYards = map.systems.filter((system) => system.owner_id === map.empire_id && (system.shipyard_capacity ?? 0) > 0 && !production.orders.some((order) => order.system_id === system.id && order.operation === 'Add Ship')).map(({ id, name }) => ({ id, name }));
        } catch (err) { productionError = `Couldn’t check shipyard orders: ${errorText(err)}`; }
        const visibleResearch = dismissed.includes('research') ? 0 : research;
        const visibleIdle = dismissed.includes('idle') ? [] : idle;
        const visibleThreats = dismissed.includes('threat') ? [] : threats;
        const visibleYards = dismissed.includes('shipyard') ? [] : emptyYards;
        if (visibleResearch > 0 || visibleIdle.length || visibleThreats.length || visibleYards.length || productionError) { setChecklist({ research: visibleResearch, idle: visibleIdle, threats: visibleThreats, emptyYards: visibleYards, error: productionError }); return; }
      }
      setChecklist(null);
      await api.ready(game.id, !me.ready); await reload();
    }
    catch (err) { setProblem(errorText(err)); }
    finally { setBusy(false); }
  }
  if (error && !game) return <p role="alert">{error}</p>;
  if (!game) return <p className="text-sm text-muted-foreground">Loading turn status…</p>;
  if (game.kind !== 'galaxy' || game.state !== 'running' || !me) return null;
  return <section aria-label="Turn status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded border border-border px-3 py-2 text-sm">
    {busy ? <span role="status">{checking ? 'Checking your turn…' : ending ? 'Ending your turn; the round may be resolving…' : 'Taking back your turn…'}</span> : <><span>Round {game.round}{game.round_ends_at ? ` · Ends in ${untilText(game.round_ends_at, now)}` : ' · No deadline'}</span>
    <span>{me.ready ? 'Your turn is ended' : 'Your turn is in progress'}</span>
    <span>{game.players.filter((player) => player.ready === true).length} of {game.players.filter((player) => player.ready !== null).length} players ready</span></>}
    <Button size="sm" disabled={busy || !!checklist} onClick={() => void changeTurn()}>{me.ready ? 'Take back my turn' : 'End my turn'}</Button>
    {dismissed.length > 0 && <button type="button" className="underline" onClick={() => { setDismissed([]); try { localStorage.removeItem(`cosmica-checklist-${gameId}`); } catch { /* Storage is optional. */ } }}>Restore turn reminders</button>}
    {checklist && <div className="w-full space-y-2 rounded border border-amber-500/60 bg-amber-500/10 p-3" role="region" aria-label="Before ending your turn">
      <strong>Before ending your turn</strong>
      {checklist.error && <p>Couldn’t check your empire: {checklist.error}</p>}
      {checklist.research > 0 && <div><p>{checklist.research} research points are unallocated. They will be assigned automatically if left unused. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/research`}>Review research</Link></p><button type="button" className="underline" onClick={() => setChecklist({ ...checklist, research: 0 })}>Use automatic allocation this turn</button> · <button type="button" className="underline" onClick={() => { dismiss('research'); setChecklist({ ...checklist, research: 0 }); }}>Don’t remind me about research</button></div>}
      {checklist.threats.map((system) => <p key={system.id}>{system.name}: {system.message}. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}`}>Inspect planet</Link></p>)}
      {checklist.threats.length > 0 && <button type="button" className="underline" onClick={() => { dismiss('threat'); setChecklist({ ...checklist, threats: [] }); }}>Don’t remind me about enemy fleets</button>}
      {checklist.idle.map((system) => <div key={system.id}><p>{system.name}: {system.count} {system.count === 1 ? 'city has' : 'cities have'} no facility. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}&section=industry`}>Build industry</Link></p>{system.recommendation ? <p><button type="button" className="underline" disabled={busy || queueing} onClick={() => void queueFacility(system)}>Queue 1 {system.recommendation.name}</button> · {system.recommendation.cities} cities · {system.recommendation.credits} credits · {system.recommendation.alloy} alloy · {system.recommendation.crystals} crystals · {system.recommendation.arrays} arrays. Suggested for the lowest local production.</p> : <p>Review available technology and local resources in Industry.</p>}</div>)}
      {checklist.idle.length > 0 && <button type="button" className="underline" onClick={() => { dismiss('idle'); setChecklist({ ...checklist, idle: [] }); }}>Don’t remind me about idle cities</button>}
      {checklist.emptyYards.map((system) => <p key={system.id}>{system.name}: no ships queued at its shipyard. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}&section=shipyard`}>Open shipyard</Link></p>)}
      {checklist.emptyYards.length > 0 && <button type="button" className="underline" onClick={() => { dismiss('shipyard'); setChecklist({ ...checklist, emptyYards: [] }); }}>Don’t remind me about empty shipyards</button>}
      {queueing && <p role="status">Queueing construction…</p>}
      <div className="flex gap-2"><Button type="button" size="sm" disabled={busy || queueing} onClick={() => void changeTurn(true)}>End turn anyway</Button><Button type="button" size="sm" variant="outline" disabled={busy || queueing} onClick={() => setChecklist(null)}>Cancel</Button></div>
    </div>}
    {error && <span role="alert">Couldn’t refresh turn status: {error}</span>}
    {problem && <span role="alert">{problem}</span>}
  </section>;
}
