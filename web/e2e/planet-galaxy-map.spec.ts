import { expect, test } from '@playwright/test';

test('pan the real galaxy map from a planet, visit a distant system and expand', async ({ page, context }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 10, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 4, connections: ['1', '3'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '3', name: 'Frontier', x: 3, y: 3, owner_id: '2', cities: 2, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const panel = page.getByRole('region', { name: 'Galaxy map in planet view' });
  const map = panel.getByRole('region', { name: 'Pannable compact galaxy map' });
  const homeSize = await panel.getByRole('button', { name: 'Haven, current planet' }).locator('.planet-map-globe').evaluate((node) => parseFloat(getComputedStyle(node).width));
  const frontierSize = await panel.getByRole('button', { name: 'Warp to Frontier' }).locator('.planet-map-globe').evaluate((node) => parseFloat(getComputedStyle(node).width));
  expect(homeSize).toBeGreaterThan(frontierSize);
  await expect(panel.getByRole('group', { name: /galaxy zoom/i })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Haven, current planet' })).toBeDisabled();
  await expect(map.locator('svg line')).toHaveCount(2);
  await panel.getByRole('button', { name: 'Warp to Frontier' }).click();
  await expect(page.getByRole('region', { name: 'Frontier horizon' })).toBeVisible();
  const priorLeft = await map.evaluate((view) => view.scrollLeft);
  const box = await map.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width * 0.15, y = box!.y + box!.height * 0.3;
  if (info.project.name === 'phone') {
    const cdp = await context.newCDPSession(page);
    const point = (id: number, px: number, py: number) => ({ id, x: px, y: py, radiusX: 1, radiusY: 1, force: 1 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0, x, y)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(0, x + 35, y)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => map.evaluate((view) => view.scrollLeft)).toBeLessThan(priorLeft);
    const width = await map.evaluate((view) => view.scrollWidth);
    const midX = box!.x + box!.width / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(1, midX - 15, y), point(2, midX + 15, y)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(1, midX - 30, y), point(2, midX + 30, y)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => map.evaluate((view) => view.scrollWidth)).toBeGreaterThan(width * 1.5);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 35, y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => map.evaluate((view) => view.scrollLeft)).toBeLessThan(priorLeft);
    const width = await map.evaluate((view) => view.scrollWidth);
    await page.mouse.wheel(0, -250);
    await expect.poll(() => map.evaluate((view) => view.scrollWidth)).toBeGreaterThan(width);
  }
  const beforeKeyboardZoom = await map.evaluate((view) => view.scrollWidth);
  await map.focus();
  await page.keyboard.press('+');
  await expect.poll(() => map.evaluate((view) => view.scrollWidth)).toBeGreaterThan(beforeKeyboardZoom);
  const center = await map.evaluate((view) => [(view.scrollLeft + view.clientWidth / 2) / view.scrollWidth, (view.scrollTop + view.clientHeight / 2) / view.scrollHeight]);
  await panel.getByRole('button', { name: 'Expand galaxy map' }).click();
  const expanded = page.getByRole('region', { name: 'Pannable galaxy map' });
  const newCenter = await expanded.evaluate((view) => [(view.scrollLeft + view.clientWidth / 2) / view.scrollWidth, (view.scrollTop + view.clientHeight / 2) / view.scrollHeight]);
  expect(Math.abs(center[0]! - newCenter[0]!)).toBeLessThan(0.02);
  expect(Math.abs(center[1]! - newCenter[1]!)).toBeLessThan(0.02);
});

test('keep the management section when changing planets', async ({ page }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const resources = { alloy: 100, energy_crystals: 50, intelligent_arrays: 25 };
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 10, connections: ['2'], resources, production: resources, industry: {}, city_allocation: [10, 0, 0], pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 10, connections: ['1', '3'], resources, production: resources, industry: {}, city_allocation: [0, 10, 0], pending_industry: {} },
    { id: '3', name: 'Frontier', x: 3, y: 3, owner_id: '2', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const sections = page.getByRole('navigation', { name: 'Planet management sections' });
  const map = page.getByRole('region', { name: 'Galaxy map in planet view' });
  if (info.project.name === 'phone') {
    const management = await page.getByRole('complementary', { name: 'Planet management' }).boundingBox();
    const horizon = await page.getByRole('region', { name: 'Haven horizon' }).boundingBox();
    expect(management!.y).toBeLessThan(horizon!.y);
    await page.getByRole('button', { name: 'Nearby map' }).click();
    await expect(map).toBeInViewport();
    await map.getByRole('button', { name: 'Management' }).click();
    await expect(sections).toBeInViewport();
  }
  await sections.getByRole('button', { name: 'City' }).click();
  await map.getByRole('button', { name: 'Warp to Port' }).click();
  await expect(sections.getByRole('button', { name: 'City' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'City production' }).getByLabel('Energy Crystals', { exact: true })).toHaveValue('10');
  await map.getByRole('button', { name: 'Warp to Frontier' }).click();
  await expect(sections.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-pressed', 'true');
  await map.getByRole('button', { name: 'Warp to Haven' }).click();
  await expect(sections.getByRole('button', { name: 'City' })).toHaveAttribute('aria-pressed', 'true');
  await sections.getByRole('button', { name: 'Trade' }).click();
  await map.getByRole('button', { name: 'Warp to Port' }).click();
  await expect(sections.getByRole('button', { name: 'Trade' })).toHaveAttribute('aria-pressed', 'true');
});
