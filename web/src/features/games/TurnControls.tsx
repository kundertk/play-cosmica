import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';
import { errorText, untilText, useAsync, useNow } from '@/lib/useAsync';

/** The same ready action as the game lobby, available while playing. */
export function TurnControls({ gameId }: { gameId: string }) {
  const { onEvent } = useAuth();
  const { data: game, error, reload } = useAsync(() => api.game(gameId), [gameId]);
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checklist, setChecklist] = useState<{ research: number; idle: { id: string; name: string; count: number }[]; error?: string } | null>(null);
  const [problem, setProblem] = useState('');
  const now = useNow(1000);
  useEffect(() => onEvent((event) => { if (event.game_id === gameId) void reload(); }), [gameId, onEvent, reload]);
  const me = game?.players.find((player) => player.is_you);
  async function changeTurn(skipCheck = false) {
    if (!game || !me) return;
    setBusy(true); setEnding(!me.ready); setProblem('');
    try {
      if (!me.ready && !skipCheck) {
        setChecking(true);
        let map: GalaxyMap;
        try { map = await api.galaxyMap(gameId); }
        catch (err) { setChecklist({ research: 0, idle: [], error: errorText(err) }); return; }
        finally { setChecking(false); }
        const idle = map.systems.filter((system) => system.owner_id === map.empire_id && system.industry_cities_used != null && system.cities > system.industry_cities_used)
          .map((system) => ({ id: system.id, name: system.name, count: system.cities - system.industry_cities_used! }));
        const research = map.research_points_available ?? 0;
        if (research > 0 || idle.length) { setChecklist({ research, idle }); return; }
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
    {checklist && <div className="w-full space-y-2 rounded border border-amber-500/60 bg-amber-500/10 p-3" role="region" aria-label="Before ending your turn">
      <strong>Before ending your turn</strong>
      {checklist.error && <p>Couldn’t check your empire: {checklist.error}</p>}
      {checklist.research > 0 && <p>{checklist.research} research points are unallocated. They will be assigned automatically if left unused. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/research`}>Review research</Link></p>}
      {checklist.idle.map((system) => <p key={system.id}>{system.name}: {system.count} {system.count === 1 ? 'city has' : 'cities have'} no facility. <Link className="underline" to={`/games/${encodeURIComponent(gameId)}/galaxy?system=${encodeURIComponent(system.id)}&section=industry`}>Build industry</Link></p>)}
      <div className="flex gap-2"><Button type="button" size="sm" disabled={busy} onClick={() => void changeTurn(true)}>End turn anyway</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setChecklist(null)}>Cancel</Button></div>
    </div>}
    {error && <span role="alert">Couldn’t refresh turn status: {error}</span>}
    {problem && <span role="alert">{problem}</span>}
  </section>;
}
