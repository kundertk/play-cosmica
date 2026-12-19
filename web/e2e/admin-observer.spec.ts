import { expect, test } from '@playwright/test';

test('admin can observe an AI empire without order controls', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as unknown as { copiedActivity: string }).copiedActivity = text; } } });
  });
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'admin', nickname: 'Admin', email: 'admin@example.com', is_admin: true, created_at: '2026-01-01T00:00:00Z' } }));
  const empires = [{ id: '1', name: 'Human', ai: false, alive: true }, { id: '2', name: 'Rival', ai: true, alive: true }];
  await page.route('**/api/v1/admin/games/g1/observer/empires', (route) => route.fulfill({ json: empires }));
  await page.route('**/api/v1/admin/games/g1/observer/empires/*', (route) => {
    const id = route.request().url().split('/').at(-1)!;
    const empire = empires.find((item) => item.id === id)!;
    return route.fulfill({ json: {
      empire,
      map: { empire_id: id, round: 3, research_points_available: 7, industry_options: [], trade_routes: [], unit_movements: [], systems: [
        { id: '10', name: id === '2' ? 'Rival Home' : 'Human Home', x: 1, y: 1, owner_id: id, cities: 5, connections: [], resources: { alloy: 10, energy_crystals: 20, intelligent_arrays: 30 }, production: { alloy: 1, energy_crystals: 2, intelligent_arrays: 3 }, industry: {}, city_allocation: [5, 0, 0], pending_industry: {}, pending_industry_changes: [], industry_cities_used: 0, shipyard_capacity: 0, stationary_ships: 1, stationary_regiments: 0, orbit_ships: [], enemy_ships: [] },
      ] },
      research: { available_points: 7, used_points: 5, technologies: [{ id: '0', completed: true, current_points: 100, ordered_points: 0 }, { id: '2', completed: false, current_points: 20, ordered_points: 5 }] },
      units: [{ id: 's1', name: 'Scout', kind: 'ship', from_system: '10', to_system: '10', unit_type: 'Scout', strength: 10, rank: 'Cadet', experience: 0 }],
      production: { ship_designs: [], regiments: [], orders: [] }, designs: [], diplomacy: { credits: 0, empires: [] }, market: { prices: {}, orders: [], history: [] }, reports: [{ id: '1', round: 3, sender_id: id, message_type: 'economics', subject: 'Credit Report', body: ['Income: 10', 'Upkeep: 5'] }], battles: [],
      activity: id === '2' ? [{ round: 2, time: '2026-01-01T00:00:00Z', kind: 'decision', message: 'Earlier activity' }, { round: 3, time: '2026-01-01T00:00:01Z', kind: 'stage', message: 'Planning' }, { round: 3, time: '2026-01-01T00:00:02Z', kind: 'decision', message: 'Scout dispatched' }] : [],
      intelligence: id === '2' ? [{ system_id: '10', category: 'shipReport', round: 2, source: 'battle', details: { data: { '0': '1 - Scout' } } }] : [],
    } });
  });
  let mutations = 0;
  await page.route('**/api/v1/**', (route) => { if (route.request().method() !== 'GET') mutations++; return route.fallback(); });
  await page.goto('/admin/games/g1/observe');
  const status = page.getByLabel('Observer status');
  await expect(status).toContainText('Read only');
  await expect(status).toContainText('Rival · AI · Round 3');
  const viewport = page.viewportSize()!;
  const screen = (await page.locator('main').boundingBox())!;
  expect(screen.width).toBe(viewport.width);
  expect(screen.height).toBe(viewport.height);
  const map = page.getByRole('region', { name: 'Pannable galaxy map' });
  await map.getByRole('button', { name: /Rival Home/ }).click();
  await expect(page.getByRole('region', { name: 'Selected system' })).not.toContainText('Trade');
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('region', { name: 'Rival Home horizon' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Planet management sections' }).getByRole('button', { name: 'Units' }).click();
  await expect(page.getByRole('region', { name: 'Observed units' })).toContainText('Scout');
  await expect(page.getByRole('button', { name: 'Move selected' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Observer sections' }).getByRole('button', { name: 'Research' }).click();
  await expect(page.getByRole('region', { name: 'Technology tree' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Set allocation' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Observer sections' }).getByRole('button', { name: 'Reports' }).click();
  const reports = page.getByRole('region', { name: 'Observed reports' });
  await reports.getByText('Round 3 · Credit Report').click();
  await reports.getByRole('button', { name: 'Copy report' }).click();
  await expect(reports.getByRole('status')).toHaveText('Copied');
  expect(await page.evaluate(() => (window as unknown as { copiedActivity: string }).copiedActivity)).toBe('Rival · Round 3 · Credit Report\nIncome: 10\nUpkeep: 5');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Clipboard unavailable'); } } }));
  await reports.getByRole('button', { name: 'Copy report' }).click();
  await expect(reports.getByRole('status')).toHaveText('Text selected; copy it manually.');
  await expect(reports.getByRole('textbox', { name: 'Rival · Round 3 · Credit Report copy text' })).toBeFocused();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as unknown as { copiedActivity: string }).copiedActivity = text; } } }));
  await page.getByRole('navigation', { name: 'Observer sections' }).getByRole('button', { name: 'Activity' }).click();
  const round = page.getByRole('region', { name: 'Round 3 activity' });
  const activityText = round.getByRole('textbox', { name: 'Round 3 activity text' });
  await expect(activityText).toHaveValue(/Planning[\s\S]*Scout dispatched/);
  await round.getByRole('button', { name: 'Copy round 3' }).click();
  await expect(round.getByRole('status')).toHaveText('Copied');
  const copied = await page.evaluate(() => (window as unknown as { copiedActivity: string }).copiedActivity);
  expect(copied).toContain('AI activity · Rival · Round 3');
  expect(copied).toContain('Scout dispatched');
  expect(copied).not.toContain('Earlier activity');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Clipboard unavailable'); } } }));
  await round.getByRole('button', { name: 'Copy round 3' }).click();
  await expect(round.getByRole('status')).toHaveText('Text selected; copy it manually.');
  await expect(activityText).toBeFocused();
  await page.getByRole('navigation', { name: 'Observer sections' }).getByRole('button', { name: 'Intelligence' }).click();
  await expect(page.getByRole('region', { name: 'Observed intelligence' })).toContainText('battle · round 2');
  await page.getByLabel('Observe empire').selectOption('1');
  await expect(status).toContainText('Human · Human · Round 3');
  await expect(page.getByRole('region', { name: 'Observed intelligence' })).toContainText('No intelligence recorded.');
  expect(mutations).toBe(0);
});
