import { test } from '@playwright/test';

// The same moment with the flash lights on and off, to see the light on the hulls. LIGHTS=demo:ship:tick
const [demo, shipText, tickText] = (process.env['LIGHTS'] ?? 'line-battle:8:627').split(':');
type S = {
  options: Record<string, boolean>; setOptions(o: Record<string, boolean>): void;
  camera: { position: { set(x: number, y: number, z: number): void } }; controls: { target: { set(x: number, y: number, z: number): void } };
  source: { reader: { shipAt(i: number, t: number): { x: number; y: number } } };
};
type C = { playback: { seek(t: number): void }; scene: S };

test('lights on and off', async ({ page }) => {
  await page.goto(`/battle/${demo}`);
  await page.waitForFunction(() => (window as unknown as { __cosmica?: C }).__cosmica?.scene != null, null, { timeout: 60_000 });
  for (const lights of [true, false]) {
    await page.evaluate(([ship, tick, lights]) => {
      const c = (window as unknown as { __cosmica: C }).__cosmica;
      c.scene.setOptions({ ...c.scene.options, lights, glow: false });
      c.playback.seek(tick - 1);
      c.playback.seek(tick);
      const p = c.scene.source.reader.shipAt(ship, tick);
      c.scene.controls.target.set(p.x, 0, -p.y);
      c.scene.camera.position.set(p.x, 14, -p.y + 17);
    }, [Number(shipText), Number(tickText), lights] as const);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `e2e/shots/lights-${lights ? 'on' : 'off'}.png` });
  }
});
