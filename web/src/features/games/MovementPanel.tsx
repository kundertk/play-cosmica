import { useEffect, useRef, useState } from 'react';
import type { MapMovement } from './GalaxyMapContent';
import { api } from '@/api/client';
import type { GalaxyMap, GalaxyUnit, UnitMovement, UnitMovementDestination } from '@/api/client';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { FirstVisitTip } from './FirstVisitTip';
import { useAuth } from '@/features/auth/AuthContext';

export function MovementPanel({ system, galaxy, demo, gameId, onChanged, mapDestination, onMapDestinationHandled, choosingDestination, onChooseDestination, onDestinationsChange, initialMovement, onMovementHandled, initialKind }: {
  system: GalaxyMap['systems'][number]; galaxy: GalaxyMap; demo: boolean; gameId?: string; onChanged?: () => Promise<void>;
  mapDestination: string | null; choosingDestination: boolean; onChooseDestination: (choosing: boolean) => void;
  onMapDestinationHandled: () => void;
  initialMovement: MapMovement | null; onMovementHandled: () => void; initialKind: GalaxyUnit['kind'] | null;
  onDestinationsChange: (destinations: UnitMovementDestination[] | null) => void;
}) {
  const { onEvent } = useAuth();
  const { data, error, reload } = useAsync(() => demo ? api.demoUnits() : api.galaxyUnits(gameId!), [demo, gameId]);
  const command = useAsync(() => demo ? api.demoCommand() : api.command(gameId!), [demo, gameId]);
  const [kind, setKind] = useState<GalaxyUnit['kind']>('ship');
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [destinations, setDestinations] = useState<UnitMovementDestination[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewRevision, setPreviewRevision] = useState(0);
  const handledMovement = useRef<MapMovement | null>(null);
  useEffect(() => {
    if (!demo) return onEvent((event) => { if (event.game_id === gameId) { void reload(); void command.reload(); } });
    const timer = window.setInterval(() => { void reload(); void command.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [demo, gameId, onEvent, reload, command.reload]);

  useEffect(() => { if (initialKind) { setKind(initialKind); setSelected([]); } }, [initialKind]);

  useEffect(() => {
    if (!initialMovement || !data || handledMovement.current === initialMovement) return;
    handledMovement.current = initialMovement;
    setKind(initialMovement.kind);
    setSelected(data.filter((unit) => unit.kind === initialMovement.kind && unit.from_system === initialMovement.from_system && unit.to_system === initialMovement.to_system).map((unit) => unit.id));
    setDestination(initialMovement.to_system);
    setProblem(''); setNotice('');
  }, [initialMovement, data]);

  useEffect(() => {
    if (mapDestination) {
      onMapDestinationHandled();
      if (!selected.length) return;
      setDestination(mapDestination);
      void move(mapDestination);
    }
  }, [mapDestination]);
  useEffect(() => { if (choosingDestination && selected.length === 0) onChooseDestination(false); }, [choosingDestination, selected.length, onChooseDestination]);

  const selectedKey = JSON.stringify(selected);
  useEffect(() => {
    setDestinations(null); onDestinationsChange(null); setPreviewError('');
    if (!selected.length) { setChecking(false); return undefined; }
    let live = true;
    setChecking(true);
    const timer = window.setTimeout(() => {
      const body = { kind, unit_ids: selected };
      (demo ? api.demoPreviewUnitMovement(body) : api.previewUnitMovement(gameId!, body)).then((result) => {
        if (live) { setDestinations(result); onDestinationsChange(result); setChecking(false); }
      }, (err: unknown) => { if (live) { setPreviewError(errorText(err)); setChecking(false); } });
    }, 150);
    return () => { live = false; window.clearTimeout(timer); };
  }, [selectedKey, kind, demo, gameId, galaxy.round, previewRevision, onDestinationsChange]);

  const units = data?.filter((unit) => unit.kind === kind && unit.from_system === system.id) ?? [];
  const targets = galaxy.systems.filter((candidate) => candidate.id !== system.id);
  const selectedDestination = destinations?.find((target) => target.id === destination);
  async function move(target: string | null) {
    const body: UnitMovement = { kind, unit_ids: selected, destination: target };
    const updating = !!initialMovement || units.some((unit) => selected.includes(unit.id) && unit.to_system !== unit.from_system);
    setBusy(true); setProblem(''); setNotice('');
    try {
      if (demo) await api.demoMoveUnits(body);
      else await api.moveUnits(gameId!, body);
      onMovementHandled();
      await reload();
      await onChanged?.();
      setSelected([]);
      onChooseDestination(false);
      setNotice(target ? `${updating ? 'Updated' : 'Queued'}: ${system.name} → ${galaxy.systems.find((item) => item.id === target)?.name ?? target}.` : 'Cancelled: movement order.');
    } catch (err) { setProblem(`Couldn’t ${target ? 'queue movement' : 'cancel movement'}: ${errorText(err)}`); } finally { setBusy(false); }
  }

  return <section className="planet-panel-section" aria-label="Unit movement">
    <FirstVisitTip id="movement">Connected planets need no warp capacity. Warp travel uses capacity at both gates; ships and regiments get priority over resource shipments.</FirstVisitTip>
    <h3>Ships and regiments</h3>
    {initialMovement && <p>Editing {initialMovement.count} {initialMovement.kind === 'ship' ? 'ships' : 'regiments'} moving to {galaxy.systems.find((item) => item.id === initialMovement.to_system)?.name ?? initialMovement.to_system}.</p>}
    <label>Unit type<NativeSelect value={kind} onChange={(event) => { setKind(event.target.value as GalaxyUnit['kind']); setSelected([]); onChooseDestination(false); }}><option value="ship">Ships</option><option value="regiment">Regiments</option></NativeSelect></label>
    {error && <p role="alert">{error}</p>}
    {data && units.length === 0 && <p>None of your {kind === 'ship' ? 'ships' : 'regiments'} are at this system.</p>}
    {system.owner_id !== galaxy.empire_id && <p className="text-sm text-muted-foreground">Enemy defenders are not listed here. Send a scout or check battle reports for intelligence.</p>}
    {units.length > 0 && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setSelected(selected.length === units.length ? [] : units.map((unit) => unit.id))}>{selected.length === units.length ? 'Clear selection' : 'Select all'}</Button>}
    {kind === 'ship' && command.error && <p className="text-amber-400">Captain details unavailable: {command.error}</p>}
    <ul className="space-y-2">{units.map((unit) => {
      const ship = unit.kind === 'ship' ? command.data?.ships.find((item) => item.id === unit.id) : undefined;
      const captain = ship && command.data?.captains.find((item) => item.id === ship.captain_id);
      return <li key={unit.id}><label className="flex items-start gap-2"><input type="checkbox" checked={selected.includes(unit.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, unit.id] : current.filter((id) => id !== unit.id))} /><span>{unit.name}{unit.unit_type && <> · {unit.unit_type}</>}{typeof unit.strength === 'number' && <> · {unit.strength.toLocaleString(undefined, { maximumFractionDigits: 1 })}% condition</>}{captain && <> · {captain.rank} {captain.name}</>}{unit.to_system !== unit.from_system && <> · moving to {galaxy.systems.find((candidate) => candidate.id === unit.to_system)?.name ?? unit.to_system}</>}</span></label></li>;
    })}</ul>
    {units.length > 0 && <><label>Destination<NativeSelect value={destination} disabled={!selected.length} onChange={(event) => { setDestination(event.target.value); onChooseDestination(false); }}><option value="">Select destination</option>{targets.map((target) => { const status = destinations?.find((item) => item.id === target.id); const owner = target.owner_id === '0' ? 'Neutral · ' : target.owner_id !== galaxy.empire_id ? 'Other empire · ' : ''; return <option key={target.id} value={target.id} disabled={status?.status === 'invalid'}>{target.name} · {owner}{!status ? 'not yet checked' : status.status === 'invalid' ? `unavailable: ${status.reason}` : status.status === 'unknown' ? 'gate capacity unknown' : status.connected ? 'connected' : 'warp gate'}</option>; })}</NativeSelect></label>
      {checking && <p className="text-xs text-muted-foreground">Checking destinations…</p>}
      {previewError && <p role="alert">Couldn’t check destinations: {previewError} You can still choose a destination; the server will validate the order. <button type="button" className="underline" onClick={() => setPreviewRevision((value) => value + 1)}>Retry</button></p>}
      {selectedDestination && <p className="text-xs text-muted-foreground">{selectedDestination.status === 'invalid' ? selectedDestination.reason : selectedDestination.status === 'unknown' ? `${selectedDestination.reason} Required warp capacity: ${selectedDestination.warp_cost} at each end.` : selectedDestination.connected ? 'Connected route · no warp-gate capacity required.' : `Warp-gate capacity: ${selectedDestination.warp_cost} at each end.`} {selectedDestination.status !== 'invalid' && `Arrival: when round ${galaxy.round} resolves.`}</p>}
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={busy || !selected.length || checking || !destinations} onClick={() => onChooseDestination(!choosingDestination)}>{choosingDestination ? 'Cancel map selection' : 'Choose destination on map'}</Button><Button type="button" size="sm" disabled={busy || !selected.length || !destination || checking || (!selectedDestination && !previewError) || selectedDestination?.status === 'invalid' || choosingDestination} onClick={() => void move(destination)}>Move selected</Button><Button type="button" size="sm" variant="outline" disabled={busy || !selected.length} onClick={() => void move(null)}>Cancel movement</Button></div></>}
    {problem && <p role="alert">{problem}</p>}{notice && <p role="status">{notice}</p>}
  </section>;
}
