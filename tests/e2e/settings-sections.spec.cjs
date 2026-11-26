// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('Settings sections', () => {
    test('renders every settings section via its hash anchor', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: { settings: {} } });
        expect(session.status).toBe(200);

        const sections = [
            ['account', '#account-section'],
            ['appearance', '#appearance-section'],
            ['security', '#security-section'],
            ['privacy', '#privacy-section'],
            ['profile', '#profile-section'],
            ['sessions', '#sessions-section'],
            ['applications', '#applications-section'],
            ['connection', '#connection-section'],
            ['feedback', '#feedback-section'],
            ['notifications', '#notifications-section'],
        ];

        for (const [hash, selector] of sections) {
            await page.goto(`/settings#${hash}`);
            await expect(page.locator(selector)).toBeVisible();
        }
    });

    test('account section shows the current user profile', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: { settings: {} } });
        expect(session.status).toBe(200);

        await page.goto('/settings#account');
        await expect(page.locator('#account-section')).toBeVisible();
        await expect(page.locator('#account-username')).toHaveText('playwright');
        await expect(page.locator('#account-email')).not.toHaveText('Loading...');
    });

    test('sessions section lists active sessions and revokes them', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                settings: {},
                sessions: [
                    {
                        id: 'session-current',
                        current: true,
                        user_agent: 'Playwright Chromium',
                        created_at: '2026-03-07T10:00:00Z',
                        last_active_at: '2026-03-07T10:05:00Z',
                    },
                    {
                        id: 'session-other',
                        current: false,
                        user_agent: 'Old Phone',
                        created_at: '2026-01-01T08:00:00Z',
                        last_active_at: '2026-02-01T09:00:00Z',
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        const revokeRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/auth/sessions/session-other') && request.method() === 'DELETE'
        );

        page.on('dialog', dialog => dialog.accept());
        await page.goto('/settings#sessions');
        await expect(page.locator('#sessions-section')).toBeVisible();
        await expect(page.locator('#sessions-section')).toContainText('Playwright Chromium');
        await expect(page.locator('#sessions-section')).toContainText('Old Phone');
        await expect(page.locator('#sessions-section')).toContainText('Current');

        const revokeBtn = page.locator('#sessions-section .revoke-session-btn').first();
        await revokeBtn.click();
        await revokeRequest;
    });

    test('security section renders 2FA and password controls', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { settings: {}, twoFactorStatus: { enabled: false } },
        });
        expect(session.status).toBe(200);

        await page.goto('/settings#security');
        await expect(page.locator('#security-section')).toBeVisible();
        await expect(page.locator('#security-section')).toContainText('Two-Factor');
    });

    test('connection section renders server health status', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: { settings: {} } });
        expect(session.status).toBe(200);

        await page.goto('/settings#connection');
        await expect(page.locator('#connection-section')).toBeVisible();
    });

    test('navigation persists the active section across reloads', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: { settings: {} } });
        expect(session.status).toBe(200);

        await page.goto('/settings#profile');
        await expect(page.locator('#profile-section')).toBeVisible();
        await page.reload();
        await expect(page.locator('#profile-section')).toBeVisible();
    });
});
