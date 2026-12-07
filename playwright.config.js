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
    process.stderr.write(
        'Playwright: backend auto-start disabled because ' +
        `${backendEntry} or ${backendVenvPython} is missing. ` +
        'Set PLAYWRIGHT_NO_BACKEND=1 or point TEST_BASE_URL at a running client ' +
        'if this is unexpected.\n',
    );
}
const startBackend = canStartBackend;
// Production-bundle serving is the default: the vite dev server transforms
// hundreds of modules on every page load (~36% slower e2e wall-clock on the
// reference box). ``PLAYWRIGHT_DEV=1`` opts back into the dev server for
// interactive debugging.
const useDevServer = process.env.PLAYWRIGHT_DEV === '1';
const clientCommand = useDevServer
    ? `npm run dev -- --host 127.0.0.1 --port ${defaultPort}`
    : `npm run build && npx vite preview --host 127.0.0.1 --port ${defaultPort} --strictPort`;
const webServers = [
    {
        command: clientCommand,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 240000,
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
// Chromium-only container-friendly flags. Kept OUT of the global
// ``use.launchOptions`` because WebKit rejects the Chromium-specific
// ``--disable-dev-shm-usage`` argument at launch (``Unknown option``), which
// broke every mobile-safari run. Each Chromium-based project opts in
// explicitly instead.
const chromiumLaunchArgs = ['--disable-dev-shm-usage', '--disable-gpu'];
const projects = [
    {
        name: 'chromium',
        use: {
            ...devices['Desktop Chrome'],
            // Headless Chromium defaults to software rendering; Univer's
            // canvas renderer needs WebGL for part of its surface, so fall
            // back to SwiftShader instead of failing the mount.
            launchOptions: {
                args: [...chromiumLaunchArgs, '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
            },
            // Opt-in pre-authenticated storage (see tests/e2e/global-setup.cjs).
            // Kept off by default so login-flow / session-expiry specs start
            // logged-out exactly as before.
            ...(process.env.PLAYWRIGHT_STORAGE_STATE === '1'
                ? { storageState: './test-results/storage-state.json' }
                : {}),
        },
    },
    {
        name: 'mobile-chrome',
        use: {
            ...devices['Pixel 5'],
            launchOptions: { args: chromiumLaunchArgs },
        },
    },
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
    globalSetup: './tests/e2e/global-setup.cjs',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    // One local retry absorbs CPU-starvation flakes (this 4-core box runs the
    // vite dev server, the backend, and the browser pool simultaneously). The
    // retried test is the same strict test - no assertions are weakened.
    retries: process.env.CI ? 2 : 1,
    // Playwright's default 30s test timeout is shorter than the waits the heavy
    // specs declare for themselves: sum-univer.spec.cjs asks 45s for the Univer
    // chunk to attach before it touches anything, and sum-mobile.spec.cjs the
    // same for the host and a 30s toPass after it. Under the default the test is
    // killed while still inside a wait it was written to allow, which is how
    // pipeline #3040 failed both specs on a contended runner while the identical
    // suites passed 172 of 174. 60s fits every declared wait (45s plus the
    // interactions that follow) and stays under the 80s ceiling the slow-test
    // gate applies to an e2e shard at its 4x load cap, so a test that really has
    // doubled in cost still trips a gate rather than merely timing out here.
    timeout: 60000,
    // Two workers on the 4-core reference box: the suite is 171 tests, and
    // they took 6.7 min at 2 workers (repeated twice, all passed) against
    // 13.0 min at 1 worker in CI job 30705 -- the job is the client
    // pipeline's critical path, so the second worker is worth ~5 min. Above
    // 2 the browsers starve the preview server and the backend, and the run
    // gets slower, not faster: four workers on pipeline #2513 (runner capped
    // at four jobs, so the box had nothing else on it) took 15.3 min with 4
    // flaky and 1 failed test, all page.waitForLoadState 30s timeouts, against
    // 6.8 min at two on the same job in #2501.
    workers: process.env.CI ? 2 : undefined,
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
