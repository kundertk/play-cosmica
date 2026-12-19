import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { loadHullOutlines, SpriteTextures } from '@/viewer/assets';
import { ShipGeometries, ShipVisual } from '@/viewer/shipVisual';
import { INDUSTRIES, industryIds, PLANETS, SITES } from './demoData';
import type { Counts, Industry } from './demoData';
import './planet.css';

type Planet = typeof PLANETS[number];
type Markers = Partial<Record<Industry, { x: number; y: number }>>;

function elevation(planet: Planet, x: number, z: number): number {
  const coast = x + 13 + Math.sin(z * 0.06 + planet.seed) * 6 + Math.sin(z * 0.11) * 2;
  const rolling = Math.sin(x * 0.094 + planet.seed) * Math.sin(z * 0.065) * 1.5
    + Math.sin((x + z) * 0.23) * 0.35 + Math.sin(z * 0.12 + planet.seed) * 0.6;
  const ridge = Math.exp(-(((z + 88) / 25) ** 2));
  const relief = planet.seed === 65 ? 10 : planet.seed === 31 ? 7 : 4;
  const highlands = relief * ridge * (0.7 + 0.3 * Math.sin(x * 0.14 + planet.seed));
  return Math.min(coast * 0.35, 2) + rolling + highlands - 1.1;
}

function landscape(planet: Planet) {
  const geometry = new THREE.PlaneGeometry(210, 185, 120, 120);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, -65);
  const positions = geometry.attributes.position!;
  const colors: number[] = [];
  const ground = new THREE.Color(planet.ground);
  const shore = new THREE.Color(planet.shore);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const height = elevation(planet, x, z);
    positions.setY(i, height);
    const grain = Math.sin(x * 8.453 + z * 17.315 + planet.seed) * 0.06;
    const color = shore.clone().lerp(ground, THREE.MathUtils.smoothstep(height, 0.1, 1.8));
    color.multiplyScalar(0.92 + grain + Math.max(0, height) * 0.05);
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }));
}

function building(industry: Industry, count: number, animations: ((seconds: number) => void)[]) {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: '#66707b', roughness: 0.64, metalness: 0.26 });
  const paint = new THREE.MeshStandardMaterial({ color: INDUSTRIES[industry].color, roughness: 0.63 });
  const lamp = new THREE.MeshStandardMaterial({ color: INDUSTRIES[industry].color, emissive: INDUSTRIES[industry].color, emissiveIntensity: 0.65 });
  const stone = new THREE.MeshStandardMaterial({ color: '#746552', flatShading: true });
  function part(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }
  function box(w: number, h: number, d: number, x: number, y: number, z: number, material = steel) {
    return part(new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }

  switch (industry) {
    case 'alloy':
      box(3.4, 0.9, 2, 0, 0.45, 0);
      box(2.8, 0.18, 1.8, 0, 0.97, 0, paint);
      for (const x of [-1.1, 0.7]) {
        part(new THREE.CylinderGeometry(0.16, 0.24, 2.5, 9), steel, x, 1.5, -0.4);
        part(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 9), paint, x, 2.75, -0.4);
        const smog = new THREE.MeshBasicMaterial({ color: '#93837a', transparent: true, opacity: 0.19, depthWrite: false });
        for (let i = 0; i < 4; i++) {
          const puff = part(new THREE.IcosahedronGeometry(0.3, 1), smog, x, 3, -0.4);
          animations.push((seconds) => {
            const progress = (seconds * 0.18 + i / 4) % 1;
            puff.position.set(x + progress * 1.25, 2.9 + progress * 1.6, -0.4 - progress * 0.6);
            puff.scale.setScalar(0.65 + progress * 1.9);
          });
        }
      }
      break;
    case 'mine':
      for (let ring = 0; ring < 3; ring++) {
        const tier = part(new THREE.RingGeometry(0.6 + ring * 0.48, 1.07 + ring * 0.48, 12), ring % 2 ? steel : stone, 0, 0.11 + ring * 0.15, 0);
        tier.rotation.x = -Math.PI / 2;
      }
      for (const x of [-0.35, 0.27]) {
        const crystal = part(new THREE.OctahedronGeometry(0.36), lamp, x, 0.36, 0);
        animations.push((seconds) => { crystal.rotation.y = seconds * 0.5 + x; });
      }
      box(0.65, 0.58, 0.7, 1.8, 0.58, 0.4, paint);
      break;
    case 'synthetic':
      animations.push((seconds) => { lamp.emissiveIntensity = 0.55 + 0.3 * (1 + Math.sin(seconds * 1.3)); });
      for (let i = 0; i < 3; i++) {
        const height = 2.2 + (i === 1 ? 1.6 : 0.5);
        const x = (i - 1) * 1.12;
        box(0.86, height, 1.04, x, height / 2, i === 1 ? -0.6 : 0);
        box(0.08, height * 0.78, 0.07, x + 0.27, height * 0.54, i === 1 ? -0.07 : 0.54, lamp);
      }
      break;
    case 'radar': {
      box(1.8, 0.7, 1.45, 0, 0.35, 0);
      part(new THREE.CylinderGeometry(0.19, 0.29, 1.9, 10), steel, 0, 1.15, 0);
      const dish = part(new THREE.SphereGeometry(1.05, 20, 9, 0, Math.PI * 2, 0, Math.PI / 2), paint, 0, 2.65, 0);
      dish.scale.y = 0.34;
      dish.rotation.x = 1.1;
      animations.push((seconds) => { dish.rotation.y = Math.sin(seconds * 0.45) * 0.75; });
      part(new THREE.SphereGeometry(0.13), lamp, 0, 2.8, 0.45);
      break;
    }
    case 'yard':
      animations.push((seconds) => { lamp.emissiveIntensity = 0.5 + 0.5 * (1 + Math.sin(seconds * 2)); });
      box(4.4, 0.3, 0.58, 0, 0, 0);
      for (const x of [-1.65, 0, 1.65]) {
        box(0.35, 0.35, 2.6, x, 0, 0);
        box(0.64, 0.45, 0.65, x, 0, 1.3, paint);
        box(0.34, 0.09, 0.06, x, 0, 1.64, lamp);
      }
      group.rotation.z = 0.15;
      group.rotation.y = -0.36;
      break;
    case 'gate':
      part(new THREE.TorusGeometry(1.45, 0.18, 8, 30), steel, 0, 0, 0);
      const innerRing = part(new THREE.TorusGeometry(1.25, 0.055, 8, 30), lamp, 0, 0, 0.08);
      animations.push((seconds) => { innerRing.scale.setScalar(1 + 0.035 * Math.sin(seconds * 2)); lamp.emissiveIntensity = 0.7 + 0.4 * Math.sin(seconds * 2); });
      for (const x of [-1.4, 1.4]) box(0.4, 0.78, 0.48, x, 0, 0, paint);
      group.rotation.y = 0.42;
      break;
  }
  group.scale.setScalar(0.95 + Math.log2(Math.max(1, count)) * 0.25);
  return group;
}

function sitePosition(planet: Planet, industry: Industry) {
  const [x, y, z] = SITES[industry];
  return new THREE.Vector3(x, y || Math.max(0.2, elevation(planet, x, z)), z);
}

interface Props {
  planet: Planet;
  built: Counts;
  queued: Counts;
  selected: Industry | null;
  onSelect: (industry: Industry) => void;
  orbitShips?: readonly { hull: string; size: 'tiny' | 'small' | 'large'; empire_id?: string }[];
  empireId?: string;
  targetEmpireId?: string;
  bombardment?: boolean;
}

export function PlanetScene({ planet, built, queued, selected, onSelect, orbitShips = [], empireId = '0', targetEmpireId = empireId, bombardment = false }: Props) {
  const surface = useRef<HTMLCanvasElement>(null);
  const [markers, setMarkers] = useState<Markers>({});
  const sceneKey = JSON.stringify([planet, built, queued, orbitShips, empireId, targetEmpireId, bombardment]);
  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    canvas.dataset.orbitModels = '0';
    canvas.dataset.bombardmentSources = '0';
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 220);
    camera.position.set(0, 5, 18);
    camera.lookAt(0, 3.4, -22);
    scene.fog = new THREE.FogExp2(planet.haze, 0.014);
    const positions: Markers = {};
    const objects = industryIds.filter((id) => built[id] || queued[id]).map((id) => {
      const position = sitePosition(planet, id);
      return { id, position, count: built[id] ?? 0 };
    });

    let renderer: THREE.WebGLRenderer | undefined;
    let disposed = false;
    let frame = 0;
    let geometries: ShipGeometries | undefined;
    let textures: SpriteTextures | undefined;
    const orbiters: ShipVisual[] = [];
    const enemyOrbiters: ShipVisual[] = [];
    const animations: ((seconds: number) => void)[] = [];
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
      const key = new THREE.DirectionalLight('#ffe8c8', 2.15);
      key.position.set(-17, 24, -15);
      scene.add(new THREE.HemisphereLight('#d8edff', '#352b29', 1.55), key, landscape(planet));
      const ocean = new THREE.Mesh(new THREE.PlaneGeometry(210, 185), new THREE.MeshStandardMaterial({ color: planet.water, roughness: 0.31 }));
      ocean.rotation.x = -Math.PI / 2;
      ocean.position.set(0, 0, -65);
      scene.add(ocean);
      if (bombardment) {
        for (let i = 0; i < 4; i++) {
          const x = (i - 1.5) * 5;
          const start = new THREE.Vector3();
          const end = new THREE.Vector3(x + 1, Math.max(0.5, elevation(planet, x + 1, -30)), -30);
          const tail = new THREE.Vector3();
          let launchCycle = -1;
          const torpedo = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe6a3' }));
          const trail = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([start, start]), new THREE.LineBasicMaterial({ color: '#ff7847', transparent: true, opacity: 0.9 }));
          const blast = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshBasicMaterial({ color: '#ffc354', transparent: true, opacity: 0.8, depthWrite: false }));
          blast.position.copy(end);
          const fire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 7), new THREE.MeshBasicMaterial({ color: '#ff6424', transparent: true, opacity: 0.85, depthWrite: false }));
          fire.position.copy(end).add(new THREE.Vector3(0, 0.5, 0));
          scene.add(torpedo, trail, blast, fire);
          animations.push((seconds) => {
            const clock = seconds + i * 0.7;
            const phase = clock % 2.6;
            const source = enemyOrbiters[i % enemyOrbiters.length];
            const impactTime = phase - 1.15;
            blast.visible = !!source && impactTime >= 0 && impactTime < 0.35;
            fire.visible = !!source && impactTime >= 0 && impactTime < 1.35;
            if (blast.visible) blast.scale.setScalar(0.4 + impactTime * 3);
            if (fire.visible) fire.scale.set(1, 0.75 + 0.25 * Math.sin(seconds * 14 + i), 1);
            torpedo.visible = trail.visible = !!source && phase < 1.15;
            if (!torpedo.visible) return;
            const cycle = Math.floor(clock / 2.6);
            if (cycle !== launchCycle) {
              start.copy(source!.group.position);
              launchCycle = cycle;
            }
            const progress = phase / 1.15;
            torpedo.position.lerpVectors(start, end, progress);
            tail.lerpVectors(start, end, Math.max(0, progress - 0.17));
            const points = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
            points.setXYZ(0, torpedo.position.x, torpedo.position.y, torpedo.position.z);
            points.setXYZ(1, tail.x, tail.y, tail.z);
            points.needsUpdate = true;
          });
        }
      }
      for (const { id, position, count } of objects) {
        if (count > 0) {
          const structure = building(id, count, animations);
          structure.position.copy(position);
          scene.add(structure);
        }
        if (queued[id]) {
          const footprint = new THREE.BoxGeometry(1.8, 1.45, 1.5);
          const scaffold = new THREE.LineSegments(
            new THREE.EdgesGeometry(footprint),
            new THREE.LineBasicMaterial({ color: '#ffd68e', transparent: true, opacity: 0.85 }),
          );
          footprint.dispose();
          scaffold.position.copy(position).add(new THREE.Vector3(count > 0 ? 2 : 0, 0.72, 0));
          scene.add(scaffold);
        }
      }
      if (orbitShips.length) {
        void loadHullOutlines().then((outlines) => {
          if (disposed || !renderer) return;
          geometries = new ShipGeometries(outlines);
          textures = new SpriteTextures(new THREE.LoadingManager(() => { if (!disposed) renderer?.render(scene, camera); }));
          for (const ship of orbitShips.slice(0, 8)) {
            if (!outlines.hulls[ship.hull.toLowerCase()]) continue;
            const visual = new ShipVisual(ship.hull, ship.size, geometries, textures, orbiters.length);
            const empire = Number.parseInt(ship.empire_id ?? empireId, 10);
            visual.setEmpire(Number.isFinite(empire) && empire >= 0 && empire <= 8 ? empire : 0, '#a8c8dd');
            visual.group.scale.setScalar(2.2);
            scene.add(visual.group);
            orbiters.push(visual);
            if ((ship.empire_id ?? empireId) !== targetEmpireId) enemyOrbiters.push(visual);
          }
          canvas.dataset.orbitModels = String(orbiters.length);
          canvas.dataset.bombardmentSources = String(bombardment ? enemyOrbiters.length : 0);
          if (reducedMotion) animate(0);
        }).catch(() => { /* The landscape still works if ship assets are unavailable. */ });
      }
    } catch {
      // Keep the horizon and facility controls usable on devices without WebGL.
    }
    function resize() {
      const width = canvas!.clientWidth, height = canvas!.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.fov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(22)) / Math.min(1, camera.aspect)) * 180 / Math.PI;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (const { id, position } of objects) {
        const screen = position.clone().add(new THREE.Vector3(0, id === 'synthetic' ? 5 : id === 'yard' || id === 'gate' ? 1.8 : 3.2, 0)).project(camera);
        positions[id] = { x: (1 + screen.x) * 50, y: (1 - screen.y) * 50 };
      }
      setMarkers({ ...positions });
      renderer?.setSize(width, height, false);
      renderer?.render(scene, camera);
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function animate(time: number) {
      if (disposed) return;
      const elapsed = reducedMotion ? 0 : time * 0.00006;
      orbiters.forEach((ship, index) => {
        const angle = elapsed + index * Math.PI * 2 / Math.max(orbiters.length, 1);
        ship.group.position.set(Math.sin(angle) * 12, 10 + Math.cos(angle) * 1.5, -25 + Math.cos(angle) * 3);
        ship.group.rotation.set(0.18, -angle - Math.PI / 2, 0.08);
      });
      animations.forEach((update) => update(reducedMotion ? 0 : time / 1000));
      renderer?.render(scene, camera);
      if (!reducedMotion) frame = requestAnimationFrame(animate);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    animate(0);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const ship of orbiters) { scene.remove(ship.group); ship.dispose(); }
      geometries?.dispose();
      textures?.dispose();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return;
        object.geometry.dispose();
        const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      });
      renderer?.dispose();
    };
  }, [sceneKey]);

  return (
    <div className="planet-scene" style={{ background: `linear-gradient(180deg, ${planet.sky} 15%, ${planet.haze} 64%, ${planet.ground} 100%)` }}>
      <div className="planet-scene-sun" />
      <canvas ref={surface} aria-hidden="true" />
      {industryIds.map((id) => {
        const marker = markers[id];
        if (!marker) return null;
        return (
          <button key={id} type="button" onClick={() => onSelect(id)} aria-label={INDUSTRIES[id].name} aria-pressed={selected === id}
            className="planet-marker" style={{ left: `${marker.x}%`, top: `${marker.y}%` }}>
            {queued[id] ? <span className="planet-construction" aria-label="Under construction" /> : <span className="planet-marker-dot" />}
            <span className="planet-marker-label" aria-hidden="true">{INDUSTRIES[id].name}</span>
          </button>
        );
      })}
    </div>
  );
}
