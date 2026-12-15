import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { Schemas } from '@/api/client';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAsync } from '@/lib/useAsync';
import { DesignSummary } from './DesignSummary';
import { useCatalog } from './catalog';
import { hullSprite, useHullPortraits } from './HullPreview';

const SHIP_STATUS: Record<Schemas['RoundShipOut']['status'], string> = {
  survived: 'Survived',
  destroyed: 'Destroyed',
  captured: 'Captured',
  did_not_fight: 'Did not fight',
};

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const clock = (ticks: number) => `${Math.floor(ticks / 50 / 60)}:${String(Math.floor((ticks / 50) % 60)).padStart(2, '0')}`;

/** The results of a fought round: /games/:id/rounds/:round. Places and points, the replay, and every fleet's designs. */
export function RoundPage() {
  const { id = '', round = '1' } = useParams();
  const n = Number(round);
  const data = useAsync(() => api.arenaRound(id, n), [id, n]);
  const arena = useAsync(() => api.arena(id), [id]);
  const [open, setOpen] = useState<string | null>(null);
  const catalog = useCatalog();
  const hulls = useMemo(() => {
    const result = new Set<string>();
    for (const fleet of data.data?.fleets ?? []) {
      for (const entry of fleet.entries) {
        const design = fleet.designs[entry.ref];
        const hull = design && catalog?.hull('ship', design.hull);
        if (hull) result.add(hull.abr as string);
      }
    }
    return [...result];
  }, [data.data, catalog]);
  const portraits = useHullPortraits(hulls);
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
          {r.fleets.map((fleet) => {
            const active = fleet.entries.find((entry) => open === `${fleet.nickname}/${entry.ref}`);
            const design = active && fleet.designs[active.ref];
            return (
              <section key={fleet.nickname} data-testid="revealed-fleet" className="space-y-2">
                <h2 className="font-medium">{fleet.nickname}</h2>
                <ul className="flex flex-wrap gap-2">
                  {fleet.entries.map((entry) => {
                    const design = fleet.designs[entry.ref];
                    const hull = design && catalog?.hull('ship', design.hull);
                    const abr = hull?.abr as string | undefined;
                    const key = `${fleet.nickname}/${entry.ref}`;
                    const ships = entry.ships ?? [];
                    const totals = Object.entries(SHIP_STATUS).flatMap(([status, label]) => {
                      const count = ships.filter((ship) => ship.status === status).length;
                      return count ? [`${count} ${label.toLowerCase()}`] : [];
                    });
                    return (
                      <li key={entry.ref} className="w-[calc(50%-0.25rem)] min-w-0 sm:w-36">
                        <button type="button" aria-expanded={open === key} aria-label={`${entry.count} × ${design?.name ?? entry.ref}`}
                          className="flex h-full w-full flex-col rounded-lg border border-border bg-muted/30 p-2 text-left hover:border-primary/60 aria-expanded:border-primary"
                          onClick={() => setOpen(open === key ? null : key)}>
                          <div className="aspect-[4/3] w-full">
                            {abr && <img className="size-full object-contain" src={portraits[abr] ?? hullSprite(abr)} alt="" data-testid="ship-portrait" />}
                          </div>
                          <span className="break-words font-medium">{entry.count} × {design?.name ?? entry.ref}</span>
                          {hull && <span className="text-xs text-muted-foreground">{hull.name as string}</span>}
                          {fleet.flagship === entry.ref && <span className="text-xs font-medium">Flagship design</span>}
                          {totals.length > 0 && <span className="mt-1 text-xs text-muted-foreground">{totals.join(' · ')}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {active && design && (
                  <div className="space-y-2">
                    {(active.ships?.length ?? 0) > 0 && (
                      <ul aria-label={`${design.name} ship outcomes`} className="space-y-1 text-xs" data-testid="ship-outcomes">
                        {active.ships?.map((ship, index) => (
                          <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-2 rounded border border-border px-2 py-1.5">
                            <span>{ship.name}</span>
                            <span className="text-muted-foreground">
                              {ship.captured_by ? `Captured by ${ship.captured_by}` : SHIP_STATUS[ship.status]}
                              {ship.hull_percent != null && ` · ${ship.hull_percent}% hull`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <DesignSummary design={design} drones={fleet.designs} />
                  </div>
                )}
              </section>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex justify-between text-sm">
        {n > 1 ? <Link className="underline" to={`/games/${id}/rounds/${n - 1}`}>← Round {n - 1}</Link> : <span />}
        {n < total ? <Link className="underline" to={`/games/${id}/rounds/${n + 1}`}>Round {n + 1} →</Link> : <span />}
      </div>
    </div>
  );
}
