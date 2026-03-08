// @ts-check
const { test, expect } = require('@playwright/test');
const { APP_ORIGIN, createSession, logoutSession } = require('./helpers');

test.describe('Session flows', () => {
    test('same-origin session login populates cookies and app config', async ({ page }) => {
        await page.route('https://example.com/**', async route => {
            await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        });

        const result = await createSession(page);
        expect(result.status).toBe(200);
        expect(result.body).toMatchObject({ success: true });

        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(cookie => cookie.name === 'session');
        const tokenCookie = cookies.find(cookie => cookie.name === 'plexichat_token');

        expect(sessionCookie).toBeDefined();
        expect(sessionCookie?.httpOnly).toBe(true);
        expect(tokenCookie?.httpOnly).toBe(true);

        await page.goto('/app');
        await expect(page).toHaveURL(/\/app(?:\/friends)?$/);

        const appConfig = await page.evaluate(() => ({
            apiUrl: window.PLEXICHAT_API_URL,
            wsUrl: window.PLEXICHAT_WS_URL,
        }));

        expect(appConfig).toEqual({
            apiUrl: 'https://example.com/api/v1',
            wsUrl: 'wss://example.com/gateway',
        });
    });

    test('session server updates are normalized before storage', async ({ page }) => {
        const loginResult = await createSession(page);
        expect(loginResult.status).toBe(200);

        const response = await page.context().request.post(`${APP_ORIGIN}/session/server`, {
            headers: {
                Origin: APP_ORIGIN,
                'Content-Type': 'application/json',
            },
            data: { server_address: 'https://example.com/' },
        });
        const updateResult = await response.json();

        expect(updateResult).toMatchObject({ success: true, server_address: 'https://example.com' });
    });

    test('logout clears the session and protects the app route again', async ({ page }) => {
        const loginResult = await createSession(page);
        expect(loginResult.status).toBe(200);

        const logoutResult = await logoutSession(page);
        expect(logoutResult).toMatchObject({ status: 200, body: { success: true } });

        await page.goto('/app');
        await expect(page).toHaveURL(/\/login/);
    });
});