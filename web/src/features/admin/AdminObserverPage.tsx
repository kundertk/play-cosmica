import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { Schemas } from '@/api/client';
import { useAccount } from '@/features/auth/AuthContext';
import { GalaxyMapView } from '@/features/games/GalaxyPage';
import { formatResource } from '@/features/games/formatResource';
import { CopyableReport } from '@/features/games/CopyableReport';
import { ResearchTree } from '@/features/mockups/ResearchTree';
import { NativeSelect } from '@/components/ui/input';
import { errorText } from '@/lib/useAsync';
import techData from '../../../../Data/tech.csv?raw';

const technologyNames = new Map(techData.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map((line) => {
  const [id, name] = line.split('|'); return [id!, name!] as const;
}));
type Snapshot = Schemas['ObserverSnapshotOut'];
type Section = 'galaxy' | 'research' | 'orders' | 'units' | 'designs' | 'reports' | 'intelligence' | 'activity';

export function AdminObserverPage() {
  const account = useAccount();
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const requestedEmpire = searchParams.get('empire');
  const [empires, setEmpires] = useState<Schemas['ObserverEmpireOut'][]>([]);
  const [selected, setSelected] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [section, setSection] = useState<Section>(searchParams.get('section') === 'reports' ? 'reports' : 'galaxy');
  const [loadingEmpires, setLoadingEmpires] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!account.is_admin) return;
    let active = true;
    void api.admin.observerEmpires(id).then((items) => {
      if (!active) return;
      setEmpires(items); setSelected((current) => items.find((item) => item.id === requestedEmpire)?.id || items.find((item) => item.id === current)?.id || items.find((item) => item.ai)?.id || items[0]?.id || ''); setLoadingEmpires(false);
    }, (err) => { if (active) { setError(errorText(err)); setLoadingEmpires(false); } });
    return () => { active = false; };
  }, [account.is_admin, id, requestedEmpire]);
  useEffect(() => {
    if (!account.is_admin || !selected) return;
    let active = true, issued = 0;
    async function refresh() {
      const request = ++issued;
      try {
        const result = await api.admin.observerSnapshot(id, selected);
        if (active && request === issued) { setSnapshot(result); setError(''); }
      } catch (err) { if (active && request === issued) setError(errorText(err)); }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [account.is_admin, id, selected, revision]);
  if (!account.is_admin) return <p>Admins only.</p>;
  const current = snapshot?.empire.id === selected ? snapshot : null;
  const sections: Section[] = ['galaxy', 'research', 'orders', 'units', 'designs', 'reports', 'intelligence', 'activity'];
  return <main className="flex h-dvh w-full min-w-0 flex-col gap-2 overflow-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))]">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500 bg-amber-950/40 p-3" aria-label="Observer status">
      <div><strong>Admin observer · Read only</strong><p className="text-sm">{current ? `${current.empire.name} · ${current.empire.ai ? 'AI' : 'Human'} · Round ${current.map.round}` : 'Loading empire…'} · Orders cannot be changed here.</p></div>
      <Link className="underline" to="/admin">Exit observer</Link>
    </div>
    <div className="flex flex-wrap items-end gap-3"><label className="text-sm">Observe empire<NativeSelect aria-label="Observe empire" value={selected} onChange={(event) => { setSnapshot(null); setSelected(event.target.value); }}>
      {empires.map((empire) => <option key={empire.id} value={empire.id}>{empire.name} · {empire.ai ? 'AI' : 'Human'}{empire.alive ? '' : ' · eliminated'}</option>)}
    </NativeSelect></label><button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setRevision((value) => value + 1)}>Refresh</button></div>
    <nav className="flex flex-wrap gap-1" aria-label="Observer sections">{sections.map((item) => <button key={item} type="button" aria-pressed={section === item} className="rounded-md border px-3 py-2 text-sm aria-pressed:bg-muted" onClick={() => setSection(item)}>{item[0]!.toUpperCase() + item.slice(1)}</button>)}</nav>
    {error && <p role="alert">{error}</p>}{!current && !error && <p>{loadingEmpires ? 'Loading available empires…' : empires.length === 0 ? 'No empires available to observe.' : 'Loading observer snapshot…'}</p>}
    {current && <>
      {section === 'galaxy' && <GalaxyMapView key={selected} galaxy={current.map} readOnly observedUnits={current.units} />}
      {section === 'research' && <ResearchTree key={selected} research={current.research} readOnly />}
      {section === 'orders' && <ObservedOrders data={current} />}
      {section === 'units' && <ObservedUnits data={current} />}
      {section === 'designs' && <section aria-label="Observed designs" className="space-y-2"><h2 className="text-lg font-semibold">Ship and drone designs</h2>{current.designs.length === 0 && <p>No designs.</p>}{current.designs.map((design) => <details key={`${design.kind}-${design.id}`} className="rounded-lg border p-3"><summary>{design.name} · {design.hull_name} · {design.kind}{design.battle_value != null ? ` · BV ${design.battle_value}` : ''}</summary><div className="space-y-1 pt-2 text-sm">{Object.entries(design.quads).map(([quadrant, contents]) => <p key={quadrant}><strong>{quadrant}</strong> · {(contents.components ?? []).join(', ') || 'No components'} · {(contents.weapons ?? []).map((weapon) => `${weapon.type} (${weapon.facing}°)`).join(', ') || 'No weapons'}</p>)}</div></details>)}</section>}
      {section === 'reports' && <section aria-label="Observed reports" className="space-y-3"><h2 className="text-lg font-semibold">Reports and battles</h2>{current.reports.length === 0 && current.battles.length === 0 && <p>No reports available.</p>}{current.battles.map((battle) => <p key={battle.id}><Link className="underline" to={`/admin/games/${encodeURIComponent(id)}/observe/${encodeURIComponent(selected)}/battles/${encodeURIComponent(battle.id)}`}>Battle · Round {battle.round} · {battle.system_name}</Link> · {battle.survivors} of {battle.ships} ships survived</p>)}{current.reports.map((report) => <details key={report.id} className="rounded-lg border p-3"><summary>Round {report.round} · {report.subject}</summary><CopyableReport title={`${current.empire.name} · Round ${report.round} · ${report.subject}`} lines={report.body} /></details>)}</section>}
      {section === 'intelligence' && <section aria-label="Observed intelligence" className="space-y-2"><h2 className="text-lg font-semibold">Last-known intelligence</h2>{current.intelligence.length === 0 && <p>No intelligence recorded.</p>}{current.intelligence.map((item, index) => <details key={`${item.system_id}-${item.category}-${index}`} className="rounded-lg border p-3"><summary>{systemName(current, item.system_id)} · {item.category} · {item.source} · round {item.round} ({Math.max(0, current.map.round - item.round)} rounds ago)</summary><pre className="overflow-auto whitespace-pre-wrap text-sm">{JSON.stringify(item.details, null, 2)}</pre></details>)}</section>}
      {section === 'activity' && <section aria-label="AI activity" className="space-y-2"><h2 className="text-lg font-semibold">AI activity</h2><p className="text-sm text-muted-foreground">Planning happens after round processing for the upcoming round. Activity is recorded from when this feature was enabled.</p>{!current.empire.ai ? <p>This empire is human-controlled.</p> : current.activity.length === 0 ? <p>No activity recorded yet; historical decisions are unavailable.</p> : <ActivityRounds key={selected} empire={current.empire.name} activity={current.activity} />}</section>}
    </>}
  </main>;
}

function ActivityRounds({ empire, activity }: { empire: string; activity: Snapshot['activity'] }) {
  const rounds = new Map<number, Snapshot['activity']>();
  for (const item of activity) {
    const entries = rounds.get(item.round) ?? [];
    entries.push(item);
    rounds.set(item.round, entries);
  }
  return <div className="space-y-3">{[...rounds.entries()].sort(([a], [b]) => b - a).map(([round, entries]) =>
    <ActivityRound key={round} empire={empire} round={round} entries={entries} possiblyTruncated={activity.length >= 500 && activity[0]?.round === round} />)}</div>;
}

function ActivityRound({ empire, round, entries, possiblyTruncated }: { empire: string; round: number; entries: Snapshot['activity']; possiblyTruncated: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [feedback, setFeedback] = useState('');
  const text = [`AI activity · ${empire} · Round ${round}`, ...(possiblyTruncated ? ['Earlier entries for this round may have been removed from the activity history.'] : []), ...entries.map((item) => `[${item.time}] ${item.kind}: ${item.message}`)].join('\n');
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setFeedback('Copied');
    } catch {
      field.current?.focus();
      field.current?.select();
      setFeedback('Text selected; copy it manually.');
    }
  }
  return <section aria-label={`Round ${round} activity`} className="rounded-lg border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Round {round} <span className="text-sm font-normal text-muted-foreground">· {entries.length} {entries.length === 1 ? 'entry' : 'entries'}</span></h3><div className="flex items-center gap-2"><span role="status" className="text-sm">{feedback}</span><button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => void copy()}>Copy round {round}</button></div></div>
    {possiblyTruncated && <p className="mt-1 text-sm text-muted-foreground">Earlier entries for this round may have been removed from the activity history.</p>}
    <textarea ref={field} aria-label={`Round ${round} activity text`} readOnly value={text} rows={Math.min(8, Math.max(3, entries.length + 1))} className="mt-2 w-full resize-y rounded border bg-transparent p-2 font-mono text-xs" />
  </section>;
}

function systemName(data: Snapshot, id: string) { return data.map.systems.find((system) => system.id === id)?.name ?? id; }
function ObservedUnits({ data }: { data: Snapshot }) {
  return <section aria-label="Observed forces" className="space-y-2"><h2 className="text-lg font-semibold">Ships and regiments</h2>{data.units.length === 0 && <p>No units.</p>}{data.units.map((unit) => <p key={`${unit.kind}-${unit.id}`} className="rounded border p-2 text-sm">{unit.name} · {unit.unit_type} · {systemName(data, unit.from_system)}{unit.to_system !== unit.from_system && ` → ${systemName(data, unit.to_system)}`} · {unit.rank ?? 'Unranked'} · strength {unit.strength}</p>)}</section>;
}
function ObservedOrders({ data }: { data: Snapshot }) {
  const lines: string[] = [];
  for (const tech of data.research.technologies) if (tech.ordered_points > 0) lines.push(`Research · ${technologyNames.get(tech.id) ?? tech.id} · ${tech.ordered_points} points`);
  for (const system of data.map.systems) {
    for (const [id, amount] of Object.entries(system.pending_industry ?? {})) if (amount > 0) lines.push(`${system.name} · build ${amount} ${data.map.industry_options.find((option) => option.id === id)?.name ?? id}`);
    for (const change of system.pending_industry_changes ?? []) lines.push(`${system.name} · ${change.amount} ${change.source_id} → ${change.target_id ?? 'removed'}`);
  }
  for (const order of data.production.orders) lines.push(`${systemName(data, order.system_id)} · ${order.operation} · ${order.value}`);
  for (const unit of data.units) if (unit.from_system !== unit.to_system) lines.push(`${unit.name} · ${systemName(data, unit.from_system)} → ${systemName(data, unit.to_system)}`);
  for (const route of data.map.trade_routes) if (route.from_system && data.map.systems.some((system) => system.id === route.from_system && system.owner_id === data.map.empire_id)) lines.push(`Trade · ${systemName(data, route.from_system)} → ${systemName(data, route.to_system)} · ${route.kind === 'GEN' ? 'All production' : `${formatResource(route.alloy)} alloy, ${formatResource(route.energy_crystals)} crystals, ${formatResource(route.intelligent_arrays)} arrays`} · ${route.one_time ? 'One time' : 'Every turn'}`);
  for (const order of data.market.orders) lines.push(`${systemName(data, order.system_id)} · ${order.action} ${order.amount} ${order.resource} @ ${order.price}`);
  for (const empire of data.diplomacy.empires) if (empire.credits_pending > 0) lines.push(`Transfer ${empire.credits_pending} credits to ${empire.name}`);
  return <section aria-label="Observed orders" className="space-y-2"><h2 className="text-lg font-semibold">Pending orders</h2>{lines.length === 0 ? <p>No pending orders visible.</p> : lines.map((line, index) => <p className="rounded border p-2 text-sm" key={`${line}-${index}`}>{line}</p>)}</section>;
}
