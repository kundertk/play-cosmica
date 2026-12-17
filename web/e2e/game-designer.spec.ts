import { expect, test } from '@playwright/test';

test('filter galaxy technology and copy a design in the shared editor', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const hull = { id: '1', name: 'Scout', abr: 'SCT', function: 'warship', slots: 4, hard_points: { fore: [], aft: [], port: [], star: [] }, researched: true, required_technology: 'Basic hulls' };
  const catalog = { ship_hulls: [hull, { ...hull, id: '2', name: 'Advanced hull', researched: false, required_technology: 'Advanced hulls' }], drone_hulls: [], components: [
    { id: '1', name: 'Basic engine', abr: 'SSE', engine: 1, researched: true, required_technology: 'Engines' },
    { id: '2', name: 'Advanced engine', abr: 'PSE', engine: 2, researched: false, required_technology: 'Advanced engines' },
  ], weapons: [], component_limits: {}, weapon_limits: {} };
  const design = { id: 'ship:1', kind: 'ship', name: 'Patrol', hull: '1', hull_name: 'Scout', hull_abr: 'SCT', stock: false, ok: true, researched: true, battle_value: 10, errors: [], warnings: [], stats: null, quads: { fore: { components: ['1'], weapons: [] }, aft: { components: [], weapons: [] }, port: { components: [], weapons: [] }, star: { components: [], weapons: [] } } };
  let saved = '';
  await page.route('**/api/v1/demo/designer**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/check')) return route.fulfill({ json: { ok: true, errors: [], warnings: [], stats: null } });
    if (url.endsWith('/designs')) { saved = route.request().postDataJSON().name; return route.fulfill({ json: 'ship:2' }); }
    return route.fulfill({ json: { catalog, designs_left: 5, designs: saved ? [design, { ...design, id: 'ship:2', name: saved }] : [design] } });
  });
  await page.goto('/game-demo/designs');
  await page.getByRole('link', { name: 'Copy and edit' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Copy of Patrol');
  const hulls = page.getByLabel('Hull', { exact: true });
  await expect(hulls.getByRole('option', { name: /Advanced hull/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Component palette' })).not.toContainText('Advanced engine');
  await page.getByLabel('Show only researched technology').uncheck();
  await expect(hulls.getByRole('option', { name: /Advanced hull.*Advanced hulls/ })).toBeDisabled();
  await expect(page.getByLabel('Component to fill slots with').getByRole('option', { name: /Advanced engine.*Advanced engines/ })).toBeDisabled();
  await page.getByLabel('Name', { exact: true }).fill('My Patrol');
  await page.getByRole('button', { name: 'Save design' }).click();
  await expect(page).toHaveURL(/designs\/ship(%3A|:)2/);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('My Patrol');
});
