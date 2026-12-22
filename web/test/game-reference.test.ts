import { describe, expect, it } from 'vitest';
import { referenceForItem, unlocksForTechnology } from '../src/features/reference/gameReference';

describe('shared game reference', () => {
  it('describes the actual fusion torpedo and auto cannon unlocked by research', () => {
    const torpedo = referenceForItem('Weapon', '16')!;
    expect(unlocksForTechnology('135')).toContainEqual(torpedo);
    expect(torpedo.description).toContain('tracking torpedo that deals 200 energy damage');
    expect(torpedo.stats).toContain('Range 24 · damage 200');
    const cannon = referenceForItem('Weapon', '26')!;
    expect(unlocksForTechnology('132')).toContainEqual(cannon);
    expect(cannon.description).toContain('300 impact damage');
    expect(cannon.description).toContain('ammunition');
  });
  it('uses industry descriptions and component effects from the game data', () => {
    expect(unlocksForTechnology('11').find((item) => item.kind === 'Industry')?.description).toContain('Alloy Production');
    expect(referenceForItem('Component', '1')?.description).toContain('engine thrust');
    expect(referenceForItem('Component', '28')?.description).toContain('300 armor points');
    expect(referenceForItem('Component', '28')?.description).toContain('half damage from energy');
  });
});
