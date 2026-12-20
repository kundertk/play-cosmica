import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';
import { errorText, untilText, useAsync, useNow } from '@/lib/useAsync';

/** The same ready action as the game lobby, available while playing. */
export function TurnControls({ gameId }: { gameId: string }) {
  const { onEvent } = useAuth();
  const { data: game, error, reload } = useAsync(() => api.game(gameId), [gameId]);
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState('');
  const now = useNow(1000);
  useEffect(() => onEvent((event) => { if (event.game_id === gameId) void reload(); }), [gameId, onEvent, reload]);
  const me = game?.players.find((player) => player.is_you);
  async function changeTurn() {
    if (!game || !me) return;
    setBusy(true); setEnding(!me.ready); setProblem('');
    try { await api.ready(game.id, !me.ready); await reload(); }
    catch (err) { setProblem(errorText(err)); }
    finally { setBusy(false); }
  }
  if (error && !game) return <p role="alert">{error}</p>;
  if (!game) return <p className="text-sm text-muted-foreground">Loading turn status…</p>;
  if (game.kind !== 'galaxy' || game.state !== 'running' || !me) return null;
  return <section aria-label="Turn status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded border border-border px-3 py-2 text-sm">
    {busy ? <span role="status">{ending ? 'Ending your turn; the round may be resolving…' : 'Taking back your turn…'}</span> : <><span>Round {game.round}{game.round_ends_at ? ` · Ends in ${untilText(game.round_ends_at, now)}` : ' · No deadline'}</span>
    <span>{me.ready ? 'Your turn is ended' : 'Your turn is in progress'}</span>
    <span>{game.players.filter((player) => player.ready === true).length} of {game.players.filter((player) => player.ready !== null).length} players ready</span></>}
    <Button size="sm" disabled={busy} onClick={() => void changeTurn()}>{me.ready ? 'Take back my turn' : 'End my turn'}</Button>
    {error && <span role="alert">Couldn’t refresh turn status: {error}</span>}
    {problem && <span role="alert">{problem}</span>}
  </section>;
}
