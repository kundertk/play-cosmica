import { expect, test } from '@playwright/test';

test('research adjustments save immediately and persist after navigation', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let points = 0;
  const submitted: number[] = [];
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', systems: [{ owner_id: '1', industry: { '40': 10 } }] } }));
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') { points = route.request().postDataJSON().points; submitted.push(points); }
    await route.fulfill({ json: { available_points: 80 - points, used_points: points, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 20, ordered_points: points },
    ] } });
  });
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await expect(details.getByRole('heading', { name: 'Industry' })).toBeVisible();
  await expect(details).toContainText('If you allocate points manually, those orders are kept and any remaining points spread across all eligible technologies');
  await expect(page.getByText('150 points per round from 10 research centers currently built')).toBeVisible();
  await details.getByRole('button', { name: '+50', exact: true }).click();
  await expect(details).toContainText('Current order: 50 points');
  await expect(details).toContainText('Success chance: 71%');
  await expect(page.getByText(/30 research points available/)).toBeVisible();
  await expect(details.getByText('Saved', { exact: true })).toBeVisible();
  await details.getByLabel('Research points', { exact: true }).fill('25');
  await expect(details).toContainText('Current order: 25 points');
  await expect(page.getByText(/55 research points available/)).toBeVisible();
  await expect.poll(() => submitted.at(-1)).toBe(25);
  await details.getByRole('button', { name: '−10', exact: true }).click();
  await expect(details).toContainText('Current order: 15 points');
  await expect.poll(() => submitted.at(-1)).toBe(15);
  await page.reload();
  await expect(details).toContainText('Current order: 15 points');
  await details.getByRole('button', { name: 'Clear all allocations' }).click();
  await expect.poll(() => submitted.at(-1)).toBe(0);
  await expect(details).toContainText('Current order: 0 points');
});

test('research increments cap to available points and failed saves roll back', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let points = 5;
  let fail = false;
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') {
      if (fail) return route.fulfill({ status: 400, json: { error: { message: 'Turn is complete', code: 'turn_complete' } } });
      points = route.request().postDataJSON().points;
    }
    return route.fulfill({ json: { available_points: 20 - points, used_points: points, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 20, ordered_points: points },
    ] } });
  });
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await details.getByRole('button', { name: '+50', exact: true }).click();
  await expect(details.getByLabel('Research points', { exact: true })).toHaveValue('20');
  await expect(details.getByText('Saved', { exact: true })).toBeVisible();
  fail = true;
  await details.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(details.getByRole('alert')).toContainText('allocation was restored');
  await expect(details.getByLabel('Research points', { exact: true })).toHaveValue('20');
});

test('network failure preserves unconfirmed research across reload for explicit retry', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let points = 0;
  let fail = true;
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') {
      if (fail) { fail = false; return route.abort('failed'); }
      points = route.request().postDataJSON().points;
    }
    return route.fulfill({ json: { available_points: 30 - points, used_points: points, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 0, ordered_points: points },
    ] } });
  });
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await details.getByRole('button', { name: '+10', exact: true }).click();
  await expect(details.getByRole('alert')).toContainText('Could not confirm');
  await expect(details).toContainText('Current order: 10 points');
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(details.getByRole('alert')).toContainText('recovered');
  await expect(details).toContainText('Current order: 10 points');
  expect(points).toBe(0);
  await details.getByRole('button', { name: 'Retry unsaved changes' }).click();
  await expect(details.getByText('Saved', { exact: true })).toBeVisible();
  expect(points).toBe(10);
});

test('research tree focuses a currently allocated technology when opened', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/research**', (route) => route.fulfill({ json: { available_points: 20, used_points: 10, technologies: [
    { id: '0', completed: true, current_points: 100, ordered_points: 0 },
    { id: '2', completed: false, current_points: 0, ordered_points: 0 },
    { id: '4', completed: false, current_points: 0, ordered_points: 10 },
  ] } }));
  await page.goto('/game-demo/research');
  await expect(page.getByRole('complementary', { name: 'Technology details' }).getByRole('heading', { name: 'Radar' })).toBeVisible();
  const viewport = page.getByRole('region', { name: 'Technology tree' });
  const node = viewport.getByRole('button', { name: /Radar/ });
  await expect(node).toBeInViewport();
});

test('rapid allocations to different technologies save in order', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const orders: Record<string, number> = { '2': 0, '3': 0 };
  const requests: string[] = [];
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') {
      const id = route.request().url().split('/').at(-1)!;
      requests.push(id);
      await new Promise((resolve) => setTimeout(resolve, 200));
      orders[id] = route.request().postDataJSON().points;
    }
    const used = orders['2']! + orders['3']!;
    return route.fulfill({ json: { available_points: 20 - used, used_points: used, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 0, ordered_points: orders['2'] },
      { id: '3', completed: false, current_points: 0, ordered_points: orders['3'] },
    ] } });
  });
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await details.getByRole('button', { name: '+10', exact: true }).click();
  await page.getByRole('button', { name: 'Starship Design Available' }).click();
  await details.getByRole('button', { name: '+10', exact: true }).click();
  await expect(page.getByText(/0 research points available/)).toBeVisible();
  await expect.poll(() => orders['3']).toBe(10);
  expect(orders['2']).toBe(10);
  expect(requests).toEqual(['2', '3']);
});

test('spread available research evenly and persist each allocation', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const orders: Record<string, number> = { '2': 0, '3': 0 };
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') orders[route.request().url().split('/').at(-1)!] = route.request().postDataJSON().points;
    const used = orders['2']! + orders['3']!;
    await route.fulfill({ json: { available_points: 21 - used, used_points: used, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 0, ordered_points: orders['2'] },
      { id: '3', completed: false, current_points: 0, ordered_points: orders['3'] },
    ] } });
  });
  await page.goto('/game-demo/research');
  await page.getByRole('button', { name: 'Spread available points' }).click();
  await expect.poll(() => orders['2']! + orders['3']!).toBe(21);
  expect(Math.abs(orders['2']! - orders['3']!)).toBe(1);
  await expect(page.getByText(/0 research points available/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/0 research points available/)).toBeVisible();
});

test('choose and remove multiple research targets', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let targets: string[] = [];
  const state = () => ({ target_ids: targets, target_steps: Object.fromEntries(targets.map((id) => [id, [id]])), available_points: 10, used_points: 0, technologies: [
    { id: '0', completed: true, current_points: 100, ordered_points: 0 },
    { id: '2', completed: false, current_points: 0, ordered_points: 0 },
    { id: '3', completed: false, current_points: 0, ordered_points: 0 },
  ] });
  await page.route('**/api/v1/demo/research-targets', (route) => {
    targets = route.request().postDataJSON().target_ids;
    return route.fulfill({ json: state() });
  });
  await page.route('**/api/v1/demo/research', (route) => route.fulfill({ json: state() }));
  await page.goto('/game-demo/research');
  const details = page.getByRole('complementary', { name: 'Technology details' });
  await details.getByRole('button', { name: 'Add Industry target' }).click();
  await expect(details).toContainText('Research targets: Industry');
  await page.getByRole('button', { name: 'Starship Design Available' }).click();
  await details.getByRole('button', { name: 'Add Starship Design target' }).click();
  await expect(details).toContainText('Research targets: Industry, Starship Design');
  await expect(details.getByRole('list', { name: 'Research target progress' })).toContainText('Next: Industry');
  await expect(details.getByRole('list', { name: 'Research target progress' })).toContainText('Next: Starship Design');
  await expect(page.getByRole('button', { name: 'Industry Available' })).toHaveAttribute('data-targeted', 'true');
  await expect(page.getByRole('button', { name: 'Starship Design Available' })).toHaveAttribute('data-targeted', 'true');
  await page.reload();
  await expect(details).toContainText('Research targets: Industry, Starship Design');
  await details.getByRole('button', { name: 'Remove Industry target' }).click();
  await expect(details).toContainText('Research targets: Starship Design');
  await details.getByRole('button', { name: 'Clear all targets' }).click();
  await expect(details).toContainText('Research targets: None');
});

test('repeat previous allocations within available points', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const orders: Record<string, number> = { '2': 0, '3': 0 };
  await page.route('**/api/v1/demo/research**', (route) => {
    if (route.request().method() === 'PUT') orders[route.request().url().split('/').at(-1)!] = route.request().postDataJSON().points;
    const used = orders['2']! + orders['3']!;
    return route.fulfill({ json: { previous_allocations: { '2': 10, '3': 10 }, available_points: 15 - used, used_points: used, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 0, ordered_points: orders['2'] },
      { id: '3', completed: false, current_points: 0, ordered_points: orders['3'] },
    ] } });
  });
  await page.goto('/game-demo/research');
  await page.getByRole('button', { name: 'Repeat last round' }).click();
  await expect.poll(() => orders['2']! + orders['3']!).toBe(15);
  expect(orders).toEqual({ '2': 10, '3': 5 });
  await page.reload();
  await expect(page.getByText(/0 research points available/)).toBeVisible();
});

test('clearing repeated allocations while saves are in flight eventually clears every order', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const orders: Record<string, number> = { '2': 0, '3': 0 };
  await page.route('**/api/v1/demo/research**', async (route) => {
    if (route.request().method() === 'PUT') {
      const id = route.request().url().split('/').at(-1)!;
      await new Promise((resolve) => setTimeout(resolve, 300));
      orders[id] = route.request().postDataJSON().points;
    }
    const used = orders['2']! + orders['3']!;
    return route.fulfill({ json: { previous_allocations: { '2': 10, '3': 10 }, available_points: 15 - used, used_points: used, technologies: [
      { id: '0', completed: true, current_points: 100, ordered_points: 0 },
      { id: '2', completed: false, current_points: 0, ordered_points: orders['2'] },
      { id: '3', completed: false, current_points: 0, ordered_points: orders['3'] },
    ] } });
  });
  await page.goto('/game-demo/research');
  await page.getByRole('button', { name: 'Repeat last round' }).click();
  await page.getByRole('button', { name: 'Clear all allocations' }).click();
  await expect.poll(() => orders['2']! + orders['3']!).toBe(0);
  await expect(page.getByRole('complementary', { name: 'Technology details' }).getByText('Saved', { exact: true })).toBeVisible();
  expect(orders).toEqual({ '2': 0, '3': 0 });
  await page.reload();
  await expect(page.getByText(/Unsaved research changes were recovered/)).toHaveCount(0);
  await expect(page.getByText(/15 research points available/)).toBeVisible();
});
