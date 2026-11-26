// @ts-check
/**
 * Global setup for Playwright e2e.
 *
 * When `PLAYWRIGHT_STORAGE_STATE=1` is set, this generates a
 * pre-authenticated storageState file (`test-results/storage-state.json`)
 * that seeds the mocked session (server URL + API token) through the
 * client's localStorage legacy path. The app's API layer migrates the
 * token from localStorage into sessionStorage on first read, so tests
 * boot already authenticated without per-test seeding.
 *
 * This is opt-in because the login-flow and session-expiry specs must
 * start logged-out (they assert the login page / redirect behaviour); a
 * global storageState would pre-authenticate every test in the project.
 * Opt-in also keeps the plain CI/dev run (which seeds per test via
 * `authenticateWithMocks`) byte-identical to before.
 */
const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

// globalSetup runs outside the test runner's context, so the config's
// `use.baseURL` does not apply here; resolve the app origin explicitly.
const APP_ORIGIN = process.env.TEST_BASE_URL || `http://127.0.0.1:${process.env.PLAYWRIGHT_TEST_PORT || '5173'}`;

async function globalSetup() {
    if (process.env.PLAYWRIGHT_STORAGE_STATE !== '1') {
        return;
    }

    const outDir = path.join(__dirname, '..', '..', 'test-results');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, 'storage-state.json');

    const browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();

    // Seed the same values authenticateWithMocks would, then navigate to
    // the app so the token migrates into the live session.
    await page.addInitScript(() => {
        localStorage.setItem('plexichat_server_url', 'https://example.com');
        localStorage.setItem('plexichat_api_access_token', 'playwright-session-token-12345');
    });

    // Minimal route mocking so the bootstrap's initial API calls resolve.
    await context.route('**/*', (route) => {
        const request = route.request();
        if (!request.url().startsWith('https://example.com/')) {
            return route.continue();
        }
        const url = new URL(request.url());
        const apiPath = url.pathname.replace(/^\/api\/v1/, '');
        const fulfillJson = (body, status = 200) => route.fulfill({
            status,
            contentType: 'application/json',
            body: JSON.stringify(body),
        });
        if (apiPath === '/users/@me' && request.method() === 'GET') {
            return fulfillJson({ id: 'pw-user', username: 'playwright', status: 'online', avatar_url: null });
        }
        if (apiPath === '/users/@me/features' && request.method() === 'GET') {
            return fulfillJson({ tier_limits: { max_file_size_mb: 10 } });
        }
        if (apiPath === '/capabilities' && request.method() === 'GET') {
            return fulfillJson({ version: 'playwright', features: [], avatars: { default_colors: ['#e94560'] } });
        }
        if (apiPath === '/servers' && request.method() === 'GET') return fulfillJson([]);
        if (apiPath === '/users/@me/channels' && request.method() === 'GET') return fulfillJson([]);
        if (apiPath === '/health' && request.method() === 'GET') return fulfillJson({ status: 'ok' });
        return fulfillJson({ success: true });
    });

    await page.goto(`${APP_ORIGIN}/app`);
    try {
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
    } catch {
        // The app may already be bootstrapped or fail fast; storageState is
        // derived from the seeded storage values, which are set regardless.
    }

    await context.storageState({ path: outFile });
    await browser.close();

    process.stdout.write(`[global-setup] wrote ${outFile}\n`);
}

module.exports = globalSetup;
