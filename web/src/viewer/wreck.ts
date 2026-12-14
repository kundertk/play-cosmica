// Destroyed ships break into 2 to 6 pieces that drift apart, tumble and burn away. Everything follows from the ticks since
// the ship was destroyed and a seed per ship, so scrubbing and stepping back look right and a battle always breaks the same way.
import * as THREE from 'three';
import type { ComponentLoss, BattleSource } from './source';
import type { ShipMotion } from './motion';
import type { SpriteTextures } from './assets';
import { visualRandom } from './particles';
import {
  DEFAULT_SHINE, HULL_RADIUS, VISUAL_SCALE, addDamage, fillDamage, finish, makeDamageUniforms, type DamageUniforms, type ShipGeometries,
} from './shipVisual';

export const MAX_PIECES = 6;
/** Seconds a wreck lasts (it burns away over all of it, slowly at first) and how long its cracks glow. */
const LIFE = 10;
const CRACK_GLOW = 1.2;

interface PieceUniforms {
  /** index of this piece, number of pieces, crack glow (0 to 1), how far it has burnt away (0, then up past 1) */
  uPiece: { value: THREE.Vector4 };
  /** The piece centres on the picture (u, v): every point belongs to the nearest, after a jagged shift. */
  uSeeds: { value: THREE.Vector2[] };
  /** A different jagged shift for each ship. */
  uPieceOff: { value: THREE.Vector2 };
}

const PIECE_NOISE = `
float pHash(vec2 p) { return fract(sin(dot(p, vec2(27.619, 57.583))) * 43758.5453); }
float pValue(vec2 q) {
  vec2 i = floor(q);
  vec2 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * Cut a hull material down to one piece of a broken ship: keep only the points nearest this piece's centre (with a jagged
 * shift so the cracks are ragged), glow along the fresh cracks, darken the inside (seen through the open edges) and burn
 * away from noise at the end. Works on top of addDamage. The point on the picture comes from the hull's own coordinates.
 */
function addPiece(material: THREE.Material, uniforms: PieceUniforms): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms['uPiece'] = uniforms.uPiece;
    shader.uniforms['uSeeds'] = uniforms.uSeeds;
    shader.uniforms['uPieceOff'] = uniforms.uPieceOff;
    shader.vertexShader = 'varying vec2 vPieceUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vPieceUv = vec2(position.x + 0.5, 0.5 - position.z);`);
    shader.fragmentShader = `uniform vec4 uPiece;\nuniform vec2 uSeeds[${MAX_PIECES}];\nuniform vec2 uPieceOff;\nvarying vec2 vPieceUv;\n${PIECE_NOISE}`
      + shader.fragmentShader
        .replace('#include <map_fragment>', `
        vec2 pUv = vPieceUv;
        vec2 pq = pUv
          + (vec2(pValue(pUv * 6.0 + uPieceOff), pValue(pUv * 6.0 + uPieceOff + 13.1)) - 0.5) * 0.14
          + (vec2(pValue(pUv * 24.0 + uPieceOff), pValue(pUv * 24.0 + uPieceOff + 7.7)) - 0.5) * 0.04;
        int pMe = int(uPiece.x + 0.5);
        int pCount = int(uPiece.y + 0.5);
        float pOwn = 1e9;
        float pOther = 1e9;
        for (int i = 0; i < ${MAX_PIECES}; i++) {
          if (i >= pCount) break;
          float d = distance(pq, uSeeds[i]);
          if (i == pMe) pOwn = d;
          else pOther = min(pOther, d);
        }
        float pEdge = pOther - pOwn;
        if (pEdge < 0.0) discard;
        float pBurn = pValue(pUv * 9.0 + uPieceOff) * 0.65 + pValue(pUv * 31.0 + uPieceOff) * 0.35;
        if (pBurn < uPiece.w) discard;
        float pGlow = (1.0 - smoothstep(0.0, 0.03, pEdge)) * uPiece.z
          + (1.0 - smoothstep(0.0, 0.07, pBurn - uPiece.w)) * step(0.001, uPiece.w);
        #include <map_fragment>
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.05;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.34, 0.06) * pGlow * 2.2;`);
  };
  material.customProgramCacheKey = () => `${key}-piece`;
}

interface Piece {
  group: THREE.Group;
  uniforms: PieceUniforms;
  /** Where its centre was when the ship broke (world x, height, world z) and how it moves, per tick. */
  start: THREE.Vector3;
  velocity: THREE.Vector3;
  axis: THREE.Vector3;
  /** Radians per tick. */
  spin: number;
}

interface Wreck {
  ship: number;
  t: number;
  pieces: Piece[];
  materials: THREE.Material[];
  damage: DamageUniforms;
  base: THREE.Quaternion;
}

export interface WreckLook {
  texture: THREE.Texture;
  sideColor: string;
}

export class Wrecks {
  private readonly deaths: { ship: number; t: number }[] = [];
  private readonly live = new Map<number, Wreck>();
  private readonly ticksPerSecond: number;
  private shine = DEFAULT_SHINE;
  /** How big ships are drawn, on top of their usual size (smaller in the cockpit view). */
  scale = 1;
  private readonly tumble = new THREE.Quaternion();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly source: BattleSource,
    private readonly geometries: ShipGeometries,
    private readonly textures: SpriteTextures,
    private readonly motion: ShipMotion,
    /** The sprite and side color a ship had when it was destroyed. */
    private readonly lookOf: (ship: number, tick: number) => WreckLook,
    private readonly holeAt: (ship: number, loss: ComponentLoss) => [number, number],
  ) {
    this.ticksPerSecond = 1 / source.recording.tickSeconds;
    for (const e of source.recording.events) {
      if (e.k !== 'destroyed') continue;
      const ship = e['ship'] as number;
      if (source.recording.ships[ship]?.drone === true) continue; // drones just burst
      this.deaths.push({ ship, t: e.t });
    }
  }

  setShine(shine: number): void {
    this.shine = shine;
    for (const w of this.live.values()) for (const m of w.materials) if (m instanceof THREE.MeshPhysicalMaterial) Object.assign(m, finish(shine));
  }

  update(tick: number): void {
    const life = LIFE * this.ticksPerSecond;
    for (const d of this.deaths) {
      const age = tick - d.t;
      const existing = this.live.get(d.ship);
      if (age <= 0 || age >= life) {
        if (existing !== undefined) this.remove(existing);
        continue;
      }
      const wreck = existing ?? this.build(d.ship, d.t);
      if (wreck !== null) this.place(wreck, tick, age);
    }
  }

  private build(ship: number, t: number): Wreck | null {
    const info = this.source.recording.ships[ship]!;
    const pose = this.source.reader.shipAt(ship, t) ?? this.source.reader.shipAt(ship, t - 1);
    if (pose === null) return null;
    const before = this.source.reader.shipAt(ship, t - 10) ?? pose;
    const span = HULL_RADIUS[info.size] * 2 * VISUAL_SCALE;
    const random = visualRandom(ship * 7451 + t * 13);
    const hull = info.hull;

    // pieces: 2 to 6 centres on the hull, spread out (the best of a few random tries each), and each piece's middle
    const cells: [number, number][] = [];
    for (let gy = 0; gy < 32; gy++) {
      for (let gx = 0; gx < 32; gx++) {
        const u = (gx + 0.5) / 32;
        const v = (gy + 0.5) / 32;
        if (this.geometries.insetAt(hull, u, v) > 0.05) cells.push([u, v]);
      }
    }
    if (cells.length === 0) return null;
    const count = 2 + Math.floor(random() * 5);
    const seeds: [number, number][] = [];
    while (seeds.length < count) {
      let best = cells[Math.floor(random() * cells.length)]!;
      let bestGap = -1;
      for (let k = 0; k < 6; k++) {
        const c = cells[Math.floor(random() * cells.length)]!;
        const gap = seeds.length === 0 ? 1 : Math.min(...seeds.map((s) => Math.hypot(s[0] - c[0], s[1] - c[1])));
        if (gap > bestGap) [best, bestGap] = [c, gap];
      }
      seeds.push(best);
    }
    const sums: [number, number, number][] = seeds.map(() => [0, 0, 0]);
    for (const [u, v] of cells) {
      let nearest = 0;
      for (let k = 1; k < count; k++) {
        if (Math.hypot(seeds[k]![0] - u, seeds[k]![1] - v) < Math.hypot(seeds[nearest]![0] - u, seeds[nearest]![1] - v)) nearest = k;
      }
      const s = sums[nearest]!;
      s[0] += u;
      s[1] += v;
      s[2] += 1;
    }

    const look = this.lookOf(ship, t);
    const damage = makeDamageUniforms();
    const offset = new THREE.Vector2(random() * 100, random() * 100);
    const seedVectors = Array.from({ length: MAX_PIECES }, (_, k) => new THREE.Vector2(...(seeds[k] ?? [9, 9])));
    const f = (pose.facing * Math.PI) / 180;
    const [fx, fy, rx, ry] = [Math.sin(f), Math.cos(f), Math.cos(f), -Math.sin(f)];
    const h = this.motion.height(ship, t);
    const shipVelocity = new THREE.Vector3((pose.x - before.x) / 10, 0, -(pose.y - before.y) / 10);
    const base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f);
    const perTick = 1 / this.ticksPerSecond;
    const materials: THREE.Material[] = [];
    const pieces: Piece[] = [];
    for (let k = 0; k < count; k++) {
      const [su, sv, n] = sums[k]!;
      if (n === 0) continue;
      const [cu, cv] = [su / n, sv / n];
      const uniforms: PieceUniforms = {
        uPiece: { value: new THREE.Vector4(k, count, 1, 0) },
        uSeeds: { value: seedVectors },
        uPieceOff: { value: offset },
      };
      const top = new THREE.MeshPhysicalMaterial({
        alphaTest: 0.5, ...finish(this.shine), map: look.texture, normalMap: this.textures.normal(hull), normalScale: new THREE.Vector2(1.2, 1.2),
      });
      const belly = new THREE.MeshPhysicalMaterial({
        alphaTest: 0.5, ...finish(this.shine), color: 0xa0a0a0, map: look.texture, normalMap: top.normalMap, normalScale: new THREE.Vector2(1.2, -1.2),
      });
      addDamage(top, damage);
      addDamage(belly, damage);
      const side = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.sideColor).multiplyScalar(0.18), metalness: 0.5, roughness: 0.6 });
      for (const m of [top, belly, side]) addPiece(m, uniforms);
      materials.push(top, belly, side);

      // the hull, shifted so the piece turns about its own middle
      const mesh = new THREE.Mesh(this.geometries.top(hull), top);
      mesh.add(new THREE.Mesh(this.geometries.get(hull), side));
      const under = new THREE.Mesh(this.geometries.top(hull), belly);
      under.scale.set(1, -1, 1);
      mesh.add(under);
      mesh.scale.setScalar(span);
      mesh.position.set(-(cu - 0.5) * span, 0, (cv - 0.5) * span);
      const group = new THREE.Group();
      group.add(mesh);
      this.scene.add(group);

      // where it was and how it goes: on with the ship's own drift, out from the middle, a little up or down, slowly turning
      const a = (cu - 0.5) * span;
      const b = (cv - 0.5) * span;
      const [x, y] = [pose.x + rx * a + fx * b, pose.y + ry * a + fy * b];
      let out = new THREE.Vector3(x - pose.x, 0, -(y - pose.y));
      if (out.lengthSq() < 1e-6) out = new THREE.Vector3(random() - 0.5, 0, random() - 0.5);
      out.normalize().multiplyScalar(span * (0.22 + random() * 0.22) * perTick);
      out.y = (random() - 0.5) * span * 0.12 * perTick;
      const axis = new THREE.Vector3((random() - 0.5) * 1.2, 1, (random() - 0.5) * 1.2).normalize();
      const spin = ((15 + random() * 35) * Math.PI / 180) * perTick * (random() < 0.5 ? -1 : 1);
      pieces.push({ group, uniforms, start: new THREE.Vector3(x, h, -y), velocity: shipVelocity.clone().add(out), axis, spin });
    }
    const wreck: Wreck = { ship, t, pieces, materials, damage, base };
    this.live.set(ship, wreck);
    return wreck;
  }

  private place(wreck: Wreck, tick: number, age: number): void {
    const seconds = age / this.ticksPerSecond;
    const glow = Math.max(0, 1 - seconds / CRACK_GLOW);
    const burn = Math.pow(seconds / LIFE, 1.4) * 1.05;
    // the hull keeps cooling: fresh marks and holes fade as they would have
    fillDamage(wreck.damage, this.source.hullDamage(wreck.ship, Math.floor(tick)), this.source.recording.ships[wreck.ship]!.hull, this.geometries,
      (loss) => this.holeAt(wreck.ship, loss));
    for (const p of wreck.pieces) {
      p.uniforms.uPiece.value.z = glow;
      p.uniforms.uPiece.value.w = burn;
      p.group.position.copy(p.start).addScaledVector(p.velocity, age);
      p.group.scale.setScalar(this.scale);
      this.tumble.setFromAxisAngle(p.axis, p.spin * age);
      p.group.quaternion.copy(this.tumble).multiply(wreck.base);
    }
  }

  private remove(wreck: Wreck): void {
    for (const p of wreck.pieces) this.scene.remove(p.group);
    for (const m of wreck.materials) m.dispose();
    this.live.delete(wreck.ship);
  }

  dispose(): void {
    for (const w of [...this.live.values()]) this.remove(w);
  }
}
