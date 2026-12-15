// Everything that is drawn because something happened: laser lines, damage text, shield flashes, explosions, smoke, boarding
// links, missiles' trails. It is driven by the recording's events and by the tick shown, never by frames, so pausing and
// scrubbing look right.
import * as THREE from 'three';
import type { Rules, RecordedEvent, ShipPose } from '@cosmica/engine';
import { LAYER_COLORS } from './palette';
import { ParticleSystem, visualRandom } from './particles';
import type { ShipMotion } from './motion';
import { QUADS, type BattleSource, type ComponentLoss, type HullHit } from './source';
import { FX, HOLE_COOL, HULL_RADIUS, QUAD_UV, VISUAL_SCALE } from './shipVisual';

const rad = (deg: number): number => (deg * Math.PI) / 180;
/** Effects older than this many ticks are not drawn again after a jump in time. */
const REPLAY_WINDOW = 45;

/** HTML text drawn over the 3D view at positions of the battle. */
export class Labels {
  private readonly transient: { el: HTMLElement; x: number; y: number; base: number; t0: number; life: number; rise: number }[] = [];
  private readonly persistent = new Map<string, HTMLElement>();
  private seen = new Set<string>();
  private readonly v = new THREE.Vector3();

  constructor(private readonly layer: HTMLElement) {}

  /** Text that floats up and fades away. */
  float(x: number, y: number, text: string, color: string, t0: number, life: number, base = 0): void {
    const el = this.make(text, color, 'cos-float');
    this.transient.push({ el, x, y, base, t0, life, rise: 5 * FX });
  }

  clearTransient(): void {
    for (const t of this.transient) t.el.remove();
    this.transient.length = 0;
  }

  /** Mark the start of a frame for the labels that stay (they are listed with `put` each frame). */
  begin(): void {
    this.seen = new Set();
  }

  put(key: string, x: number, y: number, text: string, color: string, camera: THREE.Camera, width: number, height: number, lift = 2): void {
    let el = this.persistent.get(key);
    if (el === undefined) {
      el = this.make(text, color, 'cos-tag');
      this.persistent.set(key, el);
    }
    if (el.textContent !== text) el.textContent = text;
    el.style.color = color;
    this.place(el, x, 0, y, camera, width, height, lift);
    this.seen.add(key);
  }

  end(): void {
    for (const [key, el] of this.persistent) {
      if (!this.seen.has(key)) {
        el.remove();
        this.persistent.delete(key);
      }
    }
  }

  update(tick: number, camera: THREE.Camera, width: number, height: number): void {
    for (let i = this.transient.length - 1; i >= 0; i--) {
      const t = this.transient[i]!;
      const age = tick - t.t0;
      if (age >= t.life || age < 0) {
        t.el.remove();
        this.transient.splice(i, 1);
        continue;
      }
      const k = age / t.life;
      t.el.style.opacity = String(1 - k * k);
      this.place(t.el, t.x, t.base, t.y, camera, width, height, 1.5 + t.rise * k);
    }
  }

  private place(el: HTMLElement, x: number, y: number, battleY: number, camera: THREE.Camera, width: number, height: number, lift: number): void {
    this.v.set(x, y + lift, -battleY).project(camera);
    const visible = this.v.z > -1 && this.v.z < 1 && Math.abs(this.v.x) < 1.2 && Math.abs(this.v.y) < 1.2;
    el.style.display = visible ? 'block' : 'none';
    el.style.transform = `translate(-50%, -100%) translate(${((this.v.x + 1) / 2) * width}px, ${((1 - this.v.y) / 2) * height}px)`;
  }

  private make(text: string, color: string, className: string): HTMLElement {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    el.style.color = color;
    this.layer.appendChild(el);
    return el;
  }

  dispose(): void {
    this.clearTransient();
    for (const el of this.persistent.values()) el.remove();
    this.persistent.clear();
  }
}

interface TimedMesh {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  t0: number;
  life: number;
  opacity: number;
  /** Called every frame with 0..1 progress, to grow or move the mesh. */
  animate?: (k: number) => void;
}

const FLAT_PLANE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** Lay a flat 1 by 1 strip (FLAT_PLANE) between two points of the battle, each at its own height, `width` wide. */
export function placeStrip(mesh: THREE.Object3D, x1: number, y1: number, h1: number, x2: number, y2: number, h2: number, width: number): void {
  const dx = x2 - x1;
  const dz = -(y2 - y1);
  const flat = Math.hypot(dx, dz);
  mesh.position.set((x1 + x2) / 2, (h1 + h2) / 2, -(y1 + y2) / 2);
  mesh.rotation.order = 'YZX';
  mesh.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(h2 - h1, flat));
  mesh.scale.set(Math.hypot(flat, h2 - h1), 1, width);
}
const QUADRANT_CENTER = { fore: 90, aft: 270, star: 0, port: 180 } as const; // degrees in the plane of the ring, nose = 90

export interface EffectsOptions {
  smoke: boolean;
  /** Damage numbers over every hit (otherwise only over the selected ship). */
  numbers: boolean;
}

/** A short burst of light: it lights up the hulls around it (see FlashLights). */
interface Flash {
  t0: number;
  life: number;
  x: number;
  y: number;
  h: number;
  color: THREE.Color;
  /** Peak intensity (candela) and how far it reaches (world units). */
  intensity: number;
  range: number;
}

/**
 * A fixed number of point lights that are moved each frame to the brightest flashes of the moment. The number never changes,
 * because three.js rebuilds its shaders when the number of lights changes, which would stutter; unused lights are switched off.
 */
export const FLASH_LIGHTS = 8;

export class Effects {
  private readonly timed: TimedMesh[] = [];
  readonly spark = new ParticleSystem(7000, true);
  readonly smokeParticles = new ParticleSystem(5000, false, 0.25);
  /** Flames: additive, hot at the base and red at the tips. */
  readonly fire = new ParticleSystem(4000, true);
  /**
   * Where a hull hit's mark sits on a ship: u, v on its picture (v up) and the height of the hull there, as a share of the
   * ship's span (set by the scene, which knows the hull shapes).
   */
  /** Ships dropping out of warp before the battle (set by the scene, see intro.ts): a flash and a ring where each arrives. */
  arrivals: { ship: number; t: number; x: number; y: number; h: number }[] = [];
  /** Where a knocked-out component's hole sits on a ship, as hullSpot (set by the scene). */
  holeSpot: (ship: number, loss: ComponentLoss) => [number, number, number] = (_ship, loss) => [...QUAD_UV[loss.quad], 0.14];
  hullSpot: (ship: number, hit: HullHit) => [number, number, number] = (_ship, hit) => [...QUAD_UV[hit.quad], 0.14];
  private lastEventTick = -1;
  private flashes: Flash[] = [];
  private readonly lights: THREE.PointLight[] = [];
  /** Lights on (they cost the most on a phone). */
  lighting = true;
  private lastSpawnTick = 0;
  options: EffectsOptions = { smoke: true, numbers: false };
  /** The selected ship gets damage numbers even when they are off. */
  selected: number | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly source: BattleSource,
    private readonly rules: Rules,
    private readonly labels: Labels,
    /** Color of an empire (index) at a tick. */
    private readonly colorOf: (empire: number) => string,
    private readonly motion: ShipMotion,
  ) {
    scene.add(this.spark.points, this.smokeParticles.points, this.fire.points);
    for (let i = 0; i < FLASH_LIGHTS; i++) {
      const light = new THREE.PointLight('#ffffff', 0, 10, 2);
      this.lights.push(light);
      scene.add(light);
    }
  }

  private flash(x: number, y: number, h: number, t0: number, life: number, color: string, intensity: number, range: number): void {
    this.flashes.push({ t0, life, x, y, h, color: new THREE.Color(color), intensity, range });
  }

  /** Light up the hulls around the flashes of this moment. */
  private updateLights(tick: number): void {
    const live: { f: Flash; now: number }[] = [];
    this.flashes = this.flashes.filter((f) => tick - f.t0 < f.life && tick >= f.t0 - REPLAY_WINDOW);
    if (this.lighting) {
      for (const f of this.flashes) {
        const age = tick - f.t0;
        if (age < 0) continue;
        const k = age / f.life;
        live.push({ f, now: f.intensity * (1 - k) * (1 - k) });
      }
      live.sort((a, b) => b.now - a.now);
    }
    this.lights.forEach((light, i) => {
      const item = live[i];
      // never hide a light: a change in the number of visible lights makes three.js rebuild every shader (a long stall)
      if (item === undefined) {
        light.intensity = 0;
        return;
      }
      light.intensity = item.now;
      light.distance = item.f.range;
      light.color.copy(item.f.color);
      light.position.set(item.f.x, 2.5 * FX + item.f.h, -item.f.y);
    });
  }

  // ------------------------------------------------------------------------------------------------ events

  /** Bring the effects up to `tick`: new events are turned into effects; after a jump everything starts afresh. */
  sync(tick: number): void {
    // `tick` may run past the end of the battle (the warp-out): arrivals and departures follow the clock, the battle stops at its end
    const clock = Math.floor(tick);
    const now = Math.min(clock, this.source.ticks);
    let from = this.lastEventTick;
    if (clock < this.lastEventTick || clock - this.lastEventTick > REPLAY_WINDOW) {
      this.clear();
      from = Math.max(-1, clock - REPLAY_WINDOW);
      this.lastSpawnTick = now;
    }
    for (const a of this.arrivals) if (a.t > from && a.t <= clock) this.arrive(a);
    if (from < now) for (const e of this.source.events(from, now)) this.spawn(e);
    this.lastEventTick = clock;
    this.emitContinuous(now);
  }

  clear(): void {
    for (const t of this.timed) this.remove(t);
    this.timed.length = 0;
    this.spark.clear();
    this.smokeParticles.clear();
    this.fire.clear();
    this.labels.clearTransient();
    this.flashes = [];
  }

  private pose(ship: number, tick: number): ShipPose | null {
    return this.source.reader.shipAt(ship, tick);
  }

  private h(ship: number, tick: number): number {
    return this.motion.height(ship, tick);
  }

  private mount(ship: number, weaponKey: string, at: { x: number; y: number; facing: number }): [number, number] {
    const info = this.source.recording.ships[ship]!;
    const points = (info.drone ? this.rules.constants.droneHardPoints : this.rules.constants.hardPoints[info.hull]) as Record<string, number[]> | undefined;
    const point = points?.[weaponKey];
    if (point === undefined) return [at.x, at.y];
    const a = rad(at.facing + point[0]!);
    const d = (point[1]! / 100) * VISUAL_SCALE;
    return [at.x + Math.sin(a) * d, at.y + Math.cos(a) * d];
  }

  private spanOf(ship: number): number {
    return HULL_RADIUS[this.source.recording.ships[ship]!.size] * 2 * VISUAL_SCALE;
  }

  private spawn(e: RecordedEvent): void {
    const t = e.t;
    switch (e.k) {
      case 'shot': {
        const from = this.pose(e['ship'] as number, t);
        const to = this.pose(e['target'] as number, t);
        if (from === null || to === null) return;
        const [x1, y1] = this.mount(e['ship'] as number, e['weapon'] as string, from);
        let [x2, y2] = [to.x, to.y];
        if (e['result'] !== 'hit') {
          // a miss is drawn landing beside the target
          const side = this.spanOf(e['target'] as number) * 0.9;
          const a = Math.atan2(x2 - x1, y2 - y1) + Math.PI / 2;
          [x2, y2] = [x2 + Math.sin(a) * side, y2 + Math.cos(a) * side];
        }
        const color = this.colorOf(this.source.empireOf(e['ship'] as number, t));
        const [h1, h2] = [this.h(e['ship'] as number, t), this.h(e['target'] as number, t)];
        this.beam(x1, y1, h1, x2, y2, h2, color, 0.9 * FX, t, 20, e['result'] === 'hit' ? 1 : 0.55);
        this.beam(x1, y1, h1, x2, y2, h2, '#ffffff', 0.25 * FX, t, 10, e['result'] === 'hit' ? 0.9 : 0.4);
        this.spark.add({ tick: t, life: 12, position: [x1, 1.2 * FX + h1, -y1], velocity: [0, 0, 0], size: [2.2 * FX, 0.5 * FX], color, alpha: 0.9 });
        if (e['result'] === 'hit') this.spark.add({ tick: t, life: 16, position: [x2, 1.2 * FX + h2, -y2], velocity: [0, 0, 0], size: [3 * FX, 0.8 * FX], color: '#ffffff', alpha: 0.9 });
        // a light falls off with the square of distance: a smaller reach needs the brightness scaled by its square
        this.flash(x1, y1, h1, t, 8, color, 60 * FX * FX, 14 * FX);
        if (e['result'] === 'hit') this.flash(x2, y2, h2, t, 14, color, 120 * FX * FX, 16 * FX);
        break;
      }
      case 'ams': {
        const from = this.pose(e['ship'] as number, t);
        const missile = this.source.reader.missilesAt(t).find((m) => m.id === e['missile']) ?? this.source.reader.missilesAt(t - 1).find((m) => m.id === e['missile']);
        if (from === null || missile === undefined) return;
        const [x1, y1] = this.mount(e['ship'] as number, e['weapon'] as string, from);
        this.beam(x1, y1, this.h(e['ship'] as number, t), missile.x, missile.y, this.motion.missileHeight(missile.id, missile.x, missile.y, t), this.colorOf(this.source.empireOf(e['ship'] as number, t)), 0.35 * FX, t, 12, e['hit'] ? 0.95 : 0.45);
        break;
      }
      case 'launch': {
        const from = this.pose(e['ship'] as number, t);
        if (from === null) return;
        const [x, y] = this.mount(e['ship'] as number, e['weapon'] as string, from);
        this.burst(t, x, y, this.h(e['ship'] as number, t), 6, 0.08, 12, '#ffd9a0', 0.9, 0.5, visualRandom(t * 7 + (e['missile'] as number)));
        break;
      }
      case 'drone': {
        const from = this.pose(e['ship'] as number, t);
        if (from === null) return;
        this.ring(from.x, from.y, this.h(e['ship'] as number, t), this.spanOf(e['ship'] as number) * 0.8, '#9ad7ff', t, 20);
        break;
      }
      case 'hit': {
        const ship = e['ship'] as number;
        const at = this.pose(ship, t);
        if (at === null) return;
        const layer = e['layer'] as keyof typeof LAYER_COLORS;
        const color = LAYER_COLORS[layer];
        const base = this.h(ship, t);
        const amount = e['amount'] as number;
        if (this.options.numbers || ship === this.selected) this.labels.float(at.x, at.y, `${e['quad']} ${Math.round(amount)}`, color, t, 50, base);
        // without numbers the size of the hit shows how hard it was: more and bigger sparks, a bigger flash
        const weight = Math.min(2.5, 0.6 + amount / 500);
        // shield hits show on the shield bubble (shields.ts); armor gets a short arc on the side that was hit
        if (layer === 'armor') this.shieldFlash(ship, e['quad'] as keyof typeof QUADRANT_CENTER, at, base, color, t, 8);
        this.burst(t, at.x, at.y, base, Math.round((layer === 'hull' ? 9 : 4) * weight), 0.06 * Math.sqrt(weight), 18, layer === 'hull' ? '#ff8a3c' : color, 0.9, 0.3 * Math.sqrt(weight), visualRandom(t * 31 + ship));
        if (layer === 'hull') this.flash(at.x, at.y, base, t, 16, '#ff8a3c', 150 * weight * FX * FX, (14 + 4 * weight) * FX);
        break;
      }
      case 'missileEnd': {
        const last = this.source.reader.missilesAt(t - 1).find((m) => m.id === e['missile']) ?? this.source.reader.missilesAt(t).find((m) => m.id === e['missile']);
        if (last === undefined) return;
        const why = e['why'] as string;
        const mh = this.motion.missileHeight(last.id, last.x, last.y, t);
        if (why === 'hit') this.flash(last.x, last.y, mh, t, 22, '#ffb347', 500 * FX * FX, 28 * FX);
        else if (why === 'shot') this.flash(last.x, last.y, mh, t, 18, '#ff7a1a', 250 * FX * FX, 20 * FX);
        if (why === 'hit') this.burst(t, last.x, last.y, mh, 14, 0.12, 22, '#ffb347', 1, 0.5, visualRandom(t * 13 + (e['missile'] as number)));
        else if (why === 'shot') this.burst(t, last.x, last.y, mh, 18, 0.14, 26, '#ff7a1a', 1, 0.6, visualRandom(t * 17 + (e['missile'] as number)));
        else this.burst(t, last.x, last.y, mh, 4, 0.04, 16, '#8a8a8a', 0.5, 0.25, visualRandom(t * 19 + (e['missile'] as number)));
        break;
      }
      case 'destroyed': {
        const ship = e['ship'] as number;
        const at = this.pose(ship, t);
        if (at === null) return;
        this.explosion(ship, at, this.colorOf(this.source.empireOf(ship, t)), t);
        break;
      }
      case 'takeover': {
        const ship = e['ship'] as number;
        const at = this.pose(ship, t);
        if (at !== null) this.ring(at.x, at.y, this.h(ship, t), this.spanOf(ship) * 1.4, this.colorOf(e['by'] as number), t, 40);
        break;
      }
      default:
        break;
    }
  }

  /** A ship drops out of warp: a blue-white flash that lights its neighbors, a quick ring and a puff of sparks. */
  private arrive(a: { ship: number; t: number; x: number; y: number; h: number }): void {
    const span = this.spanOf(a.ship);
    this.flash(a.x, a.y, a.h, a.t, 22, '#bfe0ff', 500 * (span / 4) ** 2, 20 * FX + span * 5);
    this.spark.add({ tick: a.t, life: 12, position: [a.x, FX + a.h, -a.y], velocity: [0, 0, 0], size: [span * 1.6, span * 0.4], color: '#dff0ff', alpha: 0.8 });
    this.ring(a.x, a.y, a.h, span * 1.4, '#9fd0ff', a.t, 20);
  }

  // ------------------------------------------------------------------------------------------------ builders

  private timedMesh(mesh: THREE.Mesh, material: THREE.MeshBasicMaterial, t0: number, life: number, opacity: number, animate?: (k: number) => void): void {
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.timed.push({ mesh, material, t0, life, opacity, ...(animate !== undefined ? { animate } : {}) });
  }

  private basic(color: string): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  }

  /** A flat strip between two battle points, each at its own height. */
  private beam(x1: number, y1: number, h1: number, x2: number, y2: number, h2: number, color: string, width: number, t0: number, life: number, opacity: number): void {
    const material = this.basic(color);
    const mesh = new THREE.Mesh(FLAT_PLANE, material);
    placeStrip(mesh, x1, y1, 1.1 * FX + h1, x2, y2, 1.1 * FX + h2, width);
    this.timedMesh(mesh, material, t0, life, opacity, (k) => {
      mesh.scale.z = width * (1 - k * 0.7);
    });
  }

  private ring(x: number, y: number, h: number, radius: number, color: string, t0: number, life: number): void {
    const material = this.basic(color);
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2), material);
    mesh.position.set(x, 0.5 * FX + h, -y);
    this.timedMesh(mesh, material, t0, life, 0.9, (k) => mesh.scale.setScalar(radius * (0.4 + k)));
  }

  /** A flash on the side of a ship that shields or armor took a hit on. */
  private shieldFlash(ship: number, quad: keyof typeof QUADRANT_CENTER, at: { x: number; y: number; facing: number }, h: number, color: string, t0: number, life: number): void {
    const r = this.spanOf(ship) * 0.55;
    const start = rad(QUADRANT_CENTER[quad] - 45);
    const material = this.basic(color);
    const geometry = new THREE.RingGeometry(r * 0.92, r, 24, 1, start, rad(90)).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(at.x, 0.4 + h, -at.y);
    mesh.rotation.y = -rad(at.facing);
    this.timedMesh(mesh, material, t0, life, 0.95, () => undefined);
  }

  private burst(tick: number, x: number, y: number, h: number, count: number, speed: number, life: number, color: string, alpha: number, size: number, random: () => number): void {
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2;
      const s = speed * FX * (0.3 + random());
      this.spark.add({
        tick, life: life * (0.6 + random() * 0.8),
        position: [x, 0.8 * FX + h, -y], velocity: [Math.cos(a) * s, (random() - 0.3) * s * 0.4, Math.sin(a) * s], size: [size * VISUAL_SCALE * 0.5, 0], color, alpha,
      });
    }
  }

  /** A ship coming apart: a flash, bits flying out in the empire's color, and a puff of smoke. */
  private explosion(ship: number, at: { x: number; y: number; facing: number }, color: string, t: number): void {
    const span = this.spanOf(ship);
    const size = this.source.recording.ships[ship]!.size;
    // a ship that leaves a wreck (see wreck.ts) needs fewer sparks: its pieces carry the blast
    const wrecked = !this.source.recording.ships[ship]!.drone;
    const bits = Math.round((size === 'large' ? 150 : size === 'small' ? 90 : 55) * (wrecked ? 0.6 : 1));
    const random = visualRandom(t * 97 + ship);
    const h = this.h(ship, t);
    // the blast lights up everything around it: brighter and farther for bigger hulls
    this.flash(at.x, at.y, h, t, 60, '#ffa040', 900 * (span / 4) ** 2, 30 * FX + span * 6);
    this.flash(at.x, at.y, h, t, 12, '#ffffff', 1500 * (span / 4) ** 2, 20 * FX + span * 4);
    this.spark.add({ tick: t, life: 10, position: [at.x, FX + h, -at.y], velocity: [0, 0, 0], size: [span * 2, span * 0.8], color: '#ffffff', alpha: 0.9 });
    this.spark.add({ tick: t, life: 26, position: [at.x, FX + h, -at.y], velocity: [0, 0, 0], size: [span * 1.4, span * 2.4], color: '#ff9a3c', alpha: 0.7 });
    for (let i = 0; i < bits; i++) {
      const a = random() * Math.PI * 2;
      const s = span * (0.006 + random() * 0.04);
      this.spark.add({
        tick: t, life: 30 + random() * 50, position: [at.x, 0.8 * FX + h, -at.y], velocity: [Math.cos(a) * s, (random() - 0.4) * s * 0.5, Math.sin(a) * s],
        size: [span * (0.22 + random() * 0.3), span * 0.05], color: random() < 0.5 ? color : '#ffb04a', alpha: 1,
      });
    }
    // dark shards of hull flung out
    for (let i = 0; wrecked && i < 40; i++) {
      const a = random() * Math.PI * 2;
      const s = span * (0.01 + random() * 0.035);
      this.smokeParticles.add({
        tick: t, life: 50 + random() * 60, position: [at.x, 0.8 * FX + h, -at.y], velocity: [Math.cos(a) * s, (random() - 0.5) * s * 0.6, Math.sin(a) * s],
        size: [span * (0.03 + random() * 0.04), span * 0.03], color: '#1c1c1e', alpha: 0.95,
      });
    }
    for (let i = 0; i < 10; i++) {
      const a = random() * Math.PI * 2;
      const s = span * 0.004 * random();
      this.smokeParticles.add({
        tick: t, life: 90 + random() * 60, position: [at.x, 0.5 * FX + h, -at.y], velocity: [Math.cos(a) * s, 0.002 * span, Math.sin(a) * s],
        size: [span * 0.5, span * 1.6], color: '#3a3a3a', alpha: 0.5,
      });
    }
  }

  // ------------------------------------------------------------------------------------------------ per frame

  /** Smoke from damaged ships and trails behind missiles, a few puffs per tick while time runs. */
  private emitContinuous(now: number): void {
    if (now - this.lastSpawnTick > 3) {
      this.lastSpawnTick = now;
      return;
    }
    for (let t = this.lastSpawnTick + 1; t <= now; t++) {
      const random = visualRandom(t * 7919);
      for (const m of this.source.reader.missilesAt(t)) {
        const back = rad(m.facing + 180);
        const mh = this.motion.missileHeight(m.id, m.x, m.y, t);
        this.spark.add({
          tick: t, life: 26, position: [m.x + Math.sin(back) * 0.6 * FX, 0.7 * FX + mh, -(m.y + Math.cos(back) * 0.6 * FX)], velocity: [0, 0, 0],
          size: [0.55 * FX, 0], color: '#ffc27a', alpha: 0.55,
        });
        if (random() < 0.5) {
          this.smokeParticles.add({
            tick: t, life: 40, position: [m.x + Math.sin(back) * FX, 0.5 * FX + mh, -(m.y + Math.cos(back) * FX)], velocity: [0, 0.004 * FX, 0], size: [0.5 * FX, 1.4 * FX], color: '#6a6a6a', alpha: 0.3,
          });
        }
      }
      if (!this.options.smoke) continue;
      const sample = this.source.reader.statusAt(t);
      if (sample === undefined) continue;
      sample.rows.forEach((row, ship) => {
        if (row === null) return;
        const strength = this.source.reader.column(row, 'strength');
        const alive = this.source.reader.column(row, 'alive');
        if (alive === 0 || strength >= 99) return;
        const pose = this.pose(ship, t);
        if (pose === null || !pose.present) return;
        this.emitHoles(ship, pose, t, random);
        const damage = (100 - strength) / 100;
        if (random() > 0.15 + damage * 0.7) return;
        const span = this.spanOf(ship);
        const back = rad(pose.facing + 180);
        this.smokeParticles.add({
          tick: t, life: 70, position: [pose.x + Math.sin(back) * span * 0.3 + (random() - 0.5) * span * 0.3, 0.6 * FX + this.h(ship, t), -(pose.y + Math.cos(back) * span * 0.3)],
          velocity: [(random() - 0.5) * 0.004 * span, 0.003 * span, 0], size: [span * 0.25, span * (0.6 + damage)], color: '#555555', alpha: 0.25 + damage * 0.35,
        });
        this.emitHullFire(ship, pose, t, random);
      });
    }
    this.lastSpawnTick = now;
  }

  /**
   * Sparks and small flames from the worn sides of a ship (see BattleSource.hullDamage): each side sputters in proportion to its
   * wear, badly worn sides also burn.
   */
  private emitHullFire(ship: number, pose: ShipPose, t: number, random: () => number): void {
    const { wear, marks } = this.source.hullDamage(ship, t);
    const span = this.spanOf(ship);
    const f = rad(pose.facing);
    const [fx, fy, rx, ry] = [Math.sin(f), Math.cos(f), Math.cos(f), -Math.sin(f)];
    const h = this.h(ship, t) + span * 0.14;
    QUADS.forEach((quad, q) => {
      const w = wear[q]!;
      if (w < 0.15) return;
      const [u, v] = QUAD_UV[quad];
      const at = (spread: number): [number, number] => {
        const a = (u - 0.5 + (random() - 0.5) * spread) * span;
        const b = (v - 0.5 + (random() - 0.5) * spread) * span;
        return [pose.x + rx * a + fx * b, pose.y + ry * a + fy * b];
      };
      // sparks: quick bright specks thrown outward, now and then
      if (random() < w * 0.18) {
        const [x, y] = at(0.3);
        const out = Math.atan2(x - pose.x, y - pose.y) + (random() - 0.5) * 1.6;
        const speed = (0.02 + random() * 0.05) * span;
        for (let k = 0; k < 2 + Math.floor(random() * 3); k++) {
          this.spark.add({
            tick: t, life: 8 + Math.floor(random() * 10), position: [x, h, -y],
            velocity: [Math.sin(out + (random() - 0.5) * 0.8) * speed, (random() - 0.2) * speed * 0.6, -Math.cos(out + (random() - 0.5) * 0.8) * speed],
            size: [span * 0.035, span * 0.01], color: random() < 0.5 ? '#ffe9a8' : '#ffb347', alpha: 0.95,
          });
        }
      }
      // flames: on a badly worn side the older scorch marks burn, each a steady tongue of fire rising off the hull
      if (w < 0.45) return;
      const heat = Math.min(1, (w - 0.45) / 0.4);
      const spots = marks.filter((m) => m.hit.quad === quad && m.hot === 0).slice(-2);
      spots.forEach((m, j) => {
        const [su, sv, top] = this.hullSpot(ship, m.hit);
        const a = (su - 0.5) * span;
        const b = (sv - 0.5) * span;
        const [x, y] = [pose.x + rx * a + fx * b, pose.y + ry * a + fy * b];
        const base = this.h(ship, t) + top * span;
        const size = span * (0.035 + 0.035 * heat) * (j === 0 ? 1 : 0.75);
        // the flame sways and flickers, its own way for each spot
        const phase = m.hit.n * 1.7 + ship;
        const sway = Math.sin(t * 0.23 + phase) * 0.25 + Math.sin(t * 0.61 + phase * 2.3) * 0.15;
        const count = 1 + (random() < 0.4 + heat * 0.5 ? 1 : 0) + (random() < heat * 0.5 ? 1 : 0);
        for (let k = 0; k < count; k++) {
          const rise = size * (0.12 + random() * 0.08);
          const jitter = size * 0.25;
          this.fire.add({
            tick: t, life: 9 + Math.floor(random() * 8),
            position: [x + (random() - 0.5) * jitter, base + random() * size * 0.2, -(y + (random() - 0.5) * jitter)],
            velocity: [rx * sway * rise * 0.6 + (random() - 0.5) * rise * 0.2, rise, -(ry * sway * rise * 0.6) + (random() - 0.5) * rise * 0.2],
            size: [size * (0.8 + random() * 0.4), size * 0.15], color: '#fff1b8', color1: '#ff2200', alpha: 0.5 + heat * 0.3,
          });
        }
        // a dull red glow round the base, and now and then a thread of dark smoke off the tip
        if (random() < 0.5) {
          this.fire.add({ tick: t, life: 8, position: [x, base, -y], velocity: [0, 0, 0], size: [size * 2.2, size * 1.6], color: '#ff6a1a', color1: '#801000', alpha: 0.18 + heat * 0.12 });
        }
        if (this.options.smoke && random() < 0.15) {
          this.smokeParticles.add({ tick: t, life: 45, position: [x, base + size * 1.6, -y], velocity: [0, size * 0.04, 0], size: [size * 0.6, size * 2], color: '#3a3a3a', alpha: 0.3 });
        }
      });
    });
  }

  /**
   * Holes of knocked-out components: a fresh one sputters sparks while it cools (a weapon longer and harder), and every hole
   * now and then lets out a thin wisp of smoke.
   */
  private emitHoles(ship: number, pose: ShipPose, t: number, random: () => number): void {
    const { holes } = this.source.hullDamage(ship, t);
    if (holes.length === 0) return;
    const span = this.spanOf(ship);
    const f = rad(pose.facing);
    const [fx, fy, rx, ry] = [Math.sin(f), Math.cos(f), Math.cos(f), -Math.sin(f)];
    for (const { loss, age } of holes) {
      const weapon = loss.weapon !== null;
      const sputter = weapon ? HOLE_COOL * 1.2 : HOLE_COOL * 0.6;
      const fresh = Math.max(0, 1 - age / sputter);
      const wisp = random() < 0.025;
      if (fresh === 0 && !wisp) continue;
      const [u, v, top] = this.holeSpot(ship, loss);
      const a = (u - 0.5) * span;
      const b = (v - 0.5) * span;
      const [x, y] = [pose.x + rx * a + fx * b, pose.y + ry * a + fy * b];
      const base = this.h(ship, t) + top * span;
      // sputtering: bursts that come less often as the hole cools
      if (fresh > 0 && random() < fresh * fresh * (weapon ? 0.45 : 0.3)) {
        const out = Math.atan2(x - pose.x, y - pose.y);
        const speed = (0.015 + random() * 0.05) * span * (0.5 + fresh);
        for (let k = 0; k < 1 + Math.floor(random() * (weapon ? 5 : 3)); k++) {
          const dir = out + (random() - 0.5) * 2.4;
          this.spark.add({
            tick: t, life: 6 + Math.floor(random() * 12), position: [x, base, -y],
            velocity: [Math.sin(dir) * speed, (0.2 + random() * 0.8) * speed, -Math.cos(dir) * speed],
            size: [span * 0.03, span * 0.008], color: random() < 0.6 ? '#fff4c2' : '#ffb347', alpha: 0.95,
          });
        }
      }
      if (wisp && this.options.smoke) {
        this.smokeParticles.add({
          tick: t, life: 60, position: [x, base, -y], velocity: [(random() - 0.5) * 0.002 * span, 0.004 * span, 0],
          size: [span * 0.04, span * 0.16], color: '#4a4a4a', alpha: 0.22,
        });
      }
    }
  }

  update(tick: number): void {
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const t = this.timed[i]!;
      const age = tick - t.t0;
      if (age >= t.life || age < 0) {
        this.remove(t);
        this.timed.splice(i, 1);
        continue;
      }
      const k = age / t.life;
      t.material.opacity = t.opacity * (1 - k);
      t.animate?.(k);
    }
    this.spark.update(tick);
    this.smokeParticles.update(tick);
    this.fire.update(tick);
    this.updateLights(tick);
  }

  private remove(t: TimedMesh): void {
    this.scene.remove(t.mesh);
    t.material.dispose();
    if (t.mesh.geometry !== FLAT_PLANE) t.mesh.geometry.dispose();
  }

  setPixelScale(pixelsPerUnit: number): void {
    this.spark.setScale(pixelsPerUnit);
    this.smokeParticles.setScale(pixelsPerUnit);
    this.fire.setScale(pixelsPerUnit);
  }

  dispose(): void {
    this.clear();
    this.spark.dispose();
    this.smokeParticles.dispose();
    this.fire.dispose();
    this.scene.remove(this.spark.points, this.smokeParticles.points, this.fire.points);
    for (const light of this.lights) {
      this.scene.remove(light);
      light.dispose();
    }
  }
}
