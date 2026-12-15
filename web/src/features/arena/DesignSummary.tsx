import { QUADS, QUAD_LABEL, componentCounts, useCatalog } from './catalog';
import type { QuadSpec } from '@/api/client';

export interface DesignLike {
  name: string;
  kind: 'ship' | 'drone';
  hull: string;
  quads: Record<string, QuadSpec>;
  bv?: number;
  battle_value?: number | null;
}

/** A design written out, read-only: its hull and, quadrant by quadrant, what it carries. Used for opponents' designs. */
export function DesignSummary({ design, drones }: { design: DesignLike; drones?: Record<string, DesignLike> }) {
  const lookup = useCatalog();
  if (!lookup) return <p className="text-xs text-muted-foreground">Loading…</p>;
  const hull = lookup.hull(design.kind, design.hull);
  const value = design.bv ?? design.battle_value;
  return (
    <div className="space-y-2 rounded-md border border-border p-2 text-xs" data-testid="design-summary">
      <p>
        <strong>{design.name}</strong> · {hull?.name as string | undefined} {value != null && <>· Battle Value {value}</>}
      </p>
      {QUADS.filter((q) => design.quads[q] && (design.quads[q]!.components.length > 0 || design.quads[q]!.weapons.length > 0)).map((q) => {
        const spec = design.quads[q]!;
        return (
          <div key={q}>
            <p className="font-medium">{QUAD_LABEL[q]}</p>
            <ul className="ml-3 list-disc text-muted-foreground">
              {spec.weapons.map((w, i) => (
                <li key={i}>
                  {(lookup.weapon(w.type)?.name as string | undefined) ?? w.type}, facing {Math.round(w.facing)}°
                  {w.drone ? <> carrying {drones?.[w.drone]?.name ?? 'a drone'}</> : null}
                </li>
              ))}
              {componentCounts(lookup, spec).map((c) => (
                <li key={c.id}>
                  {c.count} × {c.name}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
