import { expect, test } from '@playwright/test';

test('planet mockup uses the real layout with isolated interactive sample data', async ({ page }) => {
  let demoRequests = 0;
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/**', (route) => { demoRequests++; return route.abort(); });
  await page.goto('/mockups/planet');
  await expect(page.getByText('Fictional planet sandbox')).toBeVisible();
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  expect((await map.boundingBox())!.height).toBeGreaterThanOrEqual(500);
  await expect(page.getByLabel('7 enemy ships in orbit')).toBeVisible();
  await page.getByRole('button', { name: /^Vesper/ }).click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('region', { name: 'Vesper horizon' })).toBeVisible();
  for (const [hull, count] of [['SCT', 2], ['COR', 2], ['FRG', 2], ['CRU', 1]] as const) {
    await expect(page.getByRole('region', { name: 'Enemy fleet in orbit' })).toContainText(`${count} × ${hull} hull`);
  }
  await expect(page.getByRole('region', { name: 'Vesper horizon' }).locator('canvas')).toHaveAttribute('data-orbit-models', '7');
  await expect(page.getByRole('region', { name: 'Vesper horizon' }).locator('.planet-marker-label').first()).toBeHidden();
  await expect(page.getByRole('region', { name: 'Galaxy map in planet view' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('1,000 stored');
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('4 of 10 cities available for industry');
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Industry' }).click();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await expect(industry.getByRole('button', { name: 'Basic Alloy Factory: 2 built' })).toBeVisible();
  await industry.getByLabel('Queued amount', { exact: true }).fill('1');
  await industry.getByRole('button', { name: 'Set construction' }).click();
  await expect(industry).toContainText('+1 Basic Alloy Factory');
  await expect(page.getByLabel('Queued industry changes')).toContainText('Build 1 Basic Alloy Factory');
  await expect(page.getByRole('region', { name: 'Planet production overview' })).toContainText('3 of 10 cities available for industry');
  await page.getByRole('button', { name: 'Advance mockup turn' }).click();
  await expect(industry.getByRole('button', { name: 'Basic Alloy Factory: 3 built' })).toBeVisible();
  await expect(page.getByLabel('Queued industry changes')).toContainText('Nothing queued');
  await page.getByRole('button', { name: 'Expand planet view' }).click();
  await expect(page.getByRole('button', { name: 'Shrink planet view' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Vesper horizon' }).locator('.planet-marker-label').first()).toBeVisible();
  expect(demoRequests).toBe(0);
});
