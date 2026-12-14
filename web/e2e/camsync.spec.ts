import { expect, test } from '@playwright/test';

type Cam = { camera: { position: { x: number; y: number; z: number } }; controls: { target: { x: number; y: number; z: number } } };
type W = { __cosmica?: { left: Cam | null; right: Cam | null } };

const cameras = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const c = (window as unknown as W).__cosmica!;
  const read = (s: Cam) => [s.camera.position.x, s.camera.position.y, s.camera.position.z, s.controls.target.x, s.controls.target.z];
  return { left: read(c.left!), right: read(c.right!) };
});

test('in the compare view, moving either camera moves the other', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/dev/compare/duel');
  await page.waitForFunction(() => { const c = (window as unknown as W).__cosmica; return c?.left != null && c?.right != null; }, null, { timeout: 110_000 });
  const views = page.getByTestId('battle-view');
  const start = await cameras(page);
  for (const [index, dx] of [[0, 120], [1, -200]] as const) {
    const box = (await views.nth(index).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + 30, { steps: 8 });
    await page.mouse.up();
    await page.mouse.wheel(0, index === 0 ? -400 : 300);
    await page.waitForTimeout(1200); // damping settles
    const now = await cameras(page);
    expect(now.left).not.toEqual(start.left);
    for (let k = 0; k < 5; k++) expect(Math.abs(now.left[k]! - now.right[k]!), `view ${index} coordinate ${k}`).toBeLessThan(1e-6);
  }
});
