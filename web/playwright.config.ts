import { defineConfig, devices } from '@playwright/test';

// Runs in the browser image (scripts/e2e). The dev server is started here, on its own port.
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/results',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5174', trace: 'off' },
  webServer: { command: 'npm run dev -- --port 5174', url: 'http://localhost:5174', reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, launchOptions: { args: GL } } },
    { name: 'phone', use: { ...devices['iPhone 14'], browserName: 'chromium', launchOptions: { args: GL } } },
    // the other browser engines, for the determinism check (Safari's engine is WebKit)
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /compare\.spec/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /compare\.spec/ },
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] }, testMatch: /compare\.spec/ },
  ],
});
