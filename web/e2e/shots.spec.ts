import { test } from '@playwright/test';

// Not a check: pictures of the demo battles, into e2e/shots, so the look can be judged.
//   scripts/e2e test shots --project=desktop                 the busiest moment of each demo
//   SHOTS=duel:300,armada:2000 scripts/e2e test shots ...    chosen moments
const DEMOS = ['duel', 'line-battle', 'missile-storm', 'drone-swarm', 'boarding', 'armada'];
const wanted = process.env['SHOTS'] === undefined
  ? DEMOS.map((id) => ({ id, tick: -1 }))
  : process.env['SHOTS'].split(',').map((s) => ({ id: s.split(':')[0]!, tick: Number(s.split(':')[1]) }));

type Cosmica = {
  playback: { seek(t: number): void; play(): void; pause(): void; setSpeed(s: number): void };
  scene: { source: { ticks: number; recording: { events: { t: number; k: string }[] } } } | null;
};

for (const { id, tick } of wanted) {
  test(`shot ${id}${tick >= 0 ? ` at ${tick}` : ''}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`/battle/${id}`);
    await page.waitForFunction(() => (window as unknown as { __cosmica?: Cosmica }).__cosmica?.scene != null, null, { timeout: 60_000 });
    const at = await page.evaluate((wantedTick) => {
      const c = (window as unknown as { __cosmica: Cosmica }).__cosmica;
      let t = wantedTick;
      if (t < 0) {
        // the 60 tick window with the most happening in it
        const counts = new Map<number, number>();
        for (const e of c.scene!.source.recording.events) if (e.k !== 'target') counts.set(Math.floor(e.t / 60), (counts.get(Math.floor(e.t / 60)) ?? 0) + 1);
        let best = 0;
        for (const [w, n] of counts) if (n > (counts.get(best) ?? 0)) best = w;
        t = best * 60 + 50;
      }
      c.playback.seek(Math.max(0, t - 40));
      c.playback.setSpeed(1);
      c.playback.play();
      return t;
    }, tick);
    await page.waitForTimeout(800);
    await page.evaluate(() => (window as unknown as { __cosmica: Cosmica }).__cosmica.playback.pause());
    await page.waitForTimeout(300);
    await page.screenshot({ path: `e2e/shots/${info.project.name}-${id}.png` });
    console.log(`${id}: tick ${at}${errors.length > 0 ? `, console errors: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  });
}
