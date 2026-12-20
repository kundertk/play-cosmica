import { expect, test } from '@playwright/test';

test('inspect ships and assign a captain', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, industry_options: [], trade_routes: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [{ id: 'r1', name: 'Marines', kind: 'regiment', from_system: '1', to_system: '1', unit_type: 'Infantry', strength: 90, rank: 'Trained', experience: 100 }] }));
  const state = { captains: [{ id: 'a', name: 'Rowan', rank: 'Captain', experience: 2500, ship_id: '1' }, { id: 'b', name: 'Vale', rank: 'Commander', experience: 4000, ship_id: '2' }, { id: 'c', name: 'Orion', rank: 'Ensign', experience: 50, ship_id: '' }], ships: [
    { id: '1', name: 'Resolute', design: 'Cruiser', system_id: '1', destination_id: '1', captain_id: 'a', structure: 80, max_structure: 100 },
    { id: '2', name: 'Vigilant', design: 'Frigate', system_id: '1', destination_id: '1', captain_id: 'b', structure: 100, max_structure: 100 },
  ] };
  await page.route('**/api/v1/demo/command**', (route) => {
    if (route.request().url().endsWith('/assignment')) { state.ships[0]!.captain_id = 'b'; state.ships[1]!.captain_id = 'a'; state.captains[0]!.ship_id = '2'; state.captains[1]!.ship_id = '1'; }
    return route.fulfill({ json: state });
  });
  await page.goto('/game-demo/command');
  const ship = page.getByRole('article').filter({ hasText: 'Resolute' });
  await expect(ship).toContainText('Captain Rowan');
  const roster = page.getByRole('region', { name: 'Captain roster' });
  await expect(roster).toContainText('Ensign Orion · 50 XP · Unassigned');
  await expect(ship.getByRole('combobox', { name: 'Assign captain' }).getByRole('option', { name: /Orion/ })).toBeDisabled();
  await ship.getByRole('combobox', { name: 'Assign captain' }).selectOption('b');
  await expect(ship).toContainText('Commander Vale');
  await expect(page.getByText('Command updated.')).toBeVisible();
  await expect(page.getByText('Infantry · 90% strength')).toBeVisible();
});

test('show the captain roster even when there are no ships', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { systems: [] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/demo/command', (route) => route.fulfill({ json: { ships: [], captains: [{ id: 'a', name: 'Ace', rank: 'Captain', experience: 200, ship_id: '' }] } }));
  await page.goto('/game-demo/command');
  await expect(page.getByText('No ships available.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Captain roster' })).toContainText('Captain Ace · 200 XP · Unassigned');
});
