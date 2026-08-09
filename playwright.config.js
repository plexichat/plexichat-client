// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const defaultPort = process.env.PLAYWRIGHT_TEST_PORT || '5173';
const baseURL = process.env.TEST_BASE_URL || `http://127.0.0.1:${defaultPort}`;
const backendPort = process.env.PLAYWRIGHT_BACKEND_PORT || '5411';
process.env.PLAYWRIGHT_BACKEND_URL ||= `http://127.0.0.1:${backendPort}`;
const configDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(configDir, '../plexichat');
const backendEntry = path.join(backendDir, 'main.py');
const backendVenvPython = path.join(backendDir, '.venv/bin/python');
const canStartBackend =
    process.env.PLAYWRIGHT_NO_BACKEND !== '1' &&
    !process.env.TEST_BASE_URL &&
    fs.existsSync(backendEntry) &&
    fs.existsSync(backendVenvPython);
if (process.env.PLAYWRIGHT_NO_BACKEND !== '1' && !process.env.TEST_BASE_URL && !canStartBackend) {
    // eslint-disable-next-line no-console
    console.warn(
        'Playwright: backend auto-start disabled because ' +
        `${backendEntry} or ${backendVenvPython} is missing. ` +
        'Set PLAYWRIGHT_NO_BACKEND=1 or point TEST_BASE_URL at a running client ' +
        'if this is unexpected.',
    );
}
const startBackend = canStartBackend;
const webServers = [
    {
        command: `npm run dev -- --host 127.0.0.1 --port ${defaultPort}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120000,
    },
];

if (startBackend) {
    webServers.push({
        command: `cd ../plexichat && .venv/bin/python main.py --host 127.0.0.1 --port ${backendPort} start`,
        url: `http://127.0.0.1:${backendPort}/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 180000,
    });
} else {
    process.env.PLAYWRIGHT_NO_BACKEND = '1';
    process.env.BACKEND_TEST_BASE_URL ||= process.env.PLAYWRIGHT_BACKEND_URL || `http://127.0.0.1:${backendPort}`;
}
const projects = [
    {
        name: 'chromium',
        use: { ...devices['Desktop Chrome'] },
    },
    { name: 'mobile-chrome', use: { ...devices['Pixel 5'] } },
    { name: 'mobile-safari', use: { ...devices['iPhone 12'] } },
];

if (process.env.PLAYWRIGHT_ALL_PROJECTS) {
    projects.push(
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        { name: 'tablet', use: { ...devices['iPad (gen 7)'] } },
    );
}

/**
 * Plexichat Client - Playwright Test Configuration
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
    testDir: './tests/e2e',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    // One local retry absorbs CPU-starvation flakes (this 4-core box runs the
    // vite dev server, the backend, and the browser pool simultaneously). The
    // retried test is the same strict test - no assertions are weakened.
    retries: process.env.CI ? 2 : 1,
    // Default workers (half the cores) measured fastest on the reference box;
    // bumping above that starved the dev server + backend and slowed the run.
    workers: process.env.CI ? 1 : undefined,
    reporter: [
        ['html', { outputFolder: 'test-results/html-report' }],
        ['list']
    ],
    outputDir: 'test-results/artifacts',
    
    use: {
        baseURL,
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
    },

    projects,

    webServer: webServers,
});
