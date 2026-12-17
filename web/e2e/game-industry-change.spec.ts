import { expect, test } from '@playwright/test';

test('queue and cancel an industry upgrade from a planet', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const system = { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: { '1': 2, '2': 0 }, city_allocation: null, pending_industry: {}, pending_industry_changes: [] as object[] };
  const galaxy = { empire_id: '1', round: 1, trade_routes: [], systems: [system], industry_options: [
    { id: '1', name: 'Basic Alloy Factory', researched: true, cost_credits: 1000, cost_alloy: 100, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
    { id: '2', name: 'Advanced Alloy Factory', researched: true, cost_credits: 2000, cost_alloy: 200, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/demo/systems/1/industry/1/change', (route) => {
    const body = route.request().postDataJSON();
    system.pending_industry_changes = body.amount ? [{ source_id: '1', target_id: body.target_id, amount: body.amount }] : [];
    return route.fulfill({ json: galaxy });
  });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await industry.getByRole('button', { name: 'Upgrade to Advanced Alloy Factory' }).click();
  await expect(industry).toContainText('1 Basic Alloy Factory → Advanced Alloy Factory');
  await industry.getByRole('button', { name: 'Cancel industry change' }).click();
  await expect(industry).not.toContainText('1 Basic Alloy Factory → Advanced Alloy Factory');
});
