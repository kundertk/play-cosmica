import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { useAsync } from '@/lib/useAsync';

export function GalaxyDesignsPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const base = demo ? '/game-demo' : `/games/${id}`;
  const apiBase = demo ? '/demo' : `/games/${encodeURIComponent(id)}`;
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => api.galaxyDesigner(apiBase), [apiBase]);
  const [researchedOnly, setResearchedOnly] = useState(true);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  return <div className="space-y-4"><Link to={demo ? base : `${base}/galaxy`} className="text-sm underline">Back to galaxy</Link><h1 className="text-xl font-semibold">Ship and drone designs</h1>
    {demo && <p className="text-sm text-muted-foreground">Shared demo designs · changes apply to everyone.</p>}
    {error && <p role="alert">{error}</p>}{!data && !error && <p>Loading designs…</p>}
    {data && <><p>{data.designs_left} designs available this turn</p><div className="flex flex-wrap gap-3"><Link className="underline" to={`${base}/designs/new/ship`}>New ship</Link><Link className="underline" to={`${base}/designs/new/drone`}>New drone</Link></div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={researchedOnly} onChange={(event) => setResearchedOnly(event.target.checked)} />Show only researched technology</label>
      {data.designs.filter((design) => !researchedOnly || design.researched).map((design) => <article key={design.id} className={`flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 ${design.researched ? '' : 'opacity-60'}`}><div className="flex-1"><h2 className="font-semibold">{design.name}</h2><p className="text-sm text-muted-foreground">{design.kind} · {design.hull_name} {design.ok ? `· BV ${design.battle_value}` : `· ${design.errors.join(' ')}`}</p></div><Link className="underline" to={`${base}/designs/${encodeURIComponent(design.id)}`}>Edit</Link><Link className="underline" to={`${base}/designs/new/${design.kind}?from=${encodeURIComponent(design.id)}`}>Copy and edit</Link></article>)}
    </>}
  </div>;
}
