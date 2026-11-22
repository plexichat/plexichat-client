// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('App shell', () => {
    test('welcome state renders quick actions and opens the expected modals', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');

        await expect.poll(() => page.evaluate(() => window.PLEXICHAT_APP_BOOTSTRAPPED)).toBe(true);
        await expect(page.locator('#content-title')).toHaveText('Welcome');
        await expect(page.locator('#welcome-screen')).toBeVisible();
        await expect(page.locator('#server-settings-btn')).toHaveClass(/hidden/);

        await page.locator('#welcome-add-friend').click();
        await expect(page.locator('#add-friend-modal')).toBeVisible();
        await page.locator('#add-friend-modal .icon-btn[data-close]').click();

        await page.locator('#welcome-join-server').click();
        await expect(page.locator('#create-server-modal')).toBeVisible();
    });

    test('friends route renders the welcome shell even while relationships are still loading', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [], relationshipsDelayMs: 1500 },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/friends');

        await expect(page.locator('#content-title')).toHaveText('Welcome');
        await expect(page.locator('#welcome-screen')).toBeVisible();
        await expect(page.locator('#message-input-container')).toHaveClass(/hidden/);
    });

    test('app boot does not stall when IndexedDB open is blocked', async ({ page }) => {
        await page.addInitScript(() => {
            if (!window.indexedDB) return;
            const originalIndexedDB = window.indexedDB;
            const blockedIndexedDB = Object.create(originalIndexedDB);
            blockedIndexedDB.open = () => {
                const request = {
                    result: null,
                    error: null,
                    onsuccess: null,
                    onerror: null,
                    onblocked: null,
                    onupgradeneeded: null,
                };
                setTimeout(() => {
                    if (typeof request.onblocked === 'function') {
                        request.onblocked({ target: request });
                    }
                }, 0);
                return request;
            };
            Object.defineProperty(window, 'indexedDB', {
                configurable: true,
                writable: true,
                value: blockedIndexedDB,
            });
        });

        const meRequest = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/api/v1/users/@me'));
        const serversRequest = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/api/v1/servers'));

        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/friends');

        await Promise.all([meRequest, serversRequest]);
        await expect(page.locator('#content-title')).toHaveText('Welcome');
        await expect(page.locator('#welcome-screen')).toBeVisible();
    });

    test('opening a DM does not throw selector reference errors', async ({ page }) => {
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));

        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [
                    {
                        user_id: 'friend-1',
                        username: 'teammate',
                        status: 'friend',
                        avatar_url: null,
                        presence: { status: 'online' },
                    },
                ],
                dmChannels: [
                    {
                        id: 'dm-1',
                        channel_type: 'dm',
                        server_id: null,
                        recipient_id: 'friend-1',
                        recipient: { id: 'friend-1', username: 'teammate' },
                        name: 'teammate',
                    },
                ],
                messagesByChannel: { 'dm-1': [] },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/friends');
        await page.waitForFunction(() => typeof openDM === 'function');
        await page.evaluate(() => openDM('friend-1'));

        await expect(page.locator('#content-title')).toHaveText('@teammate');
        await expect(page.locator('#message-input-container')).not.toHaveClass(/hidden/);
        expect(pageErrors).toEqual([]);
    });

    test('server routes show the channel shell, members panel, and management actions', async ({ page }) => {
        await page.addInitScript(() => {
            window.PLEXICHAT_INITIAL_ROUTE = {
                path: '/app/servers/server-1/channels/channel-1',
                server_id: 'server-1',
                channel_id: 'channel-1',
            };
        });
        const { session } = await authenticateWithMocks(page);
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');

        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await expect(page).toHaveURL(/\/app\/servers\/server-1\/channels\/channel-1$/);
        const initialRoute = await page.evaluate(() => window.PLEXICHAT_INITIAL_ROUTE);
        expect(initialRoute).toMatchObject({
            path: '/app/servers/server-1/channels/channel-1',
            server_id: 'server-1',
            channel_id: 'channel-1',
        });
        await expect(page.locator('#content-title')).toHaveText('#general');
        await expect(page.locator('#content-subtitle')).toHaveText(/Playwright HQ/);
        await expect(page.locator('#welcome-screen')).toBeHidden();
        await expect(page.locator('#server-settings-btn')).toBeVisible();
        await expect(page.locator('#members-sidebar')).not.toHaveClass(/hidden/);
        await expect(page.locator('#members-list')).toContainText('Online — 2');
    });

    test('PlexiSuite launcher opens the standalone app catalog and normalizes Phosphor icons', async ({ page, isMobile }) => {
        // The launcher trigger lives in the desktop server rail, which is off-canvas on touch layouts.
        test.skip(isMobile, 'launcher rail is a desktop layout surface');
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.locator('#plexisuite-home-btn').click();

        await expect(page).toHaveURL(/\/suite$/);
        await expect(page.locator('body')).toHaveClass(/suite-page/);
        await expect(page.locator('#suite-global-search')).toBeVisible();
        await expect(page.locator('#plexisuite-shell')).toBeVisible();
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSuite');
        await expect(page.locator('[data-app-id="plexiscribe"]')).toBeVisible();
        await expect(page.locator('[data-app-id="plexiscribe"] .plexisuite-app-icon i')).toHaveClass(/notebook/);
    });

    test('PlexiSuite artifact deep links fetch and hand off to the existing editor adapter', async ({ page }) => {
        const artifact = {
            id: 'artifact-1',
            artifact_type: 'plexiscribe',
            title: 'Deep-linked brief',
            author_id: 'pw-user',
            payload: { document: '' },
        };
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteRecentItems: [],
                suiteArtifactsById: { 'artifact-1': artifact },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe&artifact=artifact-1');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiScribe');
        // Deep links land on the full-page workspace with the dedicated
        // editor embedded inline (no floating modal, no extra "Open in ..."
        // hand-off step — that flow was replaced by the embedded adapter).
        await expect(page.locator('.plexisuite-artifact-workspace')).toBeVisible();
        await expect(page.locator('#plexiscribe-modal')).toBeVisible();
        await expect(page.locator('.plexisuite-artifact-workspace .plexiscribe-editor')).toBeVisible();
    });

    test('mobile layout enables the mobile shell navigation and overlay interactions', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            localStorage: { 'plexichat-layout-mode': 'mobile' },
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/app');

        await expect(page.locator('body')).toHaveClass(/mobile-layout/);
        await expect(page.locator('.mobile-nav')).toBeVisible();
        await expect(page.locator('#mobile-menu-btn')).toBeVisible();

        await page.locator('#mobile-menu-btn').click();
        await expect(page.locator('.mobile-overlay')).toHaveClass(/active/);
        await expect(page.locator('.channel-sidebar')).toHaveClass(/open/);

        // Dispatch the close event instead of clicking a point.
        //
        // The mobile drawer is a full-screen overlay by design: responsive.css
        // sizes .channel-sidebar to `100vw - server-sidebar-width` and
        // .members-sidebar to `100vw` at `--z-sidebar`, while the backdrop
        // sits one z-index below at 299. So whenever a sidebar is open the
        // backdrop is fully covered and no real tap can reach it -- clicking
        // its centre lands on the channel list.
        //
        // Targeting the centre therefore only ever worked by racing the
        // slide-in transition: on Chromium the click landed while the drawer
        // was still off-canvas, and on Firefox the drawer had already
        // arrived. This asserts the close wiring deterministically. Whether
        // the backdrop should be reachable at all is a design question, not
        // something a click coordinate should decide.
        await page.locator('.mobile-overlay').dispatchEvent('click');
        await expect(page.locator('.mobile-overlay')).not.toHaveClass(/active/);
        await expect(page.locator('.channel-sidebar')).not.toHaveClass(/open/);

        await page.locator('#nav-settings').click();
        await expect(page).toHaveURL(/\/settings$/);
    });
});