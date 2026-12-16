import { expect, test } from '@playwright/test';

test('explore connected planets and complete construction', async ({ page }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.goto('/mockups/planet');
  await expect(page.getByRole('heading', { name: 'Galaxy map' })).toBeVisible();
  const viewport = page.getByRole('region', { name: 'Pannable galaxy map' });
  const minimap = page.getByRole('button', { name: 'Galaxy minimap' });
  const viewWindow = minimap.getByTestId('galaxy-view-window');
  const initialLeft = await viewport.evaluate((node) => node.scrollLeft);
  const initialWindow = await viewWindow.getAttribute('style');
  if (info.project.name === 'desktop') {
    const box = (await viewport.boundingBox())!;
    const x = box.x + box.width * 0.6;
    const y = box.y + box.height * 0.25;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 85, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => viewport.evaluate((node) => node.scrollLeft)).toBeGreaterThan(initialLeft);
    await expect(viewWindow).not.toHaveAttribute('style', initialWindow!);
    await minimap.click({ position: { x: 5, y: 5 } });
  } else {
    await minimap.tap({ position: { x: 5, y: 5 } });
  }
  await expect.poll(() => viewport.evaluate((node) => node.scrollLeft)).toBe(0);
  await minimap.press('Enter');
  await expect.poll(() => viewport.evaluate((node) => node.scrollLeft)).toBe(initialLeft);
  const alloys = page.getByRole('button', { name: 'Trade route from Vesper to Halcyon: Alloys' });
  await alloys.click();
  await expect(page.getByText('120 Alloys · Every turn', { exact: true })).toBeVisible();
  const tradeToggle = page.getByRole('button', { name: 'Trade routes', exact: true });
  await tradeToggle.click();
  await expect(alloys).toHaveCount(0);
  await tradeToggle.click();
  await expect(alloys).toBeVisible();
  const pristine = page.getByRole('button', { name: /Nereid/ });
  await expect(pristine.getByTestId('planet-map-symbol-alloy')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Vesper/ }).getByTestId('planet-map-symbol-mine')).toHaveAttribute('data-pending', 'true');
  await expect(page.getByRole('button', { name: /Halcyon/ }).getByTestId('planet-map-symbol-yard')).toBeVisible();
  await pristine.click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('heading', { name: 'Nereid' })).toBeVisible();
  await expect(page.getByText('Pristine surface')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nereid horizon' }).getByRole('button', { name: 'Alloy Factory' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add to queue' }).click();
  await expect(page.getByRole('region', { name: 'Construction queue' })).toContainText('+1 Alloy Factory');
  await expect(page.getByLabel('Under construction')).toBeVisible();
  await page.getByRole('button', { name: 'Galaxy map' }).click();
  await expect(pristine.getByTestId('planet-map-symbol-alloy')).toHaveAttribute('data-pending', 'true');
  await pristine.click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await page.getByRole('button', { name: 'Advance demo turn' }).click();
  await expect(page.getByRole('status')).toHaveText('1 facility completed this turn');
  await expect(page.getByLabel('Under construction')).toHaveCount(0);
  await page.getByRole('region', { name: 'Nereid horizon' }).getByRole('button', { name: 'Alloy Factory' }).click();
  await expect(page.getByRole('heading', { name: 'Alloy Factory' })).toBeVisible();
  await expect(page.getByText('1 operational · 0 queued')).toBeVisible();

  await page.getByRole('button', { name: 'Warp to Vesper' }).click();
  await page.getByRole('button', { name: 'Warp to Halcyon' }).click();
  await expect(page.getByRole('heading', { name: 'Halcyon' })).toBeVisible();
  const orbit = page.getByRole('region', { name: 'Halcyon horizon' });
  await orbit.getByRole('button', { name: 'Shipyard' }).click();
  await expect(orbit.getByRole('button', { name: 'Warp Gate', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shipyard' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand' }).click();
  await expect(page.getByRole('combobox', { name: 'Build industry', exact: true })).toHaveValue('yard');

  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS === '1') await page.screenshot({ path: info.outputPath('halcyon.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Galaxy map' }).click();
  await expect(page.getByRole('heading', { name: 'Galaxy map' })).toBeVisible();
  await expect(pristine.getByTestId('planet-map-symbol-alloy')).toHaveAttribute('data-pending', 'false');
  await pristine.click();
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('list').getByRole('button', { name: /Alloy Factory/ })).toBeVisible();
});


test('create a trade route from the galaxy map', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.goto('/mockups/planet');
  await page.getByRole('button', { name: /^Vesper/ }).click();
  await page.getByRole('button', { name: 'Trade', exact: true }).click();
  await page.getByRole('combobox', { name: 'Resource', exact: true }).selectOption('Energy Crystals');
  await page.getByLabel('Amount', { exact: true }).fill('25');
  await page.getByRole('combobox', { name: 'Schedule', exact: true }).selectOption('One time');
  await page.getByRole('button', { name: 'Select destination' }).click();
  await page.getByRole('button', { name: /^Vesper/ }).click();
  await expect(page.getByRole('status')).toHaveText('Choose a different destination.');
  await page.getByRole('button', { name: /Nereid/ }).click();
  await expect(page.getByRole('status')).toHaveText('Route created from Vesper to Nereid.');
  await page.getByRole('button', { name: 'Trade route from Vesper to Nereid: Energy Crystals' }).click();
  await expect(page.getByText('25 Energy Crystals · One time', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel route' }).click();
  await expect(page.getByRole('button', { name: 'Trade route from Vesper to Nereid: Energy Crystals' })).toHaveCount(0);
});
