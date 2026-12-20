import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FormEvent } from 'react';
import { api } from '@/api/client';
import type { AdminAccount, Game } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { useAccount, useAuth } from '@/features/auth/AuthContext';
import { StateBadge } from '@/features/games/GamePages';
import { errorText, useAsync } from '@/lib/useAsync';

type Tab = 'games' | 'accounts' | 'status';

export function AdminPage() {
  const account = useAccount();
  const [tab, setTab] = useState<Tab>('games');

  if (!account.is_admin) return <p className="text-sm text-muted-foreground">Admins only.</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Admin</h1>
      <div className="flex gap-1" role="tablist">
        {(['games', 'accounts', 'status'] as Tab[]).map((t) => (
          <Button key={t} role="tab" aria-selected={tab === t} size="sm" variant={tab === t ? 'default' : 'outline'} onClick={() => setTab(t)}>
            {t[0]!.toUpperCase() + t.slice(1)}
          </Button>
        ))}
      </div>
      {tab === 'games' && <Games />}
      {tab === 'accounts' && <Accounts />}
      {tab === 'status' && <Status />}
    </div>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? <p role="alert" className="text-sm text-red-400">{text}</p> : null;
}

const CAPTAIN_RANKS = ['Rookie', 'Cadet', 'Ensign', 'Lieutenant', 'Captain', 'Commander', 'Admiral'];

function Games() {
  const { onEvent } = useAuth();
  const games = useAsync(() => api.admin.games());
  const maps = useAsync(() => api.admin.maps());
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'galaxy' | 'arena'>('galaxy');
  const [map, setMap] = useState('2player-quickstart.map');
  const [players, setPlayers] = useState(4);
  const [budget, setBudget] = useState(1000);
  const [rounds, setRounds] = useState(3);
  const [captainRank, setCaptainRank] = useState('Lieutenant');
  const [flagshipRank, setFlagshipRank] = useState('Commander');
  const [minutes, setMinutes] = useState(1440);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => onEvent(() => void games.reload()), [onEvent, games.reload]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.admin.createGame({
        name, kind, round_length_minutes: minutes,
        ...(kind === 'galaxy'
          ? { map }
          : { max_players: players, settings: { budget, rounds, captain_rank: captainRank, flagship_rank: flagshipRank } }),
      });
      setName('');
      await games.reload();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Create a game</CardTitle>
          <CardDescription>Share the game code. Players register with it and land in the game.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void create(e)} className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="game-name">
              <Input id="game-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Kind" htmlFor="game-kind">
              <NativeSelect id="game-kind" value={kind} onChange={(e) => setKind(e.target.value as 'galaxy' | 'arena')}>
                <option value="galaxy">Galaxy</option>
                <option value="arena">Arena</option>
              </NativeSelect>
            </Field>
            {kind === 'galaxy' ? (
              <Field label="Map" htmlFor="game-map">
                <NativeSelect id="game-map" value={map} onChange={(e) => setMap(e.target.value)}>
                  {maps.data?.map((m) => (
                    <option key={m.file} value={m.file}>{m.name} ({m.max_players} players)</option>
                  ))}
                </NativeSelect>
              </Field>
            ) : (
              <>
                <Field label="Players" htmlFor="game-players">
                  <Input id="game-players" type="number" min={2} max={8} value={players} onChange={(e) => setPlayers(Number(e.target.value))} />
                </Field>
                <Field label="Battle Value limit" htmlFor="game-budget">
                  <Input id="game-budget" type="number" min={10} max={100000} step="0.1" value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
                </Field>
                <Field label="Rounds" htmlFor="game-rounds">
                  <Input id="game-rounds" type="number" min={1} max={30} value={rounds} onChange={(e) => setRounds(Number(e.target.value))} />
                </Field>
                <Field label="Captain rank" htmlFor="game-captain">
                  <NativeSelect id="game-captain" value={captainRank} onChange={(e) => setCaptainRank(e.target.value)}>
                    {CAPTAIN_RANKS.map((rank) => <option key={rank}>{rank}</option>)}
                  </NativeSelect>
                </Field>
                <Field label="Flagship rank" htmlFor="game-flagship">
                  <NativeSelect id="game-flagship" value={flagshipRank} onChange={(e) => setFlagshipRank(e.target.value)}>
                    {CAPTAIN_RANKS.map((rank) => <option key={rank}>{rank}</option>)}
                  </NativeSelect>
                </Field>
              </>
            )}
            <Field label="Round length (minutes)" htmlFor="game-minutes" hint="1440 is one day.">
              <Input id="game-minutes" type="number" min={1} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
            </Field>
            <div className="sm:col-span-2">
              <Problem text={error} />
              <Button type="submit">Create game</Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <Problem text={games.error} />
      <div className="space-y-3" data-testid="admin-games">
        {games.data?.map((g) => <GameRow key={g.id} game={g} reload={games.reload} />)}
        {games.data?.length === 0 && <p className="text-sm text-muted-foreground">No games yet.</p>}
      </div>
    </div>
  );
}

function GameRow({ game, reload }: { game: Game; reload: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState('10');
  const [progress, setProgress] = useState('');
  const [running, setRunning] = useState(false);
  const run = useRef<{ stop: boolean } | null>(null);
  useEffect(() => () => { if (run.current) run.current.stop = true; }, []);
  async function act(action: () => Promise<unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function simulate() {
    const count = Number(turns);
    if (!Number.isInteger(count) || count < 1 || count > 100) { setError('Choose a whole number of rounds between 1 and 100.'); return; }
    if (run.current || !window.confirm(`Advance "${game.name}" by up to ${count} rounds? This changes the live game and processes all players’ orders.`)) return;
    const job = { stop: false };
    run.current = job; setRunning(true); setError(null); setProgress(`Completed 0 of ${count} rounds.`);
    let completed = 0, expectedRound = game.round;
    try {
      while (completed < count && !job.stop) {
        const result = await api.admin.forceRound(game.id);
        completed += 1;
        setProgress(`Completed ${completed} of ${count} rounds · current round ${result.round}.`);
        if (result.state !== 'running') { setProgress(`Stopped after ${completed} of ${count} rounds: the game finished.`); break; }
        if (result.round !== expectedRound + 1) {
          setError(`Stopped after ${completed} rounds because the game changed concurrently. Check the current round before continuing.`);
          break;
        }
        expectedRound = result.round;
      }
      if (job.stop) setProgress(`Stopped after ${completed} of ${count} rounds.`);
    } catch (e) {
      setError(`Stopped after ${completed} completed ${completed === 1 ? 'round' : 'rounds'}: ${errorText(e)}. The current round may have completed; refresh the game before retrying.`);
    } finally {
      run.current = null; setRunning(false);
      try { await reload(); } catch { /* The next refresh can show the latest state. */ }
    }
  }
  const link = game.code ? `${location.origin}/register?code=${game.code}` : null;
  return (
    <Card size="sm" data-testid="admin-game">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="truncate">{game.name}</span>
          <StateBadge state={game.state} />
        </CardTitle>
        <CardDescription>
          {game.kind} · {game.player_count}/{game.max_players} players
          {game.state === 'running' ? ` · round ${game.round}` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {game.code && (
          <p>
            Game code: <code data-testid="game-code" className="rounded bg-muted px-1.5 py-0.5 text-base tracking-wider">{game.code}</code>
            {link && <button className="ml-2 text-xs underline" onClick={() => void navigator.clipboard?.writeText(link)}>copy link</button>}
          </p>
        )}
        <p className="text-muted-foreground">{game.players.map((p) => p.nickname).join(', ') || 'No players yet'}</p>
        <div className="flex flex-wrap gap-2">
          {game.kind === 'galaxy' && (game.state === 'running' || game.state === 'finished') && <Link className="inline-flex items-center rounded-md border border-border px-3 py-1 text-sm underline" to={`/admin/games/${encodeURIComponent(game.id)}/observe`}>Observe empire</Link>}
          {game.state === 'open' && <Button size="sm" disabled={game.player_count < (game.kind === 'arena' ? 2 : 1)} onClick={() => void act(() => api.admin.start(game.id))}>Start</Button>}
          {game.state === 'open' && <Button size="sm" variant="outline" onClick={() => void act(() => api.admin.newCode(game.id))}>New code</Button>}
          {game.state === 'running' && <Button size="sm" variant="outline" disabled={running} onClick={() => void act(() => api.admin.forceRound(game.id), 'End the round now?')}>End round now</Button>}
          {(game.state === 'open' || game.state === 'running') && <Button size="sm" variant="outline" disabled={running} onClick={() => void act(() => api.admin.end(game.id), 'End this game?')}>End game</Button>}
          {game.state !== 'starting' && <Button size="sm" variant="destructive" disabled={running} onClick={() => void act(() => api.admin.deleteGame(game.id), `Delete "${game.name}"? Its players are removed.`)}>Delete</Button>}
        </div>
        {game.state === 'running' && <div className="flex flex-wrap items-end gap-2"><label className="text-sm">Rounds to simulate<Input aria-label={`Rounds to simulate for ${game.name}`} type="number" min={1} max={100} step={1} value={turns} disabled={running} onChange={(event) => setTurns(event.target.value)} /></label>{running ? <Button size="sm" variant="outline" onClick={() => { if (run.current) run.current.stop = true; setProgress('Stopping after the current round…'); }}>Stop</Button> : <Button size="sm" variant="outline" onClick={() => void simulate()}>Simulate rounds</Button>}</div>}
        {game.state === 'running' && <p className="text-xs text-muted-foreground">Advances this live game one round at a time while this page stays open. Stop takes effect after the current round.</p>}
        {progress && <p role="status">{progress}</p>}
        <Problem text={error ?? game.last_error ?? null} />
      </CardContent>
    </Card>
  );
}

function Accounts() {
  const { account: me } = useAuth();
  const accounts = useAsync(() => api.admin.accounts());
  const [error, setError] = useState<string | null>(null);
  async function act(id: string, body: Parameters<typeof api.admin.updateAccount>[1]) {
    setError(null);
    try {
      await api.admin.updateAccount(id, body);
      await accounts.reload();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <div className="space-y-3">
      <Problem text={error ?? accounts.error} />
      <NewAccount onDone={accounts.reload} />
      {accounts.data?.map((a) => <AccountRow key={a.id} a={a} self={a.id === me?.id} act={act} />)}
    </div>
  );
}

function AccountRow({ a, self, act }: { a: AdminAccount; self: boolean; act: (id: string, b: Parameters<typeof api.admin.updateAccount>[1]) => Promise<void> }) {
  return (
    <Card size="sm">
      <CardContent className="space-y-2 text-sm">
        <p className="flex flex-wrap items-center gap-x-2">
          <strong>{a.nickname}</strong>
          <span className="text-muted-foreground">{a.email}</span>
          {a.is_admin && <span className="rounded bg-muted px-1.5 text-xs">admin</span>}
          {a.disabled && <span className="rounded bg-destructive/20 px-1.5 text-xs">disabled</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          {!self && <Button size="sm" variant="outline" onClick={() => void act(a.id, { disabled: !a.disabled })}>{a.disabled ? 'Enable' : 'Disable'}</Button>}
          {!self && <Button size="sm" variant="outline" onClick={() => void act(a.id, { is_admin: !a.is_admin })}>{a.is_admin ? 'Remove admin' : 'Make admin'}</Button>}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const pw = window.prompt(`New password for ${a.nickname} (at least 10 characters). Their sessions end.`);
              if (pw) void act(a.id, { new_password: pw });
            }}
          >
            Reset password
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function NewAccount({ onDone }: { onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Create an account</Button>;
  return (
    <Card size="sm">
      <CardContent>
        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            api.admin.createAccount({ email, nickname, password, is_admin: false }).then(
              async () => {
                setOpen(false);
                setEmail('');
                setNickname('');
                setPassword('');
                await onDone();
              },
              (err: unknown) => setError(errorText(err)),
            );
          }}
        >
          <Field label="Email" htmlFor="new-email"><Input id="new-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Nickname" htmlFor="new-nick"><Input id="new-nick" required value={nickname} onChange={(e) => setNickname(e.target.value)} /></Field>
          <Field label="Password" htmlFor="new-pass" hint="At least 10 characters."><Input id="new-pass" type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <div className="sm:col-span-3"><Problem text={error} /><Button type="submit" size="sm">Create</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

function Status() {
  const { data, error } = useAsync(() => api.admin.status());
  return (
    <Card>
      <CardContent className="space-y-1 text-sm">
        <Problem text={error} />
        {data && (
          <>
            <p>Registration: {data.registration}{data.dev_mode ? ' (development mode)' : ''}</p>
            <p>Accounts: {data.accounts}</p>
            <p>Games: {Object.entries(data.games).map(([k, v]) => `${v} ${k}`).join(', ')}</p>
            <p className="break-all text-muted-foreground">Battle engine: {data.engine}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
