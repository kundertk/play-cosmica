import { Link, NavLink } from 'react-router-dom';

/** Shared navigation for the same game, including its public demo. */
export function GameSectionNav({ gameId, demo = false }: { gameId: string; demo?: boolean }) {
  const base = demo ? '/game-demo' : `/games/${encodeURIComponent(gameId)}`;
  const links = [
    ['Empire', 'empire'], ['Research', 'research'], ['Orders', 'orders'], ['Designs', 'designs'],
    ['Shipyard and military', 'production'], ['Ships and captains', 'command'], ['Diplomacy', 'diplomacy'],
    ['Market', 'market'], ['Round reports', 'reports'],
  ];
  return <nav aria-label="Game sections" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
    <Link className="underline" to={demo ? base : `${base}/galaxy`}>Back to galaxy</Link>
    {links.map(([label, path]) => <NavLink key={path} className={({ isActive }) => isActive ? 'font-semibold underline' : 'underline'} to={`${base}/${path}`}>{label}</NavLink>)}
  </nav>;
}
