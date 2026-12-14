// A pool of round soft particles drawn as points. Every particle's position is worked out from its birth tick, so scrubbing
// and pausing look right (nothing depends on frames).
import * as THREE from 'three';

interface Particle {
  birth: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size0: number;
  size1: number;
  r: number;
  g: number;
  b: number;
  r1: number;
  g1: number;
  b1: number;
  alpha: number;
}

export interface ParticleSpec {
  /** Tick the particle is born in. */
  tick: number;
  life: number;
  position: [number, number, number];
  /** World units per tick. */
  velocity: [number, number, number];
  size: [number, number];
  color: string;
  /** Color at the end of its life (default: the same). */
  color1?: string;
  alpha: number;
}

const VERTEX = `
attribute float size;
attribute float alpha;
attribute vec3 tint;
uniform float uScale;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vAlpha = alpha;
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, size * uScale / -mv.z);
}`;

const FRAGMENT = `
varying float vAlpha;
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
  float a = vAlpha * smoothstep(1.0, 0.15, d);
  if (a < 0.003) discard;
  gl_FragColor = vec4(vTint, a);
}`;

export class ParticleSystem {
  readonly points: THREE.Points;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly tints: Float32Array;
  private list: Particle[] = [];
  private readonly color = new THREE.Color();

  /** @param fadeIn share of its life over which a particle fades in (smoke should not start dark on top of a flash) */
  constructor(private readonly capacity: number, additive: boolean, private readonly fadeIn = 0) {
    this.positions = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);
    this.tints = new Float32Array(capacity * 3);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('tint', new THREE.BufferAttribute(this.tints, 3));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Pixels per world unit at distance 1 (depends on the size of the canvas and the field of view). */
  setScale(pixelsPerUnitAtOne: number): void {
    this.material.uniforms['uScale']!.value = pixelsPerUnitAtOne;
  }

  add(spec: ParticleSpec): void {
    if (this.list.length >= this.capacity) this.list.shift();
    this.color.set(spec.color);
    const [r, g, b] = [this.color.r, this.color.g, this.color.b];
    if (spec.color1 !== undefined) this.color.set(spec.color1);
    this.list.push({
      birth: spec.tick, life: spec.life, x: spec.position[0], y: spec.position[1], z: spec.position[2], vx: spec.velocity[0], vy: spec.velocity[1],
      vz: spec.velocity[2], size0: spec.size[0], size1: spec.size[1], r, g, b, r1: this.color.r, g1: this.color.g, b1: this.color.b, alpha: spec.alpha,
    });
  }

  clear(): void {
    this.list = [];
    this.geometry.setDrawRange(0, 0);
  }

  get count(): number {
    return this.list.length;
  }

  /** Place every live particle for the time `tick`. */
  update(tick: number): void {
    const live: Particle[] = [];
    let n = 0;
    for (const p of this.list) {
      const age = tick - p.birth;
      if (age >= p.life) continue;
      live.push(p);
      if (age < 0) continue; // not born yet (after stepping back)
      const k = age / p.life;
      this.positions[n * 3] = p.x + p.vx * age;
      this.positions[n * 3 + 1] = p.y + p.vy * age;
      this.positions[n * 3 + 2] = p.z + p.vz * age;
      this.sizes[n] = p.size0 + (p.size1 - p.size0) * k;
      this.alphas[n] = p.alpha * (1 - k) * (1 - k * 0.3) * (this.fadeIn > 0 ? Math.min(1, k / this.fadeIn) : 1);
      this.tints[n * 3] = p.r + (p.r1 - p.r) * k;
      this.tints[n * 3 + 1] = p.g + (p.g1 - p.g) * k;
      this.tints[n * 3 + 2] = p.b + (p.b1 - p.b) * k;
      n++;
    }
    this.list = live;
    this.geometry.setDrawRange(0, n);
    for (const name of ['position', 'size', 'alpha', 'tint']) (this.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A small deterministic random number generator for visual effects (the same battle always sparks the same way). */
export function visualRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
