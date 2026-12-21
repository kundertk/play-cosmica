import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { ProductionOrder, ProductionPreview } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field, NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';
import { AmountAdjust } from './AmountAdjust';
import { productionLabel, productionOrderDetails } from './productionLabel';
import { ProductionDetails } from './ProductionDetails';
import { FirstVisitTip } from './FirstVisitTip';
import { designResearched } from '@/features/arena/designResearch';
import { sameDesign } from './designIdentity';

const operations: ProductionOrder['operation'][] = ['Add Ship', 'Add Regiment', 'Repair Starship', 'Upgrade Starship', 'Restore Regiment', 'Upgrade Regiment'];

export function ProductionPage({ demo = false, initialSystem, mode, embedded = false, onChanged }: { demo?: boolean; initialSystem?: string; mode?: 'shipyard' | 'military'; embedded?: boolean; onChanged?: () => Promise<void> }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const production = useAsync(() => demo ? api.demoProduction() : api.production(id), [demo, id]);
  const galaxy = useAsync(() => demo ? api.demoMap() : api.galaxyMap(id), [demo, id]);
  const units = useAsync(() => demo ? api.demoUnits() : api.galaxyUnits(id), [demo, id]);
  const designer = useAsync(() => api.galaxyDesigner(demo ? '/demo' : `/games/${encodeURIComponent(id)}`), [demo, id]);
  const library = useAsync(() => demo ? Promise.resolve([]) : api.designs(), [demo]);
  const [systemId, setSystemId] = useState(initialSystem ?? '');
  const [operation, setOperation] = useState<ProductionOrder['operation']>(mode === 'military' ? 'Add Regiment' : 'Add Ship');
  const [selectedId, setSelectedId] = useState('');
  const [designId, setDesignId] = useState('');
  const [amount, setAmount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<{ signature: string; result: ProductionPreview } | null>(null);
  const pendingRequest = useRef<{ signature: string; id: string } | null>(null);
  const systems = galaxy.data?.systems.filter((system) => system.owner_id === galaxy.data?.empire_id) ?? [];
  const defaultSystem = systems.find((system) => (system.shipyard_capacity ?? 0) > 0) ?? systems[0];
  const selectedSystem = systemId || defaultSystem?.id || '';
  useEffect(() => {
    if (!systemId && defaultSystem) setSystemId(defaultSystem.id);
  }, [systemId, defaultSystem?.id]);
  const designs = production.data?.ship_designs.filter((design) => design.researched && (demo || !/-neutral-/i.test(design.name))) ?? [];
  const libraryShips = designer.data && library.data ? library.data.filter((design) => design.kind === 'ship' && design.ok && designResearched(design, designer.data!.catalog, library.data!) && !designer.data!.designs.some((owned) => owned.kind === 'ship' && designs.some((item) => `ship:${item.id}` === owned.id) && sameDesign(design, owned, library.data!, designer.data!.designs))).map((design) => ({ id: `library:${design.id}`, name: design.name })) : [];
  const regiments = production.data?.regiments.filter((regiment) => regiment.researched) ?? [];
  const availableUnits = units.data?.filter((unit) => unit.from_system === selectedSystem && unit.to_system === selectedSystem &&
    unit.kind === (operation.endsWith('Starship') ? 'ship' : 'regiment')) ?? [];
  const choices = operation === 'Add Ship' ? [...designs, ...libraryShips] : operation === 'Add Regiment' ? regiments : availableUnits;
  const choice = choices.some((item) => item.id === selectedId) ? selectedId : choices[0]?.id ?? '';
  const upgradeDesign = designs.some((item) => item.id === designId) ? designId : designs[0]?.id ?? '';
  const value = operation.startsWith('Add ') ? `${amount}-${choice}` : operation === 'Upgrade Starship' ? `${choice}-${upgradeDesign}` : choice;
  const values = { system_id: selectedSystem, operation, value };
  const signature = JSON.stringify(values);

  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) { void production.reload(); void units.reload(); void designer.reload(); } });
    const timer = window.setInterval(() => { void production.reload(); void units.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, production.reload, units.reload, designer.reload]);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setProblem(''); setNotice('');
    if (pendingRequest.current?.signature !== signature) pendingRequest.current = { signature, id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('') };
    try {
      const body = { ...values, request_id: pendingRequest.current.id };
      if (demo) await api.demoProductionOrder(body); else await api.productionOrder(id, body);
      pendingRequest.current = null;
      setPreview(null);
      await Promise.all([production.reload(), units.reload(), galaxy.reload(), designer.reload()]);
      await onChanged?.();
      setNotice('Production order queued.');
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }
  async function previewOrder() {
    setBusy(true); setProblem(''); setNotice(''); setPreview(null);
    try {
      const body = { ...values, request_id: 'preview' };
      const result = demo ? await api.demoProductionPreview(body) : await api.productionPreview(id, body);
      setPreview({ signature, result });
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }
  async function cancel(orderId: string) {
    setBusy(true); setProblem(''); setNotice('');
    try {
      if (demo) await api.demoCancelProduction(orderId); else await api.cancelProduction(id, orderId);
      await Promise.all([production.reload(), units.reload(), galaxy.reload()]);
      await onChanged?.();
      setNotice('Production order cancelled.');
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }
  return <div className="space-y-4"><h2 className="text-xl font-semibold">{mode === 'shipyard' ? 'Shipyard' : mode === 'military' ? 'Military installation' : 'Shipyard and military production'}</h2><FirstVisitTip id="design-slots">Adding a library design to your empire uses a design slot for the round; new carried drone designs use slots too. Preview an order to check its costs.</FirstVisitTip>{mode !== 'military' && <Link className="text-sm underline" to={demo ? "/game-demo/designs" : `/games/${id}/designs`}>Manage designs</Link>}
    {mode !== 'military' && designer.data && <p className="text-sm">Design slots remaining this turn: <strong>{designer.data.designs_left}</strong></p>}
    {demo && <p className="text-sm text-muted-foreground">Shared demo production · orders affect everyone.</p>}
    {(problem || production.error || galaxy.error || units.error) && <p role="alert">{problem || production.error || galaxy.error || units.error}</p>}{notice && <p role="status">{notice}</p>}
    {production.data && galaxy.data && units.data && <div className="grid gap-4 lg:grid-cols-2"><section className="space-y-3 rounded-lg border border-border p-4"><h2 className="font-semibold">Queue production</h2>
      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <Field label="Planet" htmlFor="production-system"><NativeSelect id="production-system" value={selectedSystem} disabled={embedded} onChange={(event) => { setSystemId(event.target.value); setSelectedId(''); }}>{systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}</NativeSelect></Field>
        <Field label="Operation" htmlFor="production-operation"><NativeSelect id="production-operation" value={operation} onChange={(event) => { setOperation(event.target.value as ProductionOrder['operation']); setSelectedId(''); }}>{operations.filter((item) => !mode || (mode === 'shipyard' ? item === 'Add Ship' || item.endsWith('Starship') : item.endsWith('Regiment'))).map((item) => <option key={item}>{item}</option>)}</NativeSelect></Field>
        <Field label={operation === 'Add Ship' ? 'Ship design' : operation === 'Add Regiment' ? 'Regiment type' : 'Unit'} htmlFor="production-choice"><NativeSelect id="production-choice" value={choice} onChange={(event) => setSelectedId(event.target.value)}>{choices.length === 0 && <option value="">No available choices</option>}{operation === 'Add Ship' ? <>{designs.length > 0 && <optgroup label="Empire designs">{designs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}{libraryShips.length > 0 && <optgroup label="Available library designs">{libraryShips.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}</> : choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</NativeSelect></Field>
        {operation === 'Add Ship' && !demo && <p className="text-xs text-muted-foreground">A library design uses one design slot when first added to your empire. Existing copies are reused; any new carried drone designs use slots too.</p>}
        {operation === 'Add Ship' && (designer.error || library.error) && <p role="alert">Design details or library unavailable: {designer.error || library.error}</p>}
        <ProductionDetails operation={operation} choice={choice} designer={designer.data} library={library.data ?? []} regiments={production.data.regiments} />
        {operation.startsWith('Add ') && <AmountAdjust id="production-amount" label="Quantity" min={1} value={amount} onChange={setAmount} disabled={busy} />}
        {operation === 'Upgrade Starship' && <Field label="Upgrade design" htmlFor="production-design"><NativeSelect id="production-design" value={upgradeDesign} onChange={(event) => setDesignId(event.target.value)}>{designs.map((design) => <option key={design.id} value={design.id}>{design.name}</option>)}</NativeSelect></Field>}
        <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || !selectedSystem || !choice || (operation === 'Upgrade Starship' && !upgradeDesign)} onClick={() => void previewOrder()}>Preview cost</Button><Button type="submit" disabled={busy || !selectedSystem || !choice || (operation === 'Upgrade Starship' && !upgradeDesign)}>Queue order</Button></div>
        {preview?.signature === signature && <section aria-label="Production cost preview" className="space-y-1 rounded border border-border p-3 text-sm"><h3 className="font-semibold">Estimated cost and capacity</h3><p>Credits {preview.result.credits} · Alloy {preview.result.alloy} · Energy Crystals {preview.result.energy_crystals} · Intelligent Arrays {preview.result.intelligent_arrays}</p><p>Shipyard capacity {preview.result.shipyard_used} of {preview.result.shipyard_available} available · Military capacity {preview.result.military_used} of {preview.result.military_available} available</p><p>Completion: when this round resolves, if the planet remains under your control.</p><p className="text-muted-foreground">Availability may change before the order is queued.</p></section>}
      </form>
    </section><section className="space-y-3 rounded-lg border border-border p-4"><h2 className="font-semibold">Production orders</h2>
      {production.data.orders.filter((order) => !embedded || order.system_id === selectedSystem).length === 0 && <p className="text-sm text-muted-foreground">No production orders.</p>}
      {production.data.orders.filter((order) => !embedded || order.system_id === selectedSystem).map((order) => <div key={order.id} className="flex items-center justify-between gap-2 text-sm"><span>{systems.find((system) => system.id === order.system_id)?.name ?? order.system_id} · {productionLabel(order, production.data!)}<small className="block text-muted-foreground">{productionOrderDetails(order, galaxy.data!.round)}</small></span><Button size="sm" variant="outline" disabled={busy} onClick={() => void cancel(order.id)}>Cancel</Button></div>)}
    </section></div>}
  </div>;
}
