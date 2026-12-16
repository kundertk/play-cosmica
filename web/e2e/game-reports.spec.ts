import { expect, test } from '@playwright/test';

test('read shared demo round reports', async ({ page }) => {
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/mail', (route) => route.fulfill({ json: [
    { id: '2', round: 4, sender_id: '1', message_type: 'industry', subject: 'Industry report', body: ['Shipyard completed'] },
    { id: '1', round: 3, sender_id: '1', message_type: 'research', subject: 'Research report', body: ['Radar researched'] },
  ] }));
  await page.goto('/game-demo/reports');
  await expect(page.getByText('Shipyard completed')).toBeVisible();
  await page.getByRole('button', { name: /Research report/ }).click();
  await expect(page.getByText('Radar researched')).toBeVisible();
});
