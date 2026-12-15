import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAsync } from '@/lib/useAsync';
import { DesignSummary } from './DesignSummary';

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const clock = (ticks: number) => `${Math.floor(ticks / 50 / 60)}:${String(Math.floor((ticks / 50) % 60)).padStart(2, '0')}`;

/** The results of a fought round: /games/:id/rounds/:round. Places and points, the replay, and every fleet's designs. */
export function RoundPage() {
  const { id = '', round = '1' } = useParams();
  const n = Number(round);
  const data = useAsync(() => api.arenaRound(id, n), [id, n]);
  const arena = useAsync(() => api.arena(id), [id]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (data.data && window.location.hash === '#fleets') document.getElementById('fleets')?.scrollIntoView();
  }, [data.data]);
  if (data.error) return <p role="alert" className="text-sm text-red-400">{data.error}</p>;
  const r = data.data;
  if (!r) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const total = arena.data?.rounds.length ?? n;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Round {r.round} results</h1>
        <Link to={`/games/${id}`} className="text-sm underline">Back to the game</Link>
      </div>

      <Card size="sm">
        <CardContent className="space-y-2 text-sm">
          <table className="w-full" data-testid="places">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="w-8">#</th><th>Player</th><th className="text-right">Points</th><th className="text-right">Ships</th><th className="text-right">Value left</th></tr>
            </thead>
            <tbody>
              {r.places.map((p) => (
                <tr key={p.nickname} className={p.is_you ? 'font-medium' : ''}>
                  <td>{p.place}</td>
                  <td>{p.nickname}{p.is_you ? ' (you)' : ''}{p.ships_start === 0 ? <span className="ml-1 text-xs text-muted-foreground">no fleet</span> : p.out_at != null ? <span className="ml-1 text-xs text-muted-foreground">out at {clock(p.out_at)}</span> : null}</td>
                  <td className="text-right tabular-nums">{p.points}</td>
                  <td className="text-right tabular-nums">{p.ships_left}/{p.ships_start}</td>
                  <td className="text-right tabular-nums">{fmt(p.value_left)}/{fmt(p.value_start)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.battle ? (
            <p className="text-muted-foreground">
              {r.ended_by === 'maxTicks' ? `The time limit was reached after ${clock(r.ticks)}: survivors rank by the Battle Value they have left.` : `Fought to the end in ${clock(r.ticks)}.`}
            </p>
          ) : (
            <p className="text-muted-foreground">Fewer than two fleets came, so there was no fight.</p>
          )}
          {r.battle && (
            <Link className={buttonVariants()} to={`/games/${id}/rounds/${r.round}/battle`}>
              Watch the battle
            </Link>
          )}
        </CardContent>
      </Card>

      <Card size="sm" id="fleets">
        <CardHeader><CardTitle>The fleets</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {r.fleets.length === 0 && <p className="text-muted-foreground">Nobody sent a fleet.</p>}
          {r.fleets.map((f) => (
            <div key={f.nickname} data-testid="revealed-fleet">
              <p className="font-medium">{f.nickname}</p>
              <ul className="ml-1 space-y-1">
                {f.entries.map((e) => {
                  const design = f.designs[e.ref];
                  const key = `${f.nickname}/${e.ref}`;
                  return (
                    <li key={e.ref}>
                      <button className="underline-offset-2 hover:underline" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
                        {e.count} × {design?.name ?? e.ref}
                      </button>
                      {f.flagship === e.ref && <span className="ml-1 text-xs text-muted-foreground">flagship</span>}
                      {open === key && design && <div className="mt-1"><DesignSummary design={design} drones={f.designs} /></div>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex justify-between text-sm">
        {n > 1 ? <Link className="underline" to={`/games/${id}/rounds/${n - 1}`}>← Round {n - 1}</Link> : <span />}
        {n < total ? <Link className="underline" to={`/games/${id}/rounds/${n + 1}`}>Round {n + 1} →</Link> : <span />}
      </div>
    </div>
  );
}
