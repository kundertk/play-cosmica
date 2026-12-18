import { expect, test } from '@playwright/test';

test('generate and evaluate original ships', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/mockups/design-lab');
  await page.getByLabel('Technology age').selectOption('3');
  await page.getByLabel('Candidate hull').selectOption('8');
  await page.getByLabel('Stock benchmark').selectOption('stock:SCT');
  await page.getByLabel('Design iterations').selectOption('8');
  await page.getByLabel('Trials per opponent').selectOption('1');
  await expect(page.getByText(/maximum of 24 battles/)).toBeVisible();
  await page.getByRole('button', { name: 'Start design run' }).click();
  await expect(page.getByRole('status')).toHaveText('Run complete.', { timeout: 160_000 });
  await expect(page.getByRole('region', { name: 'Candidate designs' }).getByRole('button')).toHaveCount(8);
  const candidates = page.getByRole('region', { name: 'Candidate designs' });
  await expect(candidates.getByRole('button', { name: /forward/ }).first()).toContainText('fore');
  await expect(candidates.getByRole('button', { name: /broadside/ }).first()).toContainText('star');
  await expect(candidates.getByRole('button', { name: /rear/ }).first()).toContainText('aft');
  await expect(page.getByRole('region', { name: 'Design details' })).toContainText('Cruiser');
  await expect(page.getByRole('region', { name: 'Design details' })).toContainText('Stock: Needle');
  await expect(page.getByRole('region', { name: 'Design details' }).getByRole('button', { name: 'Watch replay' })).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Design details' })).toContainText('unspent ours');
  await page.getByRole('button', { name: 'Watch replay' }).first().click();
  await page.getByRole('button', { name: 'Back to lab' }).click();
  const name = await page.getByRole('region', { name: 'Design details' }).locator('h2').innerText();
  await page.getByRole('link', { name: 'Open as editor draft' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name.split(' · ')[0]!);
});

test('evaluate a weapons platform hull', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/mockups/design-lab');
  await page.getByLabel('Candidate hull').selectOption('19');
  await page.getByLabel('Trials per opponent').selectOption('1');
  await page.getByRole('button', { name: 'Start design run' }).click();
  await expect(page.getByRole('status')).toHaveText('Run complete.', { timeout: 160_000 });
  await expect(page.getByRole('region', { name: 'Design details' })).toContainText('Light Weapons Platform');
  await expect(page.getByRole('region', { name: 'Design details' }).getByText(/20\/20 slots/)).toHaveCount(4);
});
