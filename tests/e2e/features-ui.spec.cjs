// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const BASE_FIXTURES = {
    messagesByChannel: {
        'channel-1': [
            {
                id: 'msg-feat-1',
                channel_id: 'channel-1',
                author_id: 'friend-1',
                author_username: 'teammate',
                content: 'Feature surface message',
                created_at: Date.now() - 5000,
                edited_at: null,
                reactions: [],
            },
        ],
    },
    bookmarks: [
        {
            id: 'bookmark-1',
            message_id: 'msg-feat-1',
            conversation_id: 'channel-1',
            label: 'Important design doc',
            message_content: 'Feature surface message',
            created_at: Date.now() - 60000,
        },
    ],
    scheduledMessages: [
        {
            id: 'sched-1',
            conversation_id: 'channel-1',
            content: 'Reminder: standup at 10am',
            scheduled_at: new Date(Date.now() + 3600000).toISOString(),
            status: 'scheduled',
        },
    ],
};

async function openChannel(page, apiOverrides = {}) {
    const { session } = await authenticateWithMocks(page, {
        api: { ...BASE_FIXTURES, ...apiOverrides },
    });
    expect(session.status).toBe(200);
    await page.goto('/app/servers/server-1/channels/channel-1');
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
    await expect(page.locator('.message', { hasText: 'Feature surface message' })).toBeVisible();
}

test.describe('Feature surfaces', () => {
    test('Ctrl+K opens the search modal (bridge regression)', async ({ page }) => {
        await openChannel(page);

        await page.keyboard.press('Control+k');

        const modal = page.locator('#search-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#search-input')).toBeFocused();
    });

    test('header search button opens the search modal', async ({ page }) => {
        await openChannel(page);

        await page.locator('#search-btn').click();

        await expect(page.locator('#search-modal')).toBeVisible();
    });

    test('search modal runs a client-side search over loaded messages', async ({ page }) => {
        await openChannel(page);

        await page.keyboard.press('Control+k');
        const input = page.locator('#search-input');
        await input.fill('Feature surface');
        await page.keyboard.press('Enter');

        await expect(page.locator('.search-result', { hasText: 'Feature surface message' })).toBeVisible();
        await expect(page.locator('.search-author', { hasText: 'teammate' })).toBeVisible();
    });

    test('search falls back to the server endpoint when local cache misses', async ({ page }) => {
        const serverSearchResults = [
            {
                id: 'msg-search-server',
                channel_id: 'channel-1',
                author_id: 'friend-1',
                author_username: 'teammate',
                content: 'Remote-only standup match found server side',
                created_at: Date.now() - 1000,
                edited_at: null,
                reactions: [],
            },
        ];
        await openChannel(page, {
            searchMessages: { 'channel-1': serverSearchResults },
        });

        const serverRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/channels/channel-1/messages/search')
            && request.method() === 'GET'
            && decodeURIComponent(request.url()).includes('standup')
        );

        await page.keyboard.press('Control+k');
        await page.locator('#search-input').fill('standup');
        await page.keyboard.press('Enter');

        await serverRequest;
        await expect(page.locator('.search-result', { hasText: 'Remote-only standup match found server side' })).toBeVisible();
    });

    test('clicking a search result closes the modal and scrolls to the message', async ({ page }) => {
        await openChannel(page);

        // Spy on the real scroll bridge before interacting: the search-result
        // click handler must call scrollToMessage with the message id.
        await page.evaluate(() => {
            window.__origScrollToMessage = window.scrollToMessage;
            window.scrollToMessage = (id) => { window.__scrolledTo = id; };
        });

        await page.keyboard.press('Control+k');
        await page.locator('#search-input').fill('Feature surface');
        await page.keyboard.press('Enter');
        await expect(page.locator('.search-result').first()).toBeVisible();
        await page.locator('.search-result').first().click();

        await expect(page.locator('#search-modal')).toHaveClass(/hidden/);
        // The result handler deliberately defers the scroll by 250ms so the
        // target channel can render first — wait on the bridge instead of
        // racing the deferred call.
        await page.waitForFunction(() => window.__scrolledTo === 'msg-feat-1');
        const scrolledTo = await page.evaluate(() => window.__scrolledTo);
        expect(scrolledTo).toBe('msg-feat-1');
    });

    test('tools menu surfaces only live actions, bookmarks and scheduled messages included', async ({ page, isMobile }) => {
        // The tools menu hangs off the desktop user panel, which is off-canvas on touch layouts.
        test.skip(isMobile, 'user-panel tools menu is a desktop layout surface');
        await openChannel(page);

        await page.locator('#tools-btn').click();
        const menu = page.locator('#user-tools-menu');
        await expect(menu).toBeVisible();
        await expect(menu.locator('#push-settings-btn')).toBeVisible();
        await expect(menu.locator('#user-audit-btn')).toBeVisible();
        // Bookmarks and scheduled messages are entry points again: the server
        // implements /api/v1/features/bookmarks and
        // /api/v1/features/scheduled-messages, so src/js/features/index.js
        // wires both buttons and each opens a modal rather than an error toast.
        await expect(menu.locator('#bookmarks-btn')).toBeVisible();
        await expect(menu.locator('#scheduled-btn')).toBeVisible();

        // Each entry point opens its modal populated from its own endpoint.
        // The menu closes on an item click, so reopen it for the second one.
        await menu.locator('#bookmarks-btn').click();
        const bookmarksModal = page.locator('#bookmarks-modal');
        await expect(bookmarksModal).toBeVisible();
        // The fixture's own row, not a count: the mocked fixture arrays are
        // shared by every test in this file, so a sibling that creates one
        // would otherwise change how many rows this modal renders.
        await expect(bookmarksModal.locator('.feature-list-item[data-bookmark-id="bookmark-1"]'))
            .toBeVisible();
        await bookmarksModal.locator('[data-close]').click();
        await expect(bookmarksModal).toBeHidden();

        await page.locator('#tools-btn').click();
        await expect(menu).toBeVisible();
        await menu.locator('#scheduled-btn').click();
        const scheduledModal = page.locator('#scheduled-messages-modal');
        await expect(scheduledModal).toBeVisible();
        // The row's own cancel button repeats the id, so match the row itself.
        await expect(scheduledModal.locator('.feature-list-item[data-scheduled-id="sched-1"]'))
            .toBeVisible();
    });

    test('a refused push unregister keeps the token and re-enables the button', async ({ page, isMobile }) => {
        test.skip(isMobile, 'user-panel tools menu is a desktop layout surface');

        // The Disable button only renders for a granted permission, and the
        // flow only unregisters when a stored endpoint exists.
        await page.addInitScript(() => {
            const FakeNotification = function () {};
            FakeNotification.permission = 'granted';
            FakeNotification.requestPermission = async () => 'granted';
            Object.defineProperty(window, 'Notification', {
                value: FakeNotification,
                configurable: true,
                writable: true,
            });
            localStorage.setItem('plexi_push_token', 'https://push.example/endpoint');
        });
        await openChannel(page);

        // Refuse every unregister attempt (the request layer retries a 5xx
        // once before the flow gives up).
        await page.route('**/api/v1/features/push/tokens/**', (route) => {
            if (route.request().method() !== 'DELETE') return route.fallback();
            return route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ error: { code: 500, message: 'unregister failed' } }),
            });
        });

        await page.locator('#tools-btn').click();
        await page.locator('#push-settings-btn').click();

        const disable = page.locator('#disable-push-btn');
        await expect(disable).toBeVisible();
        await disable.click();

        // The refusal is reported, the endpoint is kept for a retry, and the
        // button is usable again instead of claiming success.
        await expect(page.locator('#toast-container .toast.error')).toContainText('Failed to disable');
        await expect(disable).toBeEnabled();
        expect(
            await page.evaluate(() => localStorage.getItem('plexi_push_token')),
        ).toBe('https://push.example/endpoint');
    });

    test('context menu Forward opens the forward modal and posts the forward', async ({ page }) => {
        await openChannel(page, {
            dmChannels: [
                {
                    id: 'dm-target-1',
                    name: 'DM with teammate',
                    channel_type: 'dm',
                    recipient_id: 'friend-1',
                },
            ],
        });

        await page.locator('.message').first().click({ button: 'right' });
        const menu = page.locator('#context-menu');
        await expect(menu).toBeVisible();
        await page.locator('#context-menu .context-menu-item[data-action="forward"]').click();

        const modal = page.locator('#forward-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#forward-preview')).toContainText('Feature surface message');

        const forwardRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/features/forward') && request.method() === 'POST'
        );

        // The forward target select is populated from DM channels + server
        // channels; pick a deterministic DM target from the fixture.
        await modal.locator('#forward-target').selectOption('dm-target-1');
        await modal.locator('#confirm-forward-btn').click();

        const sent = await forwardRequest;
        expect(sent.postDataJSON()).toMatchObject({
            message_id: 'msg-feat-1',
            target_conversation_id: 'dm-target-1',
        });
        await expect(modal).toHaveClass(/hidden/);
    });

    test('double-clicking the user avatar opens the edit profile modal with saved values', async ({ page, isMobile }) => {
        // The avatar lives in the desktop user panel, which is off-canvas on touch layouts.
        test.skip(isMobile, 'user-panel avatar is a desktop layout surface');
        await openChannel(page, {
            profile: {
                user_id: 'pw-user',
                bio: 'Existing bio from profile',
                status: 'Working',
                status_emoji: '💻',
                pronouns: 'they/them',
                location: 'London',
                timezone: 'Europe/London',
                social_links: [],
            },
        });

        // Single-click on the avatar opens the status menu; a real dblclick must
        // open the edit-profile modal instead. Dispatch the full click-dblclick
        // sequence like the browser does to exercise both handlers.
        const avatar = page.locator('#user-avatar');
        await avatar.click();
        await avatar.dblclick();

        const modal = page.locator('#edit-profile-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#profile-bio')).toHaveValue('Existing bio from profile');
        await expect(modal.locator('#profile-location')).toHaveValue('London');
        await expect(modal.locator('#profile-timezone')).toHaveValue('Europe/London');
    });

    test('edit profile modal saves via the profile endpoint', async ({ page, isMobile }) => {
        // The avatar lives in the desktop user panel, which is off-canvas on touch layouts.
        test.skip(isMobile, 'user-panel avatar is a desktop layout surface');
        await openChannel(page);

        // A real dblclick fires click then dblclick; the single click opens
        // the status menu, the double click opens edit-profile. Dispatch both
        // like the browser does so the handlers run in order deterministically.
        const avatar = page.locator('#user-avatar');
        await avatar.click();
        await avatar.dblclick();

        const modal = page.locator('#edit-profile-modal');
        await expect(modal).toBeVisible();

        const profileRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/features/users/@me/profile')
            && request.method() === 'PATCH'
        );

        await modal.locator('#profile-bio').fill('A brand new bio');
        await modal.locator('#profile-location').fill('Tokyo');
        await modal.locator('#edit-profile-form button[type="submit"]').click();

        const sent = await profileRequest;
        expect(sent.postDataJSON()).toMatchObject({
            bio: 'A brand new bio',
            location: 'Tokyo',
        });
        await expect(modal).toHaveClass(/hidden/);
    });
});
