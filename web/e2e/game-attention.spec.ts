import { expect, test } from '@playwright/test';

test('current planet attention can be inspected and dismissed', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, research_points_available: 0, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, industry_cities_used: 3, shipyard_capacity: 0, enemy_ships: [], orbit_ships: [], connections: ['2'], resources: null, production: null, industry: {}, pending_industry: {}, city_allocation: null },
    { id: '2', name: 'Frontier', x: 2, y: 2, owner_id: '1', cities: 5, industry_cities_used: 5, shipyard_capacity: 0, enemy_ships: [{ count: 2, hull: 'Scout', empire_id: '2' }], orbit_ships: [], connections: ['1'], resources: null, production: null, industry: {}, pending_industry: {}, city_allocation: null },
  ] } }));
  await page.goto('/game-demo');
  await expect(page.locator('[data-system-id="1"]')).toHaveAttribute('data-attention', 'idle');
  await expect(page.locator('[data-system-id="2"]')).toHaveAttribute('data-attention', 'threat');
  await page.getByText('Planet attention', { exact: false }).click();
  await expect(page.getByRole('button', { name: 'Haven: 2 cities have no facility' })).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss Haven attention' }).click();
  await expect(page.locator('[data-system-id="1"]')).not.toHaveAttribute('data-attention', 'idle');
  await page.reload();
  await expect(page.locator('[data-system-id="1"]')).not.toHaveAttribute('data-attention', 'idle');
  await page.getByText('Planet attention', { exact: false }).click();
  await page.getByRole('button', { name: 'Frontier: 2 enemy ships in orbit' }).click();
  await expect(page.getByRole('region', { name: 'Frontier horizon' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Frontier: 2 enemy ships in orbit' })).toBeVisible();
  await page.getByRole('button', { name: 'Galaxy map', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Frontier: 2 enemy ships in orbit' })).toBeVisible();
  await page.reload();
  await page.getByText('Planet attention', { exact: false }).click();
  await expect(page.getByRole('button', { name: 'Frontier: 2 enemy ships in orbit' })).toBeVisible();
});
