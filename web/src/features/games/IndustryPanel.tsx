import { useEffect, useRef, useState } from 'react';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { AnchoredPopover } from '@/components/game/AnchoredPopover';
import { QuickAdjust } from '@/components/game/QuickAdjust';
import { errorText } from '@/lib/useAsync';
import { FirstVisitTip } from './FirstVisitTip';

export function IndustryPanel({ system, options, onSave, onChange, family }: {
  system: GalaxyMap['systems'][number];
  options: GalaxyMap['industry_options'];
  onSave: (industryId: string, amount: number) => Promise<void>;
  onChange: (industryId: string, amount: number, targetId: string | null) => Promise<void>;
  family?: string | null;
}) {
  const [cellOpen, setCellOpen] = useState(false);
  const cellButton = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduled = useRef<(() => Promise<boolean>) | null>(null);
  const [draft, setDraft] = useState<{ id: string; value: number } | null>(null);
  const [industryId, setIndustryId] = useState(options[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const selected = options.find((option) => option.id === industryId);
  const pending = Object.entries(system.pending_industry ?? {}).filter(([, count]) => count > 0);
  const changes = system.pending_industry_changes ?? [];
  useEffect(() => {
    if (!family) return;
    const first = options.find((option) => option.id === family);
    if (first) { setIndustryId(first.id); setCellOpen(true); }
  }, [family]);
  const sortedOptions = [...options].sort((a, b) => Number(a.id) - Number(b.id));

  async function quickSave(next: number): Promise<boolean> {
    if (busy || !selected) return false;
    const built = system.industry?.[selected.id] ?? 0;
    const queued = system.pending_industry?.[selected.id] ?? 0;
    const outgoing = changes.find((item) => item.source_id === selected.id);
    const incoming = changes.find((item) => item.target_id === selected.id);
    const current = built + queued - (outgoing?.amount ?? 0) + (incoming?.amount ?? 0);
    if (next === current) { setDraft(null); return true; }
    setBusy(true); setNotice(''); setProblem('');
    try {
      if (next < current) {
        let remove = current - next;
        if (outgoing?.target_id && remove > queued + (incoming?.amount ?? 0)) throw new Error('Cancel the existing upgrade before scheduling removal.');
        if (queued > 0) {
          const amount = Math.min(queued, remove);
          await onSave(selected.id, queued - amount);
          remove -= amount;
        }
        if (remove && incoming) {
          const amount = Math.min(incoming.amount, remove);
          await onChange(incoming.source_id, incoming.amount - amount, incoming.target_id);
          remove -= amount;
        }
        if (remove) {
          if (outgoing?.target_id) throw new Error('Cancel the existing upgrade before scheduling removal.');
          await onChange(selected.id, (outgoing?.amount ?? 0) + remove, null);
        }
      } else {
        let add = next - current;
        if (outgoing && !outgoing.target_id) {
          const amount = Math.min(outgoing.amount, add);
          await onChange(selected.id, outgoing.amount - amount, null);
          add -= amount;
        }
        if (add) {
          const source = changes.find((item) => !item.target_id && Number(item.source_id) + 1 === Number(selected.id));
          if (source) {
            if (source.amount !== add) throw new Error(`Adjust the removal of ${options.find((option) => option.id === source.source_id)?.name ?? 'the previous tier'} to ${add} first; an upgrade must use the whole removal order.`);
            await onChange(source.source_id, source.amount, selected.id);
          } else {
            await onSave(selected.id, queued + add);
          }
        }
      }
      setDraft(null); setNotice('Queued for next turn.');
      return true;
    } catch (error) { setDraft(null); setProblem(errorText(error)); return false; }
    finally { setBusy(false); }
  }
  function schedule(next: number) {
    if (!selected || busy) return;
    const built = system.industry?.[selected.id] ?? 0;
    const outgoing = changes.find((item) => item.source_id === selected.id);
    const builtAfterOrders = built - (outgoing?.amount ?? 0);
    const alreadyConfirmingRemoval = draft?.id === selected.id && draft.value < builtAfterOrders;
    if (next < builtAfterOrders && !alreadyConfirmingRemoval && !window.confirm(`Queue removal of ${builtAfterOrders - next} built ${selected.name}? The facility stays active until the turn resolves. Its cities will be available for other queued construction, and refunds are issued at turn end.`)) return;
    setDraft({ id: selected.id, value: next });
    setNotice('Waiting to save…'); setProblem('');
    if (timer.current) clearTimeout(timer.current);
    scheduled.current = () => quickSave(next);
    timer.current = setTimeout(() => { timer.current = null; const run = scheduled.current; scheduled.current = null; if (run) void run(); }, 400);
  }
  async function flushScheduled() {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const run = scheduled.current; scheduled.current = null;
    return run ? await run() : true;
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    const run = scheduled.current; scheduled.current = null;
    if (run) void run();
  }, []);
  async function change(sourceId: string, quantity: number, targetId: string | null) {
    setBusy(true); setNotice(''); setProblem('');
    try { await onChange(sourceId, quantity, targetId); setNotice(quantity ? 'Industry change queued for this turn.' : 'Industry change cancelled.'); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }

  return <section className="planet-panel-section industry-management" aria-label="Build industry">
    <h3>Industry by facility and technology</h3><p>Select a cell to adjust its planned total. Scroll or use − and +; shift-click changes five.</p>
    <FirstVisitTip id="industry">Facilities occupy cities and use local resources. Trade resources to a newly captured planet before building if its stockpile is low.</FirstVisitTip>
    <div className="industry-grid-wrap"><table className="industry-grid"><thead><tr><th>Facility</th><th>Basic</th><th>Advanced</th><th>Intelligent</th></tr></thead><tbody>
      {Array.from({ length: Math.ceil(sortedOptions.length / 3) }, (_, index) => sortedOptions.slice(index * 3, index * 3 + 3)).map((tiers) => <tr key={tiers[0]?.id}><th scope="row">{tiers[0]?.name.replace(/^(Basic|Advanced|Intelligent) /, '')}</th>{tiers.map((option) => {
        const built = system.industry?.[option.id] ?? 0, queued = system.pending_industry?.[option.id] ?? 0;
        const outgoing = changes.find((item) => item.source_id === option.id);
        const incoming = changes.find((item) => item.target_id === option.id);
        const pendingUpgradeSource = changes.find((item) => !item.target_id && Number(item.source_id) + 1 === Number(option.id));
        const projected = built + queued - (outgoing?.amount ?? 0) + (incoming?.amount ?? 0);
        const freeCities = system.industry_cities_used == null ? null : Math.max(0, system.cities - system.industry_cities_used);
        const cityCapacity = freeCities == null || !option.cities ? Infinity : Math.floor(freeCities / option.cities);
        const resourceCapacity = (costs: readonly number[]) => Math.min(...costs.map((cost, index) => {
          const available = [system.resources?.alloy, system.resources?.energy_crystals, system.resources?.intelligent_arrays][index];
          return !cost || available == null ? Infinity : Math.floor(available / cost);
        }));
        // Cancelling a removal also needs the cities it previously released.
        const undoRemoval = outgoing && !outgoing.target_id ? Math.min(outgoing.amount, cityCapacity) : 0;
        const capacityAfterUndo = Math.max(0, cityCapacity - undoRemoval);
        const upgradeSource = pendingUpgradeSource && options.find((item) => item.id === pendingUpgradeSource.source_id);
        const upgradeCosts = upgradeSource ? [Math.max(0, option.cost_alloy - upgradeSource.cost_alloy), Math.max(0, option.cost_energy_crystals - upgradeSource.cost_energy_crystals), Math.max(0, option.cost_intelligent_arrays - upgradeSource.cost_intelligent_arrays)] : [];
        const additional = !option.researched ? 0 : pendingUpgradeSource && upgradeSource
          ? (pendingUpgradeSource.amount <= capacityAfterUndo && pendingUpgradeSource.amount <= resourceCapacity(upgradeCosts) ? pendingUpgradeSource.amount : 0)
          : Math.min(capacityAfterUndo, resourceCapacity([option.cost_alloy, option.cost_energy_crystals, option.cost_intelligent_arrays]));
        const maximum = projected + undoRemoval + additional;
        return <td key={option.id} className="industry-cell"><button ref={industryId === option.id ? cellButton : undefined} type="button" aria-label={`${option.name}: ${built} built${queued ? `, ${queued} queued` : ''}${option.researched ? '' : ', research required'}`} aria-pressed={cellOpen && industryId === option.id} disabled={busy} onClick={() => { void (async () => { if (await flushScheduled()) { setIndustryId(option.id); setCellOpen(true); setProblem(''); setNotice(''); } })(); }}><strong>{draft?.id === option.id ? draft.value : projected}</strong>{(queued > 0 || outgoing || incoming) && <span> · queued</span>}{!option.researched && <small> 🔒</small>}</button>
          {cellOpen && industryId === option.id && <AnchoredPopover anchor={cellButton} className="industry-cell-popover" label={`${option.name} construction`}><div className="industry-cell-heading"><strong>{option.name}</strong><button type="button" aria-label="Close facility controls" onClick={() => { void flushScheduled().then((ok) => { if (ok) setCellOpen(false); }); }}>×</button></div><QuickAdjust label={`${option.name} total`} editable={false} value={draft?.id === option.id ? draft.value : projected} max={maximum} disabled={busy} onChange={schedule} /><p>{built} built · {queued} construction queued{outgoing ? ` · ${outgoing.amount} scheduled ${outgoing.target_id ? 'for upgrade' : 'for removal'}` : ''}{incoming ? ` · ${incoming.amount} upgrading in` : ''}</p><p>Requires {option.cities} {option.cities === 1 ? 'city' : 'cities'} per facility{freeCities !== null ? ` · ${freeCities} available` : ''}.</p><p>Cost per facility: {option.cost_credits} credits · {option.cost_alloy} alloy · {option.cost_energy_crystals} crystals · {option.cost_intelligent_arrays} arrays</p>{!option.researched && <p>Research required to build more.</p>}{pendingUpgradeSource && <p>Increasing this tier upgrades the scheduled removal from {options.find((item) => item.id === pendingUpgradeSource.source_id)?.name}.</p>}{freeCities !== null && freeCities < option.cities && <p>Needs {option.cities} free {option.cities === 1 ? 'city' : 'cities'}; {freeCities} available.</p>}{!pendingUpgradeSource && system.resources && ([[option.cost_alloy, system.resources.alloy, 'alloy'], [option.cost_energy_crystals, system.resources.energy_crystals, 'crystals'], [option.cost_intelligent_arrays, system.resources.intelligent_arrays, 'arrays']] as const).filter(([cost, available]) => cost > available).map(([cost, available, resource]) => <p key={resource}>Needs {cost} {resource}; {available} available.</p>)}{problem && <p role="alert">{problem}</p>}<p role="status" className="industry-save-status">{notice}</p></AnchoredPopover>}</td>;
      })}</tr>)}
    </tbody></table></div>
    {(pending.length > 0 || changes.length > 0) && <div className="industry-queue" aria-label="Industry orders"><h3>Queued for next turn</h3>
      {pending.map(([id, count]) => <div key={`build-${id}`}><span>Build {count} {options.find((option) => option.id === id)?.name ?? id}</span> <Button type="button" size="sm" variant="ghost" disabled={busy || !!draft} onClick={() => { setBusy(true); setProblem(''); void onSave(id, 0).catch((error) => setProblem(errorText(error))).finally(() => setBusy(false)); }}>Cancel</Button></div>)}
      {changes.map((item) => <div key={item.source_id}><span>{item.amount} {options.find((option) => option.id === item.source_id)?.name ?? item.source_id} → {item.target_id ? options.find((option) => option.id === item.target_id)?.name ?? item.target_id : 'removed'}</span> <Button type="button" size="sm" variant="ghost" disabled={busy || !!draft} onClick={() => void change(item.source_id, 0, null)}>Cancel</Button></div>)}
      <p>Removals and upgrades take effect next turn; removal refunds are issued then.</p>
    </div>}
    {!cellOpen && problem && <p role="alert">{problem}</p>}
  </section>;
}
