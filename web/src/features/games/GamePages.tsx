import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { Game } from '@/api/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { errorText, untilText, useAsync, useNow } from '@/lib/useAsync';
import { ArenaPanel } from '@/features/arena/ArenaPanel';
import { useAccount, useAuth } from '@/features/auth/AuthContext';

const STATE_LABEL: Record<Game['state'], string> = { open: 'Open', starting: 'Starting', running: 'Running', finished: 'Finished' };

export function StateBadge({ state }: { state: Game['state'] }) {
  return <Badge variant={state === 'running' ? 'default' : 'secondary'}>{STATE_LABEL[state]}</Badge>;
}

export function GameList() {
  const { onEvent } = useAuth();
  const account = useAccount();
  const { data, error, reload } = useAsync(() => api.games());
  useEffect(() => onEvent(() => void reload()), [onEvent, reload]);

  const mine = data?.filter((g) => g.joined) ?? [];
  const open = data?.filter((g) => !g.joined) ?? [];
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Games</h1>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {data && data.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No games yet.{account.is_admin ? <> Create one on the <Link to="/admin" className="underline">admin page</Link>.</> : ' Ask an admin for a game code.'}
        </p>
      )}
      {mine.length > 0 && <h2 className="text-sm font-medium text-muted-foreground">Your games</h2>}
      <div className="grid gap-3 sm:grid-cols-2" data-testid="my-games">
        {mine.map((g) => <GameCard key={g.id} game={g} />)}
      </div>
      {open.length > 0 && <h2 className="text-sm font-medium text-muted-foreground">Open games</h2>}
      <div className="grid gap-3 sm:grid-cols-2" data-testid="open-games">
        {open.map((g) => <GameCard key={g.id} game={g} />)}
      </div>
    </div>
  );
}

function GameCard({ game }: { game: Game }) {
  return (
    <Link to={`/games/${game.id}`}>
      <Card className="h-full transition-colors hover:bg-muted/50">
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">
            <span className="truncate">{game.name}</span>
            <StateBadge state={game.state} />
          </CardTitle>
          <CardDescription>
            {game.kind === 'galaxy' ? game.map?.replace('.map', '') : 'Arena'} · {game.player_count}/{game.max_players} players
            {game.state === 'running' ? ` · round ${game.round}` : ''}
          </CardDescription>
        </CardHeader>
      </Card>
    </Link>
  );
}

export function GamePage() {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const account = useAccount();
  const { data: game, error, reload } = useAsync(() => api.game(id), [id]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1000);

  useEffect(() => onEvent((e) => e.game_id === id && void reload()), [onEvent, reload, id]);
  // the galaxy is generated in the background: look again until it is running
  useEffect(() => {
    if (game?.state !== 'starting') return;
    const t = setInterval(() => void reload(), 2000);
    return () => clearInterval(t);
  }, [game?.state, reload]);


  if (error && !game) return <p role="alert" className="text-sm text-red-400">{error}</p>;
  if (!game) return <p className="text-sm text-muted-foreground">Loading...</p>;

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const arenaActive = game.kind === 'arena' && (game.state === 'running' || game.state === 'finished');
  const me = game.players.find((p) => p.is_you);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="truncate text-xl font-semibold">{game.name}</h1>
        <StateBadge state={game.state} />
      </div>
      {arenaActive ? <ArenaPanel key={game.id} game={game} /> : (
        <>
          <Card>
            <CardContent className="space-y-1 text-sm">
              <p>{game.kind === 'galaxy' ? `Galaxy game on ${game.map?.replace('.map', '')}` : 'Arena game'}</p>
              {game.state === 'open' && <p>Waiting for the admin to start the game. {game.player_count} of {game.max_players} places taken.</p>}
              {game.state === 'starting' && <p>The galaxy is being generated. This can take a minute.</p>}
              {game.state === 'running' && (
                <>
                  <p data-testid="round">Round {game.round}</p>
                  <p data-testid="deadline">Round ends in {untilText(game.round_ends_at, now)}</p>
                  {game.my_empire_id && <p>Your empire: {game.my_empire_id}</p>}
                </>
              )}
              {game.state === 'finished' && <p>This game has ended.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Players</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm" data-testid="players">
                {game.players.map((p) => (
                  <li key={p.nickname} className="flex items-center justify-between">
                    <span>{p.nickname}{p.is_you ? ' (you)' : ''}</span>
                    {p.ready !== null && <Badge variant={p.ready ? 'default' : 'secondary'}>{p.ready ? 'Turn done' : 'Playing'}</Badge>}
                  </li>
                ))}
                {game.players.length === 0 && <li className="text-muted-foreground">Nobody yet.</li>}
              </ul>
            </CardContent>
          </Card>
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {game.state === 'open' && !game.joined && <Button disabled={busy} onClick={() => void act(() => api.join(game.id))}>Join</Button>}
        {game.state === 'open' && game.joined && <Button variant="outline" disabled={busy} onClick={() => void act(() => api.leave(game.id))}>Leave</Button>}
        {game.kind === 'galaxy' && game.state === 'running' && me && <Link to={`/games/${game.id}/galaxy`} className="self-center text-sm underline">Open galaxy</Link>}
        {game.kind === 'galaxy' && game.state === 'running' && me && (
          <Button disabled={busy} onClick={() => void act(() => api.ready(game.id, !me.ready))}>
            {me.ready ? 'Take back my turn' : 'End my turn'}
          </Button>
        )}
        {account.is_admin && <Link to="/admin" className="self-center text-sm underline">Admin</Link>}
      </div>
      {(problem || game.last_error) && <p role="alert" className="text-sm text-red-400">{problem || game.last_error}</p>}
    </div>
  );
}
