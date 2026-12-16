import { useState } from 'react';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';

export function IndustryPanel({ system, options, onSave }: {
  system: GalaxyMap['systems'][number];
  options: GalaxyMap['industry_options'];
  onSave: (industryId: string, amount: number) => Promise<void>;
}) {
  const [industryId, setIndustryId] = useState(options[0]?.id ?? '');
  const [amount, setAmount] = useState(() => String(system.pending_industry?.[options[0]?.id ?? ''] ?? 0));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const selected = options.find((option) => option.id === industryId);
  const pending = Object.entries(system.pending_industry ?? {}).filter(([, count]) => count > 0);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setNotice(''); setProblem('');
    try {
      await onSave(industryId, Number(amount));
      setNotice(Number(amount) ? 'Construction queued for this turn.' : 'Construction removed from the queue.');
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }

  return <section className="planet-panel-section" aria-label="Build industry">
    <h3>Build industry</h3>
    <form className="space-y-2" onSubmit={(event) => void save(event)}>
      <label>Facility<NativeSelect value={industryId} onChange={(event) => { const id = event.target.value; setIndustryId(id); setAmount(String(system.pending_industry?.[id] ?? 0)); setNotice(''); setProblem(''); }}>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}{option.researched ? '' : ' · research required'}</option>)}
      </NativeSelect></label>
      {selected && <p>Per facility: {selected.cost_credits} credits · {selected.cost_alloy} alloy · {selected.cost_energy_crystals} crystals · {selected.cost_intelligent_arrays} arrays · {selected.cities} cities</p>}
      <label>Queued amount<Input type="number" min="0" max="10000" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <Button type="submit" size="sm" disabled={busy || !selected}>Set construction</Button>
      {problem && <p role="alert">{problem}</p>}{notice && <p role="status">{notice}</p>}
    </form>
    <h3>Construction queue</h3>
    {pending.length === 0 ? <p>No construction queued.</p> : <ul>{pending.map(([id, count]) => <li key={id}>+{count} {options.find((option) => option.id === id)?.name ?? id}</li>)}</ul>}
  </section>;
}
