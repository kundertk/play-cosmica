import { expect, test } from '@playwright/test';

test('review and cancel orders from multiple game systems', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { round: 3, industry_options: [], systems: [
    { id: '1', name: 'Haven', pending_industry: {} },
    { id: '2', name: 'Orion', pending_industry: {} },
  ] } }));
  let points = 25;
  await page.route('**/api/v1/demo/research**', (route) => {
    if (route.request().method() === 'PUT') points = route.request().postDataJSON().points;
    return route.fulfill({ json: { technologies: [{ id: '2', ordered_points: points }] } });
  });
  await page.route('**/api/v1/demo/production', (route) => route.fulfill({ json: { orders: [] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [
    { id: 's1', kind: 'ship', name: 'Explorer', from_system: '1', to_system: '2' },
  ] }));
  await page.route('**/api/v1/demo/market', (route) => route.fulfill({ json: { orders: [] } }));
  await page.route('**/api/v1/demo/diplomacy', (route) => route.fulfill({ json: { empires: [] } }));
  await page.goto('/game-demo/orders');
  await expect(page.getByText('Research · Industry · 25 points')).toBeVisible();
  await expect(page.getByText('Explorer · Haven → Orion')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel Research · Industry · 25 points' }).click();
  await expect(page.getByText('Research · Industry · 25 points')).toHaveCount(0);
  await expect(page.getByText('Order cancelled.')).toBeVisible();
  await expect(page.getByText('Explorer · Haven → Orion')).toBeVisible();
});
