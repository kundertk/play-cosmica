import { expect, test } from '@playwright/test';

test('place and cancel a demo market order', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, industry_options: [], trade_routes: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] } }));
  let orders: object[] = [];
  const market = () => ({ prices: { AL: 2, EC: 3, IA: 4 }, orders, history: [{ round: 1, prices: { AL: 2, EC: 3, IA: 4 }, volumes: { AL: 10, EC: 0, IA: 0 } }] });
  await page.route('**/api/v1/demo/market**', (route) => {
    if (route.request().method() === 'POST') orders = [{ id: '1', system_id: '1', action: 'sell', resource: 'AL', amount: 10, price: 3, round: 1 }];
    if (route.request().method() === 'DELETE') orders = [];
    return route.fulfill({ json: market() });
  });
  await page.goto('/game-demo/market');
  await page.getByLabel('Amount', { exact: true }).fill('10');
  await page.getByLabel('Minimum price per unit').fill('3');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText('Market order placed.')).toBeVisible();
  await expect(page.getByText('Haven · sell 10 AL @ 3')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('No open orders.')).toBeVisible();
});
