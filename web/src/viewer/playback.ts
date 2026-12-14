// The clock of a replay: which tick is shown, whether it runs, and how fast.

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16] as const;

export class Playback {
  /** The tick shown. It has a fraction between ticks, so motion is smooth. */
  tick: number;
  playing = false;
  speed = 1;
  private listeners = new Set<() => void>();

  /** @param firstTick where the clock starts: below 0 for an intro before the battle (see intro.ts) */
  constructor(readonly lastTick: number, readonly ticksPerSecond: number, readonly firstTick = 0) {
    this.tick = firstTick;
  }

  /** Move the clock on by `seconds` of real time. Stops at the end. */
  advance(seconds: number): void {
    if (!this.playing) return;
    this.tick += seconds * this.ticksPerSecond * this.speed;
    if (this.tick >= this.lastTick) {
      this.tick = this.lastTick;
      this.playing = false;
      this.emit();
    }
  }

  seek(tick: number): void {
    this.tick = Math.max(this.firstTick, Math.min(this.lastTick, tick));
    this.emit();
  }

  play(): void {
    if (this.tick >= this.lastTick) this.tick = this.firstTick;
    this.playing = true;
    this.emit();
  }

  pause(): void {
    this.playing = false;
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.emit();
  }

  /** For React: called when something other than the passing of time changed (and when playback stops). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
