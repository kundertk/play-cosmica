import { expect, test } from '@playwright/test';

test('trade and unit movement markers on the same connection remain distinct', async ({ page }) => {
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
      { id: '1-2-REG', from_system: '1', to_system: '2', kind: 'REG', one_time: false, alloy: 10, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
      { id: '2-1-REG', from_system: '2', to_system: '1', kind: 'REG', one_time: false, alloy: 5, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
      { id: '3-4-REG', from_system: '3', to_system: '4', kind: 'REG', one_time: false, alloy: 5, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
    ],
    unit_movements: [
      { from_system: '1', to_system: '2', kind: 'ship', count: 2 },
      { from_system: '2', to_system: '1', kind: 'regiment', count: 3 },
    ],
  } }));
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const markers = [
    map.getByRole('button', { name: 'Trade route from Haven to Port' }),
    map.getByRole('button', { name: 'Trade route from Port to Haven' }),
    map.getByRole('button', { name: 'Trade route from Crossing to Outpost' }),
    map.getByRole('button', { name: '2 ships ordered from Haven to Port' }),
    map.getByRole('button', { name: '3 regiments ordered from Port to Haven' }),
  ];
  const boxes = await Promise.all(markers.map(async (marker) => { await expect(marker).toBeVisible(); return (await marker.boundingBox())!; }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  }
  const planetBoxes = await Promise.all(['Haven', 'Port', 'Crossing', 'Outpost'].map(async (name) => (await map.getByRole('button', { name: new RegExp(`^${name}`) }).boundingBox())!));
  for (const marker of boxes) for (const planet of planetBoxes) {
    expect(marker.x + marker.width <= planet.x || planet.x + planet.width <= marker.x || marker.y + marker.height <= planet.y || planet.y + planet.height <= marker.y).toBe(true);
  }
  await markers[0]!.click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toBeVisible();
});

test('vertical trade markers do not cover planet resources', async ({ page }) => {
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
  await marker.click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toBeVisible();
});
