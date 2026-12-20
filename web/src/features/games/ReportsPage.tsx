import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import { CopyableReport } from './CopyableReport';
import { BattleOutcome } from './BattleOutcome';

export function ReportsPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoMail() : api.galaxyMail(id), [demo, id]);
  const battles = useAsync(() => api.galaxyBattles(demo ? '/demo' : `/games/${encodeURIComponent(id)}`), [demo, id]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedBattle, setSelectedBattle] = useState<string | null>(null);
  const battleBase = demo ? '/demo' : `/games/${encodeURIComponent(id)}`;
  const selected = data?.find((message) => message.id === selectedId) ?? data?.[0];
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) { void reload(); void battles.reload(); } });
    const timer = window.setInterval(() => { void reload(); void battles.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload, battles.reload]);
  return <div className="space-y-4">

    <h1 className="text-xl font-semibold">Round reports</h1>
    <section aria-label="Battle history" className="space-y-2 rounded-lg border border-border p-4"><h2 className="font-semibold">Battle history</h2>{battles.error && <p role="alert">{battles.error}</p>}{battles.data?.length === 0 && <p className="text-sm text-muted-foreground">No recorded battles yet.</p>}{battles.data?.map((battle) => <div key={battle.id} className="space-y-2 rounded border border-border p-2"><div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Round {battle.round} · {battle.system_name} · {battle.survivors} of {battle.ships} ships survived</span><div className="flex gap-3"><button type="button" className="underline" aria-expanded={selectedBattle === battle.id} onClick={() => setSelectedBattle(selectedBattle === battle.id ? null : battle.id)}>{selectedBattle === battle.id ? 'Hide battle details' : 'View battle details'}</button><Link className="underline" to={`${demo ? '/game-demo' : `/games/${id}`}/battles/${encodeURIComponent(battle.id)}`}>Watch replay</Link></div></div>{selectedBattle === battle.id && <BattleOutcome base={battleBase} battleId={battle.id} />}</div>)}</section>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p>Loading reports…</p>}
    {data?.length === 0 && <p className="text-sm text-muted-foreground">No reports yet.</p>}
    {data && data.length > 0 && <div className="grid gap-4 md:grid-cols-[minmax(12rem,1fr)_2fr]">
      <nav aria-label="Reports" className="max-h-[60vh] space-y-1 overflow-auto">{data.map((message) => <button key={message.id} type="button" aria-pressed={selected?.id === message.id} onClick={() => setSelectedId(message.id)} className="w-full rounded-md border border-border p-3 text-left text-sm aria-pressed:bg-muted"><span className="block font-medium">{message.subject}</span><span className="text-xs text-muted-foreground">Round {message.round}</span></button>)}</nav>
      {selected && <article className="rounded-lg border border-border p-4"><h2 className="font-semibold">{selected.subject}</h2><p className="mb-4 text-sm text-muted-foreground">Round {selected.round}</p><CopyableReport key={selected.id} title={`Round ${selected.round} · ${selected.subject}`} lines={selected.body} /></article>}
    </div>}
  </div>;
}
