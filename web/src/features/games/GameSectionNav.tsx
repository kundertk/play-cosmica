import { Link, NavLink } from 'react-router-dom';
import { ProductionAttentionLink } from './ProductionAttentionLink';
import { ResearchAttentionLink } from './ResearchAttentionLink';
import { api } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import { useEffect } from 'react';

/** Shared navigation for the same game, including its public demo. */
export function GameSectionNav({ gameId, demo = false }: { gameId: string; demo?: boolean }) {
  const base = demo ? '/game-demo' : `/games/${encodeURIComponent(gameId)}`;
  const map = useAsync(() => demo ? api.demoMap() : api.galaxyMap(gameId), [demo, gameId]);
  const { onEvent } = useAuth();
  useEffect(() => onEvent((event) => { if (!demo && event.game_id === gameId) void map.reload(); }), [demo, gameId, onEvent, map.reload]);
  const links = [
    ['Empire', 'empire'], ['Research', 'research'], ['Orders', 'orders'], ['Designs', 'designs'],
    ['Shipyard and military', 'production'], ['Ships and captains', 'command'], ['Diplomacy', 'diplomacy'],
    ['Market', 'market'], ['Round reports', 'reports'],
  ];
  return <nav aria-label="Game sections" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
    <Link className="underline" to={demo ? base : `${base}/galaxy`}>Back to galaxy</Link>
    {links.map(([label, path]) => path === 'production' ? <ProductionAttentionLink key={path} gameId={gameId} demo={demo} /> : path === 'research' ? <ResearchAttentionLink key={path} to={`${base}/research`} points={map.data?.research_points_available} /> : <NavLink key={path} className={({ isActive }) => isActive ? 'font-semibold underline' : 'underline'} to={`${base}/${path}`}>{label}</NavLink>)}
  </nav>;
}
