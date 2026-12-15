// The main flow on the real server: setup code -> admin -> create a galaxy game -> game code -> a second account registers with
// it -> the admin starts the game -> the status page shows the round, and updates by itself when the round ends.
import { expect, test } from '@playwright/test';
import { ADMIN, PLAYER, newPage, setupCode } from './server-support';

test('setup code, admin, game code, second player, start, round', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'the phone project has its own spec');

  // 1. the first visit asks for the setup code
  await page.goto('/');
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByText('Set up Cosmica', { exact: true })).toBeVisible();
  await page.getByLabel('Setup code').fill(setupCode());
  await page.getByLabel('Email', { exact: true }).fill(ADMIN.email);
  await page.getByLabel('Nickname').fill(ADMIN.nickname);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Create the admin account' }).click();

  // 2. the admin page: create a galaxy game
  await expect(page).toHaveURL(/\/admin$/);
  await page.getByLabel('Name').fill('E2E game');
  await page.getByLabel('Round length (minutes)').fill('60');
  await page.getByRole('button', { name: 'Create game' }).click();
  const row = page.getByTestId('admin-game').filter({ hasText: 'E2E game' });
  await expect(row).toBeVisible();
  const code = (await row.getByTestId('game-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  // 3. a second person registers with the game code and lands in the game
  const guest = await newPage(browser);
  await guest.goto(`/register?code=${code}`);
  await expect(guest.getByLabel('Game code')).toHaveValue(code);
  await guest.getByLabel('Email', { exact: true }).fill(PLAYER.email);
  await guest.getByLabel('Nickname').fill(PLAYER.nickname);
  await guest.getByLabel('Password', { exact: true }).fill(PLAYER.password);
  await guest.getByRole('button', { name: 'Register' }).click();
  await expect(guest).toHaveURL(/\/games\/[0-9a-f-]{36}$/);
  await expect(guest.getByText('Waiting for the admin to start the game')).toBeVisible();
  await expect(guest.getByTestId('players')).toContainText(PLAYER.nickname);

  // 4. the admin starts the game (the galaxy is generated in the background)
  await expect(row).toContainText(PLAYER.nickname);        // the admin page learned about the new player by itself
  await row.getByRole('button', { name: 'Start' }).click();
  await expect(row.getByText('Running', { exact: true })).toBeVisible({ timeout: 90_000 });

  // 5. the status page shows the round; the guest's page changed by itself (WebSocket)
  await expect(guest.getByTestId('round')).toHaveText(/^Round \d+$/, { timeout: 30_000 });
  const first = Number(/\d+/.exec((await guest.getByTestId('round').textContent())!)![0]);
  await expect(guest.getByTestId('deadline')).toContainText('Round ends in');
  await expect(guest.getByText('Your empire: 1')).toBeVisible();

  // 6. the only human ends their turn: the round ends at once and the page shows the next round
  await guest.getByRole('button', { name: 'End my turn' }).click();
  await expect(guest.getByTestId('round')).toHaveText(`Round ${first + 1}`, { timeout: 60_000 });
  await expect(guest.getByRole('button', { name: 'End my turn' })).toBeVisible();

  // 7. the admin sees the same round on the game page
  await page.goto(guest.url().replace(/^https?:\/\/[^/]+/, ''));
  await expect(page.getByTestId('round')).toHaveText(`Round ${first + 1}`);
  await guest.context().close();
});
