import { expect, test } from '@playwright/test';

test('show stationed forces and movement orders on the galaxy map', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, trade_routes: [], industry_options: [], unit_movements: [
    { from_system: '1', to_system: '2', kind: 'ship', count: 2 },
    { from_system: '1', to_system: '2', kind: 'regiment', count: 3 },
  ], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], stationary_ships: 4, stationary_regiments: 2, orbit_ships: Array.from({ length: 4 }, () => ({ hull: 'SCT', size: 'small' })), resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '2', cities: 3, connections: ['1'], stationary_ships: 0, stationary_regiments: 0, resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
  ] } }));
  await page.goto('/game-demo');
  await expect(page.getByLabel('4 ships stationed')).toBeVisible();
  await expect(page.getByLabel('4 ships stationed').locator('svg.lucide-rocket')).toBeVisible();
  const globe = await page.getByRole('button', { name: /Haven 5 cities/ }).locator('.planet-map-globe').boundingBox();
  const ships = await page.getByRole('button', { name: 'Inspect ships at Haven' }).boundingBox();
  expect(ships!.x).toBeGreaterThanOrEqual(globe!.x + globe!.width - 1);
  await expect(page.getByLabel('2 regiments stationed')).toBeVisible();
  await page.getByRole('button', { name: '2 movement orders' }).click();
  await expect(page.getByRole('button', { name: '2 ships ordered from Haven to Port' })).toBeVisible();
  await expect(page.getByRole('button', { name: '3 regiments ordered from Haven to Port' })).toBeVisible();
  await page.getByRole('button', { name: /Haven 5 cities/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const horizon = page.getByRole('region', { name: 'Haven horizon' });
  await expect(horizon).toContainText('4 ships in orbit');
  await expect(horizon.locator('canvas')).toHaveAttribute('data-orbit-models', '4');
  await horizon.getByRole('button', { name: 'Expand planet view' }).click();
  const size = await horizon.boundingBox();
  expect(size!.height).toBeGreaterThan(page.viewportSize()!.height - 2);
  const firstFrame = await horizon.locator('canvas').screenshot();
  await page.waitForTimeout(800);
  const secondFrame = await horizon.locator('canvas').screenshot();
  expect(firstFrame.equals(secondFrame)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(horizon.getByRole('button', { name: 'Expand planet view' })).toBeVisible();
});

test('show the observed fleet bombarding a neutral planet', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 1, trade_routes: [], industry_options: [], unit_movements: [], systems: [
      { id: '1', name: 'Neutral', x: 1, y: 1, owner_id: '0', cities: 5, connections: [], stationary_ships: 2, stationary_regiments: 0, orbit_ships: [{ hull: 'SCT', size: 'small' }, { hull: 'SCT', size: 'small' }], enemy_ships: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
    ],
  } }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /Neutral 5 cities/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const horizon = page.getByRole('region', { name: 'Neutral horizon' });
  await expect(horizon.locator('canvas')).toHaveAttribute('data-orbit-models', '2');
  await expect(horizon.locator('canvas')).toHaveAttribute('data-bombardment-sources', '2');
  await expect(page.getByRole('complementary', { name: 'Planet management' })).toContainText('Bombardment shown for illustration.');
});
