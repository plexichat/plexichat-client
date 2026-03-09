// @ts-check
const { defineConfig, devices } = require('@playwright/test');

const defaultPort = process.env.START_SERVER
    ? (process.env.PLAYWRIGHT_TEST_PORT || '5410')
    : (process.env.PLAYWRIGHT_TEST_PORT || '5000');
const baseURL = process.env.TEST_BASE_URL || `http://127.0.0.1:${defaultPort}`;
const parsedBaseURL = new URL(baseURL);
const pythonCommand = process.env.PLAYWRIGHT_PYTHON || 'python';
const serverCommand = `"${pythonCommand}" run.py`;
const serverPort = parsedBaseURL.port || (parsedBaseURL.protocol === 'https:' ? '443' : '80');
const serverHost = parsedBaseURL.hostname;
const projects = [
    {
        name: 'chromium',
        use: { ...devices['Desktop Chrome'] },
    },
];

if (process.env.PLAYWRIGHT_ALL_PROJECTS) {
    projects.push(
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        { name: 'mobile-chrome', use: { ...devices['Pixel 5'] } },
        { name: 'mobile-safari', use: { ...devices['iPhone 12'] } },
        { name: 'tablet', use: { ...devices['iPad (gen 7)'] } },
    );
}

/**
 * Plexichat Client - Playwright Test Configuration
 * @see https://playwright.dev/docs/test-configuration
 */
module.exports = defineConfig({
    testDir: './tests/e2e',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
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

    // Run local dev server before tests if needed
    webServer: process.env.START_SERVER ? {
        command: serverCommand,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
        env: {
            ...process.env,
            CLIENT_HOST: serverHost,
            CLIENT_PORT: serverPort,
            CLIENT_PUBLIC_ORIGIN: `${parsedBaseURL.protocol}//${parsedBaseURL.host}`,
            DEFAULT_SERVER_ADDRESS: process.env.DEFAULT_SERVER_ADDRESS || 'https://example.com',
            ALLOW_PRIVATE_SERVER_ADDRESS: 'true',
            DEBUG: process.env.DEBUG || 'true',
        },
    } : undefined,
});
