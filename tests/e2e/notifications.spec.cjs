// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('Notifications', () => {
    test('renders notifications and the unread badge count', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                notifications: [
                    { id: 'n1', type: 'message', title: 'New message', content_preview: 'teammate said hi', read: false },
                    { id: 'n2', type: 'mention', title: 'Mentioned', content_preview: 'you were mentioned', read: true },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('#notification-badge')).toContainText('1');
        await page.locator('#notifications-btn').click();
        await expect(page.locator('#notification-dropdown')).not.toHaveClass(/hidden/);
        await expect(page.locator('#notification-list')).toContainText('teammate said hi');
    });

    test('mark all read posts to the endpoint and clears the badge', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                notifications: [
                    { id: 'n1', type: 'message', title: 'New message', content_preview: 'hello', read: false },
                ],
            },
        });
        expect(session.status).toBe(200);

        const requestPromise = page.waitForRequest(request =>
            request.url().includes('/api/v1/users/@me/notifications/read-all') && request.method() === 'PUT'
        );

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await expect(page.locator('#notification-badge')).toContainText('1');
        await page.locator('#notifications-btn').click();
        await page.locator('#mark-all-read-btn').click();

        await requestPromise;
        await expect(page.locator('#notification-badge')).toHaveClass(/hidden/);
    });

    test('hides the badge when there are no notifications', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [], notifications: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('#notification-badge')).toHaveClass(/hidden/);
    });
});
