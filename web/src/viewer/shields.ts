// Shield bubbles: a faint shell around every ship that has shields. Each side (fore, aft, port, star) is as bright as that
// quadrant's shield is full, so a drained side shows as a gap. A hit on a shield lights the spot it struck and sends a ripple
// over the bubble; when a quadrant's shield runs out, that side flares and fades. Like the other effects it depends only on
// the tick shown.
import * as THREE from 'three';
import { COCKPIT_LAYER } from './cockpit';
import type { ShipMotion } from './motion';
import type { BattleSource, Quad } from './source';
import { QUADS } from './source';

const MAX_HITS = 6;
/** Ticks a hit ripple lasts, and a collapse flare. */
const HIT_LIFE = 30;
const COLLAPSE_LIFE = 40;
/** Shield color: cool blue-cyan, the same for every empire, so it reads as "shield". */
const SHIELD_COLOR = new THREE.Color('#5fd4ff');
/** Direction of each quadrant in the ship's own frame (the nose is -z, the right side +x). */
const QUAD_DIR: Record<Quad, THREE.Vector3> = {
  fore: new THREE.Vector3(0, 0, -1), aft: new THREE.Vector3(0, 0, 1), port: new THREE.Vector3(-1, 0, 0), star: new THREE.Vector3(1, 0, 0),
};

const VERTEX = `
varying vec3 vLocal;
varying vec3 vNormalView;
varying vec3 vViewPosition;
void main() {
  vLocal = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPosition = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = `
uniform vec3 uColor;
uniform vec4 uStrength;   // fore, aft, port, star: 0 to 1
uniform vec4 uCollapse;   // per quadrant: 0 to 1 while a collapse flare runs, else -1
uniform vec3 uHitDir[${MAX_HITS}];
uniform float uHitAge[${MAX_HITS}];   // 0 to 1, or more when unused
uniform float uHitPower[${MAX_HITS}];
uniform float uIdle;      // how bright an untouched full shield is
varying vec3 vLocal;
varying vec3 vNormalView;
varying vec3 vViewPosition;
void main() {
  vec3 d = normalize(vLocal);
  // how much each quadrant owns this point of the bubble
  float a = atan(d.x, -d.z);
  vec4 w = vec4(max(0.0, cos(a)), max(0.0, -cos(a)), max(0.0, -sin(a)), max(0.0, sin(a)));
  w = w * w;
  w /= max(1e-4, w.x + w.y + w.z + w.w);
  float strength = dot(w, uStrength);
  float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewPosition))), 2.2);
  float glow = fresnel * uIdle * strength;
  for (int i = 0; i < ${MAX_HITS}; i++) {
    float age = uHitAge[i];
    if (age >= 1.0) continue;
    float dist = acos(clamp(dot(d, uHitDir[i]), -1.0, 1.0));
    float fade = 1.0 - age;
    float spot = exp(-dist * dist * 10.0) * fade * fade;
    float ring = exp(-pow((dist - age * 1.8) * 7.0, 2.0)) * fade;
    glow += (spot * 1.4 + ring * 0.7) * uHitPower[i] * (0.4 + 0.6 * fresnel + 0.4);
  }
  vec4 c = uCollapse;
  vec4 flare = vec4(c.x >= 0.0 ? 1.0 - c.x : 0.0, c.y >= 0.0 ? 1.0 - c.y : 0.0, c.z >= 0.0 ? 1.0 - c.z : 0.0, c.w >= 0.0 ? 1.0 - c.w : 0.0);
  // a collapsing side flares and breaks up into flickering bands
  float bands = 0.55 + 0.45 * sin(d.y * 40.0 + a * 12.0);
  glow += dot(w, flare * flare) * (0.6 + 1.2 * fresnel) * bands * 1.6;
  if (glow < 0.004) discard;
  gl_FragColor = vec4(uColor * glow, min(1.0, glow));
}`;

interface Bubble {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

export class ShieldBubbles {
  enabled = true;
  /** The ship we sit in (cockpit view): its bubble is drawn by the canopy camera, from the inside. */
  cockpit: number | null = null;
  /** How big ships are drawn, on top of their usual size (smaller in the cockpit view). */
  scale = 1;
  private readonly bubbles = new Map<number, Bubble>();
  private readonly geometry = new THREE.SphereGeometry(1, 40, 20);
  private readonly hitDirs: THREE.Vector3[] = Array.from({ length: MAX_HITS }, () => new THREE.Vector3());

  constructor(
    private readonly scene: THREE.Scene,
    private readonly source: BattleSource,
    private readonly motion: ShipMotion,
  ) {}

  private bubble(ship: number): Bubble {
    let b = this.bubbles.get(ship);
    if (b === undefined) {
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: SHIELD_COLOR.clone() }, uStrength: { value: new THREE.Vector4() }, uCollapse: { value: new THREE.Vector4(-1, -1, -1, -1) },
          uHitDir: { value: this.hitDirs.map((v) => v.clone()) }, uHitAge: { value: new Array(MAX_HITS).fill(2) },
          uHitPower: { value: new Array(MAX_HITS).fill(0) }, uIdle: { value: 0.22 },
        },
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      b = { mesh, material };
      this.bubbles.set(ship, b);
    }
    return b;
  }

  update(tick: number, facingOf: (ship: number) => number | null): void {
    const now = Math.floor(tick);
    // recent shield hits and collapses, grouped by ship
    const hits = new Map<number, { quad: Quad; t: number; amount: number; n: number }[]>();
    let n = 0;
    for (const e of this.source.events(now - HIT_LIFE, now)) {
      if (e.k !== 'hit' || e['layer'] !== 'shield') continue;
      const ship = e['ship'] as number;
      const list = hits.get(ship) ?? [];
      list.push({ quad: e['quad'] as Quad, t: e.t, amount: e['amount'] as number, n: n++ });
      hits.set(ship, list);
    }
    const seen = new Set<number>();
    const ships = this.source.recording.ships.length;
    for (let i = 0; i < ships; i++) {
      if (!this.enabled) break;
      const pose = this.source.shipPose(i, tick);
      const strength = this.source.shieldStrength(i, tick);
      const collapsing = this.source.collapses.filter((c) => c.ship === i && tick >= c.t && tick < c.t + COLLAPSE_LIFE);
      if (pose === null || !pose.present || strength === null) continue;
      const recent = hits.get(i) ?? [];
      if (strength.every((s) => s === 0) && recent.length === 0 && collapsing.length === 0) continue;
      const b = this.bubble(i);
      seen.add(i);
      b.mesh.visible = true;
      const own = i === this.cockpit;
      b.mesh.layers.set(own ? COCKPIT_LAYER : 0);
      b.material.side = own ? THREE.DoubleSide : THREE.FrontSide;
      // from inside, our own bubble surrounds the view: much fainter, so a hit is a flicker over the canopy
      (b.material.uniforms['uColor']!.value as THREE.Color).copy(SHIELD_COLOR).multiplyScalar(own ? 0.22 : 1);
      const span = this.motion.span(i) * this.scale;
      // a flattened shell a bit bigger than the hull
      b.mesh.scale.set(span * 0.66, span * 0.32, span * 0.66);
      b.mesh.position.set(pose.x, this.motion.height(i, tick) + this.motion.span(i) * 0.04, -pose.y);
      b.mesh.rotation.y = -((facingOf(i) ?? pose.facing) * Math.PI) / 180;
      const u = b.material.uniforms;
      (u['uStrength']!.value as THREE.Vector4).set(...strength);
      const collapse = u['uCollapse']!.value as THREE.Vector4;
      collapse.set(-1, -1, -1, -1);
      for (const c of collapsing) collapse.setComponent(QUADS.indexOf(c.quad), (tick - c.t) / COLLAPSE_LIFE);
      const dirs = u['uHitDir']!.value as THREE.Vector3[];
      const ages = u['uHitAge']!.value as number[];
      const powers = u['uHitPower']!.value as number[];
      const latest = recent.slice(-MAX_HITS);
      for (let k = 0; k < MAX_HITS; k++) {
        const h = latest[k];
        if (h === undefined || tick < h.t) {
          ages[k] = 2;
          continue;
        }
        // spread the hits a little over their side so several do not land on one spot
        const spread = ((h.n * 0.618) % 1) - 0.5;
        const dir = QUAD_DIR[h.quad];
        dirs[k]!.set(dir.x + (dir.z !== 0 ? spread * 0.9 : 0), (spread * 0.6) % 0.4, dir.z + (dir.x !== 0 ? spread * 0.9 : 0)).normalize();
        ages[k] = (tick - h.t) / HIT_LIFE;
        powers[k] = Math.min(1.6, 0.5 + h.amount / 600);
      }
    }
    for (const [i, b] of this.bubbles) if (!seen.has(i)) b.mesh.visible = false;
  }

  dispose(): void {
    for (const b of this.bubbles.values()) {
      this.scene.remove(b.mesh);
      b.material.dispose();
    }
    this.bubbles.clear();
    this.geometry.dispose();
  }
}
