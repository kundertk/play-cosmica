import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadHullOutlines, SpriteTextures } from '@/viewer/assets';
import { ShipGeometries, ShipVisual } from '@/viewer/shipVisual';

function previewScene() {
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xd5ecff, 3);
  key.position.set(-2, 4, 3);
  scene.add(key, new THREE.HemisphereLight(0xf1f8ff, 0x536991, 2));
  return scene;
}

export function hullSprite(hull: string): string {
  return `${import.meta.env.BASE_URL}sprites/${hull.toLowerCase()}_4.webp`;
}

/** Render all the lineup portraits with a single short-lived WebGL context. */
export function useHullPortraits(hulls: readonly string[]): Readonly<Record<string, string>> {
  const [portraits, setPortraits] = useState<Record<string, string>>({});

  useEffect(() => {
    if (hulls.length === 0) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void loadHullOutlines().then((outlines) => {
      if (disposed) return;
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setSize(256, 192, false);
      const scene = previewScene();
      const camera = new THREE.OrthographicCamera(-0.63, 0.63, 0.4725, -0.4725, 0.1, 20);
      camera.position.set(1.15, 2.2, -1.9);
      camera.lookAt(0, 0, 0);
      const manager = new THREE.LoadingManager();
      const textures = new SpriteTextures(manager);
      const geometries = new ShipGeometries(outlines);
      cleanup = () => {
        textures.dispose();
        geometries.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        cleanup = undefined;
      };

      const available = hulls.filter((hull) => outlines.hulls[hull.toLowerCase()]);
      if (available.length === 0) {
        cleanup();
        return;
      }
      manager.onLoad = () => {
        if (disposed) return;
        const images: Record<string, string> = {};
        try {
          for (const hull of available) {
            if (!textures.get(hull, 4).image) continue;
            const ship = new ShipVisual(hull, 'small', geometries, textures, 0);
            ship.setEmpire(4, '#78baff');
            scene.add(ship.group);
            try {
              renderer.render(scene, camera);
              images[hull] = renderer.domElement.toDataURL('image/webp');
            } finally {
              scene.remove(ship.group);
              ship.dispose();
            }
          }
        } catch {
          // Keep the sprite fallback for any portrait the renderer could not finish.
        } finally {
          setPortraits(images);
          cleanup?.();
        }
      };
      for (const hull of available) {
        textures.get(hull, 4);
        textures.normal(hull);
      }
    }).catch(() => cleanup?.());
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [hulls]);

  return portraits;
}

export function HullPreview({ hull, name }: { hull: string; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let disposed = false;
    let cleanUp: (() => void) | undefined;
    setFallback(false);
    void loadHullOutlines().then((outlines) => {
      if (disposed) return;
      if (!outlines.hulls[hull.toLowerCase()]) throw new Error('Missing hull outline');
      const renderer = new THREE.WebGLRenderer({ canvas: element, alpha: true, antialias: true });
      const scene = previewScene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
      camera.position.set(0, 3, 1.65);
      const controls = new OrbitControls(camera, element);
      controls.enablePan = false;
      controls.enableZoom = false;
      controls.minAzimuthAngle = controls.maxAzimuthAngle = 0;
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = Math.PI / 3;
      controls.update();

      const render = () => {
        if (!disposed) renderer.render(scene, camera);
      };
      const images = new THREE.LoadingManager(render);
      const textures = new SpriteTextures(images);
      const geometries = new ShipGeometries(outlines);
      const ship = new ShipVisual(hull, 'small', geometries, textures, 0);
      ship.setEmpire(4, '#78baff');
      scene.add(ship.group);

      const resize = () => {
        const { clientWidth: width, clientHeight: height } = element;
        if (width === 0 || height === 0) return;
        const aspect = width / height;
        camera.right = Math.max(0.6, 0.6 * aspect);
        camera.top = camera.right / aspect;
        camera.left = -camera.right;
        camera.bottom = -camera.top;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        renderer.setSize(width, height, false);
        render();
      };
      const observer = new ResizeObserver(resize);
      observer.observe(element);
      controls.addEventListener('change', render);
      cleanUp = () => {
        observer.disconnect();
        controls.dispose();
        ship.dispose();
        geometries.dispose();
        textures.dispose();
        renderer.dispose();
      };
      resize();
    }).catch(() => {
      if (!disposed) setFallback(true);
    });
    return () => {
      disposed = true;
      cleanUp?.();
    };
  }, [hull]);

  return (
    <div role="img" aria-label={`${name} hull preview`} className="relative h-44 w-full min-w-0 sm:h-60">
      <canvas ref={canvas} aria-hidden="true" className="block size-full" />
      {fallback && <img className="pointer-events-none absolute inset-0 m-auto size-full object-contain" src={hullSprite(hull)} alt="" />}
    </div>
  );
}
