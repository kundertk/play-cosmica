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
  await page.goto('/game-demo');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  const planetTrade = page.getByRole('region', { name: 'Planet trade routes' });
  await expect(planetTrade).toContainText('No outgoing routes');
  await planetTrade.getByRole('button', { name: 'Create trade route' }).click();
  const form = page.getByRole('complementary', { name: 'Create trade route' });
  await form.getByRole('combobox', { name: 'Schedule' }).selectOption('one-time');
  await form.getByRole('spinbutton', { name: 'Amount' }).fill('10');
  await form.getByRole('button', { name: 'Select destination' }).click();
  await page.getByRole('button', { name: /^Port/ }).click();
  await page.getByRole('button', { name: 'Trade route from Haven to Port' }).click();
  await expect(page.getByRole('complementary', { name: 'Trade route details' })).toContainText('10 Alloy');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Trade' }).click();
  await expect(planetTrade).toContainText('To Port · 10 Alloy');
  await planetTrade.getByRole('button', { name: 'Cancel route' }).click();
  await expect(planetTrade).toContainText('No outgoing routes');
  await page.getByRole('button', { name: 'Galaxy map', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Trade route from Haven to Port' })).toHaveCount(0);
});
