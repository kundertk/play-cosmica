import { useMemo } from 'react';
import type { RecordedEvent } from '@cosmica/engine';
import type { BattleSource } from '@/viewer/source';

const QUIET = new Set(['target']);

function describe(source: BattleSource, e: RecordedEvent): string | null {
  const name = (i: unknown): string => source.recording.ships[i as number]?.name ?? `#${String(i)}`;
  switch (e.k) {
    case 'shot': return `${name(e['ship'])} fires at ${name(e['target'])}: ${e['result'] as string}`;
    case 'ams': return `${name(e['ship'])} shoots at a missile: ${e['hit'] ? 'hit' : 'miss'}`;
    case 'launch': return `${name(e['ship'])} launches a missile at ${name(e['target'])}`;
    case 'drone': return `${name(e['ship'])} launches a drone`;
    case 'hit': return `${name(e['ship'])} ${e['quad'] as string} takes ${Math.round(e['amount'] as number)} on its ${e['layer'] as string}`;
    case 'destroyed': return `${name(e['ship'])} is destroyed`;
    case 'board': return `${name(e['assault'])} boards ${name(e['ship'])}`;
    case 'boardEnd': return `Boarding of ${name(e['ship'])} is over`;
    case 'takeover': return `${name(e['ship'])} is taken over`;
    default: return null;
  }
}

/** The latest events up to the tick shown. */
export function EventLog({ source, tick }: { source: BattleSource; tick: number }) {
  const now = Math.floor(tick);
  const lines = useMemo(() => {
    const out: { t: number; text: string }[] = [];
    for (let t = now; t >= 0 && out.length < 60 && t > now - 600; t--) {
      for (const e of [...source.reader.eventsAt(t)].reverse()) {
        if (QUIET.has(e.k)) continue;
        const text = describe(source, e);
        if (text !== null) out.push({ t, text });
      }
    }
    return out;
  }, [source, now]);
  return (
    <ol className="space-y-0.5 text-xs">
      {lines.length === 0 && <li className="text-muted-foreground">Nothing yet.</li>}
      {lines.map((l, i) => (
        <li key={`${l.t}-${i}`} className="flex gap-2">
          <span className="w-12 shrink-0 text-right tabular-nums text-muted-foreground">{(l.t * source.recording.tickSeconds).toFixed(1)}s</span>
          <span>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}
