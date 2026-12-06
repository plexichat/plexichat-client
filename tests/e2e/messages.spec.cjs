// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('Messages', () => {
    test('renders message content, author, and timestamp in a server channel', async ({ page }) => {
        const now = Date.now();
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [
                    { id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' },
                ],
                channelsByServer: {
                    'server-1': [
                        { id: 'channel-1', server_id: 'server-1', name: 'general', channel_type: 'text' },
                    ],
                },
                membersByServer: {
                    'server-1': [
                        { id: 'pw-user', user_id: 'pw-user', username: 'playwright', roles: [], presence: { status: 'online' } },
                        { id: 'friend-1', user_id: 'friend-1', username: 'teammate', roles: [], presence: { status: 'online' } },
                    ],
                },
                messagesByChannel: {
                    'channel-1': [
                        {
                            id: 'msg-1',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: 'Hello from teammate',
                            created_at: now - 10000,
                            edited_at: null,
                            reactions: [],
                        },
                        {
                            id: 'msg-2',
                            channel_id: 'channel-1',
                            author_id: 'pw-user',
                            author_username: 'playwright',
                            content: 'Reply from me',
                            created_at: now,
                            edited_at: null,
                            reactions: [],
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        const messages = page.locator('.message');
        await expect(messages).toHaveCount(2);
        await expect(page.locator('.message', { hasText: 'Hello from teammate' })).toContainText('teammate');
        await expect(page.locator('.message', { hasText: 'Reply from me' })).toContainText('playwright');
        await expect(page.locator('.message-text').first()).toContainText('Hello from teammate');
    });

    test('renders markdown formatting in message content', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: {
                    'channel-1': [
                        {
                            id: 'msg-md',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: '**bold text** and `code`',
                            created_at: Date.now(),
                            edited_at: null,
                            reactions: [],
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('.message', { hasText: 'bold text' })).toBeVisible();
    });

    test('renders reaction counts and edited markers', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: {
                    'channel-1': [
                        {
                            id: 'msg-react',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: 'With reactions',
                            created_at: Date.now() - 5000,
                            edited_at: Date.now() - 1000,
                            reactions: [
                                { emoji: '👍', count: 3, me: true },
                                { emoji: '🎉', count: 1, me: false },
                            ],
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('.message-edited')).toContainText('(edited)');
        await expect(page.locator('.message-reactions')).toBeVisible();
        await expect(page.locator('.reaction', { hasText: '👍' })).toContainText('3');
        await expect(page.locator('.reaction.me')).toHaveCount(1);
    });

    test('renders image attachments with download affordances', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: {
                    'channel-1': [
                        {
                            id: 'msg-att',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: 'Check this',
                            created_at: Date.now(),
                            edited_at: null,
                            reactions: [],
                            attachments: [
                                { filename: 'diagram.png', url: 'https://example.com/files/diagram.png', hash: 'abc123' },
                            ],
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        const attachment = page.locator('.attachment-image');
        await expect(attachment).toBeVisible();
        await expect(attachment).toHaveAttribute('data-attachment-filename', 'diagram.png');
        await expect(attachment.locator('.attachment-name')).toHaveText('diagram.png');
    });

    test('renders deleted message tombstones without raw content', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: {
                    'channel-1': [
                        {
                            id: 'msg-del',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: 'This should not appear',
                            created_at: Date.now(),
                            edited_at: null,
                            deleted: true,
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('.message-tombstone')).toBeVisible();
        await expect(page.locator('.tombstone-label')).toHaveText('Message deleted by user');
        await expect(page.locator('.message', { hasText: 'This should not appear' })).toHaveCount(0);
    });

    test('renders automod-removed tombstones with the automod variant', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: {
                    'channel-1': [
                        {
                            id: 'msg-am',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: 'This should not appear either',
                            created_at: Date.now(),
                            edited_at: null,
                            metadata: { automod_removed: true, automod_violation_id: 'viol-42' },
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('.message-tombstone-automod')).toBeVisible();
        await expect(page.locator('.tombstone-label')).toHaveText('Message removed by Automod');
        await expect(page.locator('.message', { hasText: 'This should not appear either' })).toHaveCount(0);
    });

    test('shows empty state when a channel has no messages', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { messagesByChannel: { 'channel-1': [] } },
        });
        expect(session.status).toBe(200);

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('.no-messages')).toContainText('No messages yet');
    });

    test('sends a message through the composer and renders it as own message', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { messagesByChannel: { 'channel-1': [] } },
        });
        expect(session.status).toBe(200);

        const requestPromise = page.waitForRequest(request =>
            request.url().includes('/api/v1/channels/channel-1/messages') && request.method() === 'POST'
        );

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await page.locator('#message-input').fill('A brand new message');
        await page.locator('#message-form button[type="submit"]').click();

        const sent = await requestPromise;
        expect(sent.postDataJSON()).toMatchObject({ content: 'A brand new message' });
        await expect(page.locator('.message', { hasText: 'A brand new message' })).toBeVisible();
        await expect(page.locator('.message-text').last()).toContainText('A brand new message');
    });

    test('keeps the composer draft when a send is refused', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { messagesByChannel: { 'channel-1': [] } },
        });
        expect(session.status).toBe(200);

        // Refuse the send so the client must surface the failure and keep the
        // draft for a retry rather than clearing it as if it had sent.
        await page.route('**/api/v1/channels/channel-1/messages', async route => {
            if (route.request().method() !== 'POST') return route.fallback();
            await route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ error: { code: 500, message: 'server exploded' } }),
            });
        });

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        const input = page.locator('#message-input');
        await input.fill('do not lose me');
        await page.locator('#message-form button[type="submit"]').click();

        await expect(page.locator('.toast.error', { hasText: 'Failed to send message' })).toBeVisible();
        await expect(input).toHaveValue('do not lose me');
    });
});
