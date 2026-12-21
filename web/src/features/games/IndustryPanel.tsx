import { useEffect, useState } from 'react';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';
import { AmountAdjust } from './AmountAdjust';
import { FirstVisitTip } from './FirstVisitTip';

export function IndustryPanel({ system, options, onSave, onChange, family }: {
  system: GalaxyMap['systems'][number];
  options: GalaxyMap['industry_options'];
  onSave: (industryId: string, amount: number) => Promise<void>;
  onChange: (industryId: string, amount: number, targetId: string | null) => Promise<void>;
  family?: string | null;
}) {
  const [industryId, setIndustryId] = useState(options[0]?.id ?? '');
  const [amount, setAmount] = useState(() => String(system.pending_industry?.[options[0]?.id ?? ''] ?? 0));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [existingId, setExistingId] = useState('');
  const [changeAmount, setChangeAmount] = useState('1');
  const selected = options.find((option) => option.id === industryId);
  const quantity = Number(amount);
  const validAmount = Number.isInteger(quantity) && quantity >= 0;
  const currentQueued = system.pending_industry?.[industryId] ?? 0;
  const pending = Object.entries(system.pending_industry ?? {}).filter(([, count]) => count > 0);
  const existing = options.filter((option) => (system.industry?.[option.id] ?? 0) > 0);
  const existingChoice = existing.find((option) => option.id === existingId) ?? existing[0];
  const upgrade = existingChoice && Number(existingChoice.id) % 3 !== 0 ? options.find((option) => Number(option.id) === Number(existingChoice.id) + 1 && option.name.split(' ').slice(1).join(' ') === existingChoice.name.split(' ').slice(1).join(' ')) : undefined;
  const changes = system.pending_industry_changes ?? [];
  useEffect(() => {
    if (!family) return;
    const first = options.find((option) => option.id === family);
    if (first) { setIndustryId(first.id); setExistingId(first.id); setAmount(String(system.pending_industry?.[first.id] ?? 0)); }
  }, [family]);
  const sortedOptions = [...options].sort((a, b) => Number(a.id) - Number(b.id));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setNotice(''); setProblem('');
    try {
      await onSave(industryId, Number(amount));
      setNotice(Number(amount) ? 'Construction queued for this turn.' : 'Construction removed from the queue.');
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }
  async function change(sourceId: string, quantity: number, targetId: string | null) {
    setBusy(true); setNotice(''); setProblem('');
    try { await onChange(sourceId, quantity, targetId); setNotice(quantity ? 'Industry change queued for this turn.' : 'Industry change cancelled.'); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }

  return <section className="planet-panel-section industry-management" aria-label="Build industry">
    <h3>Industry by facility and technology</h3>
    <FirstVisitTip id="industry">Facilities occupy cities and use local resources. Trade resources to a newly captured planet before building if its stockpile is low.</FirstVisitTip>
    <div className="industry-grid-wrap"><table className="industry-grid"><thead><tr><th>Facility</th><th>Basic</th><th>Advanced</th><th>Intelligent</th></tr></thead><tbody>
      {Array.from({ length: Math.ceil(sortedOptions.length / 3) }, (_, index) => sortedOptions.slice(index * 3, index * 3 + 3)).map((tiers) => <tr key={tiers[0]?.id}><th scope="row">{tiers[0]?.name.replace(/^(Basic|Advanced|Intelligent) /, '')}</th>{tiers.map((option) => {
        const built = system.industry?.[option.id] ?? 0, queued = system.pending_industry?.[option.id] ?? 0;
        return <td key={option.id}><button type="button" aria-label={`${option.name}: ${built} built${queued ? `, ${queued} queued` : ''}${option.researched ? '' : ', research required'}`} aria-pressed={industryId === option.id} onClick={() => { setIndustryId(option.id); setExistingId(option.id); setAmount(String(queued)); setProblem(''); setNotice(''); }}><strong>{built}</strong>{queued > 0 && <span> +{queued}</span>}{!option.researched && <small> 🔒</small>}</button></td>;
      })}</tr>)}
    </tbody></table></div>
    <div className="industry-detail"><h3>Selected facility</h3>
    <form className="space-y-2" onSubmit={(event) => void save(event)}>
      <label>Facility<NativeSelect value={industryId} onChange={(event) => { const id = event.target.value; setIndustryId(id); setAmount(String(system.pending_industry?.[id] ?? 0)); setNotice(''); setProblem(''); }}>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}{option.researched ? '' : ' · research required'}</option>)}
      </NativeSelect></label>
      {selected && <p>Per facility: {selected.cost_credits} credits · {selected.cost_alloy} alloy · {selected.cost_energy_crystals} crystals · {selected.cost_intelligent_arrays} arrays · {selected.cities} cities</p>}
      {selected && <p>{system.industry?.[selected.id] ?? 0} built · {system.pending_industry?.[selected.id] ?? 0} queued{!selected.researched && ' · Research required to build more'}</p>}
      <AmountAdjust label="Queued amount" value={amount} onChange={setAmount} disabled={busy} />
      {validAmount && quantity === 0 && currentQueued === 0 && <p>Choose at least 1 facility to queue construction.</p>}
      <Button type="submit" size="sm" disabled={busy || !selected || !validAmount || (quantity === 0 && currentQueued === 0) || (!selected.researched && quantity > currentQueued)}>Set construction</Button>
      {problem && <p role="alert">{problem}</p>}{notice && <p role="status">{notice}</p>}
    </form>
    <h3>Construction queue</h3>
    {pending.length === 0 ? <p>No construction queued.</p> : <ul>{pending.map(([id, count]) => <li key={id}>+{count} {options.find((option) => option.id === id)?.name ?? id}</li>)}</ul>}
    <h3>Remove or upgrade facilities</h3>
    {existing.length === 0 ? <p>No facilities to change.</p> : <><label>Existing facility<NativeSelect value={existingChoice?.id ?? ''} onChange={(event) => { setExistingId(event.target.value); setChangeAmount('1'); }}>
      {existing.map((option) => <option key={option.id} value={option.id}>{option.name} · {system.industry?.[option.id]} built</option>)}
    </NativeSelect></label>
      <AmountAdjust label="Facilities to change" min={1} max={system.industry?.[existingChoice?.id ?? ''] ?? 0} value={changeAmount} onChange={setChangeAmount} disabled={busy} />
      <p>Removal refunds resources next turn. An upgrade applies the refund toward the new facility; net costs are reserved now.</p>
      <div className="planet-panel-actions"><Button size="sm" variant="outline" disabled={busy || !existingChoice || !Number.isInteger(Number(changeAmount)) || Number(changeAmount) < 1 || Number(changeAmount) > (system.industry?.[existingChoice.id] ?? 0)} onClick={() => existingChoice && void change(existingChoice.id, Number(changeAmount), null)}>Queue removal</Button>
        {upgrade && <Button size="sm" disabled={busy || !upgrade.researched || !Number.isInteger(Number(changeAmount)) || Number(changeAmount) < 1 || Number(changeAmount) > (system.industry?.[existingChoice?.id ?? ''] ?? 0)} title={upgrade.researched ? `Upgrade to ${upgrade.name}` : `Research required for ${upgrade.name}`} onClick={() => existingChoice && void change(existingChoice.id, Number(changeAmount), upgrade.id)}>Upgrade to {upgrade.name}{upgrade.researched ? '' : ' · research required'}</Button>}</div></>}
    {changes.map((item) => <div key={item.source_id}><p>{item.amount} {options.find((option) => option.id === item.source_id)?.name ?? item.source_id} → {item.target_id ? options.find((option) => option.id === item.target_id)?.name ?? item.target_id : 'removed'}</p><Button size="sm" variant="outline" disabled={busy} onClick={() => void change(item.source_id, 0, null)}>Cancel industry change</Button></div>)}
    </div>
  </section>;
}
