import { describe, expect, it } from 'vitest';
import type { DesignOut } from '../src/api/client';
import { sameDesign } from '../src/features/games/designIdentity';

const design = (id: string, kind: 'ship' | 'drone', name: string, components: string[], drone: string | null = null) => ({
  id, kind, name, hull: '1', hull_name: 'Hull', hull_abr: 'H', stock: false, ok: true,
  battle_value: null, errors: [], warnings: [],
  quads: { fore: { components, weapons: drone ? [{ type: '1', facing: 0, drone }] : [] } },
}) satisfies DesignOut;

describe('shipyard design identity', () => {
  it('matches exact designs but keeps same-named designs with different components', () => {
    const source = design('lib', 'ship', 'Patrol', ['1']);
    const owned = design('ship:1', 'ship', 'Patrol', ['1']);
    expect(sameDesign(source, owned, [source], [owned])).toBe(true);
    expect(sameDesign(source, design('ship:2', 'ship', 'Patrol', ['2']), [source], [owned])).toBe(false);
  });

  it('compares carried drones by content instead of their unrelated library ids', () => {
    const drone = design('stock:drone', 'drone', 'Fighter', ['3']);
    const ownedDrone = design('drone:5', 'drone', 'Fighter', ['3']);
    const carrier = design('stock:carrier', 'ship', 'Carrier', ['1'], drone.id);
    const ownedCarrier = design('ship:9', 'ship', 'Carrier', ['1'], ownedDrone.id);
    expect(sameDesign(carrier, ownedCarrier, [carrier, drone], [ownedCarrier, ownedDrone])).toBe(true);
    expect(sameDesign(carrier, ownedCarrier, [carrier, drone], [ownedCarrier, { ...ownedDrone, name: 'Other' }])).toBe(false);
    expect(sameDesign(carrier, ownedCarrier, [carrier], [ownedCarrier, ownedDrone])).toBe(false);
  });
});
