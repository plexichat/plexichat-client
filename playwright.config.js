// @ts-check
const { defineConfig, devices } = require('@playwright/test');

const defaultPort = process.env.PLAYWRIGHT_TEST_PORT || '5173';
const baseURL = process.env.TEST_BASE_URL || `http://127.0.0.1:${defaultPort}`;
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

    // Use running Vite dev server (start with: npm run dev)
    // Or point to production build preview (start with: npm run preview)
    // Override with TEST_BASE_URL environment variable
}
});
