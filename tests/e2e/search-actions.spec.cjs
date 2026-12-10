// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const NOW = Date.now();

const OWN_MESSAGE = {
    id: 'msg-own',
    channel_id: 'channel-1',
    author_id: 'pw-user',
    author_username: 'playwright',
    content: 'My original message text',
    created_at: NOW - 2000,
    edited_at: null,
    reactions: [],
};

const MATE_MESSAGE = {
    id: 'msg-mate',
    channel_id: 'channel-1',
    author_id: 'friend-1',
    author_username: 'teammate',
    content: 'The budget spreadsheet is ready',
    created_at: NOW - 10000,
    edited_at: null,
    reactions: [],
};

async function openChannel(page, apiOverrides = {}) {
    const { session } = await authenticateWithMocks(page, {
        api: {
            messagesByChannel: {
                'channel-1': [MATE_MESSAGE, OWN_MESSAGE],
            },
            ...apiOverrides,
        },
    });
    expect(session.status).toBe(200);
    await page.goto('/app/servers/server-1/channels/channel-1');
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
}

test.describe('Message search', () => {
    test('search modal opens and filters loaded messages client-side', async ({ page }) => {
        await openChannel(page);

        await page.locator('#search-btn').click();
        const modal = page.locator('#search-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#search-input')).toBeFocused();

        await modal.locator('#search-input').fill('spreadsheet');

        const results = modal.locator('.search-result');
        await expect(results).toHaveCount(1);
        await expect(results.first().locator('.search-content')).toContainText('The budget spreadsheet is ready');
        await expect(results.first().locator('.search-author')).toContainText('teammate');
    });

    test('search shows no-results state when nothing matches', async ({ page }) => {
        await openChannel(page);

        await page.locator('#search-btn').click();
        const modal = page.locator('#search-modal');
        await modal.locator('#search-input').fill('zxqjvw-nonexistent');

        await expect(modal.locator('.empty-state')).toContainText('No messages found');
        await expect(modal.locator('.search-result')).toHaveCount(0);
    });

    test('search falls back to the server when the client cache is empty', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: { 'channel-1': [] },
                searchMessages: {
                    'channel-1': [
                        {
                            id: 'server-hit',
                            channel_id: 'channel-1',
                            author_id: 'friend-1',
                            author_username: 'teammate',
                            content: 'Quarterly report is archived in the vault',
                            created_at: NOW - 5000,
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

        const searchRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/channels/channel-1/messages/search') && request.method() === 'GET'
        );

        await page.locator('#search-btn').click();
        const modal = page.locator('#search-modal');
        await modal.locator('#search-input').fill('quarterly');

        const sent = await searchRequest;
        expect(sent.url()).toContain('content=quarterly');

        await expect(modal.locator('.search-result')).toHaveCount(1);
        await expect(modal.locator('.search-content')).toContainText('Quarterly report is archived');
    });

    test('clicking a search result closes the modal', async ({ page }) => {
        await openChannel(page);

        await page.locator('#search-btn').click();
        const modal = page.locator('#search-modal');
        await modal.locator('#search-input').fill('spreadsheet');
        await expect(modal.locator('.search-result')).toHaveCount(1);
        await modal.locator('.search-result').first().click();
        await expect(modal).toHaveClass(/hidden/);
    });
});

test.describe('Message edit and delete', () => {
    test('editing an own message sends a PATCH and re-renders with an edited marker', async ({ page }) => {
        await openChannel(page);

        await page.locator('.message[data-message-id="msg-own"]').click({ button: 'right' });
        await page.locator('#context-menu .context-menu-item[data-action="edit"]').click();

        const input = page.locator('#message-input');
        await expect(input).toHaveValue('My original message text');

        const patchRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/channels/channel-1/messages/msg-own')
            && request.method() === 'PATCH'
        );

        await input.fill('My revised message text');
        await page.locator('#message-form button[type="submit"]').click();

        const sent = await patchRequest;
        expect(sent.postDataJSON()).toMatchObject({ content: 'My revised message text' });

        const message = page.locator('.message[data-message-id="msg-own"]');
        await expect(message.locator('.message-text')).toContainText('My revised message text');
        await expect(message.locator('.message-edited')).toContainText('(edited)');
        await expect(message.locator('.message-text')).not.toContainText('My original message text');
    });

    test('keeps the text and edit mode when an edit is refused', async ({ page }) => {
        await openChannel(page);

        await page.locator('.message[data-message-id="msg-own"]').click({ button: 'right' });
        await page.locator('#context-menu .context-menu-item[data-action="edit"]').click();

        const input = page.locator('#message-input');
        await expect(input).toHaveValue('My original message text');
        await expect(input).toHaveAttribute('data-edit-id', 'msg-own');

        // Refuse the PATCH. The composer must stay in edit mode with the
        // revised text, so the edit can be retried instead of being lost.
        // A plain server failure, NOT a conflict: the composer has a dedicated
        // recovery toast for a conflict (409 / "...changed while you were
        // editing"), and this test is about the generic refusal path.
        await page.route('**/api/v1/channels/channel-1/messages/msg-own', async route => {
            if (route.request().method() !== 'PATCH') return route.fallback();
            await route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ error: { code: 500, message: 'internal error' } }),
            });
        });

        await input.fill('My revised message text');
        await page.locator('#message-form button[type="submit"]').click();

        await expect(page.locator('.toast.error', { hasText: 'Failed to edit message' })).toBeVisible();
        await expect(input).toHaveValue('My revised message text');
        await expect(input).toHaveAttribute('data-edit-id', 'msg-own');
    });

    test('deleting an own message confirms and removes it from the DOM', async ({ page }) => {
        await openChannel(page);
        await expect(page.locator('.message[data-message-id="msg-own"]')).toBeVisible();

        page.once('dialog', dialog => dialog.accept());
        const deleteRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/channels/channel-1/messages/msg-own')
            && request.method() === 'DELETE'
        );

        await page.locator('.message[data-message-id="msg-own"]').click({ button: 'right' });
        await page.locator('#context-menu .context-menu-item[data-action="delete"]').click();

        await deleteRequest;
        await expect(page.locator('.message[data-message-id="msg-own"]')).toHaveCount(0);
        await expect(page.locator('.message', { hasText: 'My original message text' })).toHaveCount(0);
        // The other author's message is untouched.
        await expect(page.locator('.message[data-message-id="msg-mate"]')).toBeVisible();
    });

    test('cancelling the delete confirmation keeps the message', async ({ page }) => {
        await openChannel(page);

        page.once('dialog', dialog => dialog.dismiss());

        await page.locator('.message[data-message-id="msg-own"]').click({ button: 'right' });
        await page.locator('#context-menu .context-menu-item[data-action="delete"]').click();

        await expect(page.locator('.message[data-message-id="msg-own"]')).toBeVisible();
    });
});

test.describe('Reaction toggling', () => {
    const REACTED_MESSAGE = {
        id: 'msg-react',
        channel_id: 'channel-1',
        author_id: 'friend-1',
        author_username: 'teammate',
        content: 'React to this one',
        created_at: NOW - 4000,
        edited_at: null,
        reactions: [
            { emoji: '👍', count: 3, me: false },
            { emoji: '🎉', count: 1, me: false },
        ],
    };

    async function openWithReaction(page) {
        const { session } = await authenticateWithMocks(page, {
            api: { messagesByChannel: { 'channel-1': [REACTED_MESSAGE] } },
        });
        expect(session.status).toBe(200);
        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await expect(page.locator('.message[data-message-id="msg-react"]')).toBeVisible();
    }

    test('clicking a reaction chip adds it optimistically and calls the API', async ({ page }) => {
        await openWithReaction(page);

        const chip = page.locator('.reaction[data-emoji="👍"]');
        await expect(chip.locator('.reaction-count')).toHaveText('3');
        await expect(chip).not.toHaveClass(/me/);

        const putRequest = page.waitForRequest(request =>
            request.url().includes('/reactions/%F0%9F%91%8D') && request.method() === 'PUT'
        );

        await chip.click();

        await putRequest;
        await expect(page.locator('.reaction[data-emoji="👍"] .reaction-count')).toHaveText('4');
        await expect(page.locator('.reaction[data-emoji="👍"]')).toHaveClass(/me/);
    });

    test('clicking a reaction the user already reacted with removes it', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                messagesByChannel: {
                    'channel-1': [
                        {
                            ...REACTED_MESSAGE,
                            reactions: [
                                { emoji: '👍', count: 3, me: false },
                                { emoji: '🎉', count: 2, me: true },
                            ],
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);
        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        const chip = page.locator('.reaction[data-emoji="🎉"]');
        await expect(chip.locator('.reaction-count')).toHaveText('2');
        await expect(chip).toHaveClass(/me/);

        const deleteRequest = page.waitForRequest(request =>
            request.url().includes('/reactions/%F0%9F%8E%89') && request.method() === 'DELETE'
        );

        await chip.click();
        await deleteRequest;

        // Count drops back to 1 and the "me" marker clears.
        const after = page.locator('.reaction[data-emoji="🎉"]');
        await expect(after.locator('.reaction-count')).toHaveText('1');
        await expect(after).not.toHaveClass(/me/);
    });

    test('a fresh reaction can be added via a chip that did not exist', async ({ page }) => {
        await openWithReaction(page);

        // Drive the same handler the emoji picker uses for a brand-new emoji.
        const added = page.evaluate(() => {
            const messageId = 'msg-react';
            return window.toggleReaction(messageId, '🔥');
        });

        await added;
        const chip = page.locator('.reaction[data-emoji="🔥"]');
        await expect(chip.locator('.reaction-count')).toHaveText('1');
        await expect(chip).toHaveClass(/me/);
    });
});
