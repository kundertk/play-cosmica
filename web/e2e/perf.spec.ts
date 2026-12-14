import { test } from '@playwright/test';

// Frames per second of the armada demo with the costly options on and off. In this container the browser draws in software
// (SwiftShader), so the numbers are far below a real GPU; compare them with each other only.
type S = { options: Record<string, boolean>; setOptions(o: Record<string, boolean>): void };
type C = { playback: { seek(t: number): void; play(): void; setSpeed(s: number): void }; scene: S };

test('armada frame rate', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/battle/armada');
  await page.waitForFunction(() => (window as unknown as { __cosmica?: C }).__cosmica?.scene != null, null, { timeout: 60_000 });
  for (const [lights, glow] of [[false, false], [true, false], [true, true]] as const) {
    const fps = await page.evaluate(async ([lights, glow]) => {
      const c = (window as unknown as { __cosmica: C }).__cosmica;
      c.scene.setOptions({ ...c.scene.options, lights, glow });
      c.playback.seek(1000);
      c.playback.setSpeed(1);
      c.playback.play();
      await new Promise((r) => setTimeout(r, 500));
      let frames = 0;
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const count = () => { frames++; if (performance.now() - start < 3000) requestAnimationFrame(count); else resolve(); };
        requestAnimationFrame(count);
      });
      return (frames * 1000) / (performance.now() - start);
    }, [lights, glow] as const);
    console.log(`lights ${lights} glow ${glow}: ${fps.toFixed(1)} fps`);
  }
});
