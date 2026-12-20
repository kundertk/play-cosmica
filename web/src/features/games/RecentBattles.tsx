import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { useAsync } from '@/lib/useAsync';

/** Only battles the server authorizes for this empire are returned. */
export function RecentBattles({ gameId, round, demo = false }: { gameId?: string; round?: number; demo?: boolean }) {
  const { onEvent } = useAuth();
  const base = demo ? '/demo' : `/games/${encodeURIComponent(gameId ?? '')}`;
  const { data, reload } = useAsync(() => api.galaxyBattles(base), [base]);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === gameId) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, gameId, onEvent, reload]);
  const recent = data?.filter((battle) => battle.round === (round ?? 0) - 1) ?? [];
  if (!recent.length) return null;
  const path = demo ? '/game-demo' : `/games/${encodeURIComponent(gameId ?? '')}`;
  return <section aria-label="Battles last round" className="rounded-md border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-sm">
    <strong>Battles in round {round! - 1}</strong>
    {recent.map((battle) => <div key={battle.id}>{battle.system_name} · {battle.survivors} of {battle.ships} ships survived · <Link className="underline" to={`${path}/battles/${encodeURIComponent(battle.id)}`}>Watch replay</Link></div>)}
    <Link className="underline" to={`${path}/reports`}>View round reports</Link>
  </section>;
}
