import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { GalaxyMap, GalaxyUnit, UnitMovement } from '@/api/client';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';

export function MovementPanel({ system, galaxy, demo, gameId, onChanged }: {
  system: GalaxyMap['systems'][number]; galaxy: GalaxyMap; demo: boolean; gameId?: string; onChanged?: () => Promise<void>;
}) {
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoUnits() : api.galaxyUnits(gameId!), [demo, gameId]);
  const [kind, setKind] = useState<GalaxyUnit['kind']>('ship');
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === gameId) void reload(); });
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [demo, gameId, onEvent, reload]);

  const units = data?.filter((unit) => unit.kind === kind && unit.from_system === system.id) ?? [];
  const destinations = galaxy.systems.filter((candidate) => candidate.id !== system.id);
  async function move(target: string | null) {
    const body: UnitMovement = { kind, unit_ids: selected, destination: target };
    setBusy(true); setProblem(''); setNotice('');
    try {
      if (demo) await api.demoMoveUnits(body);
      else await api.moveUnits(gameId!, body);
      await reload();
      await onChanged?.();
      setSelected([]);
      setNotice(target ? 'Movement ordered.' : 'Movement cancelled.');
    } catch (err) { setProblem(errorText(err)); } finally { setBusy(false); }
  }

  return <section className="planet-panel-section" aria-label="Unit movement">
    <h3>Ships and regiments</h3>
    <label>Unit type<NativeSelect value={kind} onChange={(event) => { setKind(event.target.value as GalaxyUnit['kind']); setSelected([]); }}><option value="ship">Ships</option><option value="regiment">Regiments</option></NativeSelect></label>
    {error && <p role="alert">{error}</p>}
    {data && units.length === 0 && <p>No {kind === 'ship' ? 'ships' : 'regiments'} at this system.</p>}
    <ul className="space-y-2">{units.map((unit) => <li key={unit.id}><label className="flex items-start gap-2"><input type="checkbox" checked={selected.includes(unit.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, unit.id] : current.filter((id) => id !== unit.id))} /><span>{unit.name}{unit.to_system !== unit.from_system && <> · moving to {galaxy.systems.find((candidate) => candidate.id === unit.to_system)?.name ?? unit.to_system}</>}</span></label></li>)}</ul>
    {units.length > 0 && <><label>Destination<NativeSelect value={destination} onChange={(event) => setDestination(event.target.value)}><option value="">Select destination</option>{destinations.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}</NativeSelect></label>
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={busy || !selected.length || !destination} onClick={() => void move(destination)}>Move selected</Button><Button type="button" size="sm" variant="outline" disabled={busy || !selected.length} onClick={() => void move(null)}>Cancel movement</Button></div></>}
    {problem && <p role="alert">{problem}</p>}{notice && <p role="status">{notice}</p>}
  </section>;
}
