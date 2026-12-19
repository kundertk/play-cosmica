import { useEffect, useState } from 'react';
import type { GalaxyMap, TradeRoute } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';
import { resourceInputValue } from './formatResource';

type Route = GalaxyMap['trade_routes'][number];

/** Edit the full cargo of an existing route without losing its current order on failure. */
export function TradeRouteEditor({ route, systems, mapDestination, choosing, onChoose, onSave, onClose }: {
  route: Route; systems: GalaxyMap['systems']; mapDestination: string | null; choosing: boolean;
  onChoose: (value: boolean) => void; onSave: (value: TradeRoute) => Promise<void>; onClose: () => void;
}) {
  const [destination, setDestination] = useState(route.to_system);
  const [schedule, setSchedule] = useState(route.kind === 'GEN' ? 'production' : route.one_time ? 'one-time' : 'recurring');
  const [alloy, setAlloy] = useState(resourceInputValue(route.alloy));
  const [crystals, setCrystals] = useState(resourceInputValue(route.energy_crystals));
  const [arrays, setArrays] = useState(resourceInputValue(route.intelligent_arrays));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function save(target: string) {
    setBusy(true); setProblem('');
    try {
      const value = (text: string, original: number) => text === resourceInputValue(original) ? original : Number(text);
      await onSave({ replace_id: route.id, from_system: route.from_system, to_system: target,
        kind: schedule === 'production' ? 'GEN' : 'REG', one_time: schedule === 'one-time',
        alloy: schedule === 'production' ? 0 : value(alloy, route.alloy), energy_crystals: schedule === 'production' ? 0 : value(crystals, route.energy_crystals),
        intelligent_arrays: schedule === 'production' ? 0 : value(arrays, route.intelligent_arrays) });
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }

  useEffect(() => {
    if (mapDestination) { setDestination(mapDestination); void save(mapDestination); }
  }, [mapDestination]);

  return <form className="planet-trade-form" aria-label="Edit trade route" onSubmit={(event) => { event.preventDefault(); void save(destination); }}>
    <h3>Edit trade route</h3>
    <label>Schedule<NativeSelect value={schedule} onChange={(event) => setSchedule(event.target.value)}><option value="recurring">Every turn</option><option value="one-time">One time</option><option value="production">All production</option></NativeSelect></label>
    {schedule !== 'production' && <>
      <label>Alloy<Input type="number" min="0" step="any" required value={alloy} onChange={(event) => setAlloy(event.target.value)} /></label>
      <label>Energy Crystals<Input type="number" min="0" step="any" required value={crystals} onChange={(event) => setCrystals(event.target.value)} /></label>
      <label>Intelligent Arrays<Input type="number" min="0" step="any" required value={arrays} onChange={(event) => setArrays(event.target.value)} /></label>
    </>}
    <label>Destination<NativeSelect value={destination} onChange={(event) => { setDestination(event.target.value); onChoose(false); }}>{systems.filter((system) => system.id !== route.from_system).map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}</NativeSelect></label>
    <div className="planet-panel-actions"><Button type="submit" size="sm" disabled={busy || choosing}>Save changes</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onChoose(!choosing)}>{choosing ? 'Cancel map selection' : 'Choose destination on map'}</Button><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>Close editor</Button></div>
    {problem && <p role="alert">Couldn’t update trade route: {problem}</p>}
  </form>;
}
