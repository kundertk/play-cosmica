import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { HullPreview } from './HullPreview';
import { QUAD_LABEL, componentNote } from './catalog';
import type { ComponentInfo, Quad } from './catalog';

const COMPONENT_TYPE = 'application/x-cosmica-component';
const POSITION: Record<Quad, string> = {
  fore: 'col-start-2 row-start-1',
  port: 'col-start-1 row-start-2',
  star: 'col-start-3 row-start-2',
  aft: 'col-start-2 row-start-3',
};

interface Props {
  hull: string;
  hullName: string;
  quadrants: readonly Quad[];
  selected: Quad;
  onSelect: (quad: Quad) => void;
  freeSlots: (quad: Quad) => number;
  capacity: number;
  components: readonly ComponentInfo[];
  galaxy?: boolean;
  readOnly: boolean;
  onAdd: (quad: Quad, id: string) => void;
}

export function QuadrantLoadout({ hull, hullName, quadrants, selected, onSelect, freeSlots, capacity, components, galaxy = false, readOnly, onAdd }: Props) {
  const [search, setSearch] = useState('');
  const [over, setOver] = useState<Quad | null>(null);
  const match = search.trim().toLowerCase();
  const visible = components.filter((part) => `${part.name} ${part.abr} ${componentNote(part)}`.toLowerCase().includes(match));

  return (
    <Card size="sm">
      <CardContent className={`grid gap-4 ${readOnly ? '' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]'}`}>
        <div className="grid grid-cols-[minmax(4.25rem,1fr)_minmax(0,2fr)_minmax(4.25rem,1fr)] items-center gap-1 rounded-lg border border-border bg-muted/30 p-2 sm:gap-2">
          <div className="col-start-2 row-start-2">
            <HullPreview hull={hull} name={hullName} />
          </div>
          {quadrants.map((quad) => {
            const free = freeSlots(quad);
            return (
              <Button key={quad} type="button" size="sm" variant={selected === quad ? 'secondary' : 'outline'} aria-pressed={selected === quad}
                aria-label={`${QUAD_LABEL[quad]} quadrant, ${capacity - free} of ${capacity} slots used`}
                data-testid={`quadrant-${quad}`}
                className={`${POSITION[quad]} h-auto min-w-0 flex-col gap-0 whitespace-normal px-1 py-2 text-xs ${over === quad ? 'ring-2 ring-primary' : ''}`}
                onClick={() => onSelect(quad)}
                onDragOver={(event) => {
                  if (readOnly || free <= 0 || !event.dataTransfer.types.includes(COMPONENT_TYPE)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                  setOver(quad);
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(event) => {
                  event.preventDefault();
                  setOver(null);
                  if (!readOnly && free > 0) onAdd(quad, event.dataTransfer.getData(COMPONENT_TYPE));
                }}>
                <span className="pointer-events-none">{QUAD_LABEL[quad]}</span>
                <span className="pointer-events-none tabular-nums text-muted-foreground">{capacity - free}/{capacity}</span>
              </Button>
            );
          })}
        </div>
        {!readOnly && (
          <section aria-label="Component palette" className="min-w-0 space-y-2">
            <p className="text-sm font-medium">Components</p>
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter components" aria-label="Filter components" />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {freeSlots(selected) > 0 ? `Drag to a quadrant or select a component to add it to ${QUAD_LABEL[selected]}.` : `${QUAD_LABEL[selected]} is full. Select another quadrant or drag to one with room.`}
            </p>
            <div className="max-h-48 space-y-1 overflow-y-auto sm:max-h-56" onDragEnd={() => setOver(null)}>
              {visible.map((part) => (
                <button key={part.id} type="button" draggable={!(galaxy && !part.researched)} disabled={galaxy && !part.researched} aria-disabled={freeSlots(selected) <= 0 || (galaxy && !part.researched)}
                  className="block w-full cursor-grab rounded border border-border px-2 py-1 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'copy';
                    event.dataTransfer.setData(COMPONENT_TYPE, part.id);
                  }}
                  onClick={() => onAdd(selected, part.id)}>
                  <span className="block font-medium">{part.name}</span>
                  <span className="text-muted-foreground">{componentNote(part)}</span>
                  {galaxy && !part.researched && <span className="block">Requires {part.required_technology}</span>}
                </button>
              ))}
              {visible.length === 0 && <p className="text-xs text-muted-foreground">No matching components.</p>}
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
