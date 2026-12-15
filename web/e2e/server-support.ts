// Helpers for the tests that run against the real server (scripts/e2e-app).
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';

export const ADMIN = { email: 'admin@e2e.test', nickname: 'Admiral', password: 'e2e admin password' };
export const PLAYER = { email: 'player@e2e.test', nickname: 'Pilot', password: 'e2e player password' };
const HEADERS = { 'X-Cosmica-Client': 'web' };

export function setupCode(): string {
  return readFileSync(`${process.env['COSMICA_E2E_DATA'] ?? '/app/server-data-e2e'}/setup-code.txt`, 'utf8').trim();
}

/** Make sure the admin account exists (the first test to run creates it with the setup code), and sign in as it. */
export async function signInAsAdmin(page: Page): Promise<void> {
  const config = await (await page.request.get('/api/v1/auth/config')).json();
  if (config.needs_setup) {
    const r = await page.request.post('/api/v1/auth/register', { headers: HEADERS, data: { ...ADMIN, code: setupCode() } });
    if (!r.ok()) throw new Error(`setup failed: ${await r.text()}`);
  } else {
    const r = await page.request.post('/api/v1/auth/login', { headers: HEADERS, data: { email: ADMIN.email, password: ADMIN.password } });
    if (!r.ok()) throw new Error(`admin login failed: ${await r.text()}`);
  }
}

export async function newPage(browser: Browser, viewport?: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({ baseURL: 'http://localhost:5174', viewport: viewport ?? { width: 1280, height: 800 } });
  return context.newPage();
}
