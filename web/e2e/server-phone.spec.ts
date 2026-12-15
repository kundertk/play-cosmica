// The pages on a phone: they render, nothing is wider than the screen, the main controls are reachable.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signInAsAdmin } from './server-support';

async function noSideways(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('the pages fit a phone screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone project only');

  await page.goto('/login');
  await expect(page.getByText(/^(Sign in|Set up Cosmica)$/).first()).toBeVisible();
  await noSideways(page);
  await page.screenshot({ path: 'e2e/shots/server-phone-login.png' });

  await signInAsAdmin(page);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Admin' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create game' })).toBeVisible();
  await noSideways(page);
  await page.screenshot({ path: 'e2e/shots/server-phone-admin.png', fullPage: true });

  await page.getByRole('tab', { name: 'Accounts' }).click();
  await expect(page.getByText('admin@e2e.test')).toBeVisible();
  await noSideways(page);

  await page.goto('/games');
  await expect(page.getByRole('heading', { name: 'Games', exact: true })).toBeVisible();
  await noSideways(page);
  await page.screenshot({ path: 'e2e/shots/server-phone-games.png', fullPage: true });

  await page.goto('/account');
  await expect(page.getByText('Your account', { exact: true })).toBeVisible();
  await noSideways(page);
});
