import { expect, test } from '@playwright/test';

test('open the shared game demo and advance or reset it', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let round = 4;
  await page.route('**/api/v1/demo/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/end-round')) round++;
    if (path.endsWith('/reset')) round = 4;
    return route.fulfill({ json: { empire_id: '1', round, industry_options: [], trade_routes: [], systems: [{ id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 10, connections: [], resources: null, production: null, industry: null }] } });
  });
  await page.route('**/api/v1/demo/battles', (route) => route.fulfill({ json: [] }));
  await page.goto('/game-demo');
  await expect(page.getByRole('heading', { name: 'Shared game demo' })).toBeVisible();
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  const bounds = await map.boundingBox();
  const viewport = page.viewportSize();
  expect(bounds).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(bounds!.width).toBeGreaterThan(viewport!.width - 40);
  expect(bounds!.y + bounds!.height).toBeGreaterThan(viewport!.height - 40);
  await expect(page.getByText('Round 4 · Empire 1')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'End demo turn' }).click();
  await expect(page.getByText('Round 4 · Empire 1')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'End demo turn' }).click();
  await expect(page.getByText('Round 5 · Empire 1')).toBeVisible();
  await page.getByText('Demo reset', { exact: true }).click();
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByText('Round 5 · Empire 1')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByText('Round 4 · Empire 1')).toBeVisible();
});
