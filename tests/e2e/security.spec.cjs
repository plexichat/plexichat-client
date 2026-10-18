// @ts-check
const { test, expect } = require('@playwright/test');
const { BACKEND_ORIGIN } = require('./helpers.cjs');

test.describe('Security smoke coverage', () => {
    test.skip(process.env.PLAYWRIGHT_NO_BACKEND === '1', 'Real backend was explicitly disabled for this run');

    test('backend API responses include hardened security headers', async ({ request }) => {
        const response = await request.get(`${BACKEND_ORIGIN}/api/v1/capabilities`);
        const headers = response.headers();
        const csp = headers['content-security-policy'] || '';

        expect(response.status()).toBe(200);
        expect(csp).toContain("default-src 'none'");
        expect(csp).toContain("frame-ancestors 'none'");
        expect(headers['x-frame-options']).toBe('SAMEORIGIN');
        expect(headers['x-content-type-options']).toBe('nosniff');
        expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    });

    test('invalid credentials never authenticate regardless of Origin', async ({ request }) => {
        for (const origin of ['https://evil.example', BACKEND_ORIGIN]) {
            const response = await request.post(`${BACKEND_ORIGIN}/api/v1/auth/login`, {
                headers: {
                    Origin: origin,
                    'Content-Type': 'application/json',
                },
                data: {
                    username: 'not-a-user',
                    password: 'not-a-password',
                },
            });

            // 401 = invalid credentials; 429 = the backend's per-IP auth
            // rate-limiter (its buckets persist in the DB across suite runs).
            // Both are explicit rejections: the core property under test is that
            // invalid credentials NEVER produce a session token, from any Origin.
            expect([401, 429]).toContain(response.status());
            const body = await response.json();
            if (response.status() === 401) {
                expect(body).toMatchObject({ error: { message: 'Invalid credentials' } });
            } else {
                // Rate-limited body: { message, retry_after, global, scope }
                expect(body.message).toContain('rate limit');
                expect(typeof body.retry_after).toBe('number');
            }
            expect(body.token).toBeUndefined();
            expect(body.access_token).toBeUndefined();
        }
    });
});
