import { expect, test } from '@playwright/test';

test('inspect empire status and owned systems', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 3, trade_routes: [], systems: [
    { id: '1', name: 'Haven', owner_id: '1', cities: 5, resources: { alloy: 20, energy_crystals: 3, intelligent_arrays: 4 }, production: { alloy: 2, energy_crystals: 1160.0000000000002, intelligent_arrays: 0 } },
    { id: '2', name: 'Foreign', owner_id: '2', cities: 7, resources: null, production: null },
  ] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [{ kind: 'ship', from_system: '1', to_system: '2' }, { kind: 'regiment', from_system: '1', to_system: '1' }] }));
  await page.route('**/api/v1/demo/research', (route) => route.fulfill({ json: { available_points: 20, used_points: 30, technologies: [{ completed: true }, { completed: false }] } }));
  await page.route('**/api/v1/demo/diplomacy', (route) => route.fulfill({ json: { credits: 500, empires: [{ alive: true }] } }));
  await page.goto('/game-demo/empire');
  await expect(page.getByRole('heading', { name: 'Empire overview' })).toBeVisible();
  await expect(page.getByText('1 ship · 1 regiment')).toBeVisible();
  await expect(page.getByText('1 unit in transit')).toBeVisible();
  const systems = page.getByRole('region', { name: 'Owned systems' });
  await expect(systems).toContainText('Haven');
  await expect(systems).toContainText('20 / 2');
  await expect(systems).toContainText('3 / 1,160');
  await expect(systems).not.toContainText('1160.0000000000002');
  await expect(systems).not.toContainText('Foreign');
  await expect(page.getByRole('link', { name: 'Research tree' })).toHaveAttribute('href', '/game-demo/research');
});
