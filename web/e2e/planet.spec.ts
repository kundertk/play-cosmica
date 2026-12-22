import { expect, test } from '@playwright/test';

test('planet mockup uses the real layout with isolated interactive sample data', async ({ page }) => {
  let demoRequests = 0;
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/**', (route) => { demoRequests++; return route.abort(); });
  await page.goto('/mockups/planet');
  await expect(page.getByText('Fictional planet sandbox')).toBeVisible();
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  expect((await map.boundingBox())!.height).toBeGreaterThanOrEqual(500);
  await expect(page.getByLabel('7 enemy ships in orbit')).toBeVisible();
  await page.getByRole('button', { name: /^Vesper/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('region', { name: 'Vesper horizon' })).toBeVisible();
  for (const [hull, count] of [['SCT', 2], ['COR', 2], ['FRG', 2], ['CRU', 1]] as const) {
    await expect(page.getByRole('region', { name: 'Enemy fleet in orbit' })).toContainText(`${count} × ${hull} hull`);
  }
  await expect(page.getByRole('region', { name: 'Vesper horizon' }).locator('canvas')).toHaveAttribute('data-orbit-models', '7');
  await expect(page.getByRole('region', { name: 'Vesper horizon' }).locator('.planet-marker-label').first()).toBeHidden();
  await expect(page.getByRole('region', { name: 'Galaxy map in planet view' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('1,000 stored');
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('4 of 10 cities available for industry');
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Industry' }).click();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await expect(industry.getByRole('button', { name: 'Basic Alloy Factory: 2 built' })).toBeVisible();
  await industry.getByRole('button', { name: 'Basic Alloy Factory: 2 built' }).click();
  await page.getByRole('button', { name: 'Increase Basic Alloy Factory total' }).click();
  await expect(industry).toContainText('Build 1 Basic Alloy Factory');
  await expect(page.getByLabel('Queued industry changes')).toContainText('Build 1 Basic Alloy Factory');
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('3 of 10 cities available for industry');
  await page.getByRole('button', { name: 'Advance mockup turn' }).click();
  await expect(industry.getByRole('button', { name: 'Basic Alloy Factory: 3 built' })).toBeVisible();
  await expect(page.getByLabel('Queued industry changes')).toContainText('Nothing queued');
  await page.getByRole('button', { name: 'Expand planet view' }).click();
  await expect(page.getByRole('button', { name: 'Shrink planet view' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Vesper horizon' }).locator('.planet-marker-label').first()).toBeVisible();
  expect(demoRequests).toBe(0);
});

test('facility symbols identify industry and open its editor', async ({ page }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.goto('/mockups/planet');
  const galaxy = page.getByRole('region', { name: 'Pannable galaxy map' });
  const gate = galaxy.getByRole('button', { name: /Edit Warp Gate at Halcyon/ });
  await expect(gate).toBeVisible();
  await expect(galaxy.getByRole('img', { name: /Warp Gate at Nereid/ })).toBeAttached();
  await expect(galaxy.getByRole('button', { name: /Edit Warp Gate at Nereid/ })).toHaveCount(0);
  if (info.project.name !== 'phone') {
    await gate.hover();
    await expect(gate.locator('[role="tooltip"]')).toBeVisible();
    await expect(gate.locator('[role="tooltip"]')).toContainText('Warp Gate');
    await expect(gate.locator('[role="tooltip"]')).toContainText('1 built');
  }
  await gate.click();
  await expect(page.getByRole('region', { name: 'Halcyon horizon' })).toBeVisible();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await expect(page.getByRole('group', { name: /Basic Warp Gate construction/ })).toBeVisible();
  const mini = page.getByRole('region', { name: 'Galaxy map in planet view' });
  await mini.getByRole('button', { name: /Edit Radar Station at Vesper/ }).click();
  await expect(page.getByRole('region', { name: 'Vesper horizon' })).toBeVisible();
  await expect(page.getByRole('group', { name: /Basic Radar Station construction/ })).toBeVisible();
});

test('a visible built-in shipyard is shown without revealing hidden industry', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 1, trade_routes: [], unit_movements: [],
    industry_options: [{ id: '31', name: 'Basic Shipyard', researched: true, cities: 2, cost_credits: 4000, cost_alloy: 400, cost_energy_crystals: 200, cost_intelligent_arrays: 100 }],
    systems: [
      { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 10, connections: ['2'], resources: null, production: null, industry: {}, shipyard_capacity: 192, city_allocation: null, pending_industry: {} },
      { id: '2', name: 'Foreign', x: 2, y: 2, owner_id: '2', cities: 10, connections: ['1'], resources: null, production: null, industry: null, shipyard_capacity: null, city_allocation: null, pending_industry: null },
    ],
  } }));
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  await expect(map.getByRole('button', { name: /Edit Shipyard at Haven: 0 built · 192 capacity/ })).toBeVisible();
  await expect(map.getByRole('group', { name: 'Facilities at Foreign' })).toHaveCount(0);
});
