import { expect, test } from '@playwright/test';
import { newPage, signInAsAdmin } from './server-support';

test.use({ actionTimeout: 20_000 });

test('two players design fleets, fight two rounds, and watch the replay', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const name = `Arena ${info.project.name}`;
  const ship = `Needle ${info.project.name}`;
  await signInAsAdmin(page);
  await page.goto('/admin');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Kind').selectOption('arena');
  await page.getByLabel('Players', { exact: true }).fill('2');
  await page.getByLabel('Rounds', { exact: true }).fill('2');
  await page.getByLabel('Battle Value limit').fill('500');
  await page.getByLabel('Round length (minutes)').fill('5');
  await page.getByRole('button', { name: 'Create game' }).click();
  const row = page.getByTestId('admin-game').filter({ hasText: name });
  const code = (await row.getByTestId('game-code').innerText()).trim();

  const guest = await newPage(browser);
  try {
    await guest.goto(`/register?code=${code}`);
    await guest.getByLabel('Email', { exact: true }).fill(`arena-${info.project.name}@e2e.test`);
    await guest.getByLabel('Nickname').fill(`Pilot ${info.project.name}`);
    await guest.getByLabel('Password', { exact: true }).fill('arena pilot password');
    await guest.getByRole('button', { name: 'Register' }).click();
    await expect(guest).toHaveURL(/\/games\/[0-9a-f-]{36}$/);
    const game = new URL(guest.url()).pathname;

    await page.goto(game);
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();
    await page.getByRole('navigation').getByRole('link', { name: 'Admin' }).click();
    await row.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(row.getByText('Running', { exact: true })).toBeVisible();
    await expect(guest.getByTestId('round')).toHaveText('Round 1 of 2');

    await page.getByRole('navigation').getByRole('link', { name: 'Designs' }).click();
    await page.getByRole('link', { name: 'Needle', exact: true }).click();
    await page.getByRole('button', { name: 'Copy and edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit design' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.getByLabel('Name', { exact: true }).fill(ship);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
    await page.goto(game);

    for (const round of [1, 2]) {
      await expect(page.getByTestId('round')).toHaveText(`Round ${round} of 2`);
      await expect(guest.getByTestId('round')).toHaveText(`Round ${round} of 2`);
      const designSelect = page.getByLabel('Design to add');
      const customShip = designSelect.locator('optgroup[label="Your designs"] option').filter({ hasText: ship });
      await designSelect.selectOption(await customShip.getAttribute('value') as string);
      await page.getByRole('radio', { name: `Flagship: ${ship}` }).check();
      await page.getByRole('button', { name: 'Save and ready' }).click();
      await expect(page.getByRole('button', { name: 'Not ready, change my fleet' })).toBeVisible();
      await expect(guest.getByTestId('players')).toContainText('Ready');
      await expect(guest.getByText(ship, { exact: true })).toHaveCount(0);
      await guest.getByLabel('Design to add').selectOption('stock:SCT');
      await guest.getByRole('button', { name: 'Save and ready' }).click();

      await page.getByTestId('rounds').getByRole('link', { name: new RegExp(`Round ${round}`) }).click({ timeout: 60_000 });
      await expect(page.getByTestId('places').locator('tbody tr')).toHaveCount(2);
      await page.getByRole('button', { name: `1 × ${ship}` }).click();
      await expect(page.getByTestId('design-summary')).toContainText(ship);
      await page.getByRole('link', { name: 'Watch the battle' }).click();
      await expect(page.getByRole('heading', { name: `${name}, round ${round}` })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const position = page.getByRole('slider', { name: 'Position in the battle' });
      const start = await position.getAttribute('min');
      const end = await position.getAttribute('max');
      await position.press('End');
      await expect(position).toHaveAttribute('aria-valuenow', end!);
      await position.press('Home');
      await expect(position).toHaveAttribute('aria-valuenow', start!);
      await page.getByRole('link', { name: 'Results' }).click();
      await page.getByRole('link', { name: 'Back to the game' }).click();
    }

    await expect(page.getByTestId('podium').locator('li')).toHaveCount(2);
    await expect(guest.getByTestId('finished')).toContainText('2 rounds');
  } finally {
    await guest.context().close();
  }
});
