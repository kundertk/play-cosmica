import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { ResearchTree } from '@/features/mockups/ResearchTree';
import { useAuth } from '@/features/auth/AuthContext';

export function ResearchPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoResearch() : api.research(id), [demo, id]);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  return <div className="space-y-4">
    <Link className="text-sm underline" to={demo ? '/game-demo' : `/games/${id}/galaxy`}>Back to galaxy</Link>
    {demo && <p className="text-sm text-muted-foreground">Shared demo research · changes apply to everyone.</p>}
    {error && <p role="alert">{error}</p>}
    {data ? <ResearchTree research={data} onAllocate={async (techId, points) => {
      if (demo) await api.demoSetResearch(techId, points);
      else await api.setResearch(id, techId, points);
      await reload();
    }} /> : !error && <p>Loading research…</p>}
  </div>;
}
