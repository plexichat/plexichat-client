// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, mockPlexiApi, seedLocalStorage } = require('./helpers.cjs');

test.describe('Navigation', () => {
    test('protected routes redirect to login when unauthenticated', async ({ page }) => {
        await seedLocalStorage(page, { plexichat_server_url: 'https://example.com' });
        await mockPlexiApi(page, { servers: [], relationships: [] });

        await page.goto('/app/servers/server-1/channels/channel-2');
        await expect(page).toHaveURL(/\/$|\/login/);

        await page.goto('/settings');
        await expect(page).toHaveURL(/\/$|\/login/);
    });

    test('authenticated deep links preserve the initial route payload and land on the target channel', async ({ page }) => {
        await page.addInitScript(() => {
            window.PLEXICHAT_INITIAL_ROUTE = {
                server_id: 'server-1',
                channel_id: 'channel-2',
                path: '/app/servers/server-1/channels/channel-2',
            };
        });
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [{ id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' }],
                channelsByServer: {
                    'server-1': [
                        { id: 'channel-2', server_id: 'server-1', name: 'qa', channel_type: 'text' },
                    ],
                },
                messagesByChannel: { 'channel-2': [] },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-2');
        await expect(page).toHaveURL(/\/app\/servers\/server-1\/channels\/channel-2$/);
        await expect(page.locator('#content-title')).toHaveText('#qa');

        const initialRoute = await page.evaluate(() => window.PLEXICHAT_INITIAL_ROUTE);
        expect(initialRoute).toEqual({
            server_id: 'server-1',
            channel_id: 'channel-2',
            path: '/app/servers/server-1/channels/channel-2',
        });
    });

});