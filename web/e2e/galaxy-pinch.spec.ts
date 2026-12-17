import { expect, test } from '@playwright/test';

test('pinch zooms the galaxy around the gesture and one finger pans', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'phone', 'Touch gestures are checked in the phone project.');
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 3, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] } }));
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const box = await map.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width * 0.35;
  const y = box!.y + box!.height * 0.45;
  const point = (id: number, px: number, py: number) => ({ id, x: px, y: py, radiusX: 1, radiusY: 1, force: 1 });
  const cdp = await context.newCDPSession(page);
  const before = await map.evaluate((view) => ({ width: view.scrollWidth, x: (view.scrollLeft + view.clientWidth * 0.35) / view.scrollWidth, y: (view.scrollTop + view.clientHeight * 0.45) / view.scrollHeight }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0, x - 25, y), point(1, x + 25, y)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(0, x - 50, y), point(1, x + 50, y)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => map.evaluate((view) => view.scrollWidth)).toBeGreaterThan(before.width * 1.5);
  const after = await map.evaluate((view) => ({ x: (view.scrollLeft + view.clientWidth * 0.35) / view.scrollWidth, y: (view.scrollTop + view.clientHeight * 0.45) / view.scrollHeight }));
  expect(Math.abs(after.x - before.x)).toBeLessThan(0.02);
  expect(Math.abs(after.y - before.y)).toBeLessThan(0.02);
  expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  const left = await map.evaluate((view) => view.scrollLeft);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(2, x, y)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(2, x - 40, y)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => map.evaluate((view) => view.scrollLeft)).toBeGreaterThan(left + 20);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(3, x - 50, y), point(4, x + 50, y)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(3, x - 10, y), point(4, x + 10, y)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('group', { name: 'Galaxy zoom' })).toContainText('50%');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Galaxy zoom' })).toContainText('100%');
  await page.getByRole('button', { name: /^Haven/ }).tap();
  await expect(page.getByRole('region', { name: 'Selected system' })).toContainText('Haven');
});
