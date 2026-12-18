import { expect, test } from '@playwright/test';

test('allocate real demo research as a total', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let points = 0;
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') points = route.request().postDataJSON().points;
    await route.fulfill({ json: { available_points: 80 - points, used_points: points, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 20, ordered_points: points },
    ] } });
  });
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await expect(details.getByRole('heading', { name: 'Industry' })).toBeVisible();
  await details.getByRole('button', { name: '+50', exact: true }).click();
  await details.getByRole('button', { name: 'Set allocation' }).click();
  await expect(details).toContainText('Current order: 50 points');
  await details.getByLabel('Research points', { exact: true }).fill('25');
  await details.getByRole('button', { name: 'Set allocation' }).click();
  await expect(details).toContainText('Current order: 25 points');
  await expect(page.getByText('55 research points available')).toBeVisible();
});

test('research increments respect available points, existing orders and remaining technology cost', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let points = 5;
  let progress = 20;
  let pool = 20;
  const submitted: number[] = [];
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') { points = route.request().postDataJSON().points; submitted.push(points); }
    await route.fulfill({ json: { available_points: pool - points, used_points: points, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: progress, ordered_points: points },
    ] } });
  });
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  const input = details.getByLabel('Research points', { exact: true });
  await expect(input).toHaveValue('5');
  await details.getByRole('button', { name: '+50', exact: true }).click();
  await expect(input).toHaveValue('20');
  await expect(details.getByRole('button', { name: '+10', exact: true })).toBeDisabled();
  await details.getByRole('button', { name: 'Set allocation' }).click();
  await expect(details).toContainText('Current order: 20 points');
  await input.fill('999');
  await expect(input).toHaveValue('20');
  await input.fill('3');
  await details.getByRole('button', { name: '+10', exact: true }).click();
  await expect(input).toHaveValue('13');
  await details.getByRole('button', { name: 'Set allocation' }).click();
  await expect(details).toContainText('Current order: 13 points');
  expect(submitted).toEqual([20, 13]);
  points = 0; progress = 90; pool = 80;
  await page.reload();
  await details.getByRole('button', { name: '+50', exact: true }).click();
  await expect(input).toHaveValue('10');
  await details.getByRole('button', { name: 'Set allocation' }).click();
  expect(submitted.at(-1)).toBe(10);
});
