import { expect, test } from '@playwright/test';

test('filter galaxy technology and copy a design in the shared editor', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const hull = { id: '1', name: 'Scout', abr: 'SCT', function: 'warship', slots: 4, hard_points: { fore: [], aft: [], port: [], star: [] }, researched: true, required_technology: 'Basic hulls' };
  const catalog = { ship_hulls: [hull, { ...hull, id: '2', name: 'Advanced hull', researched: false, required_technology: 'Advanced hulls' }], drone_hulls: [], components: [
    { id: '1', name: 'Basic engine', abr: 'SSE', engine: 1, researched: true, required_technology: 'Engines' },
    { id: '2', name: 'Advanced engine', abr: 'PSE', engine: 2, researched: false, required_technology: 'Advanced engines' },
  ], weapons: [{ id: '1', name: 'Advanced laser', abr: 'AL', slots: 1, researched: false, required_technology: 'Advanced lasers' }], component_limits: {}, weapon_limits: {} };
  const design = { id: 'ship:1', kind: 'ship', name: 'Patrol', hull: '1', hull_name: 'Scout', hull_abr: 'SCT', stock: false, ok: true, researched: true, battle_value: 10, errors: [], warnings: [], stats: null, quads: { fore: { components: ['1'], weapons: [] }, aft: { components: [], weapons: [] }, port: { components: [], weapons: [] }, star: { components: [], weapons: [] } } };
  let saved = '';
  await page.route('**/api/v1/demo/designer**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/check')) return route.fulfill({ json: { ok: true, errors: [], warnings: [], stats: { battle_value: 10, accel: 1, rotation: 1, power: 5, weapon_power: 10, shield: 0, armor: 0, max_hp: 10, marines: 0, cost: {} } } });
    if (url.endsWith('/designs')) { saved = route.request().postDataJSON().name; return route.fulfill({ json: 'ship:2' }); }
    return route.fulfill({ json: { catalog, designs_left: 5, designs: saved ? [design, { ...design, id: 'ship:2', name: saved }] : [design] } });
  });
  await page.goto('/game-demo/designs');
  await page.getByRole('link', { name: 'Copy and edit' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Copy of Patrol');
  const hulls = page.getByLabel('Hull', { exact: true });
  await expect(hulls.getByRole('option', { name: /Advanced hull.*Advanced hulls/ })).toBeDisabled();
  const palette = page.getByRole('region', { name: 'Component palette' });
  await expect(palette.getByRole('button', { name: /Advanced engine.*Requires Advanced engines/ })).toBeDisabled();
  await expect(page.getByLabel('Component to fill slots with').getByRole('option', { name: /Advanced engine.*Advanced engines/ })).toBeDisabled();
  await expect(page.getByLabel('Weapon to add').getByRole('option', { name: /Advanced laser.*Advanced lasers/ })).toBeDisabled();
  await expect(page.getByText('Design slots remaining this turn:')).toContainText('5');
  await expect(page.getByText(/Power output \(5\) is below weapons draw \(10\)/)).toBeVisible();
  await page.getByLabel('Show only researched technology').check();
  await expect(hulls.getByRole('option', { name: /Advanced hull/ })).toHaveCount(0);
  await expect(palette).not.toContainText('Advanced engine');
  await page.getByLabel('Name', { exact: true }).fill('My Patrol');
  await page.getByRole('button', { name: 'Save design' }).click();
  await expect(page).toHaveURL(/designs\/ship(%3A|:)2/);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('My Patrol');
});

test('browse by type and prevent saving an invalid unnamed drone', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const hull = { id: '101', name: 'Light drone', abr: 'LND', function: 'drone', slots: 4, hard_points: { fore: [], aft: [], port: [], star: [] }, researched: true, required_technology: 'Drones' };
  const catalog = { ship_hulls: [], drone_hulls: [hull], components: [], weapons: [], component_limits: {}, weapon_limits: {} };
  const design = { id: 'drone:1', kind: 'drone', name: 'Spark', hull: '101', hull_name: 'Light drone', hull_abr: 'LND', stock: false, ok: true, researched: true, battle_value: 10, errors: [], warnings: [], stats: null, quads: {} };
  await page.route('**/api/v1/demo/designer**', (route) => route.fulfill({ json: route.request().url().endsWith('/check') ? { ok: false, errors: ['Your Drone Design does not have any Power Plant components'], warnings: [], stats: null } : { catalog, designs_left: 5, designs: [design] } }));
  await page.goto('/game-demo/designs');
  await page.getByRole('button', { name: 'Ships', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Spark' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Drones', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Spark' })).toBeVisible();
  await page.getByLabel('Search designs').fill('carrier');
  await expect(page.getByRole('heading', { name: 'Spark' })).toHaveCount(0);
  await page.getByRole('link', { name: 'New drone' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');
  await expect(page.getByText('Not valid')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save design' })).toBeDisabled();
  await page.getByLabel('Name', { exact: true }).fill('Test drone');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Test drone');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/game-demo\/designs$/);
});
