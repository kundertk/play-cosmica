import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { Diplomacy } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';

function EmpireDetails({ empire, busy, onIntent, onCredits }: {
  empire: Diplomacy['empires'][number]; busy: boolean;
  onIntent: (intent: 'increase' | 'decrease') => void; onCredits: (amount: number) => void;
}) {
  const [amount, setAmount] = useState(String(empire.credits_pending));
  return <section className="space-y-3 rounded-lg border border-border p-4" aria-label={`${empire.name} diplomacy`}>
    <h2 className="font-semibold">{empire.name}</h2>
    <p className="text-sm">{empire.relation} · Your intent: {empire.intent} · Their intent: {empire.their_intent}</p>
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy || !empire.alive} onClick={() => onIntent('increase')}>Improve relations</Button><Button size="sm" variant="outline" disabled={busy || !empire.alive} onClick={() => onIntent('decrease')}>Reduce relations</Button></div>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); onCredits(Number(amount)); }}>
      <Field label={`Credits to ${empire.name}`} htmlFor={`credits-${empire.id}`} hint={`Currently queued: ${empire.credits_pending}. Set to zero to cancel.`}><Input id={`credits-${empire.id}`} type="number" min="0" max="1000000000" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
      <Button type="submit" size="sm" disabled={busy || !empire.alive}>Set transfer</Button>
    </form>
  </section>;
}

export function DiplomacyPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoDiplomacy() : api.diplomacy(id), [demo, id]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, reload]);

  async function act(action: () => Promise<Diplomacy>) {
    setBusy(true); setProblem(''); setNotice('');
    try { await action(); await reload(); setNotice('Order updated.'); }
    catch (err) { setProblem(errorText(err)); } finally { setBusy(false); }
  }
  return <div className="space-y-4"><Link className="text-sm underline" to={demo ? '/game-demo' : `/games/${id}/galaxy`}>Back to galaxy</Link><h1 className="text-xl font-semibold">Diplomacy</h1>
    {demo && <p className="text-sm text-muted-foreground">Shared demo diplomacy · changes apply to everyone.</p>}
    {(problem || error) && <p role="alert">{problem || error}</p>}{notice && <p role="status">{notice}</p>}
    {data ? <><p className="text-sm">Available credits: {data.credits}</p><div className="grid gap-3 md:grid-cols-2">{data.empires.map((empire) => <EmpireDetails key={empire.id} empire={empire} busy={busy} onIntent={(intent) => void act(() => demo ? api.demoIntent(empire.id, intent) : api.diplomacyIntent(id, empire.id, intent))} onCredits={(amount) => void act(() => demo ? api.demoCredits(empire.id, amount) : api.diplomacyCredits(id, empire.id, amount))} />)}</div></> : !error && <p>Loading diplomacy…</p>}
  </div>;
}
