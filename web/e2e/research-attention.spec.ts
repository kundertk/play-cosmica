import { expect, test } from '@playwright/test';

test('research navigation highlights unallocated points and clears when none remain', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, research_points_available: 7, industry_options: [], trade_routes: [], unit_movements: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/reset', (route) => { galaxy.research_points_available = 0; return route.fulfill({ json: galaxy }); });
  await page.goto('/game-demo');
  const research = page.getByRole('link', { name: 'Research: 7 research points to allocate' });
  await expect(research).toHaveAttribute('data-attention', 'true');
  await expect(research).toContainText('7 to allocate');
  await page.getByText('Demo reset', { exact: true }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Reset demo' }).click();
  const clear = page.getByRole('link', { name: 'Research', exact: true });
  await expect(clear).not.toHaveAttribute('data-attention');
  await expect(clear).not.toContainText('to allocate');
});

test('live galaxy research indicator uses the current empire map state', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', email: 'pilot@example.com', is_admin: false, created_at: '2026-01-01T00:00:00Z' } }));
  await page.route('**/api/v1/games/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 1, research_points_available: 1, industry_options: [], trade_routes: [], unit_movements: [], systems: [],
  } }));
  await page.goto('/games/demo/galaxy');
  await expect(page.getByRole('link', { name: 'Research: 1 research point to allocate' })).toHaveAttribute('data-attention', 'true');
});
