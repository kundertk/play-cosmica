import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { useAsync } from '@/lib/useAsync';
import { errorText } from '@/lib/useAsync';
import { DesignStatsChips, useDesignBrowser } from '@/features/arena/DesignBrowser';
import { designResearched } from '@/features/arena/designResearch';
import type { DesignOut } from '@/api/client';

export function GalaxyDesignsPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const base = demo ? '/game-demo' : `/games/${id}`;
  const apiBase = demo ? '/demo' : `/games/${encodeURIComponent(id)}`;
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => api.galaxyDesigner(apiBase), [apiBase]);
  const [researchedOnly, setResearchedOnly] = useState(true);
  const personal = useAsync(() => demo ? Promise.resolve([]) : api.designs(), [demo]);
  const [importing, setImporting] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const browser = useDesignBrowser((data?.designs ?? []).filter((design) => !researchedOnly || design.researched));
  const canResearch = (design: DesignOut) => !!data && designResearched(design, data.catalog, personal.data ?? []);
  const libraryBrowser = useDesignBrowser((personal.data ?? []).filter((design) => !researchedOnly || canResearch(design)));
  async function importDesign(ref: string) {
    setImporting(ref);
    setImportError(null);
    try { await api.galaxyImportDesign(apiBase, ref); await reload(); }
    catch (error) { setImportError(errorText(error)); }
    finally { setImporting(null); }
  }
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  return <div className="space-y-4"><Link to={demo ? base : `${base}/galaxy`} className="text-sm underline">Back to galaxy</Link><h1 className="text-xl font-semibold">Ship and drone designs</h1>
    {demo && <p className="text-sm text-muted-foreground">Shared demo designs · changes apply to everyone.</p>}
    {error && <p role="alert">{error}</p>}{!data && !error && <p>Loading designs…</p>}
    {data && <><p>{data.designs_left} designs available this turn</p><div className="flex flex-wrap gap-3"><Link className="underline" to={`${base}/designs/new/ship`}>New ship</Link><Link className="underline" to={`${base}/designs/new/drone`}>New drone</Link>{!demo && <a className="underline" href="#library-designs">Add from library</a>}</div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={researchedOnly} onChange={(event) => setResearchedOnly(event.target.checked)} />Show only researched technology</label>
      {browser.controls}
      {browser.visible.map((design) => <article key={design.id} className={`flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 ${design.researched ? '' : 'opacity-60'}`}><div className="flex-1"><h2 className="font-semibold">{design.name}</h2><p className="text-sm text-muted-foreground">{design.kind} · {design.hull_name} {design.ok ? `· BV ${design.battle_value}` : `· ${design.errors.join(' ')}`}</p><DesignStatsChips design={design} /></div><Link className="underline" to={`${base}/designs/${encodeURIComponent(design.id)}`}>Edit</Link><Link className="underline" to={`${base}/designs/new/${design.kind}?from=${encodeURIComponent(design.id)}`}>Copy and edit</Link></article>)}
      {!demo && <section id="library-designs" className="space-y-3"><h2 className="text-lg font-semibold">Add from your library</h2><p className="text-sm text-muted-foreground">Add a stock or personal design to this empire. It must use researched technology; carrier drones are added too and each design uses a design slot.</p>
        {personal.error && <p role="alert">{personal.error}</p>}{importError && <p role="alert">{importError}</p>}{libraryBrowser.controls}
        {personal.data && libraryBrowser.visible.length === 0 && <p className="text-sm text-muted-foreground">No library designs match. Clear the search or uncheck “Show only researched technology” to see unavailable designs.</p>}
        {libraryBrowser.visible.map((design) => <article key={design.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3"><div className="flex-1"><h3 className="font-semibold">{design.name}</h3><p className="text-sm text-muted-foreground">{design.kind} · {design.hull_name} · BV {design.battle_value ?? '–'}{!canResearch(design) && ' · Requires more research'}</p><DesignStatsChips design={design} excludesDrones /></div><button type="button" className="rounded border px-3 py-1" disabled={importing !== null || !design.ok || !canResearch(design) || data.designs_left <= 0} onClick={() => void importDesign(design.id)}>{importing === design.id ? 'Adding…' : 'Add to empire'}</button></article>)}
      </section>}
    </>}
  </div>;
}
