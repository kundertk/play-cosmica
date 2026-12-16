import { expect, test } from '@playwright/test';

test('change diplomacy and set a credit transfer', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  const state = { credits: 100, empires: [{ id: '2', name: 'Orion', alive: true, relation: 'No Relations', intent: 'none', their_intent: 'none', credits_pending: 0 }] };
  await page.route('**/api/v1/demo/diplomacy**', (route) => {
    if (route.request().url().endsWith('/intent')) state.empires[0]!.intent = route.request().postDataJSON().intent;
    if (route.request().url().endsWith('/credits')) { state.empires[0]!.credits_pending = route.request().postDataJSON().amount; state.credits = 100 - state.empires[0]!.credits_pending; }
    return route.fulfill({ json: state });
  });
  await page.goto('/game-demo/diplomacy');
  const empire = page.getByRole('region', { name: 'Orion diplomacy' });
  await empire.getByRole('button', { name: 'Improve relations' }).click();
  await expect(empire).toContainText('Your intent: increase');
  await empire.getByLabel('Credits to Orion').fill('25');
  await empire.getByRole('button', { name: 'Set transfer' }).click();
  await expect(empire).toContainText('Currently queued: 25');
  await expect(page.getByText('Available credits: 75')).toBeVisible();
});
