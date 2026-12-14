// Sprites and outlines, made by `npm run sprites` (scripts/build-sprites.mjs).
import * as THREE from 'three';

export interface HullOutlines {
  sprite: number;
  hulls: Record<string, { outline: [number, number][] }>;
}

export async function loadHullOutlines(): Promise<HullOutlines> {
  const response = await fetch(`${import.meta.env.BASE_URL}sprites/hulls.json`);
  if (!response.ok) throw new Error(`sprites/hulls.json: ${response.status} (run: npm run sprites -w web)`);
  return (await response.json()) as HullOutlines;
}

/** Loads each sprite once. The loader fills in the picture when it arrives. */
export class SpriteTextures {
  private readonly loader = new THREE.TextureLoader();
  private readonly cache = new Map<string, THREE.Texture>();

  get(hull: string, empire: number): THREE.Texture {
    const key = `${hull.toLowerCase()}_${empire}`;
    let texture = this.cache.get(key);
    if (texture === undefined) {
      texture = this.loader.load(`${import.meta.env.BASE_URL}sprites/${key}.webp`);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      // the extruded shape has its own coordinates (-0.5 to 0.5); the picture is laid over them
      texture.offset.set(0.5, 0.5);
      this.cache.set(key, texture);
    }
    return texture;
  }

  dispose(): void {
    for (const t of this.cache.values()) t.dispose();
    this.cache.clear();
  }
}
