import { expect, test } from '@playwright/test';

test('queue and cancel an industry upgrade from a planet', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const system = { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: { alloy: 50, energy_crystals: 10, intelligent_arrays: 5 }, production: { alloy: 4, energy_crystals: 0, intelligent_arrays: 0 }, industry: { '1': 2, '2': 0 }, city_allocation: [5, 0, 0], pending_industry: {}, pending_industry_changes: [] as object[] };
  const galaxy = { empire_id: '1', round: 1, trade_routes: [], systems: [system], industry_options: [
    { id: '1', name: 'Basic Alloy Factory', researched: true, cost_credits: 1000, cost_alloy: 100, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
    { id: '2', name: 'Advanced Alloy Factory', researched: true, cost_credits: 2000, cost_alloy: 200, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/demo/production', (route) => route.fulfill({ json: { ship_designs: [{ id: '1', name: 'Scout', researched: true }], regiments: [{ id: '1', name: 'Infantry', researched: true }], orders: [] } }));
  await page.route('**/api/v1/demo/market', (route) => route.fulfill({ json: { prices: { AL: 1, EC: 2, IA: 3 }, orders: [], history: [] } }));
  await page.route('**/api/v1/demo/systems/1/industry/1/change', (route) => {
    const body = route.request().postDataJSON();
    system.pending_industry_changes = body.amount ? [{ source_id: '1', target_id: body.target_id, amount: body.amount }] : [];
    return route.fulfill({ json: galaxy });
  });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('50 stored');
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Industry' }).click();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await expect(industry.getByRole('columnheader', { name: 'Basic' })).toBeVisible();
  await expect(industry.getByRole('button', { name: 'Basic Alloy Factory: 2 built' })).toBeVisible();
  await industry.getByRole('button', { name: 'Add 5 queued amount' }).click();
  await industry.getByRole('button', { name: 'Remove 1 queued amount' }).click();
  await expect(industry.getByLabel('Queued amount', { exact: true })).toHaveValue('4');
  await industry.getByRole('button', { name: 'Remove 10 queued amount' }).click();
  await expect(industry.getByLabel('Queued amount', { exact: true })).toHaveValue('0');
  await industry.getByRole('button', { name: 'Upgrade to Advanced Alloy Factory' }).click();
  await expect(industry).toContainText('1 Basic Alloy Factory → Advanced Alloy Factory');
  await industry.getByRole('button', { name: 'Cancel industry change' }).click();
  await expect(industry).not.toContainText('1 Basic Alloy Factory → Advanced Alloy Factory');
  const nav = page.getByRole('navigation', { name: 'Planet management sections' });
  await nav.getByRole('button', { name: 'City' }).click();
  const city = page.getByRole('region', { name: 'City production' });
  await expect(city).toBeVisible();
  await city.getByRole('button', { name: 'Remove one city from Alloy' }).click();
  await city.getByRole('button', { name: 'Add one city to Energy Crystals' }).click();
  await expect(city.getByLabel('Alloy', { exact: true })).toHaveValue('4');
  await expect(city.getByLabel('Energy Crystals', { exact: true })).toHaveValue('1');
  await nav.getByRole('button', { name: 'Shipyard' }).click();
  await expect(page.getByLabel('Planet', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('Operation')).toHaveValue('Add Ship');
  await nav.getByRole('button', { name: 'Military' }).click();
  await expect(page.getByLabel('Operation')).toHaveValue('Add Regiment');
  await nav.getByRole('button', { name: 'Market' }).click();
  await expect(page.getByLabel('Planet', { exact: true })).toHaveValue('1');
  await expect(page.getByText('Current prices · Alloy 1 · Crystals 2 · Arrays 3')).toBeVisible();
});
