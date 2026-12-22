import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';
import { errorText, untilText, useAsync, useNow } from '@/lib/useAsync';
import { planetAttention } from './planetAttention';
import industryData from '../../../../Data/industrydata.csv?raw';
import { formatResource } from './formatResource';

type Recommendation = { id: string; name: string; amount: number; cities: number; credits: number; alloy: number; crystals: number; arrays: number; gain?: number; resource?: string };

const industryBonus = new Map(industryData.trim().split(/\r?\n/).slice(1).map((line) => { const row = line.split(','); return [row[0]!, Number(row[10])] as const; }));
type IdlePlanet = { id: string; name: string; count: number; recommendation?: Recommendation };

function idlePlanets(map: GalaxyMap): IdlePlanet[] {
  return map.systems.filter((system) => system.owner_id === map.empire_id && system.industry_cities_used != null && system.cities > system.industry_cities_used).map((system) => {
    const count = system.cities - system.industry_cities_used!;
    const resource = system.resources;
    const choices = [
      { ids: ['1', '2', '3'], kind: 'alloy', label: 'alloy', index: 0, base: 20 },
      { ids: ['4', '5', '6'], kind: 'energy_crystals', label: 'energy crystals', index: 1, base: 10 },
      { ids: ['7', '8', '9'], kind: 'intelligent_arrays', label: 'intelligent arrays', index: 2, base: 5 },
    ] as const;
    const candidates = choices.flatMap((choice) => choice.ids.flatMap((id) => {
      const option = map.industry_options.find((item) => item.id === id);
      if (!option?.researched || !resource || option.cities > count || option.cost_alloy > resource.alloy || option.cost_energy_crystals > resource.energy_crystals || option.cost_intelligent_arrays > resource.intelligent_arrays) return [];
      const assigned = system.city_allocation?.[choice.index];
      const gain = assigned == null ? undefined : assigned * choice.base * (industryBonus.get(id) ?? 0);
      if (gain !== undefined && gain <= 0) return [];
      return [{ option, output: system.production?.[choice.kind] ?? 0, gain, label: choice.label }];
    })).sort((a, b) => a.gain !== undefined && b.gain !== undefined ? b.gain - a.gain : a.output - b.output);
    const candidate = candidates[0];
    const option = candidate?.option;
    return { id: system.id, name: system.name, count, recommendation: option ? { id: option.id, name: option.name, amount: (system.pending_industry?.[option.id] ?? 0) + 1, cities: option.cities, credits: option.cost_credits, alloy: option.cost_alloy, crystals: option.cost_energy_crystals, arrays: option.cost_intelligent_arrays, gain: candidate.gain, resource: candidate.label } : undefined };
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
  const reviewKey = `cosmica-turn-review-${gameId}`;
  const [reviewOpen, setReviewOpen] = useState(() => { try { return sessionStorage.getItem(reviewKey) === 'open'; } catch { return false; } });
  const reviewOpenRef = useRef(reviewOpen);
  reviewOpenRef.current = reviewOpen;
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const requestId = useRef(0);
  const ignoredResearch = useRef((() => { try { return sessionStorage.getItem(`${reviewKey}-ignore-research`) === '1'; } catch { return false; } })());
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`cosmica-checklist-${gameId}`) ?? '[]'); } catch { return []; }
  });
  function dismiss(kind: string) {
    const next = [...dismissedRef.current, kind]; dismissedRef.current = next; requestId.current++; setDismissed(next);
    try { localStorage.setItem(`cosmica-checklist-${gameId}`, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  }
  const dismissedRef = useRef(dismissed);
  dismissedRef.current = dismissed;
  function setReview(open: boolean) {
    reviewOpenRef.current = open; setReviewOpen(open);
    try { if (open) { sessionStorage.setItem(reviewKey, 'open'); if (game) sessionStorage.setItem(`${reviewKey}-round`, String(game.round)); } else { sessionStorage.removeItem(reviewKey); sessionStorage.removeItem(`${reviewKey}-round`); } } catch { /* Storage is optional. */ }
    if (!open) { requestId.current++; ignoredResearch.current = false; try { sessionStorage.removeItem(`${reviewKey}-ignore-research`); } catch { /* Storage is optional. */ } setChecklist(null); }
  }
  const [problem, setProblem] = useState('');
  const now = useNow(1000);
  useEffect(() => onEvent((event) => { if (event.game_id === gameId) { void reload(); if (reviewOpenRef.current) void refreshRef.current(); } }), [gameId, onEvent, reload]);
  const me = game?.players.find((player) => player.is_you);
  useEffect(() => {
    if (!reviewOpen || !game || !me) return;
    let savedRound: string | null = null;
    try { savedRound = sessionStorage.getItem(`${reviewKey}-round`); } catch { /* Storage is optional. */ }
    if (me.ready || (savedRound !== null && savedRound !== String(game.round))) setReview(false);
  }, [reviewOpen, game?.round, me?.ready]);
  async function getChecklist(map: GalaxyMap) {
    const hidden = dismissedRef.current;
    const idle = hidden.includes('idle') ? [] : idlePlanets(map);
    const research = hidden.includes('research') || ignoredResearch.current ? 0 : map.research_points_available ?? 0;
    const threats = hidden.includes('threat') ? [] : map.systems.flatMap((system) => { const attention = planetAttention(system, map.empire_id); return attention?.kind === 'threat' ? [{ id: system.id, name: system.name, message: attention.message }] : []; });
    let emptyYards: { id: string; name: string }[] = [];
    let error: string | undefined;
    if (!hidden.includes('shipyard')) {
      try {
        const production = await api.production(gameId);
        emptyYards = map.systems.filter((system) => system.owner_id === map.empire_id && (system.shipyard_capacity ?? 0) > 0 && !production.orders.some((order) => order.system_id === system.id && order.operation === 'Add Ship')).map(({ id, name }) => ({ id, name }));
      } catch (err) { error = `Couldn’t check shipyard orders: ${errorText(err)}`; }
    }
    return { research, idle, threats, emptyYards, error };
  }
  async function refreshChecklist() {
    const id = ++requestId.current;
    try {
      const next = await getChecklist(await api.galaxyMap(gameId));
      if (reviewOpenRef.current && id === requestId.current) setChecklist(next);
    } catch (err) {
      if (reviewOpenRef.current && id === requestId.current) setChecklist((current) => ({ ...(current ?? { research: 0, idle: [], threats: [], emptyYards: [] }), error: errorText(err) }));
    }
  }
  refreshRef.current = refreshChecklist;
  useEffect(() => {
    if (!reviewOpen) return;
    void refreshRef.current();
    const focus = () => void refreshRef.current();
    window.addEventListener('focus', focus);
    const timer = window.setInterval(() => void refreshRef.current(), 5000);
    return () => { requestId.current++; window.removeEventListener('focus', focus); window.clearInterval(timer); };
  }, [reviewOpen, gameId]);
  async function queueFacility(system: IdlePlanet) {
    if (!system.recommendation || !checklist) return;
    setQueueing(true); setProblem('');
    try {
      const map = await api.setIndustry(gameId, system.id, system.recommendation.id, system.recommendation.amount);
      setChecklist((current) => current ? { ...current, idle: dismissedRef.current.includes('idle') ? [] : idlePlanets(map) } : current);
      await refreshChecklist();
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
        catch (err) { setChecklist({ research: 0, idle: [], threats: [], emptyYards: [], error: errorText(err) }); setReview(true); return; }
        finally { setChecking(false); }
        const next = await getChecklist(map);
        if (next.research > 0 || next.idle.length || next.threats.length || next.emptyYards.length || next.error) { setChecklist(next); setReview(true); return; }
      }
      await api.ready(game.id, !me.ready); setReview(false); await reload();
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
    <Button size="sm" disabled={busy || reviewOpen} onClick={() => void changeTurn()}>{me.ready ? 'Take back my turn' : 'End my turn'}</Button>
    {dismissed.length > 0 && <button type="button" className="underline" onClick={() => { setDismissed([]); try { localStorage.removeItem(`cosmica-checklist-${gameId}`); } catch { /* Storage is optional. */ } }}>Restore turn reminders</button>}
    {reviewOpen && !checklist && <p role="status">Refreshing turn review…</p>}
    {reviewOpen && checklist && <div className="w-full space-y-2 rounded border border-amber-500/60 bg-amber-500/10 p-3" role="region" aria-label="Before ending your turn">
      <strong>Before ending your turn</strong>
      {checklist.error && <p>Couldn’t check your empire: {checklist.error}</p>}
      {checklist.research > 0 && <div><p>{checklist.research} research points are unallocated. They will be assigned automatically if left unused. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/research`}>Review research</Link></p><button type="button" className="underline" onClick={() => { ignoredResearch.current = true; requestId.current++; try { sessionStorage.setItem(`${reviewKey}-ignore-research`, '1'); } catch { /* Storage is optional. */ } setChecklist({ ...checklist, research: 0 }); }}>Use automatic allocation this turn</button> · <button type="button" className="underline" onClick={() => { dismiss('research'); setChecklist({ ...checklist, research: 0 }); }}>Don’t remind me about research</button></div>}
      {checklist.threats.map((system) => <p key={system.id}>{system.name}: {system.message}. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}`}>Inspect planet</Link></p>)}
      {checklist.threats.length > 0 && <button type="button" className="underline" onClick={() => { dismiss('threat'); setChecklist({ ...checklist, threats: [] }); }}>Don’t remind me about enemy fleets</button>}
      {checklist.idle.map((system) => <div key={system.id}><p>{system.name}: {system.count} {system.count === 1 ? 'city has' : 'cities have'} no facility. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}&section=industry`}>Build industry</Link></p>{system.recommendation ? <p><button type="button" className="underline" disabled={busy || queueing} onClick={() => void queueFacility(system)}>Queue 1 {system.recommendation.name}</button> · {system.recommendation.cities} cities · {system.recommendation.credits} credits · {system.recommendation.alloy} alloy · {system.recommendation.crystals} crystals · {system.recommendation.arrays} arrays. {system.recommendation.gain !== undefined ? `Estimated +${formatResource(system.recommendation.gain)} ${system.recommendation.resource} per turn with the current city allocation (largest numerical increase).` : 'Suggested for the lowest local production; city allocations are unavailable.'}</p> : <p>Review available technology and local resources in Industry.</p>}</div>)}
      {checklist.idle.length > 0 && <button type="button" className="underline" onClick={() => { dismiss('idle'); setChecklist({ ...checklist, idle: [] }); }}>Don’t remind me about idle cities</button>}
      {checklist.emptyYards.map((system) => <p key={system.id}>{system.name}: no ships queued at its shipyard. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}&section=shipyard`}>Open shipyard</Link></p>)}
      {checklist.emptyYards.length > 0 && <button type="button" className="underline" onClick={() => { dismiss('shipyard'); setChecklist({ ...checklist, emptyYards: [] }); }}>Don’t remind me about empty shipyards</button>}
      {queueing && <p role="status">Queueing construction…</p>}
      <div className="flex gap-2"><Button type="button" size="sm" disabled={busy || queueing} onClick={() => void changeTurn(true)}>{checklist.research || checklist.idle.length || checklist.threats.length || checklist.emptyYards.length || checklist.error ? 'End turn anyway' : 'End turn'}</Button><Button type="button" size="sm" variant="outline" disabled={busy || queueing} onClick={() => setReview(false)}>Cancel</Button></div>
    </div>}
    {error && <span role="alert">Couldn’t refresh turn status: {error}</span>}
    {problem && <span role="alert">{problem}</span>}
  </section>;
}
