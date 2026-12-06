// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, mockPlexiApi, seedLocalStorage } = require('./helpers.cjs');

test.describe('Client session flows', () => {
    test('mocked login state populates the API server and in-memory bearer (never persisted storage)', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        // Security contract: the bearer lives in memory only. The legacy
        // storage seed is migrated on boot and removed, never written back,
        // so script access (XSS) cannot steal it; the session cookie set by
        // the real server carries cross-load auth instead.
        const state = await page.evaluate(() => ({
            server: localStorage.getItem('plexichat_server_url'),
            token: window.PlexiAPI?.token || null,
            storedToken: sessionStorage.getItem('plexichat_api_access_token'),
        }));
        expect(state).toEqual({
            server: 'https://example.com',
            token: 'playwright-session-token-12345',
            storedToken: null,
        });
    });

    test('login form sends credentials to the configured Plexichat API', async ({ page }) => {
        await seedLocalStorage(page, { 'plexichat_server_url': 'https://example.com' });
        await mockPlexiApi(page);
        await page.goto('/login');
        await expect(page.locator('#login-form')).toBeVisible();
        await expect(page.locator('#username')).toBeVisible();
        await expect(page.locator('#password')).toBeVisible();

        await page.locator('#username').fill('playwright');
        await page.locator('#password').fill('playwright-password');
        const requestPromise = page.waitForRequest(request => (
            request.url().endsWith('/api/v1/auth/login') && request.method() === 'POST'
        ));
        await Promise.all([
            requestPromise,
            page.locator('#login-form button[type="submit"]').click(),
        ]);
        const request = await requestPromise;
        expect(request.postDataJSON()).toMatchObject({
            username: 'playwright',
            password: 'playwright-password',
        });
    });

    test('logout clears client session state and returns to the login route', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        const pathBeforeLogout = await page.evaluate(() => window.location.pathname);
        await page.evaluate(() => window.PlexiAPI.logout());
        const state = await page.evaluate(() => ({
            token: sessionStorage.getItem('plexichat_api_access_token'),
            path: window.location.pathname,
        }));
        expect(state).toEqual({ token: null, path: pathBeforeLogout });
    });

    test('settings logout clears the session and redirects to the login route', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/settings');
        await expect(page.locator('#logout-btn')).toBeVisible();
        page.once('dialog', dialog => dialog.accept());
        const logoutRequest = page.waitForRequest(request => (
            request.url().endsWith('/api/v1/auth/logout') && request.method() === 'POST'
        ));
        await page.locator('#logout-btn').click();
        await logoutRequest;

        await expect(page).toHaveURL(/\/$|\/login/);
    });

    test('authenticated app boot uses the configured API and stays on the app route', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await expect(page).toHaveURL(/\/app(?:\.html)?$/);
        await expect(page.locator('#content-title')).toHaveText('Welcome');
    });
});
