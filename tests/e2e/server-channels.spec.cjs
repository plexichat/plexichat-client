// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, ensureChannelSidebarVisible, ensureServerSidebarVisible } = require('./helpers.cjs');

test.describe('Server & channels', () => {
    test('renders the channel list for a server with channel switching', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [
                    { id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' },
                ],
                channelsByServer: {
                    'server-1': [
                        { id: 'channel-1', server_id: 'server-1', name: 'general', channel_type: 'text' },
                        { id: 'channel-2', server_id: 'server-1', name: 'announcements', channel_type: 'text' },
                    ],
                },
                membersByServer: {
                    'server-1': [
                        { id: 'pw-user', user_id: 'pw-user', username: 'playwright', roles: [], presence: { status: 'online' } },
                        { id: 'friend-1', user_id: 'friend-1', username: 'teammate', roles: [], presence: { status: 'online' } },
                    ],
                },
                messagesByChannel: {
                    'channel-1': [],
                    'channel-2': [],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        // The channel list lives in the channel sidebar, off-canvas on mobile.
        await ensureChannelSidebarVisible(page);

        await expect(page.locator('.channel-item', { hasText: 'general' })).toBeVisible();
        await expect(page.locator('.channel-item', { hasText: 'announcements' })).toBeVisible();
        await expect(page.locator('#content-title')).toHaveText('#general');

        await page.locator('.channel-item', { hasText: 'announcements' }).click();
        await expect(page.locator('#content-title')).toHaveText('#announcements');
    });

    test('create channel modal opens from the server context menu', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [{ id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' }], channelsByServer: { 'server-1': [] } },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        // The server rail is off-canvas on mobile until the drawer opens.
        await ensureServerSidebarVisible(page);

        // The create-channel modal opens from the server context menu
        // (right-click the server item) for owners/admins.
        await page.locator('.server-item[data-server-id="server-1"]').click({ button: 'right' });
        const createChannelItem = page.locator('.context-menu-item', { hasText: 'Create Channel' });
        await expect(createChannelItem).toBeVisible();
        await createChannelItem.click();
        await expect(page.locator('#create-channel-modal')).toBeVisible();
        await expect(page.locator('#channel-name')).toBeVisible();
        await expect(page.locator('#channel-type')).toBeVisible();
    });

    test('members sidebar renders member counts and names', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [{ id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' }],
                channelsByServer: {
                    'server-1': [
                        { id: 'channel-1', server_id: 'server-1', name: 'general', channel_type: 'text' },
                    ],
                },
                membersByServer: {
                    'server-1': [
                        { id: 'pw-user', user_id: 'pw-user', username: 'playwright', roles: [], presence: { status: 'online' } },
                        { id: 'friend-1', user_id: 'friend-1', username: 'teammate', roles: [], presence: { status: 'online' } },
                        { id: 'friend-2', user_id: 'friend-2', username: 'lurker', roles: [], presence: { status: 'offline' } },
                    ],
                },
                messagesByChannel: { 'channel-1': [] },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('#members-sidebar')).not.toHaveClass(/hidden/);
        await expect(page.locator('#members-list')).toContainText('Online — 2');
        await expect(page.locator('#members-list')).toContainText('teammate');
        await expect(page.locator('#members-list')).toContainText('lurker');
        await expect(page.locator('.member-item')).toHaveCount(3);
    });

    test('server settings button is visible for the server owner', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [{ id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' }] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('#server-settings-btn')).toBeVisible();
    });

    test('create server modal opens from the welcome screen', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        // The add-server button sits at the bottom of the server rail, which
        // is off-canvas on mobile until the drawer opens.
        await ensureServerSidebarVisible(page);

        await page.locator('#add-server-btn').click();
        await expect(page.locator('#add-server-modal')).toBeVisible();

        // The modal shows template cards first; "Create My Own" opens the form.
        await page.locator('#create-server-option').click();
        await expect(page.locator('#create-server-modal')).toBeVisible();
        await expect(page.locator('#create-server-form')).toBeVisible();
    });
});
