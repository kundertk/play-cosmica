import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  const [values, setValues] = useState(() => (system.city_allocation ?? [0, 0, 0]).map(String));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onSave({ alloy: Number(values[0]), energy_crystals: Number(values[1]), intelligent_arrays: Number(values[2]) });
      setNotice('City production updated.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return <section className="planet-panel-section" aria-label="City production">
    <h3>City production</h3>
    <p>Assign all {system.cities} cities to produce resources.</p>
    <form className="space-y-2" onSubmit={(event) => void save(event)}>
      {resources.map((resource, index) => <label key={resource.key} className="grid grid-cols-[1fr_5rem] items-center gap-2">
        <span>{resource.label}</span><Input type="number" min="0" max={system.cities} step="1" required value={values[index]} onChange={(event) => setValues((current) => current.map((value, i) => i === index ? event.target.value : value))} />
      </label>)}
      <p>{total} / {system.cities} cities assigned</p>
      <Button type="submit" size="sm" disabled={busy || total !== system.cities}>Save production</Button>
      {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
    </form>
  </section>;
}
