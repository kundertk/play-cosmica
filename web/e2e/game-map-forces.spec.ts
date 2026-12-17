import { expect, test } from '@playwright/test';

test('show stationed forces and movement orders on the galaxy map', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, trade_routes: [], industry_options: [], unit_movements: [
    { from_system: '1', to_system: '2', kind: 'ship', count: 2 },
    { from_system: '1', to_system: '2', kind: 'regiment', count: 3 },
  ], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], stationary_ships: 4, stationary_regiments: 2, resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '2', cities: 3, connections: ['1'], stationary_ships: 0, stationary_regiments: 0, resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
  ] } }));
  await page.goto('/game-demo');
  await expect(page.getByLabel('4 ships stationed')).toBeVisible();
  await expect(page.getByLabel('2 regiments stationed')).toBeVisible();
  await expect(page.getByRole('img', { name: '2 ships ordered from Haven to Port' })).toBeVisible();
  await expect(page.getByRole('img', { name: '3 regiments ordered from Haven to Port' })).toBeVisible();
});
