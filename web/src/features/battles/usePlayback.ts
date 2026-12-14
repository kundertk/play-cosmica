import { useEffect, useState } from 'react';
import type { Playback } from '@/viewer/playback';

export interface PlaybackView {
  tick: number;
  playing: boolean;
  speed: number;
}

/** The playback state for the page, refreshed ten times a second (not every frame: the 3D view does not need React). */
export function usePlayback(playback: Playback): PlaybackView {
  const read = (): PlaybackView => ({ tick: playback.tick, playing: playback.playing, speed: playback.speed });
  const [view, setView] = useState(read);
  useEffect(() => {
    const refresh = () => setView(read());
    const stop = playback.subscribe(refresh);
    const timer = window.setInterval(refresh, 100);
    refresh();
    return () => {
      stop();
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback]);
  return view;
}
