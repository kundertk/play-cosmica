import { expect, test } from '@playwright/test';

test('open a live galaxy map and inspect visible systems', async ({ page }, info) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'p1', nickname: 'Pilot', email: 'pilot@example.com', is_admin: false, created_at: '2026-01-01T00:00:00Z' } }));
  await page.route('**/api/v1/games/demo/battles', (route) => route.fulfill({ json: [
    { id: '9', round: 3, system_id: '2', system_name: 'Farpoint', rules_version: 'v1', ticks: 100, ended_by: 'allEmpiresDone', ships: 7, survivors: 6 },
    { id: '8', round: 2, system_id: '1', system_name: 'Haven', rules_version: 'v1', ticks: 100, ended_by: 'allEmpiresDone', ships: 2, survivors: 1 },
  ] }));
  await page.route('**/api/v1/games/demo/map', (route) => route.fulfill({ json: {
    empire_id: '1', round: 4, industry_options: [{ id: '1', name: 'Basic Alloy Factory', researched: true, cost_credits: 1000, cost_alloy: 100, cost_energy_crystals: 0, cost_intelligent_arrays: 0, cities: 1 }], trade_routes: [], systems: [
      { id: '1', name: 'Haven', x: 1, y: 1, owner_id: '1', cities: 10, connections: ['2'], resources: { alloy: 20, energy_crystals: 5, intelligent_arrays: 3 }, production: { alloy: 2, energy_crystals: 1, intelligent_arrays: 0 }, industry: {}, city_allocation: [10, 0, 0], pending_industry: {} },
      { id: '2', name: 'Farpoint', x: 2, y: 2, owner_id: '2', cities: 5, connections: ['1'], resources: null, production: null, industry: null, city_allocation: null, pending_industry: null },
    ],
  } }));
  await page.route('**/api/v1/games/demo/systems/1/city-allocation', (route) => route.fulfill({ status: 400, json: { error: { code: 'invalid_allocation', message: 'Production order rejected' } } }));
  let destination = '1';
  await page.route('**/api/v1/games/demo/units**', (route) => {
    if (route.request().method() === 'PUT') destination = route.request().postDataJSON().destination ?? '1';
    return route.fulfill({ json: [{ id: 'ship1', name: 'Resolute', kind: 'ship', from_system: '1', to_system: destination }] });
  });
  await page.route('**/api/v1/games/demo/units/movement-preview', (route) => route.fulfill({ json: [
    { id: '1', status: 'invalid', reason: 'This is the starting system.', connected: false, warp_cost: null, arrival_round: 5 },
    { id: '2', status: 'valid', reason: null, connected: true, warp_cost: 0, arrival_round: 5 },
  ] }));
  await page.route('**/api/v1/games/demo/systems/1/industry/1', (route) => route.fulfill({ status: 400, json: { error: { code: 'invalid_industry', message: 'Not enough Alloy' } } }));
  await page.goto('/games/demo/galaxy');
  const recent = page.getByRole('region', { name: 'Battles last round' });
  await expect(recent).toContainText('Farpoint · 6 of 7 ships survived');
  await expect(recent).not.toContainText('Haven');
  await expect(recent.getByRole('link', { name: 'Watch replay' })).toHaveAttribute('href', '/games/demo/battles/9');
  await expect(page.getByRole('heading', { name: 'Galaxy map' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Galaxy minimap' })).toBeVisible();
  const zoom = page.getByRole('group', { name: 'Galaxy zoom' });
  const viewport = page.getByRole('region', { name: 'Pannable galaxy map' });
  const home = viewport.getByRole('button', { name: /^Haven/ });
  const homeGlobe = home.locator('.planet-map-globe');
  const otherGlobe = viewport.getByRole('button', { name: /^Farpoint/ }).locator('.planet-map-globe');
  const homeWidth = await homeGlobe.evaluate((node) => parseFloat(getComputedStyle(node).width));
  const otherWidth = await otherGlobe.evaluate((node) => parseFloat(getComputedStyle(node).width));
  expect(homeWidth).toBeGreaterThan(otherWidth);
  expect(homeWidth / otherWidth).toBeCloseTo((.5 + 10 / 80) / (.5 + 5 / 80), 2);
  const tooltip = home.locator('[role="tooltip"]');
  await expect(tooltip).toBeHidden();
  if (info.project.name !== 'phone') {
    await home.hover();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Alloy');
    await expect(tooltip).toContainText('20 +2');
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden();
    await home.focus();
    await expect(tooltip).toBeVisible();
  }
  const alignment = await viewport.evaluate((view) => {
    const line = view.querySelector('svg line')!;
    const svg = line.ownerSVGElement!;
    const canvas = svg.getBoundingClientRect();
    const globes = [...view.querySelectorAll('.planet-map-globe')].map((globe) => globe.getBoundingClientRect());
    return [
      Math.abs(canvas.left + Number(line.getAttribute('x1')) / 100 * canvas.width - (globes[0]!.left + globes[0]!.width / 2)),
      Math.abs(canvas.top + Number(line.getAttribute('y1')) / 100 * canvas.height - (globes[0]!.top + globes[0]!.height / 2)),
      Math.abs(canvas.left + Number(line.getAttribute('x2')) / 100 * canvas.width - (globes[1]!.left + globes[1]!.width / 2)),
      Math.abs(canvas.top + Number(line.getAttribute('y2')) / 100 * canvas.height - (globes[1]!.top + globes[1]!.height / 2)),
    ];
  });
  expect(Math.max(...alignment)).toBeLessThan(2);
  const homePosition = await viewport.evaluate((view) => {
    const globe = view.querySelector('.planet-map-globe')!.getBoundingClientRect();
    const bounds = view.getBoundingClientRect();
    return Math.abs(globe.left + globe.width / 2 - (bounds.left + bounds.width / 2));
  });
  expect(homePosition).toBeLessThan(3);
  const initialWidth = await viewport.evaluate((view) => view.scrollWidth);
  await zoom.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom).toContainText('120%');
  await expect.poll(() => viewport.evaluate((view) => view.scrollWidth)).toBeGreaterThan(initialWidth);
  await zoom.getByRole('button', { name: 'Zoom out' }).click();
  await expect(zoom).toContainText('100%');
  await page.getByRole('button', { name: /^Haven/ }).click();
  await expect(page.getByRole('region', { name: 'Selected system' })).toContainText('Alloy 20');
  await expect(page.getByRole('region', { name: 'Selected system' })).toContainText('+2 per turn');
  await page.getByRole('button', { name: 'View planet' }).click();
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Planet management' })).toContainText('20');
  const sections = page.getByRole('navigation', { name: 'Planet management sections' });
  await sections.getByRole('button', { name: 'Industry' }).click();
  const industry = page.getByRole('region', { name: 'Build industry' });
  await expect(industry.getByText('Choose at least 1 facility to queue construction.')).toBeVisible();
  await expect(industry.getByRole('button', { name: 'Set construction' })).toBeDisabled();
  await industry.getByLabel('Queued amount', { exact: true }).fill('1');
  await industry.getByRole('button', { name: 'Set construction' }).click();
  await expect(industry.getByRole('alert')).toHaveText('Not enough Alloy');
  await sections.getByRole('button', { name: 'Units' }).click();
  const movement = page.getByRole('region', { name: 'Unit movement' });
  await movement.getByLabel('Resolute').check();
  await movement.getByLabel('Destination').selectOption('2');
  await movement.getByRole('button', { name: 'Move selected' }).click();
  await expect(movement).toContainText('moving to Farpoint');
  await movement.getByLabel(/Resolute/).check();
  await movement.getByRole('button', { name: 'Cancel movement' }).click();
  await expect(movement).not.toContainText('moving to Farpoint');
  await sections.getByRole('button', { name: 'City' }).click();
  const production = page.getByRole('region', { name: 'City production' });
  await production.getByLabel('Alloy', { exact: true }).fill('0');
  await production.getByLabel('Energy Crystals', { exact: true }).fill('10');
  await production.getByRole('button', { name: 'Save production' }).click();
  await expect(production.getByRole('alert')).toHaveText('Production order rejected');
  await expect(page.getByRole('region', { name: 'Galaxy map in planet view' }).getByRole('button', { name: 'Haven, current planet' })).toBeDisabled();
  await page.getByRole('region', { name: 'Galaxy map in planet view' }).getByRole('button', { name: 'Warp to Farpoint' }).click();
  await expect(page.getByRole('region', { name: 'Farpoint horizon' })).toBeVisible();
  await expect(page.getByText('Detailed resources are unavailable.')).toBeVisible();
  await page.getByRole('button', { name: 'Galaxy map', exact: true }).click();
  const returnPosition = await page.getByRole('region', { name: 'Pannable galaxy map' }).evaluate((view) => {
    const globe = view.querySelectorAll('.planet-map-globe')[1]!.getBoundingClientRect();
    const bounds = view.getBoundingClientRect();
    return Math.abs(globe.left + globe.width / 2 - (bounds.left + bounds.width / 2));
  });
  expect(returnPosition).toBeLessThan(3);
  await page.getByRole('button', { name: /^Farpoint/ }).click();
  await expect(page.getByRole('region', { name: 'Selected system' })).toContainText('Detailed resources are unavailable.');
  await page.getByRole('button', { name: /^Haven/ }).dblclick();
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  await page.goto('/games/demo/galaxy?system=1&section=industry');
  await expect(page.getByRole('region', { name: 'Haven horizon' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Build industry' })).toBeVisible();
});
