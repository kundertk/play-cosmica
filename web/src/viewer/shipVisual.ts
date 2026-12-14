// A ship as a thin slab with its sprite on top: the outline of the sprite, extruded.
import * as THREE from 'three';
import type { HullOutlines } from './assets';
import type { SpriteTextures } from './assets';
import type { HullDamage, HullHit } from './source';
import { MAX_HOLES, MAX_MARKS } from './source';
import type { ComponentLoss } from './source';

/** Ships are drawn this many times bigger than their collision size (1: their true size, so distances look right). */
export const VISUAL_SCALE = 1;
/**
 * The effects with a fixed size (beams, muzzle sparks, missiles, label heights) were made for ships drawn 4 times their size:
 * they are scaled by this to stay in proportion with the ships.
 */
export const FX = VISUAL_SCALE / 4;
export const HULL_RADIUS = { tiny: 0.35, small: 0.5, large: 1.0 } as const;

/**
 * A hull is two rounded halves, top and belly, meeting at a thin dark seam: the outline extruded to SEAM, centred on the
 * middle of the ship. The seam only closes the small gap where the grid of the halves meets the outline.
 */
const SEAM = 0.025; // in sprite sides
/** How much higher than the sides the middle of a hull rises (the pillow), in sprite sides. */
export const BULGE = 0.2;
/** How shiny hulls are by default, 0 (matte) to 1 (mirror-like lacquered metal). */
export const DEFAULT_SHINE = 0.25;

/** The hull finish for a shine of 0 to 1. */
export function finish(shine: number): { metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number; envMapIntensity: number } {
  const s = Math.max(0, Math.min(1, shine));
  return { metalness: 0.25 + 0.6 * s, roughness: 0.65 - 0.45 * s, clearcoat: s, clearcoatRoughness: 0.4 - 0.36 * s, envMapIntensity: 0.3 + 1.3 * s };
}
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

  private readonly insets = new Map<string, Uint8Array | null>();

  /** How far inside the hull a point of the picture is (u, v from 0 to 1, v up), 0 outside to 1 deep inside. */
  insetAt(hull: string, u: number, v: number): number {
    const key = hull.toLowerCase();
    let inset = this.insets.get(key);
    if (inset === undefined) {
      const data = this.outlines.hulls[key]?.inset;
      inset = data === undefined ? null : Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      this.insets.set(key, inset);
    }
    if (inset === null) return 1;
    const grid = this.outlines.insetGrid ?? 64;
    const gx = Math.round(Math.max(0, Math.min(1, u)) * grid);
    const gy = Math.round((1 - Math.max(0, Math.min(1, v))) * grid);
    return inset[gy * (grid + 1) + gx]! / 255;
  }

  /** The hull's outline on the picture (x, y from -0.5 to 0.5, y toward the nose). */
  outline(hull: string): [number, number][] {
    return (this.outlines.hulls[hull.toLowerCase()]?.outline ?? [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]]) as [number, number][];
  }

  /** Height of the top surface above the ship's middle at (u, v), as a share of the ship's span (see top()). */
  surfaceAt(hull: string, u: number, v: number): number {
    const k = this.insetAt(hull, u, v);
    return SEAM / 2 + BULGE * (1 - (1 - k) * (1 - k));
  }

  dispose(): void {
    for (const g of this.sides.values()) g.dispose();
    for (const g of this.tops.values()) g.dispose();
    this.sides.clear();
    this.tops.clear();
  }
}

/** Where each side's damage centres on the picture (u, v; v up, the nose at the top). */
export const QUAD_UV = { fore: [0.5, 0.82], aft: [0.5, 0.18], port: [0.18, 0.5], star: [0.82, 0.5] } as const;

export interface DamageUniforms {
  uWear: { value: THREE.Vector4 };
  uMarks: { value: THREE.Vector4[] };
  uHoles: { value: THREE.Vector4[] };
}

/**
 * Adds hull damage to a lit material: soot and dullness that grow with each side's wear, scorch marks where hits landed
 * (a fresh one glows hot at its rim), all over the picture's own colors.
 */
/** Smooth value noise, 0 to 1 (no square blocks when seen up close). */
const VALUE_NOISE = `
float dHash(vec2 p) { return fract(sin(dot(p, vec2(39.3468, 11.135))) * 24634.6345); }
float dValue(vec2 q) {
  vec2 i = floor(q);
  vec2 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dHash(i), dHash(i + vec2(1.0, 0.0)), f.x), mix(dHash(i + vec2(0.0, 1.0)), dHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

export function addDamage(material: THREE.MeshPhysicalMaterial, uniforms: DamageUniforms): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uWear'] = uniforms.uWear;
    shader.uniforms['uMarks'] = uniforms.uMarks;
    shader.uniforms['uHoles'] = uniforms.uHoles;
    shader.fragmentShader = `uniform vec4 uWear;\nuniform vec4 uMarks[${MAX_MARKS}];\nuniform vec4 uHoles[${MAX_HOLES}];\n${VALUE_NOISE}` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 dUv = vMapUv;
        vec2 dC = dUv - 0.5;
        float dA = atan(dC.x, dC.y);
        vec4 dW = vec4(max(0.0, cos(dA)), max(0.0, -cos(dA)), max(0.0, -sin(dA)), max(0.0, sin(dA)));
        dW *= dW;
        dW /= max(1e-4, dW.x + dW.y + dW.z + dW.w);
        float dWear = dot(dW, uWear);
        vec2 dCell = floor(dUv * 48.0);
        float dNoise = fract(sin(dot(dCell, vec2(12.9898, 78.233))) * 43758.5453);
        float dFine = fract(sin(dot(floor(dUv * 160.0), vec2(93.989, 67.345))) * 24634.6345);
        // smooth value noise (two octaves) so the soot has soft blotches rather than squares
        float dNoise2 = 0.0;
        for (int o = 0; o < 2; o++) {
          vec2 q = dUv * (o == 0 ? 9.0 : 23.0);
          vec2 qi = floor(q);
          vec2 qf = q - qi;
          qf = qf * qf * (3.0 - 2.0 * qf);
          float a = fract(sin(dot(qi, vec2(39.3468, 11.135))) * 24634.6345);
          float b = fract(sin(dot(qi + vec2(1.0, 0.0), vec2(39.3468, 11.135))) * 24634.6345);
          float c = fract(sin(dot(qi + vec2(0.0, 1.0), vec2(39.3468, 11.135))) * 24634.6345);
          float e = fract(sin(dot(qi + vec2(1.0, 1.0), vec2(39.3468, 11.135))) * 24634.6345);
          dNoise2 += mix(mix(a, b, qf.x), mix(c, e, qf.x), qf.y) * (o == 0 ? 0.65 : 0.35);
        }
        // fine ragged edges for marks and holes
        float dRag = dValue(dUv * 70.0) * 0.6 + dValue(dUv * 150.0) * 0.4;
        float dSoot = clamp(dWear * (0.55 + 0.6 * dNoise2), 0.0, 1.0);
        float dBurn = 0.0;
        float dHot = 0.0;
        for (int i = 0; i < ${MAX_MARKS}; i++) {
          vec4 m = uMarks[i];
          if (m.z <= 0.0) continue;
          vec2 dv = dUv - m.xy;
          float d = length(dv) / m.z * (0.75 + 0.2 * dNoise2 + 0.25 * dRag + 0.12 * sin(atan(dv.y, dv.x) * 5.0 + m.x * 40.0));
          dBurn = max(dBurn, 1.0 - smoothstep(0.25, 1.0, d));
          // a glowing rim round the burnt core and a few embers inside it, cooling with the mark
          float dRim = smoothstep(0.36, 0.46, d) * (1.0 - smoothstep(0.5, 0.62, d));
          float dEmber = (1.0 - smoothstep(0.38, 0.45, d)) * smoothstep(0.55, 0.8, dNoise2);
          dHot = max(dHot, (dRim * (0.6 + 0.4 * dNoise) + dEmber) * m.w * m.w);
        }
        // holes where components were knocked out: a black pit with a ragged edge of torn metal, glowing when fresh and
        // keeping a dull red rim (x, y: place; z: size; w: glow)
        float dPit = 0.0;
        float dTorn = 0.0;
        for (int i = 0; i < ${MAX_HOLES}; i++) {
          vec4 h = uHoles[i];
          if (h.z <= 0.0) continue;
          vec2 dv = dUv - h.xy;
          float ha = atan(dv.y, dv.x);
          float d = length(dv) / h.z * (0.8 + 0.08 * dNoise2 + 0.2 * dRag + 0.06 * sin(ha * 3.0 + h.x * 31.0) + 0.04 * sin(ha * 7.0 + h.y * 17.0));
          float pit = 1.0 - smoothstep(0.6, 0.66, d);
          float rim = smoothstep(0.55, 0.64, d) * (1.0 - smoothstep(0.68, 0.85, d));
          dPit = max(dPit, pit);
          dTorn = max(dTorn, rim);
          dHot = max(dHot, rim * h.w * (0.7 + 0.3 * dNoise2) + pit * h.w * h.w * 0.7 * smoothstep(0.5, 0.75, dNoise2));
        }
        // the hull is lit past white, so dim everything it reflects (diffuse, metal, clear coat), not only its color
        float dDim = (1.0 - 0.8 * dSoot) * (1.0 - 0.95 * dBurn) * (1.0 - 0.985 * dPit) * (1.0 - 0.45 * dTorn);
        diffuseColor.rgb *= dDim;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColorBlended *= dDim;
        #ifdef USE_CLEARCOAT
          material.clearcoat *= dDim;
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = min(1.0, roughnessFactor + 0.45 * dSoot + 0.35 * dBurn);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1.0 - 0.6 * dBurn;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.32, 0.05) * dHot * 1.8;`);
  };
  // the patched shader differs from a plain physical one
  material.customProgramCacheKey = () => 'hull-damage';
}

/** Where on the picture (u, v; v up) a hull hit leaves its mark: spread over its side, pulled in until it sits on the hull. */
export function markSpot(hull: string, hit: HullHit, geometries: ShipGeometries): [number, number] {
  const [cu, cv] = QUAD_UV[hit.quad];
  const a = hit.n * 2.399963;
  const r = 0.06 + ((hit.n * 0.381966) % 1) * 0.16;
  let u = cu + Math.cos(a) * r;
  let v = cv + Math.sin(a) * r;
  for (let step = 0; step < 6 && geometries.insetAt(hull, u, v) < 0.12; step++) {
    u += (0.5 - u) * 0.3;
    v += (0.5 - v) * 0.3;
  }
  return [u, v];
}

/** Ticks a fresh hole takes to cool to its lasting dull rim. */
export const HOLE_COOL = 180;

/** How brightly a hole's edge glows `age` ticks after it was made. */
export function holeGlow(age: number): number {
  return Math.max(0.12, 1 - age / HOLE_COOL);
}

/**
 * Where on the picture (u, v; v up) knocked-out components leave their hole: a weapon at its hard point (angle from the nose,
 * distance in hundredths of a world unit, before VISUAL_SCALE), pulled in until it sits on the hull; other parts in the middle
 * of the hit's scorch mark.
 */
export function holeSpot(hull: string, loss: ComponentLoss, geometries: ShipGeometries, span: number, hardPoint?: number[]): [number, number] {
  if (hardPoint === undefined) return markSpot(hull, loss.hit, geometries);
  const a = (hardPoint[0]! * Math.PI) / 180;
  const d = (hardPoint[1]! / 100) * VISUAL_SCALE;
  let u = 0.5 + (Math.sin(a) * d) / span;
  let v = 0.5 + (Math.cos(a) * d) / span;
  for (let step = 0; step < 6 && geometries.insetAt(hull, u, v) < 0.15; step++) {
    u += (0.5 - u) * 0.3;
    v += (0.5 - v) * 0.3;
  }
  return [u, v];
}

export function makeDamageUniforms(): DamageUniforms {
  return {
    uWear: { value: new THREE.Vector4() },
    uMarks: { value: Array.from({ length: MAX_MARKS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uHoles: { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector4(0, 0, 0, 0)) },
  };
}

/** Put a hull's wear, scorch marks and holes into its damage uniforms (see addDamage). */
export function fillDamage(
  uniforms: DamageUniforms, damage: HullDamage, hull: string, geometries: ShipGeometries, holeAt: (loss: ComponentLoss) => [number, number],
): void {
  const holes = uniforms.uHoles.value;
  for (let k = 0; k < MAX_HOLES; k++) {
    const h = damage.holes[k];
    if (h === undefined) {
      holes[k]!.set(0, 0, 0, 0);
      continue;
    }
    const [u, v] = holeAt(h.loss);
    const size = h.loss.weapon === null ? 0.035 + 0.02 * Math.sqrt(h.loss.slots.length) : 0.05;
    holes[k]!.set(u, v, size, holeGlow(h.age));
  }
  uniforms.uWear.value.set(...damage.wear);
  const marks = uniforms.uMarks.value;
  for (let k = 0; k < MAX_MARKS; k++) {
    const m = damage.marks[k];
    if (m === undefined) {
      marks[k]!.set(0, 0, 0, 0);
      continue;
    }
    const [u, v] = markSpot(hull, m.hit, geometries);
    const size = (m.hit.layer === 'hull' ? 0.07 : 0.045) * (0.7 + Math.min(1.3, m.hit.amount / 600));
    marks[k]!.set(u, v, size, m.hot);
  }
}

export class ShipVisual {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private readonly top: THREE.MeshPhysicalMaterial;
  private readonly bottom: THREE.MeshPhysicalMaterial;
  private readonly side: THREE.MeshStandardMaterial;
  /** World size of the ship's sprite side. */
  readonly span: number;
  private spriteEmpire = -1;
  private readonly damage = makeDamageUniforms();

  constructor(
    readonly hull: string, size: keyof typeof HULL_RADIUS, geometries: ShipGeometries, private readonly textures: SpriteTextures, readonly index: number,
  ) {
    this.span = HULL_RADIUS[size] * 2 * VISUAL_SCALE;
    // a lit, slightly metallic hull: the sprite gives the colors, its normal map the bumps (rivets, pods) that catch the light.
    // alphaTest drops the see-through pixels inside the outline (gaps between nacelles)
    // a polished, lacquered metal: metallic and smooth, under a clear glossy coat that gives mirror-like reflections while the
    // sprite's colors stay visible (pure chrome would reflect black space and lose them)
    this.top = new THREE.MeshPhysicalMaterial({
      alphaTest: 0.5, ...finish(DEFAULT_SHINE), normalMap: textures.normal(hull), normalScale: new THREE.Vector2(1.2, 1.2),
    });
    addDamage(this.top, this.damage);
    this.side = new THREE.MeshStandardMaterial({ color: 0x1a1d24, metalness: 0.5, roughness: 0.6 });
    // the belly: the same rounded shape mirrored, a little darker
    this.bottom = new THREE.MeshPhysicalMaterial({
      alphaTest: 0.5, ...finish(DEFAULT_SHINE), color: 0xa0a0a0, normalMap: this.top.normalMap, normalScale: new THREE.Vector2(1.2, -1.2),
    });
    addDamage(this.bottom, this.damage);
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

  /**
   * Show the hull's wear, scorch marks and holes (see BattleSource.hullDamage). `holeAt` places a hole on the picture
   * (see holeSpot).
   */
  setDamage(damage: HullDamage, geometries: ShipGeometries, holeAt: (loss: ComponentLoss) => [number, number]): void {
    fillDamage(this.damage, damage, this.hull, geometries, holeAt);
  }

  private warp = 0;
  private readonly warpColor = new THREE.Color(0.55, 0.75, 1);

  /** Draw the ship stretched along its heading and glowing blue-white (the warp-in, see intro.ts); 1 and 0 for normal. */
  setWarp(stretch: number, glow: number): void {
    const key = stretch * 1000 + glow;
    if (key === this.warp) return;
    this.warp = key;
    this.mesh.scale.set(this.span / (1 + (stretch - 1) * 0.06), this.span, this.span * stretch);
    for (const m of [this.top, this.bottom]) m.emissive.copy(this.warpColor).multiplyScalar(glow);
  }

  setShine(shine: number): void {
    const f = finish(shine);
    for (const m of [this.top, this.bottom]) Object.assign(m, f);
    this.bottom.roughness = Math.min(1, f.roughness + 0.1);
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
