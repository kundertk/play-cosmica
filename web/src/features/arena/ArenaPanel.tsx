import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import type { ArenaState, DesignOut, Game, StandingOut } from '@/api/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { NativeSelect } from '@/components/ui/input';
import { useAuth } from '@/features/auth/AuthContext';
import { errorText, untilText, useAsync, useNow } from '@/lib/useAsync';

interface Draft {
  entries: { design_id: string; count: number }[];
  flagship: string | null;
}

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

export function Standings({ rows, title = 'Standings' }: { rows: StandingOut[]; title?: string }) {
  if (rows.length === 0) return null;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm" data-testid="standings">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="w-8">#</th><th>Player</th><th className="text-right">Points</th><th className="text-right">Wins</th></tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.nickname} className={s.is_you ? 'font-medium' : ''}>
                <td>{s.rank}</td><td>{s.nickname}{s.is_you ? ' (you)' : ''}</td><td className="text-right tabular-nums">{s.points}</td><td className="text-right tabular-nums">{s.firsts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** What an Arena game page shows once it runs: the round, your fleet, who is ready, the results so far. */
export function ArenaPanel({ game }: { game: Game }) {
  const { onEvent } = useAuth();
  const state = useAsync(() => api.arena(game.id), [game.id, game.state, game.round]);
  useEffect(() => onEvent((e) => e.game_id === game.id && void state.reload()), [onEvent, state.reload, game.id]);
  const now = useNow(1000);
  if (state.error && !state.data) return <p role="alert" className="text-sm text-red-400">{state.error}</p>;
  const arena = state.data;
  if (!arena) return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardContent className="space-y-1 text-sm">
          {arena.state === 'running' && (
            <>
              <p data-testid="round">Round {arena.round} of {arena.rounds_total}</p>
              <p data-testid="deadline">Round ends in {untilText(arena.round_ends_at, now)}</p>
            </>
          )}
          {arena.state === 'finished' && <p data-testid="finished">The game is over after {arena.rounds.length} round{arena.rounds.length === 1 ? '' : 's'}.</p>}
          <p className="text-muted-foreground">Fleet limit {fmt(arena.budget)} Battle Value · captains {arena.settings['captain_rank'] as string}, flagship {arena.settings['flagship_rank'] as string}</p>
        </CardContent>
      </Card>

      {arena.state === 'finished' && arena.podium && (
        <Card size="sm">
          <CardHeader><CardTitle>Final standings</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-1 text-sm" data-testid="podium">
              {arena.podium.map((s) => (
                <li key={s.nickname} className="flex justify-between"><span>{s.rank}. {s.nickname}{s.is_you ? ' (you)' : ''}</span><span className="tabular-nums">{s.points} points</span></li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      {arena.state === 'running' && game.joined && <FleetBuilder game={game} arena={arena} reload={state.reload} />}
      {arena.state === 'running' && (
        <Card size="sm">
          <CardHeader><CardTitle>Players</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm" data-testid="players">
              {arena.players.map((p) => (
                <li key={p.nickname} className="flex items-center justify-between">
                  <span>{p.nickname}{p.is_you ? ' (you)' : ''}</span>
                  <Badge variant={p.ready ? 'default' : 'secondary'}>{p.ready ? 'Ready' : 'Planning'}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Standings rows={arena.standings} title={arena.state === 'finished' ? 'All results' : 'Standings'} />

      {arena.rounds.length > 0 && (
        <Card size="sm">
          <CardHeader><CardTitle>Rounds fought</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm" data-testid="rounds">
              {arena.rounds.map((r) => {
                const mine = r.places.find((p) => p.is_you);
                return (
                  <li key={r.round}>
                    <Link className="flex justify-between underline-offset-2 hover:underline" to={`/games/${game.id}/rounds/${r.round}`}>
                      <span>Round {r.round}</span>
                      <span className="text-muted-foreground">{mine ? `you placed ${mine.place} of ${r.places.length}, ${mine.points} points` : `winner ${r.places[0]?.nickname ?? ''}`}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FleetBuilder({ game, arena, reload }: { game: Game; arena: ArenaState; reload: () => Promise<void> }) {
  const library = useAsync(() => api.designs());
  const saved = JSON.stringify({
    entries: arena.my_fleet?.entries.map((e) => ({ design_id: e.design_id, count: e.count })) ?? [],
    flagship: arena.my_fleet?.flagship ?? null,
  } satisfies Draft);
  const [draft, setDraft] = useState<Draft>(() => JSON.parse(saved));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // a fresh round, or the fleet changed on the server (another tab): start from what is saved
  useEffect(() => setDraft(JSON.parse(saved)), [saved, arena.round]);

  const designs = useMemo(() => new Map((library.data ?? []).map((d) => [d.id, d])), [library.data]);
  const ships = (library.data ?? []).filter((d) => d.kind === 'ship' && d.ok);
  const locked = arena.my_fleet?.ready === true;
  const nameOf = (id: string) => designs.get(id)?.name ?? arena.my_fleet?.entries.find((e) => e.design_id === id)?.name ?? id;
  const valueOf = (id: string): number => designs.get(id)?.battle_value ?? arena.my_fleet?.entries.find((e) => e.design_id === id)?.battle_value ?? 0;
  const dirty = JSON.stringify(draft) !== saved;
  const updatedTotal = Math.round(10 * draft.entries.reduce((n, e) => n + e.count * valueOf(e.design_id), 0)) / 10;
  const total = dirty ? updatedTotal : arena.my_fleet?.total_value ?? 0;
  const stale = arena.my_fleet?.entries.some((e) => e.stale) ?? false;
  const count = draft.entries.reduce((n, e) => n + e.count, 0);
  const over = total > arena.budget + 1e-9;
  const invalidSize = count > 150 || draft.entries.length > 40;

  const setCount = (id: string, n: number) =>
    setDraft((d) => ({ ...d, entries: d.entries.map((e) => (e.design_id === id ? { ...e, count: Math.max(1, Math.min(200, n)) } : e)) }));
  const remove = (id: string) => setDraft((d) => ({ entries: d.entries.filter((e) => e.design_id !== id), flagship: d.flagship === id ? null : d.flagship }));
  const add = (id: string) => {
    if (!id) return;
    setDraft((d) => (d.entries.some((e) => e.design_id === id) ? { ...d, entries: d.entries.map((e) => (e.design_id === id ? { ...e, count: e.count + 1 } : e)) } : { ...d, entries: [...d.entries, { design_id: id, count: 1 }] }));
  };

  async function run(action: () => Promise<unknown>) {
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
  const save = () => api.saveFleet(game.id, { entries: draft.entries, flagship: draft.flagship });

  return (
    <Card size="sm" data-testid="fleet">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span>Your fleet</span>
          {locked && <Badge>Ready</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div>
          <p className="flex justify-between">
            <span data-testid="fleet-total" className={over ? 'text-red-400' : ''}>{fmt(total)} of {fmt(arena.budget)}</span>
            <span className="text-muted-foreground">{count} ship{count === 1 ? '' : 's'}</span>
          </p>
          <Progress value={Math.min(100, (total / arena.budget) * 100)} aria-label="Battle Value used" />
        </div>

        {draft.entries.length === 0 && <p className="text-muted-foreground">No ships yet. Add designs below{arena.last_fleet ? ', or copy last round’s fleet' : ''}.</p>}
        <ul className="space-y-1" data-testid="fleet-entries">
          {draft.entries.map((e) => (
            <li key={e.design_id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2 py-1" data-testid="fleet-entry">
              <span className="min-w-32 flex-1">
                {nameOf(e.design_id)} <span className="text-xs text-muted-foreground">{fmt((!dirty ? arena.my_fleet?.entries.find((s) => s.design_id === e.design_id)?.battle_value : undefined) ?? valueOf(e.design_id))} each</span>
                {arena.my_fleet?.entries.find((s) => s.design_id === e.design_id)?.stale && !dirty && <span className="ml-1 text-xs text-amber-400" title="The library design changed since you saved this fleet. Save again to use the new version.">changed</span>}
              </span>
              <Button size="icon-xs" variant="outline" disabled={locked} aria-label={`Fewer ${nameOf(e.design_id)}`} onClick={() => setCount(e.design_id, e.count - 1)}>−</Button>
              <span className="w-8 text-center tabular-nums" data-testid="entry-count">{e.count}</span>
              <Button size="icon-xs" variant="outline" disabled={locked} aria-label={`More ${nameOf(e.design_id)}`} onClick={() => setCount(e.design_id, e.count + 1)}>+</Button>
              <label className="flex items-center gap-1 text-xs">
                <input type="radio" name="flagship" disabled={locked} checked={draft.flagship === e.design_id} aria-label={`Flagship: ${nameOf(e.design_id)}`}
                  onChange={() => setDraft((d) => ({ ...d, flagship: e.design_id }))} />
                Flagship
              </label>
              <Button size="xs" variant="ghost" disabled={locked} aria-label={`Remove ${nameOf(e.design_id)}`} onClick={() => remove(e.design_id)}>✕</Button>
            </li>
          ))}
        </ul>

        {!locked && (
          <div className="flex flex-wrap gap-2">
            <NativeSelect className="min-w-48 flex-1" aria-label="Design to add" value="" onChange={(e) => add(e.target.value)}>
              <option value="">Add a ship design…</option>
              <optgroup label="Your designs">
                {ships.filter((d) => !d.stock).map((d) => <option key={d.id} value={d.id}>{d.name} ({fmt(d.battle_value ?? 0)})</option>)}
              </optgroup>
              <optgroup label="Stock designs">
                {ships.filter((d) => d.stock).map((d) => <option key={d.id} value={d.id}>{d.name}, {d.hull_name} ({fmt(d.battle_value ?? 0)})</option>)}
              </optgroup>
            </NativeSelect>
            {arena.last_fleet && draft.entries.length === 0 && (
              <Button size="sm" variant="outline" onClick={() => setDraft({ entries: arena.last_fleet!.map((e) => ({ design_id: e.design_id, count: e.count })), flagship: null })}>Copy last round’s fleet</Button>
            )}
            <Link to="/designs" className="self-center text-xs underline">Designs</Link>
          </div>
        )}

        {problem && <p role="alert" className="text-red-400">{problem}</p>}
        {invalidSize && <p role="alert" className="text-red-400">A fleet can contain up to 150 ships and 40 designs.</p>}
        {over && <p role="alert" className="text-red-400">Over the limit by {fmt(total - arena.budget)}.</p>}
        <div className="flex flex-wrap gap-2">
          {!locked && (
            <>
              <Button disabled={busy || (!dirty && !stale) || updatedTotal > arena.budget || invalidSize} onClick={() => void run(save)}>Save fleet</Button>
              <Button variant="secondary" disabled={busy || over || invalidSize || count === 0} onClick={() => void run(async () => { if (dirty) await save(); await api.ready(game.id, true); })}>
                {dirty ? 'Save and ready' : 'Ready'}
              </Button>
            </>
          )}
          {locked && <Button variant="outline" disabled={busy} onClick={() => void run(() => api.ready(game.id, false))}>Not ready, change my fleet</Button>}
        </div>
        <p className="text-xs text-muted-foreground">Other players cannot see your fleet until the fight. Without a fleet you place last.</p>
      </CardContent>
    </Card>
  );
}

export type { DesignOut };
