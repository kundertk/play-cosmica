// A ship as a thin slab with its sprite on top: the outline of the sprite, extruded.
import * as THREE from 'three';
import type { HullOutlines } from './assets';
import type { SpriteTextures } from './assets';

/** Ships are drawn this many times bigger than their collision size, or they would be specks in a 400 unit arena. */
export const VISUAL_SCALE = 4;
export const HULL_RADIUS = { tiny: 0.35, small: 0.5, large: 1.0 } as const;

/**
 * A hull is two rounded halves, top and belly, meeting at a thin dark seam: the outline extruded to SEAM, centred on the
 * middle of the ship. The seam only closes the small gap where the grid of the halves meets the outline.
 */
const SEAM = 0.025; // in sprite sides
/** How much higher than the sides the middle of a hull rises (the pillow), in sprite sides. */
export const BULGE = 0.2;
/** Grid of the rounded top (32 by 32 is about 1,100 points a ship; the outline itself comes from the picture). */
const TOP_SEGMENTS = 32;

export class ShipGeometries {
  private readonly sides = new Map<string, THREE.ExtrudeGeometry>();
  private readonly tops = new Map<string, THREE.BufferGeometry>();
  constructor(private readonly outlines: HullOutlines) {}

  get(hull: string): THREE.ExtrudeGeometry {
    const key = hull.toLowerCase();
    let geometry = this.sides.get(key);
    if (geometry === undefined) {
      const outline = this.outlines.hulls[key]?.outline ?? [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]];
      const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      geometry = new THREE.ExtrudeGeometry(shape, { depth: SEAM, bevelEnabled: false, curveSegments: 1 });
      // lay it flat: the nose (+y of the picture) points north (-z), the top faces up; centre it on the middle of the ship
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, -SEAM / 2, 0);
      this.sides.set(key, geometry);
    }
    return geometry;
  }

  /**
   * The top of a hull: a fine grid over the sprite, raised by how far each point is inside the outline, rounded like a
   * pillow (a quarter circle from the edge up to the full height). The sprite's see-through pixels cut the exact outline.
   */
  top(hull: string): THREE.BufferGeometry {
    const key = hull.toLowerCase();
    let geometry = this.tops.get(key);
    if (geometry === undefined) {
      const grid = this.outlines.insetGrid ?? 64;
      const data = this.outlines.hulls[key]?.inset;
      const inset = data === undefined ? null : Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const n = TOP_SEGMENTS;
      geometry = new THREE.PlaneGeometry(1, 1, n, n);
      geometry.rotateX(-Math.PI / 2);
      const position = geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < position.count; i++) {
        // the grid points run row by row from the top of the picture, as the inset data does
        const gx = Math.round(((i % (n + 1)) * grid) / n);
        const gy = Math.round((Math.floor(i / (n + 1)) * grid) / n);
        const k = inset === null ? 1 : inset[gy * (grid + 1) + gx]! / 255;
        // a pillow: rising from the edge and rounding off toward the deepest middle (wide parts swell, thin parts stay low)
        position.setY(i, SEAM / 2 + BULGE * (1 - (1 - k) * (1 - k)));
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      this.tops.set(key, geometry);
    }
    return geometry;
  }

  dispose(): void {
    for (const g of this.sides.values()) g.dispose();
    for (const g of this.tops.values()) g.dispose();
    this.sides.clear();
    this.tops.clear();
  }
}

export class ShipVisual {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private readonly top: THREE.MeshStandardMaterial;
  private readonly bottom: THREE.MeshStandardMaterial;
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
    // the belly: the same rounded shape mirrored, a little darker
    this.bottom = new THREE.MeshStandardMaterial({
      alphaTest: 0.5, metalness: 0.45, roughness: 0.6, color: 0xa0a0a0, normalMap: this.top.normalMap, normalScale: new THREE.Vector2(1.2, -1.2),
    });
    // the rounded top carries the picture; the extruded outline below it is the sides
    this.mesh = new THREE.Mesh(geometries.top(hull), this.top);
    this.mesh.add(new THREE.Mesh(geometries.get(hull), this.side));
    // mirrored about the middle of the ship, so the belly swells down as much as the top swells up
    const belly = new THREE.Mesh(geometries.top(hull), this.bottom);
    belly.scale.set(1, -1, 1);
    this.mesh.add(belly);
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
    this.bottom.map = this.top.map;
    this.bottom.needsUpdate = true;
    this.side.color.set(sideColor).multiplyScalar(0.18);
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
    this.bottom.dispose();
    this.side.dispose();
  }
}
