import { expect, test } from '@playwright/test';

test('queue and cancel an industry upgrade from a planet', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  page.on('dialog', (dialog) => dialog.accept());
  let cityRequests = 0;
  let industryRequests = 0;
  const system = { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: { alloy: 500, energy_crystals: 10, intelligent_arrays: 5 }, production: { alloy: 4, energy_crystals: 0, intelligent_arrays: 0 }, industry: { '1': 2, '2': 0 }, city_allocation: [5, 0, 0], city_allocation_draft: null as number[] | null, pending_industry: {}, pending_industry_changes: [] as object[] };
  const galaxy = { empire_id: '1', round: 1, trade_routes: [], systems: [system], industry_options: [
    { id: '1', name: 'Basic Alloy Factory', researched: true, cost_credits: 1000, cost_alloy: 100, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
    { id: '2', name: 'Advanced Alloy Factory', researched: true, cost_credits: 2000, cost_alloy: 200, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/demo/production', (route) => route.fulfill({ json: { ship_designs: [{ id: '1', name: 'Scout', researched: true }], regiments: [{ id: '1', name: 'Infantry', researched: true }], orders: [] } }));
  await page.route('**/api/v1/demo/market', (route) => route.fulfill({ json: { prices: { AL: 1, EC: 2, IA: 3 }, orders: [], history: [] } }));
  await page.route('**/api/v1/demo/systems/1/industry/1/change', (route) => {
    industryRequests++;
    const body = route.request().postDataJSON();
    system.pending_industry_changes = body.amount ? [{ source_id: '1', target_id: body.target_id, amount: body.amount }] : [];
    return route.fulfill({ json: galaxy });
  });
  await page.route('**/api/v1/demo/systems/1/city-allocation', (route) => { cityRequests++; const body = route.request().postDataJSON(); system.city_allocation_draft = [body.alloy, body.energy_crystals, body.intelligent_arrays]; if (system.city_allocation_draft.reduce((a, b) => a + b, 0) === system.cities) system.city_allocation = [...system.city_allocation_draft]; return route.fulfill({ json: galaxy }); });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('500 stored');
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Industry' }).click();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await expect(industry.getByRole('columnheader', { name: 'Basic' })).toBeVisible();
  await expect(industry.getByRole('button', { name: 'Basic Alloy Factory: 2 built' })).toBeVisible();
  await industry.getByRole('button', { name: 'Basic Alloy Factory: 2 built' }).click();
  await page.getByRole('button', { name: 'Decrease Basic Alloy Factory total' }).click();
  await page.getByRole('button', { name: 'Decrease Basic Alloy Factory total' }).click();
  await page.getByRole('button', { name: 'Increase Basic Alloy Factory total' }).click();
  await industry.getByRole('button', { name: 'Advanced Alloy Factory: 0 built' }).click();
  await expect.poll(() => industryRequests).toBe(1);
  await page.getByRole('button', { name: 'Increase Advanced Alloy Factory total' }).click();
  await expect(industry).toContainText('1 Basic Alloy Factory → Advanced Alloy Factory');
  await industry.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(industry).not.toContainText('1 Basic Alloy Factory → Advanced Alloy Factory');
  const nav = page.getByRole('navigation', { name: 'Planet management sections' });
  await nav.getByRole('button', { name: 'City' }).click();
  const city = page.getByRole('region', { name: 'City production' });
  await expect(city).toBeVisible();
  await city.getByRole('button', { name: 'Decrease Alloy cities' }).click();
  await expect(city).toContainText('1 unassigned');
  await city.getByRole('button', { name: 'Increase Energy Crystals cities' }).click();
  await expect.poll(() => cityRequests).toBe(1);
  expect(system.city_allocation).toEqual([4, 1, 0]);
  await expect(city.getByRole('spinbutton', { name: 'Alloy cities' })).toHaveValue('4');
  await expect(city.getByRole('spinbutton', { name: 'Energy Crystals cities' })).toHaveValue('1');
  await nav.getByRole('button', { name: 'Shipyard' }).click();
  await expect(page.getByLabel('Planet', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('Operation')).toHaveValue('Add Ship');
  await nav.getByRole('button', { name: 'Military' }).click();
  await expect(page.getByLabel('Operation')).toHaveValue('Add Regiment');
  await nav.getByRole('button', { name: 'Market' }).click();
  await expect(page.getByLabel('Planet', { exact: true })).toHaveValue('1');
  await expect(page.getByText('Current prices · Alloy 1 · Crystals 2 · Arrays 3')).toBeVisible();
});

test('industry increase is blocked when released cities have already been reserved', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, trade_routes: [], unit_movements: [], systems: [{
    id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, industry_cities_used: 5,
    connections: [], resources: { alloy: 1000, energy_crystals: 1000, intelligent_arrays: 1000 },
    production: { alloy: 0, energy_crystals: 0, intelligent_arrays: 0 }, industry: { '1': 2, '2': 0 },
    city_allocation: [5, 0, 0], pending_industry: {}, pending_industry_changes: [{ source_id: '1', target_id: null, amount: 1 }], enemy_ships: [], orbit_ships: [], stationary_ships: 0, stationary_regiments: 0,
  }], industry_options: [
    { id: '1', name: 'Basic Alloy Factory', researched: true, cost_credits: 1000, cost_alloy: 100, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
    { id: '2', name: 'Advanced Alloy Factory', researched: true, cost_credits: 2000, cost_alloy: 200, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Industry' }).click();
  await page.getByRole('button', { name: 'Basic Alloy Factory: 2 built' }).click();
  await expect(page.getByText('Needs 1 free city; 0 available.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Increase Basic Alloy Factory total' })).toBeDisabled();
  await page.getByRole('button', { name: 'Advanced Alloy Factory: 0 built' }).click();
  await expect(page.getByRole('button', { name: 'Increase Advanced Alloy Factory total' })).toBeDisabled();
});

test('live industry controls finish from the order response without waiting for a map reload', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', is_admin: false } }));
  await page.route('**/api/v1/games/test', (route) => route.fulfill({ json: { id: 'test', kind: 'galaxy', state: 'running', round: 1, round_ends_at: null, players: [{ is_you: true, ready: false }] } }));
  await page.route('**/api/v1/games/test/battles', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/games/test/diplomacy', (route) => route.fulfill({ json: { credits: 100000, empires: [] } }));
  await page.route('**/api/v1/games/test/production', (route) => route.fulfill({ json: { orders: [] } }));
  let queued = 0;
  let slowReload = false;
  const map = () => ({ empire_id: '1', round: 1, trade_routes: [], unit_movements: [], industry_options: [{ id: '1', name: 'Basic Alloy Factory', researched: true, cities: 1, cost_credits: 100, cost_alloy: 10, cost_energy_crystals: 0, cost_intelligent_arrays: 0 }], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, industry_cities_used: queued, connections: [], resources: { alloy: 100, energy_crystals: 0, intelligent_arrays: 0 }, production: { alloy: 0, energy_crystals: 0, intelligent_arrays: 0 }, industry: { '1': 0 }, pending_industry: queued ? { '1': queued } : {}, pending_industry_changes: [], city_allocation: [5, 0, 0], enemy_ships: [], orbit_ships: [], stationary_ships: 0, stationary_regiments: 0 },
  ] });
  await page.route('**/api/v1/games/test/map', async (route) => { if (slowReload) await new Promise((resolve) => setTimeout(resolve, 5000)); return route.fulfill({ json: map() }); });
  await page.route('**/api/v1/games/test/systems/1/industry/1', (route) => { queued = route.request().postDataJSON().amount; slowReload = true; return route.fulfill({ json: map() }); });
  await page.goto('/games/test/galaxy');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Industry' }).click();
  await page.getByRole('button', { name: 'Basic Alloy Factory: 0 built' }).click();
  await page.getByRole('button', { name: 'Increase Basic Alloy Factory total' }).click();
  await expect(page.getByText('Queued for next turn.', { exact: true })).toBeVisible({ timeout: 3000 });
  await expect(page.getByRole('button', { name: 'Increase Basic Alloy Factory total' })).toBeEnabled();
  expect(queued).toBe(1);
});
