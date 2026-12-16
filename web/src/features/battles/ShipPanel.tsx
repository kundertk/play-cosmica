import { empireColor } from '@/viewer/palette';
import type { BattleSource } from '@/viewer/source';

const MODES = ['closing in', 'escaping', 'engaging', 'boarding'];
const QUADS = ['fore', 'aft', 'port', 'star'] as const;

/** A thin bar (the shadcn Progress has no color per bar). */
function Meter({ value, color, className }: { value: number; color: string; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-full bg-muted ${className ?? ''}`} role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-[width]" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}

const meterColor = (value: number): string => (value > 66 ? '#3ecf6a' : value > 33 ? '#e6b93a' : '#e5484d');

const pct = (value: number, max: number): number => (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0);

function Bar({ label, value, color, text }: { label: string; value: number; color?: string; text?: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <Meter value={value} color={color ?? meterColor(value)} className="h-1.5 flex-1" />
      <span className="w-14 shrink-0 text-right tabular-nums">{text ?? `${Math.round(value)}%`}</span>
    </div>
  );
}

/** The list of ships with their condition. */
export function ShipList({ source, tick, selected, onSelect, startingRanks }: { source: BattleSource; tick: number; selected: number | null; onSelect: (i: number) => void; startingRanks?: Readonly<Record<string, string>> }) {
  const status = source.reader.statusAt(Math.floor(tick));
  const rec = source.recording;
  return (
    <ul className="space-y-1">
      {rec.ships.map((ship, i) => {
        const row = status?.rows[i];
        if (row === undefined || row === null) return null;
        const r = source.reader;
        const alive = r.column(row, 'alive') === 1;
        const empire = source.empireOf(i, Math.floor(tick));
        return (
          <li key={i}>
            <button
              type="button"
              onClick={() => onSelect(i)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted ${selected === i ? 'bg-muted ring-1 ring-ring' : ''} ${alive ? '' : 'opacity-40'}`}
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: empireColor(rec.empires[empire]?.color1 ?? '') }} />
              <span className="flex-1 truncate">{ship.name}</span>
              {startingRanks?.[ship.id] && <span className="text-muted-foreground">{startingRanks[ship.id]}</span>}
              <Meter value={alive ? r.column(row, 'strength') : 0} color={meterColor(r.column(row, 'strength'))} className="h-1 w-14" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Everything the recording says about one ship at this moment. */
export function ShipDetails({ source, tick, ship, startingRank }: { source: BattleSource; tick: number; ship: number; startingRank?: string }) {
  const rec = source.recording;
  const r = source.reader;
  const info = rec.ships[ship];
  const row = r.statusAt(Math.floor(tick))?.rows[ship];
  if (info === undefined || row === undefined || row === null) return <p className="text-xs text-muted-foreground">This ship has not appeared yet.</p>;
  const targetIndex = r.column(row, 'target');
  const empire = rec.empires[source.empireOf(ship, Math.floor(tick))];
  return (
    <div className="space-y-2">
      <div>
        <div className="flex items-center gap-2 text-sm font-medium">
          <span className="size-3 rounded-full" style={{ background: empireColor(empire?.color1 ?? '') }} />
          {info.name}
        </div>
        <div className="text-xs text-muted-foreground">
          {empire?.name} · {info.hull}
          {info.drone ? ' drone' : ''} · {r.column(row, 'alive') === 1 ? MODES[r.column(row, 'mode')] : 'destroyed'}
          {targetIndex >= 0 && r.column(row, 'alive') === 1 ? ` · target ${rec.ships[targetIndex]?.name ?? ''}` : ''}
        </div>
      </div>
      {startingRank && <p className="text-xs text-muted-foreground">Starting rank · {startingRank}</p>}
      <Bar label="structure" value={pct(r.column(row, 'isp'), r.column(row, 'maxIsp'))} text={`${Math.round(r.column(row, 'isp'))}`} />
      <Bar label="strength" value={r.column(row, 'strength')} />
      {QUADS.map((q) => {
        const maxSp = r.column(row, `maxSp.${q}`);
        const maxAp = r.column(row, `maxAp.${q}`);
        if (maxSp === 0 && maxAp === 0) return null;
        return (
          <div key={q} className="rounded border border-border/60 p-1.5">
            <div className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">{q}</div>
            {maxSp > 0 && <Bar label="shield" value={pct(r.column(row, `sp.${q}`), maxSp)} color="#00d26a" />}
            {maxAp > 0 && <Bar label="armor" value={pct(r.column(row, `ap.${q}`), maxAp)} color="#2a8bff" />}
          </div>
        );
      })}
      {r.column(row, 'maxBattery') > 0 && <Bar label="battery" value={pct(r.column(row, 'battery'), r.column(row, 'maxBattery'))} color="#e6b93a" />}
      {r.column(row, 'boarding') === 1 && <div className="text-xs">Marines: {Math.round(r.column(row, 'marines'))}</div>}
      {info.weapons.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">weapons</div>
          {info.weapons.map((key, k) => (
            <div key={key} className="rounded border border-border/60 p-1.5">
              <div className="flex justify-between text-xs">
                <span>{key}</span>
                <span className="tabular-nums text-muted-foreground">ammo {r.weaponColumn(row, k, 'ammo')}</span>
              </div>
              <Bar label="power" value={r.weaponColumn(row, k, 'power') * 100} color="#e6b93a" />
              <Bar label="lock" value={r.weaponColumn(row, k, 'lock') * 100} color="#9ad7ff" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
