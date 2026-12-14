// Comparing two recordings of the same battle: where do they first differ?
import type { Recording } from '@cosmica/engine';
import { RecordingReader } from '@cosmica/engine';

export interface Comparison {
  /** First tick at which a ship or missile is somewhere else (or exists in one and not the other), or null if none. */
  firstDifference: number | null;
  /** What differs there, for a person. */
  detail: string;
  ticks: [number, number];
}

export function compareRecordings(a: Recording, b: Recording): Comparison {
  const ra = new RecordingReader(a);
  const rb = new RecordingReader(b);
  const last = Math.max(a.ticks, b.ticks);
  const ships = Math.max(a.ships.length, b.ships.length);
  for (let t = 0; t <= last; t++) {
    for (let i = 0; i < ships; i++) {
      const pa = t <= a.ticks ? ra.shipAt(i, t) : null;
      const pb = t <= b.ticks ? rb.shipAt(i, t) : null;
      const name = a.ships[i]?.name ?? b.ships[i]?.name ?? `ship ${i}`;
      if ((pa === null) !== (pb === null) || (pa !== null && pb !== null && pa.present !== pb.present)) {
        return { firstDifference: t, detail: `${name} exists in only one of them`, ticks: [a.ticks, b.ticks] };
      }
      if (pa !== null && pb !== null && pa.present && (pa.x !== pb.x || pa.y !== pb.y || pa.facing !== pb.facing)) {
        return { firstDifference: t, detail: `${name} is at ${pa.x.toFixed(2)},${pa.y.toFixed(2)} and at ${pb.x.toFixed(2)},${pb.y.toFixed(2)}`, ticks: [a.ticks, b.ticks] };
      }
    }
    const ma = t <= a.ticks ? ra.missilesAt(t).length : 0;
    const mb = t <= b.ticks ? rb.missilesAt(t).length : 0;
    if (ma !== mb) return { firstDifference: t, detail: `${ma} missiles in flight against ${mb}`, ticks: [a.ticks, b.ticks] };
  }
  if (a.events.length !== b.events.length) return { firstDifference: last, detail: `${a.events.length} events against ${b.events.length}`, ticks: [a.ticks, b.ticks] };
  return { firstDifference: null, detail: 'identical', ticks: [a.ticks, b.ticks] };
}
