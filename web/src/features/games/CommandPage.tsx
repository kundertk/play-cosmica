import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { Command } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { useAuth } from '@/features/auth/AuthContext';

function ShipCard({ ship, ships, captains, systemName, busy, assign, rename }: {
  ship: Command['ships'][number]; ships: Command['ships']; captains: Command['captains']; systemName: string; busy: boolean;
  assign: (captainId: string) => void; rename: (captainId: string, name: string) => void;
}) {
  const captain = captains.find((item) => item.id === ship.captain_id);
  const [newName, setNewName] = useState('');
  return <article className="space-y-2 rounded-lg border border-border p-4"><h2 className="font-semibold">{ship.name}</h2>
    <p className="text-sm text-muted-foreground">{ship.design} · {systemName} · Structure {ship.structure} / {ship.max_structure}</p>
    <p className="text-sm">{captain ? `${captain.rank} ${captain.name} · ${captain.experience} experience` : 'Captain unavailable'}</p>
    <label className="block text-sm">Assign captain<NativeSelect value={ship.captain_id} disabled={busy} onChange={(event) => assign(event.target.value)}>{captains.map((item) => <option key={item.id} value={item.id} disabled={item.id !== ship.captain_id && !ships.some((other) => other.id === item.ship_id && other.captain_id === item.id)}>{item.rank} {item.name} · {item.experience} XP{item.id !== ship.captain_id && !ships.some((other) => other.id === item.ship_id && other.captain_id === item.id) ? ' · unassigned' : ''}</option>)}</NativeSelect></label>
    <p className="text-xs text-muted-foreground">Selecting another assigned captain swaps the two captains.</p>
    {captain && <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); rename(captain.id, newName); setNewName(''); }}><Input aria-label={`Rename ${captain.name}`} placeholder="Captain name" maxLength={60} value={newName} onChange={(event) => setNewName(event.target.value)} /><Button type="submit" size="sm" disabled={busy || !newName.trim()}>Rename</Button></form>}
  </article>;
}

export function CommandPage({ demo = false }: { demo?: boolean }) {
  const { id = '' } = useParams();
  const { onEvent } = useAuth();
  const command = useAsync(() => demo ? api.demoCommand() : api.command(id), [demo, id]);
  const galaxy = useAsync(() => demo ? api.demoMap() : api.galaxyMap(id), [demo, id]);
  const units = useAsync(() => demo ? api.demoUnits() : api.galaxyUnits(id), [demo, id]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === id) { void command.reload(); void units.reload(); } });
    const timer = window.setInterval(() => { void command.reload(); void units.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [demo, id, onEvent, command.reload, units.reload]);
  async function act(action: () => Promise<Command>) {
    setBusy(true); setProblem(''); setNotice('');
    try { await action(); await command.reload(); setNotice('Command updated.'); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  }
  const systems = [...new Set(command.data?.ships.map((ship) => ship.system_id) ?? [])];
  return <div className="space-y-4"><h1 className="text-xl font-semibold">Ships and captains</h1>
    {demo && <p className="text-sm text-muted-foreground">Shared demo fleet · changes apply to everyone.</p>}
    {(problem || command.error || galaxy.error || units.error) && <p role="alert">{problem || command.error || galaxy.error || units.error}</p>}{notice && <p role="status">{notice}</p>}
    {command.data && galaxy.data && <>{command.data.ships.length === 0 && <p>No ships available.</p>}
      {systems.map((systemId) => <section key={systemId} className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{galaxy.data!.systems.find((system) => system.id === systemId)?.name ?? systemId}</h2><Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => demo ? api.demoSortCaptains(systemId) : api.sortCaptains(id, systemId))}>Sort captains</Button></div>
        <div className="grid gap-3 md:grid-cols-2">{command.data!.ships.filter((ship) => ship.system_id === systemId).map((ship) => <ShipCard key={ship.id} ship={ship} ships={command.data!.ships} captains={command.data!.captains} systemName={ship.destination_id === ship.system_id ? 'Stationed' : `Moving to ${galaxy.data!.systems.find((system) => system.id === ship.destination_id)?.name ?? ship.destination_id}`} busy={busy} assign={(captainId) => void act(() => demo ? api.demoAssign(ship.id, captainId) : api.assignCaptain(id, ship.id, captainId))} rename={(captainId, name) => void act(() => demo ? api.demoCaptainName(captainId, name) : api.captainName(id, captainId, name))} />)}</div>
      </section>)}
      <section className="space-y-2 rounded-lg border border-border p-4" aria-label="Captain roster"><h2 className="font-semibold">Captain roster</h2>
        {command.data.captains.length === 0 ? <p className="text-sm text-muted-foreground">No captains available.</p> : <ul className="space-y-1 text-sm">{command.data.captains.map((captain) => {
          const assigned = command.data!.ships.find((ship) => ship.id === captain.ship_id && ship.captain_id === captain.id);
          return <li key={captain.id}>{captain.rank} {captain.name} · {captain.experience.toLocaleString()} XP · {assigned ? `${assigned.name} (${galaxy.data!.systems.find((system) => system.id === assigned.system_id)?.name ?? assigned.system_id})` : 'Unassigned'}</li>;
        })}</ul>}
      </section>
      <section className="space-y-3"><h2 className="font-semibold">Regiments</h2>
        {units.data?.filter((unit) => unit.kind === 'regiment').length === 0 && <p className="text-sm text-muted-foreground">No regiments available.</p>}
        <div className="grid gap-3 md:grid-cols-2">{units.data?.filter((unit) => unit.kind === 'regiment').map((unit) => <article key={unit.id} className="rounded-lg border border-border p-4 text-sm"><h3 className="font-semibold">{unit.name}</h3><p>{unit.unit_type} · {unit.strength}% strength</p><p>{unit.rank} · {unit.experience} glory</p><p className="text-muted-foreground">{galaxy.data!.systems.find((system) => system.id === unit.from_system)?.name ?? unit.from_system}{unit.to_system !== unit.from_system && ` → ${galaxy.data!.systems.find((system) => system.id === unit.to_system)?.name ?? unit.to_system}`}</p></article>)}</div>
      </section></>}
  </div>;
}
