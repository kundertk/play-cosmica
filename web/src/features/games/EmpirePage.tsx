import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { useAsync } from '@/lib/useAsync';
import { ResearchAttentionLink } from './ResearchAttentionLink';

const countLabel = (count: number, singular: string, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

export function EmpirePage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(async () => {
    const [galaxy, units, research, diplomacy, game] = await Promise.all(demo
      ? [api.demoMap(), api.demoUnits(), api.demoResearch(), api.demoDiplomacy(), Promise.resolve(null)] as const
      : [api.galaxyMap(id), api.galaxyUnits(id), api.research(id), api.diplomacy(id), api.game(id)] as const);
    return { galaxy, units, research, diplomacy, game };
  }, [demo, id]);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  const base = demo ? '/game-demo' : `/games/${id}`;
  const systems = data?.galaxy.systems.filter((system) => system.owner_id === data.galaxy.empire_id) ?? [];
  const player = data?.game?.players.find((member) => member.is_you);
  return <div className="space-y-4"><Link className="text-sm underline" to={demo ? base : `${base}/galaxy`}>Back to galaxy</Link><h1 className="text-xl font-semibold">Empire overview</h1>
    {demo && <p className="text-sm text-muted-foreground">Shared game demo · changes apply to everyone.</p>}
    {error && <p role="alert">{error}</p>}{!data && !error && <p>Loading empire…</p>}
    {data && <><p>Empire {data.galaxy.empire_id} · Round {data.galaxy.round}{player?.ready != null && ` · ${player.ready ? 'Turn ended' : 'Turn in progress'}`}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <section className="rounded-lg border border-border p-4"><h2 className="font-semibold">Economy</h2><p>{data.diplomacy.credits.toLocaleString()} credits available</p><p>{systems.length} owned systems · {systems.reduce((sum, system) => sum + system.cities, 0)} cities</p></section>
        <section className="rounded-lg border border-border p-4"><h2 className="font-semibold">Forces</h2><p>{countLabel(data.units.filter((unit) => unit.kind === 'ship').length, 'ship')} · {countLabel(data.units.filter((unit) => unit.kind === 'regiment').length, 'regiment')}</p><p>{countLabel(data.units.filter((unit) => unit.from_system !== unit.to_system).length, 'unit')} in transit</p><Link className="text-sm underline" to={`${base}/command`}>Ships and captains</Link></section>
        <section className="rounded-lg border border-border p-4"><h2 className="font-semibold">Research</h2><p>{data.research.available_points} points available · {data.research.used_points} allocated</p><p>{data.research.technologies.filter((technology) => technology.completed).length} technologies completed</p><ResearchAttentionLink to={`${base}/research`} label="Research tree" points={data.research.available_points} /></section>
        <section className="rounded-lg border border-border p-4"><h2 className="font-semibold">Orders and relations</h2><p>{data.galaxy.trade_routes.filter((route) => route.can_cancel).length} outgoing trade routes</p><p>{data.diplomacy.empires.filter((empire) => empire.alive).length} other active empires</p><Link className="text-sm underline" to={`${base}/orders`}>Review orders</Link></section>
      </div>
      <section className="space-y-2 rounded-lg border border-border p-4" aria-label="Owned systems"><h2 className="font-semibold">Owned systems</h2>{systems.length === 0 ? <p>No owned systems.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>System</th><th>Cities</th><th>Alloy stored / per turn</th><th>Crystals stored / per turn</th><th>Arrays stored / per turn</th></tr></thead><tbody>{systems.map((system) => <tr key={system.id}><th scope="row">{system.name}</th><td>{system.cities}</td>{(['alloy', 'energy_crystals', 'intelligent_arrays'] as const).map((resource) => <td key={resource}>{system.resources && system.production ? `${system.resources[resource]} / ${system.production[resource]}` : 'Unavailable'}</td>)}</tr>)}</tbody></table></div>}</section>
    </>}
  </div>;
}
