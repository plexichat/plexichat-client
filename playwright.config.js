// @ts-check
const { defineConfig, devices } = require('@playwright/test');

/**
 * PlexiChat Client - Playwright Test Configuration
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
        baseURL: process.env.TEST_BASE_URL || 'http://127.0.0.1:5000',
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
    },

    projects: [
        // Desktop browsers
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
        {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
        },
        {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] },
        },
        
        // Mobile viewports
        {
            name: 'mobile-chrome',
            use: { ...devices['Pixel 5'] },
        },
        {
            name: 'mobile-safari',
            use: { ...devices['iPhone 12'] },
        },
        {
            name: 'tablet',
            use: { ...devices['iPad (gen 7)'] },
        },
    ],

    // Run local dev server before tests if needed
    webServer: process.env.START_SERVER ? {
        command: 'python run.py',
        url: 'http://127.0.0.1:5000',
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
    } : undefined,
});
