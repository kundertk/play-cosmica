import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';

export function ReportsPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoMail() : api.galaxyMail(id), [demo, id]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((message) => message.id === selectedId) ?? data?.[0];
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);
  return <div className="space-y-4">
    <Link className="text-sm underline" to={demo ? '/game-demo' : `/games/${id}/galaxy`}>Back to galaxy</Link>
    <h1 className="text-xl font-semibold">Round reports</h1>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p>Loading reports…</p>}
    {data?.length === 0 && <p className="text-sm text-muted-foreground">No reports yet.</p>}
    {data && data.length > 0 && <div className="grid gap-4 md:grid-cols-[minmax(12rem,1fr)_2fr]">
      <nav aria-label="Reports" className="max-h-[60vh] space-y-1 overflow-auto">{data.map((message) => <button key={message.id} type="button" aria-pressed={selected?.id === message.id} onClick={() => setSelectedId(message.id)} className="w-full rounded-md border border-border p-3 text-left text-sm aria-pressed:bg-muted"><span className="block font-medium">{message.subject}</span><span className="text-xs text-muted-foreground">Round {message.round}</span></button>)}</nav>
      {selected && <article className="rounded-lg border border-border p-4"><h2 className="font-semibold">{selected.subject}</h2><p className="mb-4 text-sm text-muted-foreground">Round {selected.round}</p><div className="space-y-2 text-sm">{selected.body.map((line, index) => <p key={index} className="whitespace-pre-wrap break-words">{line}</p>)}</div></article>}
    </div>}
  </div>;
}
