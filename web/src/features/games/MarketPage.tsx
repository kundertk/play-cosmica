import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { MarketOrder } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';

export function MarketPage({ demo = false, initialSystem, embedded = false, onChanged }: { demo?: boolean; initialSystem?: string; embedded?: boolean; onChanged?: () => Promise<void> }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const market = useAsync(() => demo ? api.demoMarket() : api.market(id), [demo, id]);
  const galaxy = useAsync(() => demo ? api.demoMap() : api.galaxyMap(id), [demo, id]);
  const [systemId, setSystemId] = useState(initialSystem ?? '');
  const [action, setAction] = useState<MarketOrder['action']>('sell');
  const [resource, setResource] = useState<MarketOrder['resource']>('AL');
  const [amount, setAmount] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const pendingRequest = useRef<{ signature: string; id: string } | null>(null);
  const systems = galaxy.data?.systems.filter((system) => system.owner_id === galaxy.data?.empire_id) ?? [];
  const selectedSystem = systemId || systems[0]?.id || '';

  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) { void market.reload(); void galaxy.reload(); } });
    const timer = window.setInterval(() => { void market.reload(); void galaxy.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, market.reload, galaxy.reload]);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setProblem(''); setNotice('');
    const values = { system_id: selectedSystem, action, resource, amount: Number(amount), price: Number(price) };
    const signature = JSON.stringify(values);
    if (pendingRequest.current?.signature !== signature) pendingRequest.current = { signature, id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('') };
    try {
      const order = { ...values, request_id: pendingRequest.current.id };
      if (demo) await api.demoMarketOrder(order);
      else await api.marketOrder(id, order);
      pendingRequest.current = null;
      await Promise.all([market.reload(), galaxy.reload()]);
      await onChanged?.();
      setNotice('Market order placed.');
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }

  async function cancel(orderId: string) {
    setBusy(true); setProblem(''); setNotice('');
    try {
      if (demo) await api.demoCancelMarket(orderId);
      else await api.cancelMarket(id, orderId);
      await Promise.all([market.reload(), galaxy.reload()]);
      await onChanged?.();
      setNotice('Market order cancelled.');
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }

  return <div className="space-y-4">
    {!embedded && <Link className="text-sm underline" to={demo ? '/game-demo' : `/games/${id}/galaxy`}>Back to galaxy</Link>}
    <h2 className="text-xl font-semibold">Galactic market</h2>
    {demo && <p className="text-sm text-muted-foreground">Shared demo market · orders affect everyone.</p>}
    {(market.error || galaxy.error || problem) && <p role="alert">{problem || market.error || galaxy.error}</p>}
    {notice && <p role="status">{notice}</p>}
    {market.data && galaxy.data && <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3 rounded-lg border border-border p-4"><h2 className="font-semibold">Place order</h2>
        <p className="text-sm text-muted-foreground">Current prices · Alloy {market.data.prices.AL} · Crystals {market.data.prices.EC} · Arrays {market.data.prices.IA}</p>
        <form className="space-y-3" onSubmit={(event) => void submit(event)}>
          <Field label="Planet" htmlFor="market-system"><NativeSelect id="market-system" value={selectedSystem} disabled={embedded} onChange={(event) => setSystemId(event.target.value)}>{systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}</NativeSelect></Field>
          <Field label="Order" htmlFor="market-action"><NativeSelect id="market-action" value={action} onChange={(event) => setAction(event.target.value as MarketOrder['action'])}><option value="sell">Sell</option><option value="buy-any">Buy any amount</option><option value="buy-all">Buy all or none</option></NativeSelect></Field>
          <Field label="Resource" htmlFor="market-resource"><NativeSelect id="market-resource" value={resource} onChange={(event) => setResource(event.target.value as MarketOrder['resource'])}><option value="AL">Alloy</option><option value="EC">Energy Crystals</option><option value="IA">Intelligent Arrays</option></NativeSelect></Field>
          <Field label="Amount" htmlFor="market-amount"><Input id="market-amount" type="number" min="0.01" step="any" max="1000000000" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
          <Field label={action === 'sell' ? 'Minimum price per unit' : 'Maximum price per unit'} htmlFor="market-price"><Input id="market-price" type="number" min="0.01" step="any" max="1000000000" required value={price} onChange={(event) => setPrice(event.target.value)} /></Field>
          <Button type="submit" disabled={busy || !selectedSystem}>Place order</Button>
        </form>
      </section>
      <div className="space-y-4"><section className="space-y-3 rounded-lg border border-border p-4"><h2 className="font-semibold">Open orders</h2>
        {market.data.orders.filter((order) => !embedded || order.system_id === selectedSystem).length === 0 && <p className="text-sm text-muted-foreground">No open orders.</p>}
        {market.data.orders.filter((order) => !embedded || order.system_id === selectedSystem).map((order) => <div key={order.id} className="flex items-center justify-between gap-3 text-sm"><span>{systems.find((system) => system.id === order.system_id)?.name ?? order.system_id} · {order.action} {order.amount} {order.resource} @ {order.price}</span><Button variant="outline" size="sm" disabled={busy} onClick={() => void cancel(order.id)}>Cancel</Button></div>)}
      </section><section className="space-y-3 rounded-lg border border-border p-4"><h2 className="font-semibold">Market history</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Round</th><th>Alloy</th><th>Crystals</th><th>Arrays</th></tr></thead><tbody>{market.data.history.map((row) => <tr key={row.round}><th>{row.round}</th>{(['AL', 'EC', 'IA'] as const).map((key) => <td key={key}>{row.prices[key]} <span className="text-muted-foreground">({row.volumes[key]} traded)</span></td>)}</tr>)}</tbody></table></div></section></div>
    </div>}
  </div>;
}
