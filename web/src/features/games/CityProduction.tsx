import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { QuickAdjust } from '@/components/game/QuickAdjust';
import type { CityAllocation, GalaxyMap } from '@/api/client';
import { errorText } from '@/lib/useAsync';

const resources = [
  { key: 'alloy', label: 'Alloy' },
  { key: 'energy_crystals', label: 'Energy Crystals' },
  { key: 'intelligent_arrays', label: 'Intelligent Arrays' },
] as const;

export function CityProduction({ system, onSave }: {
  system: GalaxyMap['systems'][number];
  onSave: (allocation: CityAllocation) => Promise<void>;
}) {
  const [values, setValues] = useState(() => system.city_allocation_draft ?? system.city_allocation ?? [0, 0, 0]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const original = system.city_allocation_baseline;
  const valuesRef = useRef(values);
  const pending = useRef<number[] | null>(null);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  useEffect(() => {
    if (!saving.current && !pending.current && system.city_allocation) {
      const next = system.city_allocation_draft ?? system.city_allocation;
      valuesRef.current = next;
      setValues(next);
    }
  }, [system.city_allocation, system.city_allocation_draft]);

  async function flush() {
    if (saving.current || !pending.current) return;
    const next = pending.current;
    pending.current = null;
    saving.current = true;
    if (mounted.current) { setStatus('Saving…'); setError(''); }
    try {
      await saveRef.current({ alloy: next[0]!, energy_crystals: next[1]!, intelligent_arrays: next[2]! });
      if (mounted.current && !pending.current) setStatus(next.reduce((sum, value) => sum + value, 0) === system.cities ? 'Allocation saved for this turn.' : 'Incomplete allocation saved as a draft.');
    } catch (err) {
      if (!pending.current) pending.current = next;
      saving.current = false;
      if (mounted.current) { setStatus('Not saved'); setError(`${errorText(err)}. Your changes are still shown; retry saving.`); }
      return;
    }
    saving.current = false;
    if (pending.current) void flush();
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      void flush();
    };
  }, []);

  function save(next: number[]) {
    valuesRef.current = next;
    setValues(next);
    pending.current = next;
    setError(''); setStatus('Waiting to save…');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void flush(); }, 400);
  }

  function adjust(index: number, nextValue: number) {
    const next = [...valuesRef.current];
    next[index] = nextValue;
    if (next.some((value, i) => value !== valuesRef.current[i])) save(next);
  }

  const canReset = !!original && original.length === 3 && original.reduce((sum, n) => sum + n, 0) === system.cities && original.some((value, i) => value !== values[i]);
  return <section className="planet-panel-section" aria-label="City production">
    <h3>City production</h3>
    <p>Changes are saved shortly after you stop adjusting. Remove cities from one resource, then assign them to another. An incomplete allocation is saved as a draft; the last complete allocation remains in effect until all cities are assigned.</p>
    {resources.map((resource, index) => <div key={resource.key} className="city-allocation-row">
      <div><span>{resource.label}</span>{original && <small className="block">Before changes: {original[index] ?? 0}</small>}</div>
      <QuickAdjust label={`${resource.label} cities`} value={values[index] ?? 0} max={system.cities - values.reduce((sum, value) => sum + value, 0) + (values[index] ?? 0)} onChange={(next) => adjust(index, Math.floor(next))} />
    </div>)}
    <p>{values.reduce((sum, value) => sum + value, 0)} / {system.cities} cities assigned · {system.cities - values.reduce((sum, value) => sum + value, 0)} unassigned.</p>{values.reduce((sum, value) => sum + value, 0) < system.cities && <p role="status">Draft incomplete: the last complete allocation remains in effect.</p>}
    {original && <Button type="button" size="sm" variant="outline" disabled={!canReset} onClick={() => save([...original])}>Reset changes</Button>}
    {original && !canReset && original.reduce((sum, n) => sum + n, 0) !== system.cities && <p>Reset is unavailable because the city count changed since editing began.</p>}
    {status && <p role="status">{status}</p>}{error && <div><p role="alert">{error}</p><Button type="button" size="sm" variant="outline" onClick={() => void flush()}>Retry saving</Button></div>}
  </section>;
}
