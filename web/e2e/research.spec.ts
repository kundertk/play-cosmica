import { expect, test } from '@playwright/test';

test('explore the research tree and allocate research', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.setViewportSize({ width: 1160, height: 773 });
  await page.goto('/mockups/research');
  const tree = page.getByRole('region', { name: 'Technology tree' });
  await expect(tree.getByRole('button', { name: 'Nuclear Age of Technology Completed' })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByText('110%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reset zoom' }).click();
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await expect(details.getByRole('heading', { name: 'Industry' })).toBeVisible();
  for (const name of ['+50', '−50']) { const box = await details.getByRole('button', { name, exact: true }).boundingBox(); expect(box).not.toBeNull(); expect(box!.x + box!.width).toBeLessThanOrEqual(1160); }
  await details.getByLabel('Research points', { exact: true }).fill('30');
  await details.getByRole('button', { name: 'Set allocation' }).click();
  await expect(details.getByRole('status')).toHaveText('Research allocation updated.');
  await expect(tree.getByRole('button', { name: 'Industry In progress' })).toContainText('20 / 100 points');
  await expect(tree.getByRole('button', { name: 'Industry In progress' })).toContainText('+30 ordered · 51% success');
  await details.getByLabel('Research points', { exact: true }).fill('15');
  await details.getByLabel('Research points', { exact: true }).hover();
  await page.mouse.wheel(0, -100);
  await expect(details.getByLabel('Research points', { exact: true })).toHaveValue('25');
  await details.getByRole('button', { name: 'Set allocation' }).click();
  await expect(tree.getByRole('button', { name: 'Industry In progress' })).toContainText('+25 ordered · 46% success');
  await tree.getByRole('button', { name: 'Alloy Factories Locked', exact: true }).click();
  await expect(details).toContainText('Industry');
  await expect(details.getByRole('button', { name: 'Set allocation' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Turn and orders' }).click();
  await expect(page.getByText('Research: Industry · 25 points')).toBeVisible();
  await page.getByRole('link', { name: 'Research', exact: true }).click();
  await expect(tree.getByRole('button', { name: 'Industry In progress' })).toContainText('46% success');
  await expect(details.getByLabel('Research points', { exact: true })).toHaveValue('25');
  await page.getByRole('link', { name: 'Turn and orders' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Research', exact: true }).click();
  await expect(tree.getByRole('button', { name: 'Industry In progress' })).not.toContainText('ordered');
});

 test('node controls show marginal chance and support keyboard navigation', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.goto('/mockups/research');
  const tree = page.getByRole('region', { name: 'Technology tree' });
  await tree.getByRole('button', { name: 'Industry In progress' }).click();
  const controls = tree.getByRole('group', { name: 'Industry quick allocation' });
  await expect(controls).toContainText('+10 points: 0% → 31%');
  await controls.getByRole('button', { name: 'Increase research points' }).click();
  await expect(controls.getByRole('spinbutton', { name: 'research points' })).toHaveValue('10');
  await expect(controls).toContainText('+10 points: 31% → 41%');
  await controls.getByRole('group', { name: 'research points' }).hover();
  await page.mouse.wheel(0, -100);
  await expect(controls.getByRole('spinbutton', { name: 'research points' })).toHaveValue('20');
  await page.keyboard.press('+');
  await expect(controls.getByRole('spinbutton', { name: 'research points' })).toHaveValue('30');
  await page.keyboard.press('ArrowRight');
  await expect(controls).toHaveCount(0);
  await expect(tree.locator('.research-popover')).toBeVisible();
});
