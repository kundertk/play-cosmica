import { expect, test } from '@playwright/test';

test('select all units and choose their destination on the planet map', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '3', name: 'Farpoint', x: 3, y: 3, owner_id: '0', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
    { id: '4', name: 'Distant', x: 4, y: 4, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] };
  const ships = [
    { id: 's1', name: 'Resolute', kind: 'ship', from_system: '1', to_system: '1', unit_type: 'Scout', strength: 95 },
    { id: 's2', name: 'Vigilant', kind: 'ship', from_system: '1', to_system: '1' },
    { id: 'r1', name: 'Marines', kind: 'regiment', from_system: '1', to_system: '1' },
  ];
  const requests: { kind: string; unit_ids: string[]; destination: string | null }[] = [];
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: ships }));
  await page.route('**/api/v1/demo/command', (route) => route.fulfill({ json: { ships: [{ id: 's1', captain_id: 'c1' }], captains: [{ id: 'c1', name: 'Ace', rank: 'Captain' }] } }));
  await page.route('**/api/v1/demo/units/movement-preview', (route) => route.fulfill({ json: [
    { id: '1', status: 'invalid', reason: 'This is the starting system.', connected: false, warp_cost: null, arrival_round: 2 },
    { id: '2', status: 'valid', reason: null, connected: true, warp_cost: 0, arrival_round: 2 },
    { id: '3', status: 'unknown', reason: 'Gate capacity is unknown; attempt the order to check.', connected: false, warp_cost: 2, arrival_round: 2 },
    { id: '4', status: 'invalid', reason: 'Not enough Warp Capacity Points (2 required).', connected: false, warp_cost: null, arrival_round: 2 },
  ] }));
  await page.route('**/api/v1/demo/units/movement', (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.destination === '3') return route.fulfill({ status: 400, json: { error: { code: 'invalid_move', message: 'Not enough Warp Capacity Points to move Ships' } } });
    for (const unit of ships) if (body.unit_ids.includes(unit.id)) unit.to_system = body.destination ?? unit.from_system;
    return route.fulfill({ json: ships });
  });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Units' }).click();
  const units = page.getByRole('region', { name: 'Unit movement' });
  await expect(units).toContainText('Resolute · Scout · 95% condition · Captain Ace');
  await expect(units.getByRole('button', { name: 'Choose destination on map' })).toBeDisabled();
  await units.getByRole('button', { name: 'Select all' }).click();
  await expect(units.getByLabel('Destination').getByRole('option', { name: 'Port · connected' })).toHaveCount(1);
  const unknown = units.getByLabel('Destination').getByRole('option', { name: 'Farpoint · Neutral · gate capacity unknown' });
  await expect(unknown).toBeEnabled();
  await units.getByLabel('Destination').selectOption('3');
  await expect(units.getByRole('button', { name: 'Move selected' })).toBeEnabled();
  await expect(units).toContainText('Required warp capacity: 2 at each end.');
  await expect(units.getByLabel('Destination').getByRole('option', { name: /Distant · unavailable/ })).toBeDisabled();
  await units.getByLabel('Destination').selectOption('2');
  await expect(units).toContainText('Connected route · no warp-gate capacity required.');
  await expect(units.getByLabel('Resolute')).toBeChecked();
  await expect(units.getByLabel('Vigilant')).toBeChecked();
  await units.getByRole('button', { name: 'Move selected' }).click();
  expect(requests.at(-1)).toEqual({ kind: 'ship', unit_ids: ['s1', 's2'], destination: '2' });
  await units.getByRole('button', { name: 'Select all' }).click();
  await units.getByRole('button', { name: 'Clear selection' }).click();
  await expect(units.getByLabel('Resolute')).not.toBeChecked();
  await units.getByRole('button', { name: 'Select all' }).click();
  await units.getByRole('button', { name: 'Choose destination on map' }).click();
  const map = page.getByRole('region', { name: 'Galaxy map in planet view' });
  await expect(map.getByRole('button', { name: 'Select Distant as unit destination' })).toHaveAttribute('aria-disabled', 'true');
  await expect(map.getByRole('button', { name: 'Select Port as unit destination' })).toHaveAttribute('data-movement-status', 'valid');
  await map.getByRole('button', { name: 'Select Farpoint as unit destination' }).click();
  await expect(units.getByLabel('Destination')).toHaveValue('3');
  await expect(units.getByRole('alert')).toContainText('Not enough Warp Capacity');
  expect(requests).toHaveLength(2);
  await units.getByRole('button', { name: 'Choose destination on map' }).click();
  await map.getByRole('button', { name: 'Select Port as unit destination' }).click();
  await expect(units).toContainText('Updated: Haven → Port.');
  expect(requests.at(-1)).toEqual({ kind: 'ship', unit_ids: ['s1', 's2'], destination: '2' });
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  await units.getByLabel('Unit type').selectOption('regiment');
  await units.getByRole('button', { name: 'Select all' }).click();
  await expect(units.getByLabel('Marines')).toBeChecked();
  await units.getByRole('button', { name: 'Choose destination on map' }).click();
  await page.keyboard.press('Escape');
  await expect(map.getByRole('button', { name: 'Warp to Port' })).toBeVisible();
});

test('edit and cancel a fleet movement from its minimap marker', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [
    { from_system: '1', to_system: '2', kind: 'ship', count: 2 },
  ], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2', '3'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '3', name: 'Outpost', x: 3, y: 3, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] };
  const ships = [
    { id: 's1', name: 'Resolute', kind: 'ship', from_system: '1', to_system: '2' },
    { id: 's2', name: 'Vigilant', kind: 'ship', from_system: '1', to_system: '2' },
    { id: 's3', name: 'Guard', kind: 'ship', from_system: '1', to_system: '1' },
  ];
  const requests: { kind: string; unit_ids: string[]; destination: string | null }[] = [];
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: ships }));
  await page.route('**/api/v1/demo/units/movement-preview', (route) => route.fulfill({ json: galaxy.systems.map((system) => ({ id: system.id, status: system.id === '1' ? 'invalid' : 'valid', reason: system.id === '1' ? 'This is the starting system.' : null, connected: system.id !== '1', warp_cost: system.id === '1' ? null : 0, arrival_round: 2 })) }));
  await page.route('**/api/v1/demo/units/movement', (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    for (const unit of ships) if (body.unit_ids.includes(unit.id)) unit.to_system = body.destination ?? unit.from_system;
    galaxy.unit_movements = body.destination ? [{ from_system: '1', to_system: body.destination, kind: 'ship', count: 2 }] : [];
    return route.fulfill({ json: ships });
  });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Port/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const map = page.getByRole('region', { name: 'Galaxy map in planet view' });
  await map.getByRole('button', { name: '2 ships ordered from Haven to Port' }).click();
  await expect(map.getByRole('button', { name: 'Haven, current planet' })).toHaveAttribute('data-order-endpoint', 'source');
  await expect(map.getByRole('button', { name: 'Warp to Port' })).toHaveAttribute('data-order-endpoint', 'destination');
  await expect(map.getByTestId('selected-order-link')).toBeAttached();
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  const units = page.getByRole('region', { name: 'Unit movement' });
  await expect(units).toContainText('Editing 2 ships moving to Port.');
  await expect(units.getByLabel(/Resolute/)).toBeChecked();
  await expect(units.getByLabel(/Vigilant/)).toBeChecked();
  await expect(units.getByLabel('Guard')).not.toBeChecked();
  await units.getByRole('button', { name: 'Choose destination on map' }).click();
  await map.getByRole('button', { name: 'Select Outpost as unit destination' }).click();
  await expect(units).toContainText('Updated: Haven → Outpost.');
  expect(requests.at(-1)).toEqual({ kind: 'ship', unit_ids: ['s1', 's2'], destination: '3' });
  await map.getByRole('button', { name: '2 ships ordered from Haven to Outpost' }).click();
  await expect(units.getByLabel(/Resolute/)).toBeChecked();
  await units.getByRole('button', { name: 'Cancel movement' }).click();
  await expect(units).toContainText('Cancelled: movement order.');
  await expect(map.getByTestId('selected-order-link')).toHaveCount(0);
  expect(requests.at(-1)).toEqual({ kind: 'ship', unit_ids: ['s1', 's2'], destination: null });
});

test('inspect stationed ships and regiments from map symbols', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], stationary_ships: 1, stationary_regiments: 1, resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [
    { id: 's1', name: 'Resolute', kind: 'ship', from_system: '1', to_system: '1' },
    { id: 'r1', name: 'Marines', kind: 'regiment', from_system: '1', to_system: '1' },
  ] }));
  await page.route('**/api/v1/demo/units/movement-preview', (route) => route.fulfill({ json: [
    { id: '1', status: 'invalid', reason: 'This is the starting system.', connected: false, warp_cost: null, arrival_round: 2 },
    { id: '2', status: 'valid', reason: null, connected: true, warp_cost: 0, arrival_round: 2 },
  ] }));
  const orders: unknown[] = [];
  await page.route('**/api/v1/demo/units/movement', (route) => { orders.push(route.request().postDataJSON()); return route.fulfill({ json: [] }); });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: 'Inspect ships at Haven' }).click();
  await expect(page.getByRole('button', { name: 'Inspect ships at Haven' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^Haven/ })).not.toHaveAttribute('aria-pressed', 'true');
  const units = page.getByRole('region', { name: 'Unit movement' });
  await expect(units.getByLabel('Resolute')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Map unit orders' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toHaveCount(0);
  await page.getByRole('heading', { name: 'Galaxy map' }).click();
  await expect(page.getByRole('complementary', { name: 'Map unit orders' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Inspect ships at Haven' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Inspect regiments at Haven' }).click();
  await expect(page.getByRole('button', { name: 'Inspect regiments at Haven' })).toHaveAttribute('aria-pressed', 'true');
  await expect(units.getByLabel('Unit type')).toHaveValue('regiment');
  await expect(units.getByLabel('Marines')).toBeVisible();
  await units.getByRole('button', { name: 'Select all' }).click();
  await units.getByRole('button', { name: 'Choose destination on map' }).click();
  await page.getByRole('button', { name: 'Select Port as unit destination' }).click();
  await expect(units).toContainText('Queued: Haven → Port.');
  expect(orders).toEqual([{ kind: 'regiment', unit_ids: ['r1'], destination: '2' }]);
  await page.getByRole('complementary', { name: 'Map unit orders' }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Inspect regiments at Haven' }).click();
  await expect(page.getByRole('region', { name: 'Unit movement' }).getByLabel('Marines')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unit movement' }).getByRole('alert')).toHaveCount(0);
  expect(orders).toHaveLength(1);
});
