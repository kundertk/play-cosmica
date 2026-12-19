import { expect, test } from '@playwright/test';

test('warp traffic departs and arrives separately from normal traffic', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 1, industry_options: [],
    systems: [
      { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null },
      { id: '2', name: 'Port', x: 2, y: 1, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null },
      { id: '3', name: 'Gate', x: 3, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null },
    ],
    trade_routes: [{ id: 'warp', from_system: '1', to_system: '3', kind: 'REG', alloy: 10, energy_crystals: 0, intelligent_arrays: 0 }],
    unit_movements: [{ from_system: '1', to_system: '2', kind: 'ship', count: 1 }, { from_system: '1', to_system: '3', kind: 'ship', count: 1 }],
  } }));
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const warp = map.locator('[data-traffic-unit="ship"][data-to="3"]');
  await expect(warp).toHaveAttribute('data-warp', 'true');
  await expect(warp).toHaveCSS('animation-name', 'map-traffic-warp');
  await expect(map.locator('[data-traffic-resource="alloy"][data-to="3"]')).toHaveAttribute('data-warp', 'true');
  await expect(map.locator('[data-traffic-unit="ship"][data-to="2"]')).toHaveCSS('animation-name', 'map-traffic-travel');
});

test('crowded orders remain near their routes and expand for selection', async ({ page }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 1, industry_options: [],
    systems: [
      { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
      { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
      { id: '3', name: 'Crossing', x: 1, y: 2, owner_id: '1', cities: 5, connections: ['4'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
      { id: '4', name: 'Outpost', x: 2, y: 1, owner_id: '1', cities: 5, connections: ['3'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    ],
    trade_routes: [
      { id: '1-2-REG', from_system: '1', to_system: '2', kind: 'REG', one_time: false, alloy: 10, energy_crystals: 0, intelligent_arrays: 290.00000000000006, can_cancel: true },
      { id: '2-1-REG', from_system: '2', to_system: '1', kind: 'REG', one_time: false, alloy: 5, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
      { id: '3-4-REG', from_system: '3', to_system: '4', kind: 'REG', one_time: false, alloy: 5, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
    ],
    unit_movements: [
      { from_system: '1', to_system: '2', kind: 'ship', count: 2 },
      { from_system: '2', to_system: '1', kind: 'regiment', count: 3 },
    ],
  } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [
    { id: 's1', name: 'Resolute', kind: 'ship', from_system: '1', to_system: '2' },
    { id: 's2', name: 'Vigilant', kind: 'ship', from_system: '1', to_system: '2' },
  ] }));
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const stack = map.getByRole('button', { name: '5 trade and movement orders' });
  await expect(stack).toBeVisible();
  const stackBox = (await stack.boundingBox())!;
  const from = (await map.getByRole('button', { name: /^Haven/ }).boundingBox())!;
  const to = (await map.getByRole('button', { name: /^Port/ }).boundingBox())!;
  const centerX = (from.x + from.width / 2 + to.x + to.width / 2) / 2;
  const centerY = (from.y + 20 + to.y + 20) / 2;
  expect(Math.abs(stackBox.x + stackBox.width / 2 - centerX)).toBeLessThan(100);
  expect(Math.abs(stackBox.y + stackBox.height / 2 - centerY)).toBeLessThan(100);
  if (info.project.name === 'phone') await stack.click();
  else await stack.hover();
  await expect(stack).toHaveAttribute('aria-expanded', 'true');
  const list = map.getByRole('group', { name: 'Orders in stack' });
  await expect(list).toContainText('290 Intelligent Arrays');
  if (info.project.name !== 'phone') {
    await expect(map.getByTestId('hovered-order-link')).toHaveCount(2);
    await list.getByRole('button', { name: 'Trade route from Crossing to Outpost' }).hover();
    await expect(map.getByTestId('hovered-order-link')).toHaveCount(1);
    await expect(map.getByTestId('hovered-order-link')).toHaveAttribute('data-from', '3');
    await expect(map.getByTestId('hovered-order-link')).toHaveAttribute('data-to', '4');
  }
  await expect(list.getByRole('button', { name: 'Trade route from Haven to Port' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Trade route from Port to Haven' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Trade route from Crossing to Outpost' })).toBeVisible();
  await expect(list.getByRole('button', { name: '2 ships ordered from Haven to Port' })).toBeVisible();
  await expect(list.getByRole('button', { name: '3 regiments ordered from Port to Haven' })).toBeVisible();
  await list.getByRole('button', { name: 'Trade route from Haven to Port' }).click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toContainText('Haven → Port');
  await expect(stack).toHaveAttribute('data-selected', 'true');
  await stack.click();
  await page.keyboard.press('Escape');
  await expect(stack).toHaveAttribute('aria-expanded', 'false');
  await stack.click();
  await map.getByRole('group', { name: 'Orders in stack' }).getByRole('button', { name: '2 ships ordered from Haven to Port' }).click();
  const units = page.getByRole('complementary', { name: 'Map unit orders' });
  await expect(units.getByLabel(/Resolute/)).toBeChecked();
  await expect(units.getByLabel(/Vigilant/)).toBeChecked();
  await map.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const mini = page.getByRole('region', { name: 'Galaxy map in planet view' });
  const miniView = mini.getByRole('region', { name: 'Pannable compact galaxy map' });
  await miniView.focus();
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  const miniStack = mini.getByRole('button', { name: '5 trade and movement orders' });
  await miniStack.click();
  const miniList = mini.getByRole('group', { name: 'Orders in stack' });
  const listBox = (await miniList.boundingBox())!, viewBox = (await miniView.boundingBox())!;
  expect(listBox.x).toBeGreaterThanOrEqual(viewBox.x - 1);
  expect(listBox.x + listBox.width).toBeLessThanOrEqual(viewBox.x + viewBox.width + 1);
  expect(listBox.y).toBeGreaterThanOrEqual(viewBox.y - 1);
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(viewBox.y + viewBox.height + 1);
  await miniList.getByRole('button', { name: 'Trade route from Port to Haven' }).click();
  await expect(page.getByRole('region', { name: 'Selected trade route' })).toContainText('Port → Haven');

});

test('vertical trade markers do not cover planet resources', async ({ page }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const resources = { alloy: 100, energy_crystals: 4250, intelligent_arrays: 25 };
  const production = { alloy: 0, energy_crystals: 420, intelligent_arrays: 0 };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 1, industry_options: [], unit_movements: [],
    systems: [
      { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 30, connections: ['2'], resources, production, industry: null, city_allocation: null, pending_industry: {} },
      { id: '2', name: 'Port', x: 1, y: 2, owner_id: '1', cities: 40, connections: ['1'], resources, production, industry: null, city_allocation: null, pending_industry: {} },
    ],
    trade_routes: [{ id: '1-2-GEN', from_system: '1', to_system: '2', kind: 'GEN', one_time: false, alloy: 0, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true }],
  } }));
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const marker = map.getByRole('button', { name: 'Trade route from Haven to Port' });
  await expect(marker).toBeVisible();
  const box = (await marker.boundingBox())!;
  for (const name of ['Haven', 'Port']) {
    const planet = (await map.getByRole('button', { name: new RegExp(`^${name}`) }).boundingBox())!;
    expect(box.x + box.width <= planet.x || planet.x + planet.width <= box.x || box.y + box.height <= planet.y || planet.y + planet.height <= box.y).toBe(true);
  }
  if (info.project.name !== 'phone') {
    await marker.hover();
    await expect(map.getByTestId('hovered-order-link')).toHaveAttribute('data-from', '1');
    await expect(map.getByTestId('hovered-order-link')).toHaveAttribute('data-to', '2');
    await page.mouse.move(0, 0);
    await expect(map.getByTestId('hovered-order-link')).toHaveCount(0);
    await marker.focus();
    await expect(map.getByTestId('hovered-order-link')).toHaveCount(1);
  }
  await marker.click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toBeVisible();
});
