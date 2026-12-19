import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import { CopyableReport } from './CopyableReport';

export function ReportsPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoMail() : api.galaxyMail(id), [demo, id]);
  const diplomacy = useAsync(() => demo ? api.demoDiplomacy() : api.diplomacy(id), [demo, id]);
  const battles = useAsync(() => api.galaxyBattles(demo ? '/demo' : `/games/${encodeURIComponent(id)}`), [demo, id]);
  const [recipient, setRecipient] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const pendingRequest = useRef<{ signature: string; id: string } | null>(null);
  const recipients = diplomacy.data?.empires.filter((empire) => empire.alive) ?? [];
  const target = recipient || recipients[0]?.id || '';
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((message) => message.id === selectedId) ?? data?.[0];
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) { void reload(); void battles.reload(); } });
    const timer = window.setInterval(() => { void reload(); void battles.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload, battles.reload]);
  async function send(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setProblem(''); setNotice('');
    const signature = JSON.stringify([target, message]);
    if (pendingRequest.current?.signature !== signature) pendingRequest.current = { signature, id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('') };
    const body = { request_id: pendingRequest.current.id, to_empire_id: target, message };
    try {
      if (demo) await api.demoSendMessage(body);
      else await api.sendGalaxyMessage(id, body);
      pendingRequest.current = null; setMessage(''); await reload(); setNotice('Message sent.');
    } catch (err) { setProblem(errorText(err)); } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <Link className="text-sm underline" to={demo ? '/game-demo' : `/games/${id}/galaxy`}>Back to galaxy</Link>
    <h1 className="text-xl font-semibold">Round reports</h1>
    <section aria-label="Battle history" className="space-y-2 rounded-lg border border-border p-4"><h2 className="font-semibold">Battle history</h2>{battles.error && <p role="alert">{battles.error}</p>}{battles.data?.length === 0 && <p className="text-sm text-muted-foreground">No recorded battles yet.</p>}{battles.data?.map((battle) => <div key={battle.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Round {battle.round} · {battle.system_name} · {battle.survivors} of {battle.ships} ships survived</span><Link className="underline" to={`${demo ? '/game-demo' : `/games/${id}`}/battles/${encodeURIComponent(battle.id)}`}>Watch replay</Link></div>)}</section>
    {(error || diplomacy.error || problem) && <p role="alert">{problem || error || diplomacy.error}</p>}{notice && <p role="status">{notice}</p>}
    <form className="space-y-3 rounded-lg border border-border p-4" onSubmit={(event) => void send(event)}>
      <h2 className="font-semibold">Send message</h2>
      <label className="block text-sm">Recipient<NativeSelect value={target} onChange={(event) => setRecipient(event.target.value)}>{recipients.map((empire) => <option key={empire.id} value={empire.id}>{empire.name}</option>)}</NativeSelect></label>
      <label className="block text-sm">Message<textarea className="mt-1 min-h-24 w-full rounded-lg border border-input bg-transparent p-2" maxLength={4000} required value={message} onChange={(event) => setMessage(event.target.value)} /></label>
      <Button type="submit" disabled={busy || !target || !message.trim()}>Send message</Button>
    </form>
    {!data && !error && <p>Loading reports…</p>}
    {data?.length === 0 && <p className="text-sm text-muted-foreground">No reports yet.</p>}
    {data && data.length > 0 && <div className="grid gap-4 md:grid-cols-[minmax(12rem,1fr)_2fr]">
      <nav aria-label="Reports" className="max-h-[60vh] space-y-1 overflow-auto">{data.map((message) => <button key={message.id} type="button" aria-pressed={selected?.id === message.id} onClick={() => setSelectedId(message.id)} className="w-full rounded-md border border-border p-3 text-left text-sm aria-pressed:bg-muted"><span className="block font-medium">{message.subject}</span><span className="text-xs text-muted-foreground">Round {message.round}</span></button>)}</nav>
      {selected && <article className="rounded-lg border border-border p-4"><h2 className="font-semibold">{selected.subject}</h2><p className="mb-4 text-sm text-muted-foreground">Round {selected.round}</p><CopyableReport key={selected.id} title={`Round ${selected.round} · ${selected.subject}`} lines={selected.body} /></article>}
    </div>}
  </div>;
}
