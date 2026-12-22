import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { GalaxyMap, TradePath } from '@/api/client';
import { errorText } from '@/lib/useAsync';

export function TradePathPreview({ gameId, demo, source, destination, systems, onChange }: {
  gameId?: string; demo: boolean; source: string; destination: string;
  systems: GalaxyMap['systems']; onChange: (path: TradePath | null) => void;
}) {
  const [path, setPath] = useState<TradePath | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setPath(null); setError(''); onChange(null);
    if (!destination || (!demo && !gameId)) return () => { active = false; };
    (demo ? api.demoTradePath(source, destination) : api.tradePath(gameId!, source, destination)).then((result) => {
      if (active) { setPath(result); onChange(result); }
    }, (reason: unknown) => { if (active) { setError(errorText(reason)); onChange({ status: 'unknown', systems: [], hops: [] }); } });
    return () => { active = false; };
  }, [gameId, demo, source, destination, onChange]);
  if (!destination) return null;
  if (error) return <p role="alert">Couldn’t check the trade path: {error}</p>;
  if (!path) return <p>Checking trade path…</p>;
  if (path.status === 'unknown') return <p>Path availability for another empire is unknown.</p>;
  if (path.status === 'unreachable') return <p>No route through your planets is currently available.</p>;
  return <div aria-label="Trade path preview"><p>{path.systems.map((id) => systems.find((system) => system.id === id)?.name ?? id).join(' → ')} · {path.hops.length} {path.hops.length === 1 ? 'hop' : 'hops'}{path.hops.length > 0 && ` · at least ${path.hops.length} ${path.hops.length === 1 ? 'turn' : 'turns'}`}</p>{path.hops.length > 1 && <p>Each hop takes one turn. Shipments wait or split when warp capacity is occupied by ships or troops.</p>}{path.hops.includes('warp') && <p>Warp capacity depends on the cargo and is checked when the route is created.</p>}</div>;
}
