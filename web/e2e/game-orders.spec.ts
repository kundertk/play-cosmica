import { expect, test } from '@playwright/test';

test('review and cancel orders from multiple game systems', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  let routes = [{ id: '1-2-REG', from_system: '1', to_system: '2', kind: 'REG', one_time: false, alloy: 10, energy_crystals: 0, intelligent_arrays: 0, can_cancel: true, multi_hop: true }];
  await page.route('**/api/v1/demo/map', (route) => route.fulfill({ json: { round: 3, industry_options: [], trade_routes: routes, systems: [
    { id: '1', name: 'Haven', pending_industry: {} },
    { id: '2', name: 'Orion', pending_industry: {} },
  ] } }));
  await page.route('**/api/v1/demo/trade/**', (route) => { routes = []; return route.fulfill({ json: {} }); });
  let points = 25;
  await page.route('**/api/v1/demo/research**', (route) => {
    if (route.request().method() === 'PUT') points = route.request().postDataJSON().points;
    return route.fulfill({ json: { technologies: [{ id: '2', ordered_points: points }] } });
  });
  await page.route('**/api/v1/demo/production', (route) => route.fulfill({ json: { ship_designs: [{ id: '4', name: 'Patrol' }], regiments: [], orders: [{ id: '1', system_id: '1', operation: 'Add Ship', value: '3-4' }] } }));
  await page.route('**/api/v1/demo/units', (route) => route.fulfill({ json: [
    { id: 's1', kind: 'ship', name: 'Explorer', from_system: '1', to_system: '2' },
  ] }));
  await page.route('**/api/v1/demo/market', (route) => route.fulfill({ json: { orders: [] } }));
  await page.route('**/api/v1/demo/diplomacy', (route) => route.fulfill({ json: { empires: [] } }));
  await page.goto('/game-demo/orders');
  await expect(page.getByText('Research · Industry · 25 points')).toBeVisible();
  await expect(page.getByText('Explorer · Haven → Orion')).toBeVisible();
  await expect(page.getByText('Haven · Build 3 × Patrol')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Production orders' })).toContainText('Patrol');
  await expect(page.getByRole('region', { name: 'Movement orders' })).toContainText('Explorer');
  await expect(page.getByRole('region', { name: 'Trade routes' })).toContainText('Haven → Orion · 10 Alloy');
  await page.getByRole('button', { name: 'Cancel Research · Industry · 25 points' }).click();
  await expect(page.getByText('Research · Industry · 25 points')).toHaveCount(0);
  await expect(page.getByText('Order cancelled.')).toBeVisible();
  await expect(page.getByText('Explorer · Haven → Orion')).toBeVisible();
  await page.getByRole('region', { name: 'Trade routes' }).getByRole('button', { name: /Cancel Haven → Orion/ }).click();
  await page.getByRole('group', { name: 'Confirm route cancellation' }).getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(page.getByRole('region', { name: 'Trade routes' })).toContainText('No visible trade routes');
});

test('turn controls on orders use the lobby ready action', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', is_admin: false } }));
  let ready = false;
  let calls = 0;
  const game = () => ({ id: 'test', kind: 'galaxy', state: 'running', round: 9, round_ends_at: null, players: [{ nickname: 'Pilot', is_you: true, ready }] });
  await page.route('**/api/v1/games/test/ready', async (route) => { calls++; ready = route.request().postDataJSON().ready; await new Promise((resolve) => setTimeout(resolve, 300)); return route.fulfill({ json: game() }); });
  await page.route('**/api/v1/games/test', (route) => route.fulfill({ json: game() }));
  await page.route('**/api/v1/games/test/map', (route) => route.fulfill({ json: { round: 9, industry_options: [], systems: [] } }));
  await page.route('**/api/v1/games/test/research', (route) => route.fulfill({ json: { technologies: [] } }));
  await page.route('**/api/v1/games/test/production', (route) => route.fulfill({ json: { orders: [] } }));
  await page.route('**/api/v1/games/test/units', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/games/test/market', (route) => route.fulfill({ json: { orders: [] } }));
  await page.route('**/api/v1/games/test/diplomacy', (route) => route.fulfill({ json: { empires: [] } }));
  await page.goto('/games/test/orders');
  await expect(page.getByRole('region', { name: 'Production orders' })).toContainText('No production orders');
  await expect(page.getByRole('region', { name: 'Movement orders' })).toContainText('No movement orders');
  await expect(page.getByRole('region', { name: 'Trade routes' })).toContainText('No visible trade routes');
  await expect(page.getByRole('region', { name: 'Turn status' })).toContainText('Round 9');
  await page.getByRole('button', { name: 'End my turn' }).click();
  await expect(page.getByRole('status')).toContainText('Ending your turn; the round may be resolving');
  await expect(page.getByRole('button', { name: 'Take back my turn' })).toBeVisible();
  expect(calls).toBe(1);
});

test('end-turn checklist offers contextual actions without submitting until confirmed', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', is_admin: false } }));
  let calls = 0;
  const game = { id: 'test', kind: 'galaxy', state: 'running', round: 9, round_ends_at: null, players: [{ nickname: 'Pilot', is_you: true, ready: false }] };
  await page.route('**/api/v1/games/test/ready', (route) => { calls++; return route.fulfill({ json: game }); });
  await page.route('**/api/v1/games/test', (route) => route.fulfill({ json: game }));
  const option = { id: '1', name: 'Basic Alloy Factory', researched: true, cities: 1, cost_credits: 100, cost_alloy: 10, cost_energy_crystals: 5, cost_intelligent_arrays: 0 };
  let used = 6;
  let researchAvailable = 5;
  let enemies = 2;
  let shipQueued = false;
  const map = () => ({ empire_id: '1', round: 9, research_points_available: researchAvailable, industry_options: [option], trade_routes: [], systems: [
    { id: '1', name: 'Haven', owner_id: '1', cities: 10, city_allocation: [10, 0, 0], industry_cities_used: used, shipyard_capacity: 10, enemy_ships: enemies ? [{ count: enemies }] : [], resources: { alloy: 100, energy_crystals: 100, intelligent_arrays: 0 }, pending_industry: {} },
    { id: '2', name: 'Enemy', owner_id: '2', cities: 10, industry_cities_used: null, pending_industry: null },
  ] });
  await page.route('**/api/v1/games/test/map', (route) => route.fulfill({ json: map() }));
  await page.route('**/api/v1/games/test/systems/1/industry/1', (route) => { used = 7; return route.fulfill({ json: map() }); });
  await page.route('**/api/v1/games/test/research', (route) => route.fulfill({ json: { technologies: [] } }));
  await page.route('**/api/v1/games/test/production', (route) => route.fulfill({ json: { orders: shipQueued ? [{ system_id: '1', operation: 'Add Ship' }] : [] } }));
  await page.route('**/api/v1/games/test/units', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/games/test/market', (route) => route.fulfill({ json: { orders: [] } }));
  await page.route('**/api/v1/games/test/diplomacy', (route) => route.fulfill({ json: { empires: [] } }));
  await page.goto('/games/test/orders');
  await expect(page.getByRole('link', { name: /Shipyard and military.*1 yard without ships queued/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Research: 5 research points to allocate' })).toBeVisible();
  await page.getByRole('button', { name: 'End my turn' }).click();
  const checklist = page.getByRole('region', { name: 'Before ending your turn' });
  await expect(checklist).toContainText('5 research points are unallocated');
  await expect(checklist).toContainText('Haven: 4 cities have no facility');
  await expect(checklist).toContainText('Haven: 2 enemy ships in orbit');
  await expect(checklist).toContainText('Haven: no ships queued at its shipyard');
  await expect(checklist).not.toContainText('Enemy');
  await expect(checklist.getByRole('link', { name: 'Build industry' })).toHaveAttribute('href', '/games/test/galaxy?system=1&section=industry');
  await expect(checklist.getByRole('button', { name: 'Queue 1 Basic Alloy Factory' })).toBeVisible();
  await expect(checklist).toContainText('Estimated +20 alloy per turn');
  expect(calls).toBe(0);
  await checklist.getByRole('button', { name: 'Queue 1 Basic Alloy Factory' }).click();
  await expect(checklist).toContainText('Haven: 3 cities have no facility');
  await checklist.getByRole('link', { name: 'Review research' }).click();
  await expect(checklist).toBeVisible();
  researchAvailable = 0;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(checklist).not.toContainText('research points are unallocated');
  await expect(checklist).toContainText('Haven: 3 cities have no facility');
  used = 10; enemies = 0; shipQueued = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(checklist.getByRole('button', { name: 'End turn', exact: true })).toBeVisible();
  await expect(checklist).not.toContainText('no facility');
  await expect(checklist).not.toContainText('enemy ships');
  await expect(checklist).not.toContainText('no ships queued');
  await page.getByRole('navigation', { name: 'Game sections' }).getByRole('link', { name: 'Orders', exact: true }).click();
  used = 7; enemies = 2; shipQueued = false; researchAvailable = 5;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(checklist).toContainText('5 research points are unallocated');
  await checklist.getByRole('button', { name: 'Cancel' }).click();
  expect(calls).toBe(0);
  await page.getByRole('button', { name: 'End my turn' }).click();
  await checklist.getByRole('button', { name: 'Use automatic allocation this turn' }).click();
  await expect(checklist).not.toContainText('research points are unallocated');
  await checklist.getByRole('button', { name: 'Don’t remind me about empty shipyards' }).click();
  await expect(checklist).not.toContainText('no ships queued');
  await checklist.getByRole('button', { name: 'End turn anyway' }).click();
  await expect.poll(() => calls).toBe(1);
});
