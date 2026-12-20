import { expect, test } from '@playwright/test';

test('read shared demo round reports', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as unknown as { copiedReport: string }).copiedReport = text; } } });
  });
  await page.route('**/api/v1/auth/config', (route) => route.fulfill({ json: { signed_in: false } }));
  await page.route('**/api/v1/demo/diplomacy', (route) => route.fulfill({ json: { credits: 100, empires: [{ id: '2', name: 'Orion', alive: true, relation: 'No Relations', intent: 'none', their_intent: 'none', credits_pending: 0 }] } }));
  const battle = { id: '1', round: 3, system_id: '1', system_name: 'Haven', rules_version: '6f2e7d45571d504d', ticks: 100, ended_by: 'allEmpiresDone', ships: 2, survivors: 1 };
  await page.route('**/api/v1/demo/battles**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/recording')) return route.fulfill({ path: 'public/demos/duel.recording.json.gz', contentType: 'application/octet-stream' });
    if (url.endsWith('/rules')) return route.fulfill({ path: 'public/demos/rules/6f2e7d45571d504d.json', contentType: 'application/json' });
    return route.fulfill({ json: url.endsWith('/battles') ? [battle] : battle });
  });
  await page.route('**/api/v1/demo/mail', (route) => route.fulfill({ json: [
    { id: '2', round: 4, sender_id: '1', message_type: 'industry', subject: 'Industry report', body: ['Shipyard completed'] },
    { id: '1', round: 3, sender_id: '1', message_type: 'research', subject: 'Research report', body: ['Radar researched'] },
  ] }));
  let sent = '';
  await page.route('**/api/v1/demo/mail', (route) => {
    if (route.request().method() === 'POST') sent = route.request().postDataJSON().message;
    return route.fallback();
  });
  await page.goto('/game-demo/reports');
  await expect(page.getByText('Shipyard completed')).toBeVisible();
  await page.getByRole('button', { name: /Research report/ }).click();
  await expect(page.getByText('Radar researched')).toBeVisible();
  await page.getByRole('button', { name: 'Copy report' }).click();
  expect(await page.evaluate(() => (window as unknown as { copiedReport: string }).copiedReport)).toBe('Round 3 · Research report\nRadar researched');
  await page.getByRole('navigation', { name: 'Game sections' }).getByRole('link', { name: 'Diplomacy' }).click();
  await page.getByLabel('Message', { exact: true }).fill('Greetings');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Message sent.')).toBeVisible();
  expect(sent).toBe('Greetings');
  await page.getByRole('navigation', { name: 'Game sections' }).getByRole('link', { name: 'Round reports' }).click();
  await expect(page.getByRole('region', { name: 'Battle history' })).toContainText('1 of 2 ships survived');
  await page.getByRole('button', { name: 'View battle details' }).click();
  const outcome = page.getByLabel('Battle outcome');
  await expect(outcome).toContainText('Yellow Empire');
  await expect(outcome).toContainText('Brown Empire');
  await expect(outcome).toContainText('SDN13-Neutral-SDN-223 · SDN · Survived');
  await expect(outcome).toContainText('condition');
  await page.getByRole('link', { name: 'Watch replay' }).click();
  await expect(page.getByRole('heading', { name: 'Haven · Round 3' })).toBeVisible();
  const position = page.getByRole('slider', { name: 'Position in the battle' });
  await expect(position).toBeVisible();
  await position.press('End');
  await position.press('Home');
  await page.getByRole('link', { name: '← Reports' }).click();
  await expect(page.getByRole('heading', { name: 'Round reports' })).toBeVisible();
});
