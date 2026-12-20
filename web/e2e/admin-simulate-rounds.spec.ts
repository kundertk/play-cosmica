import { expect, test } from '@playwright/test';

async function prepare(page: import('@playwright/test').Page, behavior: 'success' | 'failure' | 'stop' | 'finished' | 'concurrent') {
  const game = { id: 'g1', name: 'Test galaxy', kind: 'galaxy', state: 'running', map: '2player-quickstart.map', max_players: 2, player_count: 1, round: 6, round_length_minutes: 60, round_ends_at: null, created_at: '2026-01-01T00:00:00Z', started_at: null, players: [], joined: false, my_empire_id: null, settings: {}, code: null, last_error: null };
  let calls = 0;
  let release: (() => void) | undefined;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: true } }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: { id: 'admin', nickname: 'Admin', email: 'admin@example.com', is_admin: true } }));
  await page.route('**/api/v1/admin/maps', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/admin/games', (route) => route.fulfill({ json: [game] }));
  await page.route('**/api/v1/admin/games/g1/force-round', async (route) => {
    calls++;
    if (behavior === 'stop' && calls === 1) await hold;
    if (behavior === 'failure' && calls === 2) return route.fulfill({ status: 500, json: { error: { code: 'round_failed', message: 'Round failed.' } } });
    game.round += behavior === 'concurrent' ? 2 : 1;
    if (behavior === 'finished') game.state = 'finished';
    return route.fulfill({ json: game });
  });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/admin');
  const row = page.getByTestId('admin-game').filter({ hasText: 'Test galaxy' });
  await expect(row).toBeVisible();
  return { row, calls: () => calls, release: () => release?.() };
}

test('advance the requested number of rounds and show progress', async ({ page }) => {
  const { row, calls } = await prepare(page, 'success');
  await row.getByLabel('Rounds to simulate for Test galaxy').fill('3');
  await row.getByRole('button', { name: 'Simulate rounds' }).click();
  await expect(row.getByRole('status')).toHaveText('Completed 3 of 3 rounds · current round 9.');
  expect(calls()).toBe(3);
  await expect(row).toContainText('round 9');
});

test('stop after a failed round without retrying', async ({ page }) => {
  const { row, calls } = await prepare(page, 'failure');
  await row.getByLabel('Rounds to simulate for Test galaxy').fill('3');
  await row.getByRole('button', { name: 'Simulate rounds' }).click();
  await expect(row.getByRole('alert')).toContainText('Stopped after 1 completed round: Round failed.');
  expect(calls()).toBe(2);
});

test('stop after the current round', async ({ page }) => {
  const { row, calls, release } = await prepare(page, 'stop');
  await row.getByLabel('Rounds to simulate for Test galaxy').fill('3');
  await row.getByRole('button', { name: 'Simulate rounds' }).click();
  await expect(row.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect.poll(calls).toBe(1);
  await row.getByRole('button', { name: 'Stop' }).click();
  release();
  await expect(row.getByRole('status')).toHaveText('Stopped after 1 of 3 rounds.');
  expect(calls()).toBe(1);
});

test('stop if the game finishes', async ({ page }) => {
  const { row, calls } = await prepare(page, 'finished');
  await row.getByLabel('Rounds to simulate for Test galaxy').fill('3');
  await row.getByRole('button', { name: 'Simulate rounds' }).click();
  await expect(row.getByRole('status')).toHaveText('Stopped after 1 of 3 rounds: the game finished.');
  expect(calls()).toBe(1);
});

test('stop if another action also advances the game', async ({ page }) => {
  const { row, calls } = await prepare(page, 'concurrent');
  await row.getByLabel('Rounds to simulate for Test galaxy').fill('3');
  await row.getByRole('button', { name: 'Simulate rounds' }).click();
  await expect(row.getByRole('alert')).toContainText('game changed concurrently');
  expect(calls()).toBe(1);
});
