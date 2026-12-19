import { expect, test } from '@playwright/test';

test('edit a trade route from the map with clear selection feedback', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const route = { id: '1-2-REG', from_system: '1', to_system: '2', kind: 'REG', one_time: false, alloy: 10, energy_crystals: 5, intelligent_arrays: 290.00000000000006, can_cancel: true };
  const galaxy = { empire_id: '1', round: 1, industry_options: [], trade_routes: [route], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2', '3'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '2', name: 'Port', x: 2, y: 2, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '3', name: 'Outpost', x: 3, y: 1, owner_id: '1', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
    { id: '4', name: 'Farpoint', x: 4, y: 2, owner_id: '0', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
  ] };
  const requests: Record<string, unknown>[] = [];
  await page.route('**/api/v1/demo/map', (intercept) => intercept.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/trade', (intercept) => {
    const body = intercept.request().postDataJSON();
    requests.push(body);
    if (body.to_system === '4') return intercept.fulfill({ status: 400, json: { error: { code: 'invalid_trade', message: 'Systems are not adjacent' } } });
    galaxy.trade_routes = [{ ...body, id: `${body.from_system}-${body.to_system}-${body.kind}`, can_cancel: true }];
    return intercept.fulfill({ json: galaxy });
  });
  await page.goto('/game-demo');
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const marker = map.getByRole('button', { name: 'Trade route from Haven to Port' });
  await marker.click();
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
  await expect(map.getByRole('button', { name: /^Haven/ })).toHaveAttribute('data-order-endpoint', 'source');
  await expect(map.getByRole('button', { name: /^Port/ })).toHaveAttribute('data-order-endpoint', 'destination');
  await expect(map.getByTestId('selected-order-link')).toBeAttached();
  const detail = page.getByRole('complementary', { name: 'Trade route details' });
  await expect(detail).toContainText('290 Arrays');
  await detail.getByRole('button', { name: 'Edit route' }).click();
  const editor = detail.getByRole('form', { name: 'Edit trade route' });
  await expect(editor.getByLabel('Alloy', { exact: true })).toHaveValue('10');
  await expect(editor.getByLabel('Energy Crystals', { exact: true })).toHaveValue('5');
  await expect(editor.getByLabel('Intelligent Arrays')).toHaveValue('290');
  await editor.getByLabel('Alloy', { exact: true }).fill('15');
  await editor.getByRole('button', { name: 'Choose destination on map' }).click();
  await expect(page.getByRole('status')).toContainText('Trade from Haven');
  await map.getByRole('button', { name: 'Select Farpoint as trade destination' }).click();
  await expect(editor.getByRole('alert')).toContainText('Systems are not adjacent');
  await expect(marker).toBeVisible();
  expect(requests[0]).toMatchObject({ replace_id: '1-2-REG', to_system: '4', alloy: 15, energy_crystals: 5 });
  await editor.getByRole('button', { name: 'Choose destination on map' }).click();
  await map.getByRole('button', { name: 'Select Outpost as trade destination' }).click();
  await expect(page.getByRole('status')).toContainText('Updated: trade from Haven to Outpost.');
  await expect(map.getByRole('button', { name: 'Trade route from Haven to Outpost' })).toBeVisible();
  expect(requests[1]).toMatchObject({ replace_id: '1-2-REG', to_system: '3', alloy: 15, energy_crystals: 5, intelligent_arrays: 290.00000000000006 });
  await map.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const mini = page.getByRole('region', { name: 'Galaxy map in planet view' });
  await mini.getByRole('button', { name: 'Trade route from Haven to Outpost' }).click();
  await expect(mini.getByRole('button', { name: 'Haven, current planet' })).toHaveAttribute('data-order-endpoint', 'source');
  await expect(mini.getByRole('button', { name: 'Warp to Outpost' })).toHaveAttribute('data-order-endpoint', 'destination');
  await expect(mini.getByTestId('selected-order-link')).toBeAttached();
  const planetDetail = page.getByRole('region', { name: 'Selected trade route' });
  await planetDetail.getByRole('button', { name: 'Edit route' }).click();
  const planetEditor = planetDetail.getByRole('form', { name: 'Edit trade route' });
  await planetEditor.getByLabel('Alloy', { exact: true }).fill('25');
  await planetEditor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('region', { name: 'Planet trade routes' })).toContainText('Updated: trade from Haven to Outpost.');
  expect(requests[2]).toMatchObject({ replace_id: '1-3-REG', to_system: '3', alloy: 25 });
});
