import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { ResearchTree } from '@/features/mockups/ResearchTree';
import { useAuth } from '@/features/auth/AuthContext';
import industryData from '../../../../Data/industrydata.csv?raw';
import { FirstVisitTip } from './FirstVisitTip';

const researchCenters = industryData.trim().split(/\r?\n/).slice(1).map((line) => line.split(','))
  .filter((row) => ['BRC', 'ARC', 'IRC'].includes(row[2] ?? ''))
  .map((row) => ({ id: row[0]!, output: Number(row[10]) }));

export function ResearchPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent, account } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoResearch() : api.research(id), [demo, id]);
  const map = useAsync(() => demo ? api.demoMap() : api.galaxyMap(id), [demo, id]);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  return <div className="space-y-4">

    {demo && <p className="text-sm text-muted-foreground">Shared demo research · changes apply to everyone.</p>}
    {error && <p role="alert">{error}</p>}
    {data ? <ResearchTree research={data} income={map.data ? (() => {
      const systems = map.data.systems.filter((system) => system.owner_id === map.data!.empire_id);
      const centers = researchCenters.reduce((count, center) => count + systems.reduce((sum, system) => sum + (system.industry?.[center.id] ?? 0), 0), 0);
      const points = researchCenters.reduce((count, center) => count + center.output * systems.reduce((sum, system) => sum + (system.industry?.[center.id] ?? 0), 0), 0);
      return { centers, points };
    })() : undefined} pendingKey={`cosmica-research-pending:${demo ? 'demo' : `${id}:${account?.id ?? 'unknown'}`}`} onAllocate={(techId, points, signal) => demo ? api.demoSetResearch(techId, points, signal) : api.setResearch(id, techId, points, signal)} onSetTarget={async (targets) => { const result = demo ? await api.demoResearchTargets(targets) : await api.researchTargets(id, targets); await reload(); return result; }} /> : !error && <p>Loading research…</p>}
    <FirstVisitTip id="research">Research points improve a technology’s completion chance; unfinished progress carries over. Targets guide automatic allocation when no points are allocated manually.</FirstVisitTip>
  </div>;
}
