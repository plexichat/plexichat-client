// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, ensureChannelSidebarVisible } = require('./helpers.cjs');

test.describe('Friends', () => {
    test('renders friend list with presence statuses and DM buttons', async ({ page }) => {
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
                    {
                        user_id: 'friend-2',
                        username: 'idler',
                        status: 'friend',
                        avatar_url: null,
                        presence: { status: 'idle' },
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/friends');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        // Other section headers can precede the DM one, so pick it by content.
        await expect(
            page.locator('.channel-category').filter({ hasText: 'Direct Messages' }),
        ).toContainText('Direct Messages — 2');
        // The list includes the self item (Personal Notes) plus the two friends.
        const items = page.locator('.friend-item');
        await expect(items).toHaveCount(3);
        await expect(page.locator('.friend-item.self-item')).toContainText('(You)');
        await expect(items.filter({ hasText: 'teammate' })).toContainText('Online');
        await expect(items.filter({ hasText: 'idler' })).toContainText('Away');
        await expect(items.filter({ hasText: 'teammate' }).locator('.dm-btn')).toBeVisible();
    });

    test('groups pending incoming/outgoing requests and blocked users', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [
                    { user_id: 'req-in', username: 'incoming', status: 'pending_incoming', avatar_url: null },
                    { user_id: 'req-out', username: 'outgoing', status: 'pending_outgoing', avatar_url: null },
                    { user_id: 'blocked-1', username: 'blockeduser', status: 'blocked', avatar_url: null },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/friends');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('.channel-category').filter({ hasText: 'Incoming Requests — 1' })).toBeVisible();
        await expect(page.locator('.channel-category').filter({ hasText: 'Outgoing Requests — 1' })).toBeVisible();
        await expect(page.locator('.channel-category').filter({ hasText: 'Blocked — 1' })).toBeVisible();
        // Self item + incoming + outgoing + blocked = 4 friend items
        await expect(page.locator('.friend-item')).toHaveCount(4);
        await expect(page.locator('.friend-item').filter({ hasText: 'incoming' })).toBeVisible();
        await expect(page.locator('.friend-item').filter({ hasText: 'outgoing' })).toBeVisible();
    });

    test('deduplicates the current user from the friends list', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [
                    { user_id: 'pw-user', username: 'playwright', status: 'friend', avatar_url: null },
                    { user_id: 'friend-1', username: 'teammate', status: 'friend', avatar_url: null },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/friends');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        // Self item + one friend = 2 items; the duplicated self entry is dropped.
        await expect(page.locator('.friend-item')).toHaveCount(2);
        await expect(page.locator('.friend-item').filter({ hasText: 'teammate' })).toBeVisible();
    });

    test('opens a DM from a friend item', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [
                    { user_id: 'friend-1', username: 'teammate', status: 'friend', avatar_url: null, presence: { status: 'online' } },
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
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        // The friends list lives in the channel sidebar, which is off-canvas
        // on mobile until the navigation drawer opens.
        await ensureChannelSidebarVisible(page);
        // The self item is rendered first; open the DM from the actual friend.
        await page.locator('.friend-item', { hasText: 'teammate' }).locator('.dm-btn').click();

        await expect(page.locator('#content-title')).toHaveText('@teammate');
        await expect(page.locator('#message-input-container')).not.toHaveClass(/hidden/);
    });

    test('add friend modal opens and rejects invalid identifiers without sending a request', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        const relationshipPosts = [];
        page.on('request', request => {
            if (request.url().includes('/api/v1/relationships') && request.method() === 'POST') {
                relationshipPosts.push(request);
            }
        });

        await page.goto('/app/friends');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await ensureChannelSidebarVisible(page);
        await page.locator('.add-friend-btn').click();

        await expect(page.locator('#add-friend-modal')).toBeVisible();
        await page.locator('#friend-identifier').fill('not a valid id!!');
        await page.locator('#add-friend-form button[type="submit"]').click();

        // The username lookup returns 404, so the flow must surface a "user not
        // found" toast and must NOT post a friend request.
        await expect(page.locator('#toast-container')).toContainText(/No user found with username/, { timeout: 10000 });
        expect(relationshipPosts.length).toBe(0);
        // The handler closes the modal after the failed lookup (no request sent).
        await expect(page.locator('#add-friend-modal')).toHaveClass(/hidden/);
    });

    test('sends a friend request via the mocked relationships endpoint', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        const requestPromise = page.waitForRequest(request =>
            request.url().includes('/api/v1/relationships') && request.method() === 'POST'
        );

        await page.goto('/app/friends');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await ensureChannelSidebarVisible(page);
        await page.locator('.add-friend-btn').click();
        await page.locator('#friend-identifier').fill('123456789');
        await page.locator('#add-friend-form button[type="submit"]').click();

        const sentRequest = await requestPromise;
        expect(sentRequest.postDataJSON()).toMatchObject({ user_id: '123456789' });
        // Self item + the new outgoing request = 2 items.
        await expect(page.locator('.friend-item').filter({ hasText: '123456789' })).toBeVisible();
        await expect(page.locator('.friend-item')).toHaveCount(2);
    });
});
