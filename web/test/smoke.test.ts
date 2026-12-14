import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, simulate } from '@cosmica/engine';

describe('web workspace', () => {
  it('uses the engine from its source', () => {
    expect(ENGINE_VERSION).toBeGreaterThanOrEqual(1);
    expect(typeof simulate).toBe('function');
  });
});
