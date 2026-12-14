// A ship as a thin slab with its sprite on top: the outline of the sprite, extruded.
import * as THREE from 'three';
import type { HullOutlines } from './assets';
import type { SpriteTextures } from './assets';

/** Ships are drawn this many times bigger than their collision size, or they would be specks in a 400 unit arena. */
export const VISUAL_SCALE = 4;
export const HULL_RADIUS = { tiny: 0.35, small: 0.5, large: 1.0 } as const;
const THICKNESS = 0.07; // in sprite sides

export class ShipGeometries {
  private readonly cache = new Map<string, THREE.ExtrudeGeometry>();
  constructor(private readonly outlines: HullOutlines) {}

  get(hull: string): THREE.ExtrudeGeometry {
    const key = hull.toLowerCase();
    let geometry = this.cache.get(key);
    if (geometry === undefined) {
      const outline = this.outlines.hulls[key]?.outline ?? [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]];
      const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      geometry = new THREE.ExtrudeGeometry(shape, { depth: THICKNESS, bevelEnabled: false, curveSegments: 1 });
      // lay it flat: the nose (+y of the picture) points north (-z), the top faces up
      geometry.rotateX(-Math.PI / 2);
      this.cache.set(key, geometry);
    }
    return geometry;
  }

  dispose(): void {
    for (const g of this.cache.values()) g.dispose();
    this.cache.clear();
  }
}

export class ShipVisual {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private readonly top: THREE.MeshStandardMaterial;
  private readonly side: THREE.MeshStandardMaterial;
  /** World size of the ship's sprite side. */
  readonly span: number;
  private spriteEmpire = -1;

  constructor(
    readonly hull: string, size: keyof typeof HULL_RADIUS, geometries: ShipGeometries, private readonly textures: SpriteTextures, readonly index: number,
  ) {
    this.span = HULL_RADIUS[size] * 2 * VISUAL_SCALE;
    // a lit, slightly metallic hull: the sprite gives the colors, its normal map the bumps (rivets, pods) that catch the light.
    // alphaTest drops the see-through pixels inside the outline (gaps between nacelles)
    this.top = new THREE.MeshStandardMaterial({
      alphaTest: 0.5, metalness: 0.45, roughness: 0.5, normalMap: textures.normal(hull), normalScale: new THREE.Vector2(1.2, 1.2),
    });
    this.side = new THREE.MeshStandardMaterial({ color: 0x1a1d24, metalness: 0.5, roughness: 0.6 });
    this.mesh = new THREE.Mesh(geometries.get(hull), [this.top, this.side]);
    this.mesh.scale.set(this.span, this.span, this.span);
    this.mesh.userData['ship'] = index;
    this.group.add(this.mesh);
  }

  /** Show the ship in the colors of an empire (sprite number). */
  setEmpire(empire: number, sideColor: string): void {
    if (empire === this.spriteEmpire) return;
    this.spriteEmpire = empire;
    this.top.map = this.textures.get(this.hull, empire);
    this.top.needsUpdate = true;
    this.side.color.set(sideColor).multiplyScalar(0.55);
  }

  /**
   * x, y are battle coordinates (y north); facing is a compass angle in degrees. Height, roll (positive: right wing down) and
   * pitch (positive: nose up) are only for show (see motion.ts).
   */
  setPose(x: number, y: number, facing: number, height = 0, roll = 0, pitch = 0): void {
    this.group.position.set(x, height, -y);
    this.group.rotation.y = -(facing * Math.PI) / 180;
    // the ship's nose is -z and its right +x: rolling right turns +x down, which is a negative turn about z
    this.mesh.rotation.set(pitch, 0, -roll);
  }

  dispose(): void {
    this.top.dispose();
    this.side.dispose();
  }
}
