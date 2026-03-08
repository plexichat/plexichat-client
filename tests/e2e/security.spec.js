// @ts-check
const { test, expect } = require('@playwright/test');
const { APP_ORIGIN } = require('./helpers');

test.describe('Security smoke coverage', () => {
    test('login page sends hardened security headers', async ({ page }) => {
        const response = await page.goto('/login');
        const headers = response?.headers() ?? {};
        const csp = headers['content-security-policy'] || headers['content-security-policy-report-only'];

        expect(csp).toContain("script-src-attr 'none'");
        expect(csp).toContain("frame-ancestors 'none'");
        expect(headers['x-frame-options']).toBe('DENY');
        expect(headers['x-content-type-options']).toBe('nosniff');
        expect(headers['referrer-policy']).toBeTruthy();
    });

    test('auth pages use CSP nonces and avoid inline event handlers', async ({ page }) => {
        await page.goto('/login');

        const nonceCount = await page.locator('script[nonce], style[nonce]').count();
        const inlineHandlerCount = await page.locator('[onclick],[onload],[onerror]').count();

        expect(nonceCount).toBeGreaterThan(0);
        expect(inlineHandlerCount).toBe(0);
    });

    test('session login rejects a cross-origin Origin header', async ({ request }) => {
        const response = await request.post(`${APP_ORIGIN}/session/login`, {
            headers: {
                Origin: 'https://evil.example',
                'Content-Type': 'application/json',
            },
            data: {
                token: 'playwright-session-token-12345',
                user: { id: 'pw-user' },
                server_address: 'https://example.com',
            },
        });

        expect(response.status()).toBe(403);
        await expect(response.json()).resolves.toMatchObject({ error: /origin/i });
    });
});