import { useState } from 'react';
import type { DesignOut } from '@/api/client';

type Sort = 'role' | 'value' | 'name' | 'cost' | 'size';

export function useDesignBrowser<T extends DesignOut>(designs: T[]) {
  const [kind, setKind] = useState<'all' | 'ship' | 'drone'>('all');
  const [sort, setSort] = useState<Sort>('role');
  const [search, setSearch] = useState('');
  const visible = designs.filter((d) => (kind === 'all' || d.kind === kind) &&
    `${d.name} ${d.hull_name} ${d.role ?? ''}`.toLowerCase().includes(search.toLowerCase().trim()));
  const metric = (d: T) => sort === 'value' ? d.battle_value : sort === 'size' ? d.stats?.mass : d.stats?.cost.cr;
  visible.sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'role') return (a.role ?? a.hull_name).localeCompare(b.role ?? b.hull_name) || a.name.localeCompare(b.name);
    return (metric(a) ?? Infinity) - (metric(b) ?? Infinity) || a.name.localeCompare(b.name);
  });
  const controls = <div className="flex flex-wrap items-end gap-3">
    <div role="group" aria-label="Design type" className="flex gap-1">{(['all', 'ship', 'drone'] as const).map((item) => <button key={item} type="button" aria-pressed={kind === item} className={`rounded border px-3 py-1 text-sm ${kind === item ? 'bg-primary text-primary-foreground' : 'border-border'}`} onClick={() => setKind(item)}>{item === 'all' ? 'All' : item === 'ship' ? 'Ships' : 'Drones'}</button>)}</div>
    <label className="text-sm">Search <input aria-label="Search designs" className="ml-1 rounded border border-border bg-background px-2 py-1" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, class or role" /></label>
    <label className="text-sm">Sort <select aria-label="Sort designs" className="ml-1 rounded border border-border bg-background px-2 py-1" value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="role">Role / class</option><option value="value">Battle value</option><option value="name">Name</option><option value="cost">Credit cost</option><option value="size">Mass</option></select></label>
  </div>;
  return { visible, controls };
}

export function DesignStatsChips({ design, excludesDrones = false }: { design: DesignOut; excludesDrones?: boolean }) {
  const s = design.stats;
  if (!s) return null;
  return <span className="flex flex-wrap gap-1 text-xs text-muted-foreground">
    <span>Mass {s.mass.toLocaleString()}</span><span>· Speed {s.accel.toLocaleString()}</span>
    <span>· Weapons {Object.values(s.quads).reduce((n, q) => n + (q.weapons ?? 0), 0)}</span><span>· Shields {s.shield.toLocaleString()} / armor {s.armor.toLocaleString()}</span>
    <span>· Cost {Object.entries(s.cost).map(([key, value]) => `${key.toUpperCase()} ${value.toLocaleString()}`).join(' / ')}{excludesDrones && design.kind === 'ship' && Object.values(design.quads).some((q) => q.weapons?.some((w) => w.drone)) ? ' (excluding drones)' : ''}</span>
  </span>;
}
