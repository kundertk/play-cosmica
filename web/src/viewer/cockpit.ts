// The cockpit view: from inside the selected ship, a long lens on the ship it is shooting at. Two cameras at the same spot:
// the world camera (a narrow, auto-zooming lens whose near plane lies past our own hull, so nothing of our ship blocks the
// view) and a wide canopy camera that draws only what belongs to our ship (layer COCKPIT_LAYER): a faint see-through ghost
// of the hull and its outline, and our own shield bubble, so the hits on us ripple across the view.
import * as THREE from 'three';
import type { ShipGeometries } from './shipVisual';

/** Objects on this layer are drawn by the canopy camera only. */
export const COCKPIT_LAYER = 1;
/** The target fills about this share of the view's height (a twelfth: the lens is long, but there is room around it). */
/** In the cockpit ships are drawn this much smaller than usual (their usual size is made for the view from far above). */
export const COCKPIT_SHIP_SCALE = 0.5;
const TARGET_SHARE = 0.08;
const MIN_FOV = 3;
const MAX_FOV = 70;
/** Ticks for the aim and the lens to settle on a new target. */
const SETTLE = 10;
/** Seconds for a look-around to spring back while locked. */
const SPRING = 0.45;

const GHOST_VERTEX = `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
// bright at the edges (where the surface turns away), almost clear where we look straight through it
const GHOST_FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float f = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
  gl_FragColor = vec4(uColor, uOpacity * (0.015 + 0.5 * pow(f, 5.0)));
}`;

export interface CockpitAim {
  /** Where we are (world). */
  eye: THREE.Vector3;
  /** What we look at (world), or null to look along the nose. */
  target: THREE.Vector3 | null;
  /** The target's size (world units), for the lens. */
  targetSpan: number;
  /** Our heading (compass degrees) and banking (degrees, right wing down). */
  facing: number;
  roll: number;
  /** Our ship's world size, for the near plane. */
  span: number;
}

export class Cockpit {
  readonly canopy = new THREE.PerspectiveCamera(75, 1, 0.02, 60);
  private readonly ghost = new THREE.Group();
  private ghostHull = '';
  private readonly ghostMaterial: THREE.ShaderMaterial;
  private readonly lineMaterial: THREE.LineBasicMaterial;
  private readonly aim = new THREE.Vector3();
  private fov = 30;
  private lastTick = Number.NaN;
  /** Look-around, radians from the aim (right, up), and the lens zoom on top of the automatic one. */
  private yaw = 0;
  private pitch = 0;
  private zoom = 1;
  private dragging = false;
  locked = true;

  constructor(private readonly scene: THREE.Scene, private readonly geometries: ShipGeometries) {
    this.canopy.layers.set(COCKPIT_LAYER);
    this.ghostMaterial = new THREE.ShaderMaterial({
      vertexShader: GHOST_VERTEX, fragmentShader: GHOST_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, uniforms: { uColor: { value: new THREE.Color() }, uOpacity: { value: 0.22 } },
    });
    this.lineMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    this.ghost.visible = false;
    scene.add(this.ghost);
  }

  /** Show our hull (its kind, size and our empire's color) as the ghost. */
  setShip(hull: string, span: number, color: string): void {
    this.ghostMaterial.uniforms['uColor']!.value.set(color);
    this.lineMaterial.color.set(color);
    if (hull === this.ghostHull && this.ghost.scale.x === span) return;
    this.ghostHull = hull;
    for (const c of [...this.ghost.children]) {
      this.ghost.remove(c);
      if (c instanceof THREE.LineLoop) c.geometry.dispose();
    }
    const top = new THREE.Mesh(this.geometries.top(hull), this.ghostMaterial);
    const belly = new THREE.Mesh(this.geometries.top(hull), this.ghostMaterial);
    belly.scale.set(1, -1, 1);
    const points = this.geometries.outline(hull).map(([x, y]) => new THREE.Vector3(x, 0, -y));
    const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), this.lineMaterial);
    for (const o of [top, belly, outline]) {
      o.layers.set(COCKPIT_LAYER);
      this.ghost.add(o);
    }
    this.ghost.scale.setScalar(span);
  }

  /** Drag to look around (in pixels of a view `height` pixels high). */
  look(dx: number, dy: number, height: number): void {
    const perPixel = ((this.fov * Math.PI) / 180) / Math.max(1, height);
    this.yaw = Math.max(-Math.PI, Math.min(Math.PI, this.yaw - dx * perPixel));
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + dy * perPixel));
  }

  setDragging(dragging: boolean): void {
    this.dragging = dragging;
  }

  /** Zoom the lens: above 1 closer, below 1 wider. */
  zoomBy(factor: number): void {
    this.zoom = Math.max(0.25, Math.min(6, this.zoom * factor));
  }

  /** Back to looking at the target, with the automatic lens. */
  reset(): void {
    this.yaw = 0;
    this.pitch = 0;
    this.zoom = 1;
    this.lastTick = Number.NaN;
  }

  /**
   * Point both cameras for `tick`, from inside the ship described by `at` (null: our ship is gone, keep the view).
   * `seconds` is the real time since the last frame (for the spring back of a look-around).
   */
  update(camera: THREE.PerspectiveCamera, at: CockpitAim | null, tick: number, seconds: number): void {
    this.ghost.visible = at !== null;
    if (at === null) return;
    const step = Math.abs(tick - this.lastTick);
    const snap = !Number.isFinite(step) || step > 30;
    const k = snap ? 1 : 1 - Math.exp(-step / SETTLE);
    this.lastTick = tick;

    // the aim: the target (locked), or straight ahead along our nose
    const nose = new THREE.Vector3(Math.sin((at.facing * Math.PI) / 180), 0, -Math.cos((at.facing * Math.PI) / 180));
    const wanted = this.locked && at.target !== null ? at.target.clone() : at.eye.clone().addScaledVector(nose, 60);
    if (snap) this.aim.copy(wanted);
    else this.aim.lerp(wanted, k);
    // while locked a look-around springs back once let go
    if (this.locked && !this.dragging) {
      const keep = Math.exp(-seconds / SPRING);
      this.yaw *= keep;
      this.pitch *= keep;
    }

    // the lens: the target at about a third of the view, unless there is none
    const distance = Math.max(1, this.aim.distanceTo(at.eye));
    const auto = at.target !== null && this.locked
      ? (2 * Math.atan(at.targetSpan / TARGET_SHARE / 2 / distance) * 180) / Math.PI
      : 50;
    const wantedFov = Math.max(MIN_FOV, Math.min(MAX_FOV, auto / this.zoom));
    this.fov = snap ? wantedFov : this.fov + (wantedFov - this.fov) * k;

    // look from the eye at the aim, turned by the look-around
    const dir = this.aim.clone().sub(at.eye).normalize();
    const flat = Math.atan2(dir.x, -dir.z) + this.yaw; // dragging moves the view like grabbing it: right looks left
    const up = Math.asin(Math.max(-1, Math.min(1, dir.y))) + this.pitch;
    const look = new THREE.Vector3(Math.sin(flat) * Math.cos(up), Math.sin(up), -Math.cos(flat) * Math.cos(up));
    camera.position.copy(at.eye);
    camera.up.set(0, 1, 0);
    camera.lookAt(at.eye.clone().add(look));
    camera.fov = this.fov;
    camera.near = at.span * 0.9;
    camera.updateProjectionMatrix();

    this.canopy.position.copy(at.eye);
    this.canopy.quaternion.copy(camera.quaternion);
    this.canopy.aspect = camera.aspect;
    this.canopy.updateProjectionMatrix();

    // the ghost hull sits round the eye, turned and banked with the ship
    this.ghost.position.set(at.eye.x, at.eye.y - at.span * 0.06, at.eye.z);
    this.ghost.rotation.set(0, -(at.facing * Math.PI) / 180, 0);
    this.ghost.rotateZ(-(at.roll * Math.PI) / 180);
  }

  hide(): void {
    this.ghost.visible = false;
  }

  dispose(): void {
    this.scene.remove(this.ghost);
    for (const c of this.ghost.children) if (c instanceof THREE.LineLoop) c.geometry.dispose();
    this.ghostMaterial.dispose();
    this.lineMaterial.dispose();
  }
}
