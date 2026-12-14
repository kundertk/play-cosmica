import { expect, test } from '@playwright/test';

// The demo recordings were made by the engine in Node. Fighting the same requests again in a browser must give exactly the same
// battles: this is the check that the engine is deterministic in every browser engine (V8, SpiderMonkey, JavaScriptCore).
for (const id of ['duel', 'missile-storm', 'boarding', 'drone-swarm']) {
  test(`${id}: the browser re-simulates the recording exactly`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`/dev/compare/${id}`);
    const badge = page.getByTestId('sync');
    await expect(badge).toBeVisible({ timeout: 170_000 });
    await expect(badge).toContainText('in sync');
  });
}

test('a different seed makes a different battle, and the page says where it starts to differ', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/dev/compare/duel?seed=99');
  const badge = page.getByTestId('sync');
  await expect(badge).toBeVisible({ timeout: 110_000 });
  await expect(badge).toContainText('differ from tick');
});
