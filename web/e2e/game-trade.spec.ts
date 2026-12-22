import { expect, test } from '@playwright/test';

test('create and cancel a shared trade route on the map', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [] as object[], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: { alloy: 1000, energy_crystals: 1000, intelligent_arrays: 1000 }, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 3, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/trade**', (route) => {
    if (route.request().method() === 'PUT') galaxy.trade_routes = [{ id: '1-2-REG', from_system: '1', to_system: '2', kind: 'REG', one_time: true, alloy: 10, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true }];
    else galaxy.trade_routes = [];
    return route.fulfill({ json: galaxy });
  });
  await page.route('**/api/v1/demo/trade/preview', (route) => route.fulfill({ json: { status: 'available', systems: ['1', '2'], hops: ['connection'] } }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('region', { name: 'Selected system' }).getByRole('button', { name: 'Trade' }).click();
  await expect(page.getByRole('complementary', { name: 'Create trade route' })).toBeVisible();
  await page.getByRole('heading', { name: 'Galaxy map' }).click();
  await expect(page.getByRole('complementary', { name: 'Create trade route' })).toHaveCount(0);
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  const planetTrade = page.getByRole('region', { name: 'Planet trade routes' });
  await expect(planetTrade).toContainText('No outgoing routes');
  await planetTrade.getByRole('combobox', { name: 'Schedule' }).selectOption('one-time');
  await planetTrade.getByRole('spinbutton', { name: 'Amount' }).fill('10');
  await planetTrade.getByRole('button', { name: 'Choose destination on map' }).click();
  await page.getByRole('region', { name: 'Galaxy map in planet view' }).getByRole('button', { name: 'Select Port as trade destination' }).click();
  await expect(planetTrade).toContainText('To Port · 10 Alloy');
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  await page.getByRole('region', { name: 'Galaxy map in planet view' }).getByRole('button', { name: 'Trade route from Haven to Port' }).click();
  const detail = planetTrade.getByRole('region', { name: 'Selected trade route' });
  await expect(detail).toContainText('Haven → Port');
  await expect(detail).toContainText('10 Alloy');
  await detail.getByRole('button', { name: 'Cancel selected route' }).click();
  await expect(planetTrade).toContainText('No outgoing routes');
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  await planetTrade.getByRole('combobox', { name: 'Destination' }).selectOption('2');
  await expect(planetTrade.getByLabel('Trade path preview')).toContainText('Haven → Port · 1 hop');
  await planetTrade.getByRole('button', { name: 'Create trade route' }).click();
  await expect(planetTrade).toContainText('To Port · 10 Alloy');
  await page.getByRole('button', { name: 'Expand galaxy map' }).click();
  await page.getByRole('button', { name: 'Trade route from Haven to Port' }).click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toContainText('10 Alloy');
  await page.getByRole('heading', { name: 'Galaxy map' }).click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  await expect(planetTrade).toContainText('To Port · 10 Alloy');
  await planetTrade.getByRole('button', { name: 'Cancel route' }).click();
  await expect(planetTrade).toContainText('No outgoing routes');
  await page.getByRole('button', { name: 'Galaxy map', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trade route from Haven to Port' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  await planetTrade.getByRole('combobox', { name: 'Schedule' }).selectOption('one-time');
  await planetTrade.getByRole('spinbutton', { name: 'Amount' }).fill('42');
  await page.getByRole('region', { name: 'Galaxy map in planet view' }).getByRole('button', { name: 'Warp to Port' }).click();
  await expect(planetTrade.getByRole('combobox', { name: 'Schedule' })).toHaveValue('recurring');
  await expect(planetTrade.getByRole('spinbutton', { name: 'Amount' })).toHaveValue('100');
  await expect(planetTrade.getByRole('combobox', { name: 'Destination' })).toHaveValue('');
});

test('queue and cancel independent one-time shipments between the same planets', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.goto('/mockups/planet');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  await map.locator('.planet-map-node').filter({ hasText: 'Halcyon' }).click();
  const selected = page.getByRole('region', { name: 'Selected system' });
  async function send(resource: string, amount: string, schedule = 'one-time') {
    await selected.getByRole('button', { name: 'Trade' }).click();
    const form = page.getByRole('complementary', { name: 'Create trade route' });
    await form.getByRole('combobox', { name: 'Schedule' }).selectOption(schedule);
    await form.getByRole('combobox', { name: 'Resource' }).selectOption(resource);
    await form.getByRole('spinbutton', { name: 'Amount' }).fill(amount);
    await form.getByRole('button', { name: 'Select destination' }).click();
    await map.getByRole('button', { name: 'Select Vesper as trade destination' }).click();
    await expect(page.getByRole('status')).toContainText('Queued: trade from Halcyon to Vesper.');
  }
  await send('energy_crystals', '100');
  await send('intelligent_arrays', '50');
  await map.getByRole('button', { name: '2 trade routes' }).click();
  const list = map.getByRole('group', { name: 'Orders in stack' });
  await list.getByRole('button', { name: 'Trade route from Halcyon to Vesper', description: '100 Energy Crystals · One time' }).click();
  const details = page.getByRole('complementary', { name: 'Trade route details' });
  await expect(details).toContainText('100 Crystals');
  await details.getByRole('button', { name: 'Cancel route' }).click();
  await map.getByRole('button', { name: 'Trade route from Halcyon to Vesper' }).click();
  await expect(details).toContainText('50 Arrays');
  await send('energy_crystals', '10', 'recurring');
  await map.getByRole('button', { name: '2 trade routes' }).click();
  await expect(map.getByRole('button', { name: 'Trade route from Halcyon to Vesper', description: '10 Energy Crystals · Every turn' })).toBeVisible();
  await expect(map.getByRole('button', { name: 'Trade route from Halcyon to Vesper', description: '50 Intelligent Arrays · One time' })).toBeVisible();
});

test('create a multi-hop shipment and inspect its route and cargo', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [] as object[], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Relay', x: 2, y: 1, owner_id: '1', cities: 5, connections: ['1', '3'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '3', name: 'Frontier', x: 3, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/trade/preview', (route) => route.fulfill({ json: { status: 'available', systems: ['1', '2', '3'], hops: ['connection', 'warp'] } }));
  await page.route('**/api/v1/demo/trade', (route) => {
    const body = route.request().postDataJSON();
    galaxy.trade_routes = [{ id: 'multi', from_system: '1', to_system: '3', kind: body.kind, one_time: body.one_time,
      alloy: body.alloy, energy_crystals: body.energy_crystals, intelligent_arrays: body.intelligent_arrays, can_cancel: true,
      multi_hop: true, path: ['1', '2', '3'], status: 'queued', shipments: [{ current_system: '1', alloy: body.alloy,
        energy_crystals: body.energy_crystals, intelligent_arrays: body.intelligent_arrays, remaining_path: ['1', '2', '3'] }] }];
    return route.fulfill({ json: galaxy });
  });
  let cancellations = 0;
  await page.route('**/api/v1/demo/trade/multi', (route) => { cancellations++; galaxy.trade_routes = []; return route.fulfill({ json: galaxy }); });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  const trade = page.getByRole('region', { name: 'Planet trade routes' });
  await trade.getByRole('combobox', { name: 'Destination' }).selectOption('3');
  await expect(trade.getByLabel('Trade path preview')).toContainText('Haven → Relay → Frontier · 2 hops · at least 2 turns');
  await expect(trade).toContainText('Each hop takes one turn');
  await trade.getByRole('button', { name: 'Create trade route' }).click();
  const animatedRoute = page.locator('[data-multihop-route="multi"]');
  await expect(animatedRoute).toHaveAttribute('data-path', '1,2,3');
  await expect(animatedRoute.locator('path')).toHaveAttribute('d', /Q .* Q /);
  await expect(animatedRoute.locator('circle[data-traffic-resource="alloy"] animateMotion')).toHaveAttribute('repeatCount', 'indefinite');
  await trade.getByRole('button', { name: 'Details for route from Haven to Frontier' }).click();
  await expect(animatedRoute).toHaveAttribute('data-selected', 'true');
  await expect(animatedRoute.locator('path')).toHaveAttribute('data-selected', 'true');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(animatedRoute.locator('path')).toBeVisible();
  await expect(animatedRoute.locator('circle')).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const progress = trade.getByRole('region', { name: 'Shipment progress' });
  await expect(progress).toContainText('Route: Haven → Relay → Frontier');
  await expect(progress).toContainText('At Haven · 100 Alloy');
  await expect(progress).toContainText('at least 2 turns remaining');
  await trade.getByRole('button', { name: 'Cancel selected route' }).click();
  const confirmation = trade.getByRole('group', { name: 'Confirm route cancellation' });
  await expect(confirmation).toContainText('Cargo in transit will be left at its current planet');
  await confirmation.getByRole('button', { name: 'Keep route' }).click();
  expect(cancellations).toBe(0);
  await trade.getByRole('button', { name: 'Cancel selected route' }).click();
  await confirmation.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(trade).toContainText('Cancelled: trade route.');
  expect(cancellations).toBe(1);
});

test('one-time trades use the source stockpile in both map and planet views', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: { alloy: 0, energy_crystals: 51000.25, intelligent_arrays: 0 }, production: { alloy: 0, energy_crystals: 1170, intelligent_arrays: 0 }, industry: {}, city_allocation: [0, 5, 0], pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 3, connections: ['1'], resources: { alloy: 0, energy_crystals: 0, intelligent_arrays: 0 }, production: { alloy: 0, energy_crystals: 0, intelligent_arrays: 0 }, industry: {}, city_allocation: [3, 0, 0], pending_industry: {} },
  ] };
  const orders: { energy_crystals: number; one_time: boolean }[] = [];
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/trade/preview', (route) => route.fulfill({ json: { status: 'available', systems: ['1', '2'], hops: ['connection'] } }));
  await page.route('**/api/v1/demo/trade', (route) => { orders.push(route.request().postDataJSON()); return route.fulfill({ json: galaxy }); });
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('region', { name: 'Selected system' }).getByRole('button', { name: 'Trade' }).click();
  const mapTrade = page.getByRole('complementary', { name: 'Create trade route' });
  await mapTrade.getByRole('combobox', { name: 'Schedule' }).selectOption('one-time');
  await expect(mapTrade.getByRole('combobox', { name: 'Resource' })).toHaveValue('energy_crystals');
  await expect(mapTrade.getByRole('option', { name: 'Alloy · none stored' })).toBeDisabled();
  await expect(mapTrade).toContainText('51,000.25 stored · +1,170 per turn');
  await mapTrade.getByRole('spinbutton', { name: 'Amount' }).fill('60000');
  await mapTrade.getByRole('spinbutton', { name: 'Amount' }).blur();
  await expect(mapTrade).toContainText('Only 51,000.25 Energy Crystals stored; amount capped at the stockpile.');
  await mapTrade.getByRole('button', { name: 'All', exact: true }).click();
  await expect(mapTrade.getByRole('spinbutton', { name: 'Amount' })).toHaveValue('51000.25');
  await mapTrade.getByRole('button', { name: 'Select destination' }).click();
  await page.getByRole('button', { name: 'Select Port as trade destination' }).click();
  expect(orders[0]).toMatchObject({ one_time: true, energy_crystals: 51000.25 });
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  const planetTrade = page.getByRole('region', { name: 'Planet trade routes' });
  await planetTrade.getByRole('combobox', { name: 'Schedule' }).selectOption('one-time');
  await expect(planetTrade.getByRole('combobox', { name: 'Resource' })).toHaveValue('energy_crystals');
  await planetTrade.getByRole('button', { name: '50%', exact: true }).click();
  await expect(planetTrade.getByRole('spinbutton', { name: 'Amount' })).toHaveValue('25500.125');
  await planetTrade.getByRole('combobox', { name: 'Schedule' }).selectOption('recurring');
  await expect(planetTrade.getByRole('option', { name: 'Alloy', exact: true })).toBeEnabled();
  await page.getByRole('region', { name: 'Galaxy map in planet view' }).getByRole('button', { name: 'Warp to Port' }).click();
  await planetTrade.getByRole('combobox', { name: 'Schedule' }).selectOption('one-time');
  await expect(planetTrade).toContainText('This planet has no resources stored for a one-time trade.');
  await expect(planetTrade.getByRole('button', { name: 'All', exact: true })).toBeDisabled();
  await expect(planetTrade.getByRole('button', { name: 'Choose destination on map' })).toBeDisabled();
});

test('trade destination controls explain ownership and require a trade agreement', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const resources = { alloy: 100, energy_crystals: 0, intelligent_arrays: 0 };
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2', '3', '4', '5'], resources, production: resources, industry: {}, city_allocation: [5, 0, 0], pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 1, owner_id: '1', cities: 3, connections: ['1'], resources, production: resources, industry: {}, city_allocation: [3, 0, 0], pending_industry: {} },
    { id: '3', name: 'Neutral', x: 3, y: 1, owner_id: '0', cities: 3, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
    { id: '4', name: 'Enemy', x: 4, y: 1, owner_id: '2', cities: 3, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
    { id: '5', name: 'Ally', x: 5, y: 1, owner_id: '3', cities: 3, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/diplomacy', (route) => route.fulfill({ json: { credits: 0, empires: [{ id: '2', relation: 'At War' }, { id: '3', relation: 'Alliance' }] } }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  const trade = page.getByRole('region', { name: 'Planet trade routes' });
  await expect(trade.getByRole('option', { name: /Port · Your empire/ })).toBeEnabled();
  await expect(trade.getByRole('option', { name: /Neutral · Neutral/ })).toBeDisabled();
  await expect(trade.getByRole('option', { name: /Enemy · Empire 2.*trade agreement/ })).toBeDisabled();
  await expect(trade.getByRole('option', { name: /Ally · Empire 3/ })).toBeEnabled();
  await trade.getByRole('button', { name: 'Choose destination on map' }).click();
  const map = page.getByRole('region', { name: 'Galaxy map in planet view' });
  await expect(map.getByRole('button', { name: 'Select Enemy as trade destination' })).toHaveAttribute('aria-disabled', 'true');
  await expect(map.getByRole('button', { name: 'Select Neutral as trade destination' })).toHaveAttribute('aria-disabled', 'true');
  await expect(map.getByRole('button', { name: 'Select Ally as trade destination' })).not.toHaveAttribute('aria-disabled', 'true');
});
