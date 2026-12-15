import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { DesignCheck, DesignIn, DesignOut, QuadSpec } from '@/api/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { errorText, useAsync } from '@/lib/useAsync';
import { QUADS, QUAD_FACING, QUAD_LABEL, allowedComponent, allowedWeapon, componentGroup, componentNote, slotsUsed, useCatalog, weaponGroup } from './catalog';
import { QuadrantLoadout } from './QuadrantLoadout';
import type { ComponentInfo, HullInfo, Lookup, Quad, WeaponInfo } from './catalog';

type DraftQuad = Required<QuadSpec>;
type Draft = DesignIn & { quads: Record<Quad, DraftQuad> };

const emptyQuads = (): Draft['quads'] => ({ fore: { components: [], weapons: [] }, aft: { components: [], weapons: [] }, port: { components: [], weapons: [] }, star: { components: [], weapons: [] } });

function fromDesign(d: DesignOut, rename?: string): Draft {
  const quads = emptyQuads();
  for (const q of QUADS) {
    const spec = d.quads?.[q];
    quads[q] = { components: spec?.components ?? [], weapons: spec?.weapons ?? [] };
  }
  return { kind: d.kind, name: rename ?? d.name, hull: d.hull, quads };
}

function grouped<T>(items: T[], group: (t: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const g = group(item);
    map.set(g, [...(map.get(g) ?? []), item]);
  }
  return [...map];
}

/** The designer: /designs/new/ship, /designs/new/drone (optionally ?from=<design id> to start from a copy), /designs/:id. */
export function DesignerPage() {
  const { id, kind: newKind } = useParams();
  const [search] = useSearchParams();
  const from = search.get('from');
  const navigate = useNavigate();
  const lookup = useCatalog();
  const library = useAsync(() => api.designs());
  const loaded = useAsync(async () => {
    const source = id ?? from;
    return source ? api.design(source) : null;
  }, [id, from]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [quad, setQuad] = useState<Quad>('fore');
  const [check, setCheck] = useState<DesignCheck | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const stock = id !== undefined && loaded.data?.stock === true;

  // the starting point: a saved design, a copy of one, or an empty design of the kind asked for
  useEffect(() => {
    if (loaded.data) setDraft(fromDesign(loaded.data, from ? `Copy of ${loaded.data.name}`.slice(0, 40) : undefined));
    else if (!id && !from && newKind && lookup) {
      const kind = newKind === 'drone' ? 'drone' : 'ship';
      const hulls = (kind === 'ship' ? lookup.catalog.ship_hulls : lookup.catalog.drone_hulls) as HullInfo[];
      setDraft({ kind, name: kind === 'ship' ? 'New ship' : 'New drone', hull: hulls[0]!.id as string, quads: emptyQuads() });
    }
  }, [loaded.data, id, from, newKind, lookup]);

  // the live check: debounced, and only the newest answer is used
  useEffect(() => {
    if (!draft) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      api.checkDesign(draft).then((c) => live && setCheck(c), (e: unknown) => live && setCheck({ ok: false, errors: [errorText(e)], warnings: [], stats: null }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [draft]);

  if (loaded.error) return <p role="alert" className="text-sm text-red-400">{loaded.error}</p>;
  if (!draft || !lookup) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const hulls = (draft.kind === 'ship' ? lookup.catalog.ship_hulls : lookup.catalog.drone_hulls) as HullInfo[];
  const hull = hulls.find((h) => h.id === draft.hull);
  const fn = (hull?.function as string | undefined) ?? 'warship';
  const quads = draft.kind === 'drone' ? (['fore'] as Quad[]) : [...QUADS];
  const q = draft.quads[quad] ?? { components: [], weapons: [] };
  const dronesAvailable = (library.data ?? []).filter((d) => d.kind === 'drone' && d.ok);
  const readOnly = stock;

  const setQuadSpec = (next: DraftQuad) => setDraft({ ...draft, quads: { ...draft.quads, [quad]: next } });
  const change = (fnc: (d: Draft) => Draft) => {
    setMessage(null);
    setDraft(fnc(draft));
  };

  const capacity = (hull?.slots as number | undefined) ?? 0;
  const freeSlots = (target: Quad) => capacity - slotsUsed(lookup, draft.quads[target]);
  const components = (lookup.catalog.components as ComponentInfo[]).filter((part) => allowedComponent(lookup, fn, draft.hull, part));

  const addComponent = (target: Quad, id: string) => {
    if (readOnly || freeSlots(target) <= 0 || !components.some((part) => part.id === id)) return;
    setQuad(target);
    change((design) => {
      const spec = design.quads[target];
      return { ...design, quads: { ...design.quads, [target]: { ...spec, components: [...spec.components, id] } } };
    });
  };

  async function save() {
    if (!draft) return;
    setBusy(true);
    setMessage(null);
    try {
      if (id && !stock) {
        await api.updateDesign(id, draft);
        await loaded.reload();
        setMessage({ text: 'Saved.', ok: true });
      } else {
        const made = await api.createDesign(draft);
        navigate(`/designs/${encodeURIComponent(made.id)}`);
      }
    } catch (e) {
      setMessage({ text: errorText(e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function copyAndEdit() {
    if (!id) return;
    setBusy(true);
    setMessage(null);
    try {
      const made = await api.duplicateDesign(id);
      navigate(`/designs/${encodeURIComponent(made.id)}`);
    } catch (e) {
      setMessage({ text: errorText(e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const stats = check?.stats;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="truncate text-xl font-semibold">{id ? (stock ? 'Stock design' : 'Edit design') : `New ${draft.kind} design`}</h1>
        <Link to="/designs" className="text-sm underline">All designs</Link>
      </div>
      {stock && (
        <Card size="sm">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{loaded.data?.description} Stock designs cannot be changed.</span>
            <Button size="sm" disabled={busy} onClick={() => void copyAndEdit()}>Copy and edit</Button>
          </CardContent>
        </Card>
      )}

      <Card size="sm">
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="design-name">
            <Input id="design-name" value={draft.name} maxLength={40} disabled={readOnly} onChange={(e) => change((d) => ({ ...d, name: e.target.value }))} />
          </Field>
          <Field label="Hull" htmlFor="design-hull">
            <NativeSelect id="design-hull" value={draft.hull} disabled={readOnly} onChange={(e) => change((d) => ({ ...d, hull: e.target.value }))}>
              {grouped(hulls, (h) => h.function as string).map(([group, items]) => (
                <optgroup key={group} label={group[0]!.toUpperCase() + group.slice(1)}>
                  {items.map((h) => (
                    <option key={h.id as string} value={h.id as string}>
                      {h.name as string}, {h.slots as number} slots a side
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Field>
        </CardContent>
      </Card>

      <Card size="sm" data-testid="design-result">
        <CardContent className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span>Battle Value</span>
            <strong className="text-lg tabular-nums" data-testid="design-value">{stats ? stats.battle_value : '–'}</strong>
            {check && <Badge variant={check.ok ? 'default' : 'destructive'}>{check.ok ? 'Valid' : 'Not valid'}</Badge>}
          </p>
          {stats && (
            <p className="text-xs text-muted-foreground">
              speed {stats.accel} · turning {stats.rotation} · power {stats.power} · weapons draw {stats.weapon_power} · shields {stats.shield} · armor {stats.armor} · hull {stats.max_hp}
              {stats.marines > 0 && ` · marines ${stats.marines}`}
            </p>
          )}
          {check?.errors.map((e) => <p key={e} role="alert" className="text-red-400">{e}</p>)}
          {check?.warnings.map((w) => <p key={w} className="text-amber-400">{w}</p>)}
        </CardContent>
      </Card>

      {hull && (
        <QuadrantLoadout
          hull={hull.abr as string}
          hullName={hull.name as string}
          quadrants={quads}
          selected={quad}
          onSelect={setQuad}
          freeSlots={freeSlots}
          capacity={capacity}
          components={components}
          readOnly={readOnly}
          onAdd={addComponent}
        />
      )}

      <QuadEditor components={components} lookup={lookup} quad={quad} spec={q} hull={hull} fn={fn} readOnly={readOnly} drones={dronesAvailable}
        drone={draft.kind === 'drone'} onChange={setQuadSpec} />

      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-green-400' : 'text-sm text-red-400'}>{message.text}</p>}
      {!readOnly && (
        <div className="flex gap-2">
          <Button disabled={busy || check?.ok === false || draft.name.trim() === ''} onClick={() => void save()}>{id ? 'Save' : 'Save design'}</Button>
        </div>
      )}
    </div>
  );
}

interface QuadEditorProps {
  components: ComponentInfo[];
  lookup: Lookup;
  quad: Quad;
  spec: DraftQuad;
  hull: HullInfo | undefined;
  fn: string;
  readOnly: boolean;
  drones: DesignOut[];
  drone: boolean;
  onChange: (q: DraftQuad) => void;
}

function QuadEditor({ components, lookup, quad, spec, hull, fn, readOnly, drones, drone, onChange }: QuadEditorProps) {
  const [component, setComponent] = useState('');
  const [weapon, setWeapon] = useState('');
  const weapons = useMemo(() => (lookup.catalog.weapons as WeaponInfo[]).filter((w) => allowedWeapon(lookup, fn, w)), [lookup, fn]);
  const used = slotsUsed(lookup, spec);
  const total = (hull?.slots as number | undefined) ?? 0;
  const points = ((hull?.hard_points as Record<string, unknown[]> | undefined)?.[quad] ?? []).length;
  const move = (i: number, by: number) => {
    const next = [...spec.components];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange({ ...spec, components: next });
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{QUAD_LABEL[quad]} quadrant: {used} of {total} slots used{!drone && `, ${spec.weapons.length} of ${points} weapon mounts`}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <section aria-label="Weapons" className="space-y-2">
          <h2 className="font-medium">Weapons</h2>
          {spec.weapons.length === 0 && <p className="text-muted-foreground">None.</p>}
          {spec.weapons.map((w, i) => {
            const info = lookup.weapon(w.type);
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2" data-testid="weapon-row">
                <span className="min-w-40 flex-1">
                  {(info?.name as string | undefined) ?? w.type} <span className="text-xs text-muted-foreground">({info?.slots as number | undefined} slots, range {info?.range as number | undefined}, damage {info?.damage as number | undefined})</span>
                </span>
                <label className="flex items-center gap-1 text-xs">
                  Facing
                  <Input type="number" min={0} max={359} className="w-20" value={w.facing} disabled={readOnly} aria-label={`Facing of weapon ${i + 1}`}
                    onChange={(e) => onChange({ ...spec, weapons: spec.weapons.map((x, k) => (k === i ? { ...x, facing: Math.max(0, Math.min(359, Number(e.target.value) || 0)) } : x)) })} />
                </label>
                {info?.launcher === true && (
                  <label className="flex items-center gap-1 text-xs">
                    Drone
                    <NativeSelect className="w-44" value={w.drone ?? ''} disabled={readOnly} aria-label={`Drone design of weapon ${i + 1}`}
                      onChange={(e) => onChange({ ...spec, weapons: spec.weapons.map((x, k) => (k === i ? { ...x, drone: e.target.value || null } : x)) })}>
                      <option value="">Choose…</option>
                      {drones.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </NativeSelect>
                  </label>
                )}
                {!readOnly && <Button size="sm" variant="outline" aria-label={`Remove weapon ${i + 1}`} onClick={() => onChange({ ...spec, weapons: spec.weapons.filter((_, k) => k !== i) })}>Remove</Button>}
              </div>
            );
          })}
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <NativeSelect className="min-w-48 flex-1" aria-label="Weapon to add" value={weapon} onChange={(e) => setWeapon(e.target.value)}>
                <option value="">Add a weapon…</option>
                {grouped(weapons, weaponGroup).map(([group, items]) => (
                  <optgroup key={group} label={group}>
                    {items.map((w) => <option key={w.id as string} value={w.id as string}>{w.name as string} ({w.slots as number} slots)</option>)}
                  </optgroup>
                ))}
              </NativeSelect>
              <Button size="sm" disabled={weapon === ''} onClick={() => { onChange({ ...spec, weapons: [...spec.weapons, { type: weapon, facing: QUAD_FACING[quad], drone: null }] }); setWeapon(''); }}>
                Add weapon
              </Button>
            </div>
          )}
        </section>

        <section aria-label="Components" className="space-y-2">
          <h2 className="font-medium">Components <span className="font-normal text-muted-foreground">(hit in this order, top first)</span></h2>
          {spec.components.length === 0 && <p className="text-muted-foreground">None.</p>}
          <ol className="space-y-1" data-testid="component-list">
            {spec.components.map((id, i) => {
              const info = lookup.component(id);
              return (
                <li key={i} className="flex items-center gap-2 rounded-md border border-border px-2 py-1">
                  <span className="flex-1">
                    {(info?.name as string | undefined) ?? id} <span className="text-xs text-muted-foreground">{info ? componentNote(info) : ''}</span>
                  </span>
                  {!readOnly && (
                    <>
                      <Button size="icon-xs" variant="ghost" aria-label={`Move component ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
                      <Button size="icon-xs" variant="ghost" aria-label={`Move component ${i + 1} down`} disabled={i === spec.components.length - 1} onClick={() => move(i, 1)}>↓</Button>
                      <Button size="icon-xs" variant="ghost" aria-label={`Remove component ${i + 1}`} onClick={() => onChange({ ...spec, components: spec.components.filter((_, k) => k !== i) })}>✕</Button>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <NativeSelect className="min-w-48 flex-1" aria-label="Component to fill slots with" value={component} onChange={(e) => setComponent(e.target.value)}>
                <option value="">Choose a component to fill slots…</option>
                {grouped(components, componentGroup).map(([group, items]) => (
                  <optgroup key={group} label={group}>
                    {items.map((c) => <option key={c.id as string} value={c.id as string}>{c.name as string}: {componentNote(c)}</option>)}
                  </optgroup>
                ))}
              </NativeSelect>
              <Button size="sm" variant="outline" disabled={component === '' || used >= total} title="Fill all the free slots with this component"
                onClick={() => onChange({ ...spec, components: [...spec.components, ...Array.from({ length: total - used }, () => component)] })}>
                Fill the rest
              </Button>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
