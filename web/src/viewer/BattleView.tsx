// The 3D view as a React component. React only starts and stops it and passes settings in; every frame is drawn by the scene.
import { useEffect, useRef } from 'react';
import type { Playback } from './playback';
import { BattleScene } from './scene';
import type { CameraMode, SceneOptions } from './scene';
import type { LoadedBattle } from '@/features/battles/useBattle';

interface Props {
  battle: LoadedBattle;
  playback: Playback;
  selected: number | null;
  onSelect: (ship: number | null) => void;
  cameraMode: CameraMode;
  options: SceneOptions;
  /** Gives the page the scene (for tests and screenshots). */
  onScene?: (scene: BattleScene | null) => void;
  className?: string;
}

export function BattleView({ battle, playback, selected, onSelect, cameraMode, options, onScene, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const scene = useRef<BattleScene | null>(null);
  const latest = useRef({ selected, cameraMode, options, onSelect });
  latest.current = { selected, cameraMode, options, onSelect };

  useEffect(() => {
    const el = container.current;
    if (el === null) return undefined;
    const s = new BattleScene(el, battle.source, battle.rules, battle.outlines);
    scene.current = s;
    s.onSelect = (ship) => latest.current.onSelect(ship);
    s.setOptions(latest.current.options);
    s.setSelected(latest.current.selected);
    s.setCameraMode(latest.current.cameraMode);
    onScene?.(s);
    let last = performance.now();
    let frame = 0;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      playback.advance(Math.min(0.1, (now - last) / 1000));
      last = now;
      s.update(playback.tick);
      s.render();
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      onScene?.(null);
      s.dispose();
      scene.current = null;
    };
  }, [battle, playback, onScene]);

  useEffect(() => scene.current?.setSelected(selected), [selected]);
  useEffect(() => scene.current?.setCameraMode(cameraMode), [cameraMode]);
  useEffect(() => scene.current?.setOptions(options), [options]);

  return <div ref={container} className={`relative overflow-hidden ${className ?? ''}`} data-testid="battle-view" />;
}
