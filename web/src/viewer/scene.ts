// The 3D view of a battle: ships as extruded sprites on a flat arena under a perspective camera, missiles, effects and labels.
// It shows "the state at tick t" read from a BattleSource and has no idea where that came from.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Rules } from '@cosmica/engine';
import { SpriteTextures } from './assets';
import type { HullOutlines } from './assets';
import { Effects, Labels, placeStrip } from './effects';
import { ShipMotion } from './motion';
import { ShieldBubbles } from './shields';
import { empireColor, spriteIndex } from './palette';
import { DEFAULT_SHINE, FX, HULL_RADIUS, ShipGeometries, ShipVisual, VISUAL_SCALE, holeSpot, markSpot } from './shipVisual';
import type { BattleSource, ComponentLoss } from './source';
import { Wrecks } from './wreck';
import { WarpIntro, WarpOut, hasWarpOut, introTicks } from './intro';
import { COCKPIT_SHIP_SCALE, Cockpit, type CockpitAim } from './cockpit';

export type CameraMode = 'free' | 'top' | 'follow' | 'cockpit';

export interface SceneOptions {
  /** Names and modes above every ship (otherwise only the selected one). */
  names: boolean;
  /** Target lines for every ship (otherwise only the selected one). */
  targetLines: boolean;
  /** Cockpit view: keep looking at the target (a look-around springs back), or look where you point. */
  cockpitLock?: boolean;
  smoke: boolean;
  /** Ships make room for each other in height and bank into turns. */
  depth: boolean;
  /** Explosions and hits light up the hulls around them. */
  lights: boolean;
  /** A soft glow around bright things (costs a full screen pass: off by default on phones). */
  glow: boolean;
  /** How shiny the hulls are, 0 (matte) to 1 (mirror-like). */
  shine: number;
  /** Shield bubbles: how full each side's shield is, hits and collapses. */
  shields: boolean;
  /** Damage numbers over every hit (the selected ship always shows them). */
  numbers: boolean;
}

/** Phones and tablets: small screens or touch only. Used for the default of the costly options. */
export const IS_HANDHELD = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const ARENA = 200; // the battle area runs from -200 to +200
const MODE_NAMES = ['closing', 'escaping', 'engaging', 'boarding'] as const;
const FLAT = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export class BattleScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 4000);
  readonly controls: OrbitControls;
  private readonly scene = new THREE.Scene();
  private readonly labels: Labels;
  private readonly effects: Effects;
  private readonly textures: SpriteTextures;
  private readonly geometries: ShipGeometries;
  /** Where each hole sits on its ship's picture (u, v), by `ship:weapon` or `ship:hit-n`. */
  private readonly holeSpots = new Map<string, [number, number]>();
  private readonly wrecks: Wrecks;
  private readonly intro: WarpIntro;
  /** The jump away at the end of a battle that ran out of time (null when the battle ended by itself). */
  private readonly outro: WarpOut | null;
  /** The opening view (from frameShips), which the intro pulls back from. */
  private readonly framed = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  private inIntro = false;
  private readonly cockpit: Cockpit;
  private cockpitShip: number | null = null;
  private lastFrame = performance.now();
  private readonly ships = new Map<number, ShipVisual>();
  private readonly missiles = new Map<number, THREE.Mesh>();
  private readonly missileGeometry = new THREE.ConeGeometry(0.22 * FX, 1.5 * FX, 6).rotateX(-Math.PI / 2);
  private readonly selectionRing: THREE.Mesh;
  private readonly targetLines = new Map<number, THREE.Mesh>();
  private readonly lineMaterial = new THREE.MeshBasicMaterial({ color: '#8fd0ff', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  private readonly boardLinks = new Map<number, THREE.Mesh>();
  private readonly resizeObserver: ResizeObserver;
  private readonly ray = new THREE.Raycaster();
  private selected: number | null = null;
  /** Until the user moves the camera, it keeps the fleets framed when the view changes size. */
  userMovedCamera = false;
  private mode: CameraMode = 'free';
  private width = 1;
  private height = 1;
  private readonly empireHex: string[];
  options: SceneOptions = { names: false, targetLines: false, smoke: true, depth: true, lights: true, glow: !IS_HANDHELD, shine: DEFAULT_SHINE, shields: true, numbers: false };
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  readonly motion: ShipMotion;
  private readonly shields: ShieldBubbles;
  /** Called when the user taps a ship (or empty space, with null). */
  onSelect: (ship: number | null) => void = () => undefined;

  constructor(private readonly container: HTMLElement, readonly source: BattleSource, private readonly rules: Rules, outlines: HullOutlines) {
    this.empireHex = source.recording.empires.map((e) => empireColor(e.color1));
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);
    const layer = document.createElement('div');
    layer.className = 'cos-labels';
    container.appendChild(layer);
    this.labels = new Labels(layer);

    this.scene.background = new THREE.Color('#04060c');
    // soft light from all around (so the colors of the sprites stay readable), a main light from above, and a simple room
    // to reflect in, so the metal of the hulls shines as they turn
    this.scene.add(new THREE.HemisphereLight('#c9d6ff', '#1a1420', 1.1));
    const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    sun.position.set(-120, 300, 160);
    this.scene.add(sun);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.8;
    pmrem.dispose();
    this.buildArena();

    this.textures = new SpriteTextures();
    this.geometries = new ShipGeometries(outlines);
    this.motion = new ShipMotion(source);
    this.effects = new Effects(this.scene, source, rules, this.labels, (empire) => this.empireHex[empire] ?? '#ffffff', this.motion);
    this.shields = new ShieldBubbles(this.scene, source, this.motion);
    this.effects.options.smoke = true;
    this.wrecks = new Wrecks(this.scene, source, this.geometries, this.textures, this.motion, (ship, tick) => {
      const empire = this.source.empireOf(ship, tick);
      return {
        texture: this.textures.get(this.source.recording.ships[ship]!.hull, spriteIndex(this.source.recording.empires[empire]?.id ?? '0')),
        sideColor: this.empireHex[empire] ?? '#888888',
      };
    }, (ship, loss) => this.holeAt(ship, loss));
    this.intro = new WarpIntro(source);
    this.outro = hasWarpOut(source) ? new WarpOut(source) : null;
    this.cockpit = new Cockpit(this.scene, this.geometries);
    this.effects.arrivals = [...this.intro.arrivals.values()].map((a) => ({ ship: a.ship, t: a.t, x: a.x, y: a.y, h: this.motion.height(a.ship, 0) }));
    // the jump away is drawn like an arrival: a flash and a ring where the ship was
    if (this.outro !== null) {
      for (const d of this.outro.departures.values()) this.effects.arrivals.push({ ship: d.ship, t: d.t, x: d.x, y: d.y, h: this.motion.height(d.ship, source.ticks) });
    }
    this.effects.holeSpot = (ship, loss) => {
      const [u, v] = this.holeAt(ship, loss);
      return [u, v, this.geometries.surfaceAt(this.source.recording.ships[ship]!.hull, u, v)];
    };
    this.effects.hullSpot = (ship, hit) => {
      const hull = this.source.recording.ships[ship]!.hull;
      const [u, v] = markSpot(hull, hit, this.geometries);
      return [u, v, this.geometries.surfaceAt(hull, u, v)];
    };

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.selectionRing.visible = false;
    this.selectionRing.position.y = 0.15;
    this.scene.add(this.selectionRing);

    this.camera.position.set(0, 330, 300);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 6 * FX;
    this.controls.maxDistance = 1200;
    this.controls.screenSpacePanning = false;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('start', () => {
      this.userMovedCamera = true;
    });

    this.frameShips(0);
    this.attachTap();
    this.attachCockpitInput();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  // ------------------------------------------------------------------------------------------------ setup

  private buildArena(): void {
    const grid = new THREE.GridHelper(ARENA * 2, 16, '#1b2d52', '#0d1730');
    grid.position.y = -0.3;
    this.scene.add(grid);
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-ARENA, -0.2, -ARENA), new THREE.Vector3(ARENA, -0.2, -ARENA), new THREE.Vector3(ARENA, -0.2, ARENA), new THREE.Vector3(-ARENA, -0.2, ARENA),
      ]),
      new THREE.LineBasicMaterial({ color: '#2b6cff', transparent: true, opacity: 0.6 }),
    );
    this.scene.add(edge);
    this.buildSky();
  }

  /**
   * Stars all around (the camera mostly looks down at the battle, so most of them must be below the horizon too), in two
   * layers of size and a little color, plus a few faint nebula glows. Always the same sky.
   */
  private buildSky(): void {
    let seed = 12345;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const layer = (count: number, size: number, brightness: number) => {
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const tint = new THREE.Color();
      for (let i = 0; i < count; i++) {
        // a uniform point on a sphere
        const z = random() * 2 - 1;
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(1 - z * z);
        const d = 1800 + random() * 400;
        positions.set([Math.cos(a) * r * d, z * d, Math.sin(a) * r * d], i * 3);
        const warmth = random();
        tint.setRGB(0.75 + 0.25 * warmth, 0.8 + 0.1 * random(), 1 - 0.25 * warmth).multiplyScalar(brightness * (0.5 + 0.5 * random()));
        colors.set([tint.r, tint.g, tint.b], i * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
      points.renderOrder = -2;
      this.scene.add(points);
    };
    layer(5000, 1.4, 0.7);
    layer(600, 2.4, 1);
    layer(60, 3.6, 1.2);

    // nebulae: big soft glows far away
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d')!;
    const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 128, 128);
    const glow = new THREE.CanvasTexture(canvas);
    const colors = ['#3b4cff', '#7a2fd0', '#1aa3c9', '#c23b8a', '#2f5fd0'];
    for (let i = 0; i < 9; i++) {
      const material = new THREE.SpriteMaterial({ map: glow, color: colors[i % colors.length]!, transparent: true, opacity: 0.08 + random() * 0.08, depthWrite: false, blending: THREE.AdditiveBlending });
      const sprite = new THREE.Sprite(material);
      const z = random() * 1.6 - 0.95;
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      sprite.position.set(Math.cos(a) * r * 1700, z * 1700, Math.sin(a) * r * 1700);
      sprite.scale.setScalar(700 + random() * 900);
      sprite.renderOrder = -3;
      this.scene.add(sprite);
    }
  }

  private attachTap(): void {
    const el = this.renderer.domElement;
    let down: { x: number; y: number; t: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
    });
    el.addEventListener('pointerup', (e) => {
      if (down === null) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 500;
      down = null;
      if (moved > 8 || !quick || this.mode === 'cockpit') return;
      const rect = el.getBoundingClientRect();
      this.ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
      const meshes = [...this.ships.values()].filter((s) => s.group.visible).map((s) => s.mesh);
      const hit = this.ray.intersectObjects(meshes, false)[0];
      this.onSelect(hit === undefined ? null : (hit.object.userData['ship'] as number));
    });
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
    // pixels per world unit at distance 1, for particle sizes
    this.effects.setPixelScale((h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    if (!this.userMovedCamera) this.frameShips(0);
  }

  // ------------------------------------------------------------------------------------------------ controls

  /** The cockpit view of the selected ship (see cockpit.ts). */
  private updateCockpit(tick: number): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const ship = this.mode === 'cockpit' ? this.selected : null;
    this.shields.cockpit = ship;
    this.cockpitShip = ship;
    if (ship === null) {
      this.cockpit.hide();
      return;
    }
    const pose = this.source.shipPose(ship, tick);
    let aim: CockpitAim | null = null;
    if (pose !== null && pose.present) {
      const info = this.source.recording.ships[ship]!;
      const span = this.motion.span(ship) * COCKPIT_SHIP_SCALE;
      const empire = this.source.empireOf(ship, Math.floor(tick));
      this.cockpit.setShip(info.hull, span, this.empireHex[empire] ?? '#88aaff');
      const attitude = this.motion.attitude(ship, tick);
      const eye = new THREE.Vector3(pose.x, attitude.height + span * 0.06, -pose.y);
      // the target where it is, or where it was last (a wreck) until a new one is chosen
      const target = this.source.targetOf(ship, Math.floor(tick));
      const tp = target === null ? null : this.source.shipPose(target, tick) ?? this.source.reader.shipAt(target, Math.floor(tick));
      aim = {
        eye, span, facing: this.source.smoothFacing(ship, tick) ?? pose.facing, roll: attitude.roll,
        target: target === null || tp === null ? null : new THREE.Vector3(tp.x, this.motion.height(target, tick), -tp.y),
        targetSpan: target === null ? 1 : this.motion.span(target) * COCKPIT_SHIP_SCALE,
      };
    }
    this.cockpit.update(this.camera, aim, tick, seconds);
    // particle sizes follow the lens
    this.effects.setPixelScale((this.height * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.selectionRing.visible = false;
  }

  /** Back from the cockpit: the normal lens, and the orbit camera a little behind and above the ship we were in. */
  private leaveCockpit(): void {
    this.cockpit.hide();
    this.shields.cockpit = null;
    this.camera.fov = 42;
    this.camera.near = 1;
    this.camera.updateProjectionMatrix();
    const at = this.camera.position.clone();
    this.controls.target.set(at.x, 0, at.z);
    this.camera.position.set(at.x, 30, at.z + 34);
    this.userMovedCamera = true;
    this.effects.setPixelScale((this.height * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
  }

  /** In the cockpit: drag to look around, wheel or pinch to zoom the lens. */
  private attachCockpitInput(): void {
    const el = this.renderer.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'cockpit') return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      this.cockpit.setDragging(true);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    });
    el.addEventListener('pointermove', (e) => {
      const last = pointers.get(e.pointerId);
      if (this.mode !== 'cockpit' || last === undefined) return;
      if (pointers.size === 1) this.cockpit.look(e.clientX - last.x, e.clientY - last.y, this.height);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch > 0 && d > 0) this.cockpit.zoomBy(d / pinch);
        pinch = d;
      }
    });
    const up = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (pointers.size === 0) this.cockpit.setDragging(false);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      if (this.mode !== 'cockpit') return;
      e.preventDefault();
      this.cockpit.zoomBy(Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
  }

  /** During the intro the camera starts pulled back and closes in on the opening view (unless the user took over). */
  private introCamera(tick: number): void {
    const intro = tick < 0 && this.mode === 'free' && !this.userMovedCamera;
    if (intro) {
      const k = Math.min(1, -tick / introTicks(1 / this.source.recording.tickSeconds));
      const e = k * k * (3 - 2 * k);
      this.controls.target.copy(this.framed.target);
      this.camera.position.copy(this.framed.target).addScaledVector(this.framed.position.clone().sub(this.framed.target), 1 + 0.7 * e);
    } else if (this.inIntro && !this.userMovedCamera && this.mode === 'free') {
      this.controls.target.copy(this.framed.target);
      this.camera.position.copy(this.framed.position);
    }
    this.inIntro = intro;
  }

  private holeAt(ship: number, loss: ComponentLoss): [number, number] {
    const key = `${ship}:${loss.weapon ?? `hit-${loss.hit.n}`}`;
    let spot = this.holeSpots.get(key);
    if (spot === undefined) {
      const info = this.source.recording.ships[ship]!;
      const points = (info.drone ? this.rules.constants.droneHardPoints : this.rules.constants.hardPoints[info.hull]) as Record<string, number[]> | undefined;
      const span = HULL_RADIUS[info.size] * 2 * VISUAL_SCALE;
      spot = holeSpot(info.hull, loss, this.geometries, span, loss.weapon === null ? undefined : points?.[loss.weapon]);
      this.holeSpots.set(key, spot);
    }
    return spot;
  }

  /** Point the camera at the ships present at `tick`, from the tilted view, close enough to fill the screen. */
  frameShips(tick: number): void {
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < this.source.recording.ships.length; i++) {
      const p = this.source.reader.shipAt(i, tick);
      if (p === null || !p.present) continue;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    if (!Number.isFinite(minX)) return;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    // fit the width (x) into the horizontal view and the depth (y) into the vertical view, with a margin
    const tanHalf = Math.tan((this.camera.fov * Math.PI) / 360);
    const width = (maxX - minX) * 1.15 + 120 * FX;
    const depth = maxY - minY + 120 * FX;
    const distance = Math.max(160 * FX, width / (2 * tanHalf * this.camera.aspect), depth / (2 * tanHalf));
    this.controls.target.set(cx, 0, -cy);
    this.camera.position.set(cx, distance * 0.72, -cy + distance * 0.62);
    this.camera.lookAt(this.controls.target);
    this.framed.position.copy(this.camera.position);
    this.framed.target.copy(this.controls.target);
  }

  /**
   * Keep this view's camera the same as `other`'s, both ways: whichever view the user moves, the other follows. Returns a
   * function that unlinks them. Used by the side by side compare page.
   */
  linkCamera(other: BattleScene): () => void {
    let leader: BattleScene | null = null;
    const copy = (from: BattleScene, to: BattleScene) => {
      to.camera.position.copy(from.camera.position);
      to.camera.quaternion.copy(from.camera.quaternion);
      to.controls.target.copy(from.controls.target);
      to.userMovedCamera = true;
    };
    const onChange = (from: BattleScene, to: BattleScene) => () => {
      if (leader === from) copy(from, to);
    };
    const startA = () => { leader = this; };
    const startB = () => { leader = other; };
    const changeA = onChange(this, other);
    const changeB = onChange(other, this);
    this.controls.addEventListener('start', startA);
    other.controls.addEventListener('start', startB);
    this.controls.addEventListener('change', changeA);
    other.controls.addEventListener('change', changeB);
    copy(this, other);
    return () => {
      this.controls.removeEventListener('start', startA);
      other.controls.removeEventListener('start', startB);
      this.controls.removeEventListener('change', changeA);
      other.controls.removeEventListener('change', changeB);
    };
  }

  setSelected(ship: number | null): void {
    if (ship !== this.selected) this.cockpit.reset();
    this.selected = ship;
    this.effects.selected = ship;
  }

  setCameraMode(mode: CameraMode): void {
    const was = this.mode;
    this.mode = mode;
    this.controls.enabled = mode !== 'cockpit';
    if (mode === 'cockpit') {
      this.cockpit.reset();
      return;
    }
    if (was === 'cockpit') this.leaveCockpit();
    const target = this.controls.target;
    if (mode === 'top') {
      const distance = Math.max(120, this.camera.position.distanceTo(target));
      this.camera.position.set(target.x, distance, target.z + 0.01);
    } else if (mode === 'free') {
      const distance = this.camera.position.distanceTo(target);
      const flat = Math.hypot(this.camera.position.x - target.x, this.camera.position.z - target.z);
      if (flat < distance * 0.2) this.camera.position.set(target.x, target.y + distance * 0.75, target.z + distance * 0.66);
    }
  }

  get cameraMode(): CameraMode {
    return this.mode;
  }

  setOptions(options: SceneOptions): void {
    this.options = options;
    this.effects.options.smoke = options.smoke;
    this.effects.options.numbers = options.numbers;
    this.effects.lighting = options.lights;
    this.motion.enabled = options.depth;
    this.shields.enabled = options.shields;
    for (const visual of this.ships.values()) visual.setShine(options.shine);
    this.wrecks.setShine(options.shine);
    this.cockpit.locked = options.cockpitLock ?? true;
    if (options.glow && this.composer === null) this.makeComposer();
  }

  // ------------------------------------------------------------------------------------------------ per frame

  private visualFor(ship: number): ShipVisual {
    let visual = this.ships.get(ship);
    if (visual === undefined) {
      const info = this.source.recording.ships[ship]!;
      visual = new ShipVisual(info.hull, info.size, this.geometries, this.textures, ship);
      visual.setShine(this.options.shine);
      this.scene.add(visual.group);
      this.ships.set(ship, visual);
    }
    return visual;
  }

  /** Show the battle at `tick` (it may have a fraction). */
  update(clock: number): void {
    // after the last tick of the battle only the warp-out moves: everything else stays as it ended
    const tick = Math.min(clock, this.source.ticks);
    this.effects.sync(clock);
    const shown = Math.floor(tick);
    const status = this.source.reader.statusAt(shown);

    // ships (drawn smaller in the cockpit)
    const rec = this.source.recording;
    const shipScale = this.mode === 'cockpit' && this.selected !== null ? COCKPIT_SHIP_SCALE : 1;
    this.shields.scale = shipScale;
    this.wrecks.scale = shipScale;
    for (let i = 0; i < rec.ships.length; i++) {
      const pose = this.source.shipPose(i, tick);
      const visual = pose === null ? this.ships.get(i) : this.visualFor(i);
      if (tick < 0) {
        // the warp-in before the battle
        const warp = this.intro.pose(i, tick);
        if (visual === undefined && warp === null) continue;
        const v = visual ?? this.visualFor(i);
        if (warp === null) {
          v.group.visible = false;
          continue;
        }
        const empire = this.source.empireOf(i, 0);
        v.setEmpire(spriteIndex(rec.empires[empire]?.id ?? '0'), this.empireHex[empire] ?? '#888888');
        const attitude = this.motion.attitude(i, 0);
        v.setPose(warp.x, warp.y, warp.facing, attitude.height, 0, 0);
        v.setWarp(warp.stretch, warp.glow);
        v.setDamage(this.source.hullDamage(i, 0), this.geometries, (loss) => this.holeAt(i, loss));
        v.group.scale.setScalar(shipScale);
        v.group.visible = true;
        continue;
      }
      if (visual === undefined) continue;
      if (pose === null || !pose.present) {
        visual.group.visible = false;
        continue;
      }
      visual.setWarp(1, 0);
      const jump = clock > this.source.ticks && this.outro !== null ? this.outro.pose(i, clock) : undefined;
      if (jump === null) {
        visual.group.visible = false;
        continue;
      }
      const empire = this.source.empireOf(i, shown);
      visual.setEmpire(spriteIndex(rec.empires[empire]?.id ?? '0'), this.empireHex[empire] ?? '#888888');
      const attitude = this.motion.attitude(i, tick);
      const facing = this.source.smoothFacing(i, tick) ?? pose.facing;
      visual.setPose(jump?.x ?? pose.x, jump?.y ?? pose.y, jump?.facing ?? facing, attitude.height, attitude.roll, attitude.pitch);
      if (jump !== undefined) visual.setWarp(jump.stretch, jump.glow);
      visual.setDamage(this.source.hullDamage(i, tick), this.geometries, (loss) => this.holeAt(i, loss));
      visual.group.scale.setScalar(shipScale);
      visual.group.visible = true;
    }

    this.wrecks.update(tick);
    this.introCamera(tick);
    this.updateCockpit(tick);

    // missiles
    const live = new Set<number>();
    for (const m of this.source.missiles(tick)) {
      live.add(m.id);
      let mesh = this.missiles.get(m.id);
      if (mesh === undefined) {
        const shooter = rec.missiles.find((r) => r.id === m.id)?.shooter ?? 0;
        mesh = new THREE.Mesh(this.missileGeometry, new THREE.MeshBasicMaterial({ color: this.empireHex[this.source.empireOf(shooter, shown)] ?? '#ffffff' }));
        this.scene.add(mesh);
        this.missiles.set(m.id, mesh);
      }
      mesh.position.set(m.x, 0.7 * FX + this.motion.missileHeight(m.id, m.x, m.y, tick), -m.y);
      mesh.scale.setScalar(shipScale);
      mesh.rotation.y = -(m.facing * Math.PI) / 180;
    }
    for (const [id, mesh] of this.missiles) {
      if (!live.has(id)) {
        this.scene.remove(mesh);
        (mesh.material as THREE.Material).dispose();
        this.missiles.delete(id);
      }
    }

    this.shields.update(tick, (i) => this.source.smoothFacing(i, tick));
    this.updateOverlays(tick, shown, status);
    this.effects.update(tick);
    this.labels.update(tick, this.camera, this.width, this.height);
    if (this.mode === 'follow' && this.selected !== null) {
      const pose = this.source.shipPose(this.selected, tick);
      if (pose !== null && pose.present) {
        const next = new THREE.Vector3(pose.x, this.motion.height(this.selected, tick), -pose.y);
        this.camera.position.add(next.clone().sub(this.controls.target));
        this.controls.target.copy(next);
      }
    }
  }

  private updateOverlays(tick: number, shown: number, status: ReturnType<BattleSource['reader']['statusAt']>): void {
    const reader = this.source.reader;
    const rec = this.source.recording;
    this.labels.begin();

    // selection ring
    const selectedPose = this.selected === null ? null : this.source.shipPose(this.selected, tick);
    if (this.mode !== 'cockpit' && this.selected !== null && selectedPose !== null && selectedPose.present) {
      const span = this.ships.get(this.selected)?.span ?? 4;
      this.selectionRing.visible = true;
      this.selectionRing.position.set(selectedPose.x, 0.15 + this.motion.height(this.selected, tick), -selectedPose.y);
      this.selectionRing.scale.setScalar(span * 0.8);
    } else this.selectionRing.visible = false;

    // names, modes, target lines (for the selected ship, or for all of them when asked)
    const lineShown = new Set<number>();
    const lineFor = (from: number, to: number): void => {
      if (to < 0) return;
      const a = this.source.shipPose(from, tick);
      const b = this.source.shipPose(to, tick);
      if (a === null || b === null || !a.present || !b.present) return;
      let mesh = this.targetLines.get(from);
      if (mesh === undefined) {
        mesh = new THREE.Mesh(FLAT, this.lineMaterial);
        this.scene.add(mesh);
        this.targetLines.set(from, mesh);
      }
      mesh.visible = true;
      placeStrip(mesh, a.x, a.y, 0.35 * FX + this.motion.height(from, tick), b.x, b.y, 0.35 * FX + this.motion.height(to, tick), 0.1 * FX);
      lineShown.add(from);
    };
    status?.rows.forEach((row, i) => {
      if (row === null) return;
      const isSelected = i === this.selected;
      if (!isSelected && !this.options.names && !this.options.targetLines) return;
      const pose = this.source.shipPose(i, tick);
      if (pose === null || !pose.present) return;
      if (reader.column(row, 'alive') === 0) return;
      if (isSelected || this.options.targetLines) lineFor(i, reader.column(row, 'target'));
      if (!isSelected && !this.options.names) return;
      const mode = MODE_NAMES[reader.column(row, 'mode')] ?? '';
      const color = this.empireHex[this.source.empireOf(i, shown)] ?? '#ffffff';
      this.labels.put(`ship-${i}`, pose.x, pose.y, `${rec.ships[i]!.name} · ${mode}`, color, this.camera, this.width, this.height, (this.ships.get(i)?.span ?? 4 * FX) * 0.7 + FX + this.motion.height(i, tick));
    });
    for (const [i, mesh] of this.targetLines) if (!lineShown.has(i)) mesh.visible = false;

    // boarding: a link between the ships and the marines on each side, a star for every two
    const active = this.source.activeBoardings(shown);
    const seen = new Set<number>();
    for (const b of active) {
      const a = this.source.shipPose(b.assault, tick);
      const d = this.source.shipPose(b.ship, tick);
      if (a === null || d === null || !a.present || !d.present) continue;
      seen.add(b.assault);
      let link = this.boardLinks.get(b.assault);
      if (link === undefined) {
        link = new THREE.Mesh(FLAT, new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        this.scene.add(link);
        this.boardLinks.set(b.assault, link);
      }
      const [ha, hd] = [this.motion.height(b.assault, tick), this.motion.height(b.ship, tick)];
      placeStrip(link, a.x, a.y, 0.35 * FX + ha, d.x, d.y, 0.35 * FX + hd, 0.35 * FX);
      // the old game drew a star per two marines; with fleets this size the counts are clearer
      this.labels.put(`board-${b.assault}`, (a.x + d.x) / 2, (a.y + d.y) / 2, `boarding ${Math.round(b.assaultMarines)} ⚔ ${Math.round(b.defenderMarines)}`, '#ffb347', this.camera, this.width, this.height, 3 + (ha + hd) / 2);
    }
    for (const [id, link] of this.boardLinks) {
      if (!seen.has(id)) {
        this.scene.remove(link);
        (link.material as THREE.Material).dispose();
        this.boardLinks.delete(id);
      }
    }
    this.labels.end();
  }

  private makeComposer(): void {
    const size = new THREE.Vector2(this.width, this.height);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // only bright things glow: lasers, flashes, explosions
    this.bloom = new UnrealBloomPass(size, 0.8, 0.4, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(this.width, this.height);
  }

  render(): void {
    if (this.mode !== 'cockpit') this.controls.update();
    if (this.options.glow && this.composer !== null) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    if (this.mode === 'cockpit') {
      // the canopy on top: our ghost hull and our own shield, through a wide lens, over the world
      const background = this.scene.background;
      this.scene.background = null;
      this.renderer.autoClear = false;
      this.renderer.setRenderTarget(null);
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.cockpit.canopy);
      this.renderer.autoClear = true;
      this.scene.background = background;
    }
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.effects.dispose();
    this.wrecks.dispose();
    this.cockpit.dispose();
    this.shields.dispose();
    this.composer?.dispose();
    this.bloom?.dispose();
    this.scene.environment?.dispose();
    this.labels.dispose();
    for (const s of this.ships.values()) s.dispose();
    this.geometries.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.container.querySelector('.cos-labels')?.remove();
    void VISUAL_SCALE;
  }
}
