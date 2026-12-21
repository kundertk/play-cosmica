import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { useAsync } from '@/lib/useAsync';

export function ProductionAttentionLink({ gameId, demo = false }: { gameId: string; demo?: boolean }) {
  const { onEvent } = useAuth();
  const { data, reload } = useAsync(async () => {
    const [map, production] = await Promise.all([demo ? api.demoMap() : api.galaxyMap(gameId), demo ? api.demoProduction() : api.production(gameId)]);
    return map.systems.filter((system) => system.owner_id === map.empire_id && (system.shipyard_capacity ?? 0) > 0 && !production.orders.some((order) => order.system_id === system.id && order.operation === 'Add Ship')).length;
  }, [gameId, demo]);
  useEffect(() => onEvent((event) => { if (!demo && event.game_id === gameId) void reload(); }), [demo, gameId, onEvent, reload]);
  const count = data ?? 0;
  return <Link className="game-attention-link self-center text-sm underline" data-attention={count > 0 || undefined} to={demo ? '/game-demo/production' : `/games/${encodeURIComponent(gameId)}/production`}>Shipyard and military{count > 0 && <span className="game-attention-badge">{count} {count === 1 ? 'yard' : 'yards'} without ships queued</span>}</Link>;
}
