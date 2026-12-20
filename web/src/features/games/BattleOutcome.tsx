import { useEffect, useState } from 'react';
import type { Recording } from '@cosmica/engine';
import { loadRecording } from '@/viewer/loader';

/** Load the same participant-authorized recording as the replay, only when requested. */
export function BattleOutcome({ base, battleId }: { base: string; battleId: string }) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setRecording(null); setError('');
    loadRecording(`api/v1${base}/battles/${encodeURIComponent(battleId)}/recording`).then(
      (value) => { if (active) setRecording(value); },
      (reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); },
    );
    return () => { active = false; };
  }, [base, battleId]);
  if (error) return <p role="alert">Could not load battle details: {error}</p>;
  if (!recording) return <p>Loading battle details…</p>;
  const final = recording.status.at(-1);
  const aliveIndex = recording.statusFields.indexOf('alive');
  const strengthIndex = recording.statusFields.indexOf('strength');
  const empireIndex = recording.statusFields.indexOf('empire');
  return <div className="space-y-3 text-sm" aria-label="Battle outcome">
    <p className="text-muted-foreground">Condition is from the end of this battle. Drones are omitted; transports are labeled.</p>
    {recording.empires.map((empire, index) => {
      const ships = recording.ships.map((ship, shipIndex) => ({ ship, shipIndex })).filter(({ ship }) => !ship.drone && ship.empire === index);
      if (!ships.length) return null;
      return <section key={empire.id}><h3 className="font-semibold">{empire.name}</h3><ul className="space-y-1">{ships.map(({ ship, shipIndex }) => {
        const row = final?.rows[shipIndex];
        const known = !!row && aliveIndex >= 0;
        const alive = known && row[aliveIndex] === 1;
        const strength = row && strengthIndex >= 0 ? row[strengthIndex] : undefined;
        const owner = row && empireIndex >= 0 ? row[empireIndex] : undefined;
        const captured = alive && owner !== undefined && owner !== ship.empire ? recording.empires[owner]?.name : undefined;
        return <li key={`${ship.id}-${shipIndex}`}>{ship.name} · {ship.hull}{ship.transport ? ' transport' : ''} · {!known ? 'Outcome unavailable' : alive ? `Survived${typeof strength === 'number' ? ` · ${Math.round(strength)}% condition` : ''}${captured ? ` · captured by ${captured}` : ''}` : 'Destroyed'}</li>;
      })}</ul></section>;
    })}
  </div>;
}
