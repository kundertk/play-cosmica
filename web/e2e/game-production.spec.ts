import { expect, test } from '@playwright/test';

test('queue and cancel regiment production', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { empire_id: '1', round: 1, industry_options: [], trade_routes: [], systems: [
    { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 5, connections: [], resources: null, production: null, industry: null, city_allocation: null, pending_industry: {} },
  ] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [] }));
  let orders: object[] = [];
  await page.route('**/api/v1/demo/production**', (route) => {
    if (route.request().url().endsWith('/preview')) return route.fulfill({ json: { credits: 30, alloy: 40, energy_crystals: 5, intelligent_arrays: 2, shipyard_used: 0, shipyard_available: 0, military_used: 200, military_available: 500 } });
    if (route.request().method() === 'POST') orders = [{ id: '1', system_id: '1', operation: 'Add Regiment', value: '2-1', cost_paid: { cr: 30, al: 40, ec: 5, ia: 2 }, shipyard_capacity_used: 0, military_capacity_used: 200 }];
    if (route.request().method() === 'DELETE') orders = [];
    return route.fulfill({ json: { ship_designs: [], regiments: [{ id: '1', name: 'Infantry', researched: true, power: 100, bonuses: { militia: 25 }, cost: { cr: 1800, al: 0, ec: 0, ia: 48 } }], orders } });
  });
  await page.goto('/game-demo/production');
  await page.getByLabel('Operation').selectOption('Add Regiment');
  await expect(page.getByLabel('Selected regiment details')).toContainText('Power rating 100');
  await expect(page.getByLabel('Selected regiment details')).toContainText('CR 1,800');
  await page.getByRole('button', { name: 'Add 1 quantity' }).click();
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('2');
  await page.getByRole('button', { name: 'Preview cost' }).click();
  await expect(page.getByLabel('Production cost preview')).toContainText('Military capacity 200 of 500 available');
  await page.getByLabel('Quantity', { exact: true }).fill('3');
  await expect(page.getByLabel('Production cost preview')).toHaveCount(0);
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Queue order' }).click();
  await expect(page.getByText('Haven · Train 2 × Infantry')).toBeVisible();
  await expect(page.getByText(/Cost paid: CR 30/)).toContainText('Capacity: military 200');
  await expect(page.getByText(/Scheduled for resolution of round 1/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('No production orders.')).toBeVisible();
});

test('a researched library design appears in the game shipyard and can be previewed', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', is_admin: false } }));
  await page.route('**/api/v1/games/test/map', (route) => route.fulfill({ json: { empire_id: '1', systems: [{ id: '2', name: 'Ydraco', owner_id: '1', shipyard_capacity: 0 }, { id: '1', name: 'Cygnu', owner_id: '1', shipyard_capacity: 100 }] } }));
  await page.route('**/api/v1/games/test/units', (route) => route.fulfill({ json: [] }));
  const stats = { battle_value: 20, cost: { cr: 2400, al: 240, ec: 120, ia: 60 }, mass: 4000, accel: 10, rotation: 5, power: 200, battery: 0, weapon_power: 50, radar: 0, jamming: 0, repair: 0, marines: 0, max_hp: 400, comps: 1, quads: { fore: { slots: 1, weapons: 1 } }, shield: 100, armor: 200 };
  const catalog = { ship_hulls: [{ id: '1', name: 'Scout', slots: 4, researched: true }], drone_hulls: [], components: [{ id: '1', researched: true }], weapons: [{ id: '1', name: 'Laser', researched: true }], component_limits: {}, weapon_limits: {} };
  const design = { id: 'stock:SCT', kind: 'ship', name: 'Needle', hull: '1', hull_name: 'Scout', hull_abr: 'SCT', stock: true, ok: true, battle_value: 20, stats, errors: [], warnings: [], quads: { fore: { components: ['1'], weapons: [{ type: '1', facing: 0, drone: null }] } } };
  await page.route('**/api/v1/designs', (route) => route.fulfill({ json: [design] }));
  await page.route('**/api/v1/games/test/designer', (route) => route.fulfill({ json: { catalog, designs: [], designs_left: 2 } }));
  let previewed: unknown = null;
  await page.route('**/api/v1/games/test/production**', (route) => {
    if (route.request().url().endsWith('/preview')) {
      previewed = route.request().postDataJSON().value;
      return route.fulfill({ json: { credits: 2400, alloy: 240, energy_crystals: 120, intelligent_arrays: 60, shipyard_used: 32, shipyard_available: 100, military_used: 0, military_available: 0 } });
    }
    return route.fulfill({ json: { ship_designs: [{ id: '2', name: 'HCO1-Neutral-HCO', researched: true }], regiments: [], orders: [] } });
  });
  await page.goto('/games/test/production');
  await expect(page.getByText('Design slots remaining this turn:')).toContainText('2');
  await expect(page.getByLabel('Planet')).toHaveValue('1');
  await page.getByLabel('Planet').selectOption('2');
  await expect(page.getByLabel('Planet')).toHaveValue('2');
  await page.getByLabel('Planet').selectOption('1');
  const choices = page.getByLabel('Ship design');
  await expect(choices.getByRole('option', { name: 'Needle' })).toHaveCount(1);
  await expect(choices.getByRole('option', { name: 'HCO1-Neutral-HCO' })).toHaveCount(0);
  await expect(page.getByLabel('Selected ship details')).toContainText('1 × Laser');
  await expect(page.getByLabel('Selected ship details')).toContainText('Battle Value 20');
  await page.getByRole('button', { name: 'Preview cost' }).click();
  await expect(page.getByLabel('Production cost preview')).toContainText('Credits 2400');
  expect(previewed).toBe('1-library:stock:SCT');
});

test('shipyard hides imported duplicates but keeps different same-named designs', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', is_admin: false } }));
  await page.route('**/api/v1/games/test/map', (route) => route.fulfill({ json: { empire_id: '1', systems: [{ id: '1', name: 'Cygnu', owner_id: '1' }] } }));
  await page.route('**/api/v1/games/test/units', (route) => route.fulfill({ json: [] }));
  const catalog = { ship_hulls: [{ id: '1', name: 'Scout', slots: 4, researched: true }], drone_hulls: [], components: [{ id: '1', researched: true }, { id: '2', researched: true }], weapons: [], component_limits: {}, weapon_limits: {} };
  const design = { id: 'stock:SCT', kind: 'ship', name: 'Needle', hull: '1', ok: true, quads: { fore: { components: ['1'], weapons: [] } } };
  await page.route('**/api/v1/designs', (route) => route.fulfill({ json: [design, { ...design, id: 'different', quads: { fore: { components: ['2'], weapons: [] } } }] }));
  await page.route('**/api/v1/games/test/designer', (route) => route.fulfill({ json: { catalog, designs: [{ ...design, id: 'ship:7' }], designs_left: 2 } }));
  await page.route('**/api/v1/games/test/production', (route) => route.fulfill({ json: { ship_designs: [{ id: '7', name: 'Needle', researched: true }], regiments: [], orders: [] } }));
  await page.goto('/games/test/production');
  const choice = page.getByLabel('Ship design');
  await expect(choice.locator('option[value="7"]')).toHaveCount(1);
  await expect(choice.locator('option[value="library:stock:SCT"]')).toHaveCount(0);
  await expect(choice.locator('option[value="library:different"]')).toHaveCount(1);
});
