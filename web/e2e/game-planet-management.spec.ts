import { expect, test } from '@playwright/test';

test('open planet management and inspect all facilities and inbound trade', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const options = [
    { id: '1', name: 'Basic Alloy Factory', researched: true, cities: 1 },
    { id: '31', name: 'Basic Shipyard', researched: true, cities: 1 },
    { id: '40', name: 'Basic Research Center', researched: true, cities: 1 },
  ];
  const base = { x: 1, y: 1, owner_id: '1', cities: 40, connections: ['2'], resources: { alloy: 10, energy_crystals: 20, intelligent_arrays: 30 }, production: { alloy: 2, energy_crystals: 0, intelligent_arrays: 0 }, industry: { '1': 18, '31': 2, '40': 15 }, industry_cities_used: 35, city_allocation: [40, 0, 0], pending_industry: {}, pending_industry_changes: [], stationary_ships: 3, stationary_regiments: 2, orbit_ships: [], enemy_ships: [] };
  const routes = [
    { id: '2-1-REG', from_system: '2', to_system: '1', kind: 'REG', one_time: false, alloy: 100, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
    { id: '1-2-REG', from_system: '1', to_system: '2', kind: 'REG', one_time: true, alloy: 0, energy_crystals: 50, intelligent_arrays: 0, can_cancel: true },
  ];
  const galaxy = { empire_id: '1', round: 9, industry_options: options, trade_routes: routes, unit_movements: [], systems: [{ ...base, id: '1', name: 'Haven' }, { ...base, id: '2', name: 'Port', x: 2, connections: ['1'], industry: {}, stationary_ships: 0, stationary_regiments: 0 }] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  const selected = page.getByRole('region', { name: 'Selected system' });
  await expect(selected).toContainText('35 facilities');
  await expect(selected).toContainText('3 of your ships');
  await expect(selected).toContainText('1 incoming / 1 outgoing trade routes');
  await selected.getByRole('button', { name: 'Manage planet' }).click();
  const facilities = page.getByRole('region', { name: 'Planet facilities' });
  await expect(facilities).toContainText('Basic Alloy Factory');
  await expect(facilities).toContainText('Basic Research Center');
  await expect(facilities).toContainText('Basic Shipyard');
  await expect(page.getByText(/City assignments choose/)).toBeVisible();
  await facilities.getByRole('button', { name: /Basic Research Center/ }).click();
  await expect(page.getByRole('region', { name: 'Build industry' }).getByRole('combobox').first()).toHaveValue('40');
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  const trade = page.getByRole('region', { name: 'Planet trade routes' });
  await expect(trade).toContainText('From Port · 100 Alloy');
  await expect(trade).toContainText('To Port · 0 Alloy · 50 Crystals');
  await trade.getByRole('button', { name: 'Details for route from Port to Haven' }).click();
  await expect(trade.getByRole('region', { name: 'Selected trade route' })).toContainText('Port → Haven');
});
