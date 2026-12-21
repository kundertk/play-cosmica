import { expect, test } from '@playwright/test';

test('trade arrows show their resources in both galaxy views', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const galaxy = { empire_id: '1', round: 1, industry_options: [], unit_movements: [{ from_system: '2', to_system: '1', kind: 'ship', count: 2 }, { from_system: '1', to_system: '3', kind: 'regiment', count: 1 }], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: ['2', '3', '4'], resources: null, production: { alloy: 4, energy_crystals: 2, intelligent_arrays: 0 }, industry: null, city_allocation: null, pending_industry: {} },
    ...[2, 3, 4].map((n) => ({ id: String(n), name: `Port ${n}`, x: n, y: n, owner_id: '1', cities: 1, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} })),
  ], trade_routes: [
    { id: '1', from_system: '1', to_system: '2', kind: 'REG', one_time: true, alloy: 10, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
    { id: '2', from_system: '1', to_system: '3', kind: 'REG', one_time: false, alloy: 0, energy_crystals: 5, intelligent_arrays: 4, can_cancel: false },
    { id: '3', from_system: '1', to_system: '4', kind: 'GEN', one_time: false, alloy: 0, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true },
  ] };
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: galaxy }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  await page.goto('/game-demo');
  await page.getByRole('button', { name: '4 trade and movement orders' }).click();
  const alloy = page.getByRole('button', { name: 'Trade route from Haven to Port 2' });
  const mixed = page.getByRole('button', { name: 'Trade route from Haven to Port 3' });
  const production = page.getByRole('button', { name: 'Trade route from Haven to Port 4' });
  await expect(alloy.locator('[data-cargo]')).toHaveAttribute('data-cargo', 'alloy');
  await expect(alloy).toHaveAttribute('data-one-time', 'true');
  await expect(mixed.locator('[data-cargo]')).toHaveAttribute('data-cargo', 'energy_crystals,intelligent_arrays');
  await expect(mixed.locator('[data-cargo]')).toHaveCSS('background-image', /linear-gradient/);
  await expect(production.locator('[data-cargo]')).toHaveAttribute('data-cargo', 'alloy,energy_crystals');
  const traffic = page.locator('.planet-map-traffic-animation');
  await expect(traffic.locator('[data-traffic-resource="alloy"][data-from="1"][data-to="2"]')).toHaveCSS('color', 'rgb(90, 178, 255)');
  await expect(traffic.locator('[data-traffic-resource="energy_crystals"][data-from="1"][data-to="3"]')).toBeAttached();
  await expect(traffic.locator('[data-traffic-resource="intelligent_arrays"][data-from="1"][data-to="3"]')).toBeAttached();
  await expect(traffic.locator('[data-traffic-unit="ship"][data-from="2"][data-to="1"]')).toBeAttached();
  await expect(traffic.locator('[data-traffic-unit="regiment"][data-from="1"][data-to="3"]')).toBeAttached();
  await alloy.click();
  await expect(traffic.locator('[data-traffic-resource="alloy"][data-to="2"]')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('selected-order-link').locator('line')).toHaveCSS('stroke', 'rgb(90, 178, 255)');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(traffic.locator('[data-traffic-resource="alloy"][data-from="1"][data-to="2"]')).toHaveCSS('display', 'none');
  await expect(page.getByTestId('selected-order-link').locator('line')).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.getByLabel('Trade resource colors')).toContainText('Energy Crystals');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  const compact = page.getByRole('region', { name: 'Galaxy map in planet view' });
  await compact.getByRole('button', { name: /trade and movement orders/ }).first().click();
  const compactMixed = compact.getByRole('button', { name: 'Trade route from Haven to Port 3' });
  await expect(compactMixed.locator('[data-cargo]')).toHaveAttribute('data-cargo', 'energy_crystals,intelligent_arrays');
  await compactMixed.click();
  const detail = page.getByRole('region', { name: 'Selected trade route' });
  await expect(detail).toContainText('5 Crystals · 4 Arrays');
  await expect(detail.getByRole('button', { name: 'Cancel selected route' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
});
