import { expect, test } from '@playwright/test';

test('queue and cancel regiment production', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, industry_options: [], trade_routes: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  let orders: object[] = [];
  await page.route('**/api/v1/demo/production**', (route) => {
    if (route.request().url().endsWith('/preview')) return route.fulfill({ json: { credits: 30, alloy: 40, energy_crystals: 5, intelligent_arrays: 2, shipyard_used: 0, shipyard_available: 0, military_used: 200, military_available: 500 } });
    if (route.request().method() === 'POST') orders = [{ id: '1', system_id: '1', operation: 'Add Regiment', value: '2-1' }];
    if (route.request().method() === 'DELETE') orders = [];
    return route.fulfill({ json: { ship_designs: [], regiments: [{ id: '1', name: 'Infantry', researched: true }], orders } });
  });
  await page.goto('/game-demo/production');
  await page.getByLabel('Operation').selectOption('Add Regiment');
  await page.getByRole('button', { name: 'Add 1 quantity' }).click();
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('2');
  await page.getByRole('button', { name: 'Preview cost' }).click();
  await expect(page.getByLabel('Production cost preview')).toContainText('Military capacity 200 of 500 available');
  await page.getByLabel('Quantity', { exact: true }).fill('3');
  await expect(page.getByLabel('Production cost preview')).toHaveCount(0);
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Queue order' }).click();
  await expect(page.getByText('Haven · Add Regiment · 2-1')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('No production orders.')).toBeVisible();
});
