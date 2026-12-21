import { expect, test } from '@playwright/test';

test('create and cancel a shared trade route on the map', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [] as object[], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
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
