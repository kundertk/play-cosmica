import { test } from '@playwright/test';

// A close look at one ship from above and from the side (for judging the ship visuals).
// CLOSEUP=demo:ship:tick  (default duel:0:0)
const [demo, shipText, tickText] = (process.env['CLOSEUP'] ?? 'duel:0:0').split(':');

test('closeup', async ({ page }) => {
  await page.goto(`/battle/${demo}`);
  await page.waitForFunction(() => (window as unknown as { __cosmica?: { scene: unknown } }).__cosmica?.scene != null, null, { timeout: 60_000 });
  for (const [name, up, back] of [['top', 30, 0.01], ['angle', 14, 14], ['wide', 30, 34], ['low', 2.5, 16]] as const) {
    const info = await page.evaluate(([up, back, ship, tick]) => {
      type C = {
        playback: { seek(t: number): void };
        scene: { camera: { position: { set(x: number, y: number, z: number): void } }; controls: { target: { set(x: number, y: number, z: number): void } };
          source: { reader: { shipAt(i: number, t: number): { x: number; y: number } | null }; recording: { ships: { name: string; drone: boolean; track: { start: number } }[] } } };
      };
      const c = (window as unknown as { __cosmica: C }).__cosmica;
      c.playback.seek(tick);
      const p = c.scene.source.reader.shipAt(ship, tick)!;
      c.scene.controls.target.set(p.x, 0, -p.y);
      c.scene.camera.position.set(p.x, up, -p.y + back);
      const drones = c.scene.source.recording.ships.map((s, i) => ({ i, s, p: c.scene.source.reader.shipAt(i, tick) })).filter((d) => d.s.drone);
      return drones.slice(0, 4).map((d) => `${d.i} start ${d.s.track.start} at ${d.p ? `${d.p.x.toFixed(1)},${d.p.y.toFixed(1)}` : 'none'}`).join('; ') + ` | ship ${ship} at ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }, [up, back, Number(shipText), Number(tickText)] as const);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `e2e/shots/closeup-${name}.png` });
    console.log(info);
  }
});
